import type { ReactNode } from 'react';
import type { SiteTranslate } from '../translator.ts';
import { PortalPage, portalButton, portalStatus } from './portal.tsx';

/**
 * Unsubscribing from a studio's marketing email (ADR 0059): the link in the
 * email leads here, and one press stops it. No sign-in, no script, and the
 * same page whatever the link names: nobody learns who is on a list.
 */
export function PortalUnsubscribe({
  studioName,
  done,
  action,
  t,
}: {
  studioName: string;
  done: boolean;
  action: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={t('portal.unsubscribe.title')}>
      {done ? (
        <p className={portalStatus} role="status">
          {t('portal.unsubscribe.done', { studio: studioName })}
        </p>
      ) : (
        <form method="post" action={action} className="grid gap-5">
          <p className="text-lg text-ink">{t('portal.unsubscribe.text', { studio: studioName })}</p>
          <input type="hidden" name="do" value="unsubscribe" />
          <button type="submit" className={`${portalButton} justify-self-start`}>
            {t('portal.unsubscribe.button')}
          </button>
        </form>
      )}
    </PortalPage>
  );
}
