import type { ReactNode } from 'react';
import { CONTAINER } from '../parts/section.tsx';
import type { SiteTranslate } from '../translator.ts';

/** Where a visitor's choice is kept, in their own browser. Nothing else is stored. */
export const CONSENT_KEY = 'site-consent';

/**
 * All the script the consent notice runs, written out in full so anybody can
 * read it (ADR 0041). Until a visitor says yes, nothing is loaded from Google:
 *
 *   - the notice is in the page but hidden; this shows it while no choice is kept
 *   - "Accept" keeps the choice and only then loads the studio's analytics
 *   - "Decline" keeps the choice and removes any analytics cookie a yes left behind
 *   - "Cookie settings" at the end of every page shows the notice again
 *
 * Without any script there is no notice and no analytics: nothing to ask about.
 */
export const CONSENT_SCRIPT =
  '(function(){' +
  "var b=document.getElementById('site-consent');if(!b)return;" +
  "var id=b.getAttribute('data-id');var k='" +
  CONSENT_KEY +
  "';" +
  'function load(){if(window.__siteAnalytics)return;window.__siteAnalytics=1;' +
  'window.dataLayer=window.dataLayer||[];' +
  'window.gtag=function(){window.dataLayer.push(arguments);};' +
  "window.gtag('js',new Date());window.gtag('config',id);" +
  "var s=document.createElement('script');s.async=true;" +
  "s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);" +
  'document.head.appendChild(s);}' +
  'function forget(){var c=document.cookie.split(";");for(var i=0;i<c.length;i++){' +
  "var n=c[i].split('=')[0].trim();if(n.indexOf('_ga')===0){" +
  "document.cookie=n+'=; Max-Age=0; path=/';" +
  "document.cookie=n+'=; Max-Age=0; path=/; domain=.'+location.hostname;}}}" +
  'var v=null;try{v=localStorage.getItem(k);}catch(e){}' +
  "if(v==='granted')load();else if(v!=='denied')b.hidden=false;" +
  "b.addEventListener('click',function(e){" +
  "var t=e.target instanceof Element?e.target.closest('button[data-consent]'):null;" +
  "if(!t)return;var c=t.getAttribute('data-consent');" +
  'try{localStorage.setItem(k,c);}catch(e){}' +
  "b.hidden=true;if(c==='granted')load();else forget();});" +
  "var o=document.querySelectorAll('[data-consent-open]');" +
  'for(var j=0;j<o.length;j++){o[j].hidden=false;' +
  "o[j].addEventListener('click',function(){b.hidden=false;var f=b.querySelector('button');if(f)f.focus();});}" +
  '})();';

interface ConsentProps {
  analyticsId: string;
  t: SiteTranslate;
  /** The privacy policy in this language, if the studio has given its profile. */
  privacyPath: string | undefined;
}

/**
 * The question a site with analytics asks before it measures anything. Fixed
 * at the bottom of the screen, so it moves nothing on the page when it shows.
 */
export function ConsentNotice({ analyticsId, t, privacyPath }: ConsentProps): ReactNode {
  return (
    <>
      <section
        id="site-consent"
        data-id={analyticsId}
        aria-label={t('consent.label')}
        hidden
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card text-ink shadow-lg"
      >
        <div className={`${CONTAINER} flex flex-wrap items-center gap-x-6 gap-y-3 py-4`}>
          <p className="min-w-0 flex-1 text-base">
            {t('consent.text')}{' '}
            {privacyPath !== undefined && (
              <a href={privacyPath} className="underline underline-offset-4 hover:text-brand">
                {t('consent.more')}
              </a>
            )}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              data-consent="denied"
              className="inline-flex min-h-11 items-center rounded-site border border-line px-5 font-semibold hover:border-brand"
            >
              {t('consent.decline')}
            </button>
            <button
              type="button"
              data-consent="granted"
              className="inline-flex min-h-11 items-center rounded-site bg-brand px-5 font-semibold text-on-brand hover:bg-brand-strong"
            >
              {t('consent.accept')}
            </button>
          </div>
        </div>
      </section>
      <script dangerouslySetInnerHTML={{ __html: CONSENT_SCRIPT }} />
    </>
  );
}
