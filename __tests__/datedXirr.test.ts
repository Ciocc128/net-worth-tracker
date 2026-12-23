/**
 * datedXirr: the approved cases of doc/rendimenti-review/ren17a.md § 4 (REN17.1–3, the additional
 * regressions, N1–N6) and the resource limits of § 4.2. Every figure is invented; every expected value is
 * derived by hand in the comment above it, never read back from the solver.
 */
import { describe, expect, it } from 'vitest';
import {
  DATED_XIRR_LIMITS,
  solveDatedXirr,
  solveDatedXirrWithin,
  type DatedXirrFlow,
  type DatedXirrResult,
} from '@/lib/utils/datedXirr';

/** `[offsetDays, EUR]` pairs → flows in cents. Every EUR amount below is a whole number of cents. */
const flowsOf = (...legs: [number, number][]): DatedXirrFlow[] =>
  legs.map(([offsetDays, eur]) => ({ offsetDays, amountCents: Math.round(eur * 100) }));

const solve = (durationDays: number, flows: readonly DatedXirrFlow[], includeAnnual = false) =>
  solveDatedXirr({ durationDays, flows, includeAnnual });

/** Three legs on days 0, 365, 730. With z = √q the equation is C₀z² + C₁z + C₂ = 0. */
const triple = (a: number, b: number, c: number) => flowsOf([0, a], [365, b], [730, c]);

function expectUnique(result: DatedXirrResult) {
  if (result.status !== 'unique') throw new Error(`expected unique, got ${result.status}`);
  return result;
}

function expectAnnual(result: DatedXirrResult): number {
  const { annual } = expectUnique(result);
  if (annual.status !== 'available') throw new Error(`expected an annual value, got ${annual.status}`);
  return annual.value;
}

/** |Σ C f^(−d/L)| / Σ|C f^(−d/L)| from the ORIGINAL legs, in logs: independent of the solver's polynomial. */
function residualOf(flows: readonly DatedXirrFlow[], rate: number, lengthDays: number): number {
  let net = 0;
  let gross = 0;
  for (const { offsetDays, amountCents } of flows) {
    const value = amountCents * Math.exp((-offsetDays / lengthDays) * Math.log1p(rate));
    net += value;
    gross += Math.abs(value);
  }
  return Math.abs(net) / gross;
}

const REN17_1 = triple(-1000, -1000, 2310);

describe('solveDatedXirr — plan cases', () => {
  it('REN17.1: one economic root', () => {
    // −1000z² − 1000z + 2310 = −1000(z − 1.1)(z + 2.1). Only z = 1.1 is positive: q = 1.21.
    const result = solve(730, REN17_1, true);
    expect(expectUnique(result).periodReturn).toBeCloseTo(0.21, 13);
    expect(expectAnnual(result)).toBeCloseTo(0.1, 13);
    expect(residualOf(REN17_1, expectUnique(result).periodReturn, 730)).toBeLessThan(1e-10);
    expect(residualOf(REN17_1, expectAnnual(result), 365)).toBeLessThan(1e-10);
  });

  it('REN17.2: two rates fit, neither is reported', () => {
    // −1000z² + 2300z − 1320 = −1000(z − 1.1)(z − 1.2): q = 1.21 and q = 1.44.
    const flows = triple(-1000, 2300, -1320);
    expect(solve(730, flows)).toEqual({ status: 'multiple' });
    expect(solve(730, flows, true)).toEqual({ status: 'multiple' });
  });

  it('REN17.3: a short period keeps its return and omits the annual one', () => {
    // 2000 / q = 1000 → q = 2 → +100% on the period.
    const result = expectUnique(solve(30, flowsOf([0, -1000], [30, 2000])));
    expect(result.periodReturn).toBeCloseTo(1, 14);
    expect(result.annual).toEqual({ status: 'omitted' });
  });
});

describe('solveDatedXirr — repeated and nearby roots', () => {
  it('counts a double root once', () => {
    // −1000z² + 2200z − 1210 = −1000(z − 1.1)²: same answer as REN17.1.
    const result = solve(730, triple(-1000, 2200, -1210), true);
    expect(expectUnique(result).periodReturn).toBeCloseTo(0.21, 13);
    expect(expectAnnual(result)).toBeCloseTo(0.1, 13);
  });

  it('one cent below the tangency there is no root', () => {
    // −1000(z − 1.1)² − 0.01: the maximum is −0.01.
    expect(solve(730, triple(-1000, 2200, -1210.01)).status).toBe('noRoot');
  });

  it('one cent above the tangency there are two, however small the residual between them', () => {
    // −10¹⁰(z − 1.1)² + 0.01 = 0 → (z − 1.1)² = 10⁻¹² → z = 1.1 ± 0.000001.
    expect(solve(730, triple(-10_000_000_000, 22_000_000_000, -12_099_999_999.99)).status).toBe('multiple');
  });

  it('a double root at factor 1 is a zero return', () => {
    // −1000(z − 1)².
    expect(solve(730, triple(-1000, 2000, -1000), true)).toEqual({
      status: 'unique',
      periodReturn: 0,
      annual: { status: 'available', value: 0 },
    });
  });

  it('finds roots on both sides of factor 1', () => {
    // −1000z² + 2500z − 1000 = −1000(z − 0.5)(z − 2).
    expect(solve(730, triple(-1000, 2500, -1000)).status).toBe('multiple');
  });
});

describe('solveDatedXirr — invariances', () => {
  it('accepts half days', () => {
    // Offsets 0, 1.5, 3 over D = 3: the quadratic of REN17.1 in √q again.
    const result = expectUnique(solve(3, flowsOf([0, -1000], [1.5, -1000], [3, 2310])));
    expect(result.periodReturn).toBeCloseTo(0.21, 13);
  });

  it('ignores order, splitting, a global sign change and scale, and leaves its input alone', () => {
    const expected = solve(730, REN17_1, true);
    const shuffled = [REN17_1[2], REN17_1[0], REN17_1[1]];
    const frozen = Object.freeze(shuffled.map((flow) => Object.freeze({ ...flow })));
    expect(solve(730, frozen, true)).toEqual(expected);
    expect(solve(730, flowsOf([0, -400], [0, -600], [365, -1000], [730, 2310]), true)).toEqual(expected);
    const mapped = (factor: number) => REN17_1.map((f) => ({ ...f, amountCents: f.amountCents * factor }));
    expect(solve(730, mapped(-1), true)).toEqual(expected);
    expect(solve(730, mapped(100), true)).toEqual(expected);
  });

  it('a cancelled pair at the end still sets the length of the period', () => {
    // −1000√q + 1100 = 0 → √q = 1.1 → q = 1.21, over 730 days and not over 365.
    const result = solve(730, flowsOf([0, -1000], [365, 1100], [730, 50], [730, -50]), true);
    expect(expectUnique(result).periodReturn).toBeCloseTo(0.21, 13);
    expect(expectAnnual(result)).toBeCloseTo(0.1, 13);
  });

  it('nets cents beyond the safe range exactly', () => {
    // Day 100 is empty, so the running sum really is M + 2 = 2⁵³ + 1, which a double cannot hold: added as
    // numbers the four legs leave −1. On day 365 the −100000 cents of REN17.1 would keep the sum in range.
    const M = Number.MAX_SAFE_INTEGER;
    const noise = [M, 2, -M, -2].map((amountCents) => ({ offsetDays: 100, amountCents }));
    expect(noise.reduce((sum, { amountCents }) => sum + amountCents, 0)).toBe(-1);
    expect(solve(730, [...REN17_1, ...noise], true)).toEqual(solve(730, REN17_1, true));
  });
});

describe('solveDatedXirr — guards (§ 2, in order)', () => {
  const leg = (offsetDays: number, amountCents: number) => ({ offsetDays, amountCents });

  it.each<[string, number, DatedXirrFlow[]]>([
    ['half a cent', 10, [leg(0, 0.5)]],
    ['2⁵³ cents', 10, [leg(0, 2 ** 53)]],
    ['a NaN amount', 10, [leg(0, NaN)]],
    ['a negative offset', 10, [leg(-1, 100)]],
    ['an offset past the end', 10, [leg(10.5, 100)]],
    ['a quarter of a day', 10, [leg(0.25, 100)]],
    ['an infinite offset', 10, [leg(Infinity, 100)]],
    ['a negative duration', -1, []],
    ['a NaN duration', NaN, []],
    ['a duration in quarters', 10.25, []],
    ['a doubled duration past the safe range', 2 ** 53, []],
    // The first rule wins over D = 0.
    ['half a cent with D = 0', 0, [leg(0, 0.5)]],
  ])('invalidInput: %s', (_name, durationDays, flows) => {
    expect(solve(durationDays, flows)).toEqual({ status: 'invalidInput' });
  });

  it('insufficientDates: nothing to measure, or no time', () => {
    expect(solve(30, [])).toEqual({ status: 'insufficientDates' });
    expect(solve(0, flowsOf([0, -50], [0, 50]))).toEqual({ status: 'insufficientDates' });
  });

  it('indeterminate: every factor fits', () => {
    // 0.10 + 0.20 − 0.30 is zero in cents, though not in binary EUR.
    expect(solve(30, flowsOf([5, 0.1], [5, 0.2], [5, -0.3]))).toEqual({ status: 'indeterminate' });
    expect(solve(30, flowsOf([5, 0]))).toEqual({ status: 'indeterminate' });
  });

  it('noRoot: one leg, or legs of one sign', () => {
    expect(solve(30, flowsOf([0, -1000])).status).toBe('noRoot');
    expect(solve(30, flowsOf([0, -1000], [30, -50])).status).toBe('noRoot');
  });
});

describe('solveDatedXirr — conversion', () => {
  it('losses and an annual value too large for a double', () => {
    // 500 / 1000 = 0.5.
    expect(expectAnnual(solve(365, flowsOf([0, -1000], [365, 500]), true))).toBeCloseTo(-0.5, 14);
    // 10000 / 1000 = 10 in one day → +900%. The annual factor 10³⁶⁵ exceeds binary64.
    const oneDay = expectUnique(solve(1, flowsOf([0, -1000], [1, 10_000]), true));
    expect(oneDay.periodReturn).toBeCloseTo(9, 13);
    expect(oneDay.annual).toEqual({ status: 'unresolved' });
  });

  it('keeps a near-total loss apart from −100%', () => {
    // 0.01 / 100000 = 10⁻⁷ → −0.9999999.
    const loss = expectUnique(solve(365, flowsOf([0, -100_000], [365, 0.01])));
    expect(Math.abs(loss.periodReturn + 0.9999999)).toBeLessThan(1e-15);
    // One cent on 10¹³ EUR in one day: factor 10⁻¹⁵, still above −1. Annually 10⁻⁵⁴⁷⁵ is not representable.
    const day = expectUnique(solve(1, flowsOf([0, -10_000_000_000_000], [1, 0.01]), true));
    expect(day.periodReturn).toBeGreaterThan(-1);
    expect(day.annual).toEqual({ status: 'unresolved' });
  });

  it('does not lose a tiny return to the subtraction of one', () => {
    // One cent on 10¹² EUR = 10⁻¹⁴, compared relative to itself.
    const tiny = expectUnique(solve(365, flowsOf([0, -1_000_000_000_000], [365, 1_000_000_000_000.01])));
    expect(Math.abs(tiny.periodReturn / 1e-14 - 1)).toBeLessThan(1e-14);
  });
});

describe('solveDatedXirr — sparse isolation', () => {
  it('a second root is a root at any size', () => {
    // P(x) = −1000x³¹ + 2000x³⁰ − 1000: P(1) = 0, P′(1) = 29000 > 0 and P → −∞, so another root lies above 1.
    // At x = 1.9, P/1000 = 0.1 × 1.9³⁰ − 1 > 0: it lies above 1.9, hence q > 1.9³¹.
    expect(solve(31, flowsOf([0, -1000], [1, 2000], [31, -1000])).status).toBe('multiple');
  });

  it('360 monthly deposits', () => {
    const months = Array.from({ length: 360 }, (_, i): [number, number] => [Math.round((i * 365) / 12), -100]);
    // −100 × 360 + 36000 = 0 and one sign change: only factor 1.
    expect(solve(10_950, flowsOf(...months, [10_950, 36_000]), true)).toEqual({
      status: 'unique',
      periodReturn: 0,
      annual: { status: 'available', value: 0 },
    });
    // With a gain the root is unknown in closed form: one sign change gives uniqueness, the original legs the check.
    const withGain = flowsOf(...months, [10_950, 60_000]);
    const annual = expectAnnual(solve(10_950, withGain, true));
    expect(annual).toBeGreaterThan(0);
    expect(residualOf(withGain, annual, 365)).toBeLessThan(1e-10);
  });

  it('N1: the measurement span and a translation do not change the annual rate', () => {
    // Differences are 365 days: degree 2, double root 1.1 per 365 days. Period = 1.1^(D/365) − 1.
    const late = solve(731, flowsOf([1, -1000], [366, 2200], [731, -1210]), true);
    expect(expectUnique(late).periodReturn).toBeCloseTo(0.210316001, 10);
    expect(expectAnnual(late)).toBeCloseTo(0.1, 13);
    const longer = solve(800, triple(-1000, 2200, -1210), true);
    expect(expectUnique(longer).periodReturn).toBeCloseTo(0.2323205577, 10);
    expect(expectAnnual(longer)).toBeCloseTo(0.1, 13);
  });

  // N2–N4: at the stated daily factor every balance before the last leg is positive and the final one is zero.
  // A larger factor leaves a larger balance after every step and a smaller one a smaller: the root is unique.
  it('N2: balances 1000, 700, 1000, 0 at factor 1', () => {
    expect(expectUnique(solve(31, flowsOf([0, -1000], [10, 300], [20, -300], [31, 1000]))).periodReturn).toBe(0);
  });

  it('N3: a root on a subdivision endpoint counts once', () => {
    // Daily 2: 2000 − 1000 = 1000; 2000 + 1000 = 3000; 3000 × 2¹⁵ = 98304000. Period 2¹⁷ − 1 = 131071.
    const flows = flowsOf([0, -1000], [1, 1000], [2, -1000], [17, 98_304_000]);
    expect(Math.abs(expectUnique(solve(17, flows)).periodReturn / 131_071 - 1)).toBeLessThan(1e-14);
  });

  it('N4: the same on the losing side', () => {
    // Daily ½: 131072 − 65536 = 65536; 32768 + 65536 = 98304; 98304 / 2¹⁵ = 3. Period 2⁻¹⁷ − 1.
    const flows = flowsOf([0, -262_144], [1, 65_536], [2, -65_536], [17, 3]);
    expect(Math.abs(expectUnique(solve(17, flows)).periodReturn - (2 ** -17 - 1))).toBeLessThan(1e-15);
  });

  it('N5: two sign changes and no root', () => {
    // P/−1000 = 1 + x³⁰(x − 1): ≥ 1 for x ≥ 1, and x³⁰(1 − x) < 1 below 1.
    expect(solve(31, flowsOf([0, -1000], [1, 1000], [31, -1000])).status).toBe('noRoot');
  });

  it('N6: cents settled by the adapter cancel exactly', () => {
    // 33 × 0.10 is 3.3000000000000003 in binary: converted once to cents it is 330, and +330 − 330 = 0.
    const fee = Math.round(33 * 0.1 * 100);
    expect(fee).toBe(330);
    const flows = [
      ...flowsOf([0, -1000], [365, 1100]),
      { offsetDays: 730, amountCents: 330 },
      { offsetDays: 730, amountCents: -fee },
    ];
    expect(expectUnique(solve(730, flows)).periodReturn).toBeCloseTo(0.21, 13);
    // 10 / 1000 = 0.01 → −99%.
    expect(expectUnique(solve(365, flowsOf([0, -1000], [365, 10]))).periodReturn).toBeCloseTo(-0.99, 14);
  });

  it('certifies 30 years of daily flows with mixed signs', () => {
    // Deposits of 10 a day, 200 withdrawn every 50th day, 200000 at the end. The balance at factor 1 is
    // positive after every leg (each withdrawal takes 200 of the 490 just added), so it stays positive at any
    // larger factor, and below 1 the flows in are worth less: the certified root must be a gain.
    const legs = Array.from({ length: 10_950 }, (_, i): [number, number] => [i, i % 50 === 49 ? 200 : -10]);
    const flows = flowsOf(...legs, [10_950, 200_000]);
    const annual = expectAnnual(solve(10_950, flows, true));
    expect(annual).toBeGreaterThan(0);
    expect(residualOf(flows, annual, 365)).toBeLessThan(1e-10);
  });
});

describe('solveDatedXirr — dense alternating flows', () => {
  it('certifies a deposit and a smaller withdrawal on alternate days for 30 years', () => {
    // −10, +9, −10, +9, …: at factor 1 the balance is 10, 1, 11, 2, …, always positive, so a larger factor only
    // raises it and a smaller one lowers it. 5475 pairs leave 5475 EUR paid in against 20000: one gain.
    // Without the slope bound from the ends of a box this runs out of budget.
    const legs = Array.from({ length: 10_950 }, (_, i): [number, number] => [i, i % 2 === 0 ? -10 : 9]);
    const flows = flowsOf(...legs, [10_950, 20_000]);
    const annual = expectAnnual(solve(10_950, flows, true));
    expect(annual).toBeGreaterThan(0);
    expect(residualOf(flows, annual, 365)).toBeLessThan(1e-10);
  });
});

describe('solveDatedXirr — resource limits (§ 4.2)', () => {
  const N3 = { durationDays: 17, flows: flowsOf([0, -1000], [1, 1000], [2, -1000], [17, 98_304_000]), includeAnnual: false };
  /** P(x) = −30x³¹ + 31x³⁰ − 1, P′(x) = 930x²⁹(1 − x): it touches zero at 1 and only there. */
  const tangent = { durationDays: 31, flows: flowsOf([0, -30], [1, 31], [31, -1]), includeAnnual: false };

  it('cancelling legs cost nothing', () => {
    const pairs = Array.from({ length: 2100 }, (_, i) => i % 3).flatMap((i) => [
      { offsetDays: i * 365, amountCents: 700 },
      { offsetDays: i * 365, amountCents: -700 },
    ]);
    expect(pairs.length).toBeGreaterThan(4096);
    expect(solve(730, [...REN17_1, ...pairs], true)).toEqual(solve(730, REN17_1, true));
  });

  it.each<[string, Partial<typeof DATED_XIRR_LIMITS>]>([
    ['offsets', { offsets: 3 }],
    ['ticks', { ticks: 33 }],
    ['visits', { visits: 4 }],
    ['term-interval pairs', { termPairs: 16 }],
    ['depth', { depth: 1 }],
    ['interval precision', { fractionBits: 8 }],
  ])('running out of %s is unresolved, never a classification', (_name, limits) => {
    expect(solveDatedXirrWithin(N3, DATED_XIRR_LIMITS).status).toBe('unique');
    expect(solveDatedXirrWithin(N3, { ...DATED_XIRR_LIMITS, ...limits })).toEqual({ status: 'unresolved' });
  });

  it('running out of exact bits is unresolved', () => {
    const flows = triple(-1000, 2300, -1320);
    const input = { durationDays: 730, flows, includeAnnual: false };
    expect(solveDatedXirrWithin(input, { ...DATED_XIRR_LIMITS, exactBits: 8 })).toEqual({ status: 'unresolved' });
  });

  it.each<[string, number, number[], number]>([
    // (6x − 5)² = 36x² − 60x + 25, P′/12 = 6x − 5. The division multiplies −60 × 6 = −360 (9 bits) before the
    // subtraction brings it back to −180 (8 bits): the product alone breaks the limit. REN17A-R01.
    ['a product of the division', 8, [36, -60, 25], 25 / 36 - 1],
    // 2x³ − 9x² + 12x − 6 has P′ = 6x² − 18x + 12 = 6(x − 1)(x − 2). The 18 takes 5 bits; divided by 6 the
    // sequence never exceeds 12 (4 bits). P(1) = −1 and P(2) = −2: both turning points are negative, one root.
    ['a coefficient of the derivative', 4, [2, -9, 12, -6], NaN],
  ])('%s beyond the exact bits is unresolved', (_name, exactBits, cents, periodReturn) => {
    const flows = cents.map((amountCents, offsetDays) => ({ offsetDays, amountCents }));
    const input = { durationDays: cents.length - 1, flows, includeAnnual: false };
    const ordinary = expectUnique(solveDatedXirr(input));
    if (!Number.isNaN(periodReturn)) expect(ordinary.periodReturn).toBeCloseTo(periodReturn, 14);
    expect(solveDatedXirrWithin(input, { ...DATED_XIRR_LIMITS, exactBits })).toEqual({ status: 'unresolved' });
  });

  it('a high-degree tangency is never mistaken for zero or two roots', () => {
    expect(solveDatedXirrWithin(tangent, { ...DATED_XIRR_LIMITS, visits: 20 })).toEqual({ status: 'unresolved' });
    expect(solveDatedXirr(tangent)).toEqual({ status: 'unresolved' });
  });

  it('running out during the annual conversion keeps the period return', () => {
    // The annual factor of a one-day period is 365 times more sensitive: it needs more refinement.
    const input = { durationDays: 1, flows: flowsOf([0, -1000], [1, 1001]), includeAnnual: true };
    const full = { visits: 0, termPairs: 0 };
    const periodOnly = { visits: 0, termPairs: 0 };
    expect(expectAnnual(solveDatedXirrWithin(input, DATED_XIRR_LIMITS, full))).toBeCloseTo(1.001 ** 365 - 1, 12);
    solveDatedXirrWithin({ ...input, includeAnnual: false }, DATED_XIRR_LIMITS, periodOnly);
    expect(full.visits).toBeGreaterThan(periodOnly.visits);
    const cut = solveDatedXirrWithin(input, { ...DATED_XIRR_LIMITS, visits: periodOnly.visits });
    expect(expectUnique(cut).periodReturn).toBeCloseTo(0.001, 15);
    expect(expectUnique(cut).annual).toEqual({ status: 'unresolved' });
  });
});
