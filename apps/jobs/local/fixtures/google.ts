/**
 * A stand-in for Google's sign-in and calendar on `google.localhost:<port>`
 * (ADR 0048), so connecting a calendar can be tried and tested without Google.
 * It knows one calendar: busy from 12:00 to 13:00 UTC every day. It lets
 * anybody in at once and sends them back only to an address on this machine.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** The stretch the stand-in's calendar is busy each day, in UTC hours. */
export const STAND_IN_BUSY = { fromHour: 12, toHour: 13 } as const;

const CODE = 'stand-in-code';
const REFRESH = 'stand-in-refresh-token';
const ACCESS = 'stand-in-access-token';

const onThisMachine = (address: string): boolean => {
  if (!URL.canParse(address)) return false;
  const { hostname } = new URL(address);
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost');
};

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function busyBetween(from: Date, to: Date): { start: string; end: string }[] {
  const busy: { start: string; end: string }[] = [];
  const day = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  for (; day < to && busy.length < 500; day.setUTCDate(day.getUTCDate() + 1)) {
    const start = new Date(day.getTime() + STAND_IN_BUSY.fromHour * 3_600_000);
    const end = new Date(day.getTime() + STAND_IN_BUSY.toHour * 3_600_000);
    if (end > from && start < to) busy.push({ start: start.toISOString(), end: end.toISOString() });
  }
  return busy;
}

export function answerAsGoogle(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://google.localhost');
  if (request.method === 'GET' && url.pathname === '/o/oauth2/v2/auth') {
    const back = url.searchParams.get('redirect_uri') ?? '';
    if (!onThisMachine(back)) {
      response.writeHead(400, { 'content-type': 'text/plain' });
      response.end('The stand-in sends people back to this machine only.');
      return;
    }
    const target = new URL(back);
    target.searchParams.set('code', CODE);
    target.searchParams.set('state', url.searchParams.get('state') ?? '');
    response.writeHead(302, { location: target.toString() });
    response.end();
    return;
  }
  let body = '';
  request.on('data', (chunk: Buffer) => (body += chunk.toString()));
  request.on('end', () => {
    if (request.method === 'POST' && url.pathname === '/token') {
      const form = new URLSearchParams(body);
      const grant = form.get('grant_type');
      if (grant === 'authorization_code' && form.get('code') === CODE) {
        json(response, 200, { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600 });
      } else if (grant === 'refresh_token' && form.get('refresh_token') === REFRESH) {
        json(response, 200, { access_token: ACCESS, expires_in: 3600 });
      } else {
        json(response, 400, { error: 'invalid_grant' });
      }
      return;
    }
    if (request.method === 'POST' && url.pathname === '/calendar/v3/freeBusy') {
      if (request.headers.authorization !== `Bearer ${ACCESS}`) {
        json(response, 401, { error: 'unauthenticated' });
        return;
      }
      let asked: { timeMin?: unknown; timeMax?: unknown } = {};
      try {
        asked = JSON.parse(body) as typeof asked;
      } catch {
        // An unreadable question is refused below.
      }
      const from = typeof asked.timeMin === 'string' ? new Date(asked.timeMin) : undefined;
      const to = typeof asked.timeMax === 'string' ? new Date(asked.timeMax) : undefined;
      if (
        from === undefined ||
        to === undefined ||
        Number.isNaN(from.getTime()) ||
        Number.isNaN(to.getTime())
      ) {
        json(response, 400, { error: 'bad_request' });
        return;
      }
      json(response, 200, { calendars: { primary: { busy: busyBetween(from, to) } } });
      return;
    }
    json(response, 404, { error: 'not_found' });
  });
}
