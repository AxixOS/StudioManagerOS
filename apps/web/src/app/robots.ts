import type { MetadataRoute } from 'next';

/**
 * `robots.txt` of the app's own host. The admin is never meant for search
 * engines. A studio's site has its own, built per host.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
