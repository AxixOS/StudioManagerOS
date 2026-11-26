/**
 * Unsubscribing from a studio's marketing email (ADR 0059), on the portal's
 * addresses but without a sign-in: the link in the email is the key. The
 * command answers the same for any token, and so does the page.
 */
import { commands } from '@studio/core';
import { PortalUnsubscribe, siteTranslator } from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';
import { page, type PortalAnswer, type PortalContext } from './portal-answer.tsx';

const UNSUBSCRIBE = /^\/_portal\/unsubscribe\/([a-z0-9]{26})$/;

export const unsubscribeTokenOf = (address: string): string | undefined =>
  UNSUBSCRIBE.exec(address)?.[1];

export function unsubscribePage(address: string, ctx: PortalContext, done: boolean): PortalAnswer {
  const t = siteTranslator(ctx.locale);
  return page(
    t('portal.unsubscribe.title'),
    <PortalUnsubscribe studioName={ctx.studioName} done={done} action={address} t={t} />,
  );
}

export async function unsubscribe(
  token: string,
  address: string,
  ctx: PortalContext,
): Promise<PortalAnswer> {
  await getKernel().run(commands.message.unsubscribe, { token }, ctx.visitor);
  return unsubscribePage(address, ctx, true);
}
