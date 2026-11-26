import { Hono } from 'hono';
import { serve } from 'inngest/hono';
import type { Container } from './container.ts';
import { functionsOf } from './functions/index.ts';
import { receiveStripeEvent } from './functions/payments/webhook.ts';
import { receiveInbound } from './functions/messages/inbound.ts';
import { receiveLabEvent } from './functions/prints/lab-events.ts';

/**
 * The jobs app's whole HTTP surface (ADR 0007): the endpoint the job system
 * calls to run a function, a health check, the one Stripe webhook (ADR 0051)
 * the print lab's webhook, one address per studio (ADR 0055), and the inbound mail
 * provider's webhook (ADR 0059).
 */
export function createApp(container: Container): Hono {
  const app = new Hono();

  app.get('/healthz', async (context) => {
    try {
      await container.db.health();
      return context.json({ status: 'ok' });
    } catch {
      return context.json({ status: 'degraded' }, 503);
    }
  });

  // The raw body, as it came: the signature is over exactly these bytes.
  app.post('/webhooks/stripe', async (context) => {
    const answer = await receiveStripeEvent(
      container,
      await context.req.text(),
      context.req.header('stripe-signature'),
    );
    return context.json(answer.body, answer.status);
  });

  // Each studio's lab subscription posts to its own random name; the body is checked raw too.
  app.post('/webhooks/whcc/:ref', async (context) => {
    const answer = await receiveLabEvent(
      container,
      context.req.param('ref'),
      await context.req.text(),
      context.req.header('whcc-signature'),
    );
    return context.json(answer.body, answer.status);
  });

  // What a client wrote back: signed the way Resend signs (Svix), over the raw body.
  app.post('/webhooks/inbound', async (context) => {
    const answer = await receiveInbound(container, await context.req.text(), {
      id: context.req.header('webhook-id') ?? context.req.header('svix-id'),
      timestamp: context.req.header('webhook-timestamp') ?? context.req.header('svix-timestamp'),
      signature: context.req.header('webhook-signature') ?? context.req.header('svix-signature'),
    });
    return context.json(answer.body, answer.status);
  });

  app.on(
    ['GET', 'PUT', 'POST'],
    '/api/inngest',
    serve({
      client: container.inngest,
      functions: functionsOf(container),
      ...(container.env.INNGEST_SIGNING_KEY === undefined
        ? {}
        : { signingKey: container.env.INNGEST_SIGNING_KEY }),
    }),
  );

  return app;
}
