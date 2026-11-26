/**
 * A stand-in for WHCC on `whcc.localhost:<port>` (ADR 0055): the catalogue,
 * building a configured product, placing a submission once per idempotency
 * key, its state, and event subscriptions whose events it signs as WHCC signs
 * them. No test and no run on this machine ever reaches WHCC.
 *
 * It fetches the image of every build, so a test can hold the lab to the right
 * photograph, and it tells what it placed through `/_stand-in/placed`.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { labSignatureHeader } from '@studio/core/prints';

/** A key the stand-in refuses, as WHCC refuses a key it does not know. */
export const REFUSED_KEY = 'whcc-refused-key';

const CATALOGUE = [
  {
    ref: 'lustre-print',
    name: 'Lustre print',
    category: 'prints',
    completion: 'api',
    sizes: [
      { id: '5x7', name: '5×7', width: 5, height: 7, price: 600 },
      { id: '8x10', name: '8×10', width: 8, height: 10, price: 1_850 },
      { id: '11x14', name: '11×14', width: 11, height: 14, price: 3_200 },
    ],
  },
  {
    ref: 'metal-print',
    name: 'Metal print',
    category: 'wall',
    completion: 'api',
    sizes: [{ id: '12x18', name: '12×18', width: 12, height: 18, price: 7_400 }],
  },
  // Made only in WHCC's editor: never offered through the API.
  { ref: 'album', name: 'Album', category: 'albums', completion: 'editor', sizes: [] },
];

interface Build {
  id: string;
  productRef: string;
  sizeId: string;
  quantity: number;
  imageUrl: string;
  imageSha256: string | null;
  unitPrice: number;
}

interface Submission {
  id: string;
  key: string;
  body: string;
  orderId: string;
  reference: string;
  buildId: string;
  quantity: number;
  state: string;
  status: 'placed' | 'shipped';
}

export interface WhccStandIn {
  answer(request: IncomingMessage, response: ServerResponse): void;
}

const json = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

export function createWhccStandIn(): WhccStandIn {
  const builds = new Map<string, Build>();
  const submissions = new Map<string, Submission>();
  const byKey = new Map<string, Submission>();
  const subscriptions = new Map<
    string,
    { callbackUri: string; secret: string; enabled: boolean }
  >();
  const id = (prefix: string) => `${prefix}_${randomBytes(8).toString('hex')}`;

  /** Sends an event of a submission to every enabled subscription, signed with its own secret. */
  const send = (
    submission: Submission,
    type: string,
    extra: Record<string, unknown> = {},
  ): void => {
    const body = JSON.stringify({
      EventType: type,
      ConfirmationId: submission.id,
      OrderId: submission.orderId,
      Reference: submission.reference,
      ...extra,
    });
    for (const subscription of subscriptions.values()) {
      if (!subscription.enabled) continue;
      const at = Math.floor(Date.now() / 1000);
      void fetch(subscription.callbackUri, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'whcc-signature': labSignatureHeader(subscription.secret, body, at),
        },
        body,
      }).catch(() => undefined);
    }
  };

  const route = async (request: IncomingMessage, response: ServerResponse, body: string) => {
    const url = new URL(request.url ?? '/', 'http://whcc.localhost');
    const path = url.pathname.replace(/^\/api/, '');
    const method = request.method ?? 'GET';

    // For the tests: what was placed, and with which image.
    if (path === '/_stand-in/placed' && method === 'GET') {
      json(response, 200, {
        placed: [...submissions.values()].map((submission) => ({
          submissionId: submission.id,
          reference: submission.reference,
          quantity: submission.quantity,
          state: submission.state,
          imageSha256: builds.get(submission.buildId)?.imageSha256 ?? null,
        })),
      });
      return;
    }

    const key = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (key === undefined || key === REFUSED_KEY) {
      json(response, 401, { error: 'unauthorized' });
      return;
    }

    if (path === '/v1/catalog/products' && method === 'GET') {
      json(response, 200, {
        data: CATALOGUE.map(({ ref, name, category, completion }) => ({
          ref,
          name,
          category,
          completion,
        })),
        nextCursor: null,
      });
      return;
    }
    const productRef = /^\/v1\/catalog\/products\/([^/]+)$/.exec(path)?.[1];
    if (productRef !== undefined && method === 'GET') {
      const product = CATALOGUE.find((each) => each.ref === decodeURIComponent(productRef));
      if (product === undefined) {
        json(response, 404, { error: 'not_found' });
        return;
      }
      json(response, 200, {
        ref: product.ref,
        configuration: {
          fields: [
            {
              id: 'size',
              values: product.sizes.map(({ id: sizeId, name, width, height }) => ({
                id: sizeId,
                name,
                width,
                height,
                enabled: true,
              })),
            },
          ],
        },
      });
      return;
    }

    if (path === '/v1/commerce/configured-products' && method === 'POST') {
      const asked = (JSON.parse(body) as { configuredProducts?: Record<string, unknown>[] })
        .configuredProducts?.[0];
      const product = CATALOGUE.find((each) => each.ref === asked?.productId);
      const selections = (asked?.selections ?? {}) as { size?: string; quantity?: number };
      const size = product?.sizes.find((each) => each.id === selections.size);
      const imageUrl = ((asked?.images ?? []) as { url?: string }[])[0]?.url;
      if (product === undefined || size === undefined || typeof imageUrl !== 'string') {
        json(response, 422, { error: 'invalid_configuration' });
        return;
      }
      // The lab reads the image: the stand-in does too, and remembers what it was.
      let imageSha256: string | null = null;
      try {
        const image = await fetch(imageUrl);
        if (image.ok)
          imageSha256 = createHash('sha256')
            .update(Buffer.from(await image.arrayBuffer()))
            .digest('hex');
      } catch {
        // An address the lab cannot read: the build fails below.
      }
      if (imageSha256 === null) {
        json(response, 422, { error: 'image_unreadable' });
        return;
      }
      const build: Build = {
        id: id('cp'),
        productRef: product.ref,
        sizeId: size.id,
        quantity: selections.quantity ?? 1,
        imageUrl,
        imageSha256,
        unitPrice: size.price,
      };
      builds.set(build.id, build);
      json(response, 202, {
        data: [{ id: build.id, status: 'building' }],
        actions: { poll: `/api/v1/commerce/configured-products?ids=${build.id}` },
      });
      return;
    }
    if (path === '/v1/commerce/configured-products' && method === 'GET') {
      const ids = (url.searchParams.get('ids') ?? '').split(',');
      json(response, 200, {
        data: ids.flatMap((each) => {
          const build = builds.get(each);
          return build === undefined
            ? []
            : [
                {
                  id: build.id,
                  status: 'ready',
                  unitPrice: { amount: build.unitPrice, currency: 'USD' },
                },
              ];
        }),
      });
      return;
    }

    if (path === '/v1/commerce/submissions' && method === 'POST') {
      const idempotencyKey = request.headers['idempotency-key'];
      if (typeof idempotencyKey !== 'string' || idempotencyKey === '') {
        json(response, 400, { error: 'idempotency_key_required' });
        return;
      }
      const earlier = byKey.get(idempotencyKey);
      if (earlier !== undefined) {
        // The same key places nothing new: the same body answers the first submission.
        if (earlier.body !== body) {
          json(response, 409, { error: 'submission.idempotency_conflict' });
          return;
        }
        json(response, 202, {
          id: earlier.id,
          status: earlier.status,
          orders: [{ id: earlier.orderId }],
        });
        return;
      }
      const asked = JSON.parse(body) as {
        items?: { configuredProductId?: string; quantity?: number }[];
        shipping?: { type?: string; address?: { state?: string; country?: string } };
        reference?: string;
      };
      const build = builds.get(asked.items?.[0]?.configuredProductId ?? '');
      if (
        build === undefined ||
        asked.shipping?.type !== 'dropship' ||
        asked.shipping.address?.country !== 'US'
      ) {
        json(response, 422, { error: 'invalid_submission' });
        return;
      }
      const submission: Submission = {
        id: id('sub'),
        key: idempotencyKey,
        body,
        orderId: id('ord'),
        reference: (asked.reference ?? '').slice(0, 32),
        buildId: build.id,
        quantity: asked.items?.[0]?.quantity ?? 1,
        state: asked.shipping.address.state ?? '',
        status: 'placed',
      };
      submissions.set(submission.id, submission);
      byKey.set(idempotencyKey, submission);
      json(response, 202, {
        id: submission.id,
        status: 'placed',
        orders: [{ id: submission.orderId }],
      });
      // The lab accepts the order, and ships it soon after.
      setTimeout(() => {
        send(submission, 'order.accepted', { Event: 'Processed', Status: 'Accepted' });
      }, 300);
      setTimeout(() => {
        submission.status = 'shipped';
        send(submission, 'order.shipped', {
          Event: 'Shipped',
          ShippingInfo: [
            {
              Carrier: 'UPS',
              TrackingNumber: `1Z${submission.orderId.slice(4, 14).toUpperCase()}`,
              TrackingUrl: `https://whcc.localhost/track/${submission.orderId}`,
            },
          ],
        });
      }, 1_500);
      return;
    }
    const submissionId = /^\/v1\/commerce\/submissions\/([^/]+)$/.exec(path)?.[1];
    if (submissionId !== undefined && method === 'GET') {
      const submission = submissions.get(submissionId);
      if (submission === undefined) {
        json(response, 404, { error: 'not_found' });
        return;
      }
      json(response, 200, {
        id: submission.id,
        status: submission.status,
        reference: submission.reference,
        orders: [
          {
            id: submission.orderId,
            shipments:
              submission.status === 'shipped'
                ? [
                    {
                      carrier: 'UPS',
                      trackingNumber: `1Z${submission.orderId.slice(4, 14).toUpperCase()}`,
                    },
                  ]
                : [],
          },
        ],
      });
      return;
    }

    if (path === '/v1/fulfillment/event-subscriptions' && method === 'POST') {
      const asked = JSON.parse(body) as { destination?: { callbackUri?: string } };
      const callbackUri = asked.destination?.callbackUri;
      if (typeof callbackUri !== 'string') {
        json(response, 422, { error: 'callback_required' });
        return;
      }
      const subscriptionId = id('es');
      const secret = `whsec_${randomBytes(16).toString('hex')}`;
      subscriptions.set(subscriptionId, { callbackUri, secret, enabled: false });
      json(response, 201, { id: subscriptionId, status: 'disabled', signingSecret: secret });
      return;
    }
    const enable = /^\/v1\/fulfillment\/event-subscriptions\/([^/]+)\/enable$/.exec(path)?.[1];
    if (enable !== undefined && method === 'POST') {
      const subscription = subscriptions.get(enable);
      if (subscription === undefined) {
        json(response, 404, { error: 'not_found' });
        return;
      }
      subscription.enabled = true;
      json(response, 200, { id: enable, status: 'enabled' });
      return;
    }
    json(response, 404, { error: 'not_found' });
  };

  return {
    answer(request, response) {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        route(request, response, body).catch(() => {
          if (!response.headersSent) json(response, 500, { error: 'stand_in_failed' });
        });
      });
    },
  };
}
