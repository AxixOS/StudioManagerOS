import { z } from 'zod';
import { isHealthy, type HealthReport } from './check.ts';

/**
 * What `/healthz` returns to anyone who asks: three words and nothing else.
 * No versions, counts, host names or environment names (non-negotiable 7).
 */
export const healthDto = z.strictObject({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['ok', 'unreachable', 'wrong-environment']),
  migrations: z.enum(['current', 'behind', 'ahead', 'unknown']),
});

export type HealthDto = z.infer<typeof healthDto>;

export function toHealthDto(report: HealthReport): HealthDto {
  return healthDto.parse({
    status: isHealthy(report) ? 'ok' : 'degraded',
    database: report.database,
    migrations: report.migrations.state,
  });
}
