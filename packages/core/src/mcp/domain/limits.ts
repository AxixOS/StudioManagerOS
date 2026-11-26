/**
 * The limits of the MCP servers (ADR 0057), per minute. Each is one number,
 * so it can change without anything else changing.
 */

/** Calls one token may make to the studio server in a minute. */
export const STUDIO_CALLS_PER_TOKEN = 120;

/** Calls one sender may make to a studio's public server in a minute. */
export const PUBLIC_CALLS_PER_SENDER = 30;

/** Calls a studio's public server takes in a minute, from everybody together. */
export const PUBLIC_CALLS_PER_STUDIO = 600;

export const MINUTE_MS = 60_000;

/** Whether one more call is within the limits, given what was counted in the last minute. */
export function withinLimits(
  server: 'studio' | 'public',
  counted: { byCaller: number; byServer: number },
): boolean {
  if (server === 'studio') return counted.byCaller < STUDIO_CALLS_PER_TOKEN;
  return counted.byCaller < PUBLIC_CALLS_PER_SENDER && counted.byServer < PUBLIC_CALLS_PER_STUDIO;
}
