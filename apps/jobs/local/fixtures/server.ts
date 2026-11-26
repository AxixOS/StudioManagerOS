/**
 * Serves the fixture websites (`sites.ts`) on this machine, each under its own
 * host name on one port: `lichtwerk.localhost:<port>`, `blocked.localhost:<port>`.
 * A browser resolves every `*.localhost` name to this machine by itself, so a
 * person can look at a fixture too.
 *
 * It also stands in for Google Places on `places.localhost:<port>`: it knows
 * the one invented studio and nobody else. And on `google.localhost:<port>` it
 * stands in for Google's sign-in and calendar (`google.ts`), and on
 * `stripe.localhost:<port>` for Stripe (`stripe/`, ADR 0051), and on
 * `whcc.localhost:<port>` for the print lab (`whcc.ts`, ADR 0055), `resend.localhost:<port>` for
 * Resend's domain API (`resend.ts`, ADR 0059). No test and no
 * run on this machine ever asks Google, Stripe or WHCC.
 */
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { answerAsGoogle } from './google.ts';
import { createStripeStandIn, type StripeStandIn } from './stripe/server.ts';
import { createResendStandIn } from './resend.ts';
import { createWhccStandIn } from './whcc.ts';
import { FIXTURE_PICTURES, FIXTURE_SITES, type FixtureName, type FixtureSite } from './sites.ts';

export interface FixtureSites {
  port: number;
  /** The address of one fixture site. */
  url(site: FixtureName): string;
  /** What the jobs app needs to be allowed to read them, and to find the stand-in for Places. */
  env: {
    OUTBOUND_LOCAL_HOSTS: string;
    PLACES_URL: string;
    GOOGLE_CALENDAR_URL: string;
    STRIPE_API_URL: string;
    WHCC_API_URL: string;
    RESEND_API_URL: string;
  };
  /** Every request the fixtures have seen, as `host path`. For tests. */
  requests: string[];
  stop(): Promise<void>;
}

const drawings = fileURLToPath(new URL('../../../web/public/demo-media/', import.meta.url));

async function drawPictures(): Promise<Map<string, Buffer>> {
  const pictures = new Map<string, Buffer>();
  for (const [name, { drawing, width }] of Object.entries(FIXTURE_PICTURES)) {
    const svg = readFileSync(`${drawings}${drawing}.svg`);
    pictures.set(name, await sharp(svg).resize({ width }).jpeg({ quality: 80 }).toBuffer());
  }
  return pictures;
}

/** What the stand-in for Google Places knows: the one invented studio, by its website. */
function placesAnswer(query: string, port: number): unknown {
  if (!/lichtwerk/i.test(query)) return {};
  return {
    places: [
      {
        displayName: { text: 'Lichtwerk Fotostudio', languageCode: 'de' },
        formattedAddress: 'Musterstraße 1, 10115 Beispielstadt',
        websiteUri: `http://lichtwerk.localhost:${String(port)}/`,
        rating: 4.8,
        userRatingCount: 120,
      },
    ],
  };
}

export async function startFixtureSites(
  options: {
    port?: number;
    /** Where the stand-in for Stripe posts its events: the jobs app's webhook (ADR 0051). */
    stripeWebhookUrl?: string;
  } = {},
): Promise<FixtureSites> {
  const pictures = await drawPictures();
  const requests: string[] = [];
  const sites: Record<string, FixtureSite> = FIXTURE_SITES;
  // Made once the port is known: its pages and objects carry its own address.
  const made: { stripe?: StripeStandIn } = {};
  const whcc = createWhccStandIn();
  const resend = createResendStandIn();

  const server: Server = createServer((request, response) => {
    const host = (request.headers.host ?? '').split(':')[0]?.toLowerCase() ?? '';
    const name = host.replace(/\.localhost$/, '');
    const path = (request.url ?? '/').split('?')[0] ?? '/';
    requests.push(`${name} ${path}`);

    if (name === 'stripe') {
      made.stripe?.answer(request, response);
      return;
    }
    if (name === 'whcc') {
      whcc.answer(request, response);
      return;
    }
    if (name === 'resend') {
      resend.answer(request, response);
      return;
    }
    if (name === 'google') {
      answerAsGoogle(request, response);
      return;
    }
    if (name === 'places') {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        let query = '';
        try {
          const asked = (JSON.parse(body) as { textQuery?: unknown }).textQuery;
          query = typeof asked === 'string' ? asked : '';
        } catch {
          // An unreadable question gets an empty answer.
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(placesAnswer(query, port)));
      });
      return;
    }

    const site = sites[name];
    if (site === undefined) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('No such fixture site.');
      return;
    }
    if (site.always !== undefined) {
      response.writeHead(site.always.status ?? 200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(site.always.body);
      return;
    }
    if (path === '/robots.txt') {
      response.writeHead(site.robots === undefined ? 404 : 200, { 'content-type': 'text/plain' });
      response.end(site.robots ?? '');
      return;
    }
    const picture = /^\/bilder\/(.+)$/.exec(path)?.[1];
    if (picture !== undefined) {
      const bytes = pictures.get(picture);
      response.writeHead(bytes === undefined ? 404 : 200, { 'content-type': 'image/jpeg' });
      response.end(bytes ?? '');
      return;
    }
    const page = site.pages?.[path.replace(/\/+$/, '') || '/'];
    if (page === undefined) {
      response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<h1>404</h1>');
      return;
    }
    response.writeHead(page.status ?? 200, {
      'content-type': page.type ?? 'text/html; charset=utf-8',
    });
    response.end(page.body);
  });

  await new Promise<void>((resolve) => {
    server.listen(options.port ?? 0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  made.stripe = createStripeStandIn({
    origin: `http://stripe.localhost:${String(port)}`,
    ...(options.stripeWebhookUrl === undefined ? {} : { webhookUrl: options.stripeWebhookUrl }),
  });
  const hosts = [...Object.keys(FIXTURE_SITES), 'places'].map(
    (name) => `${name}.localhost:${String(port)}`,
  );

  return {
    port,
    url: (site) => `http://${site}.localhost:${String(port)}/`,
    env: {
      OUTBOUND_LOCAL_HOSTS: hosts.join(','),
      PLACES_URL: `http://places.localhost:${String(port)}`,
      GOOGLE_CALENDAR_URL: `http://google.localhost:${String(port)}`,
      STRIPE_API_URL: `http://stripe.localhost:${String(port)}`,
      WHCC_API_URL: `http://whcc.localhost:${String(port)}/api`,
      RESEND_API_URL: `http://resend.localhost:${String(port)}`,
    },
    requests,
    stop: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
