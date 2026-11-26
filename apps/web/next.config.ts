import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const config: NextConfig = {
  poweredByHeader: false,
  typedRoutes: true,
  // On this machine a studio's public site is served on `<slug>.localhost`. The
  // development server only accepts its own files being asked for from hosts named here.
  allowedDevOrigins: ['*.localhost'],
  // The framework would answer `/galerie/` with a 308 to `/galerie` before anything of ours
  // runs. An old address of a studio's website often ends in a slash, and it has to be
  // answered with one 301 to where it leads now (ADR 0038). So the proxy takes this over:
  // for a studio's site by that rule, and for the admin exactly as the framework did.
  skipTrailingSlashRedirect: true,
};

export default withNextIntl(config);
