/**
 * A client and a company as the admin sees them. Notes and where a client came
 * from are the studio's own and never leave the admin (non-negotiable 7).
 */
import { CLIENT_STATUSES, queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError } from '../../kernel/index.ts';
import { emailKey, phoneKey } from '../domain/keys.ts';

const text = (max: number, code: string) =>
  z
    .string()
    .trim()
    .max(max, code)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value));

/** What a person types about a client. At least one of the two names. */
export const clientInput = z
  .strictObject({
    firstName: z.string().trim().max(100, 'name_too_long'),
    lastName: z.string().trim().max(100, 'name_too_long'),
    email: z
      .string()
      .trim()
      .max(254, 'email_invalid')
      .nullable()
      .transform((value) => (value === null || value === '' ? null : value))
      .pipe(z.email('email_invalid').nullable()),
    phone: text(40, 'phone_too_long'),
    street: text(200, 'street_too_long'),
    postcode: text(20, 'postcode_too_long'),
    city: text(100, 'city_too_long'),
    country: text(100, 'country_too_long'),
    companyId: z.uuid().nullable(),
    leadSourceId: z.uuid().nullable(),
    notes: text(5_000, 'notes_too_long'),
  })
  .refine((client) => client.firstName !== '' || client.lastName !== '', {
    message: 'name_missing',
    path: ['lastName'],
  });
export type ClientInput = z.output<typeof clientInput>;

/** The fields a client row gets from what was typed, with its two keys. */
export const clientFields = (input: ClientInput): queries.clients.ClientFields => ({
  ...input,
  emailKey: emailKey(input.email),
  phoneKey: phoneKey(input.phone),
});

export const companyInput = z.strictObject({
  name: z.string().trim().min(1, 'name_missing').max(200, 'name_too_long'),
  vatId: text(30, 'vat_id_too_long'),
  email: z
    .string()
    .trim()
    .max(254, 'email_invalid')
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value))
    .pipe(z.email('email_invalid').nullable()),
  phone: text(40, 'phone_too_long'),
  street: text(200, 'street_too_long'),
  postcode: text(20, 'postcode_too_long'),
  city: text(100, 'city_too_long'),
  country: text(100, 'country_too_long'),
  notes: text(5_000, 'notes_too_long'),
});

const named = z.strictObject({ id: z.uuid(), name: z.string() });

export const clientDto = z.strictObject({
  id: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  street: z.string().nullable(),
  postcode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  company: named.nullable(),
  source: named.nullable(),
  notes: z.string().nullable(),
  status: z.enum(CLIENT_STATUSES),
  createdAt: z.iso.datetime(),
  removedAt: z.iso.datetime().nullable(),
  /** Erased on their request (ADR 0060): the row stays for the documents that name it. */
  erasedAt: z.iso.datetime().nullable(),
});
export type ClientDto = z.infer<typeof clientDto>;

export const companyDto = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  vatId: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  street: z.string().nullable(),
  postcode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  notes: z.string().nullable(),
  removedAt: z.iso.datetime().nullable(),
});
export type CompanyDto = z.infer<typeof companyDto>;

export const nameOf = (client: { firstName: string; lastName: string }): string =>
  `${client.firstName} ${client.lastName}`.trim();

export function toCompanyDto(company: queries.clients.Company): CompanyDto {
  return {
    id: company.id,
    name: company.name,
    vatId: company.vatId,
    email: company.email,
    phone: company.phone,
    street: company.street,
    postcode: company.postcode,
    city: company.city,
    country: company.country,
    notes: company.notes,
    removedAt: company.deletedAt?.toISOString() ?? null,
  };
}

/** Clients as the admin is shown them, with the names of their companies and sources. */
export async function toClientDtos(
  tx: StudioTx,
  clients: readonly queries.clients.Client[],
): Promise<ClientDto[]> {
  const companies = new Map(
    (await queries.clients.listCompanies(tx)).map((company) => [company.id, company.name]),
  );
  for (const client of clients) {
    // A removed company is still named on the clients that belonged to it.
    if (client.companyId !== null && !companies.has(client.companyId)) {
      const company = await queries.clients.findCompany(tx, client.companyId);
      if (company !== undefined) companies.set(company.id, company.name);
    }
  }
  const sources = new Map(
    // Removed sources too: an enquiry or a client keeps naming the one it came from.
    (await queries.offer.allLeadSources(tx)).map((source) => [source.id, source.name]),
  );
  return clients.map((client) => {
    const companyName = client.companyId === null ? undefined : companies.get(client.companyId);
    const sourceName = client.leadSourceId === null ? undefined : sources.get(client.leadSourceId);
    return {
      id: client.id,
      firstName: client.firstName,
      lastName: client.lastName,
      name: nameOf(client),
      email: client.email,
      phone: client.phone,
      street: client.street,
      postcode: client.postcode,
      city: client.city,
      country: client.country,
      company:
        client.companyId === null || companyName === undefined
          ? null
          : { id: client.companyId, name: companyName },
      source:
        client.leadSourceId === null || sourceName === undefined
          ? null
          : { id: client.leadSourceId, name: sourceName },
      notes: client.notes,
      status: client.status,
      createdAt: client.createdAt.toISOString(),
      removedAt: client.deletedAt?.toISOString() ?? null,
      erasedAt: client.erasedAt?.toISOString() ?? null,
    };
  });
}

/** A company and a lead source a client is linked to must be the studio's own and in use. */
export async function checkLinks(
  tx: StudioTx,
  links: { companyId: string | null; leadSourceId: string | null },
): Promise<void> {
  if (links.companyId !== null) {
    const company = await queries.clients.findCompany(tx, links.companyId);
    if (company === undefined || company.deletedAt !== null) {
      throw new CommandError('not_found', 'company');
    }
  }
  if (links.leadSourceId !== null) {
    // A removed source still counts: a client keeps the one it came from.
    const sources = await queries.offer.allLeadSources(tx);
    if (!sources.some((source) => source.id === links.leadSourceId)) {
      throw new CommandError('not_found', 'lead_source');
    }
  }
}
