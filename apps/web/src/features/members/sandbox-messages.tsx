import { Card, CardContent } from '@studio/ui/card';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

export interface CapturedEmail {
  id: string;
  to: string;
  subject: string;
  text: string;
  capturedAt: Date;
}

const URL_PATTERN = /(https?:\/\/[^\s<>"]+)/g;

/** The plain-text body, with its addresses as links so a reviewer can follow them. */
function withLinks(text: string): ReactNode[] {
  return text.split(URL_PATTERN).map((part, index) =>
    index % 2 === 1 ? (
      // Captured emails come from our own templates, and the body is plain text.
      <a key={index} href={part} className="font-medium break-all underline underline-offset-4">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** Emails an environment captured instead of sending, newest first. */
export async function SandboxMessages({ emails }: { emails: CapturedEmail[] }) {
  const t = await getTranslations();
  const format = await getFormatter();

  if (emails.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('members.sandbox.none')}</p>;
  }
  return (
    <ul className="grid gap-4">
      {emails.map((email) => (
        <li key={email.id}>
          <Card aria-label={email.subject}>
            <CardContent className="grid gap-3">
              <dl className="grid gap-1 text-sm">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{t('members.sandbox.to')}</dt>
                  <dd className="font-medium">{email.to}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{t('members.sandbox.subject')}</dt>
                  <dd className="font-medium">{email.subject}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{t('members.sandbox.captured')}</dt>
                  <dd>
                    {format.dateTime(email.capturedAt, { dateStyle: 'medium', timeStyle: 'short' })}
                  </dd>
                </div>
              </dl>
              <p className="rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">
                {withLinks(email.text)}
              </p>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}
