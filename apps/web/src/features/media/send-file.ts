/**
 * Sends one file from the browser straight to object storage, to the signed
 * addresses the server handed out. The web server never sees the file.
 *
 * A usual photograph goes in one request. A large one goes in parts, a few at
 * a time, and a part that fails is tried again by itself, so a dropped
 * connection costs one part and not the whole file.
 */
import type { UploadPlan } from '@studio/storage';

export interface SentParts {
  uploadId: string;
  parts: { number: number; etag: string }[];
}

/** How many parts are on their way at once. */
const PARTS_AT_ONCE = 3;
/** How often one part is tried before the upload is given up. */
const TRIES_PER_PART = 3;

/** One PUT with its progress. Resolves with the tag storage gave what it received. */
function put(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (sentBytes: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      onProgress(event.loaded);
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(body.size);
        resolve(request.getResponseHeader('ETag') ?? '');
      } else {
        reject(new Error(`Storage answered ${String(request.status)}.`));
      }
    };
    request.onerror = () => {
      reject(new Error('Storage could not be reached.'));
    };
    request.send(body);
  });
}

/**
 * Sends `file` as the plan says. `onProgress` is told how much has arrived, as
 * a number from 0 to 1. Resolves with the parts of a multipart upload, or
 * `null` for a file that went in one piece.
 */
export async function sendFile(
  file: File,
  plan: UploadPlan,
  onProgress: (fraction: number) => void,
): Promise<SentParts | null> {
  if (plan.kind === 'single') {
    await put(plan.url, file, plan.headers, (sent) => {
      onProgress(sent / file.size);
    });
    return null;
  }

  const sentPerPart = new Map<number, number>();
  const report = (number: number, sent: number): void => {
    sentPerPart.set(number, sent);
    let total = 0;
    for (const bytes of sentPerPart.values()) total += bytes;
    onProgress(total / file.size);
  };

  const done: SentParts['parts'] = [];
  const waiting = [...plan.parts];
  const worker = async (): Promise<void> => {
    for (let part = waiting.shift(); part !== undefined; part = waiting.shift()) {
      const { number, url } = part;
      const start = (number - 1) * plan.partSize;
      const slice = file.slice(start, start + plan.partSize);
      let etag: string | undefined;
      for (let attempt = 1; etag === undefined; attempt++) {
        try {
          etag = await put(url, slice, {}, (sent) => {
            report(number, sent);
          });
        } catch (error) {
          report(number, 0);
          if (attempt >= TRIES_PER_PART) throw error;
        }
      }
      // Without its tag a part cannot be confirmed: storage must be told to let the page read it.
      if (etag === '') throw new Error('Storage did not say what it received.');
      done.push({ number, etag });
    }
  };
  await Promise.all(Array.from({ length: PARTS_AT_ONCE }, worker));

  return { uploadId: plan.uploadId, parts: done.sort((a, b) => a.number - b.number) };
}
