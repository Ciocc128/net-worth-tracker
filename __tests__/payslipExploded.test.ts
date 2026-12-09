/**
 * The Esploso adds up (doc/buste-paga/README.md § 11.3, D-BP18). Reference values worked out by hand from the synthetic
 * scenarios (invented, round figures):
 *
 * ONE gross and ONE IRPEF (D-BP29, § 16.4 R1): the Lordo is the retribuzione alone and the IRPEF is the printed net tax of
 * row M minus the further deduction (Intesa pays it as an earning, /4W7); the collected net does not move.
 *
 * MARCH (scenario 03): earnings 2.540,00 = retribuzione 2.500,00 + ulteriore detrazione 40,00. INPS 229,75. Fiscal total
 *   473,83 = IRPEF netta stampata 418,83 + addizionali 55,00 (40 regional + 15 municipal). Deductions 703,58 = 229,75 +
 *   473,83, so the residual «cassa e altre» is 0. Collected = 2.540,00 − 703,58 = 1.836,42 = netPay. IRPEF effettiva =
 *   418,83 − 40,00 = 378,83; Lordo 2.500,00 − 229,75 − 0 − 378,83 − 55,00 − 0 = 1.836,42 = collected.
 *
 * JULY (scenario 07): the plan's tax (9260) 2.500,00 is a deduction line. Deductions 3.222,83 = 2.500,00 (plan) + 229,75
 *   (INPS) + 468,08 (fiscal: 413,08 + 55,00) + 25,00 (health fund employee) → «cassa e altre» = 3.222,83 − 229,75 − 468,08 −
 *   2.500,00 = 25,00. Net pay 0,00 with 682,83 of incapacity: collected = 0 − 682,83 = −682,83 (= 2.540,00 − 3.222,83).
 */
import { describe, expect, it } from 'vitest';
import { buildExplodedYear, explodePayslip, payslipYears } from '@/lib/payslips/summary/exploded';
import { buildGrossFlow, payslipBranches } from '@/lib/payslips/summary/grossFlow';
import { SCENARIO_MONTHS, SCENARIO_YEAR, buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip } from '@/types/payslip';
import { toCents } from '@/lib/payslips/italianNumber';

function asPayslips(): Payslip[] {
  return buildScenarios().map((s, i) => ({
    ...s.expected,
    id: `p${i}`,
    userId: 'u',
    accountId: 'u',
    employerId: 'e',
    sequence: 1,
    parser: 'intesa-sanpaolo@1',
    fieldSources: {},
    manualEdits: {},
    checks: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
}

describe('explodePayslip', () => {
  it('March: the row adds up and the residual is zero', () => {
    const march = asPayslips()[0];
    const r = explodePayslip(march);
    expect(r.gross).toBe(250000);
    expect(r.further).toBe(4000);
    expect(r.inps).toBe(22975);
    expect(r.netTax).toBe(37883); // 418,83 − 40,00
    expect(r.deductions - toCents(march.fiscal.M!.totalDeductions)).toBe(4000); // the further deduction is a deduction
    expect(r.grossTax - r.deductions).toBe(r.netTax);
    expect(r.surtaxes).toBe(5500); // from the PRINTED net tax: 473,83 − 418,83
    expect(r.oneOff).toBe(0);
    expect(r.fundsAndOther).toBe(0);
    expect(r.collected).toBe(183642);
    expect(r.gross - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff).toBe(r.collected);
  });

  it('July: the plan tax is its own column, the incapacity makes the collected figure negative', () => {
    const july = asPayslips()[SCENARIO_MONTHS.indexOf(7)];
    const r = explodePayslip(july);
    expect(r.oneOff).toBe(250000);
    expect(r.fundsAndOther).toBe(2500);
    expect(r.net).toBe(0);
    expect(r.collected).toBe(-68283);
    expect(r.gross - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff).toBe(r.collected);
  });
});

describe('buildExplodedYear', () => {
  it('has one row per month, oldest first, and every row adds up', () => {
    const { rows, totals } = buildExplodedYear(asPayslips(), SCENARIO_YEAR);
    expect(rows.map((r) => r.period)).toEqual(SCENARIO_MONTHS.map((m) => `${SCENARIO_YEAR}-${String(m).padStart(2, '0')}`));
    for (const r of rows) {
      const sum = r.gross - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff;
      expect(Math.round(sum * 100)).toBe(Math.round(r.collected * 100));
    }
    // Nine months of 2.500,00 retribuzione; the 40,00 of ulteriore detrazione are not gross (D-BP29).
    expect(totals.gross).toBe(22500);
    expect(totals.further).toBe(360);
    // 9 × 229,75 = 2.067,75
    expect(totals.inps).toBe(2067.75);
    expect(totals.oneOff).toBe(2500);
  });

  it('sums two payslips of one period into the month', () => {
    const [march] = asPayslips();
    const extra = { ...march, id: 'extra', sequence: 2 };
    const { rows } = buildExplodedYear([march, extra], SCENARIO_YEAR);
    expect(rows).toHaveLength(1);
    expect(rows[0].payslipIds).toEqual(['p0', 'extra']);
    expect(rows[0].gross).toBe(5000);
  });

  it('lists the years newest first', () => {
    const [a] = asPayslips();
    expect(payslipYears([a, { ...a, period: '2025-12' }])).toEqual([2026, 2025]);
  });
});

describe('criterion E9 — one gross and one IRPEF (D-BP29, § 16.4 R1)', () => {
  // A month: competenze 2.580,00 of which ulteriore detrazione 80,00; IRPEF netta M 450,00; addizionali 55,00; INPS 229,75.
  //   Lordo = 2.580,00 − 80,00 = 2.500,00. IRPEF = 450,00 − 80,00 = 370,00.
  //   Deductions = 229,75 + (450,00 + 55,00) = 734,75; incassato = 2.580,00 − 734,75 = 1.845,25 (unchanged by the convention).
  //   Row: 2.500,00 − 229,75 − 0 − 370,00 − 55,00 − 0 = 1.845,25.
  //   Sankey: 1.845,25 + 370,00 + 55,00 + 229,75 = 2.500,00.
  const e9 = (): Payslip => {
    const [march] = asPayslips();
    return {
      ...march,
      lines: march.lines.map((l) => (l.category === 'furtherDeduction' ? { ...l, amount: 80 } : l)),
      fiscal: { ...march.fiscal, M: { ...march.fiscal.M!, netTax: 450 } },
      totals: { ...march.totals, earnings: 2580, fiscal: 505, deductions: 734.75, netPay: 1845.25, netIncapacity: 0 },
    };
  };

  it('Lordo 2.500,00, IRPEF 370,00, incassato 1.845,25', () => {
    const r = explodePayslip(e9());
    expect(r.gross).toBe(250000);
    expect(r.netTax).toBe(37000);
    expect(r.surtaxes).toBe(5500);
    expect(r.fundsAndOther).toBe(0);
    expect(r.collected).toBe(184525);
    expect(r.gross - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff).toBe(r.collected);
  });

  it('the Sankey branches add up to 2.500,00 to the cent, IRPEF 370,00', () => {
    const flow = buildGrossFlow([e9()], SCENARIO_YEAR);
    expect(flow.gross).toBe(2500);
    expect(flow.branches.find((b) => b.id === 'irpef')!.amount).toBe(370);
    expect(payslipBranches(flow).reduce((s, b) => s + toCents(b.amount), 0)).toBe(250000);
  });
});
