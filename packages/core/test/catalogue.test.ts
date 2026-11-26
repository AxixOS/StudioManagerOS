/**
 * Rules that must hold for EVERY command, including ones added in later phases
 * (ADR 0020). A new command fails here until it follows them.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { holdersOf, PERMISSIONS } from '../src/auth/permissions.ts';
import { allCommands, registry } from '../src/commands.ts';
import {
  CATEGORIES,
  decide,
  defineCommand,
  isConsequential,
  NEVER_EXPOSED,
  type Actor,
} from '../src/kernel/index.ts';
import {
  asAssistant,
  asClient,
  asMcpStudio,
  asSystem,
  asUser,
  asVisitor,
} from '../src/testing/index.ts';
import { COMMAND_NAMES } from './command-names.ts';

const STUDIO = '0193a000-0000-7000-8000-00000000000a';
const who = { userId: '0193a000-0000-7000-8000-0000000000a1', studioId: STUDIO };

const owner = asUser({ ...who, role: 'owner' });
const aiDoors: Actor[] = [
  asAssistant({ ...who, role: 'owner' }),
  asMcpStudio({ ...who, role: 'owner' }),
  { kind: 'mcp-public', door: 'mcp-public', studioId: STUDIO },
];
const visitor = asVisitor(STUDIO);
const client = asClient(
  STUDIO,
  '0193a000-0000-7000-8000-0000000000c1',
  '0193a000-0000-7000-8000-0000000000c2',
);
const everyActor: Actor[] = [owner, ...aiDoors, visitor, client, asSystem('jobs', STUDIO)];

describe('command catalogue', () => {
  it('has the commands of this phase', () => {
    expect(allCommands.map((command) => command.name).sort()).toEqual(COMMAND_NAMES);
    expect(registry.all()).toHaveLength(allCommands.length);
  });

  it.each(allCommands)('$name declares everything a command must', (command) => {
    expect(command.summary.length).toBeGreaterThan(10);
    expect(PERMISSIONS).toContain(command.permission);
    expect(CATEGORIES).toContain(command.category);
    expect(command.input).toBeInstanceOf(z.ZodType);
    expect(command.output).toBeInstanceOf(z.ZodType);
    // Unknown keys are refused, so a typo can never be silently dropped.
    expect(command.input.safeParse({ __unexpected: true }).success).toBe(false);
  });

  it('every permission a command asks for is held by somebody', () => {
    for (const command of allCommands) {
      expect(holdersOf(command.permission), command.name).not.toEqual([]);
    }
  });

  it('every command that sends, charges, deletes, publishes or issues becomes a proposal, for every actor that may call it', () => {
    const consequential = allCommands.filter((command) => isConsequential(command.effect));
    expect(consequential.map((command) => command.name).sort()).toEqual([
      'asset.erase',
      'client.erase',
      'contract.send',
      'document.issue',
      'document.send',
      'gallery.send',
      'invoicing.enable-reminders',
      'lead.book',
      'member.invite',
      'migration.import',
      'page.move',
      'page.publish',
      'page.schedule-publish',
      'page.unpublish',
      'payment.refund',
      'payments.enable-receipts',
      'print.retry-placing',
      'questionnaire.send',
      'redirect.add',
      'redirect.import',
      'redirect.remove',
      'sequence.enable',
      'site.publish',
      'site.set-assistants',
      'site.set-footer',
      'site.set-legal',
      'site.set-look',
      'studio.export',
      'voucher.refund',
    ]);
    for (const command of consequential) {
      expect(command.preview, command.name).toBeTypeOf('function');
      for (const actor of everyActor) {
        expect(decide(command, actor), `${command.name} by ${actor.kind}`).not.toBe('run');
      }
      expect(decide(command, owner), command.name).toBe('propose');
    }
  });

  it('account, credential, webhook, sync, export and platform commands are closed to every AI door', () => {
    const closed = allCommands.filter((command) => NEVER_EXPOSED.includes(command.category));
    expect(closed.length).toBeGreaterThan(0);
    for (const command of closed) {
      for (const actor of aiDoors) {
        expect(decide(command, actor), `${command.name} by ${actor.kind}`).toBe('denied');
      }
    }
  });

  it('an AI door may run a command directly only if it is a read', () => {
    for (const command of allCommands) {
      for (const door of ['assistant', 'mcpStudio'] as const) {
        if (command.exposure[door] === 'read') {
          expect(command.effect, `${command.name} is exposed as read`).toBe('read');
        }
      }
      if (command.exposure.mcpPublic) {
        expect(isConsequential(command.effect), `${command.name} is public`).toBe(false);
      }
    }
  });

  it('the public site can run ten reads and hand in ten forms, and can propose nothing', () => {
    const open = allCommands.filter((command) => decide(command, visitor) !== 'denied');
    expect(open.map((command) => command.name).sort()).toEqual([
      // The free times, and a booking seen by its link (ADR 0047).
      'booking.availability',
      // A client cancels or moves their own booking by its link (ADR 0047).
      'booking.cancel-own',
      'booking.manage',
      'booking.move-own',
      // A booking, checked on the server (ADR 0047).
      'booking.request',
      // A client reads an invoice by its link and presses "Pay" (ADR 0051).
      'invoice.checkout',
      'invoice.shared',
      // An enquiry (ADR 0045).
      'lead.submit',
      // Unsubscribing from marketing email by the link in one (ADR 0059).
      'message.unsubscribe',
      // Signing in to the portal (ADR 0053): asking for a link, its page, its button, the
      // session a cookie names, and signing out. `portal.session` is the one read that answers
      // with ids: the route builds the portal actor from them, and they are never drawn.
      'portal.open-link',
      'portal.request-link',
      'portal.session',
      'portal.sign-in',
      'portal.sign-out',
      // Shows drafts, and only to the holder of the site's preview link.
      'site.preview-page',
      'site.view-map',
      'site.view-page',
      // The voucher shop: its products, an order, and where an order is (ADR 0052).
      'voucher.order',
      'voucher.order-state',
      'voucher.shop',
    ]);
    for (const command of allCommands) {
      const decision = decide(command, visitor);
      expect(decision, command.name).not.toBe('propose');
      if (decision === 'run') {
        expect(command.effect, command.name).toBe(command.exposure.siteForm ? 'write' : 'read');
        expect(NEVER_EXPOSED, command.name).not.toContain(command.category);
      }
    }
  });

  it('a client in the portal runs only what opens itself to it, reads and writes, and proposes nothing', () => {
    const open = allCommands.filter((command) => decide(command, client) !== 'denied');
    expect(open.map((command) => command.name).sort()).toEqual([
      // A contract: reading it, signing it or declining it (ADR 0058).
      'contract.decline',
      'contract.portal-view',
      'contract.sign',
      // A gallery: a photograph or the ZIP to download, picks, a selection, a guest (ADR 0054).
      'gallery.download',
      'gallery.invite-guest',
      'gallery.pick',
      'gallery.portal-view',
      'gallery.request-zip',
      'gallery.submit-selection',
      'gallery.zip-state',
      // The front page: galleries, documents and bookings of the viewer (ADR 0053).
      'portal.home',
      // Prints of a gallery photograph: what it can be printed as, ordering, the order (ADR 0055).
      'print.order',
      'print.order-view',
      'print.shop',
      // A questionnaire: reading it, and answering it once (ADR 0058).
      'questionnaire.answer',
      'questionnaire.portal-view',
    ]);
    for (const command of open) {
      expect(decide(command, client), command.name).toBe('run');
      expect(['read', 'write'], command.name).toContain(command.effect);
      expect(NEVER_EXPOSED, command.name).not.toContain(command.category);
    }
  });

  it('a command open to the portal can only be a read or a write', () => {
    const base = {
      name: 'probe.portal',
      summary: 'A probe of a command open to the portal.',
      input: z.strictObject({}),
      output: z.strictObject({}),
      permission: 'studio:read',
      exposure: { portal: true },
      preview: () => Promise.resolve({ facts: [] }),
      handler: () => Promise.resolve({}),
    } as const;
    for (const effect of ['send', 'charge', 'delete', 'publish', 'issue', 'draft'] as const) {
      expect(() => defineCommand({ ...base, effect })).toThrow(/portal/);
    }
  });

  it('a command opened to the public site that is not a read stays closed', () => {
    const base = {
      name: 'probe.public',
      summary: 'A probe opened to the public site.',
      input: z.strictObject({}),
      output: z.strictObject({}),
      permission: 'site:read',
      exposure: { site: true },
      handler: () => Promise.resolve({}),
    } as const;
    expect(decide(defineCommand({ ...base, effect: 'read' }), visitor)).toBe('run');
    expect(decide(defineCommand({ ...base, effect: 'write' }), visitor)).toBe('denied');
    expect(decide(defineCommand({ ...base, effect: 'draft' }), visitor)).toBe('denied');
    expect(
      decide(
        defineCommand({
          ...base,
          effect: 'publish',
          preview: () => Promise.resolve({ facts: [] }),
        }),
        visitor,
      ),
    ).toBe('denied');
    // Account administration stays closed even if a command wrongly opens itself.
    expect(decide(defineCommand({ ...base, effect: 'read', category: 'accounts' }), visitor)).toBe(
      'denied',
    );
  });

  it('a form on the public site can only be a write, and only one that opens itself', () => {
    const base = {
      name: 'probe.form',
      summary: 'A probe of a form on the public site.',
      input: z.strictObject({}),
      output: z.strictObject({}),
      permission: 'leads:edit',
      handler: () => Promise.resolve({}),
    } as const;
    expect(
      decide(defineCommand({ ...base, effect: 'write', exposure: { siteForm: true } }), visitor),
    ).toBe('run');
    // A write that does not open itself to forms stays closed.
    expect(decide(defineCommand({ ...base, effect: 'write' }), visitor)).toBe('denied');
    // Opening a form to anything but a write is refused when the command is defined.
    for (const effect of ['read', 'draft'] as const) {
      expect(() => defineCommand({ ...base, effect, exposure: { siteForm: true } })).toThrow(
        /must be a write/,
      );
    }
    expect(() =>
      defineCommand({
        ...base,
        effect: 'send',
        exposure: { siteForm: true },
        preview: () => Promise.resolve({ facts: [] }),
      }),
    ).toThrow(/must be a write/);
    // A form in a closed category stays closed even if it opens itself.
    expect(
      decide(
        defineCommand({
          ...base,
          effect: 'write',
          category: 'accounts',
          exposure: { siteForm: true },
        }),
        visitor,
      ),
    ).toBe('denied');
  });

  it('exactly one command leaves no audit entry when it succeeds: the editor’s save', () => {
    const quiet = allCommands.filter((command) => command.quiet);
    expect(quiet.map((command) => command.name)).toEqual(['page.autosave']);
    for (const command of quiet) expect(command.effect, command.name).toBe('draft');

    const probe = {
      name: 'probe.quiet',
      summary: 'A probe that wants to stay out of the audit log.',
      input: z.strictObject({}),
      output: z.strictObject({}),
      permission: 'site:edit',
      quiet: true,
      handler: () => Promise.resolve({}),
    } as const;
    // Anything that changes a fact, or that somebody has to approve, is always recorded.
    expect(() => defineCommand({ ...probe, effect: 'write' })).toThrow(/quiet/);
    expect(() => defineCommand({ ...probe, effect: 'read' })).toThrow(/quiet/);
    expect(() =>
      defineCommand({
        ...probe,
        effect: 'draft',
        exposure: { assistant: 'propose' },
        preview: () => Promise.resolve({ facts: [] }),
      }),
    ).toThrow(/quiet/);
    expect(defineCommand({ ...probe, effect: 'draft' }).quiet).toBe(true);
  });

  it('nothing resembles the tools the old assistant must never have again', () => {
    const pruned =
      /database|sql|system[-.]config|user[-.]account|api[-.]key|webhook|data[-.]sync|approve/;
    expect(allCommands.filter((command) => pruned.test(command.name))).toEqual([]);
  });
});

describe('defineCommand', () => {
  const base = {
    name: 'probe.example',
    summary: 'An example.',
    input: z.strictObject({}),
    output: z.strictObject({}),
    permission: 'studio:read',
    handler: () => Promise.resolve({}),
  } as const;

  it('defaults every AI door to closed', () => {
    const command = defineCommand({ ...base, effect: 'read' });
    expect(command.exposure).toEqual({
      assistant: 'never',
      mcpStudio: 'never',
      mcpPublic: false,
      site: false,
      siteForm: false,
      portal: false,
    });
    expect(command.category).toBe('business');
    expect(command.scope).toBe('studio');
  });

  it.each(['send', 'charge', 'delete', 'publish', 'issue'] as const)(
    'refuses a command that can %s without a preview',
    (effect) => {
      expect(() => defineCommand({ ...base, effect })).toThrow(/needs a preview/);
    },
  );

  it('refuses a command an AI door could propose without a preview', () => {
    expect(() =>
      defineCommand({ ...base, effect: 'write', exposure: { assistant: 'propose' } }),
    ).toThrow(/needs a preview/);
  });

  it.each(['Invite', 'member', 'member.Invite', 'member invite', 'a.b.c'])(
    'refuses the name "%s"',
    (name) => {
      expect(() => defineCommand({ ...base, name, effect: 'read' })).toThrow(/feature\.action/);
    },
  );
});
