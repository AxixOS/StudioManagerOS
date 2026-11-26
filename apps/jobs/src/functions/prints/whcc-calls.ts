/**
 * The calls the platform makes to WHCC (ADR 0055), and nothing else: the
 * catalogue, building a configured product, placing a submission, asking where
 * it is, and the event subscription. Each studio's own key goes with each call.
 *
 * Only this file speaks to WHCC. On this machine and in the suite its address
 * is the stand-in's (`WHCC_API_URL`); outside production the guard keeps it off
 * the live host. The shapes are WHCC's documented ones as read on 23 Nov 2026,
 * to be confirmed against its stage host with a test key.
 */
import { z } from 'zod';

/** The API version every call names (WHCC-API-Version). */
export const WHCC_API_VERSION = '2026-10';

export type LabFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface LabConfig {
  baseUrl: string;
  /** The studio's own key, opened from its seal for this call only. */
  apiKey: string;
}

/** WHCC said no, for a reason a retry would not change: the key, the order or the answer. */
export class LabRefused extends Error {
  readonly code: 'key_refused' | 'refused' | 'conflict' | 'answer_unreadable';

  constructor(code: LabRefused['code'], detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

interface Call {
  method: 'GET' | 'POST';
  path: string;
  json?: unknown;
  idempotencyKey?: string;
}

async function call(fetch: LabFetch, config: LabConfig, request: Call): Promise<unknown> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${config.apiKey}`,
    'whcc-api-version': WHCC_API_VERSION,
    accept: 'application/json',
  };
  if (request.idempotencyKey !== undefined) headers['idempotency-key'] = request.idempotencyKey;
  if (request.json !== undefined) headers['content-type'] = 'application/json';
  // A network failure or a 5xx is thrown as it is: the job's retries take care of it.
  const answer = await fetch(`${config.baseUrl}${request.path}`, {
    method: request.method,
    headers,
    ...(request.json === undefined ? {} : { body: JSON.stringify(request.json) }),
  });
  if (answer.status === 401 || answer.status === 403)
    throw new LabRefused('key_refused', request.path);
  if (answer.status === 409) throw new LabRefused('conflict', request.path);
  if (answer.status >= 400 && answer.status < 500) {
    throw new LabRefused('refused', `${request.path} ${String(answer.status)}`);
  }
  if (!answer.ok) throw new Error(`WHCC answered ${String(answer.status)} to ${request.path}.`);
  return answer.json();
}

const read = <T>(schema: z.ZodType<T>, value: unknown, what: string): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new LabRefused('answer_unreadable', what);
  return parsed.data;
};

// ── The catalogue ───────────────────────────────────────────────────────────

const productList = z.object({
  data: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      category: z.string().nullish(),
      completion: z.string().nullish(),
    }),
  ),
  nextCursor: z.string().nullish(),
});

const productDetail = z.object({
  configuration: z.object({
    fields: z.array(
      z.object({
        id: z.string(),
        values: z.array(
          z.object({
            id: z.string(),
            name: z.string().nullish(),
            width: z.number().nullish(),
            height: z.number().nullish(),
            enabled: z.boolean().nullish(),
          }),
        ),
      }),
    ),
  }),
});

export interface LabProduct {
  productRef: string;
  name: string;
  category: string | null;
  sizes: { id: string; label: string; width: number; height: number }[];
}

/** The products the studio can sell through the API, each with the sizes it is made in. At most 200. */
export async function readCatalogue(fetch: LabFetch, config: LabConfig): Promise<LabProduct[]> {
  const products: LabProduct[] = [];
  let cursor: string | null | undefined;
  do {
    const page = read(
      productList,
      await call(fetch, config, {
        method: 'GET',
        path: `/v1/catalog/products?limit=50${cursor === undefined || cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
      }),
      'catalogue',
    );
    for (const entry of page.data.filter((each) => (each.completion ?? 'api') === 'api')) {
      const detail = read(
        productDetail,
        await call(fetch, config, {
          method: 'GET',
          path: `/v1/catalog/products/${encodeURIComponent(entry.ref)}`,
        }),
        'product',
      );
      const sizes = detail.configuration.fields.find((field) => field.id === 'size')?.values ?? [];
      products.push({
        productRef: entry.ref,
        name: entry.name,
        category: entry.category ?? null,
        sizes: sizes
          .filter((size) => size.enabled !== false)
          .map((size) => ({
            id: size.id,
            label: size.name ?? size.id,
            width: size.width ?? 0,
            height: size.height ?? 0,
          })),
      });
    }
    cursor = page.nextCursor;
  } while (cursor !== null && cursor !== undefined && products.length < 200);
  return products.filter((product) => product.sizes.length > 0);
}

// ── Building and placing ────────────────────────────────────────────────────

const money = z.object({ amount: z.number().int(), currency: z.string() });
const built = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      unitPrice: money.nullish(),
    }),
  ),
});

/** Builds a configured product and waits until the lab has priced it. Answers its id and unit price. */
export async function buildProduct(
  fetch: LabFetch,
  config: LabConfig,
  product: { productRef: string; sizeId: string; quantity: number; imageUrl: string },
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<{ id: string; unitMinor: number }> {
  const started = read(
    built,
    await call(fetch, config, {
      method: 'POST',
      path: '/v1/commerce/configured-products',
      json: {
        configuredProducts: [
          {
            productId: product.productRef,
            selections: { size: product.sizeId, quantity: product.quantity },
            images: [{ url: product.imageUrl }],
          },
        ],
      },
    }),
    'build',
  );
  const id = started.data[0]?.id;
  if (id === undefined) throw new LabRefused('answer_unreadable', 'build');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const polled = read(
      built,
      await call(fetch, config, {
        method: 'GET',
        path: `/v1/commerce/configured-products?ids=${encodeURIComponent(id)}`,
      }),
      'build poll',
    );
    const item = polled.data[0];
    if (item?.status === 'failed') throw new LabRefused('refused', 'build failed');
    if (item?.status === 'ready' && item.unitPrice != null)
      return { id, unitMinor: item.unitPrice.amount };
    await wait(500 * (attempt + 1));
  }
  // Still building: a retry of the job asks again.
  throw new Error('WHCC did not finish building in time.');
}

export interface ShipTo {
  name: string;
  addr1: string;
  addr2: string | null;
  city: string;
  state: string;
  zip: string;
}

const placed = z.object({
  id: z.string(),
  orders: z.array(z.object({ id: z.string() })).nullish(),
});

/** Places a built product once: the same key always answers the same submission. */
export async function placeSubmission(
  fetch: LabFetch,
  config: LabConfig,
  submission: {
    buildId: string;
    quantity: number;
    shipTo: ShipTo;
    returnAddress: ShipTo | null;
    reference: string;
    idempotencyKey: string;
  },
): Promise<{ submissionId: string; labOrderId: string | null }> {
  const address = (to: ShipTo) => ({ ...to, addr2: to.addr2 ?? undefined, country: 'US' });
  const answer = read(
    placed,
    await call(fetch, config, {
      method: 'POST',
      path: '/v1/commerce/submissions',
      idempotencyKey: submission.idempotencyKey,
      json: {
        items: [{ configuredProductId: submission.buildId, quantity: submission.quantity }],
        shipping: {
          type: 'dropship',
          priority: 'dropship_lowest_cost',
          address: address(submission.shipTo),
          ...(submission.returnAddress === null
            ? {}
            : { returnAddress: address(submission.returnAddress) }),
        },
        reference: submission.reference,
      },
    }),
    'submission',
  );
  return { submissionId: answer.id, labOrderId: answer.orders?.[0]?.id ?? null };
}

const submissionState = z.object({
  id: z.string(),
  status: z.string(),
  reference: z.string().nullish(),
  orders: z
    .array(
      z.object({
        id: z.string(),
        shipments: z
          .array(
            z.object({
              carrier: z.string().nullish(),
              trackingNumber: z.string().nullish(),
              trackingUrl: z.string().nullish(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
});
export type SubmissionState = z.infer<typeof submissionState>;

export async function readSubmission(
  fetch: LabFetch,
  config: LabConfig,
  submissionId: string,
): Promise<SubmissionState> {
  return read(
    submissionState,
    await call(fetch, config, {
      method: 'GET',
      path: `/v1/commerce/submissions/${encodeURIComponent(submissionId)}`,
    }),
    'submission state',
  );
}

// ── Events ──────────────────────────────────────────────────────────────────

const subscription = z.object({ id: z.string(), signingSecret: z.string().nullish() });

/** Subscribes the studio's account to its order events at our webhook, and switches it on. */
export async function subscribeToEvents(
  fetch: LabFetch,
  config: LabConfig,
  callbackUri: string,
): Promise<{ subscriptionId: string; signingSecret: string }> {
  const made = read(
    subscription,
    await call(fetch, config, {
      method: 'POST',
      path: '/v1/fulfillment/event-subscriptions',
      json: {
        destination: { type: 'webhook', callbackUri, version: 2 },
        eventTypes: ['order.accepted', 'order.rejected', 'order.shipped', 'order.cancelled'],
      },
    }),
    'subscription',
  );
  if (made.signingSecret == null) throw new LabRefused('answer_unreadable', 'subscription secret');
  await call(fetch, config, {
    method: 'POST',
    path: `/v1/fulfillment/event-subscriptions/${encodeURIComponent(made.id)}/enable`,
  });
  return { subscriptionId: made.id, signingSecret: made.signingSecret };
}
