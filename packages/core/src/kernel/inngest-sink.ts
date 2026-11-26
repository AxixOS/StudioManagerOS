/**
 * Hands events to Inngest through its event API: one HTTP request, no SDK.
 * The web app and the jobs app share this, so the web process carries no job
 * framework at all (ADR 0007). Locally the same request goes to the Inngest
 * dev server.
 */
import type { Env } from '@studio/config/env';
import type { EventSink } from '../events.ts';

const INNGEST_CLOUD = 'https://inn.gs';
/** The dev server accepts any key. */
const LOCAL_KEY = 'local';

export interface InngestSinkOptions {
  baseUrl: string;
  eventKey: string;
  fetch?: typeof fetch;
}

/** The job system refused or could not be reached. Carries a status, never the key or the events. */
export class EventDeliveryError extends Error {
  constructor(status: number | 'unreachable' | 'not configured') {
    super(`The job system did not accept the events (${status}).`);
    this.name = 'EventDeliveryError';
  }
}

export function inngestEventSink(options: InngestSinkOptions): EventSink {
  const send = options.fetch ?? fetch;
  // The key is part of the address in this API, so the address is never logged or thrown.
  const url = `${options.baseUrl.replace(/\/+$/, '')}/e/${encodeURIComponent(options.eventKey)}`;
  return {
    async send(events) {
      if (events.length === 0) return;
      let response: Response;
      try {
        response = await send(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          // `id` makes delivery idempotent: the job system drops an event it has already seen.
          body: JSON.stringify(events.map(({ id, name, data }) => ({ id, name, data }))),
        });
      } catch {
        throw new EventDeliveryError('unreachable');
      }
      if (!response.ok) throw new EventDeliveryError(response.status);
    },
  };
}

export function eventSinkFromEnv(
  env: Pick<Env, 'INNGEST_BASE_URL' | 'INNGEST_EVENT_KEY'>,
  fetchWith?: typeof fetch,
): EventSink {
  const extra = fetchWith === undefined ? {} : { fetch: fetchWith };
  // A dev server takes any key; a self-hosted server (ADR 0065) takes the event key it was given.
  if (env.INNGEST_BASE_URL !== undefined) {
    const eventKey = env.INNGEST_EVENT_KEY ?? LOCAL_KEY;
    return inngestEventSink({ baseUrl: env.INNGEST_BASE_URL, eventKey, ...extra });
  }
  if (env.INNGEST_EVENT_KEY !== undefined) {
    return inngestEventSink({ baseUrl: INNGEST_CLOUD, eventKey: env.INNGEST_EVENT_KEY, ...extra });
  }
  // Nothing is lost: the events stay in the outbox until a sink exists.
  return { send: () => Promise.reject(new EventDeliveryError('not configured')) };
}
