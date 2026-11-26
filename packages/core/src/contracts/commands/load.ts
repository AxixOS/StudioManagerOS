/**
 * What the contract commands share (ADR 0058): finding a contract, and loading
 * what the app knows to fill its fields with.
 */
import { queries, type StudioTx } from '@studio/db';
import { CommandError } from '../../kernel/index.ts';
import { storedLegalProfile } from '../../site/commands/legal.ts';
import type { FieldSources } from '../domain/terms.ts';

export const nameOf = (client: { firstName: string; lastName: string }): string =>
  `${client.firstName} ${client.lastName}`.trim();

export const localeOf = (value: string): 'de' | 'en' => (value === 'de' ? 'de' : 'en');

/** A contract of this studio, locked for a change. */
export async function lockedContract(tx: StudioTx, id: string) {
  const contract = await queries.contracts.lockContract(tx, id);
  if (contract === undefined) throw new CommandError('not_found', 'contract');
  return contract;
}

/** Everything a contract's fields can be filled from, as of `today`. */
export async function fieldSources(
  tx: StudioTx,
  studioId: string,
  contract: { clientId: string; appointmentId: string | null; locale: string },
  today: Date,
): Promise<FieldSources> {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  const legal = storedLegalProfile(await queries.site.findSiteSettings(tx));
  const client = await queries.clients.findClient(tx, contract.clientId);
  if (client === undefined) throw new CommandError('not_found', 'client');
  const appointment =
    contract.appointmentId === null
      ? undefined
      : await queries.booking.findAppointment(tx, contract.appointmentId);
  const type =
    appointment?.bookingTypeId === null || appointment === undefined
      ? undefined
      : await queries.booking.findBookingType(tx, appointment.bookingTypeId);
  return {
    locale: localeOf(contract.locale),
    timeZone: studio.timeZone,
    today,
    studio: {
      name: legal?.businessName ?? studio.name,
      email: legal?.email ?? null,
      phone: legal?.phone ?? null,
      street: legal?.street ?? null,
      postcode: legal?.postcode ?? null,
      city: legal?.city ?? null,
      country: legal?.country ?? null,
    },
    client: { name: nameOf(client), email: client.email, phone: client.phone },
    session:
      appointment === undefined
        ? null
        : {
            startsAt: appointment.startsAt,
            type: type?.name ?? appointment.title,
            location: appointment.location,
          },
  };
}
