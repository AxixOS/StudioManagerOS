/**
 * The two names a preview link uses on a studio's host. The link itself is
 * `https://<studio's host>/?preview=<secret>`: the proxy moves the secret into
 * the cookie and takes it out of the address, and the page asks the command
 * layer whether it still opens anything (ADR 0036).
 */
export const PREVIEW_PARAM = 'preview';
export const PREVIEW_COOKIE = 'site-preview';
