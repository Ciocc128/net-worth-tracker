/**
 * The tax engine of the payslips (doc/buste-paga/README.md § 9, criteria E1–E8 of § 12, BP4's acceptance).
 * Figures are invented and round (WORKFLOW.md rule 7); every reference value is worked out by hand in the comment
 * above its assertion (rule 9), from the 2026 parameters of § 4.
 */
import { describe, expect, it } from 'vitest';
import type { PayslipLine, ResidenceYear, TaxYearParams } from '@/types/payslip';
import { inpsRateRangeFor } from '@/lib/payslips/checks';
import { TAX_YEAR_2026 } from '@/lib/payslips/tax/years/2026';
import { daysInYear, resolveTaxYear } from '@/lib/payslips/tax/params';
import {
  employmentDeductionRaw,
  furtherDeductionAnnualRaw,
  grossTax,
  netTaxDue,
  round2,
  trunc4,
} from '@/lib/payslips/tax/formulas';
import { impliedIncome, invertEmployment } from '@/lib/payslips/tax/impliedIncome';
import {
  monthsWorkedInYear,
  ordinaryMonthTaxable,
  projectAnnualIncome,
  type IncomeProjection,
  type TaxPayslip,
} from '@/lib/payslips/tax/projection';
import { decemberComparison, estimateSettlement } from '@/lib/payslips/tax/settlement';
import { breakdownSettlement } from '@/lib/payslips/tax/settlementBreakdown';
import { toCents } from '@/lib/payslips/italianNumber';
import { estimateSurtaxes, resolveResidence, splitInstallments } from '@/lib/payslips/tax/surtaxes';
import { keptPer100, marginalCurve, marginalJumps } from '@/lib/payslips/tax/marginalRate';
import { describeJump, formatJump, healthRateOf } from '@/lib/payslips/summary/fiscalYear';

const P = TAX_YEAR_2026;

// ── fixtures ──────────────────────────────────────────────────────────────────────────────────────────────────────

function line(code: string, category: PayslipLine['category'], amount: number, column: PayslipLine['column'], oneOff = false): PayslipLine {
  return { code, description: code, category, amount, column, oneOff };
}

interface SlipInput {
  period: string;
  employerId?: string;
  sequence?: number;
  monthlySalary?: number;
  hireDate?: string;
  M?: { taxable: number; grossTax?: number; netTax?: number; employment?: number; days?: number };
  A?: { taxable?: number; grossTax?: number; netTax?: number; employment?: number; days?: number };
  inps?: { taxable: number; contributions: number };
  lines?: PayslipLine[];
  fundsAndHealth?: number;
}

function slip(i: SlipInput): TaxPayslip {
  const M = i.M ?? { taxable: 0 };
  const A = i.A;
  return {
    period: i.period,
    employerId: i.employerId ?? 'emp-a',
    sequence: i.sequence ?? 1,
    monthlySalary: i.monthlySalary,
    hireDate: i.hireDate,
    lines: i.lines ?? [],
    linesTotals: { deductions: 0, earnings: 0 },
    inps: i.inps ? { M: i.inps } : {},
    fiscal: {
      M: { taxable: M.taxable, grossTax: M.grossTax ?? 0, totalDeductions: M.employment ?? 0, netTax: M.netTax ?? 0 },
      ...(A
        ? {
            A: {
              taxable: A.taxable ?? 0,
              grossTax: A.grossTax ?? 0,
              totalDeductions: A.employment ?? 0,
              netTax: A.netTax ?? 0,
            },
          }
        : {}),
    },
    surtaxes: {},
    deductions: {
      M: { days: M.days ?? 30, employment: M.employment ?? 0 },
      ...(A ? { A: { days: A.days ?? 0, employment: A.employment ?? 0 } } : {}),
    },
    totals: {
      socialSecurity: 0,
      fundsAndHealth: i.fundsAndHealth ?? 0,
      fiscal: 0,
      deductions: 0,
      earnings: 0,
      netPay: 0,
      netIncapacity: 0,
    },
  };
}

function projection(over: Partial<IncomeProjection>): IncomeProjection {
  return {
    year: 2026,
    employerId: 'emp-a',
    lastPeriod: '2026-11',
    R: 30000,
    progressive: 0,
    ordinary: 0,
    window: ['2026-11'],
    remaining: 1,
    monthsWorked: 10,
    inpsRate: 0.0919,
    healthRate: 0,
    monthlySalary: 2500,
    thirteenthBase: 2500,
    thirteenthGross: 0,
    thirteenthNet: 0,
    expectedTaxable: 0,
    expectedDecemberNet: 0,
    expectedDecember: [],
    daysWorked: 306,
    lastMonthDays: 30,
    remainingDays: 31,
    lowIncome: false,
    ...over,
  };
}

/** Invented residence of E7: one regional rate 1,50%, municipal 0,80% with a 10.000 € exemption threshold. */
const RESIDENCE: ResidenceYear = {
  region: 'Regione di prova',
  municipality: 'Comune di prova',
  regionalBrackets: [{ upTo: null, rate: 1.5 }],
  municipalRate: 0.8,
  municipalExemptionThreshold: 10000,
};
/** The same, as the engine reads it: a residence saved before BP14 (the bare manual shape) is read as manual. */
const RES = resolveResidence(RESIDENCE, 2026)!;

// ── parameters ────────────────────────────────────────────────────────────────────────────────────────────────────

describe('tax parameters (§ 9.1)', () => {
  it('every numeric field of 2026 has its source', () => {
    const missing: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (Array.isArray(v)) {
        if (!P.sources[path]) missing.push(path);
        return;
      }
      if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
        return;
      }
      if ((typeof v === 'number' || typeof v === 'boolean') && !P.sources[path]) missing.push(path);
    };
    const numbers: Record<string, unknown> = { ...P };
    for (const k of ['year', 'formulaSet', 'verifiedOn', 'sources']) delete numbers[k];
    walk(numbers, '');
    expect(missing).toEqual([]);
  });

  it('a year without its file uses the latest one and says so', () => {
    const r = resolveTaxYear(2027);
    expect(r.params.year).toBe(2026);
    expect(r.fallbackFrom).toBe(2026);
    expect(resolveTaxYear(2026).fallbackFrom).toBeUndefined();
  });

  it("a user's correction changes E2: second bracket at 35%", () => {
    // 28.000 × 23% + (36.000 − 28.000) × 35% = 6.440 + 2.800 = 9.240,00
    const { params } = resolveTaxYear(2026, {
      irpefBrackets: [
        { upTo: 28000, rate: 23 },
        { upTo: 50000, rate: 35 },
        { upTo: null, rate: 43 },
      ],
    });
    expect(grossTax(36000, params)).toBe(9240);
    // a nested correction merges field by field: the rest of `employment` stays
    const nested = resolveTaxYear(2026, { employment: { bonus: { amount: 70 } } }).params;
    expect(nested.employment.bonus).toEqual({ amount: 70, from: 25000, to: 35000 });
    expect(nested.employment.base15k).toBe(1955);
    expect(TAX_YEAR_2026.employment.bonus.amount).toBe(65);
  });

  it('the Q7 range is the year parameter', () => {
    expect(inpsRateRangeFor('2026-05')).toEqual([0.09, 0.095]);
  });

  it('2026 has 365 days, 2028 has 366', () => {
    expect(daysInYear(2026)).toBe(365);
    expect(daysInYear(2028)).toBe(366);
  });
});

// ── formulas ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('formulas (§ 9.2)', () => {
  it('E1 — R = 30.000 €, 306 days', () => {
    // gross: 28.000 × 23% + 2.000 × 33% = 6.440 + 660 = 7.100,00
    // art. 13: (50.000 − 30.000)/22.000 = 0,909090… → 0,9090; 1.910 × 0,9090 = 1.736,19; × 306/365 = 1.455,548…;
    //          + 65 WHOLE (§ 21.5 R6: the December payslip does not prorate it) = 1.520,55 (before DB2: 1.510,04)
    // further: 1.000 × 306/365 = 838,36
    // net: 7.100,00 − 1.520,55 − 838,36 = 4.741,09
    expect(netTaxDue(30000, 306, P)).toEqual({ grossTax: 7100, employment: 1520.55, further: 838.36, net: 4741.09 });
  });

  it('E2 — R = 36.000 €, whole year', () => {
    // gross: 6.440 + 8.000 × 33% = 9.080,00
    // art. 13: 14.000/22.000 = 0,636363… → 0,6363 × 1.910 = 1.215,33 (no +65: R > 35.000)
    // further: 1.000 × 4.000/8.000 = 500,00; net 9.080 − 1.215,33 − 500 = 7.364,67
    expect(netTaxDue(36000, 365, P)).toEqual({ grossTax: 9080, employment: 1215.33, further: 500, net: 7364.67 });
  });

  it('truncates the art. 13 ratio to four decimals', () => {
    expect(trunc4(0.909090909)).toBe(0.909);
    expect(trunc4(0.5)).toBe(0.5);
  });

  it('the floor applies only up to 15.000 €', () => {
    // 1.955 × 60/365 = 321,37 < 690 → 690; fixed term → 1.380
    expect(employmentDeductionRaw(10000, 60, P)).toBe(690);
    expect(employmentDeductionRaw(10000, 60, P, { fixedTerm: true })).toBe(1380);
    // band 15–28k, R = 21.500: 1.910 + 1.190 × 6.500/13.000 = 1.910 + 595 = 2.505; × 73/365 = 501,00 (no floor)
    expect(round2(employmentDeductionRaw(21500, 73, P))).toBe(501);
  });

  it('the further deduction: full, slope, zero', () => {
    expect(furtherDeductionAnnualRaw(20000, P)).toBe(0);
    expect(furtherDeductionAnnualRaw(25000, P)).toBe(1000);
    // 1.000 × (40.000 − 38.000)/8.000 = 250
    expect(furtherDeductionAnnualRaw(38000, P)).toBe(250);
    expect(furtherDeductionAnnualRaw(40000, P)).toBe(0);
  });
});

// ── implied income ────────────────────────────────────────────────────────────────────────────────────────────────

describe('implied income (§ 9.3)', () => {
  it('E3 — 30 days, employment 99,89 €, further 41,10 €', () => {
    // 99,89 × 365/30 = 1.215,33 → band 28–50k without +65: R = 50.000 − 22.000 × 1.215,33/1.910 = 36.001,45
    // (with +65: 36.750 > 35.000, discarded)
    // 41,10 × 365/30 = 500,05 → R = 40.000 − 8.000 × 0,50005 = 35.999,60; gap 1,85 ≤ 50 → consistent
    const p = slip({
      period: '2026-06',
      M: { taxable: 2500, employment: 99.89, days: 30 },
      lines: [line('/4W7', 'furtherDeduction', 41.1, 'earning')],
    });
    const r = impliedIncome(p, P)!;
    expect(r.fromEmployment.map(round2)).toEqual([36001.45]);
    expect(round2(r.fromFurther as number)).toBe(35999.6);
    expect(r.consistent).toBe(true);
    expect(round2(r.value!)).toBe(36001.45);
  });

  it('a full further deduction is a range, and an incompatible pair is not consistent', () => {
    // 1.000 annual → (20.000, 32.000]; employment of R = 36.001 is outside it
    const p = slip({
      period: '2026-06',
      M: { taxable: 2500, employment: 99.89, days: 30 },
      lines: [line('/4W7', 'furtherDeduction', 82.19, 'earning')],
    });
    const r = impliedIncome(p, P)!;
    expect(r.fromFurther).toEqual([20000, 32000]);
    expect(r.consistent).toBe(false);
    expect(r.value).toBeNull();
  });

  it('keeps the +65 € solution only inside 25–35k', () => {
    // R = 30.000: 1.736,19 + 65 = 1.801,19 → with +65: 50.000 − 22.000 × 1.736,19/1.910 = 50.000 − 22.000 × 0,9090
    // = 30.002,00 (the truncation of art. 13 c. 6 is ignored: the error stays within 2,20 €, § 9.3);
    // without +65: 50.000 − 22.000 × 1.801,19/1.910 = 29.253,5, inside 25–35k where +65 is due → discarded
    const sols = invertEmployment(1801.19, P);
    expect(sols.map(round2)).toEqual([30002]);
  });

  it('no days, no answer', () => {
    expect(impliedIncome(slip({ period: '2026-06', M: { taxable: 0, days: 0 } }), P)).toBeNull();
  });
});

// ── projection ────────────────────────────────────────────────────────────────────────────────────────────────────

/** March–September, hired 1 March, 2.500,00 a month, INPS 9,19% (229,75 on 2.500), ordinary taxable 2.250,00. */
function e4Payslips(): TaxPayslip[] {
  const out: TaxPayslip[] = [];
  for (let m = 3; m <= 9; m++) {
    const period = `2026-${String(m).padStart(2, '0')}`;
    out.push(
      slip({
        period,
        monthlySalary: 2500,
        hireDate: '2026-03-01',
        M: { taxable: 2250, days: 30 },
        A: m === 9 ? { taxable: 16000, days: 214 } : undefined,
        inps: { taxable: 2500, contributions: 229.75 },
      }),
    );
  }
  return out;
}

describe('projection (§ 9.4)', () => {
  it('E4 — September, July–September window', () => {
    // thirteenth gross = 2.500 × 10/12 = 2.083,33 (to the cent, § 21.5 R7); net = 2.083,33 × (1 − 0,0919) = 1.891,872… → 1.891,87
    // R = 16.000 + 3 × 2.250 + 1.891,87 = 24.641,87
    const r = projectAnnualIncome(e4Payslips(), 2026);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.window).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(r.remaining).toBe(3);
    expect(r.monthsWorked).toBe(10);
    expect(round2(r.thirteenthNet)).toBe(1891.87);
    expect(round2(r.R)).toBe(24641.87);
    // days: 214 so far + 31 + 30 + 31 (Oct–Dec) = 306
    expect(r.daysWorked).toBe(306);
    expect(r.lowIncome).toBe(false);
  });

  it('a raise in the middle of the window: only the months from the change', () => {
    // Jan–Apr at 2.500 (ordinary 2.250), May–Jun at 2.700 (ordinary 2.430): window May–June, ordinary 2.430
    const slips = [1, 2, 3, 4, 5, 6].map((m) =>
      slip({
        period: `2026-0${m}`,
        monthlySalary: m >= 5 ? 2700 : 2500,
        M: { taxable: m >= 5 ? 2430 : 2250 },
        inps: { taxable: 2500, contributions: 229.75 },
      }),
    );
    const r = projectAnnualIncome(slips, 2026);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.window).toEqual(['2026-05', '2026-06']);
    expect(r.ordinary).toBe(2430);
  });

  it('takes the one-off taxable lines out of the ordinary month, not the equity plan', () => {
    // M taxable 3.250 with a 1.000 bonus inside → ordinary 2.250; 923D is not in M, it is not taken off
    const p = slip({
      period: '2026-07',
      M: { taxable: 3250 },
      lines: [
        line('0RLM', 'baseSalary', 2500, 'earning'),
        line('BONU', 'bonus', 1000, 'earning', true),
        line('923D', 'equityPlanTaxable', 2000, 'figurative', true),
      ],
    });
    expect(ordinaryMonthTaxable(p)).toBe(2250);
  });

  it('two employers in the year → multipleEmployers (D-BP12)', () => {
    const r = projectAnnualIncome(
      [slip({ period: '2026-03', M: { taxable: 2000 } }), slip({ period: '2026-04', employerId: 'emp-b', M: { taxable: 2000 } })],
      2026,
    );
    expect(r).toEqual({ status: 'multipleEmployers', employerIds: ['emp-a', 'emp-b'] });
  });

  it('under 20.000 € → lowIncome (D-BP13)', () => {
    // hired 1 September, 1.500 a month: R ≈ 4 × 1.350 + thirteenth ≈ 5.400 + 454 < 20.000
    const slips = [9, 10, 11, 12].slice(0, 2).map((m) =>
      slip({
        period: `2026-${String(m).padStart(2, '0')}`,
        hireDate: '2026-09-01',
        monthlySalary: 1500,
        M: { taxable: 1350 },
        inps: { taxable: 1500, contributions: 137.85 },
      }),
    );
    const r = projectAnnualIncome(slips, 2026);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.lowIncome).toBe(true);
  });

  it('upTo gives the history of the projection (RF-11)', () => {
    const r = projectAnnualIncome(e4Payslips(), 2026, { upTo: '2026-05' });
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.lastPeriod).toBe('2026-05');
    expect(r.remaining).toBe(7);
  });

  it('months for the thirteenth: the hiring month counts with ≥ 15 days', () => {
    expect(monthsWorkedInYear(2026, '2026-03-17')).toBe(10); // 31 − 17 + 1 = 15 days
    expect(monthsWorkedInYear(2026, '2026-03-18')).toBe(9); // 14 days
    expect(monthsWorkedInYear(2026, '2024-05-01')).toBe(12);
    expect(monthsWorkedInYear(2026)).toBe(12);
  });
});

// ── settlement ────────────────────────────────────────────────────────────────────────────────────────────────────

describe('settlement (§ 9.5)', () => {
  it('E5 — December withholds 901,09', () => {
    // due (E1) 4.741,09; borne = A.netTax 4.600,00 − further paid 760,00 = 3.840,00; December = +901,09
    const nov = slip({
      period: '2026-11',
      monthlySalary: 2500,
      M: { taxable: 2250, grossTax: 600, netTax: 420, employment: 180, days: 30 },
      A: { netTax: 4600 },
      lines: [line('/4W7', 'furtherDeduction', 760, 'earning')],
    });
    const e = estimateSettlement([nov], projection({}), P)!;
    expect(e.due.net).toBe(4741.09);
    expect(e.borne).toBe(3840);
    expect(e.december).toBe(901.09);
  });

  it('nothing to estimate once December is read', () => {
    expect(estimateSettlement([], projection({ remaining: 0, lastPeriod: '2026-12' }), P)).toBeNull();
  });

  it('RF-16 — the actual December against the November estimate', () => {
    // actual = net tax M 900 + net tax C 50 − further paid in December 80 = 870
    const slips = e4Payslips();
    slips.push(
      slip({ period: '2026-10', monthlySalary: 2500, hireDate: '2026-03-01', M: { taxable: 2250, netTax: 400 }, inps: { taxable: 2500, contributions: 229.75 } }),
      slip({
        period: '2026-11',
        monthlySalary: 2500,
        hireDate: '2026-03-01',
        M: { taxable: 2250, netTax: 400, days: 30 },
        A: { taxable: 20500, netTax: 3600, days: 275 },
        inps: { taxable: 2500, contributions: 229.75 },
      }),
    );
    const dec = slip({ period: '2026-12', monthlySalary: 2500, M: { taxable: 4500, netTax: 900 }, lines: [line('/4W7', 'furtherDeduction', 80, 'earning')] });
    dec.fiscal.C = { taxable: 0, grossTax: 0, totalDeductions: 0, netTax: 50 };
    const c = decemberComparison([...slips, dec], 2026, P)!;
    expect(c.actual).toBe(870);
    const nov = projectAnnualIncome(slips, 2026, { upTo: '2026-11' });
    if (nov.status !== 'ok') throw new Error(nov.status);
    expect(c.estimate).toBe(estimateSettlement(slips, nov, P)!.december);
    expect(c.difference).toBe(round2(870 - c.estimate));
  });
});

// ── breakdown ─────────────────────────────────────────────────────────────────────────────────────────────────────

describe('settlement breakdown (§ 9.6 as rewritten by § 16.4 R3, D-BP31)', () => {
  const e10 = () =>
    slip({
      period: '2026-11',
      M: { taxable: 2250, grossTax: 600, netTax: 420, employment: 180, days: 30 },
      A: { grossTax: 8000, netTax: 6000, employment: 1400 },
      lines: [
        line('923D', 'equityPlanTaxable', 2000, 'figurative', true),
        line('9260', 'equityPlanTax', 1000, 'deduction', true),
      ],
    });

  it('E10 — the plan costs 833,81 with the lost deductions; the extra IRPEF is 660,00: +340,00 in your favour (D-PA4)', () => {
    // Whole year, R = 30.000 of which 2.000 of plan taxable, plan tax withheld 1.000,00.
    // netTaxDue(30.000) = 7.100,00 − 1.801,19 − 1.000,00 = 4.298,81
    //   (gross 28.000 × 23% + 2.000 × 33%; art. 13: 1.910 × trunc4(20.000 / 22.000 = 0,9090) = 1.736,19, + 65 = 1.801,19;
    //    ulteriore 1.000 in the full band 20.000–32.000)
    // netTaxDue(28.000) = 6.440,00 − 1.975,00 (1.910 + 1.190 × 0 + 65) − 1.000,00 = 3.465,00
    // cost = 4.298,81 − 3.465,00 = 833,81 (the gross tax alone would say 660,00, E6);
    // PA1 (D-PA4): the row of the plan is the tax withheld against the extra IRPEF by brackets only:
    // 28.000 × 23% + 2.000 × 33% = 7.100,00 minus 28.000 × 23% = 6.440,00 → 660,00; 660,00 − 1.000,00 = −340,00 (+340,00 a tuo favore).
    // The 173,81 of lost deductions (833,81 − 660,00) are not recovered: the plan's block says them (planCost).
    const nov = e10();
    const proj = projection({ daysWorked: 365 });
    const e = estimateSettlement([nov], proj, P)!;
    expect(e.due.net).toBe(4298.81);
    const b = breakdownSettlement([nov], proj, e, P);
    expect(b.planCost).toBe(833.81);
    expect(b.planTax).toBe(1000);
    expect(b.planBracketTax).toBe(660);
    expect(b.equityPlan).toBe(-340);
  });

  it('E10 — the deductions recovered are measured on the income WITH the plan (D-PA4)', () => {
    // Received: art. 13 of A 1.400,00 + no further paid + (180,00 + 0) / 30 × 31 remaining days = 1.586,00.
    // Due with the plan (R = 30.000, 365 days): art. 13 1.801,19 + ulteriore 1.000,00 = 2.801,19 → 1.586,00 − 2.801,19 = −1.215,19.
    // (Before PA1 it was measured without the plan: −1.389,00; the 173,81 difference, the deductions the plan takes away, now sits in the plan row: −166,19 → −340,00.)
    const nov = e10();
    const proj = projection({ daysWorked: 365 });
    const e = estimateSettlement([nov], proj, P)!;
    const b = breakdownSettlement([nov], proj, e, P);
    expect(b.deductions).toBe(-1215.19);
    // and the four rows are December's saldo to the cent
    expect(toCents(b.equityPlan) + toCents(b.deductions) + toCents(b.decemberAndThirteenth) + toCents(b.residual)).toBe(toCents(e.december));
  });

  it('the four rows add up to December’s saldo to the cent (50 seeded cases)', () => {
    let seed = 20261208;
    const rnd = () => {
      // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const residuals: number[] = [];
    for (let n = 0; n < 50; n++) {
      const hire = pick(1, 6);
      const last = pick(hire + 1, 11);
      const salary = pick(15, 40) * 100;
      const inpsRate = 0.0919;
      const equity = rnd() < 0.4 ? pick(1, 4) * 500 : 0;
      const slips: TaxPayslip[] = [];
      let A = { taxable: 0, grossTax: 0, netTax: 0, employment: 0, days: 0 };
      for (let m = hire; m <= last; m++) {
        const taxable = round2(salary * (1 - inpsRate));
        const days = new Date(Date.UTC(2026, m, 0)).getUTCDate();
        const est = netTaxDue(taxable * 13, 365, P);
        const g = round2(est.grossTax / 13);
        const emp = round2((est.employment * days) / 365);
        const fur = round2((est.further * days) / 365);
        const equityHere = m === last && equity > 0;
        const lines: PayslipLine[] = [line('0RLM', 'baseSalary', salary, 'earning'), line('/4W7', 'furtherDeduction', fur, 'earning')];
        if (equityHere) {
          lines.push(line('923D', 'equityPlanTaxable', equity, 'figurative', true));
          lines.push(line('9260', 'equityPlanTax', round2(equity * 0.33), 'deduction', true));
        }
        const eqTax = equityHere ? round2(equity * 0.33) : 0;
        A = {
          taxable: round2(A.taxable + taxable + (equityHere ? equity : 0)),
          grossTax: round2(A.grossTax + g + eqTax),
          netTax: round2(A.netTax + g - emp + eqTax),
          employment: round2(A.employment + emp),
          days: A.days + days,
        };
        slips.push(
          slip({
            period: `2026-${String(m).padStart(2, '0')}`,
            monthlySalary: salary,
            hireDate: `2026-${String(hire).padStart(2, '0')}-01`,
            M: { taxable, grossTax: g, netTax: round2(g - emp), employment: emp, days },
            A: { ...A },
            inps: { taxable: salary, contributions: round2(salary * inpsRate) },
            lines,
          }),
        );
      }
      const proj = projectAnnualIncome(slips, 2026);
      if (proj.status !== 'ok') throw new Error(proj.status);
      const e = estimateSettlement(slips, proj, P)!;
      const b = breakdownSettlement(slips, proj, e, P);
      const toC = (x: number) => Math.round(x * 100);
      residuals.push(b.residual);
      expect(toC(b.equityPlan) + toC(b.deductions) + toC(b.decemberAndThirteenth) + toC(b.residual)).toBe(toC(e.december));
      // the plan's row is its cost with the lost deductions minus its tax: zero without a plan
      if (equity === 0) expect(b.equityPlan).toBe(0);
    }
    // the generated payslips are coherent (A = Σ M, one ordinary month): the residual is only rounding
    expect(Math.max(...residuals.map(Math.abs))).toBeLessThan(1);
  });
});

// ── surtaxes ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('surtaxes (§ 9.7)', () => {
  it('E7 — first year, R = 30.000', () => {
    // regional 30.000 × 1,50% = 450,00; municipal 30.000 × 0,80% = 240,00 (above the 10.000 threshold)
    // balance municipal 240 − 0 = 240; next advance 240 × 30% = 72,00 in 9 installments Mar–Nov of 8,00
    // next year's balance 450 + 240 = 690,00 in 11 installments Jan–Nov: 10 × 62,73 + 62,70
    const r = estimateSurtaxes(30000, 4751.6, resolveResidence({ ...RESIDENCE, firstYearOfWork: true }, 2026), 0, P);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.regional).toBe(450);
    expect(r.municipal).toBe(240);
    expect(r.municipalBalance).toBe(240);
    expect(r.nextAdvance).toBe(72);
    expect(r.firstYear).toBe(true);
    expect(r.advanceInstallments).toHaveLength(9);
    expect(r.advanceInstallments[0]).toEqual({ period: '2027-03', amount: 8 });
    expect(r.advanceInstallments[8]).toEqual({ period: '2027-11', amount: 8 });
    expect(r.balanceInstallments).toHaveLength(11);
    expect(r.balanceInstallments[0]).toEqual({ period: '2027-01', amount: 62.73 });
    expect(r.balanceInstallments.slice(0, 10).every((x) => x.amount === 62.73)).toBe(true);
    expect(r.balanceInstallments[10]).toEqual({ period: '2027-11', amount: 62.7 });
  });

  it('below the threshold or with no IRPEF due, nothing; without a residence, no estimate', () => {
    const low = estimateSurtaxes(9000, 100, RES, 0, P);
    if (low.status !== 'ok') throw new Error(low.status);
    expect(low.municipal).toBe(0);
    expect(low.regional).toBe(135);
    const none = estimateSurtaxes(30000, 0, RES, 0, P);
    if (none.status !== 'ok') throw new Error(none.status);
    expect(none.regional + none.municipal).toBe(0);
    expect(estimateSurtaxes(30000, 4751.6, undefined, 0, P)).toEqual({ status: 'noResidence' });
  });

  it('splits to the cent', () => {
    expect(splitInstallments(690, 11).reduce((a, b) => a + Math.round(b * 100), 0)).toBe(69000);
    expect(splitInstallments(72, 9)).toEqual(Array(9).fill(8));
  });
});

// ── marginal rate ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('marginal rate (§ 9.8)', () => {
  it('E8 — R = 36.000, INPS 9,19%, surtaxes 2,30%: 39,51 € kept of 100', () => {
    // Δ = 1.000: INPS 91,90 → ΔR = 908,10; R1 = 36.908,10
    // gross: 908,10 × 33% = 299,67 → 29,97 per 100
    // art. 13: 1.910 × 0,6363 = 1.215,33 → 1.910 × trunc4(13.091,9/22.000 = 0,595086) = 1.910 × 0,5950 = 1.136,45;
    //          lost 78,88 → 7,89
    // further: 500 → 1.000 × 3.091,9/8.000 = 386,49; lost 113,51 → 11,35
    // surtaxes: 908,10 × 2,30% = 20,89 → 2,09
    // kept: (1.000 − 91,90 − 299,67 − 78,88 − 113,51 − 20,89)/10 = 39,51
    const k = keptPer100(36000, P, { inpsRate: 0.0919, residence: RES });
    expect(k.contributions).toBeCloseTo(9.19, 2);
    expect(round2(k.irpefGross)).toBe(29.97);
    expect(round2(k.employmentLost)).toBe(7.89);
    expect(round2(k.furtherLost)).toBe(11.35);
    expect(round2(k.surtaxes ?? NaN)).toBe(2.09);
    expect(Math.abs(k.kept - 39.51)).toBeLessThanOrEqual(0.01);
  });

  it('E11 — the worker’s health-fund share counts as a contribution: 39,04 € kept of 100 (§ 16.4 R5)', () => {
    // Δ = 1.000: INPS 91,90 + cassa 1,10% 11,00 = 102,90 → 10,29 per 100; ΔR = 897,10; R1 = 36.897,10
    // gross: 897,10 × 33% = 296,04 → 29,60
    // art. 13: 1.910 × trunc4(14.000/22.000 = 0,636363) = 1.910 × 0,6363 = 1.215,33;
    //          1.910 × trunc4(13.102,9/22.000 = 0,595586) = 1.910 × 0,5955 = 1.137,41; lost 77,93 → 7,79
    // further: 1.000 × 4.000/8.000 = 500; 1.000 × 3.102,9/8.000 = 387,86; lost 112,14 → 11,21
    // surtaxes: 897,10 × 2,30% = 20,63 → 2,06
    // kept: (1.000 − 102,90 − 296,04 − 77,93 − 112,14 − 20,63)/10 = 39,04 (39,036 unrounded)
    const k = keptPer100(36000, P, { inpsRate: 0.0919, healthRate: 0.011, residence: RES });
    expect(round2(k.contributions)).toBe(10.29);
    expect(round2(k.inps)).toBe(9.19);
    expect(round2(k.health)).toBe(1.1);
    expect(round2(k.irpefGross)).toBe(29.6);
    expect(round2(k.employmentLost)).toBe(7.79);
    expect(round2(k.furtherLost)).toBe(11.21);
    expect(round2(k.surtaxes ?? NaN)).toBe(2.06);
    expect(Math.abs(k.kept - 39.04)).toBeLessThanOrEqual(0.01);
  });

  it('without a residence the surtaxes are «non calcolate» (null), never 0', () => {
    const k = keptPer100(36000, P, { inpsRate: 0.0919 });
    expect(k.surtaxes).toBeNull();
    // kept = 39,51 of E8 + the 2,09 of surtaxes it no longer counts = 41,60
    expect(Math.abs(k.kept - 41.6)).toBeLessThanOrEqual(0.01);
  });

  it('E12 — the jumps of 2026 are points: +1.000 at 20.000, +65 at 25.000, −65 at 35.000; the curve stays in 0–100', () => {
    // L. 207/2024 c. 6: the further deduction goes from 0 to 1.000 € «oltre 20.000» → 1.000 € more in the pocket, once.
    // Art. 13 c. 1.1: +65 € «oltre 25.000 e fino a 35.000» → +65 entering, −65 leaving.
    const ctx = { inpsRate: 0.0919 };
    expect(marginalJumps(P, ctx).map((j) => [j.R, j.cause, j.kept])).toEqual([
      [20000, 'furtherIn', 1000],
      [25000, 'bonusIn', 65],
      [35000, 'bonusOut', -65],
    ]);
    const c = marginalCurve(P, ctx);
    for (const point of c) {
      expect(point.kept).toBeLessThanOrEqual(100);
      expect(point.kept).toBeGreaterThanOrEqual(0);
    }
  });

  it('a window that crosses a threshold reads the slope, not the jump (no false peak)', () => {
    // 20.000–28.000 with no residence: 23% bracket, art. 13 mid band (−1.190/13.000 per €), further flat at 1.000 €.
    // kept = 100 − 9,19 − 90,81% × (23% + 9,15%) ≈ 61,61 at 20.000 (window over 20.000), at 21.000 (none) and at
    // 24.500 (window over 25.000) alike; BP7's Δ would have read 161,61 at 20.000 and 68,1 at 24.500.
    const ctx = { inpsRate: 0.0919 };
    const plain = keptPer100(21000, P, ctx).kept;
    expect(Math.abs(plain - 61.61)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(keptPer100(20000, P, ctx).kept - plain)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(keptPer100(24500, P, ctx).kept - plain)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(keptPer100(34600, P, ctx).kept - keptPer100(33500, P, ctx).kept)).toBeLessThanOrEqual(0.05);
  });

  it('the municipal exemption threshold is a jump of the whole municipal surtax', () => {
    // threshold 30.000, 0,8%: past it the municipal surtax is due on everything, 30.000 × 0,8% = 240 € → −240.
    const res = resolveResidence({ ...RESIDENCE, municipalExemptionThreshold: 30000 }, 2026);
    const j = marginalJumps(P, { inpsRate: 0.0919, residence: res }).find((x) => x.cause === 'municipalThreshold');
    expect(j?.kept).toBe(-240);
  });

  it('the jumps in words', () => {
    expect(formatJump(1000)).toBe('+1.000\u00a0€');
    expect(formatJump(-65)).toBe('−65\u00a0€');
    expect(formatJump(-12.5)).toBe('−12,50\u00a0€');
    expect(describeJump({ R: 25000, cause: 'bonusIn', kept: 65 })).toBe('oltre 25.000\u00a0€: +65\u00a0€ (entra la maggiorazione di 65 € dell’art. 13)');
  });

  it('the health-fund rate comes from the last payslip that prints it as a percent', () => {
    expect(healthRateOf([])).toBe(0);
    expect(healthRateOf([{ period: '2026-03', healthFund: { employee: 25 } }])).toBe(0);
    expect(
      healthRateOf([
        { period: '2026-05', healthFund: { percent: 1.1 } },
        { period: '2026-03', healthFund: { percent: 0.9 } },
        { period: '2026-06', healthFund: { employee: 25 } },
      ]),
    ).toBeCloseTo(0.011, 10);
  });

  it('the curve runs 20–50k by 250 €', () => {
    const c = marginalCurve(P as TaxYearParams, { inpsRate: 0.0919 });
    expect(c).toHaveLength(121);
    expect(c[0].R).toBe(20000);
    expect(c[120].R).toBe(50000);
  });
});
