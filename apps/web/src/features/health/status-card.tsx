import type { Env } from '@studio/config/env';
import { Card, CardContent } from '@studio/ui/card';
import { getTranslations } from 'next-intl/server';
import { isHealthy, type HealthReport } from './check.ts';

/** A developer-facing summary of the foundation. Never rendered in production. */
export async function StatusCard({ env, report }: { env: Env; report: HealthReport }) {
  const t = await getTranslations();
  const healthy = isHealthy(report);
  const counts = {
    applied: report.migrations.applied ?? 0,
    expected: report.migrations.expected,
  };

  const database = {
    ok: t('studios.health.connected'),
    unreachable: t('studios.health.unreachable'),
    'wrong-environment': t('studios.health.wrongEnvironment'),
  }[report.database];

  const schema =
    report.migrations.applied === null
      ? t('studios.health.unknown')
      : report.migrations.state === 'current'
        ? t('studios.health.upToDate', counts)
        : t('studios.health.outOfStep', counts);

  const rows: [label: string, value: string][] = [
    [t('studios.health.environment'), env.APP_ENV],
    [
      t('studios.health.sideEffects'),
      env.SIDE_EFFECTS === 'live' ? t('studios.health.live') : t('studios.health.sandboxed'),
    ],
    [t('studios.health.database'), database],
    [t('studios.health.schema'), schema],
  ];

  return (
    <Card
      aria-labelledby="status-heading"
      className={healthy ? 'border-l-4 border-l-success' : 'border-l-4 border-l-destructive'}
    >
      <CardContent>
        <h2 id="status-heading" className="mb-3 text-lg font-semibold">
          {healthy ? t('studios.health.ready') : t('studios.health.attention')}
        </h2>
        <dl>
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-4 border-t py-2.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
