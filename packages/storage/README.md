# @studio/storage

The only package that talks to object storage (ADR 0011, ADR 0032). It speaks the S3 API: to Cloudflare R2 when deployed, and to the local store in `src/local/` on this machine and in CI. Lint keeps the S3 library out of every other package.

## What the application gets

```ts
const storage = storageFromEnv(getEnv());

// In a request: an address the browser sends the file to. The web server never carries the file.
const plan = await planUpload(storage, { bucket: 'originals', key, contentType, byteSize, partSize });

// In a job: read what was uploaded, write what was made of it.
const original = await storage.get('originals', key);
await storage.put({ bucket: 'derivatives', key, body, contentType, cacheControl });
```

## Two buckets per environment

| Bucket | Holds | Who reads it |
|---|---|---|
| `originals` | what a studio uploaded, untouched | the application only, with a signature |
| `derivatives` | what the image pipeline made | the public, through `MEDIA_URL` |

A bucket's name must end in its environment (`…-preview`, `…-production`). The environment guard refuses anything else, so a preview cannot be pointed at production's files.

## An upload address is for one file

`presignPut` signs the file's type and its exact size into the address. A browser that sends another type or another size is refused by the store, not by us. The address works for fifteen minutes.

A large file goes in parts, each to its own address (`planUpload` with a `partSize`). The store joins them when the upload is completed, and the object does not exist before that.

## The local store

`src/local/` is a small S3-compatible server: put, get, head and delete an object, and a multipart upload. That is everything the adapter uses, and nothing more.

- It checks every signature itself, from the specification, and shares no code with the library that signs. A test holds it to the worked example in the S3 documentation.
- Reading from the public bucket needs no signature. Everything else does.
- A browser may upload only from the origins it is started with: the stand-in for a bucket's CORS rules.
- It enforces the hosted store's 5 MiB minimum for every part but the last.
- It accepts only keys made of letters, digits, `.`, `_`, `-` and `/`: the application makes its keys from ids.

It listens on 127.0.0.1, keeps its files in `.local/storage` for `pnpm dev`, and is never part of a deployment. Its fixed key pair in `@studio/config` is not a secret, and the environment guard refuses that pair outside development and test.

## Provisioning the hosted store

Once per environment, by an operator:

1. Create the two buckets, with names ending in the environment.
2. Give `originals` a CORS rule that allows `PUT` from the admin's origin, with the request header `content-type`, and exposes the response header `ETag`.
3. Serve `derivatives` on a public domain, and set `MEDIA_URL` to it.
4. Create an access key limited to these two buckets.
