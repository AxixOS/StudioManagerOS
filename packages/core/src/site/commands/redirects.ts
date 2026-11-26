/**
 * Addresses that lead somewhere else on the studio's site (ADR 0038): the
 * addresses of the website a studio had before, and of pages that moved.
 *
 * A redirect changes what a visitor is answered, so adding one, taking one
 * away and bringing over a whole list are proposals a person approves. A list
 * is one proposal, with what it would do counted out, as the old system's
 * "Move my website" asked for approval before any address changed.
 *
 * Two things a redirect can never do: start at an address where a page is
 * public (the page answers there), and lead to an address where none is (the
 * visitor would end at "not found").
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import {
  actorId,
  CommandError,
  defineCommand,
  type CommandContext,
  type InputIssue,
} from '../../kernel/index.ts';
import {
  MAX_REDIRECTS_AT_ONCE,
  redirectLineSchema,
  type RedirectLine,
} from '../domain/redirect.ts';

const REASONS = ['moved', 'added', 'imported'] as const;

export const redirectDto = z.strictObject({
  id: z.uuid(),
  from: z.string(),
  to: z.string(),
  /** A page moved, a person typed it, or it came with a list of old addresses. */
  reason: z.enum(REASONS),
  createdAt: z.iso.datetime(),
  /** Whether a page is public where it leads. If not, a visitor ends at "not found". */
  leadsToPage: z.boolean(),
});
export type RedirectDto = z.infer<typeof redirectDto>;

const liveAddresses = async (tx: StudioTx): Promise<ReadonlySet<string>> =>
  new Set((await queries.site.listPublishedPages(tx)).map((page) => page.path));

const toDto = (redirect: queries.redirects.Redirect, live: ReadonlySet<string>): RedirectDto => ({
  id: redirect.id,
  from: redirect.fromPath,
  to: redirect.toPath,
  reason: z.enum(REASONS).parse(redirect.reason),
  createdAt: redirect.createdAt.toISOString(),
  leadsToPage: live.has(redirect.toPath),
});

const onHost = async (tx: StudioTx, path: string): Promise<string> =>
  `${(await queries.site.findPrimaryHost(tx)) ?? ''}${path}`;

export const redirectList = defineCommand({
  name: 'redirect.list',
  summary: 'List the addresses of the site that lead somewhere else, and where each leads.',
  input: z.strictObject({}),
  output: z.strictObject({ redirects: z.array(redirectDto) }),
  permission: 'site:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const live = await liveAddresses(ctx.tx);
    const redirects = await queries.redirects.listRedirects(ctx.tx);
    return { redirects: redirects.map((redirect) => toDto(redirect, live)) };
  },
});

/** Why one redirect cannot be, as a code, or nothing. */
function obstacle(line: RedirectLine, live: ReadonlySet<string>): string | undefined {
  if (line.from === line.to) return 'same_address';
  if (live.has(line.from)) return 'address_is_live';
  if (!live.has(line.to)) return 'target_not_live';
  return undefined;
}

async function addable(
  tx: StudioTx,
  line: RedirectLine,
): Promise<{ replaces: queries.redirects.Redirect | undefined }> {
  const problem = obstacle(line, await liveAddresses(tx));
  if (problem !== undefined) throw new CommandError('conflict', problem);
  const existing = await queries.redirects.findRedirectFrom(tx, line.from);
  if (existing?.toPath === line.to) throw new CommandError('conflict', 'redirect_exists');
  return { replaces: existing };
}

const write = (ctx: CommandContext, line: RedirectLine, reason: (typeof REASONS)[number]) =>
  queries.redirects.putRedirect(ctx.tx, {
    studioId: ctx.studioId,
    fromPath: line.from,
    toPath: line.to,
    reason,
    createdByType: ctx.actor.kind,
    createdById: actorId(ctx.actor),
  });

export const redirectAdd = defineCommand({
  name: 'redirect.add',
  summary: 'Make an address of the site lead to one of its pages, for good.',
  input: redirectLineSchema,
  output: redirectDto,
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const { replaces } = await addable(ctx.tx, input);
    return {
      facts: [
        { key: 'from', value: await onHost(ctx.tx, input.from) },
        { key: 'to', value: await onHost(ctx.tx, input.to) },
        // Where the address leads now, if it leads somewhere already.
        { key: 'replaces', value: replaces?.toPath ?? '' },
      ],
    };
  },
  async handler(ctx, input) {
    await addable(ctx.tx, input);
    const saved = await write(ctx, input, 'added');
    ctx.entity('redirect', saved.id);
    return toDto(saved, await liveAddresses(ctx.tx));
  },
});

export const redirectRemove = defineCommand({
  name: 'redirect.remove',
  summary: 'Take a redirect away. Its address answers "not found" again, unless a page is there.',
  input: z.strictObject({ redirectId: z.uuid() }),
  output: z.strictObject({ id: z.uuid(), from: z.string(), to: z.string() }),
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const redirect = await queries.redirects.findRedirect(ctx.tx, input.redirectId);
    if (redirect === undefined) throw new CommandError('not_found', 'redirect');
    return {
      facts: [
        { key: 'from', value: await onHost(ctx.tx, redirect.fromPath) },
        { key: 'to', value: await onHost(ctx.tx, redirect.toPath) },
      ],
    };
  },
  async handler(ctx, input) {
    const removed = await queries.redirects.deleteRedirect(ctx.tx, input.redirectId);
    if (removed === undefined) throw new CommandError('not_found', 'redirect');
    ctx.entity('redirect', removed.id);
    return { id: removed.id, from: removed.fromPath, to: removed.toPath };
  },
});

interface Plan {
  /** Redirects that would be written: new ones, and ones that lead elsewhere afterwards. */
  write: RedirectLine[];
  /** How many of those change where an address leads today. */
  changed: number;
  /** Addresses where a page is public. They are left alone: the page answers there. */
  served: number;
  /** Addresses that lead there already. */
  unchanged: number;
}

/**
 * What bringing over a list would do. A destination where no page is public
 * refuses the whole list and names the lines, so nobody approves a list that
 * sends visitors to "not found".
 */
async function plan(tx: StudioTx, lines: readonly RedirectLine[]): Promise<Plan> {
  const live = await liveAddresses(tx);
  const existing = new Map(
    (await queries.redirects.listRedirects(tx)).map((redirect) => [
      redirect.fromPath,
      redirect.toPath,
    ]),
  );
  const made: Plan = { write: [], changed: 0, served: 0, unchanged: 0 };
  const issues: InputIssue[] = [];
  lines.forEach((line, index) => {
    const problem = obstacle(line, live);
    if (problem === 'address_is_live') made.served += 1;
    else if (problem !== undefined) issues.push({ path: `lines.${index}`, code: problem });
    else if (existing.get(line.from) === line.to) made.unchanged += 1;
    else {
      if (existing.has(line.from)) made.changed += 1;
      made.write.push(line);
    }
  });
  if (issues.length > 0) throw new CommandError('invalid_input', 'redirects_refused', issues);
  if (made.write.length === 0) throw new CommandError('conflict', 'nothing_to_redirect');
  return made;
}

export const redirectImport = defineCommand({
  name: 'redirect.import',
  summary:
    'Bring over a list of old addresses and where each leads, as one step a person approves.',
  input: z.strictObject({
    lines: z
      .array(redirectLineSchema)
      .min(1)
      .max(MAX_REDIRECTS_AT_ONCE, 'too_many_redirects')
      .superRefine((lines, context) => {
        const seen = new Set<string>();
        lines.forEach((line, index) => {
          // One address cannot lead to two places.
          if (seen.has(line.from)) {
            context.addIssue({ code: 'custom', message: 'from_repeated', path: [index] });
          }
          seen.add(line.from);
        });
      }),
  }),
  output: z.strictObject({
    written: z.int(),
    /** Left alone because a page is public there. */
    served: z.int(),
  }),
  permission: 'site:publish',
  effect: 'publish',
  // The audit entry counts the list; the addresses themselves are in the redirects.
  redact: (input) => ({ lines: input.lines.length }),
  async preview(ctx, input) {
    const made = await plan(ctx.tx, input.lines);
    const [first] = made.write;
    return {
      facts: [
        { key: 'host', value: (await queries.site.findPrimaryHost(ctx.tx)) ?? '' },
        { key: 'written', value: String(made.write.length) },
        { key: 'changed', value: String(made.changed) },
        { key: 'served', value: String(made.served) },
        { key: 'unchanged', value: String(made.unchanged) },
        { key: 'first', value: first === undefined ? '' : `${first.from} → ${first.to}` },
      ],
    };
  },
  async handler(ctx, input) {
    // Planned again: a page may have been published or taken offline since the preview.
    const made = await plan(ctx.tx, input.lines);
    for (const line of made.write) await write(ctx, line, 'imported');
    ctx.entity('site', ctx.studioId);
    return { written: made.write.length, served: made.served };
  },
});
