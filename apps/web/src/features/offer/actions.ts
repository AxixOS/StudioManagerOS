'use server';

import { commands } from '@studio/core';
import { parseAmount } from '@studio/core/money';
import { revalidatePath } from 'next/cache';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const screen = (slug: string): string => `/studio/${slug}/setup/services`;

/**
 * Adds a service, or changes one. A price arrives the way a person types it
 * ("290,50") and leaves this action as whole minor units with a currency.
 * What cannot be read as one amount is given back to the form, never rounded.
 */
export async function saveServiceAction(
  slug: string,
  serviceId: string | null,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const kind = text(form, 'priceKind');
  let price: { kind: string; amountMinor: number; currency: string } | null = null;
  if (kind !== 'none') {
    const typed = text(form, 'amount');
    const currency = text(form, 'currency');
    const amountMinor = parseAmount(typed, currency);
    if (amountMinor === undefined) {
      return {
        status: 'error',
        code: 'invalid_input',
        fields: { amount: typed.trim() === '' ? 'price_missing' : 'price_unreadable' },
      };
    }
    price = { kind, amountMinor, currency };
  }
  // The texts arrive from the browser as they were typed; the command checks all of it.
  const service = { name: text(form, 'name'), description: text(form, 'description'), price };
  try {
    const result =
      serviceId === null
        ? await getKernel().run(commands.service.add, service as never, actor)
        : await getKernel().run(commands.service.update, { ...service, serviceId } as never, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
  } catch (error) {
    return failure(error);
  }
  revalidatePath(screen(slug));
  return { status: 'done' };
}

/** Takes a service off the list. It is kept, and can be put back. */
export async function removeServiceAction(slug: string, serviceId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.service.remove, { serviceId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(screen(slug));
  return { status: 'done' };
}

/** The Undo of a removal, and "Put back" in the list of what was removed. */
export async function restoreServiceAction(slug: string, serviceId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.service.restore, { serviceId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(screen(slug));
  return { status: 'done' };
}
