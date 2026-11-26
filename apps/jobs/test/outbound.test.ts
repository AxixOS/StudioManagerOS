/**
 * The guarded fetcher: an address somebody typed can lead only to the public
 * internet. Each test is one way of trying to get it somewhere else.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPublicAddress } from '../src/outbound/addresses.ts';
import { createFetcher, OutboundError, type Fetcher } from '../src/outbound/fetcher.ts';

const limits = { maxBytes: 100_000, timeoutMs: 4000 };

let open: Server;
let hidden: Server;
let openPort: number;
let hiddenPort: number;
let fetcher: Fetcher;
const seenAgents: string[] = [];

const listen = (server: Server): Promise<number> =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });

beforeAll(async () => {
  // Something on this machine that nobody outside should be able to read.
  hidden = createServer((_request, response) => {
    response.end('the secret of the machine next door');
  });
  hiddenPort = await listen(hidden);

  open = createServer((request, response) => {
    seenAgents.push(request.headers['user-agent'] ?? '');
    const path = request.url ?? '/';
    if (path === '/page') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<h1>Lichtwerk</h1>');
    } else if (path === '/to-hidden') {
      response.writeHead(302, { location: `http://127.0.0.1:${String(hiddenPort)}/` });
      response.end();
    } else if (path === '/to-page') {
      response.writeHead(301, { location: '/page' });
      response.end();
    } else if (path === '/round') {
      response.writeHead(302, { location: '/round' });
      response.end();
    } else if (path === '/big') {
      response.writeHead(200, { 'content-type': 'text/html', 'content-length': '500000' });
      response.end('x'.repeat(500_000));
    } else if (path === '/big-unannounced') {
      response.writeHead(200, { 'content-type': 'text/html' });
      for (let chunk = 0; chunk < 50; chunk += 1) response.write('x'.repeat(10_000));
      response.end();
    } else if (path === '/silent') {
      // Never answers.
    } else if (path === '/echo' && request.method === 'POST') {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ got: body, key: request.headers['x-test-key'] }));
      });
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  openPort = await listen(open);
  fetcher = createFetcher({
    userAgent: 'studio-reader-test/1.0',
    localHosts: [`127.0.0.1:${String(openPort)}`],
  });
});

afterAll(async () => {
  await fetcher.close();
  open.closeAllConnections();
  hidden.closeAllConnections();
  await new Promise((resolve) => open.close(resolve));
  await new Promise((resolve) => hidden.close(resolve));
});

const base = (): string => `http://127.0.0.1:${String(openPort)}`;
const problemOf = async (url: string, change: Partial<typeof limits> = {}): Promise<string> => {
  try {
    const response = await fetcher.request({ url, ...limits, ...change });
    return `answered ${String(response.status)}: ${response.body.toString().slice(0, 40)}`;
  } catch (error) {
    if (error instanceof OutboundError) return error.problem;
    throw error;
  }
};

describe('which addresses are public', () => {
  it('knows the private, local and reserved ranges of IPv4', () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254', // a cloud's metadata service
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '192.0.2.10',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    for (const address of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '1.1.1.1']) {
      expect(isPublicAddress(address), address).toBe(true);
    }
  });

  it('knows them in IPv6 too, and an IPv4 address hidden inside one', () => {
    for (const address of [
      '::1',
      '::',
      'fe80::1',
      'fd00::1',
      'ff02::1',
      '2001:db8::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:10.0.0.1',
      '64:ff9b::a00:1',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
    expect(isPublicAddress('not an address')).toBe(false);
  });
});

describe('what the fetcher will not fetch', () => {
  it('this machine, by number or by name, on any port', async () => {
    for (const url of [
      `http://127.0.0.1:${String(hiddenPort)}/`,
      `http://localhost:${String(hiddenPort)}/`,
      'http://127.0.0.1/',
      'http://localhost/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://0.0.0.0/',
    ]) {
      expect(await problemOf(url), url).toBe('not_public');
    }
  });

  it('a private network, or a cloud’s metadata service', async () => {
    for (const url of [
      'http://10.0.0.5/',
      'http://192.168.1.1/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://[fd00::1]/',
    ]) {
      expect(await problemOf(url), url).toBe('not_public');
    }
  });

  it('anything that is not a website: another scheme, a database port, an address with a login', async () => {
    for (const url of [
      'file:///etc/passwd',
      'ftp://93.184.216.34/',
      'gopher://93.184.216.34/',
      'http://93.184.216.34:5432/',
      'http://93.184.216.34:22/',
      'https://name:secret@93.184.216.34/',
      'not an address',
    ]) {
      expect(await problemOf(url), url).toBe('not_public');
    }
  });

  it('a private address reached by a redirect from an allowed one', async () => {
    expect(await problemOf(`${base()}/to-hidden`)).toBe('not_public');
  });

  it('a name that does not exist', async () => {
    expect(await problemOf('https://this-name-does-not-exist.invalid/')).toBe('unreachable');
  });
});

describe('what the fetcher does fetch', () => {
  it('a page, with its status, its type and where it finally came from', async () => {
    const response = await fetcher.request({ url: `${base()}/to-page`, ...limits });
    expect(response).toMatchObject({
      status: 200,
      contentType: 'text/html',
      url: `${base()}/page`,
    });
    expect(response.body.toString()).toBe('<h1>Lichtwerk</h1>');
  });

  it('says who it is, and does not pretend to be a browser', () => {
    expect(new Set(seenAgents)).toEqual(new Set(['studio-reader-test/1.0']));
  });

  it('an answer that is not a success, as it is: the caller decides what a 404 means', async () => {
    expect(await problemOf(`${base()}/nothing-here`)).toBe('answered 404: ');
  });

  it('sends a body and headers when asked to post', async () => {
    const response = await fetcher.request({
      url: `${base()}/echo`,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-key': 'abc' },
      body: '{"textQuery":"Lichtwerk"}',
      ...limits,
    });
    expect(JSON.parse(response.body.toString())).toEqual({
      got: '{"textQuery":"Lichtwerk"}',
      key: 'abc',
    });
  });
});

describe('the limits', () => {
  it('stop an answer that is larger than allowed, announced or not', async () => {
    expect(await problemOf(`${base()}/big`)).toBe('too_large');
    expect(await problemOf(`${base()}/big-unannounced`)).toBe('too_large');
  });

  it('stop waiting for a server that never answers', async () => {
    const started = Date.now();
    expect(await problemOf(`${base()}/silent`, { timeoutMs: 600 })).toBe('unreachable');
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('stop following a site that redirects in a circle', async () => {
    expect(await problemOf(`${base()}/round`)).toBe('too_many_redirects');
  });
});
