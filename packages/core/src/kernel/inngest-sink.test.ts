import { describe, expect, it } from 'vitest';
import { eventSinkFromEnv, inngestEventSink } from './inngest-sink.ts';

function recordingFetch(status = 200) {
  const calls: { url: string; body: unknown }[] = [];
  const stand = ((url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({
      url: url instanceof Request ? url.url : url.toString(),
      body: JSON.parse(init.body as string) as unknown,
    });
    return Promise.resolve(Response.json({ ids: [], status }, { status }));
  }) as typeof fetch;
  return { fetch: stand, calls };
}

const event = {
  id: '0193a000-0000-7000-8000-0000000000e1',
  name: 'member/invitation.created',
  data: { studioId: 's', invitationId: 'i' },
};

describe('the Inngest event sink', () => {
  it('posts the events in one request, each with its outbox id', async () => {
    const network = recordingFetch();
    const sink = inngestEventSink({
      baseUrl: 'http://127.0.0.1:8288/',
      eventKey: 'local',
      fetch: network.fetch,
    });
    await sink.send([event, { ...event, id: 'second' }]);
    expect(network.calls).toEqual([
      { url: 'http://127.0.0.1:8288/e/local', body: [event, { ...event, id: 'second' }] },
    ]);
  });

  it('makes no request for no events', async () => {
    const network = recordingFetch();
    await inngestEventSink({
      baseUrl: 'http://x.invalid',
      eventKey: 'k',
      fetch: network.fetch,
    }).send([]);
    expect(network.calls).toEqual([]);
  });

  it('reports a refusal without the key or the events', async () => {
    const network = recordingFetch(401);
    const sink = inngestEventSink({
      baseUrl: 'https://inn.gs',
      eventKey: 'key-that-must-not-leak',
      fetch: network.fetch,
    });
    const failure = await sink.send([event]).catch((error: unknown) => String(error));
    expect(failure).toContain('401');
    expect(failure).not.toContain('key-that-must-not-leak');
    expect(failure).not.toContain('invitation');
  });

  it('reports an unreachable job system the same way', async () => {
    const down = (() => Promise.reject(new Error('connect ECONNREFUSED'))) as typeof fetch;
    const sink = inngestEventSink({ baseUrl: 'http://127.0.0.1:1', eventKey: 'k', fetch: down });
    await expect(sink.send([event])).rejects.toThrow(/unreachable/);
  });
});

describe('choosing the sink from the environment', () => {
  it('uses the local dev server when one is configured', async () => {
    const network = recordingFetch();
    await eventSinkFromEnv(
      { INNGEST_BASE_URL: 'http://127.0.0.1:8288', INNGEST_EVENT_KEY: undefined },
      network.fetch,
    ).send([event]);
    expect(network.calls[0]?.url).toBe('http://127.0.0.1:8288/e/local');
  });

  it('uses Inngest Cloud with the event key otherwise', async () => {
    const network = recordingFetch();
    await eventSinkFromEnv(
      { INNGEST_BASE_URL: undefined, INNGEST_EVENT_KEY: 'cloud-key' },
      network.fetch,
    ).send([event]);
    expect(network.calls[0]?.url).toBe('https://inn.gs/e/cloud-key');
  });

  it('fails loudly, and loses nothing, when neither is configured', async () => {
    const sink = eventSinkFromEnv({ INNGEST_BASE_URL: undefined, INNGEST_EVENT_KEY: undefined });
    await expect(sink.send([event])).rejects.toThrow(/not configured/);
  });
});
