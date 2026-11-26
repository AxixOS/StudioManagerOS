/**
 * A small S3-compatible object store for this machine and for CI (ADR 0032).
 *
 * The application talks to it with the same library and the same code it uses
 * against the hosted store. It speaks only what that code uses: put, get, head
 * and delete an object, and a multipart upload. Every request must be signed
 * correctly, except reading from a bucket that is public, and a browser may
 * upload only from an origin the bucket allows: the two rules the hosted store
 * enforces too.
 *
 * It listens on 127.0.0.1, except as a service of the self-hosted stack (ADR 0065),
 * where it keeps a studio's files behind the stack's proxy.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import {
  isSigned,
  parseQuery,
  UNSIGNED_PAYLOAD,
  verifySignature,
  type Credentials,
  type IncomingRequest,
} from './signature.ts';
import { isValidKey, Store, StoreError, type Written } from './store.ts';
import { errorXml, readCompletedParts, uploadCompletedXml, uploadStartedXml } from './xml.ts';

export interface LocalBucket {
  name: string;
  /** Whether anybody may read its objects without a signature, as through a CDN. */
  public: boolean;
}

export interface LocalStorageOptions {
  /** 0 picks a free port. */
  port: number;
  dataDir: string;
  credentials: Credentials;
  region: string;
  buckets: LocalBucket[];
  /** The origins whose pages may upload from a browser: the stand-in for a bucket's CORS rules. */
  allowedOrigins: string[];
  host?: string;
}

export interface LocalStorage {
  /** The address of the S3 API, without a trailing slash. */
  readonly url: string;
  readonly port: number;
  stop(): Promise<void>;
}

type Headers = Record<string, string | undefined>;

const HEX_HASH = /^[a-f0-9]{64}$/;

function lowerHeaders(request: IncomingMessage): Headers {
  const headers: Headers = {};
  for (const [name, value] of Object.entries(request.headers)) {
    headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return headers;
}

async function readText(request: IncomingMessage, limit = 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new StoreError(400, 'EntityTooLarge', 'The request body is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startLocalStorage(options: LocalStorageOptions): Promise<LocalStorage> {
  const host = options.host ?? '127.0.0.1';
  const store = new Store(options.dataDir);
  await Promise.all(
    options.buckets.map((bucket) =>
      mkdir(`${options.dataDir}/${bucket.name}`, { recursive: true }),
    ),
  );

  /** What a browser on another origin needs to be told, if its origin is allowed at all. */
  const corsFor = (headers: Headers): Record<string, string> => {
    const origin = headers.origin;
    if (origin === undefined || !options.allowedOrigins.includes(origin)) return {};
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Expose-Headers': 'ETag',
      Vary: 'Origin',
    };
  };

  /** The body must be exactly what was announced, and what was signed if its hash was signed. */
  const bodyCheck =
    (headers: Headers, payloadHash: string) =>
    (written: Written): void => {
      const announced = headers['content-length'];
      if (announced !== undefined && Number(announced) !== written.size) {
        throw new StoreError(400, 'IncompleteBody', 'The body is not as long as announced.');
      }
      if (HEX_HASH.test(payloadHash) && payloadHash !== written.sha256) {
        throw new StoreError(
          400,
          'XAmzContentSHA256Mismatch',
          'The body is not the one that was signed.',
        );
      }
    };

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const method = (request.method ?? 'GET').toUpperCase();
    const address = request.url ?? '/';
    const mark = address.indexOf('?');
    const path = mark === -1 ? address : address.slice(0, mark);
    const query = mark === -1 ? '' : address.slice(mark + 1);
    const headers = lowerHeaders(request);
    const cors = corsFor(headers);

    const send = (status: number, extra: Record<string, string> = {}, body?: string): void => {
      response.writeHead(status, {
        ...cors,
        ...extra,
        ...(body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(body)) }),
      });
      response.end(method === 'HEAD' ? undefined : body);
    };
    const refuse = (status: number, code: string, message: string): void => {
      // Do not read on: whatever was being sent is not wanted.
      request.resume();
      send(status, { 'Content-Type': 'application/xml' }, errorXml(code, message, path));
    };

    try {
      if (method === 'OPTIONS') {
        if (cors['Access-Control-Allow-Origin'] === undefined) {
          refuse(403, 'AccessForbidden', 'This origin may not use this bucket.');
          return;
        }
        send(204, {
          'Access-Control-Allow-Methods': 'GET, HEAD, PUT',
          'Access-Control-Allow-Headers':
            headers['access-control-request-headers'] ?? 'content-type',
          'Access-Control-Max-Age': '600',
        });
        return;
      }
      if (path === '/') {
        send(200, { 'Content-Type': 'text/plain' }, 'Local object store. Not for deployment.\n');
        return;
      }

      const [, bucketName = '', ...rest] = path.split('/');
      const bucket = options.buckets.find((candidate) => candidate.name === bucketName);
      if (bucket === undefined) {
        refuse(404, 'NoSuchBucket', 'The bucket does not exist.');
        return;
      }

      const incoming: IncomingRequest = { method, path, query, headers };
      const reading = method === 'GET' || method === 'HEAD';
      let payloadHash = UNSIGNED_PAYLOAD;
      if (!(bucket.public && reading && !isSigned(incoming))) {
        const verdict = verifySignature(incoming, options.credentials, options.region);
        if (!verdict.ok) {
          refuse(403, verdict.code, verdict.message);
          return;
        }
        payloadHash = verdict.payloadHash;
      }

      let key: string;
      try {
        key = rest.map((segment) => decodeURIComponent(segment)).join('/');
      } catch {
        key = '';
      }
      if (!isValidKey(key)) {
        refuse(400, 'InvalidArgument', 'This store accepts only keys the application makes.');
        return;
      }

      const params = new Map(parseQuery(query));
      const uploadId = params.get('uploadId');

      if (method === 'PUT' && uploadId !== undefined) {
        const etag = await store.putPart(
          bucket.name,
          key,
          uploadId,
          Number(params.get('partNumber')),
          request,
          bodyCheck(headers, payloadHash),
        );
        send(200, { ETag: etag });
        return;
      }
      if (method === 'PUT') {
        const cacheControl = headers['cache-control'];
        const facts = await store.put(
          bucket.name,
          key,
          request,
          {
            contentType: headers['content-type'] ?? 'application/octet-stream',
            ...(cacheControl === undefined ? {} : { cacheControl }),
          },
          bodyCheck(headers, payloadHash),
        );
        send(200, { ETag: facts.etag });
        return;
      }
      if (method === 'POST' && params.has('uploads')) {
        const cacheControl = headers['cache-control'];
        const started = await store.beginUpload(bucket.name, {
          key,
          contentType: headers['content-type'] ?? 'application/octet-stream',
          ...(cacheControl === undefined ? {} : { cacheControl }),
        });
        send(
          200,
          { 'Content-Type': 'application/xml' },
          uploadStartedXml(bucket.name, key, started),
        );
        return;
      }
      if (method === 'POST' && uploadId !== undefined) {
        const parts = readCompletedParts(await readText(request));
        if (parts === undefined) {
          refuse(400, 'MalformedXML', 'The list of parts could not be read.');
          return;
        }
        const facts = await store.completeUpload(bucket.name, key, uploadId, parts);
        send(
          200,
          { 'Content-Type': 'application/xml' },
          uploadCompletedXml(path, bucket.name, key, facts.etag),
        );
        return;
      }
      if (method === 'DELETE' && uploadId !== undefined) {
        await store.abortUpload(bucket.name, key, uploadId);
        send(204);
        return;
      }
      if (method === 'DELETE') {
        await store.remove(bucket.name, key);
        send(204);
        return;
      }
      if (reading) {
        const facts = await store.head(bucket.name, key);
        const stream = method === 'HEAD' ? undefined : await store.read(bucket.name, key);
        if (facts === undefined || (method !== 'HEAD' && stream === undefined)) {
          refuse(404, 'NoSuchKey', 'The object does not exist.');
          return;
        }
        const objectHeaders = {
          ...cors,
          'Content-Type': facts.contentType,
          'Content-Length': String(facts.size),
          ETag: facts.etag,
          'Last-Modified': facts.lastModified,
          ...(facts.cacheControl === undefined ? {} : { 'Cache-Control': facts.cacheControl }),
          // As S3 does: a signed address may name the file a browser saves it as.
          ...(params.has('response-content-disposition')
            ? { 'Content-Disposition': params.get('response-content-disposition') ?? '' }
            : {}),
        };
        response.writeHead(200, objectHeaders);
        if (method === 'HEAD') {
          response.end();
          return;
        }
        if (stream === undefined) return;
        // A file that breaks off while it is sent ends this answer, never the store.
        stream.on('error', () => response.destroy());
        stream.pipe(response);
        return;
      }
      refuse(405, 'MethodNotAllowed', 'This store does not do that.');
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      if (error instanceof StoreError) refuse(error.status, error.code, error.message);
      else refuse(500, 'InternalError', 'The local store failed.');
    }
  };

  const server = createServer((request, response) => {
    void handle(request, response);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, host, resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://${host}:${port}`,
    port,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
