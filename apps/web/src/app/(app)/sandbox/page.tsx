import { listSandboxSignInEmails } from '@studio/auth';
import { getEnv } from '@studio/config/env';
import { Button } from '@studio/ui/button';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SandboxMessages } from '@/features/members/sandbox-messages.tsx';
import { getDatabase } from '@/server/database.ts';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('members.sandbox.platformHeading') };
}

/**
 * The sandbox inbox of a preview deployment: the sign-in emails it captured
 * instead of sending. A preview has no mailbox, so this is how a reviewer gets
 * their link.
 *
 * It exists ONLY when the app runs as a preview. A preview's database is
 * guaranteed to hold seeded data only: the environment marker refuses a copy of
 * production (ADR 0024). Everywhere else this address does not exist.
 */
export default async function SandboxInboxPage() {
  if (getEnv().APP_ENV !== 'preview') notFound();
  const emails = await listSandboxSignInEmails(getDatabase());
  const t = await getTranslations();

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-5 py-16">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('members.sandbox.platformHeading')}
        </h1>
        <p className="text-muted-foreground">{t('members.sandbox.platformIntro')}</p>
      </div>
      <SandboxMessages emails={emails} />
      {/* An email is captured a moment after it is asked for, so a reviewer may arrive first. */}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Button variant="outline" asChild>
          <a href="/sandbox">{t('members.sandbox.again')}</a>
        </Button>
        <Button variant="link" className="h-auto p-0" asChild>
          <Link href="/sign-in">{t('members.sandbox.back')}</Link>
        </Button>
      </div>
    </main>
  );
}
