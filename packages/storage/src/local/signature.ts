/**
 * Checks the signature on a request the way an S3-compatible store does
 * (AWS Signature Version 4), both forms: signed headers, which the servers
 * send, and a signed address, which a browser is handed for one upload.
 *
 * It is written from the specification and shares no code with the library
 * that signs. If the application signs for the wrong region, lets a link live
 * too long or sends a different file than it asked to send, this refuses, as
 * the real store would.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface Credentials {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface IncomingRequest {
  method: string;
  /** The path as it arrived, still percent-encoded. */
  path: string;
  /** The query as it arrived, without the question mark. */
  query: string;
  /** Header names in lower case. */
  headers: Readonly<Record<string, string | undefined>>;
}

export type Verdict =
  | { ok: true; presigned: boolean; payloadHash: string }
  | {
      ok: false;
      code: 'AccessDenied' | 'InvalidAccessKeyId' | 'SignatureDoesNotMatch';
      message: string;
    };

const ALGORITHM = 'AWS4-HMAC-SHA256';
export const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';
/** How far a server's clock may be from ours when it signs with headers. */
const SKEW_SECONDS = 15 * 60;
/** The longest a signed address may be valid: seven days, as on the real store. */
const MAX_EXPIRES_SECONDS = 7 * 24 * 60 * 60;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const hmac = (key: Buffer | string, text: string): Buffer =>
  createHmac('sha256', key).update(text).digest();

/** Percent-encoding as the specification wants it: everything but letters, digits and `-_.~`. */
export function encodeRfc3986(text: string): string {
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '));
  } catch {
    return text;
  }
};

/** The query's names and values, decoded, in the order they arrived. */
export function parseQuery(query: string): [name: string, value: string][] {
  if (query === '') return [];
  return query.split('&').map((pair) => {
    const equals = pair.indexOf('=');
    return equals === -1
      ? [decode(pair), '']
      : [decode(pair.slice(0, equals)), decode(pair.slice(equals + 1))];
  });
}

const canonicalPath = (path: string): string =>
  path
    .split('/')
    .map((segment) => encodeRfc3986(decode(segment)))
    .join('/');

const canonicalQuery = (pairs: [string, string][]): string =>
  pairs
    .map(([name, value]) => [encodeRfc3986(name), encodeRfc3986(value)] as const)
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');

/** `20261114T120000Z` → a time, or nothing if it is not written that way. */
function parseAmzDate(text: string | undefined): Date | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(text ?? '');
  if (match === null) return undefined;
  const [, year, month, day, hour, minute, second] = match;
  return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
}

interface Claim {
  credential: string;
  signedHeaders: string[];
  signature: string;
  amzDate: string;
  payloadHash: string;
  presigned: boolean;
  /** Seconds a signed address is valid for. */
  expires?: number;
  /** The query that was signed: everything but the signature itself. */
  query: [string, string][];
}

function readClaim(request: IncomingRequest): Claim | undefined {
  const pairs = parseQuery(request.query);
  const param = (name: string): string | undefined => pairs.find(([key]) => key === name)?.[1];

  if (param('X-Amz-Algorithm') === ALGORITHM) {
    const signature = param('X-Amz-Signature');
    const credential = param('X-Amz-Credential');
    const amzDate = param('X-Amz-Date');
    const signedHeaders = param('X-Amz-SignedHeaders');
    const expires = Number(param('X-Amz-Expires'));
    if (!signature || !credential || !amzDate || !signedHeaders || !Number.isInteger(expires)) {
      return undefined;
    }
    return {
      credential,
      signedHeaders: signedHeaders.split(';'),
      signature,
      amzDate,
      payloadHash: request.headers['x-amz-content-sha256'] ?? UNSIGNED_PAYLOAD,
      presigned: true,
      expires,
      query: pairs.filter(([key]) => key !== 'X-Amz-Signature'),
    };
  }

  const authorization = request.headers.authorization;
  if (authorization?.startsWith(`${ALGORITHM} `) !== true) return undefined;
  const fields = Object.fromEntries(
    authorization
      .slice(ALGORITHM.length + 1)
      .split(',')
      .map((field) => {
        const [name = '', ...value] = field.trim().split('=');
        return [name, value.join('=')];
      }),
  ) as Record<string, string | undefined>;
  const amzDate = request.headers['x-amz-date'];
  const payloadHash = request.headers['x-amz-content-sha256'];
  if (
    !fields.Credential ||
    !fields.SignedHeaders ||
    !fields.Signature ||
    !amzDate ||
    !payloadHash
  ) {
    return undefined;
  }
  return {
    credential: fields.Credential,
    signedHeaders: fields.SignedHeaders.split(';'),
    signature: fields.Signature,
    amzDate,
    payloadHash,
    presigned: false,
    query: pairs,
  };
}

/** Whether the request carries a signature at all. A public bucket may be read without one. */
export function isSigned(request: IncomingRequest): boolean {
  return (
    request.headers.authorization !== undefined ||
    parseQuery(request.query).some(([name]) => name === 'X-Amz-Signature')
  );
}

export function verifySignature(
  request: IncomingRequest,
  credentials: Credentials,
  region: string,
  now: Date = new Date(),
): Verdict {
  const denied = (message: string): Verdict => ({ ok: false, code: 'AccessDenied', message });
  const claim = readClaim(request);
  if (claim === undefined) return denied('The request is not signed.');

  const [accessKeyId, date, claimedRegion, service, terminator] = claim.credential.split('/');
  if (accessKeyId !== credentials.accessKeyId) {
    return { ok: false, code: 'InvalidAccessKeyId', message: 'Unknown access key.' };
  }
  const signedAt = parseAmzDate(claim.amzDate);
  if (signedAt === undefined || date !== claim.amzDate.slice(0, 8)) {
    return denied('The signing date is not valid.');
  }
  if (claimedRegion !== region || service !== 's3' || terminator !== 'aws4_request') {
    return denied(`The request was signed for another place than ${region}/s3.`);
  }

  const age = (now.getTime() - signedAt.getTime()) / 1000;
  if (claim.presigned) {
    const expires = claim.expires ?? 0;
    if (expires < 1 || expires > MAX_EXPIRES_SECONDS)
      return denied('The link has no valid lifetime.');
    if (age > expires) return denied('Request has expired.');
    if (age < -SKEW_SECONDS) return denied('The link is not valid yet.');
  } else if (Math.abs(age) > SKEW_SECONDS) {
    return denied('The request time is too far from the current time.');
  }
  // Whoever signs must sign the host, or the request could be replayed against another one.
  if (!claim.signedHeaders.includes('host')) return denied('The host header must be signed.');

  const headers = [...claim.signedHeaders].sort();
  const missing = headers.find((name) => request.headers[name] === undefined);
  if (missing !== undefined) return denied(`The signed header ${missing} was not sent.`);

  const canonicalRequest = [
    request.method.toUpperCase(),
    canonicalPath(request.path),
    canonicalQuery(claim.query),
    ...headers.map(
      (name) => `${name}:${(request.headers[name] ?? '').trim().replace(/\s+/g, ' ')}`,
    ),
    '',
    headers.join(';'),
    claim.payloadHash,
  ].join('\n');
  const scope = `${date}/${region}/s3/aws4_request`;
  const stringToSign = [ALGORITHM, claim.amzDate, scope, sha256(canonicalRequest)].join('\n');

  const signingKey = ['s3', 'aws4_request'].reduce(
    (key, part) => hmac(key, part),
    hmac(hmac(`AWS4${credentials.secretAccessKey}`, date), region),
  );
  const expected = hmac(signingKey, stringToSign);
  const given = Buffer.from(claim.signature, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return {
      ok: false,
      code: 'SignatureDoesNotMatch',
      message: 'The signature does not match what was sent.',
    };
  }
  return { ok: true, presigned: claim.presigned, payloadHash: claim.payloadHash };
}
