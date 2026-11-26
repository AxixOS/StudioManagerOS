/**
 * The few calls the jobs app makes to Google (ADR 0048): exchanging the
 * one-time code for a refresh token, and asking which stretches of the studio's
 * calendar are busy. Nothing about the events themselves is asked. These go to
 * addresses the app fixes, never to one somebody typed, so they need not pass
 * the outbound guard. On this machine they go to the stand-in the fixtures serve.
 */
import { request } from 'node:http';
import type { GoogleEndpoints } from '@studio/core/booking';

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

type Failure = 'google_unreachable' | 'google_refused' | 'google_answer_unreadable';

/** Fails with a code a command can record, never with Google's own words. */
export class GoogleRefused extends Error {
  readonly code: Failure;

  constructor(code: Failure) {
    super(code);
    this.code = code;
  }
}

/**
 * The stand-in lives on `google.localhost`, which is this machine by definition
 * but which not every resolver knows, and `fetch` neither resolves it nor keeps
 * a Host header set by hand. So on this machine the calls go out through
 * `node:http`, told where `*.localhost` is. Never used for Google itself.
 */
export const fetchOnThisMachine: Fetcher = (url, init) => {
  const target = new URL(url);
  if (target.protocol !== 'http:' || !target.hostname.endsWith('localhost')) {
    return Promise.reject(new Error('Only the stand-in on this machine is reached this way.'));
  }
  return new Promise((resolve, reject) => {
    const outgoing = request(
      target,
      {
        method: init.method ?? 'GET',
        headers: Object.fromEntries(new Headers(init.headers).entries()),
        lookup: (_hostname, _options, callback) => {
          callback(null, [{ address: '127.0.0.1', family: 4 }]);
        },
        ...(init.signal == null ? {} : { signal: init.signal }),
      },
      (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
        incoming.on('end', () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (typeof value === 'string') headers.set(name, value);
          }
          // A redirect's body is empty, and a Response refuses a body with some statuses.
          const empty = [204, 304].includes(incoming.statusCode ?? 0);
          resolve(
            new Response(empty ? null : Buffer.concat(chunks), {
              status: incoming.statusCode ?? 500,
              headers,
            }),
          );
        });
        incoming.on('error', reject);
      },
    );
    outgoing.on('error', reject);
    const { body } = init;
    outgoing.end(
      typeof body === 'string' ? body : body instanceof URLSearchParams ? body.toString() : '',
    );
  });
};

async function post(
  fetcher: Fetcher,
  url: string,
  body: URLSearchParams | string,
  json: boolean,
  token?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: 'POST',
      headers: {
        'content-type': json ? 'application/json' : 'application/x-www-form-urlencoded',
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GoogleRefused('google_unreachable');
  }
  if (!response.ok) throw new GoogleRefused('google_refused');
  try {
    return await response.json();
  } catch {
    throw new GoogleRefused('google_answer_unreadable');
  }
}

/** The refresh token for a one-time code. */
export async function exchangeCode(
  fetcher: Fetcher,
  endpoints: GoogleEndpoints,
  code: string,
  redirectUri: string,
): Promise<string> {
  const answer = (await post(
    fetcher,
    endpoints.token,
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: endpoints.clientId,
      client_secret: endpoints.clientSecret,
      redirect_uri: redirectUri,
    }),
    false,
  )) as { refresh_token?: unknown };
  if (typeof answer.refresh_token !== 'string') throw new GoogleRefused('google_answer_unreadable');
  return answer.refresh_token;
}

/** The busy stretches of the studio's main calendar between two moments. */
export async function readBusy(
  fetcher: Fetcher,
  endpoints: GoogleEndpoints,
  refreshToken: string,
  from: Date,
  to: Date,
): Promise<{ start: Date; end: Date }[]> {
  const access = (await post(
    fetcher,
    endpoints.token,
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: endpoints.clientId,
      client_secret: endpoints.clientSecret,
    }),
    false,
  )) as { access_token?: unknown };
  if (typeof access.access_token !== 'string') throw new GoogleRefused('google_answer_unreadable');
  const read: { start: Date; end: Date }[] = [];
  // In windows: Google answers for a limited stretch at a time.
  for (let start = from; start < to; start = new Date(start.getTime() + WINDOW_MS)) {
    const end = new Date(Math.min(start.getTime() + WINDOW_MS, to.getTime()));
    read.push(...(await busyIn(fetcher, endpoints, access.access_token, start, end)));
  }
  return read;
}

/** How long a stretch one question to Google covers. */
const WINDOW_MS = 60 * 86_400_000;

async function busyIn(
  fetcher: Fetcher,
  endpoints: GoogleEndpoints,
  accessToken: string,
  from: Date,
  to: Date,
): Promise<{ start: Date; end: Date }[]> {
  const answer = (await post(
    fetcher,
    endpoints.freeBusy,
    JSON.stringify({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      items: [{ id: 'primary' }],
    }),
    true,
    accessToken,
  )) as { calendars?: { primary?: { busy?: unknown } } };
  const busy = answer.calendars?.primary?.busy;
  if (!Array.isArray(busy)) throw new GoogleRefused('google_answer_unreadable');
  return busy.flatMap((entry: unknown) => {
    const { start, end } = (entry ?? {}) as { start?: unknown; end?: unknown };
    const begins = typeof start === 'string' ? new Date(start) : undefined;
    const ends = typeof end === 'string' ? new Date(end) : undefined;
    return begins === undefined ||
      ends === undefined ||
      Number.isNaN(begins.getTime()) ||
      Number.isNaN(ends.getTime()) ||
      ends <= begins
      ? []
      : [{ start: begins, end: ends }];
  });
}
