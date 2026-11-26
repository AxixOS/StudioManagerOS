/**
 * Bringing a list of clients in from a file (ADR 0046). The browser reads the
 * file and sends its rows; a person sees what would happen first, then imports.
 * A row whose address or number the studio already has is not added again, and
 * neither is a second row of one person in the same file. An import can be
 * taken back as a whole.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import {
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  MAX_VALUE,
  splitName,
  type ImportRow,
} from '../domain/csv.ts';
import { emailKey, phoneKey } from '../domain/keys.ts';
import { nameOf } from './dto.ts';

const rowSchema = z.strictObject(
  Object.fromEntries(
    IMPORT_FIELDS.map((field) => [field, z.string().max(MAX_VALUE).optional()]),
  ) as Record<(typeof IMPORT_FIELDS)[number], z.ZodOptional<z.ZodString>>,
);
const rowsInput = z.strictObject({
  rows: z.array(rowSchema).min(1, 'no_rows').max(MAX_IMPORT_ROWS, 'too_many_rows'),
});

const EMAIL = z.email();
const ROW_STATES = ['new', 'known', 'repeated', 'no-name', 'email-invalid'] as const;
type RowState = (typeof ROW_STATES)[number];

interface Reading {
  state: RowState;
  firstName: string;
  lastName: string;
  email: string | null;
  emailKey: string | null;
  phone: string | null;
  phoneKey: string | null;
  known?: { id: string; name: string };
}

/** What each row of a file would become, against the studio's clients and the rows above it. */
async function readRows(tx: StudioTx, rows: readonly ImportRow[]): Promise<Reading[]> {
  const clients = await queries.clients.listAllClients(tx);
  const byEmail = new Map(clients.flatMap((c) => (c.emailKey === null ? [] : [[c.emailKey, c]])));
  const byPhone = new Map(clients.flatMap((c) => (c.phoneKey === null ? [] : [[c.phoneKey, c]])));
  const seen = new Set<string>();
  return rows.map((row) => {
    const split = row.fullName === undefined ? undefined : splitName(row.fullName);
    const firstName = row.firstName ?? split?.firstName ?? '';
    const lastName = row.lastName ?? split?.lastName ?? '';
    const email = row.email ?? null;
    const phone = row.phone ?? null;
    const reading = {
      firstName,
      lastName,
      email,
      emailKey: emailKey(email),
      phone,
      phoneKey: phoneKey(phone),
    };
    if (firstName === '' && lastName === '') return { ...reading, state: 'no-name' };
    if (email !== null && !EMAIL.safeParse(email).success) {
      return { ...reading, state: 'email-invalid' };
    }
    const known =
      (reading.emailKey === null ? undefined : byEmail.get(reading.emailKey)) ??
      (reading.phoneKey === null ? undefined : byPhone.get(reading.phoneKey));
    if (known !== undefined) {
      return { ...reading, state: 'known', known: { id: known.id, name: nameOf(known) } };
    }
    const keys = [reading.emailKey, reading.phoneKey].flatMap((key) => (key === null ? [] : [key]));
    if (keys.some((key) => seen.has(key))) return { ...reading, state: 'repeated' };
    for (const key of keys) seen.add(key);
    return { ...reading, state: 'new' };
  });
}

const countsOf = (readings: readonly Reading[]) => ({
  add: readings.filter((r) => r.state === 'new').length,
  known: readings.filter((r) => r.state === 'known' || r.state === 'repeated').length,
  unreadable: readings.filter((r) => r.state === 'no-name' || r.state === 'email-invalid').length,
});

const counts = z.strictObject({ add: z.int(), known: z.int(), unreadable: z.int() });

export const clientImportCheck = defineCommand({
  name: 'client.import-check',
  summary: 'Show what importing a list of clients would do, before anything is written.',
  input: rowsInput,
  output: z.strictObject({
    counts,
    /** The first rows, as they would be read. */
    rows: z.array(
      z.strictObject({
        line: z.int(),
        state: z.enum(ROW_STATES),
        name: z.string(),
        email: z.string().nullable(),
        known: z.strictObject({ id: z.uuid(), name: z.string() }).optional(),
      }),
    ),
  }),
  permission: 'clients:import',
  effect: 'read',
  category: 'data-sync',
  async handler(ctx, { rows }) {
    const readings = await readRows(ctx.tx, rows);
    return {
      counts: countsOf(readings),
      rows: readings.slice(0, 100).map((reading, index) => ({
        // The line in the file: one for the headings, one because people count from one.
        line: index + 2,
        state: reading.state,
        name: nameOf(reading),
        email: reading.email,
        ...(reading.known === undefined ? {} : { known: reading.known }),
      })),
    };
  },
});

export const clientImport = defineCommand({
  name: 'client.import',
  summary: 'Import a list of clients, leaving out the ones the studio already has.',
  input: rowsInput,
  output: z.strictObject({ importId: z.uuid(), counts }),
  permission: 'clients:import',
  effect: 'write',
  category: 'data-sync',
  // The rows are personal data: the audit log keeps how many there were.
  redact: (input) => ({ rows: input.rows.length }),
  async handler(ctx, { rows }) {
    const readings = await readRows(ctx.tx, rows);
    const tally = countsOf(readings);
    const imported = await queries.clients.insertImport(ctx.tx, {
      studioId: ctx.studioId,
      counts: tally,
      importedByType: ctx.actor.kind,
      importedById: actorId(ctx.actor),
      now: ctx.now,
    });
    const companies = new Map<string, string>();
    const companyOf = async (row: ImportRow): Promise<string | null> => {
      const name = row.company?.trim();
      if (name === undefined || name === '') return null;
      const key = name.toLowerCase();
      const cached = companies.get(key);
      if (cached !== undefined) return cached;
      const company =
        (await queries.clients.findCompanyByName(ctx.tx, name)) ??
        (await queries.clients.insertCompany(ctx.tx, {
          studioId: ctx.studioId,
          name,
          vatId: row.vatId ?? null,
          email: null,
          phone: null,
          street: null,
          postcode: null,
          city: null,
          country: null,
          notes: null,
          now: ctx.now,
        }));
      companies.set(key, company.id);
      return company.id;
    };
    const fresh = [];
    for (const [index, reading] of readings.entries()) {
      if (reading.state !== 'new') continue;
      const row = rows[index] ?? {};
      fresh.push({
        studioId: ctx.studioId,
        firstName: reading.firstName,
        lastName: reading.lastName,
        email: reading.email,
        emailKey: reading.emailKey,
        phone: reading.phone,
        phoneKey: reading.phoneKey,
        street: row.street ?? null,
        postcode: row.postcode ?? null,
        city: row.city ?? null,
        country: row.country ?? null,
        companyId: await companyOf(row),
        leadSourceId: null,
        notes: row.notes ?? null,
        createdByType: ctx.actor.kind,
        createdById: actorId(ctx.actor),
        importId: imported.id,
        now: ctx.now,
      });
    }
    await queries.clients.insertClients(ctx.tx, fresh);
    ctx.entity('client-import', imported.id);
    return { importId: imported.id, counts: tally };
  },
});

export const clientImportUndo = defineCommand({
  name: 'client.import-undo',
  summary:
    'Take an import back: its clients leave the lists, except those something now refers to.',
  input: z.strictObject({ importId: z.uuid() }),
  output: z.strictObject({ removed: z.int(), kept: z.int() }),
  permission: 'clients:import',
  effect: 'write',
  category: 'data-sync',
  async handler(ctx, { importId }) {
    const imported = await queries.clients.lockOpenImport(ctx.tx, importId);
    if (imported === undefined) throw new CommandError('not_found', 'client_import');
    const result = await queries.clients.removeImported(ctx.tx, importId, ctx.now);
    await queries.clients.markImportUndone(ctx.tx, importId, ctx.now);
    ctx.entity('client-import', importId);
    return result;
  },
});
