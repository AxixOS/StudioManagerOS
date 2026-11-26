import { createHash } from 'node:crypto';

/** JSON with object keys in a fixed order, so the same value always gives the same text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (typeof inner !== 'object' || inner === null || Array.isArray(inner)) return inner;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(inner).sort()) {
      sorted[key] = (inner as Record<string, unknown>)[key];
    }
    return sorted;
  });
}

/**
 * Binds a proposal to exactly one action: this command, in this studio, with
 * this input. It is stored with the proposal and recomputed before the command
 * runs, so an approval can never be spent on anything else.
 */
export function proposalHash(studioId: string, command: string, input: unknown): string {
  return createHash('sha256').update(canonicalJson({ studioId, command, input })).digest('hex');
}
