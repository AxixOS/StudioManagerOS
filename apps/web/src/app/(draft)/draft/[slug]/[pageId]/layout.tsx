import { lookCss, SiteFrame } from '@studio/site-blocks';
import type { Metadata, Viewport } from 'next';
import { getTranslations } from 'next-intl/server';
import { loadDraftPreview } from '@/features/site/editor/load.ts';
import '../../../../(site)/site.css';

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// What somebody is still writing is never for a search engine.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const STAY_ON_THE_PREVIEW =
  "document.addEventListener('click',function(event){" +
  "var link=event.target instanceof Element?event.target.closest('a'):null;" +
  'if(link)event.preventDefault();' +
  '},true);';

/**
 * The frame around a page's working copy, for the editor's preview. It lives on
 * the app's own host, behind the sign-in, and has its own root layout: the page
 * is drawn with the public site's stylesheet and the studio's look, by the one
 * renderer, and nothing of the admin's styles reaches it.
 */
export default async function DraftLayout({
  children,
  params,
}: LayoutProps<'/draft/[slug]/[pageId]'>) {
  const { slug, pageId } = await params;
  const preview = await loadDraftPreview(slug, pageId);

  if (preview === undefined) {
    // No such page, or not this person's to edit. The page below says so, with a 404.
    return (
      <html lang="en">
        <body style={{ fontFamily: 'system-ui, sans-serif', padding: '4rem 1.5rem' }}>
          <main style={{ maxWidth: '32rem', margin: '0 auto', textAlign: 'center' }}>
            {children}
          </main>
        </body>
      </html>
    );
  }

  const { site, page } = preview.view;
  const t = preview.issues.length === 0 ? undefined : await getTranslations();
  return (
    <html lang={site.locale} data-layout={site.look.layout}>
      <head>
        {/* Built from a fixed table of colours by the look's key, never from text a studio typed. */}
        <style dangerouslySetInnerHTML={{ __html: lookCss(site.look) }} />
      </head>
      <body>
        {t !== undefined && (
          // The platform speaking to the studio's own people, so in plain colours of its own
          // and not in the studio's look: nobody should take it for part of the page.
          <aside
            aria-label={t('site.preview.label')}
            style={{
              background: '#14110f',
              color: '#ffffff',
              font: '500 0.875rem/1.4 system-ui, sans-serif',
              padding: '0.625rem 1rem',
              textAlign: 'center',
            }}
          >
            {t('site.editor.preview.older', { count: preview.issues.length })}
          </aside>
        )}
        <SiteFrame site={site} page={page}>
          {children}
        </SiteFrame>
        {/*
          A link here would leave the preview for an address the app's host does not serve.
          Links stay what they are, so a keyboard and a screen reader find them as on the
          live page, but following one does nothing. A fixed line of script, with nothing
          a studio typed in it.
        */}
        <script dangerouslySetInnerHTML={{ __html: STAY_ON_THE_PREVIEW }} />
      </body>
    </html>
  );
}
