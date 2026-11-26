/**
 * The old system's clients, enquiries and appointments, as the inserts of this
 * one take them (ADR 0062). Pure code.
 */
import { z } from 'zod';
import { emailKey, phoneKey } from '../../clients/domain/keys.ts';
import { instant, oldId, parseRow, required, skip, text, type Mapped } from './map-shared.ts';

// ── Clients ─────────────────────────────────────────────────────────────────

/** `queries.clients.insertClient` without the studio, the actor and the time. */
export interface ClientValue {
  firstName: string;
  lastName: string;
  email: string | null;
  emailKey: string | null;
  phone: string | null;
  phoneKey: string | null;
  street: string | null;
  postcode: string | null;
  city: string | null;
  country: string | null;
  /** Filled by the command: the company made or found from `needs.company`. */
  companyId: null;
  /** Filled by the command: the lead source found or made by `needs.leadSource`. */
  leadSourceId: null;
  notes: string | null;
  /** The old row's creation time, for the insert's `now`; `null`: the command's own. */
  now: Date | null;
}

export interface ClientNeeds {
  /** A company to make or find by name, with the VAT number the old client row held. */
  company: { name: string; vatId: string | null } | null;
  leadSource: string | null;
  /** The old status, for the command to set after the insert (the insert takes none). */
  status: 'active' | 'inactive';
}

const oldClient = z.object({
  id: oldId,
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  email: text,
  phone: text,
  address: text,
  city: text,
  state: text,
  zip: text,
  country: text,
  company: text,
  vat_number: text,
  lead_source: text,
  notes: text,
  status: text,
  created_at: instant.nullish(),
});

export function mapClient(row: Record<string, unknown>): Mapped<ClientValue, ClientNeeds> {
  const parsed = parseRow(oldClient, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const firstName = old.first_name?.trim() ?? '';
  const lastName = old.last_name?.trim() ?? '';
  if (firstName === '' && lastName === '') return skip('name_missing');
  // The old system had a state field; this one keeps the city, and the state beside it.
  const city = [old.city, old.state].filter((part) => part !== null).join(', ') || null;
  return {
    ok: true,
    value: {
      firstName,
      lastName,
      email: old.email,
      emailKey: emailKey(old.email),
      phone: old.phone,
      phoneKey: phoneKey(old.phone),
      street: old.address,
      postcode: old.zip,
      city,
      country: old.country,
      companyId: null,
      leadSourceId: null,
      notes: old.notes,
      now: old.created_at ?? null,
    },
    needs: {
      company: old.company === null ? null : { name: old.company, vatId: old.vat_number },
      leadSource: old.lead_source,
      status:
        old.status !== null && /^(inactive|archived|deleted)$/i.test(old.status)
          ? 'inactive'
          : 'active',
    },
  };
}

// ── Enquiries ───────────────────────────────────────────────────────────────

/** `queries.leads.insertLead` without the studio, the actor and the source's id. */
export interface LeadValue {
  form: 'manual';
  suspect: false;
  name: string;
  email: string;
  emailKey: string;
  phone: string | null;
  companyName: string | null;
  message: string | null;
  preferredDate: null;
  pagePath: null;
  campaign: null;
  leadSourceId: null;
  /** The old row's creation time, for the insert's `now`; `null`: the command's own. */
  now: Date | null;
}

export interface LeadNeeds {
  leadSource: string | null;
  /**
   * Where the enquiry stood. The insert takes none and `converted` needs a
   * client: the command converts it only to the client it finds by address,
   * and keeps it `contacted` otherwise.
   */
  status: 'new' | 'contacted' | 'converted' | 'archived';
}

const LEAD_STATUS: Record<string, LeadNeeds['status']> = {
  new: 'new',
  open: 'new',
  contacted: 'contacted',
  qualified: 'contacted',
  in_progress: 'contacted',
  follow_up: 'contacted',
  proposal: 'contacted',
  converted: 'converted',
  won: 'converted',
  booked: 'converted',
  lost: 'archived',
  closed: 'archived',
  archived: 'archived',
  spam: 'archived',
};

const oldLead = z.object({
  id: oldId,
  name: required,
  email: required,
  phone: text,
  company: text,
  message: text,
  source: text,
  status: text,
  created_at: instant.nullish(),
});

export function mapLead(row: Record<string, unknown>): Mapped<LeadValue, LeadNeeds> {
  const parsed = parseRow(oldLead, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const key = emailKey(old.email);
  if (key === null) return skip('email_invalid');
  return {
    ok: true,
    value: {
      // An enquiry the old system held is one the studio typed in for this one.
      form: 'manual',
      suspect: false,
      name: old.name,
      email: old.email,
      emailKey: key,
      phone: old.phone,
      companyName: old.company,
      message: old.message,
      preferredDate: null,
      pagePath: null,
      campaign: null,
      leadSourceId: null,
      now: old.created_at ?? null,
    },
    needs: {
      leadSource: old.source,
      status: LEAD_STATUS[(old.status ?? 'new').toLowerCase()] ?? 'new',
    },
  };
}

// ── Appointments ────────────────────────────────────────────────────────────

/** `queries.booking.insertAppointment` without the studio, the actor and the client's new id. */
export interface AppointmentValue {
  bookingTypeId: null;
  clientId: null;
  leadId: null;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  notes: string | null;
  source: 'manual';
  manageTokenHash: null;
  now: Date;
}

export interface AppointmentNeeds {
  /** The old client's id: the command puts the new client's id in its place. */
  clientOldId: string;
  /** A cancelled appointment: the command marks it cancelled at this time after the insert. */
  cancelledAt: Date | null;
}

const oldAppointment = z.object({
  id: oldId,
  client_id: oldId,
  title: required,
  description: text,
  appointment_type: text,
  status: text,
  start_date_time: instant,
  end_date_time: instant,
  location: text,
  notes: text,
  created_at: instant.nullish(),
  updated_at: instant.nullish(),
});

export function mapAppointment(
  row: Record<string, unknown>,
): Mapped<AppointmentValue, AppointmentNeeds> {
  const parsed = parseRow(oldAppointment, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  if (old.end_date_time.getTime() <= old.start_date_time.getTime()) {
    return skip('ends_before_start');
  }
  const notes = [old.appointment_type, old.description, old.notes]
    .filter((part) => part !== null)
    .join('\n\n');
  const cancelled = old.status !== null && /^cancel/i.test(old.status);
  return {
    ok: true,
    value: {
      bookingTypeId: null,
      clientId: null,
      leadId: null,
      title: old.title,
      startsAt: old.start_date_time,
      endsAt: old.end_date_time,
      location: old.location,
      notes: notes === '' ? null : notes,
      source: 'manual',
      manageTokenHash: null,
      now: old.created_at ?? old.start_date_time,
    },
    needs: {
      clientOldId: old.client_id,
      cancelledAt: cancelled ? (old.updated_at ?? old.start_date_time) : null,
    },
  };
}
