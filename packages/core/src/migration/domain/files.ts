/**
 * Where an old file lies in the old system's object store (ADR 0062). The old
 * rows name a file by its key, or by an address with the bucket in it: B2's
 * own (`/file/<bucket>/<key>`) or a path-style one (`/<bucket>/<key>`).
 */
export function oldFileKey(named: string, bucket: string): string | undefined {
  const text = named.trim();
  if (text === '') return undefined;
  if (!URL.canParse(text)) return text.replace(/^\/+/, '');
  const path = decodeURIComponent(new URL(text).pathname).replace(/^\/+/, '');
  for (const prefix of [`file/${bucket}/`, `${bucket}/`]) {
    if (path.startsWith(prefix)) return path.slice(prefix.length);
  }
  return path === '' ? undefined : path;
}
