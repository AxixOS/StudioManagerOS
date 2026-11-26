import { describe, expect, it } from 'vitest';
import { findDuplicates, type DuplicateCandidate } from './duplicates.ts';
import { editDistance, emailKey, firstNameKey, phoneKey } from './keys.ts';
import { completeness, fillGaps, type ClientFacts } from './merge.ts';

describe('writing an address and a number one way', () => {
  it('reads a Gmail address without dots or tags, and any address without its tag', () => {
    expect(emailKey(' Anna.Beispiel+fotos@GoogleMail.com ')).toBe('annabeispiel@gmail.com');
    expect(emailKey('anna.beispiel+x@studio.example')).toBe('anna.beispiel@studio.example');
    expect(emailKey('not an address')).toBeNull();
    expect(emailKey('+tag@studio.example')).toBeNull();
    expect(emailKey(null)).toBeNull();
  });

  it('matches +43, 0043 and a leading 0 by the last nine digits', () => {
    const keys = ['+43 660 1234567', '0043 660 123 45 67', '0660/1234567'].map(phoneKey);
    expect(new Set(keys)).toEqual(new Set(['601234567']));
    expect(phoneKey('12 34')).toBeNull();
  });

  it('reads a nickname as the full first name', () => {
    expect(firstNameKey(' Kathi ')).toBe('katharina');
    expect(firstNameKey('Bob')).toBe('robert');
    expect(firstNameKey('Jana')).toBe('jana');
    expect(editDistance('jana', 'janna')).toBe(1);
    expect(editDistance('anna', 'jana')).toBe(2);
  });
});

const at = (day: number): Date => new Date(Date.UTC(2026, 0, day));

const candidate = (id: string, fields: Partial<DuplicateCandidate>): DuplicateCandidate => ({
  id,
  firstName: '',
  lastName: '',
  emailKey: null,
  phoneKey: null,
  street: null,
  city: null,
  createdAt: at(1),
  activity: 0,
  completeness: 0,
  ...fields,
});

describe('finding duplicates', () => {
  it('scores each kind of match as the old system did', () => {
    const groups = findDuplicates([
      candidate('mail-1', { lastName: 'A', emailKey: 'a@x.example' }),
      candidate('mail-2', { lastName: 'B', emailKey: 'a@x.example' }),
      candidate('phone-1', { lastName: 'C', phoneKey: '601234567' }),
      candidate('phone-2', { lastName: 'D', phoneKey: '601234567' }),
      candidate('town-1', { firstName: 'Kathi', lastName: 'Huber', city: 'Graz' }),
      candidate('town-2', { firstName: 'Katharina', lastName: 'huber', city: ' graz' }),
      candidate('street-1', { firstName: 'Eva', lastName: 'Gruber', street: 'Hauptstraße 1' }),
      candidate('street-2', { firstName: 'Paul', lastName: 'Gruber', street: 'hauptstraße  1' }),
      candidate('near-1', { firstName: 'Jana', lastName: 'Novak', city: 'Linz' }),
      candidate('near-2', { firstName: 'Janna', lastName: 'Novak', city: 'Linz' }),
      candidate('alone', { firstName: 'Maria', lastName: 'Novak', city: 'Linz' }),
    ]);
    expect(groups.map((group) => [group.score, group.reasons])).toEqual([
      [96, ['same-email']],
      [88, ['same-phone']],
      [80, ['same-name-and-town']],
      [74, ['same-surname-and-street']],
      [64, ['similar-name-same-town']],
    ]);
    expect(groups.flatMap((group) => group.memberIds)).not.toContain('alone');
  });

  it('joins pairs that share a client into one group, with the highest score', () => {
    const groups = findDuplicates([
      candidate('a', { emailKey: 'a@x.example', firstName: 'A', lastName: 'A' }),
      candidate('b', {
        emailKey: 'a@x.example',
        phoneKey: '601234567',
        firstName: 'B',
        lastName: 'B',
      }),
      candidate('c', { phoneKey: '601234567', firstName: 'C', lastName: 'C' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.score).toBe(96);
    expect(groups[0]?.reasons).toEqual(['same-email', 'same-phone']);
    expect(new Set(groups[0]?.memberIds)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('puts the one to keep first: more attached, then more complete, then older', () => {
    const same = { emailKey: 'a@x.example', lastName: 'A' };
    const order = (list: DuplicateCandidate[]) => findDuplicates(list)[0]?.memberIds;
    expect(
      order([
        candidate('old', { ...same, createdAt: at(1) }),
        candidate('busy', { ...same, activity: 2, createdAt: at(5) }),
      ]),
    ).toEqual(['busy', 'old']);
    expect(
      order([
        candidate('old', { ...same, createdAt: at(1) }),
        candidate('full', { ...same, completeness: 4, createdAt: at(5) }),
      ]),
    ).toEqual(['full', 'old']);
    expect(
      order([
        candidate('new', { ...same, createdAt: at(5) }),
        candidate('old', { ...same, createdAt: at(1) }),
      ]),
    ).toEqual(['old', 'new']);
  });
});

const facts = (fields: Partial<ClientFacts>): ClientFacts => ({
  firstName: '',
  lastName: '',
  email: null,
  emailKey: null,
  phone: null,
  phoneKey: null,
  street: null,
  postcode: null,
  city: null,
  country: null,
  companyId: null,
  leadSourceId: null,
  notes: null,
  ...fields,
});

describe('merging two clients', () => {
  it('fills only what the survivor lacks, and never overwrites what it has', () => {
    const survivor = facts({
      firstName: 'Jana',
      lastName: 'Novak',
      email: 'jana@x.example',
      emailKey: 'jana@x.example',
      city: 'Linz',
    });
    const other = facts({
      firstName: 'J.',
      lastName: 'Novak',
      email: 'old@x.example',
      emailKey: 'old@x.example',
      phone: '+43 660 1234567',
      phoneKey: '601234567',
      city: 'Wien',
      street: 'Hauptstraße 1',
    });
    expect(fillGaps(survivor, other)).toEqual({
      ...survivor,
      phone: '+43 660 1234567',
      phoneKey: '601234567',
      street: 'Hauptstraße 1',
    });
  });

  it('takes a name whole when the survivor has only half of one', () => {
    const merged = fillGaps(
      facts({ firstName: 'Jana' }),
      facts({ firstName: 'Jana', lastName: 'Novak' }),
    );
    expect([merged.firstName, merged.lastName]).toEqual(['Jana', 'Novak']);
  });

  it('counts the optional fields that are filled in', () => {
    expect(completeness(facts({ email: 'a@x.example', city: ' ', notes: 'n' }))).toBe(2);
  });
});
