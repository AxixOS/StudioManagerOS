/**
 * Where the local store keeps its objects: plain files under one folder, a
 * bucket per sub-folder, with a small note next to each object for what a file
 * system does not remember (its type, its caching, its tag).
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, type ReadStream } from 'node:fs';
import { open, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';

/** Every part of a multipart upload but the last must be at least this big, as on the real store. */
export const MIN_PART_BYTES = 5 * 1024 * 1024;

/** Keys are made by the application from ids, so the store accepts nothing else. No `..`, no empty part. */
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
export const isValidKey = (key: string): boolean => key.length <= 512 && KEY.test(key);

export interface ObjectFacts {
  size: number;
  etag: string;
  contentType: string;
  cacheControl?: string;
  lastModified: string;
}

export interface Written {
  size: number;
  /** MD5 of the content, hex. */
  md5: string;
  /** SHA-256 of the content, hex. */
  sha256: string;
}

export class StoreError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    this.status = status;
  }
}

interface UploadNote {
  key: string;
  contentType: string;
  cacheControl?: string;
}

export interface CompletedPart {
  number: number;
  etag: string;
}

const unquote = (etag: string): string => etag.replaceAll('"', '');

export class Store {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  private objectPath(bucket: string, key: string): string {
    return join(this.root, bucket, 'objects', ...key.split('/'));
  }

  private notePath(bucket: string, key: string): string {
    return `${join(this.root, bucket, 'notes', ...key.split('/'))}.json`;
  }

  private uploadDir(bucket: string, uploadId: string): string {
    return join(this.root, bucket, 'uploads', uploadId);
  }

  /** Writes a stream to a file while measuring it. The file appears under its name only when complete. */
  private async writeStream(body: Readable, target: string): Promise<Written> {
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.part`;
    const md5 = createHash('md5');
    const sha256 = createHash('sha256');
    let size = 0;
    try {
      await pipeline(
        body,
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            md5.update(chunk);
            sha256.update(chunk);
            size += chunk.length;
            yield chunk;
          }
        },
        createWriteStream(temporary),
      );
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    return { size, md5: md5.digest('hex'), sha256: sha256.digest('hex') };
  }

  async put(
    bucket: string,
    key: string,
    body: Readable,
    facts: { contentType: string; cacheControl?: string },
    check?: (written: Written) => void,
  ): Promise<ObjectFacts> {
    const staging = join(this.root, bucket, 'incoming', randomUUID());
    const written = await this.writeStream(body, staging);
    try {
      check?.(written);
    } catch (error) {
      await rm(staging, { force: true });
      throw error;
    }
    return this.adopt(bucket, key, staging, { ...facts, size: written.size, etag: written.md5 });
  }

  /** Moves a finished file into place as an object and writes its note. */
  private async adopt(
    bucket: string,
    key: string,
    file: string,
    facts: { contentType: string; cacheControl?: string; size: number; etag: string },
  ): Promise<ObjectFacts> {
    const target = this.objectPath(bucket, key);
    const note: ObjectFacts = {
      size: facts.size,
      etag: `"${facts.etag}"`,
      contentType: facts.contentType,
      ...(facts.cacheControl === undefined ? {} : { cacheControl: facts.cacheControl }),
      lastModified: new Date().toUTCString(),
    };
    try {
      await mkdir(dirname(target), { recursive: true });
      await rename(file, target);
    } catch {
      await rm(file, { force: true });
      // A key that is also the folder of another key: a file system cannot hold both.
      throw new StoreError(400, 'InvalidArgument', 'This key collides with another object.');
    }
    await mkdir(dirname(this.notePath(bucket, key)), { recursive: true });
    await writeFile(this.notePath(bucket, key), JSON.stringify(note));
    return note;
  }

  async head(bucket: string, key: string): Promise<ObjectFacts | undefined> {
    try {
      return JSON.parse(await readFile(this.notePath(bucket, key), 'utf8')) as ObjectFacts;
    } catch {
      return undefined;
    }
  }

  /**
   * Opens a file for reading, or answers nothing when it is not there. The file
   * is opened before anything is sent: one that is erased in between (the
   * eraser runs beside the reads) is then a plain "not found", not a crash.
   */
  async read(bucket: string, key: string): Promise<ReadStream | undefined> {
    try {
      const handle = await open(this.objectPath(bucket, key), 'r');
      return handle.createReadStream();
    } catch {
      return undefined;
    }
  }

  async remove(bucket: string, key: string): Promise<void> {
    await rm(this.objectPath(bucket, key), { force: true });
    await rm(this.notePath(bucket, key), { force: true });
  }

  async beginUpload(bucket: string, note: UploadNote): Promise<string> {
    const uploadId = randomUUID().replaceAll('-', '');
    const dir = this.uploadDir(bucket, uploadId);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'upload.json'), JSON.stringify(note));
    return uploadId;
  }

  private async uploadNote(bucket: string, key: string, uploadId: string): Promise<UploadNote> {
    const missing = new StoreError(404, 'NoSuchUpload', 'The upload does not exist.');
    if (!/^[a-f0-9]{32}$/.test(uploadId)) throw missing;
    try {
      const note = JSON.parse(
        await readFile(join(this.uploadDir(bucket, uploadId), 'upload.json'), 'utf8'),
      ) as UploadNote;
      if (note.key !== key) throw missing;
      return note;
    } catch {
      throw missing;
    }
  }

  async putPart(
    bucket: string,
    key: string,
    uploadId: string,
    number: number,
    body: Readable,
    check?: (written: Written) => void,
  ): Promise<string> {
    await this.uploadNote(bucket, key, uploadId);
    if (!Number.isInteger(number) || number < 1 || number > 10_000) {
      throw new StoreError(400, 'InvalidArgument', 'Part numbers run from 1 to 10000.');
    }
    const dir = this.uploadDir(bucket, uploadId);
    const written = await this.writeStream(body, join(dir, `${number}.part-data`));
    check?.(written);
    await writeFile(join(dir, `${number}.json`), JSON.stringify(written));
    return `"${written.md5}"`;
  }

  async completeUpload(
    bucket: string,
    key: string,
    uploadId: string,
    parts: CompletedPart[],
  ): Promise<ObjectFacts> {
    const note = await this.uploadNote(bucket, key, uploadId);
    const dir = this.uploadDir(bucket, uploadId);
    if (parts.length === 0) {
      throw new StoreError(400, 'MalformedXML', 'An upload needs at least one part.');
    }
    const digests: Buffer[] = [];
    let size = 0;
    for (const [index, part] of parts.entries()) {
      const previous = parts[index - 1];
      if (previous !== undefined && previous.number >= part.number) {
        throw new StoreError(400, 'InvalidPartOrder', 'Parts must be listed in ascending order.');
      }
      let written: Written;
      try {
        written = JSON.parse(await readFile(join(dir, `${part.number}.json`), 'utf8')) as Written;
      } catch {
        throw new StoreError(400, 'InvalidPart', `Part ${part.number} was never uploaded.`);
      }
      if (unquote(part.etag) !== written.md5) {
        throw new StoreError(
          400,
          'InvalidPart',
          `Part ${part.number} is not the one that was uploaded.`,
        );
      }
      if (index < parts.length - 1 && written.size < MIN_PART_BYTES) {
        throw new StoreError(400, 'EntityTooSmall', `Part ${part.number} is smaller than 5 MiB.`);
      }
      digests.push(Buffer.from(written.md5, 'hex'));
      size += written.size;
    }

    const joined = join(dir, 'joined');
    const out = createWriteStream(joined);
    for (const part of parts) {
      await pipeline(createReadStream(join(dir, `${part.number}.part-data`)), out, { end: false });
    }
    await new Promise<void>((resolve, reject) => {
      out.once('error', reject);
      out.end(resolve);
    });
    // The tag of a multipart object: the digest of its parts' digests, and how many there were.
    const etag = `${createHash('md5').update(Buffer.concat(digests)).digest('hex')}-${parts.length}`;
    const facts = await this.adopt(bucket, key, joined, { ...note, size, etag });
    await rm(dir, { recursive: true, force: true });
    return facts;
  }

  async abortUpload(bucket: string, key: string, uploadId: string): Promise<void> {
    await this.uploadNote(bucket, key, uploadId);
    await rm(this.uploadDir(bucket, uploadId), { recursive: true, force: true });
  }

  /** The size of an object on disk, for a check that the note and the file agree. */
  async sizeOnDisk(bucket: string, key: string): Promise<number | undefined> {
    try {
      return (await stat(this.objectPath(bucket, key))).size;
    } catch {
      return undefined;
    }
  }
}
