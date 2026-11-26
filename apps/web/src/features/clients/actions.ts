'use server';

import { commands } from '@studio/core';
import type { ImportRow } from '@studio/core/clients';
import { revalidatePath } from 'next/cache';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

type Failed = FormState & { status: 'error' };
const screens = (slug: string): string => `/studio/${slug}/clients`;
const refresh = (slug: string): void => {
  revalidatePath(screens(slug), 'layout');
};
const orNull = (value: string): string | null => (value === '' ? null : value);

/** What a person typed about a client, as the command reads it. The command checks all of it. */
const clientOf = (form: FormData) => ({
  firstName: text(form, 'firstName'),
  lastName: text(form, 'lastName'),
  email: orNull(text(form, 'email')),
  phone: orNull(text(form, 'phone')),
  street: orNull(text(form, 'street')),
  postcode: orNull(text(form, 'postcode')),
  city: orNull(text(form, 'city')),
  country: orNull(text(form, 'country')),
  companyId: orNull(text(form, 'companyId')),
  leadSourceId: orNull(text(form, 'leadSourceId')),
  notes: orNull(text(form, 'notes')),
});

/** Adds a client, or changes one. Answers with the client's id, so a new one can be opened. */
export async function saveClientAction(
  slug: string,
  clientId: string | null,
  form: FormData,
): Promise<{ status: 'done'; clientId: string } | Failed> {
  const { actor } = await requireMember(slug);
  const client = clientOf(form);
  try {
    const result =
      clientId === null
        ? await getKernel().run(commands.client.add, client, actor)
        : await getKernel().run(
            commands.client.update,
            // The status arrives as the browser sent it; the command checks it.
            { clientId, client, status: text(form, 'status') as 'active' },
            actor,
          );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    refresh(slug);
    return { status: 'done', clientId: result.output.id };
  } catch (error) {
    return failure(error) as Failed;
  }
}

export async function removeClientAction(slug: string, clientId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.client.remove, { clientId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

export async function restoreClientAction(slug: string, clientId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.client.restore, { clientId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Merges one client into another. Answers with the merge, so the toast can offer Undo. */
export async function mergeClientsAction(
  slug: string,
  survivorId: string,
  mergedId: string,
): Promise<{ status: 'done'; mergeId: string } | Failed> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.client.merge, { survivorId, mergedId }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    refresh(slug);
    return { status: 'done', mergeId: result.output.mergeId };
  } catch (error) {
    return failure(error) as Failed;
  }
}

export async function unmergeAction(slug: string, mergeId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.client.unmerge, { mergeId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Adds a company, or changes one. */
export async function saveCompanyAction(
  slug: string,
  companyId: string | null,
  form: FormData,
): Promise<{ status: 'done'; companyId: string } | Failed> {
  const { actor } = await requireMember(slug);
  const company = {
    name: text(form, 'name'),
    vatId: orNull(text(form, 'vatId')),
    email: orNull(text(form, 'email')),
    phone: orNull(text(form, 'phone')),
    street: orNull(text(form, 'street')),
    postcode: orNull(text(form, 'postcode')),
    city: orNull(text(form, 'city')),
    country: orNull(text(form, 'country')),
    notes: orNull(text(form, 'notes')),
  };
  try {
    const result =
      companyId === null
        ? await getKernel().run(commands.company.add, company, actor)
        : await getKernel().run(commands.company.update, { ...company, companyId }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    refresh(slug);
    return { status: 'done', companyId: result.output.id };
  } catch (error) {
    return failure(error) as Failed;
  }
}

export async function setCompanyRemovedAction(
  slug: string,
  companyId: string,
  removed: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(
      removed ? commands.company.remove : commands.company.restore,
      { companyId },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

export type ImportCheck =
  | {
      status: 'done';
      counts: { add: number; known: number; unreadable: number };
      rows: {
        line: number;
        state: 'new' | 'known' | 'repeated' | 'no-name' | 'email-invalid';
        name: string;
        email: string | null;
        known?: { id: string; name: string };
      }[];
    }
  | Failed;

/** What importing these rows would do. Writes nothing. */
export async function checkImportAction(slug: string, rows: ImportRow[]): Promise<ImportCheck> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.client.importCheck, { rows }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', ...result.output };
  } catch (error) {
    return failure(error) as Failed;
  }
}

export async function importAction(
  slug: string,
  rows: ImportRow[],
): Promise<{ status: 'done'; importId: string; added: number } | Failed> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.client.import, { rows }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    refresh(slug);
    return { status: 'done', importId: result.output.importId, added: result.output.counts.add };
  } catch (error) {
    return failure(error) as Failed;
  }
}

export async function undoImportAction(
  slug: string,
  importId: string,
): Promise<{ status: 'done'; removed: number; kept: number } | Failed> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.client.importUndo, { importId }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    refresh(slug);
    return { status: 'done', ...result.output };
  } catch (error) {
    return failure(error) as Failed;
  }
}
