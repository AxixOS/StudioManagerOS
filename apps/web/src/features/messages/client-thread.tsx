import { getTranslations } from 'next-intl/server';

/**
 * A client's emails with the studio, oldest first, and their open tasks (ADR
 * 0059): what the studio sent and what the client wrote back. What a client
 * wrote is shown as text, never as markup, and never acted on.
 */
export async function ClientThread({
  messages,
  tasks,
  locale,
  timeZone,
}: {
  messages: {
    id: string;
    direction: 'in' | 'out';
    from: string;
    subject: string;
    text: string;
    at: string;
  }[];
  tasks: { id: string; title: string; dueOn: string | null }[] | null;
  locale: string;
  timeZone: string;
}) {
  const t = await getTranslations();
  const at = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
      new Date(iso),
    );
  return (
    <>
      <section aria-labelledby="client-thread" className="grid gap-3">
        <h2 id="client-thread" className="text-lg font-semibold">
          {t('messages.thread.heading')}
        </h2>
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('messages.thread.none')}</p>
        ) : (
          <ol className="grid gap-2">
            {messages.map((message) => (
              <li
                key={message.id}
                className={`grid gap-1 rounded-lg border p-3 text-sm ${message.direction === 'in' ? 'bg-muted/40' : ''}`}
              >
                <p className="min-w-0 break-words text-muted-foreground">
                  {message.direction === 'in' ? t('messages.thread.in') : t('messages.thread.out')}
                  {' · '}
                  {at(message.at)}
                </p>
                <p className="min-w-0 break-words font-medium">{message.subject}</p>
                <p className="min-w-0 whitespace-pre-line break-words">{message.text}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
      {tasks !== null && (
        <section aria-labelledby="client-tasks" className="grid gap-3">
          <h2 id="client-tasks" className="text-lg font-semibold">
            {t('tasks.client.heading')}
          </h2>
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('tasks.list.none')}</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {tasks.map((task) => (
                <li key={task.id}>
                  {task.title}
                  {task.dueOn !== null && ` · ${task.dueOn}`}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
