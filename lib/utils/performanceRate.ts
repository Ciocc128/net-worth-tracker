/**
 * Rendimenti's own fixed risk-free rate (REN18, D-REN89), apart from `depositRate.ts` on purpose: the settings are
 * read on every page, and this is all of the rate history they need.
 */

/** A fixed rate outside this counts as absent. */
export const PERFORMANCE_RATE_LIMITS = { min: 0, max: 100 } as const;

/** `performanceRiskFreeRate` as stored: a number from 0 to 100, else absent (= the ECB rate). 0 is a choice. */
export function parsePerformanceRate(stored: unknown): number | undefined {
  if (typeof stored !== 'number' || !Number.isFinite(stored)) return undefined;
  if (stored < PERFORMANCE_RATE_LIMITS.min || stored > PERFORMANCE_RATE_LIMITS.max) return undefined;
  return stored;
}
