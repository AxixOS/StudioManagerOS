import { checkHealth } from '@/features/health/check.ts';
import { toHealthDto } from '@/features/health/dto.ts';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const health = toHealthDto(await checkHealth());
  return Response.json(health, {
    status: health.status === 'ok' ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
