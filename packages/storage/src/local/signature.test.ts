import { describe, expect, it } from 'vitest';
import { encodeRfc3986, parseQuery, verifySignature, type IncomingRequest } from './signature.ts';

/**
 * The worked example from the S3 documentation ("Authenticating Requests:
 * Using Query Parameters"): a signed address for GET /test.txt, valid for a
 * day. Its key pair is the documentation's own and opens nothing. The parts
 * are joined here so that no key-shaped text sits in the repository.
 */
const EXAMPLE = {
  accessKeyId: ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join(''),
  secretAccessKey: ['wJalrXUtnFEMI', 'K7MDENG', 'bPxRfiCYEXAMPLEKEY'].join('/'),
};
const EXAMPLE_SIGNATURE = 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404';
const SIGNED_AT = new Date('2013-05-24T00:00:00Z');

function exampleRequest(signature = EXAMPLE_SIGNATURE, expires = '86400'): IncomingRequest {
  const query = [
    'X-Amz-Algorithm=AWS4-HMAC-SHA256',
    `X-Amz-Credential=${EXAMPLE.accessKeyId}%2F20130524%2Fus-east-1%2Fs3%2Faws4_request`,
    'X-Amz-Date=20130524T000000Z',
    `X-Amz-Expires=${expires}`,
    'X-Amz-SignedHeaders=host',
    `X-Amz-Signature=${signature}`,
  ].join('&');
  return {
    method: 'GET',
    path: '/test.txt',
    query,
    headers: { host: 'examplebucket.s3.amazonaws.com' },
  };
}

const verify = (request: IncomingRequest, at = new Date(SIGNED_AT.getTime() + 60_000)) =>
  verifySignature(request, EXAMPLE, 'us-east-1', at);

describe('checking a signed address', () => {
  it('accepts the documentation’s example and its published signature', () => {
    expect(verify(exampleRequest())).toEqual({
      ok: true,
      presigned: true,
      payloadHash: 'UNSIGNED-PAYLOAD',
    });
  });

  it('refuses any other signature', () => {
    const altered = `${EXAMPLE_SIGNATURE.slice(0, -1)}5`;
    expect(verify(exampleRequest(altered))).toMatchObject({
      ok: false,
      code: 'SignatureDoesNotMatch',
    });
    expect(verify(exampleRequest('not-hex'))).toMatchObject({ ok: false });
  });

  it('refuses the same address for another object, method or host', () => {
    expect(verify({ ...exampleRequest(), path: '/other.txt' })).toMatchObject({ ok: false });
    expect(verify({ ...exampleRequest(), method: 'PUT' })).toMatchObject({ ok: false });
    expect(
      verify({ ...exampleRequest(), headers: { host: 'another-bucket.s3.amazonaws.com' } }),
    ).toMatchObject({ ok: false });
  });

  it('refuses it once its time is up, and a lifetime nobody signed', () => {
    const dayLater = new Date(SIGNED_AT.getTime() + 86_401_000);
    expect(verify(exampleRequest(), dayLater)).toMatchObject({
      ok: false,
      message: 'Request has expired.',
    });
    // A longer life written into the address changes what was signed.
    expect(verify(exampleRequest(EXAMPLE_SIGNATURE, '604800'), dayLater)).toMatchObject({
      ok: false,
      code: 'SignatureDoesNotMatch',
    });
  });

  it('refuses another key pair, region or service', () => {
    const request = exampleRequest();
    expect(
      verifySignature(
        request,
        { ...EXAMPLE, accessKeyId: 'somebody-else' },
        'us-east-1',
        SIGNED_AT,
      ),
    ).toMatchObject({ ok: false, code: 'InvalidAccessKeyId' });
    expect(
      verifySignature(request, { ...EXAMPLE, secretAccessKey: 'wrong' }, 'us-east-1', SIGNED_AT),
    ).toMatchObject({ ok: false, code: 'SignatureDoesNotMatch' });
    expect(verifySignature(request, EXAMPLE, 'auto', SIGNED_AT)).toMatchObject({
      ok: false,
      code: 'AccessDenied',
    });
  });

  it('refuses a request that is not signed at all', () => {
    expect(verify({ method: 'GET', path: '/test.txt', query: '', headers: {} })).toMatchObject({
      ok: false,
      code: 'AccessDenied',
    });
  });
});

describe('reading an address', () => {
  it('encodes as the specification asks: everything but letters, digits and -_.~', () => {
    expect(encodeRfc3986("a b/c*d'e(f)!~-_.")).toBe('a%20b%2Fc%2Ad%27e%28f%29%21~-_.');
  });

  it('reads names and values, encoded or not', () => {
    expect(parseQuery('uploads')).toEqual([['uploads', '']]);
    expect(parseQuery('partNumber=2&uploadId=a%2Fb')).toEqual([
      ['partNumber', '2'],
      ['uploadId', 'a/b'],
    ]);
    expect(parseQuery('')).toEqual([]);
  });
});
