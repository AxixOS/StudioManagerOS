import { and, asc, desc, eq, notInArray, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  onboardingEvents,
  onboardingPages,
  onboardingRuns,
  type OnboardingStatus,
} from '../schema/index.ts';

export type OnboardingRun = typeof onboardingRuns.$inferSelect;
export type OnboardingEvent = typeof onboardingEvents.$inferSelect;
export type OnboardingPage = typeof onboardingPages.$inferSelect;

const FINAL: OnboardingStatus[] = ['ready', 'refused', 'failed'];

export interface NewRun {
  studioId: string;
  sourceUrl: string;
  createdByType: string;
  createdById: string;
  now: Date;
}

export async function insertRun(tx: StudioTx, run: NewRun): Promise<OnboardingRun> {
  const { now, ...values } = run;
  const rows = await tx
    .insert(onboardingRuns)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as OnboardingRun;
}

export async function findRun(tx: StudioTx, runId: string): Promise<OnboardingRun | undefined> {
  const rows = await tx.select().from(onboardingRuns).where(eq(onboardingRuns.id, runId));
  return rows[0];
}

/** The studio's most recent attempt, whatever became of it. */
export async function latestRun(tx: StudioTx): Promise<OnboardingRun | undefined> {
  const rows = await tx.select().from(onboardingRuns).orderBy(desc(onboardingRuns.id)).limit(1);
  return rows[0];
}

/** Every attempt counts, finished or not: each one cost something. */
export async function countRuns(tx: StudioTx): Promise<number> {
  const rows = await tx.select({ count: sql<number>`count(*)::int` }).from(onboardingRuns);
  return rows[0]?.count ?? 0;
}

export interface RunProgress {
  status: OnboardingStatus;
  refusal?: string;
  facts?: unknown;
  summary?: unknown;
}

/**
 * Moves a run on. A run that has ended stays as it ended: a late step of a
 * job that was retried cannot reopen it.
 */
export async function advanceRun(
  tx: StudioTx,
  runId: string,
  progress: RunProgress,
  now: Date,
): Promise<OnboardingRun | undefined> {
  const ends = FINAL.includes(progress.status);
  const rows = await tx
    .update(onboardingRuns)
    .set({
      status: progress.status,
      refusal: progress.status === 'refused' ? (progress.refusal ?? 'unknown') : null,
      ...(progress.facts === undefined ? {} : { facts: progress.facts }),
      ...(progress.summary === undefined ? {} : { summary: progress.summary }),
      updatedAt: now,
      finishedAt: ends ? now : null,
    })
    .where(and(eq(onboardingRuns.id, runId), notInArray(onboardingRuns.status, FINAL)))
    .returning();
  return rows[0];
}

/** Adds a line to a run's progress feed, after the last one. */
export async function appendEvent(
  tx: StudioTx,
  event: { studioId: string; runId: string; code: string; facts: Record<string, unknown> },
): Promise<OnboardingEvent> {
  const rows = await tx
    .insert(onboardingEvents)
    .values({
      ...event,
      seq: sql<number>`(select coalesce(max(e.seq), 0) + 1 from onboarding_events e where e.run_id = ${event.runId})`,
    })
    .returning();
  return rows[0] as OnboardingEvent;
}

export async function listEvents(tx: StudioTx, runId: string): Promise<OnboardingEvent[]> {
  return tx
    .select()
    .from(onboardingEvents)
    .where(eq(onboardingEvents.runId, runId))
    .orderBy(asc(onboardingEvents.seq));
}

/** Keeps what the reader saw. A page read twice (a retried step) is kept once. */
export async function insertReadPages(
  tx: StudioTx,
  pages: { studioId: string; runId: string; url: string; title: string; text: string }[],
): Promise<number> {
  if (pages.length === 0) return 0;
  const rows = await tx
    .insert(onboardingPages)
    .values(pages)
    .onConflictDoNothing({ target: [onboardingPages.runId, onboardingPages.url] })
    .returning({ id: onboardingPages.id });
  return rows.length;
}

export async function listReadPages(tx: StudioTx, runId: string): Promise<OnboardingPage[]> {
  return tx
    .select()
    .from(onboardingPages)
    .where(eq(onboardingPages.runId, runId))
    .orderBy(asc(onboardingPages.id));
}
