import { getEnv } from '@studio/config/env';
import { addressLeadsTo, routeRequest } from '@studio/core/site';
import { NextResponse, type NextRequest } from 'next/server';
import { PREVIEW_COOKIE, PREVIEW_PARAM } from '@/features/site/preview.ts';
import { whereItLeads } from '@/server/address-book.ts';

/**
 * Runs in front of every request and decides, from the host name alone, which
 * part of the product answers (architecture §5):
 *
 *   the app's own host   → the admin, untouched
 *   any other host       → that studio's public site, by an internal route
 *
 * Whether a studio really answers on the host is found out by the page, which
 * then says 404 itself. The rule is a pure function with its own tests
 * (`routeRequest`); this file only applies its answer.
 *
 * The proxy asks the database one thing and nothing else (ADR 0038): where an
 * address of a studio's site leads now. A page that moved, an address of the
 * website a studio had before and another spelling of a page's address are
 * answered here with a 301, before any page is drawn. A page cannot do that: it
 * can only send a temporary redirect or a 308.
 */
/**
 * Another address on the host that was asked, with what followed the address (a
 * campaign's tags, say) carried along. Written out afresh: a copy of the
 * request's own address remembers that it ended in a slash and would put the
 * slash back, which sends a visitor round in a circle.
 */
const sameSite = (request: NextRequest, path: string): URL =>
  new URL(`${path}${request.nextUrl.search}`, request.nextUrl.origin);

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const route = routeRequest({
    host: request.headers.get('host'),
    pathname: request.nextUrl.pathname,
    appUrl: getEnv().APP_URL,
  });
  switch (route.kind) {
    case 'app': {
      // One spelling per address in the admin too: no slash at the end. The framework
      // did this itself until the site's old addresses needed the slash left alone.
      const { pathname } = request.nextUrl;
      if (pathname.length > 1 && pathname.endsWith('/')) {
        return NextResponse.redirect(sameSite(request, pathname.replace(/\/+$/, '') || '/'), 308);
      }
      return NextResponse.next();
    }
    case 'not-found':
      return new NextResponse('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex' },
      });
    case 'site': {
      // A preview link carries a secret. It is moved into a cookie at once, so it does
      // not stay in the address bar, in the history or in a link somebody copies.
      const secret = request.nextUrl.searchParams.get(PREVIEW_PARAM);
      if (secret !== null) {
        const clean = request.nextUrl.clone();
        clean.searchParams.delete(PREVIEW_PARAM);
        const response = NextResponse.redirect(clean, 303);
        if (/^[A-Za-z0-9_-]{16,200}$/.test(secret)) {
          response.cookies.set(PREVIEW_COOKIE, secret, {
            httpOnly: true,
            sameSite: 'lax',
            secure: clean.protocol === 'https:',
            path: '/',
            maxAge: 60 * 60,
          });
        } else {
          // Anything else, `?preview=off` among it, ends the preview.
          response.cookies.delete(PREVIEW_COOKIE);
        }
        return response;
      }
      // Only what a visitor or a search engine reads is sent on. A form that is posted
      // is never redirected: a 301 would turn it into a request for a page.
      if (request.method === 'GET' || request.method === 'HEAD') {
        const { host } = route;
        const elsewhere = await addressLeadsTo(request.nextUrl.pathname, (key) =>
          whereItLeads(host, key),
        );
        if (elsewhere !== undefined) {
          const moved = sameSite(request, elsewhere);
          return NextResponse.redirect(moved, 301);
        }
      }
      const target = request.nextUrl.clone();
      target.pathname = route.rewrite;
      return NextResponse.rewrite(target);
    }
  }
}

export const config = {
  // Everything except the framework's own files and the demo pictures, which are the same on every host.
  matcher: ['/((?!_next/|demo-media/).*)'],
};
