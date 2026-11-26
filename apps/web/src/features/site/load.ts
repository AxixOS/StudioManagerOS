/**
 * What a request for a studio's public site resolves to. The studio is found
 * from the host name and from nothing the visitor sends; everything after that
 * goes through the command layer as a visitor, which reads live pages only.
 */
import { getEnv } from '@studio/config/env';
import { commands, type SiteMapDto, type SitePageDto } from '@studio/core';
import { isCommandError, type SiteVisitorActor } from '@studio/core/kernel';
import { hostNameOf, siteOrigin } from '@studio/core/site';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { getDatabase } from '@/server/database.ts';
import { getKernel } from '@/server/kernel.ts';
import { PREVIEW_COOKIE } from './preview.ts';

type Resolved =
  /** No studio answers on this host. */
  | { kind: 'unknown' }
  /** A studio's second host. Its site lives at `origin`. */
  | { kind: 'elsewhere'; origin: string }
  | { kind: 'site'; origin: string; visitor: SiteVisitorActor };

/** Which studio answers on a host. Asked once per request, however many parts of the page need it. */
const resolveHost = cache(async (requested: string): Promise<Resolved> => {
  const host = hostNameOf(requested);
  const found = host === undefined ? undefined : await getDatabase().siteForHost(host);
  if (host === undefined || found === undefined) return { kind: 'unknown' };

  const origin = siteOrigin(getEnv().APP_URL, found.primaryHost);
  if (found.primaryHost !== host) return { kind: 'elsewhere', origin };
  return {
    kind: 'site',
    origin,
    visitor: { kind: 'visitor', door: 'site', studioId: found.studioId },
  };
});

/** The visitor of the site on a host, built from the host alone: for a form that is handed in. */
export const siteVisitor = resolveHost;

export type SiteLoad =
  | { kind: 'unknown' }
  | { kind: 'elsewhere'; origin: string }
  /** `preview`: the newest versions are shown, to the holder of the site's preview link. */
  | { kind: 'site'; origin: string; view: SitePageDto; preview: boolean };

/** The address a request asked for, from the parts of its path. */
export const addressOf = (segments: readonly string[] | undefined): string =>
  `/${(segments ?? []).join('/')}`;

/** Everything the layout and the page need for one address. Read once per request. */
export const loadSite = cache(async (host: string, address: string): Promise<SiteLoad> => {
  const resolved = await resolveHost(host);
  if (resolved.kind !== 'site') return resolved;

  // Somebody who came through a preview link sees the drafts. Whether the link still
  // holds is decided by the command, every time: a link that has ended shows the live site.
  const secret = (await cookies()).get(PREVIEW_COOKIE)?.value;
  if (secret !== undefined) {
    try {
      const drafted = await getKernel().run(
        commands.site.previewPage,
        { path: address, token: secret },
        resolved.visitor,
      );
      if (drafted.status === 'done') {
        return { kind: 'site', origin: resolved.origin, view: drafted.output, preview: true };
      }
    } catch (error) {
      if (!isCommandError(error)) throw error;
    }
  }

  const result = await getKernel().run(commands.site.viewPage, { path: address }, resolved.visitor);
  if (result.status !== 'done') throw new Error('A read cannot become a proposal.');
  return { kind: 'site', origin: resolved.origin, view: result.output, preview: false };
});

export type SiteMapLoad =
  | { kind: 'unknown' }
  | { kind: 'elsewhere'; origin: string }
  | { kind: 'site'; origin: string; map: SiteMapDto };

/** The live pages of the site on a host, for its sitemap. */
export async function loadSiteMap(host: string): Promise<SiteMapLoad> {
  const resolved = await resolveHost(host);
  if (resolved.kind !== 'site') return resolved;
  const result = await getKernel().run(commands.site.viewMap, {}, resolved.visitor);
  if (result.status !== 'done') throw new Error('A read cannot become a proposal.');
  return { kind: 'site', origin: resolved.origin, map: result.output };
}

/** Which origin the site on a host is served from, without reading its pages. */
export const loadSiteOrigin = async (
  host: string,
): Promise<Exclude<Resolved, { kind: 'site' }> | { kind: 'site'; origin: string }> => {
  const resolved = await resolveHost(host);
  return resolved.kind === 'site' ? { kind: 'site', origin: resolved.origin } : resolved;
};

/**
 * Only a production site may be indexed. A preview or a local copy tells search
 * engines to stay out, so it can never compete with the real site.
 */
export const siteIsIndexable = (): boolean => getEnv().APP_ENV === 'production';

/** The address the public reads uploaded photographs from: the same for every studio's site. */
export const mediaUrl = (): string => getEnv().MEDIA_URL;
