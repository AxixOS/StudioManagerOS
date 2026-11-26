import type { RunDto } from '@studio/core';
import { getFormatter, getTranslations } from 'next-intl/server';

type Line = RunDto['feed'][number]['line'];

/**
 * What the reader has done so far, oldest first, each line with the time it
 * was written. It is a log: a screen reader is told about a new line when it
 * arrives.
 */
export async function ProgressFeed({
  run,
  timeZone,
  working,
}: {
  run: RunDto;
  /** The studio's time zone, for the time of each line. */
  timeZone: string;
  working: boolean;
}) {
  const t = await getTranslations();
  const format = await getFormatter();
  const time = (iso: string): string =>
    format.dateTime(new Date(iso), { timeStyle: 'medium', timeZone });

  // One line of the feed as a sentence. The job wrote a code and counted facts; the
  // words are chosen here, in the reader's language. Every number is one the job counted.
  const sentence = (line: Line): string => {
    switch (line.code) {
      case 'reading':
        return t('onboarding.feed.lines.reading', line.facts);
      case 'read':
        return t('onboarding.feed.lines.read', line.facts);
      case 'services':
        return t('onboarding.feed.lines.services', {
          total: line.facts.names.length + line.facts.more,
          names: line.facts.names.join(', '),
          more: line.facts.more,
          priced: line.facts.priced,
        });
      case 'left_out':
        return t('onboarding.feed.lines.leftOut', line.facts);
      case 'rating':
        return t('onboarding.feed.lines.rating', line.facts);
      case 'no_rating':
        return t(`onboarding.feed.noRating.${line.facts.reason}`);
      case 'pictures':
        return t('onboarding.feed.lines.pictures', line.facts);
      case 'descriptions': {
        const { asked, drafted } = line.facts;
        return line.facts.overBudget
          ? t('onboarding.feed.lines.descriptionsStopped', { asked, drafted })
          : t('onboarding.feed.lines.descriptions', { asked, drafted });
      }
      case 'copy':
        return t(`onboarding.feed.copy.${line.facts.reason ?? 'written'}`);
      case 'draft':
        return t('onboarding.feed.lines.draft', line.facts);
      case 'refused':
        return t(`onboarding.refusals.what.${line.facts.reason}`);
      case 'failed':
        return t('onboarding.feed.lines.failed');
    }
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm break-all text-muted-foreground">
        {t('onboarding.feed.source', { address: run.sourceUrl })}
      </p>
      <div role="log" aria-label={t('onboarding.feed.label')}>
        <ol className="grid gap-2 text-sm">
          {run.feed.map((entry) => (
            <li key={entry.seq} className="grid grid-cols-[5.5rem_1fr] gap-3">
              <time dateTime={entry.at} className="text-muted-foreground tabular-nums">
                {time(entry.at)}
              </time>
              <span>{sentence(entry.line)}</span>
            </li>
          ))}
        </ol>
      </div>
      {working && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('onboarding.feed.working')}
        </p>
      )}
    </div>
  );
}
