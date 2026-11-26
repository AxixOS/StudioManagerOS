/**
 * What a browser is handed to send one file straight to the store (ADR 0011):
 * one signed address for a file that goes in one piece, or one per part for a
 * large file. The web server never carries the file itself.
 *
 * Which of the two it is, and how big a part is, was decided by the command
 * that recorded the upload. This only turns that answer into addresses.
 */
import type { BucketName, Storage } from './storage.ts';

/** How long a browser has to start sending one piece. */
export const UPLOAD_LINK_SECONDS = 15 * 60;
/** Part addresses are all made up front, so the last one must outlive the parts before it. */
export const PART_LINK_SECONDS = 2 * 60 * 60;

export type UploadPlan =
  | { kind: 'single'; url: string; headers: Record<string, string> }
  | {
      kind: 'multipart';
      uploadId: string;
      partSize: number;
      parts: { number: number; url: string }[];
    };

export interface UploadRequest {
  bucket: BucketName;
  key: string;
  contentType: string;
  byteSize: number;
  /** The size of each part of a multipart upload, or `null` for a file that goes in one piece. */
  partSize: number | null;
}

export async function planUpload(storage: Storage, request: UploadRequest): Promise<UploadPlan> {
  const { bucket, key, contentType, byteSize, partSize } = request;
  if (partSize === null) {
    const signed = await storage.presignPut({
      bucket,
      key,
      contentType,
      byteSize,
      expiresInSeconds: UPLOAD_LINK_SECONDS,
    });
    return { kind: 'single', ...signed };
  }

  const uploadId = await storage.createMultipartUpload({ bucket, key, contentType });
  const count = Math.ceil(byteSize / partSize);
  const parts = await Promise.all(
    Array.from({ length: count }, async (_, index) => ({
      number: index + 1,
      url: await storage.presignPart({
        bucket,
        key,
        uploadId,
        partNumber: index + 1,
        expiresInSeconds: PART_LINK_SECONDS,
      }),
    })),
  );
  return { kind: 'multipart', uploadId, partSize, parts };
}
