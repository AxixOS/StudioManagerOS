import { robotsTxt } from '@studio/site-blocks';
import { loadSiteOrigin, siteIsIndexable } from '@/features/site/load.ts';

export const dynamic = 'force-dynamic';

/** `robots.txt` of one studio's site. It names that site's own sitemap and no other. */
export async function GET(
  _request: Request,
  { params }: RouteContext<'/site/[host]/robots.txt'>,
): Promise<Response> {
  const { host } = await params;
  const site = await loadSiteOrigin(host);
  if (site.kind === 'unknown') return new Response('Not found', { status: 404 });
  if (site.kind === 'elsewhere') return Response.redirect(`${site.origin}/robots.txt`, 308);
  return new Response(robotsTxt(site.origin, siteIsIndexable()), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}
