/**
 * The print shop's work in the jobs app (ADR 0055): connecting a studio's lab
 * account, asking the lab a print's price, placing a paid order once, and
 * acting on what the lab says. The commands decide and record; this speaks to
 * WHCC through `whcc-calls.ts` and signs the image address it hands over.
 */
import { commands, parseEvent } from '@studio/core';
import { unseal } from '@studio/core/booking';
import { IMAGE_SIGNED_SECONDS, LAB_KEY_SEAL, LAB_SIGNING_SEAL } from '@studio/core/prints';
import { seal } from '@studio/core/booking';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';
import {
  buildProduct,
  LabRefused,
  placeSubmission,
  readCatalogue,
  subscribeToEvents,
  type LabConfig,
} from './whcc-calls.ts';

export type Deps = Pick<Container, 'kernel' | 'env' | 'lab' | 'labFetch' | 'storage'>;

/** Where the lab reads the neutral picture a price is asked with: a draft is never billed. */
const PRICE_PROBE_KEY = 'lab/price-probe.jpg';

/** The lab with a studio's key opened for this one piece of work. */
function configOf(c: Deps, sealedKey: string): LabConfig | undefined {
  if (c.lab === null) return undefined;
  const apiKey = unseal(c.env.AUTH_SECRET, sealedKey, LAB_KEY_SEAL);
  return apiKey === undefined ? undefined : { baseUrl: c.lab.baseUrl, apiKey };
}

export async function connectAccount(c: Deps, studioId: string): Promise<string> {
  const jobs = asJobs(studioId);
  const account = await runAsJobs(c.kernel.run(commands.print.accountJob, {}, jobs));
  if (account === null) return 'no_account';
  const config = configOf(c, account.sealedKey);
  const fail = async (failure: 'key_refused' | 'lab_unreachable') => {
    await runAsJobs(
      c.kernel.run(commands.print.recordAccount, { outcome: { kind: 'failed', failure } }, jobs),
    );
    return failure;
  };
  if (config === undefined || c.lab === null) return fail('lab_unreachable');
  try {
    const catalogue = await readCatalogue(c.labFetch, config);
    let subscription: { subscriptionId: string; sealedSigningSecret: string | null };
    if (account.subscriptionId === null) {
      const made = await subscribeToEvents(
        c.labFetch,
        config,
        `${c.lab.eventsUrl}/${account.webhookRef}`,
      );
      subscription = {
        subscriptionId: made.subscriptionId,
        sealedSigningSecret: seal(c.env.AUTH_SECRET, made.signingSecret, LAB_SIGNING_SEAL),
      };
    } else {
      subscription = { subscriptionId: account.subscriptionId, sealedSigningSecret: null };
    }
    await runAsJobs(
      c.kernel.run(
        commands.print.recordAccount,
        { outcome: { kind: 'connected', ...subscription, catalogue } },
        jobs,
      ),
    );
    return 'connected';
  } catch (error) {
    if (error instanceof LabRefused) {
      return fail(error.code === 'key_refused' ? 'key_refused' : 'lab_unreachable');
    }
    throw error;
  }
}

/** A neutral grey picture, stored once, that a price is asked with. */
async function priceProbeUrl(c: Deps): Promise<string> {
  if ((await c.storage.head('originals', PRICE_PROBE_KEY)) === undefined) {
    const { default: sharp } = await import('sharp');
    const body = await sharp({
      create: { width: 2400, height: 3000, channels: 3, background: { r: 128, g: 128, b: 128 } },
    })
      .jpeg({ quality: 70 })
      .toBuffer();
    await c.storage.put({
      bucket: 'originals',
      key: PRICE_PROBE_KEY,
      body,
      contentType: 'image/jpeg',
    });
  }
  return c.storage.presignGet({
    bucket: 'originals',
    key: PRICE_PROBE_KEY,
    expiresInSeconds: 3600,
    downloadAs: 'price-probe.jpg',
  });
}

export async function priceProduct(c: Deps, studioId: string, productId: string): Promise<string> {
  const jobs = asJobs(studioId);
  const job = await runAsJobs(c.kernel.run(commands.print.priceJob, { productId }, jobs));
  const config = job === null ? undefined : configOf(c, job.sealedKey);
  if (job === null || config === undefined) return 'skipped';
  try {
    const built = await buildProduct(c.labFetch, config, {
      productRef: job.productRef,
      sizeId: job.sizeId,
      quantity: 1,
      imageUrl: await priceProbeUrl(c),
    });
    await runAsJobs(
      c.kernel.run(
        commands.print.recordLabPrice,
        { productId, labPriceMinor: built.unitMinor },
        jobs,
      ),
    );
    return 'priced';
  } catch (error) {
    // The admin shows no lab price then; the studio's own price stands.
    if (error instanceof LabRefused) return 'refused';
    throw error;
  }
}

/**
 * Places a paid order once. The claim lets one run through; the build is made
 * once and recorded before the order is submitted; the submission carries the
 * order's own key, so a retry after any failure places nothing twice.
 */
export async function placeOrder(c: Deps, studioId: string, orderId: string): Promise<string> {
  const jobs = asJobs(studioId);
  const failed = async (failure: 'refused' | 'image_unreadable' | 'lab_not_connected') => {
    await runAsJobs(
      c.kernel.run(
        commands.print.recordPlacing,
        { orderId, outcome: { kind: 'failed', failure } },
        jobs,
      ),
    );
    return failure;
  };
  let claim;
  try {
    claim = await runAsJobs(c.kernel.run(commands.print.claim, { orderId }, jobs));
  } catch (error) {
    if (error instanceof Error && /lab_not_connected/.test(error.message)) return 'not_connected';
    throw error;
  }
  if (claim === null) return 'not_claimed';
  const config = configOf(c, claim.sealedKey);
  if (config === undefined) return failed('lab_not_connected');
  try {
    let buildId = claim.labBuildId;
    if (buildId === null) {
      // The original, as uploaded, signed for the seven days the lab may read it.
      const imageUrl = await c.storage.presignGet({
        bucket: 'originals',
        key: claim.originalKey,
        expiresInSeconds: IMAGE_SIGNED_SECONDS,
        downloadAs: 'print.jpg',
      });
      const built = await buildProduct(c.labFetch, config, {
        productRef: claim.productRef,
        sizeId: claim.sizeId,
        quantity: claim.quantity,
        imageUrl,
      });
      buildId = built.id;
      await runAsJobs(
        c.kernel.run(commands.print.recordBuild, { orderId, labBuildId: buildId }, jobs),
      );
    }
    const placed = await placeSubmission(c.labFetch, config, {
      buildId,
      quantity: claim.quantity,
      shipTo: claim.shipTo,
      returnAddress: claim.returnAddress,
      reference: claim.reference,
      idempotencyKey: claim.idempotencyKey,
    });
    await runAsJobs(
      c.kernel.run(
        commands.print.recordPlacing,
        { orderId, outcome: { kind: 'placed', ...placed } },
        jobs,
      ),
    );
    return 'placed';
  } catch (error) {
    if (error instanceof LabRefused) {
      return failed(error.code === 'key_refused' ? 'lab_not_connected' : 'refused');
    }
    throw error;
  }
}

export const printAccount = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'print.account',
      name: 'Connect a studio’s print lab account',
      triggers: [{ event: 'print/account.connecting' }],
      retries: 3,
      idempotency: 'event.data.attemptId',
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    ({ event }) => connectAccount(c, parseEvent('print/account.connecting', event.data).studioId),
  );

export const printPrice = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'print.price',
      name: 'Ask the lab what a print costs the studio',
      triggers: [{ event: 'print/product.added' }],
      retries: 3,
      idempotency: 'event.data.productId',
      concurrency: [{ key: 'event.data.studioId', limit: 2 }],
    },
    ({ event }) => {
      const data = parseEvent('print/product.added', event.data);
      return priceProduct(c, data.studioId, data.productId);
    },
  );

export const printPlace = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'print.place',
      name: 'Place a paid print order at the lab, once',
      triggers: [{ event: 'print/order.paid' }],
      retries: 5,
      idempotency: 'event.data.attemptId',
      // One order at a time: two runs for one order would only wait on its claim.
      concurrency: [{ key: 'event.data.orderId', limit: 1 }],
    },
    ({ event }) => {
      const data = parseEvent('print/order.paid', event.data);
      return placeOrder(c, data.studioId, data.orderId);
    },
  );

export const printEvent = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'print.event',
      name: 'Act on what the print lab said',
      triggers: [{ event: 'print/event.received' }],
      retries: 3,
      idempotency: 'event.data.eventId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event }) => {
      const data = parseEvent('print/event.received', event.data);
      return runAsJobs(
        c.kernel.run(commands.print.processEvent, { eventId: data.eventId }, asJobs(data.studioId)),
      );
    },
  );
