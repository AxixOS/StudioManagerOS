/**
 * Writing the old system's clients, enquiries and appointments (ADR 0062).
 * Nobody is told: an imported enquiry sends no notice and an imported
 * appointment no confirmation.
 */
import { queries } from '@studio/db';
import type {
  AppointmentNeeds,
  AppointmentValue,
  ClientNeeds,
  ClientValue,
  LeadNeeds,
  LeadValue,
} from '../domain/map.ts';
import {
  author,
  leadSourceNamed,
  skipped,
  targetOf,
  type WriteContext,
  type Written,
} from './writers-shared.ts';

/** The company of this name, found or made with what the old client row said of it. */
async function companyNamed(
  w: WriteContext,
  company: NonNullable<ClientNeeds['company']>,
): Promise<string> {
  const found = await queries.clients.findCompanyByName(w.ctx.tx, company.name);
  if (found !== undefined) return found.id;
  const made = await queries.clients.insertCompany(w.ctx.tx, {
    studioId: w.ctx.studioId,
    name: company.name,
    vatId: company.vatId,
    email: null,
    phone: null,
    street: null,
    postcode: null,
    city: null,
    country: null,
    notes: null,
    now: w.ctx.now,
  });
  return made.id;
}

export async function writeClient(
  w: WriteContext,
  value: ClientValue,
  needs: ClientNeeds,
): Promise<Written> {
  const { now, ...fields } = value;
  const client = await queries.clients.insertClient(w.ctx.tx, {
    ...fields,
    companyId: needs.company === null ? null : await companyNamed(w, needs.company),
    leadSourceId: await leadSourceNamed(w, needs.leadSource),
    studioId: w.ctx.studioId,
    ...author(w),
    now: now ?? w.ctx.now,
  });
  // The insert takes no status: an old inactive client stays inactive.
  if (needs.status === 'inactive') {
    await queries.clients.updateClient(
      w.ctx.tx,
      client.id,
      { status: 'inactive' },
      now ?? w.ctx.now,
    );
  }
  return { targetId: client.id };
}

export async function writeLead(
  w: WriteContext,
  value: LeadValue,
  needs: LeadNeeds,
): Promise<Written> {
  const { now, ...fields } = value;
  const at = now ?? w.ctx.now;
  const lead = await queries.leads.insertLead(w.ctx.tx, {
    ...fields,
    leadSourceId: await leadSourceNamed(w, needs.leadSource),
    studioId: w.ctx.studioId,
    ...author(w),
    now: at,
  });
  if (needs.status === 'new') return { targetId: lead.id };
  // A converted enquiry is one with its client: the client of the same address, if it came over.
  const client =
    needs.status === 'converted'
      ? await queries.clients.findClientByEmailKey(w.ctx.tx, value.emailKey)
      : undefined;
  await queries.leads.updateLead(
    w.ctx.tx,
    lead.id,
    client === undefined
      ? { status: needs.status === 'converted' ? 'contacted' : needs.status }
      : { status: 'converted', clientId: client.id, convertedAt: at },
    at,
  );
  return { targetId: lead.id };
}

export async function writeAppointment(
  w: WriteContext,
  value: AppointmentValue,
  needs: AppointmentNeeds,
): Promise<Written> {
  const clientId = await targetOf(w, 'crm_clients', needs.clientOldId);
  if (clientId === undefined) return skipped('client_not_imported');
  const appointment = await queries.booking.insertAppointment(w.ctx.tx, {
    ...value,
    clientId,
    studioId: w.ctx.studioId,
    ...author(w),
  });
  if (needs.cancelledAt !== null) {
    // Cancelled by the studio, when the old system last changed it.
    await queries.booking.cancelAppointment(w.ctx.tx, appointment.id, 'user', needs.cancelledAt);
  }
  return { targetId: appointment.id };
}
