import { sitemapXml } from '@studio/site-blocks';
import { loadSiteMap, mediaUrl } from '@/features/site/load.ts';

export const dynamic = 'force-dynamic';

/** `sitemap.xml` of one studio's site: its live pages and their photographs, under its own host. */
export async function GET(
  _request: Request,
  { params }: RouteContext<'/site/[host]/sitemap.xml'>,
): Promise<Response> {
  const { host } = await params;
  const site = await loadSiteMap(host);
  if (site.kind === 'unknown') return new Response('Not found', { status: 404 });
  if (site.kind === 'elsewhere') return Response.redirect(`${site.origin}/sitemap.xml`, 308);
  return new Response(sitemapXml(site.origin, site.map, mediaUrl()), {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  });
}
