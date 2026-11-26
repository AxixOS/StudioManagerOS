/**
 * Which part of the product a request is for, decided from its host name
 * (architecture §5). The app's own host is the admin; every other host is a
 * studio's public site.
 *
 * This runs in front of every request, so it does no I/O: whether a studio
 * really answers on a host is found out later, by the page. What is decided
 * here is only where the request goes, and that a host name is a host name.
 */

/** The internal route a request for a studio's site is rewritten to. It cannot be asked for directly. */
export const SITE_ROUTE = '/site';

const LABEL = '[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?';
const HOST_NAME = new RegExp(`^(?=.{1,253}$)${LABEL}(\\.${LABEL})*$`);

/**
 * The host name in a `Host` header: lower case, without port or trailing dot.
 * `undefined` for anything that is not a plain host name, so a crafted header
 * can never become part of a path.
 */
export function hostNameOf(header: string | null | undefined): string | undefined {
  if (header === null || header === undefined) return undefined;
  const name = header
    .trim()
    .toLowerCase()
    .replace(/:\d{1,5}$/, '')
    .replace(/\.$/, '');
  return HOST_NAME.test(name) ? name : undefined;
}

export type SiteRoute =
  /** The app's own host: the admin, sign-in and the health check. */
  | { kind: 'app' }
  /** Nothing is served here: a header that is no host name, or the internal route asked for directly. */
  | { kind: 'not-found' }
  /** A studio's host. The request is served by the internal route at `rewrite`. */
  | { kind: 'site'; host: string; rewrite: string };

export function routeRequest(request: {
  host: string | null;
  pathname: string;
  /** The app's own address, e.g. `https://app.example.com`. */
  appUrl: string;
}): SiteRoute {
  const host = hostNameOf(request.host);
  if (host === undefined) return { kind: 'not-found' };

  if (host === new URL(request.appUrl).hostname) {
    const internal =
      request.pathname === SITE_ROUTE || request.pathname.startsWith(`${SITE_ROUTE}/`);
    return internal ? { kind: 'not-found' } : { kind: 'app' };
  }
  const rest = request.pathname === '/' ? '' : request.pathname;
  return { kind: 'site', host, rewrite: `${SITE_ROUTE}/${host}${rest}` };
}

/**
 * Where a studio's site lives, as an origin: the studio's host with the app's
 * scheme and port. In production that is `https://<host>`; on this machine it
 * is `http://<host>:3000`.
 */
export function siteOrigin(appUrl: string, host: string): string {
  const app = new URL(appUrl);
  return `${app.protocol}//${host}${app.port === '' ? '' : `:${app.port}`}`;
}
