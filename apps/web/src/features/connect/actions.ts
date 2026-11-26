'use server';

import { chooseStudio } from '@studio/auth';
import { headers } from 'next/headers';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getAuth } from '@/server/auth.ts';
import { getDatabase } from '@/server/database.ts';
import { requireUser } from '@/server/session.ts';

/** The signed query of the authorization the page is part of, as the page's address carries it. */
const oauthQuerySchema = z.string().min(1).max(8_192);

/**
 * Picks the studio an MCP client may act in, for this sign-in, and carries the
 * authorization on (ADR 0057). Only a studio the person works for can be picked.
 */
export async function chooseStudioAction(
  studioId: string,
  oauthQuery: string,
): Promise<{ status: 'error'; code: string }> {
  const person = await requireUser('/start');
  const query = oauthQuerySchema.safeParse(oauthQuery);
  if (!z.uuid().safeParse(studioId).success || !query.success) {
    return { status: 'error', code: 'invalid_input' };
  }
  const asked = await headers();
  const session = await getAuth().api.getSession({ headers: asked });
  if (session === null) return { status: 'error', code: 'forbidden' };
  const chosen = await chooseStudio(getDatabase(), {
    sessionId: session.session.id,
    userId: person.id,
    studioId,
    now: new Date(),
  });
  if (!chosen) return { status: 'error', code: 'forbidden' };
  const next = await getAuth().api.oauth2Continue({
    body: { postLogin: true, oauth_query: query.data },
    headers: asked,
  });
  // The next step of the authorization, or the client’s own address: the auth library decides it.
  redirect(next.url as Route);
}

/** The person lets the MCP client in, or does not (ADR 0057). The auth library carries on either way. */
export async function consentAction(
  accept: boolean,
  oauthQuery: string,
): Promise<{ status: 'error'; code: string }> {
  await requireUser('/start');
  const query = oauthQuerySchema.safeParse(oauthQuery);
  if (!query.success) return { status: 'error', code: 'invalid_input' };
  const answered = await getAuth().api.oauth2Consent({
    body: { accept, oauth_query: query.data },
    headers: await headers(),
  });
  redirect(answered.url as Route);
}
