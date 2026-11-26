/**
 * A form posted to a page of a studio's site (ADR 0045). The page's own route
 * hands the request here; this reads the fields under the names the form block
 * writes them under, runs `lead.submit` as the visitor, and says what to answer:
 *
 *   sent      back to the page with the thank-you in place of the form (303)
 *   returned  the page again, with what was typed and what is wrong (422)
 *   ignored   back to the page as it was (303): no form of that name is there
 *
 * Whatever the spam rules decided, a form that was read is "sent": a bot learns
 * nothing from the answer.
 */
import { getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import { isCommandError, type SiteVisitorActor } from '@studio/core/kernel';
import { campaignFrom, readStamp, senderOf, signStamp } from '@studio/core/leads';
import type { Block } from '@studio/core/site';
import { FORM_FIELDS, type FormContext, type FormFields } from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';

/** A block's id as the block vocabulary writes it; anything else names no block. */
const BLOCK_ID = /^[a-z][a-z0-9-]{0,39}$/;

/** The query parameter that says which form was just sent. */
export const SENT_PARAM = 'sent';

export type FormAnswer =
  | { kind: 'sent'; block: string }
  | { kind: 'returned'; returned: NonNullable<FormContext['returned']> }
  | { kind: 'ignored' };

/** What the forms of a page need when it is drawn for a visitor. */
export function formContextFor(url: URL, address: string, now: Date): FormContext {
  const campaign = campaignFrom(url.searchParams) ?? {};
  const sent = url.searchParams.get(SENT_PARAM);
  return {
    action: address,
    stamp: signStamp(getEnv().AUTH_SECRET, now),
    campaign,
    ...(sent !== null && BLOCK_ID.test(sent) ? { sent } : {}),
  };
}

const text = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

const orNull = (value: string): string | null => (value.trim() === '' ? null : value);

/** The input's fields by the names the form block uses, for handing a form back. */
const FIELD_OF_INPUT: Record<string, keyof FormFields> = {
  name: 'name',
  email: 'email',
  phone: 'phone',
  company: 'company',
  preferredDate: 'preferredDate',
  message: 'message',
};

export async function handInForm(
  request: Request,
  data: FormData,
  address: string,
  blocks: readonly Block[],
  visitor: SiteVisitorActor,
): Promise<FormAnswer> {
  const blockId = text(data, FORM_FIELDS.block);
  const block = blocks.find((candidate) => candidate.id === blockId);
  // Only a form that stands on this page can be handed in here.
  if (block?.type !== 'form') return { kind: 'ignored' };

  const now = new Date();
  const secret = getEnv().AUTH_SECRET;
  const campaign = Object.fromEntries(
    [...data.entries()].flatMap(([name, value]) =>
      name.startsWith('utm_') && typeof value === 'string' ? [[name, value]] : [],
    ),
  );
  const values: Partial<Record<keyof FormFields, string>> = {
    name: text(data, FORM_FIELDS.name),
    email: text(data, FORM_FIELDS.email),
    phone: text(data, FORM_FIELDS.phone),
    company: text(data, FORM_FIELDS.company),
    preferredDate: text(data, FORM_FIELDS.preferredDate),
    message: text(data, FORM_FIELDS.message),
  };
  const sender = senderOf(secret, request.headers, now);
  try {
    await getKernel().run(
      commands.lead.submit,
      {
        form: block.form,
        name: values.name ?? '',
        email: values.email ?? '',
        phone: orNull(values.phone ?? ''),
        company: orNull(values.company ?? ''),
        message: orNull(values.message ?? ''),
        preferredDate: orNull(values.preferredDate ?? ''),
        pagePath: address,
        campaign: campaignFrom(new URLSearchParams(campaign)),
        hiddenField: text(data, FORM_FIELDS.hidden).slice(0, 2_000),
        filledInMs: readStamp(secret, text(data, FORM_FIELDS.stamp), now),
      },
      sender === undefined ? visitor : { ...visitor, sender },
    );
    return { kind: 'sent', block: block.id };
  } catch (error) {
    if (!isCommandError(error, 'invalid_input')) throw error;
    const problems: Partial<Record<keyof FormFields, string>> = {};
    for (const issue of error.issues) {
      const field = FIELD_OF_INPUT[issue.path.split('.')[0] ?? ''];
      if (field !== undefined && problems[field] === undefined) problems[field] = issue.code;
    }
    return { kind: 'returned', returned: { block: block.id, values, problems } };
  }
}
