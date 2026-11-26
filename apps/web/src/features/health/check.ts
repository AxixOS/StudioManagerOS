import { DatabaseEnvironmentMismatch, expectedMigrations } from '@studio/db';
import { getDatabase } from '@/server/database.ts';

export interface HealthReport {
  database: 'ok' | 'unreachable' | 'wrong-environment';
  migrations: {
    /** `ahead` happens briefly during a deploy: the schema is migrated before the new code is live. */
    state: 'current' | 'behind' | 'ahead' | 'unknown';
    applied: number | null;
    expected: number;
  };
}

export async function checkHealth(): Promise<HealthReport> {
  try {
    const { migrationsApplied } = await getDatabase().health();
    const state =
      migrationsApplied === expectedMigrations
        ? 'current'
        : migrationsApplied < expectedMigrations
          ? 'behind'
          : 'ahead';
    return {
      database: 'ok',
      migrations: { state, applied: migrationsApplied, expected: expectedMigrations },
    };
  } catch (error) {
    // The error's name only: a connection error message can contain a host name.
    console.error('health check failed:', error instanceof Error ? error.name : 'unknown error');
    return {
      database: error instanceof DatabaseEnvironmentMismatch ? 'wrong-environment' : 'unreachable',
      migrations: { state: 'unknown', applied: null, expected: expectedMigrations },
    };
  }
}

export function isHealthy(report: HealthReport): boolean {
  return (
    report.database === 'ok' &&
    (report.migrations.state === 'current' || report.migrations.state === 'ahead')
  );
}
