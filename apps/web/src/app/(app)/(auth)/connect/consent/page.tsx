import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { studioOfSession } from '@studio/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { ConsentButtons } from '@/features/connect/connect-forms.tsx';
import { getAuth } from '@/server/auth.ts';
import { getDatabase } from '@/server/database.ts';
import { membershipsOf, requireUser } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('connect.consent.title') };
}

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * While an MCP client signs a person in (ADR 0057): the person lets it act in
 * the studio, or not. The page shows what the client says it is, which nothing
 * proves, and the host the answer goes to, which is what can be checked.
 */
export default async function ConnectConsentPage({ searchParams }: PageProps<'/connect/consent'>) {
  const person = await requireUser('/start');
  const query = await searchParams;
  const t = await getTranslations();
  const auth = getAuth();

  const signed = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const each of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      signed.append(key, each);
    }
  }
  const valid = await verifyOAuthQueryParams(signed.toString(), (await auth.$context).secret);
  const clientId = first(query.client_id);
  const redirectUri = first(query.redirect_uri);
  const asked = await headers();
  const session = await auth.api.getSession({ headers: asked });
  const studioId =
    session === null
      ? undefined
      : await studioOfSession(getDatabase(), person.id, session.session.id);
  const studio = (await membershipsOf(person.id)).find((each) => each.studioId === studioId);

  let client: { client_name?: string } | undefined;
  if (valid && clientId !== undefined) {
    client = await auth.api
      .getOAuthClientPublic({ query: { client_id: clientId }, headers: asked })
      .catch(() => undefined);
  }
  let host: string | undefined;
  try {
    host = redirectUri === undefined ? undefined : new URL(redirectUri).host || redirectUri;
  } catch {
    host = undefined;
  }

  const ready =
    valid && client !== undefined && studio !== undefined && host !== undefined
      ? { name: client.client_name ?? clientId ?? '', studio: studio.name, host }
      : undefined;
  return (
    <main className="mx-auto grid max-w-md gap-6 px-5 py-16 sm:py-24">
      <h1 className="text-3xl font-semibold tracking-tight">{t('connect.consent.heading')}</h1>
      <Card>
        <CardContent className="grid gap-4 pt-6">
          {ready === undefined ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t('connect.consent.expired')}
            </p>
          ) : (
            <>
              <p>{t('connect.consent.ask', { client: ready.name, studio: ready.studio })}</p>
              <dl className="grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
                <dt className="text-muted-foreground">{t('connect.consent.answersTo')}</dt>
                <dd className="break-all font-medium">{ready.host}</dd>
                <dt className="text-muted-foreground">{t('connect.consent.studio')}</dt>
                <dd>{ready.studio}</dd>
              </dl>
              <p className="text-sm text-muted-foreground">{t('connect.consent.what')}</p>
              <p className="text-sm text-muted-foreground">{t('connect.consent.claims')}</p>
              <ConsentButtons />
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
