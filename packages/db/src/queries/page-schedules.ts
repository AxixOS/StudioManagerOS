/**
 * Publications a person approved for a later moment (ADR 0042): written once,
 * removed when carried out or cancelled.
 */
import { asc, eq, lte } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { pageSchedules, pageVersions } from '../schema/index.ts';

export type PageSchedule = typeof pageSchedules.$inferSelect;
export type NewPageSchedule = typeof pageSchedules.$inferInsert;

/** A schedule with the number of the version it would publish. */
export interface ScheduleLine {
  id: string;
  pageId: string;
  versionId: string;
  version: number;
  publishAt: Date;
}

export async function insertPageSchedule(
  tx: StudioTx,
  schedule: NewPageSchedule,
): Promise<PageSchedule> {
  const rows = await tx.insert(pageSchedules).values(schedule).returning();
  return rows[0] as PageSchedule;
}

export async function findPageSchedule(
  tx: StudioTx,
  scheduleId: string,
): Promise<PageSchedule | undefined> {
  const rows = await tx.select().from(pageSchedules).where(eq(pageSchedules.id, scheduleId));
  return rows[0];
}

export async function findScheduleOfPage(
  tx: StudioTx,
  pageId: string,
): Promise<PageSchedule | undefined> {
  const rows = await tx.select().from(pageSchedules).where(eq(pageSchedules.pageId, pageId));
  return rows[0];
}

/** Every schedule of the studio, soonest first, with its version's number. */
export async function listScheduleLines(tx: StudioTx): Promise<ScheduleLine[]> {
  return tx
    .select({
      id: pageSchedules.id,
      pageId: pageSchedules.pageId,
      versionId: pageSchedules.versionId,
      version: pageVersions.version,
      publishAt: pageSchedules.publishAt,
    })
    .from(pageSchedules)
    .innerJoin(pageVersions, eq(pageVersions.id, pageSchedules.versionId))
    .orderBy(asc(pageSchedules.publishAt));
}

/** The schedules whose moment has come by `now`, soonest first. */
export async function listDueSchedules(tx: StudioTx, now: Date): Promise<PageSchedule[]> {
  return tx
    .select()
    .from(pageSchedules)
    .where(lte(pageSchedules.publishAt, now))
    .orderBy(asc(pageSchedules.publishAt));
}

/** Removes a schedule. Answers whether there was one to remove. */
export async function deletePageSchedule(tx: StudioTx, scheduleId: string): Promise<boolean> {
  const rows = await tx
    .delete(pageSchedules)
    .where(eq(pageSchedules.id, scheduleId))
    .returning({ id: pageSchedules.id });
  return rows.length > 0;
}
