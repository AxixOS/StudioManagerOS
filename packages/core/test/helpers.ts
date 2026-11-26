import { connectDatabase, type Database } from '@studio/db';
import { demoPeople, demoStudios, runSql } from '@studio/db/local';
import { inject } from 'vitest';
import { asUser } from '../src/testing/index.ts';

export function openDatabase(): Database {
  return connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
}

/** Sees and changes everything. Only to inspect what a command wrote, or to tamper on purpose. */
export const sql = <Row extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<Row[]> => runSql<Row>(inject('postgres').superuserUrl, text, params);

export const A = demoStudios.a.id;
export const B = demoStudios.b.id;

export const ownerA = asUser({
  userId: demoPeople.ownerA.id,
  email: demoPeople.ownerA.email,
  studioId: A,
  role: 'owner',
});
export const staffA = asUser({
  userId: demoPeople.staffA.id,
  email: demoPeople.staffA.email,
  studioId: A,
  role: 'staff',
});
export const ownerB = asUser({
  userId: demoPeople.ownerB.id,
  email: demoPeople.ownerB.email,
  studioId: B,
  role: 'owner',
});

export interface AuditRow extends Record<string, unknown> {
  action: string;
  outcome: string;
  actor_type: string;
  actor_id: string | null;
  door: string;
  studio_id: string | null;
  proposal_id: string | null;
  entity_type: string | null;
  detail: Record<string, unknown>;
}

/** Audit entries for one command name, oldest first. */
export const auditOf = (action: string): Promise<AuditRow[]> =>
  sql<AuditRow>(`select * from audit_log where action = $1 order by id`, [action]);

/** The code a rejected promise failed with, for `expect(await codeOf(...)).toBe('forbidden')`. */
export async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const { code, reason } = error as { code: string; reason?: string };
      return reason === undefined ? code : `${code}:${reason}`;
    }
    return `unexpected: ${String(error)}`;
  }
  return 'resolved';
}
