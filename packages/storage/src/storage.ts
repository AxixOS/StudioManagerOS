/**
 * The one way the application reaches object storage (ADR 0011): the S3 API,
 * spoken to Cloudflare R2 when deployed and to the local store on this machine
 * and in CI. Nothing outside this package imports the S3 library.
 *
 * Two buckets: `originals` is private and holds what a studio uploaded,
 * untouched; `derivatives` holds what the image pipeline made of it and is
 * read by the public through `mediaUrl`.
 */
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export type BucketName = 'originals' | 'derivatives';

export interface StorageConfig {
  /** The address of the S3 API. */
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  buckets: Record<BucketName, string>;
  /** Where the public reads derivatives, without a trailing slash. */
  mediaUrl: string;
}

export interface StoredObject {
  size: number;
  contentType: string | undefined;
  etag: string | undefined;
}

export interface UploadedPart {
  number: number;
  etag: string;
}

export interface Storage {
  /**
   * An address a browser may send one file to, for a limited time. The type and
   * the exact size are part of the signature: a different file is refused.
   */
  presignPut(input: {
    bucket: BucketName;
    key: string;
    contentType: string;
    byteSize: number;
    expiresInSeconds: number;
  }): Promise<{ url: string; headers: Record<string, string> }>;

  /**
   * An address a browser may read one private file from, for a limited time:
   * an archived invoice, say. The name it is saved under is signed in too.
   */
  presignGet(input: {
    bucket: BucketName;
    key: string;
    expiresInSeconds: number;
    downloadAs: string;
  }): Promise<string>;

  /**
   * An address a browser may show one private picture from: a gallery's photograph
   * (ADR 0054). It is signed as of the start of the hour and lasts two, so the same
   * picture has the same address for an hour and a browser keeps it between pages.
   */
  presignShow(input: { bucket: BucketName; key: string; now: Date }): Promise<string>;

  createMultipartUpload(input: {
    bucket: BucketName;
    key: string;
    contentType: string;
  }): Promise<string>;
  /** An address a browser may send one part of a multipart upload to. */
  presignPart(input: {
    bucket: BucketName;
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<string>;
  /** Sends one part of a multipart upload from a job: a ZIP it builds, say. Answers the part's ETag. */
  uploadPart(input: {
    bucket: BucketName;
    key: string;
    uploadId: string;
    partNumber: number;
    body: Buffer;
  }): Promise<string>;
  completeMultipartUpload(input: {
    bucket: BucketName;
    key: string;
    uploadId: string;
    parts: UploadedPart[];
  }): Promise<void>;
  abortMultipartUpload(input: { bucket: BucketName; key: string; uploadId: string }): Promise<void>;

  /** What is stored under a key, or nothing. */
  head(bucket: BucketName, key: string): Promise<StoredObject | undefined>;
  /** The whole object in memory, or nothing. For jobs only: a request never carries image bytes. */
  get(bucket: BucketName, key: string): Promise<Buffer | undefined>;
  put(input: {
    bucket: BucketName;
    key: string;
    body: Buffer;
    contentType: string;
    cacheControl?: string;
  }): Promise<void>;
  delete(bucket: BucketName, key: string): Promise<void>;

  /** The public address of a derivative. */
  mediaUrl(key: string): string;
  close(): void;
}

/**
 * Whether the store understood the request and says it cannot be done: the
 * parts are not the ones that were uploaded (400), or there is no such upload
 * (404). It will say the same again. Anything else may work on a later try,
 * and that includes being turned away for the wrong credentials: that is our
 * fault, not the file's.
 */
export const wasRefused = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return status === 400 || status === 404;
};

const isMissing = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return name === 'NotFound' || name === 'NoSuchKey' || $metadata?.httpStatusCode === 404;
};

export function createStorage(config: StorageConfig): Storage {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // `https://host/bucket/key`: works on R2 and on the local store, and needs no DNS per bucket.
    forcePathStyle: true,
    // The library's newer default adds a trailing checksum that S3-compatible stores do not all accept.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const at = (bucket: BucketName, key: string): { Bucket: string; Key: string } => ({
    Bucket: config.buckets[bucket],
    Key: key,
  });

  return {
    async presignPut({ bucket, key, contentType, byteSize, expiresInSeconds }) {
      const command = new PutObjectCommand({
        ...at(bucket, key),
        ContentType: contentType,
        ContentLength: byteSize,
      });
      const url = await getSignedUrl(client, command, {
        expiresIn: expiresInSeconds,
        // The library leaves the type out of a signed address unless told otherwise.
        signableHeaders: new Set(['content-type', 'content-length']),
      });
      return { url, headers: { 'Content-Type': contentType } };
    },

    presignGet({ bucket, key, expiresInSeconds, downloadAs }) {
      // Only letters, digits, dots, dashes and underscores: nothing a header could be broken with.
      const name = downloadAs.replace(/[^A-Za-z0-9._-]/g, '_');
      return getSignedUrl(
        client,
        new GetObjectCommand({
          ...at(bucket, key),
          ResponseContentDisposition: `attachment; filename="${name}"`,
        }),
        { expiresIn: expiresInSeconds },
      );
    },

    presignShow({ bucket, key, now }) {
      const hour = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
      return getSignedUrl(client, new GetObjectCommand(at(bucket, key)), {
        expiresIn: 2 * 3600,
        signingDate: hour,
      });
    },

    async createMultipartUpload({ bucket, key, contentType }) {
      const started = await client.send(
        new CreateMultipartUploadCommand({ ...at(bucket, key), ContentType: contentType }),
      );
      if (started.UploadId === undefined) throw new Error('The store did not start the upload.');
      return started.UploadId;
    },

    presignPart({ bucket, key, uploadId, partNumber, expiresInSeconds }) {
      return getSignedUrl(
        client,
        new UploadPartCommand({ ...at(bucket, key), UploadId: uploadId, PartNumber: partNumber }),
        { expiresIn: expiresInSeconds },
      );
    },

    async uploadPart({ bucket, key, uploadId, partNumber, body }) {
      const sent = await client.send(
        new UploadPartCommand({
          ...at(bucket, key),
          UploadId: uploadId,
          PartNumber: partNumber,
          Body: body,
          ContentLength: body.length,
        }),
      );
      if (sent.ETag === undefined) throw new Error('The store did not take the part.');
      return sent.ETag;
    },

    async completeMultipartUpload({ bucket, key, uploadId, parts }) {
      await client.send(
        new CompleteMultipartUploadCommand({
          ...at(bucket, key),
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map((part) => ({ PartNumber: part.number, ETag: part.etag })),
          },
        }),
      );
    },

    async abortMultipartUpload({ bucket, key, uploadId }) {
      await client.send(
        new AbortMultipartUploadCommand({ ...at(bucket, key), UploadId: uploadId }),
      );
    },

    async head(bucket, key) {
      try {
        const found = await client.send(new HeadObjectCommand(at(bucket, key)));
        return { size: found.ContentLength ?? 0, contentType: found.ContentType, etag: found.ETag };
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
    },

    async get(bucket, key) {
      try {
        const found = await client.send(new GetObjectCommand(at(bucket, key)));
        if (found.Body === undefined) return undefined;
        return Buffer.from(await found.Body.transformToByteArray());
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
    },

    async put({ bucket, key, body, contentType, cacheControl }) {
      await client.send(
        new PutObjectCommand({
          ...at(bucket, key),
          Body: body,
          ContentType: contentType,
          ContentLength: body.length,
          ...(cacheControl === undefined ? {} : { CacheControl: cacheControl }),
        }),
      );
    },

    async delete(bucket, key) {
      await client.send(new DeleteObjectCommand(at(bucket, key)));
    },

    mediaUrl: (key) => `${config.mediaUrl}/${key}`,

    close() {
      client.destroy();
    },
  };
}
