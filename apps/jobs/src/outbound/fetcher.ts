/**
 * The one way this application fetches an address somebody gave it
 * (architecture §13: one guarded fetcher for every outbound fetch).
 *
 *   - `http` and `https` only, on their usual ports
 *   - the name is resolved here, every address it resolves to must be public
 *     (`addresses.ts`), and the connection is then made to exactly those
 *     addresses. A name that answers "public" to the check and "private" to
 *     the connection a moment later gets nowhere.
 *   - a redirect is not followed blindly: each hop is checked the same way
 *   - a time limit, and a size limit that is enforced while the body arrives
 *
 * On this machine and in tests a few local addresses can be allowed by name
 * (`OUTBOUND_LOCAL_HOSTS`), which is how a test reads a fixture site. The
 * environment guard refuses that setting everywhere else.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, fetch } from 'undici';
import { isPublicAddress } from './addresses.ts';

export type OutboundProblem =
  /** Not `http(s)`, an unusual port, or an address that is not on the public internet. */
  | 'not_public'
  /** No answer: the name does not resolve, nothing listens, or it took too long. */
  | 'unreachable'
  /** More than the caller said it would take. */
  | 'too_large'
  /** Redirected more often than a real site does. */
  | 'too_many_redirects';

export class OutboundError extends Error {
  readonly problem: OutboundProblem;
  constructor(problem: OutboundProblem, detail: string) {
    super(`${problem}: ${detail}`);
    this.name = 'OutboundError';
    this.problem = problem;
  }
}

export interface OutboundRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  /** The answer is cut off, with `too_large`, beyond this. */
  maxBytes: number;
  timeoutMs: number;
}

export interface OutboundResponse {
  /** Where the answer finally came from, after redirects. */
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

export interface Fetcher {
  request(request: OutboundRequest): Promise<OutboundResponse>;
  close(): Promise<void>;
}

export interface FetcherOptions {
  /** How this reader names itself to the sites it visits. It never pretends to be a browser. */
  userAgent: string;
  /** `host:port` pairs on this machine that may be fetched. Development and test only. */
  localHosts?: readonly string[];
}

const MAX_REDIRECTS = 5;

interface Target {
  url: URL;
  /** The addresses the connection may be made to. */
  addresses: { address: string; family: 4 | 6 }[];
}

export function createFetcher({ userAgent, localHosts = [] }: FetcherOptions): Fetcher {
  const allowedLocally = new Set(localHosts.map((entry) => entry.toLowerCase()));
  const agents = new Set<Agent>();

  async function check(address: string): Promise<Target> {
    if (!URL.canParse(address)) throw new OutboundError('not_public', 'not an address');
    const url = new URL(address);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new OutboundError('not_public', 'not http or https');
    }
    if (url.username !== '' || url.password !== '') {
      throw new OutboundError('not_public', 'an address with a login in it');
    }
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const port = url.port === '' ? (url.protocol === 'https:' ? '443' : '80') : url.port;
    const local = allowedLocally.has(`${host}:${port}`);
    if (!local && port !== '80' && port !== '443') {
      throw new OutboundError('not_public', 'an unusual port');
    }

    let addresses: Target['addresses'];
    if (isIP(host) !== 0) {
      addresses = [{ address: host, family: isIP(host) === 6 ? 6 : 4 }];
    } else if (local && (host === 'localhost' || host.endsWith('.localhost'))) {
      // An allowed fixture site. `*.localhost` is this machine by definition; not every resolver knows.
      addresses = [{ address: '127.0.0.1', family: 4 }];
    } else {
      try {
        const found = await lookup(host, { all: true, order: 'verbatim' });
        addresses = found.map(({ address: ip, family }) => ({
          address: ip,
          family: family === 6 ? 6 : 4,
        }));
      } catch {
        throw new OutboundError('unreachable', 'the name does not resolve');
      }
    }
    if (addresses.length === 0) throw new OutboundError('unreachable', 'the name has no address');
    // Every address the name resolves to must be public: one private one among them is enough to refuse.
    if (!local && !addresses.every((entry) => isPublicAddress(entry.address))) {
      throw new OutboundError('not_public', 'an address that is not on the public internet');
    }
    return { url, addresses };
  }

  /** A connection pool that can only connect to the addresses that were checked. */
  function agentFor(target: Target): Agent {
    const agent = new Agent({
      connect: {
        lookup: (_hostname, _options, callback) => {
          callback(null, target.addresses);
        },
      },
      connectTimeout: 8000,
    });
    agents.add(agent);
    return agent;
  }

  return {
    async request(request) {
      const deadline = AbortSignal.timeout(request.timeoutMs);
      let next = request.url;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const target = await check(next);
        const agent = agentFor(target);
        try {
          let response;
          try {
            response = await fetch(target.url, {
              method: hop === 0 ? (request.method ?? 'GET') : 'GET',
              headers: { 'user-agent': userAgent, ...request.headers },
              ...(hop === 0 && request.body !== undefined ? { body: request.body } : {}),
              redirect: 'manual',
              signal: deadline,
              dispatcher: agent,
            });
          } catch {
            throw new OutboundError('unreachable', 'no answer');
          }

          const location = response.headers.get('location');
          if (response.status >= 300 && response.status < 400 && location !== null) {
            await response.body?.cancel();
            next = new URL(location, target.url).toString();
            continue;
          }

          const announced = Number(response.headers.get('content-length') ?? 0);
          if (announced > request.maxBytes) {
            await response.body?.cancel();
            throw new OutboundError('too_large', 'larger than allowed');
          }
          const chunks: Buffer[] = [];
          let size = 0;
          try {
            const arriving: AsyncIterable<Uint8Array> = response.body ?? (async function* () {})();
            for await (const chunk of arriving) {
              size += chunk.byteLength;
              if (size > request.maxBytes)
                throw new OutboundError('too_large', 'larger than allowed');
              chunks.push(Buffer.from(chunk));
            }
          } catch (error) {
            if (error instanceof OutboundError) throw error;
            throw new OutboundError('unreachable', 'the answer broke off');
          }
          return {
            url: target.url.toString(),
            status: response.status,
            contentType: (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '',
            body: Buffer.concat(chunks),
          };
        } finally {
          agents.delete(agent);
          void agent.close().catch(() => undefined);
        }
      }
      throw new OutboundError('too_many_redirects', `more than ${String(MAX_REDIRECTS)}`);
    },

    async close() {
      await Promise.all([...agents].map((agent) => agent.close().catch(() => undefined)));
      agents.clear();
    },
  };
}
