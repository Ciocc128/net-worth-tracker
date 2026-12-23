/**
 * Dated XIRR (REN17a, doc/rendimenti-review/ren17a.md): is there exactly ONE constant growth factor that
 * explains a set of dated EUR flows, and if so what return is it?
 *
 * The usual solvers iterate towards *a* rate and stop. When two rates fit, or none does, that number is an
 * accident of the starting guess. Here a value is returned only after proving that no other positive factor
 * fits; every other outcome says why there is no value, and running out of precision or budget is `unresolved`,
 * never a guess.
 *
 * How the proof works. With q the growth factor of the whole period, Σ Cᵢ q^(−dᵢ/D) = 0. Offsets are whole
 * numbers of half days, so x = q^(g/2D), g their common divisor, turns the equation into a polynomial P(x) with
 * integer coefficients (the cents), and x > 0 maps one to one onto q > 0. Its roots are counted by the cheapest
 * argument that settles them:
 *   1. one coefficient sign change → exactly one positive root (Descartes);
 *   2. degree ≤ 16 → exact Sturm sequence, which also counts tangencies once;
 *   3. otherwise → interval subdivision of (0,1) for P and for its reversal, which covers (1,∞).
 *
 * Pure: no Date, no clock, no rounding for display. The caller settles cents and signs (outlay negative), and
 * decides whether an annual figure may be shown at all (D-REN7).
 */

export interface DatedXirrFlow {
  /** Civil days from the opening instant; half days allowed. */
  readonly offsetDays: number;
  /** Signed whole cents, investor's perspective: outlay negative, receipt positive (D-REN33). */
  readonly amountCents: number;
}

export interface DatedXirrInput {
  /** The full measurement span, even when an endpoint nets to zero. */
  readonly durationDays: number;
  readonly flows: readonly DatedXirrFlow[];
  readonly includeAnnual: boolean;
}

export type DatedXirrAnnual =
  | { status: 'omitted' }
  | { status: 'available'; value: number }
  | { status: 'unresolved' };

/** Returns are fractions (0.21 = +21%). */
export type DatedXirrResult =
  | { status: 'unique'; periodReturn: number; annual: DatedXirrAnnual }
  /** Two distinct factors fit: «non univoco». */
  | { status: 'multiple' }
  | { status: 'noRoot' }
  /** Everything cancels: every factor fits. */
  | { status: 'indeterminate' }
  | { status: 'insufficientDates' }
  | { status: 'invalidInput' }
  /** A proof, precision or resource limit stopped the classification. */
  | { status: 'unresolved' };

export interface DatedXirrLimits {
  /** Distinct offsets left after netting. */
  offsets: number;
  /** Half days in the measurement span. */
  ticks: number;
  /** Intervals and refinement points, over both sides. */
  visits: number;
  /** Terms summed over those visits. */
  termPairs: number;
  /** Subdivision depth. */
  depth: number;
  /** Fractional bits of the interval arithmetic. */
  fractionBits: number;
  /** Bits of any integer of the Sturm sequence. */
  exactBits: number;
}

export const DATED_XIRR_LIMITS: Readonly<DatedXirrLimits> = {
  offsets: 16_384,
  ticks: 131_072,
  visits: 512,
  termPairs: 2_500_000,
  depth: 128,
  fractionBits: 256,
  exactBits: 65_536,
};

/** What a call consumed, for the benchmark and the limit tests. */
export interface DatedXirrWork {
  visits: number;
  termPairs: number;
}

// The TypeScript target is ES2017, which has no bigint literals.
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);

const STURM_MAX_DEGREE = 16;
/**
 * The bracket of ln(factor) is refined below 2^−100. The contract asks for 1e−12; Newton doubles the digits at each
 * look, so the rest costs one look more and keeps a return of 1e−14 exact to its last digit.
 */
const LOG_WIDTH_BITS = 100;
const FACTOR_TOLERANCE = 1e-12;
const RETURN_TOLERANCE = 1e-10;
/** 1 / 1e−10. */
const RESIDUAL_INVERSE = BigInt(1e10);

const absBig = (value: bigint) => (value < ZERO ? -value : value);
const signBig = (value: bigint): Sign => (value > ZERO ? 1 : value < ZERO ? -1 : 0);

type Sign = -1 | 0 | 1;

/** Raised when a budget is spent; caught at the two places where it has a meaning (§ 2: period, then annual). */
class LimitReached extends Error {}

class Budget {
  constructor(
    readonly limits: DatedXirrLimits,
    private readonly work: DatedXirrWork,
  ) {}

  /** Checked BEFORE the work it pays for. */
  charge(terms: number): void {
    if (this.work.visits + 1 > this.limits.visits || this.work.termPairs + terms > this.limits.termPairs) {
      throw new LimitReached();
    }
    this.work.visits += 1;
    this.work.termPairs += terms;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Certified evaluation of a sparse polynomial on [0,1]
// ---------------------------------------------------------------------------------------------------------

/**
 * Bounds of the positive and of the negative terms of P(x) and of x·P′(x), kept apart: all four sums grow with
 * x, so on [a,b] the pair (positives at a, negatives at b) bounds P from below. x·P′ has the sign of P′ and
 * needs no power of its own.
 */
interface Sums<T extends number | bigint> {
  posLo: T;
  posHi: T;
  negLo: T;
  negHi: T;
  slopePosLo: T;
  slopePosHi: T;
  slopeNegLo: T;
  slopeNegHi: T;
}

/** Below this a binary64 power is treated as zero; UNDERFLOW_SLACK covers everything so dropped. */
const POWER_FLOOR = 1e-290;
const UNDERFLOW_SLACK = 1e-250;

class SparsePolynomial {
  readonly degree: number;
  readonly size: number;
  /** Exponent steps between consecutive terms; a monthly or daily plan repeats very few of them. */
  private readonly gaps: number[];
  private readonly gapIndex: number[];
  private readonly numbers: number[];
  private readonly relativeError: number;
  private readonly errorPos: bigint;
  private readonly errorNeg: bigint;
  private readonly errorSlopePos: bigint;
  private readonly errorSlopeNeg: bigint;

  /** `exponents` ascending from 0, `coefficients` all nonzero. Points are integers over 2^fractionBits. */
  constructor(
    readonly exponents: readonly number[],
    readonly coefficients: readonly bigint[],
    private readonly fractionBits: number,
  ) {
    this.size = exponents.length;
    this.degree = exponents[this.size - 1];
    this.numbers = coefficients.map(Number);
    const seen = new Map<number, number>();
    this.gapIndex = exponents.map((exponent, i) => {
      const gap = i === 0 ? 0 : exponent - exponents[i - 1];
      if (!seen.has(gap)) seen.set(gap, seen.size);
      return seen.get(gap)!;
    });
    this.gaps = [...seen.keys()];

    // Binary64: x^k by any chain of products carries fewer than k roundings, a term adds at most three
    // (coefficient, exponent, product) and the sum one per term. 2^−52 is twice the unit roundoff, which
    // leaves room for the second-order terms and for applying the bound itself.
    this.relativeError = (this.degree + this.size + 16) * 2 ** -52;

    // Fixed point: every product is rounded down by less than one unit and factors are ≤ 1, so x^k is short by
    // fewer than k units.
    let errorPos = ZERO;
    let errorNeg = ZERO;
    let errorSlopePos = ZERO;
    let errorSlopeNeg = ZERO;
    for (let i = 0; i < this.size; i += 1) {
      const exponent = BigInt(exponents[i]);
      const error = absBig(coefficients[i]) * exponent;
      if (coefficients[i] > ZERO) {
        errorPos += error;
        errorSlopePos += error * exponent;
      } else {
        errorNeg += error;
        errorSlopeNeg += error * exponent;
      }
    }
    this.errorPos = errorPos;
    this.errorNeg = errorNeg;
    this.errorSlopePos = errorSlopePos;
    this.errorSlopeNeg = errorSlopeNeg;
  }

  /** P(1/x)·x^degree: its roots in (0,1) are the reciprocals of the roots of P in (1,∞). */
  reversed(): SparsePolynomial {
    return new SparsePolynomial(
      this.exponents.map((exponent) => this.degree - exponent).reverse(),
      [...this.coefficients].reverse(),
      this.fractionBits,
    );
  }

  /** Exact. */
  signAtZero(): Sign {
    return signBig(this.coefficients[0]);
  }

  /** Exact. */
  signAtOne(): Sign {
    return signBig(this.coefficients.reduce((sum, coefficient) => sum + coefficient, ZERO));
  }

  float(point: bigint): Sums<number> {
    const x = Number(point) / 2 ** this.fractionBits;
    const powers = this.gaps.map((gap) => powerNumber(x, gap));
    let pos = 0;
    let neg = 0;
    let slopePos = 0;
    let slopeNeg = 0;
    let power = 1;
    for (let i = 0; i < this.size; i += 1) {
      power *= powers[this.gapIndex[i]];
      if (power < POWER_FLOOR) break;
      const term = this.numbers[i] * power;
      if (term > 0) {
        pos += term;
        slopePos += term * this.exponents[i];
      } else {
        neg -= term;
        slopeNeg -= term * this.exponents[i];
      }
    }
    const down = 1 - this.relativeError;
    const up = 1 + this.relativeError;
    return {
      posLo: pos * down,
      posHi: pos * up + UNDERFLOW_SLACK,
      negLo: neg * down,
      negHi: neg * up + UNDERFLOW_SLACK,
      slopePosLo: slopePos * down,
      slopePosHi: slopePos * up + UNDERFLOW_SLACK,
      slopeNegLo: slopeNeg * down,
      slopeNegHi: slopeNeg * up + UNDERFLOW_SLACK,
    };
  }

  /** Same bounds, scaled by 2^fractionBits. */
  fixed(point: bigint): Sums<bigint> {
    const shift = BigInt(this.fractionBits);
    const one = ONE << shift;
    const powers = this.gaps.map((gap) => powerFixed(point, gap, shift));
    let pos = ZERO;
    let neg = ZERO;
    let slopePos = ZERO;
    let slopeNeg = ZERO;
    let power = one;
    for (let i = 0; i < this.size; i += 1) {
      if (i > 0) power = (power * powers[this.gapIndex[i]]) >> shift;
      if (power === ZERO) break;
      const term = this.coefficients[i] * power;
      if (term > ZERO) {
        pos += term;
        slopePos += term * BigInt(this.exponents[i]);
      } else {
        neg -= term;
        slopeNeg -= term * BigInt(this.exponents[i]);
      }
    }
    return {
      posLo: pos,
      posHi: pos + this.errorPos,
      negLo: neg,
      negHi: neg + this.errorNeg,
      slopePosLo: slopePos,
      slopePosHi: slopePos + this.errorSlopePos,
      slopeNegLo: slopeNeg,
      slopeNegHi: slopeNeg + this.errorSlopeNeg,
    };
  }
}

function powerNumber(base: number, exponent: number): number {
  let result = 1;
  let square = base;
  for (let left = exponent; left > 0; left = Math.floor(left / 2)) {
    if (left % 2 === 1) result *= square;
    square *= square;
  }
  return result;
}

function powerFixed(base: bigint, exponent: number, shift: bigint): bigint {
  let result = ONE << shift;
  let square = base;
  for (let left = exponent; left > 0; left = Math.floor(left / 2)) {
    if (left % 2 === 1) result = (result * square) >> shift;
    if (left > 1) square = (square * square) >> shift;
  }
  return result;
}

/** Sign of P at the point the sums were taken at; 0 = the bounds cannot tell. */
function signOf(sums: Sums<number> | Sums<bigint>): Sign {
  if (sums.posLo > sums.negHi) return 1;
  if (sums.negLo > sums.posHi) return -1;
  return 0;
}

const isBinary64 = (point: bigint) => BigInt(Number(point)) === point;

/** A point of [0,1] with the sums already taken there. */
class Point {
  private floatSums?: Sums<number>;
  private fixedSums?: Sums<bigint>;

  constructor(
    readonly polynomial: SparsePolynomial,
    readonly x: bigint,
    /** Known in advance at 0 and 1, where it is exact and may be 0. */
    private exactSign?: Sign,
  ) {}

  float(): Sums<number> | null {
    if (!this.floatSums && isBinary64(this.x)) this.floatSums = this.polynomial.float(this.x);
    return this.floatSums ?? null;
  }

  fixed(): Sums<bigint> {
    this.fixedSums ??= this.polynomial.fixed(this.x);
    return this.fixedSums;
  }

  /** Certified sign, trying binary64 first; 0 = undecided even at full precision (or an exact zero at 1). */
  sign(budget: Budget): Sign {
    if (this.exactSign !== undefined) return this.exactSign;
    const float = this.float();
    let sign = float ? signOf(float) : 0;
    if (sign === 0) {
      // The second, wider evaluation is real work: it pays for itself.
      if (float) budget.charge(this.polynomial.size);
      sign = signOf(this.fixed());
    }
    this.exactSign = sign;
    return sign;
  }

  /** Newton's correction P/P′ at this point, in the same fixed point; null where the slope vanishes. */
  newtonStep(): bigint | null {
    const sums = this.fixedSums ?? this.float() ?? this.fixed();
    if (typeof sums.posLo === 'bigint') {
      const { posLo, negLo, slopePosLo, slopeNegLo } = sums as Sums<bigint>;
      const slope = slopePosLo - slopeNegLo;
      return slope === ZERO ? null : ((posLo - negLo) * this.x) / slope;
    }
    const { posLo, negLo, slopePosLo, slopeNegLo } = sums as Sums<number>;
    const step = ((posLo - negLo) / (slopePosLo - slopeNegLo)) * Number(this.x);
    return Number.isFinite(step) ? BigInt(Math.trunc(step)) : null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------------------------------------

/** Where the only root is: exactly at 1, or inside a bracket whose ends have certified opposite signs. */
type Located = { at: 'one' } | { at: 'below' | 'above'; bracket: Bracket };

/** `above` brackets live on the reversed polynomial: they hold 1/x. */
interface Bracket {
  lo: Point;
  hi: Point;
  loSign: Sign;
}

type Count = { roots: 'none' } | { roots: 'many' } | { roots: 'one'; located: Located };

function wholeSide(polynomial: SparsePolynomial, one: bigint): Bracket {
  const loSign = polynomial.signAtZero();
  return {
    lo: new Point(polynomial, ZERO, loSign),
    hi: new Point(polynomial, one, polynomial.signAtOne()),
    loSign,
  };
}

/** The one root is simple, so the sign at 1 against the sign at 0 says on which side of 1 it lies. */
function locateSingle(polynomial: SparsePolynomial, one: bigint): Located {
  const atOne = polynomial.signAtOne();
  if (atOne === 0) return { at: 'one' };
  if (atOne !== polynomial.signAtZero()) return { at: 'below', bracket: wholeSide(polynomial, one) };
  return { at: 'above', bracket: wholeSide(polynomial.reversed(), one) };
}

/** Exact count for low degrees, tangencies included (§ 3 step 3). */
function countBySturm(polynomial: SparsePolynomial, one: bigint, limits: DatedXirrLimits): Count {
  const dense: bigint[] = new Array(polynomial.degree + 1).fill(ZERO);
  polynomial.exponents.forEach((exponent, i) => {
    dense[exponent] = polynomial.coefficients[i];
  });
  const cap = ONE << BigInt(limits.exactBits);
  /** Every product and sum passes here BEFORE the next step uses it: a later cancellation does not refund it. */
  const exact: Exact = (value) => {
    if (absBig(value) >= cap) throw new LimitReached();
    return value;
  };

  const chainOf = (first: bigint[]): bigint[][] => {
    const chain = [first, primitive(derivative(first, exact))];
    while (chain[chain.length - 1].length > 1) {
      const rest = pseudoRemainder(chain[chain.length - 2], chain[chain.length - 1], exact);
      if (rest.length === 0) break;
      chain.push(primitive(rest.map((value) => -value)));
    }
    return chain;
  };

  const start = primitive(dense.map(exact));
  const firstChain = chainOf(start);
  const common = firstChain[firstChain.length - 1];
  // Dividing by gcd(P, P′) keeps every distinct root and makes it simple: a tangency becomes a sign change.
  const squareFree = common.length > 1 ? exactQuotient(start, common, exact) : start;
  const chain = common.length > 1 ? chainOf(squareFree) : firstChain;

  // V(0) − V(∞) counts the distinct roots in (0,∞); neither end is a root.
  const count =
    variations(chain.map((values) => signBig(values[0]))) -
    variations(chain.map((values) => signBig(values[values.length - 1])));
  if (count === 0) return { roots: 'none' };
  if (count > 1) return { roots: 'many' };

  const exponents: number[] = [];
  const coefficients: bigint[] = [];
  squareFree.forEach((value, exponent) => {
    if (value === ZERO) return;
    exponents.push(exponent);
    coefficients.push(value);
  });
  const simple = new SparsePolynomial(exponents, coefficients, limits.fractionBits);
  return { roots: 'one', located: locateSingle(simple, one) };
}

/** Sign changes, zeros skipped. */
function variations(signs: Sign[]): number {
  const nonzero = signs.filter((sign) => sign !== 0);
  return nonzero.filter((sign, i) => i > 0 && sign !== nonzero[i - 1]).length;
}

/** Returns the integer, or stops the count when it outgrows the limit. */
type Exact = (value: bigint) => bigint;

const derivative = (values: bigint[], exact: Exact) =>
  values.slice(1).map((value, i) => exact(value * BigInt(i + 1)));

/** Divided by the (positive) common divisor of its coefficients, so signs are kept. */
function primitive(values: bigint[]): bigint[] {
  let content = ZERO;
  for (const value of values) {
    let a = absBig(value);
    while (a !== ZERO) [content, a] = [a, content % a];
  }
  return content > ONE ? values.map((value) => value / content) : values;
}

/** a mod b times a POSITIVE constant: the signs of a Sturm sequence survive. */
function pseudoRemainder(a: bigint[], b: bigint[], exact: Exact): bigint[] {
  const lead = b[b.length - 1];
  let rest = a;
  while (rest.length >= b.length) {
    const offset = rest.length - b.length;
    const factor = lead > ZERO ? rest[rest.length - 1] : -rest[rest.length - 1];
    rest = rest.map((value, i) => {
      const scaled = exact(value * absBig(lead));
      return i >= offset ? exact(scaled - exact(factor * b[i - offset])) : scaled;
    });
    while (rest.length > 0 && rest[rest.length - 1] === ZERO) rest = rest.slice(0, -1);
  }
  return rest;
}

/** a / b when b is primitive and divides a: the quotient has integer coefficients (Gauss). */
function exactQuotient(a: bigint[], b: bigint[], exact: Exact): bigint[] {
  const quotient: bigint[] = new Array(a.length - b.length + 1).fill(ZERO);
  const rest = [...a];
  for (let k = quotient.length - 1; k >= 0; k -= 1) {
    quotient[k] = rest[k + b.length - 1] / b[b.length - 1];
    b.forEach((value, i) => {
      rest[k + i] = exact(rest[k + i] - exact(quotient[k] * value));
    });
  }
  return quotient;
}

/** Where to split, in sixteenths: the middle, or beside it when the middle is too close to a root to have a sign. */
const SPLITS = [8, 7, 9, 6, 10].map(BigInt);
/** Binary64 is enough for wider boxes; narrower ones are retried in fixed point before splitting again. */
const FLOAT_BOX_BITS = BigInt(20);

/**
 * Subdivision for high degrees (§ 3 step 4). A box is settled when P cannot vanish on it, or when P′ cannot: then
 * the signs at its ends say whether it holds one root or none. Split points always have a certified nonzero sign,
 * so no root sits on a shared end; the root at 1 is counted once, exactly, before starting.
 */
function countBySubdivision(polynomial: SparsePolynomial, one: bigint, budget: Budget): Count {
  interface Box extends Bracket {
    side: 'below' | 'above';
    depth: number;
  }
  /** Two nonzero opposite signs: at least one root inside, whatever happens later. */
  const holdsRoot = (box: Box) => box.lo.sign(budget) * box.hi.sign(budget) === -1;

  const narrow = one >> FLOAT_BOX_BITS;
  const rootAtOne = polynomial.signAtOne() === 0;
  // First in, first out: one stubborn box must not hide a second root elsewhere.
  const queue: Box[] = [
    { ...wholeSide(polynomial, one), side: 'below', depth: 0 },
    { ...wholeSide(polynomial.reversed(), one), side: 'above', depth: 0 },
  ];
  let certified = (rootAtOne ? 1 : 0) + queue.filter(holdsRoot).length;
  let found: Located | null = rootAtOne ? { at: 'one' } : null;

  for (let next = 0; next < queue.length; next += 1) {
    if (certified > 1) return { roots: 'many' };
    const box = queue[next];
    budget.charge(polynomial.size);

    let verdict = settle(box.lo.float(), box.hi.float());
    if (verdict === 'open' && clearsZero(box)) verdict = 'empty';
    if (verdict === 'open' && box.hi.x - box.lo.x <= narrow) {
      budget.charge(polynomial.size);
      verdict = settle(box.lo.fixed(), box.hi.fixed());
    }
    if (verdict === 'empty') continue;
    if (verdict === 'monotone') {
      if (holdsRoot(box)) found = { at: box.side, bracket: box };
      continue;
    }

    if (box.depth >= budget.limits.depth) throw new LimitReached();
    const middle = splitPoint(box, budget);
    const halves: Box[] = [
      { ...box, hi: middle, depth: box.depth + 1 },
      { ...box, lo: middle, loSign: middle.sign(budget), depth: box.depth + 1 },
    ];
    certified += halves.filter(holdsRoot).length - (holdsRoot(box) ? 1 : 0);
    queue.push(...halves);
  }
  if (certified > 1) return { roots: 'many' };
  return found ? { roots: 'one', located: found } : { roots: 'none' };
}

function settle(
  lo: Sums<number> | Sums<bigint> | null,
  hi: Sums<number> | Sums<bigint> | null,
): 'empty' | 'monotone' | 'open' {
  if (!lo || !hi) return 'open';
  if (lo.posLo > hi.negHi || lo.negLo > hi.posHi) return 'empty';
  if (lo.slopePosLo > hi.slopeNegHi || lo.slopeNegLo > hi.slopePosHi) return 'monotone';
  return 'open';
}

/**
 * A sharper «no zero here» for flows whose signs alternate, where positives at one end against negatives at the
 * other says little: from either end, P moves by at most ln(hi/lo) ≤ (hi−lo)/lo times the bounds of x·P′ on the box.
 */
function clearsZero(box: Bracket): boolean {
  const lo = box.lo.float();
  const hi = box.hi.float();
  if (!lo || !hi || box.lo.x === ZERO) return false;
  const span = Number(box.hi.x - box.lo.x) / Number(box.lo.x);
  const slopeMin = lo.slopePosLo - hi.slopeNegHi;
  const slopeMax = hi.slopePosHi - lo.slopeNegLo;
  // The few operations below, each off by one rounding of terms no larger than these.
  const margin = 2 ** -48 * (hi.posHi + hi.negHi + span * (hi.slopePosHi + hi.slopeNegHi));
  // On an open box slopeMin ≤ 0 ≤ slopeMax.
  return (
    lo.posLo - lo.negHi + span * slopeMin > margin ||
    hi.posLo - hi.negHi - span * slopeMax > margin ||
    lo.negLo - lo.posHi - span * slopeMax > margin ||
    hi.negLo - hi.posHi + span * slopeMin > margin
  );
}

function splitPoint(box: Bracket, budget: Budget): Point {
  const width = box.hi.x - box.lo.x;
  for (const [attempt, sixteenths] of SPLITS.entries()) {
    const x = box.lo.x + ((width * sixteenths) >> BigInt(4));
    if (x <= box.lo.x || x >= box.hi.x) break;
    // The first point belongs to the visit of the box; another one is extra work.
    if (attempt > 0) budget.charge(box.lo.polynomial.size);
    const point = new Point(box.lo.polynomial, x);
    if (point.sign(budget) !== 0) return point;
  }
  throw new LimitReached();
}

// ---------------------------------------------------------------------------------------------------------
// Refinement and conversion
// ---------------------------------------------------------------------------------------------------------

/** The exponent that turns x into a factor: H/g for the period, 730/g for the year. */
interface Exponent {
  numerator: bigint;
  denominator: bigint;
}

/**
 * Narrow a bracket until ln(factor) is known within 2^−100. Newton only CHOOSES where to look; the bracket moves
 * only on a certified sign, and falls back to bisection whenever two looks have not halved it.
 */
function refine(bracket: Bracket, { numerator, denominator }: Exponent, budget: Budget): Bracket {
  const { polynomial } = bracket.lo;
  let { lo, hi } = bracket;
  const { loSign } = bracket;
  const isNarrow = () => ((hi.x - lo.x) * numerator) << BigInt(LOG_WIDTH_BITS) <= lo.x * denominator;
  /** A step a quarter of the final width around x. */
  const nudgeAt = (x: bigint) => (x * denominator) / (numerator << BigInt(LOG_WIDTH_BITS + 2)) + ONE;

  const look = (x: bigint): Point => {
    budget.charge(polynomial.size);
    const point = new Point(polynomial, x);
    const sign = point.sign(budget);
    if (sign === loSign) lo = point;
    else if (sign !== 0) hi = point;
    return point;
  };

  let guess: bigint | null = null;
  let slowLooks = 0;
  while (!isNarrow()) {
    const width = hi.x - lo.x;
    if (width <= ONE) throw new LimitReached();
    let x = lo.x + (width >> ONE);
    if (guess !== null && slowLooks < 2 && guess > lo.x && guess < hi.x) {
      x = guess;
    } else {
      slowLooks = 0;
    }
    // While the bracket is wide 53 bits say as much as 256, and cost a fraction.
    if (width > x >> BigInt(40)) {
      const rounded = BigInt(Number(x));
      if (rounded > lo.x && rounded < hi.x) x = rounded;
    }

    const point = look(x);
    if (point.sign(budget) === 0) {
      // Too close to the root to have a sign: close in from both sides.
      const nudge = nudgeAt(x);
      const before = lo.x;
      const beyond = hi.x;
      if (x - nudge > before) look(x - nudge);
      if (x + nudge < beyond) look(x + nudge);
      if (!isNarrow()) throw new LimitReached();
      break;
    }

    const step = point.newtonStep();
    if (step === null) {
      guess = null;
    } else {
      // Aim a little past the estimate, so that the next look lands on the other side and closes the bracket.
      const past = (absBig(step) >> BigInt(10)) + nudgeAt(x);
      guess = point === lo ? x - step + past : x - step - past;
    }
    slowLooks = (hi.x - lo.x) * TWO > width ? slowLooks + 1 : 0;
  }
  return { lo, hi, loSign };
}

/** Working precision of the logarithm and the exponential, independent of the isolation limits. */
const WORK_BITS = 256;
const WORK_SHIFT = BigInt(WORK_BITS);
const WORK_ONE = ONE << WORK_SHIFT;
/**
 * Both series take fewer than 200 truncated operations, each off by at most one unit, and the logarithm adds up to
 * 256 times the error of ln 2: under 2^17 units in all. 2^30 is a wide margin and still only 2^−226.
 */
const SERIES_ERROR = ONE << BigInt(30);

/** 2·atanh(z) = ln((1+z)/(1−z)), for |z| ≤ 1/3. */
function twiceAtanh(z: bigint): bigint {
  const square = (z * z) >> WORK_SHIFT;
  let term = z;
  let sum = ZERO;
  for (let k = 1; absBig(term) > ONE; k += 2) {
    sum += term / BigInt(k);
    term = (term * square) / WORK_ONE;
  }
  return sum * TWO;
}

const LN2 = twiceAtanh(WORK_ONE / BigInt(3));

/** ln of a positive fixed-point number, within SERIES_ERROR. */
function lnFixed(x: bigint): bigint {
  const exponent = x.toString(2).length - WORK_BITS;
  const mantissa = exponent >= 0 ? x >> BigInt(exponent) : x << BigInt(-exponent);
  // mantissa in [½,1).
  return twiceAtanh(((mantissa - WORK_ONE) << WORK_SHIFT) / (mantissa + WORK_ONE)) + BigInt(exponent) * LN2;
}

/** exp(log) − 1 as a double. The subtraction happens in 256 bits, so a tiny return keeps its digits. */
function returnFromLog(log: bigint): number {
  const twos = Number((log + (LN2 >> ONE)) / LN2) - (log + (LN2 >> ONE) < ZERO ? 1 : 0);
  if (twos > 1100) return Infinity;
  if (twos < -WORK_BITS) return -1;
  const rest = log - BigInt(twos) * LN2;
  let term = WORK_ONE;
  let sum = ZERO;
  for (let k = 1; term !== ZERO; k += 1) {
    sum += term;
    term = (term * rest) / (WORK_ONE * BigInt(k));
  }
  const factor = twos >= 0 ? sum << BigInt(twos) : sum >> BigInt(-twos);
  const value = factor - WORK_ONE;
  // Past 2^600 the fraction is far below the last digit, and Number(value) itself would overflow.
  return absBig(value) >> BigInt(WORK_BITS + 600) > ZERO
    ? Number(value >> WORK_SHIFT)
    : Number(value) / 2 ** WORK_BITS;
}

/** The return x^exponent − 1, or null when the bracket or binary64 cannot hold it to the contract (§ 3 step 6). */
function convert(located: Located & { at: 'below' | 'above' }, { numerator, denominator }: Exponent, bits: number): number | null {
  const toWork = (x: bigint) => (x << WORK_SHIFT) >> BigInt(bits);
  const { lo, hi } = located.bracket;
  let logLo = lnFixed(toWork(lo.x)) - SERIES_ERROR;
  let logHi = lnFixed(toWork(hi.x)) + SERIES_ERROR;
  // Above 1 the bracket holds 1/x.
  if (located.at === 'above') [logLo, logHi] = [-logHi, -logLo];
  // The extra units cover the division, which truncates, and the exponential's own error.
  logLo = (logLo * numerator) / denominator - SERIES_ERROR;
  logHi = (logHi * numerator) / denominator + SERIES_ERROR;

  // f·|e^t − 1| ≤ 1e−12·f for |t| ≤ half of it.
  if (Number(logHi - logLo) / 2 ** WORK_BITS > FACTOR_TOLERANCE / 2) return null;
  const value = returnFromLog((logLo + logHi) / TWO);
  if (!Number.isFinite(value) || value <= -1) return null;
  const tolerance = RETURN_TOLERANCE * Math.max(1, Math.abs(value));
  const inside = [logLo, logHi].every((log) => Math.abs(returnFromLog(log) - value) <= tolerance);
  return inside ? value : null;
}

/**
 * |Σ Cᵢ f^(−dᵢ/L)| ≤ 1e−10 · Σ|Cᵢ f^(−dᵢ/L)| at the internal estimate. Both sides carry the same power of f, so
 * the ratio is the one of the original polynomial at the matching x, for the period and for the year alike; no
 * factor is rebuilt from a rounded return.
 *
 * § 3 step 6 asks to refine further when this fails. With the ordinary limits it cannot fail, so there is no such
 * loop (REN17A-R02). `refine` leaves |ln(x/ξ)| ≤ 2^−100·g/H around a root ξ of P, and the annual pass only narrows
 * that bracket. Since d(x^e)/d(ln x) = e·x^e and e ≤ H/g, |P(x)| ≤ 2^−100·Σ|Cᵢ|x^eᵢ to first order, against the
 * 2^−33 allowed. The fixed point adds at most Σ|Cᵢ|eᵢ·2^−256 ≤ 2^(32+53+17−256) = 2^−154 (array length, safe cents,
 * tick limit) over a denominator of at least one cent, the constant term. With fewer `fractionBits` that second
 * part can dominate; narrowing the bracket would not reduce it, and the answer is `unresolved`.
 */
function residualHolds(original: SparsePolynomial, located: Located & { at: 'below' | 'above' }, budget: Budget): boolean {
  budget.charge(original.size);
  const { lo, hi } = located.bracket;
  const polynomial = located.at === 'below' ? original : original.reversed();
  const sums = polynomial.fixed((lo.x + hi.x) >> ONE);
  const above = sums.posHi - sums.negLo;
  const below = sums.negHi - sums.posLo;
  return (above > below ? above : below) * RESIDUAL_INVERSE <= sums.posLo + sums.negLo;
}

// ---------------------------------------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------------------------------------

/** Dates to a common grid: offsets grouped to the half day, exact zeros dropped. Null when something is invalid. */
function netByHalfDay({ durationDays, flows }: DatedXirrInput): Map<number, bigint> | null {
  if (!Number.isSafeInteger(durationDays * 2) || durationDays < 0) return null;
  const net = new Map<number, bigint>();
  for (const { offsetDays, amountCents } of flows) {
    if (!Number.isSafeInteger(amountCents) || !Number.isSafeInteger(offsetDays * 2)) return null;
    if (offsetDays < 0 || offsetDays > durationDays) return null;
    const tick = offsetDays * 2;
    net.set(tick, (net.get(tick) ?? ZERO) + BigInt(amountCents));
  }
  for (const [tick, cents] of net) if (cents === ZERO) net.delete(tick);
  return net;
}

function greatestCommonDivisor(a: number, b: number): number {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

/**
 * Solve for the one constant growth factor behind `flows`. See the head of the file for what each status proves.
 * The input is not modified.
 */
export function solveDatedXirr(input: DatedXirrInput): DatedXirrResult {
  return solveDatedXirrWithin(input, DATED_XIRR_LIMITS);
}

/** `solveDatedXirr` with explicit limits, for the tests and the benchmark: `work` receives what was consumed. */
export function solveDatedXirrWithin(
  input: DatedXirrInput,
  limits: DatedXirrLimits,
  work: DatedXirrWork = { visits: 0, termPairs: 0 },
): DatedXirrResult {
  const net = netByHalfDay(input);
  if (!net) return { status: 'invalidInput' };
  if (input.flows.length === 0 || input.durationDays === 0) return { status: 'insufficientDates' };
  if (net.size === 0) return { status: 'indeterminate' };

  // Latest first: the exponent of a leg is its distance from the last one.
  const legs = [...net].sort(([a], [b]) => b - a);
  const coefficients = legs.map(([, cents]) => cents);
  const signChanges = variations(coefficients.map(signBig));
  if (signChanges === 0) return { status: 'noRoot' };

  const ticks = input.durationDays * 2;
  if (legs.length > limits.offsets || ticks > limits.ticks) return { status: 'unresolved' };

  const last = legs[0][0];
  const step = legs.reduce((divisor, [tick]) => greatestCommonDivisor(divisor, last - tick), 0);
  const polynomial = new SparsePolynomial(
    legs.map(([tick]) => (last - tick) / step),
    coefficients,
    limits.fractionBits,
  );
  const one = ONE << BigInt(limits.fractionBits);
  const budget = new Budget(limits, work);

  try {
    let count: Count;
    if (signChanges === 1) count = { roots: 'one', located: locateSingle(polynomial, one) };
    else if (polynomial.degree <= STURM_MAX_DEGREE) count = countBySturm(polynomial, one, limits);
    else count = countBySubdivision(polynomial, one, budget);

    if (count.roots === 'none') return { status: 'noRoot' };
    if (count.roots === 'many') return { status: 'multiple' };
    return measure(polynomial, count.located, ticks, step, input.includeAnnual, budget);
  } catch (error) {
    if (error instanceof LimitReached) return { status: 'unresolved' };
    throw error;
  }
}

/** The period return first; whatever fails afterwards costs only the annual one. */
function measure(
  polynomial: SparsePolynomial,
  located: Located,
  ticks: number,
  step: number,
  includeAnnual: boolean,
  budget: Budget,
): DatedXirrResult {
  if (located.at === 'one') {
    return {
      status: 'unique',
      periodReturn: 0,
      annual: includeAnnual ? { status: 'available', value: 0 } : { status: 'omitted' },
    };
  }

  let current = located;
  const certifiedReturn = (halfDays: number): number | null => {
    const exponent = { numerator: BigInt(halfDays), denominator: BigInt(step) };
    current = { at: current.at, bracket: refine(current.bracket, exponent, budget) };
    if (!residualHolds(polynomial, current, budget)) return null;
    return convert(current, exponent, budget.limits.fractionBits);
  };

  const periodReturn = certifiedReturn(ticks);
  if (periodReturn === null) return { status: 'unresolved' };
  if (!includeAnnual) return { status: 'unique', periodReturn, annual: { status: 'omitted' } };

  let annualReturn: number | null = null;
  try {
    annualReturn = certifiedReturn(730);
  } catch (error) {
    if (!(error instanceof LimitReached)) throw error;
  }
  return {
    status: 'unique',
    periodReturn,
    annual: annualReturn === null ? { status: 'unresolved' } : { status: 'available', value: annualReturn },
  };
}
