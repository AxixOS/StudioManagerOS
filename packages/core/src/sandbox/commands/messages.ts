/**
 * The studio's sandbox outbox: emails that an environment captured instead of
 * sending (ADR 0007). Reading them is how a person on a preview sees what a
 * client would have received.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';

export const sandboxListMessages = defineCommand({
  name: 'sandbox.list-messages',
  summary: 'List the emails this studio would have sent from a sandboxed environment.',
  input: z.strictObject({}),
  output: z.strictObject({
    messages: z.array(
      z.strictObject({
        id: z.uuid(),
        template: z.string(),
        to: z.string(),
        subject: z.string(),
        text: z.string(),
        capturedAt: z.iso.datetime(),
      }),
    ),
  }),
  permission: 'sandbox:read',
  effect: 'read',
  async handler(ctx) {
    const messages = await queries.sandbox.listSandboxMessages(ctx.tx);
    return {
      messages: messages.map((message) => ({
        id: message.id,
        template: message.template,
        to: message.toAddress,
        subject: message.subject,
        text: message.text,
        capturedAt: message.createdAt.toISOString(),
      })),
    };
  },
});
