/**
 * What the platform spends on one studio's AI use before it stops.
 *
 * "The platform pays to show, the studio pays to use": the onboarding preview
 * is the platform's cost (Matt, 15 Nov 2026). That it has an end is a safety
 * limit, not a price: without one, a button that starts a run is a button that
 * spends the platform's money without limit, which the old system once had.
 *
 * The amount is ours until Matt names one (plan decision 6a). Three US dollars
 * covers five full runs at today's list price with room to spare.
 */
export const PLATFORM_BUDGET_MICRO_USD = 3_000_000;

/** A purpose is `<feature>.<what-it-does>`, e.g. `onboarding.extract-services`. */
export const PURPOSE_NAME = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

export interface Budget {
  spentMicroUsd: number;
  limitMicroUsd: number;
  /** Whether another platform-paid call may start. */
  left: boolean;
}

export const budgetAfter = (spentMicroUsd: number): Budget => ({
  spentMicroUsd,
  limitMicroUsd: PLATFORM_BUDGET_MICRO_USD,
  left: spentMicroUsd < PLATFORM_BUDGET_MICRO_USD,
});
