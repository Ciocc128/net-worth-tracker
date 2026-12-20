/**
 * The checks of a payslip (Q10 and Q11 since DB1) (doc/buste-paga/README.md § 7). Tolerance ±0,02 € except where noted; everything runs on
 * whole cents (D-BP10). Q1–Q5 are errors (the payslip can be saved only after an explicit «Salva comunque»), Q6–Q9 warnings.
 * `equityPlanTaxable` (923D) stays OUT of Q9: the month's taxable row does not include it, the year-to-date row does
 * (BP1's finding on the real payslips, doc § 13 «Esito BP1»). Q9 also takes off an employee fund contribution withheld on
 * a line (`pensionFund`/`healthFund` in the deduction column, e.g. 4CD6): the real April payslip needs it.
 */
import type { CheckId, CheckResult, PayslipData } from '@/types/payslip';
import { PAYSLIP_CATEGORIES } from './categories';
import { toCents } from './italianNumber';
import { resolveTaxYear } from './tax/params';
import { checkMessages, MONTH_NAMES, type CheckFacts } from './payslipNarrative';

const TOL = 2; // cents
const Q9_TOL = 100; // cents, ±1 €

/** § 7 Q7: the range of the payslip's year (`checks.inpsRateRange`, § 9.1), unless the caller passes one. */
export function inpsRateRangeFor(period: string): [number, number] {
  return resolveTaxYear(Number(period.slice(0, 4))).params.checks.inpsRateRange;
}

export interface RunChecksOptions {
  /** A manual entry has no lines: Q1–Q3 cannot be verified. */
  manual?: boolean;
  inpsRateRange?: [number, number];
}

const near = (a: number, b: number, tol = TOL) => Math.abs(a - b) <= tol;
const cents = (n: number | undefined) => toCents(n ?? 0);
const SEVERITY: Record<CheckId, 'error' | 'warning'> = {
  Q1: 'error',
  Q2: 'error',
  Q3: 'error',
  Q4: 'error',
  Q5: 'error',
  Q6: 'warning',
  Q7: 'warning',
  Q8: 'warning',
  Q9: 'warning',
  Q10: 'error',
  Q11: 'warning',
};

function result(id: CheckId, ok: boolean, facts: CheckFacts = {}, unverifiable = false): CheckResult {
  const m = checkMessages[id];
  const r: CheckResult = {
    id,
    severity: SEVERITY[id],
    ok: ok || unverifiable,
    message: unverifiable ? m.unverifiable() : ok ? m.ok(facts) : m.fail(facts),
  };
  if (!unverifiable && facts.expected !== undefined) r.expected = facts.expected / 100;
  if (!unverifiable && facts.actual !== undefined) r.actual = facts.actual / 100;
  return r;
}
const unverifiable = (id: CheckId) => result(id, true, {}, true);

function sumLines(d: PayslipData, column: 'earning' | 'deduction'): number {
  return d.lines.filter((l) => l.column === column && l.amount !== undefined).reduce((s, l) => s + cents(l.amount), 0);
}

const monthIndex = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return y * 12 + (m - 1);
};

/** `previous` is the last saved payslip of the same employer before `current`'s period. */
export function runChecks(current: PayslipData, previous?: PayslipData, options: RunChecksOptions = {}): CheckResult[] {
  const out: CheckResult[] = [];
  const hasLines = current.lines.length > 0 && !options.manual;
  const t = current.totals;

  // Q1 — lines in the earnings column = linesTotals.earnings = totals.earnings
  if (!hasLines) out.push(unverifiable('Q1'));
  else {
    const lines = sumLines(current, 'earning');
    const ok = near(lines, cents(current.linesTotals.earnings)) && near(lines, cents(t.earnings));
    out.push(result('Q1', ok, { expected: cents(t.earnings), actual: lines }));
  }

  // Q2 — deduction lines + INPS + funds + fiscal = totals.deductions
  if (!hasLines) out.push(unverifiable('Q2'));
  else {
    const sum = sumLines(current, 'deduction') + cents(t.socialSecurity) + cents(t.fundsAndHealth) + cents(t.fiscal);
    out.push(result('Q2', near(sum, cents(t.deductions)), { expected: cents(t.deductions), actual: sum }));
  }

  // Q3 — earnings − deductions = net pay − net incapacity
  if (options.manual) out.push(unverifiable('Q3'));
  else {
    const left = cents(t.earnings) - cents(t.deductions);
    const right = cents(t.netPay) - cents(t.netIncapacity);
    out.push(result('Q3', near(left, right), { expected: right, actual: left }));
  }

  // Q4 — gross tax − deductions = net tax (the month's row)
  const fm = current.fiscal.M;
  if (!fm) out.push(unverifiable('Q4'));
  else {
    const diff = cents(fm.grossTax) - cents(fm.totalDeductions);
    out.push(result('Q4', near(diff, cents(fm.netTax)), { expected: cents(fm.netTax), actual: diff }));
  }

  // Q5 — total deductions = employment + spouse + children + charges
  const dm = current.deductions.M;
  if (!fm || !dm) out.push(unverifiable('Q5'));
  else {
    const sum = cents(dm.employment) + cents(dm.spouse) + cents(dm.children) + cents(dm.charges);
    out.push(result('Q5', near(sum, cents(fm.totalDeductions)), { expected: cents(fm.totalDeductions), actual: sum }));
  }

  out.push(checkCumulative(current, previous));

  // Q7 — INPS rate
  const im = current.inps.M;
  const [lo, hi] = options.inpsRateRange ?? inpsRateRangeFor(current.period);
  if (!im || im.taxable <= 0) out.push(unverifiable('Q7'));
  else {
    const rate = im.contributions / im.taxable;
    out.push(result('Q7', rate >= lo - 1e-9 && rate <= hi + 1e-9, { percent: rate * 100, range: [lo, hi] }));
  }

  // Q8 — consecutive periods
  if (!previous) out.push(unverifiable('Q8'));
  else {
    const gap = monthIndex(current.period) - monthIndex(previous.period);
    if (gap <= 1) out.push(result('Q8', true));
    else {
      const missing: string[] = [];
      for (let i = monthIndex(previous.period) + 1; i < monthIndex(current.period); i++) {
        missing.push(`${MONTH_NAMES[i % 12]} ${Math.floor(i / 12)}`);
      }
      out.push(result('Q8', false, { missing }));
    }
  }

  // Q9 — the month's taxable = taxable earnings − INPS − health fund (employee) + taxable figurative lines
  if (!fm || !hasLines) out.push(unverifiable('Q9'));
  else {
    let taxable = 0;
    for (const l of current.lines) {
      if (l.amount === undefined || !l.column) continue;
      if (l.column === 'deduction') {
        // a withheld line whose category reduces the taxable (a fund contribution such as 4CD6, the plan's December recalculation 9R62)
        if (PAYSLIP_CATEGORIES[l.category].reducesTaxable) taxable -= cents(l.amount);
        continue;
      }
      if (l.category === 'equityPlanTaxable') continue; // only the year-to-date row carries it
      if (PAYSLIP_CATEGORIES[l.category].taxable) taxable += cents(l.amount);
    }
    taxable -= cents(im?.contributions) + cents(current.healthFund?.employee);
    out.push(result('Q9', near(taxable, cents(fm.taxable), Q9_TOL), { expected: cents(fm.taxable), actual: taxable }));
  }

  // Q10 — the month's fiscal total = net tax of row M + net tax of the conguaglio row C (0 when there is none) + the surtaxes
  if (!fm || options.manual) out.push(unverifiable('Q10'));
  else {
    const s = current.surtaxes.M;
    const surtaxes = cents(s?.regionalPrev) + cents(s?.regionalCurr) + cents(s?.municipalPrev) + cents(s?.municipalCurr) + cents(s?.municipalAdvance);
    const sum = cents(fm.netTax) + cents(current.fiscal.C?.netTax) + surtaxes;
    out.push(result('Q10', near(sum, cents(t.fiscal)), { expected: cents(t.fiscal), actual: sum }));
  }

  // Q11 — the header's component rows add up to the monthly salary
  const comps = current.salaryComponents;
  if (!comps?.length || current.monthlySalary === undefined) out.push(unverifiable('Q11'));
  else {
    const sum = comps.reduce((n, c) => n + cents(c.amount), 0);
    out.push(result('Q11', near(sum, cents(current.monthlySalary)), { expected: cents(current.monthlySalary), actual: sum }));
  }
  return out;
}

/** Q6 — year-to-date row = the previous payslip's year-to-date + this month (+ the equity plan's two adjustments). */
function checkCumulative(current: PayslipData, previous?: PayslipData): CheckResult {
  const prev = previous && previous.period.slice(0, 4) === current.period.slice(0, 4) ? previous : undefined;
  const planTaxable = current.lines
    .filter((l) => l.category === 'equityPlanTaxable' && l.amount !== undefined)
    .reduce((s, l) => s + cents(l.amount), 0);
  const planTax = current.lines
    .filter((l) => l.category === 'equityPlanTax' && l.amount !== undefined)
    .reduce((s, l) => s + cents(l.amount), 0);
  const specs: { label: string; m?: number; a?: number; pa?: number; extra: number }[] = [
    { label: 'imponibile IRPEF', m: current.fiscal.M?.taxable, a: current.fiscal.A?.taxable, pa: prev?.fiscal.A?.taxable, extra: planTaxable },
    { label: 'IRPEF lorda', m: current.fiscal.M?.grossTax, a: current.fiscal.A?.grossTax, pa: prev?.fiscal.A?.grossTax, extra: planTax },
    { label: 'detrazioni', m: current.fiscal.M?.totalDeductions, a: current.fiscal.A?.totalDeductions, pa: prev?.fiscal.A?.totalDeductions, extra: 0 },
    { label: 'contributi INPS', m: current.inps.M?.contributions, a: current.inps.A?.contributions, pa: prev?.inps.A?.contributions, extra: 0 },
    { label: 'giorni', m: current.deductions.M?.days, a: current.deductions.A?.days, pa: prev?.deductions.A?.days, extra: 0 },
  ];
  const failing: string[] = [];
  let first: { expected: number; actual: number } | undefined;
  let verified = 0;
  for (const s of specs) {
    if (s.m === undefined || s.a === undefined) continue;
    // A previous payslip without its year-to-date row cannot be compared; none at all = first month, A = M.
    if (prev && s.pa === undefined) continue;
    verified++;
    const expected = cents(s.pa) + cents(s.m) + s.extra;
    const actual = cents(s.a);
    if (!near(actual, expected)) {
      failing.push(s.label);
      first ??= { expected, actual };
    }
  }
  if (verified === 0) return unverifiable('Q6');
  return result('Q6', failing.length === 0, { fields: failing, ...first });
}

