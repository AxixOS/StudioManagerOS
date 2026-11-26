/**
 * Finding clients who are probably the same person (ADR 0046). The scores and
 * the rule for the survivor are the old system's (`NA:7562a8a1`).
 */
import { editDistance, firstNameKey, plainText } from './keys.ts';

export const DUPLICATE_REASONS = [
  'same-email',
  'same-phone',
  'same-name-and-town',
  'same-surname-and-street',
  'similar-name-same-town',
] as const;
export type DuplicateReason = (typeof DUPLICATE_REASONS)[number];

export const DUPLICATE_SCORES: Record<DuplicateReason, number> = {
  'same-email': 96,
  'same-phone': 88,
  'same-name-and-town': 80,
  'same-surname-and-street': 74,
  'similar-name-same-town': 64,
};

/** What the finder needs to know of a client. */
export interface DuplicateCandidate {
  id: string;
  firstName: string;
  lastName: string;
  emailKey: string | null;
  phoneKey: string | null;
  street: string | null;
  city: string | null;
  createdAt: Date;
  /** How much is attached to the client: enquiries now, bookings and invoices later. */
  activity: number;
  /** How many of the optional fields are filled in. */
  completeness: number;
}

export interface DuplicateGroup {
  /** The highest score of any pair in the group. */
  score: number;
  reasons: DuplicateReason[];
  /** Best first: the first is the one to keep. */
  memberIds: string[];
}

/** Which of two clients to keep: more attached to it, then more complete, then older. */
export function survivorOrder(a: DuplicateCandidate, b: DuplicateCandidate): number {
  return (
    b.activity - a.activity ||
    b.completeness - a.completeness ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    a.id.localeCompare(b.id)
  );
}

interface Keyed extends DuplicateCandidate {
  first: string;
  last: string;
  town: string;
  address: string;
}

const RULES: {
  reason: DuplicateReason;
  key: (client: Keyed) => string;
  pairs?: (a: Keyed, b: Keyed) => boolean;
}[] = [
  { reason: 'same-email', key: (c) => c.emailKey ?? '' },
  { reason: 'same-phone', key: (c) => c.phoneKey ?? '' },
  {
    reason: 'same-name-and-town',
    key: (c) =>
      c.first !== '' && c.last !== '' && c.town !== '' ? `${c.first}|${c.last}|${c.town}` : '',
  },
  {
    reason: 'same-surname-and-street',
    key: (c) => (c.last !== '' && c.address !== '' ? `${c.last}|${c.address}` : ''),
  },
  {
    reason: 'similar-name-same-town',
    key: (c) => (c.last !== '' && c.town !== '' ? `${c.last}|${c.town}` : ''),
    // One letter apart, or a nickname of each other; the same first name is the rule above.
    pairs: (a, b) => a.first !== b.first && editDistance(a.first, b.first) <= 1,
  },
];

/** Every group of clients that are probably one person, the most certain first. */
export function findDuplicates(candidates: readonly DuplicateCandidate[]): DuplicateGroup[] {
  const keyed: Keyed[] = candidates.map((c) => ({
    ...c,
    first: firstNameKey(c.firstName),
    last: plainText(c.lastName),
    town: plainText(c.city),
    address: plainText(c.street),
  }));

  // Union-find: two pairs that share a client are one group.
  const parent = new Map<string, string>(keyed.map((c) => [c.id, c.id]));
  const root = (id: string): string => {
    let at = id;
    while (parent.get(at) !== at) at = parent.get(at) ?? at;
    return at;
  };
  const pairs: { a: string; reason: DuplicateReason }[] = [];
  for (const rule of RULES) {
    const buckets = new Map<string, Keyed[]>();
    for (const client of keyed) {
      const key = rule.key(client);
      if (key === '') continue;
      buckets.set(key, [...(buckets.get(key) ?? []), client]);
    }
    for (const bucket of buckets.values()) {
      for (let i = 0; i < bucket.length; i += 1) {
        for (let j = i + 1; j < bucket.length; j += 1) {
          const a = bucket[i] as Keyed;
          const b = bucket[j] as Keyed;
          if (rule.pairs !== undefined && !rule.pairs(a, b)) continue;
          const ra = root(a.id);
          const rb = root(b.id);
          if (ra !== rb) parent.set(ra, rb);
          pairs.push({ a: a.id, reason: rule.reason });
        }
      }
    }
  }

  const found = new Map<string, { score: number; reasons: Set<DuplicateReason> }>();
  for (const pair of pairs) {
    const group = root(pair.a);
    const entry = found.get(group) ?? { score: 0, reasons: new Set<DuplicateReason>() };
    entry.score = Math.max(entry.score, DUPLICATE_SCORES[pair.reason]);
    entry.reasons.add(pair.reason);
    found.set(group, entry);
  }
  const members = new Map<string, Keyed[]>();
  for (const client of keyed) {
    const group = root(client.id);
    if (found.has(group)) members.set(group, [...(members.get(group) ?? []), client]);
  }
  return [...members.entries()]
    .map(([group, list]) => {
      const entry = found.get(group);
      return {
        score: entry?.score ?? 0,
        reasons: DUPLICATE_REASONS.filter((reason) => entry?.reasons.has(reason) === true),
        memberIds: [...list].sort(survivorOrder).map((c) => c.id),
      };
    })
    .filter((group) => group.memberIds.length > 1)
    .sort(
      (a, b) => b.score - a.score || (a.memberIds[0] ?? '').localeCompare(b.memberIds[0] ?? ''),
    );
}
