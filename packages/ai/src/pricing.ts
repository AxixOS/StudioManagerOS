/**
 * What a call costs at list price, so that a studio's usage is a sum and not
 * a guess (ADR 0015). In whole millionths of a US dollar: a call costs
 * fractions of a cent, and money is never a decimal.
 *
 * Prices per million tokens, from the provider's price list on 15 Nov 2026.
 * One US dollar per million tokens is one millionth of a dollar per token, so
 * the table reads as "millionths per token", in tenths to hold a cache read.
 */
import type { TokenCount } from './model.ts';

interface Rate {
  /** Tenths of a millionth of a dollar, per token. */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const RATES: Record<string, Rate> = {
  // $4 in, $20 out, $0.20 for a cache read, $5 for a five-minute cache write.
  'claude-opus-5-5': { input: 40, output: 200, cacheRead: 2, cacheWrite: 50 },
  // The stand-in is a set of rules on this machine. It costs nothing.
  'stand-in': { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

export const PRICED_MODELS = Object.keys(RATES);

/** The cost of one call, rounded up to a whole millionth. A model without a price cannot be used. */
export function costMicroUsd(model: string, tokens: TokenCount): number {
  const rate = RATES[model];
  if (rate === undefined) throw new Error(`No price is known for the model "${model}".`);
  const tenths =
    tokens.input * rate.input +
    tokens.output * rate.output +
    tokens.cacheRead * rate.cacheRead +
    tokens.cacheWrite * rate.cacheWrite;
  return Math.ceil(tenths / 10);
}
