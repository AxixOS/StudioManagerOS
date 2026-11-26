/**
 * The print lab's calls against the stand-in for WHCC (ADR 0055): the
 * catalogue offers only what the API can make, a build reads its image and is
 * priced, the same key places one submission and refuses another body, and
 * the lab's events arrive signed with the subscription's own secret. The
 * webhook refuses what it cannot verify and keeps the rest.
 */
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { labSignatureHeader, verifyLabSignature } from '@studio/core/prints';
import { seal } from '@studio/core/booking';
import type { Env } from '@studio/config/env';
import type { Database } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFUSED_KEY } from '../local/fixtures/whcc.ts';
import { startFixtureSites, type FixtureSites } from '../local/fixtures/server.ts';
import { fetchOnThisMachine } from '../src/functions/booking/google-calls.ts';
import { receiveLabEvent } from '../src/functions/prints/lab-events.ts';
import {
  buildProduct,
  LabRefused,
  placeSubmission,
  readCatalogue,
  subscribeToEvents,
  type LabConfig,
} from '../src/functions/prints/whcc-calls.ts';

let fixtures: FixtureSites;
let local: Server;
let localUrl: string;
const image = Buffer.from('a photograph, as far as the stand-in can tell');
const received: { body: string; signature: string | undefined }[] = [];
const SECRET = 'only-for-these-tests-0123456789abcdef';
const shipTo = {
  name: 'Anna Example',
  addr1: '1 Main St',
  addr2: null,
  city: 'Springfield',
  state: 'IL',
  zip: '62701',
};

beforeAll(async () => {
  fixtures = await startFixtureSites();
  // The image the lab reads, and the callback its events come to.
  local = createServer((request, response) => {
    if (request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'image/jpeg' });
      response.end(image);
      return;
    }
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const signature = request.headers['whcc-signature'];
      received.push({ body, signature: typeof signature === 'string' ? signature : undefined });
      response.writeHead(200);
      response.end();
    });
  });
  await new Promise<void>((resolve) => local.listen(0, '127.0.0.1', resolve));
  localUrl = `http://127.0.0.1:${String((local.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  await fixtures.stop();
  await new Promise((resolve) => local.close(resolve));
});

const config = (apiKey = 'whcc-test-key'): LabConfig => ({
  baseUrl: fixtures.env.WHCC_API_URL,
  apiKey,
});
const noWait = () => Promise.resolve();

describe('the stand-in for WHCC (ADR 0055)', () => {
  it('offers what the API can make, with its sizes, and refuses a key it does not know', async () => {
    const catalogue = await readCatalogue(fetchOnThisMachine, config());
    expect(
      catalogue.map((product) => [product.productRef, product.sizes.map((size) => size.id)]),
    ).toEqual([
      ['lustre-print', ['5x7', '8x10', '11x14']],
      ['metal-print', ['12x18']],
    ]);
    await expect(readCatalogue(fetchOnThisMachine, config(REFUSED_KEY))).rejects.toMatchObject({
      code: 'key_refused',
    });
  });

  it('reads the image of a build and prices it, and places one submission per key', async () => {
    const built = await buildProduct(
      fetchOnThisMachine,
      config(),
      {
        productRef: 'lustre-print',
        sizeId: '8x10',
        quantity: 2,
        imageUrl: `${localUrl}/photo.jpg`,
      },
      noWait,
    );
    expect(built.unitMinor).toBe(1_850);
    const submission = {
      buildId: built.id,
      quantity: 2,
      shipTo,
      returnAddress: null,
      reference: 'a'.repeat(32),
      idempotencyKey: 'print-order:one',
    };
    const first = await placeSubmission(fetchOnThisMachine, config(), submission);
    const again = await placeSubmission(fetchOnThisMachine, config(), submission);
    expect(again.submissionId).toBe(first.submissionId);
    await expect(
      placeSubmission(fetchOnThisMachine, config(), { ...submission, quantity: 3 }),
    ).rejects.toBeInstanceOf(LabRefused);
    const placed = (await (
      await fetchOnThisMachine(`${fixtures.env.WHCC_API_URL}/_stand-in/placed`, { method: 'GET' })
    ).json()) as { placed: { submissionId: string; imageSha256: string; quantity: number }[] };
    const mine = placed.placed.filter((each) => each.submissionId === first.submissionId);
    expect(mine).toEqual([
      expect.objectContaining({
        quantity: 2,
        imageSha256: createHash('sha256').update(image).digest('hex'),
      }),
    ]);
  });

  it('sends the order’s events to the subscription, signed with its own secret', async () => {
    const { signingSecret } = await subscribeToEvents(
      fetchOnThisMachine,
      config(),
      `${localUrl}/events`,
    );
    const built = await buildProduct(
      fetchOnThisMachine,
      config(),
      {
        productRef: 'metal-print',
        sizeId: '12x18',
        quantity: 1,
        imageUrl: `${localUrl}/photo.jpg`,
      },
      noWait,
    );
    await placeSubmission(fetchOnThisMachine, config(), {
      buildId: built.id,
      quantity: 1,
      shipTo,
      returnAddress: null,
      reference: 'b'.repeat(32),
      idempotencyKey: 'print-order:two',
    });
    await expect
      .poll(() => received.filter((event) => event.body.includes('b'.repeat(32))).length, {
        timeout: 5_000,
      })
      .toBe(2);
    for (const event of received.filter((each) => each.body.includes('b'.repeat(32)))) {
      expect(verifyLabSignature(signingSecret, event.signature, event.body, new Date())).toBe(
        'valid',
      );
    }
  });
});

describe('the lab’s webhook', () => {
  const STUDIO = '01890000-0000-7000-8000-00000000000a';
  const signingSecret = 'whsec_the_studios_own';
  const deps = (kept: unknown[]) => ({
    env: { AUTH_SECRET: SECRET } as Env,
    db: {
      studioForLabWebhook: (ref: string) =>
        Promise.resolve(ref === 'c'.repeat(32) ? STUDIO : undefined),
    } as unknown as Database,
    kernel: {
      run(command: unknown, input: unknown) {
        if (command === commands.print.eventSecret) {
          return Promise.resolve({
            status: 'done',
            output: { sealedSigningSecret: seal(SECRET, signingSecret, 'lab-signing') },
          });
        }
        if (command === commands.print.recordEvent) {
          kept.push(input);
          return Promise.resolve({
            status: 'done',
            output: { eventId: '01890000-0000-7000-8000-00000000000b' },
          });
        }
        throw new Error('A command the webhook does not call.');
      },
    } as unknown as Kernel,
  });
  const body = JSON.stringify({
    EventType: 'order.shipped',
    ConfirmationId: 'sub_1',
    OrderId: 'ord_1',
    Reference: '01890000000070008000000000000001',
    ShippingInfo: [
      { Carrier: 'UPS', TrackingNumber: '1Z1', TrackingUrl: 'https://track.example/1Z1' },
    ],
  });
  const now = new Date();
  // Any v1 that matches will do: the real one comes after one that does not.
  const header = (secret: string) =>
    labSignatureHeader(secret, body, Math.floor(now.getTime() / 1000)).replace(
      ',v1=',
      `,v1=${'0'.repeat(64)},v1=`,
    );

  it('keeps a signed event of a studio it knows, and nothing of an address the lab repeats', async () => {
    const kept: unknown[] = [];
    const answer = await receiveLabEvent(
      deps(kept),
      'c'.repeat(32),
      body,
      header(signingSecret),
      now,
    );
    expect(answer).toEqual({ status: 200, body: { received: true, kept: true } });
    expect(kept).toHaveLength(1);
    expect((kept[0] as { facts: Record<string, unknown> }).facts).toMatchObject({
      type: 'shipped',
      submissionId: 'sub_1',
      trackingNumber: '1Z1',
    });
  });

  it('refuses a wrong signature, and an address it does not know, and reads nothing', async () => {
    const kept: unknown[] = [];
    expect(
      (await receiveLabEvent(deps(kept), 'c'.repeat(32), body, header('another'), now)).status,
    ).toBe(400);
    expect(
      (await receiveLabEvent(deps(kept), 'd'.repeat(32), body, header(signingSecret), now)).status,
    ).toBe(404);
    expect(kept).toEqual([]);
  });
});
