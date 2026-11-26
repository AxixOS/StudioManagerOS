/**
 * What a merge writes on the client it keeps (ADR 0046): the survivor keeps
 * everything it has, and takes from the other only what it lacks. Nothing it
 * holds is overwritten, so a merge never loses a fact the studio typed.
 */

/** The fields of a client a merge looks at. */
export interface ClientFacts {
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
  companyId: string | null;
  leadSourceId: string | null;
  notes: string | null;
}

const isEmpty = (value: string | null): boolean => value === null || value.trim() === '';

/** The survivor's fields after the merge. A field that was empty is filled from the other. */
export function fillGaps(survivor: ClientFacts, other: ClientFacts): ClientFacts {
  const take = <K extends keyof ClientFacts>(key: K): ClientFacts[K] =>
    isEmpty(survivor[key]) && !isEmpty(other[key]) ? other[key] : survivor[key];
  // An address and its key travel together, so do a number and its key.
  const email = isEmpty(survivor.email) ? other : survivor;
  const phone = isEmpty(survivor.phone) ? other : survivor;
  // A name is one thing: taken whole, or not at all.
  const named = survivor.firstName.trim() !== '' && survivor.lastName.trim() !== '';
  const name =
    named || other.firstName.trim() === '' || other.lastName.trim() === '' ? survivor : other;
  return {
    firstName: name.firstName,
    lastName: name.lastName,
    email: email.email,
    emailKey: email.emailKey,
    phone: phone.phone,
    phoneKey: phone.phoneKey,
    street: take('street'),
    postcode: take('postcode'),
    city: take('city'),
    country: take('country'),
    companyId: take('companyId'),
    leadSourceId: take('leadSourceId'),
    notes: take('notes'),
  };
}

/** How many of a client's optional fields are filled in: one of the survivor's tie-breakers. */
export function completeness(client: ClientFacts): number {
  const optional = [
    client.email,
    client.phone,
    client.street,
    client.postcode,
    client.city,
    client.country,
    client.companyId,
    client.notes,
  ];
  return optional.filter((value) => !isEmpty(value)).length;
}
