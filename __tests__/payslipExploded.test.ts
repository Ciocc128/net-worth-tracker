/**
 * The Esploso adds up (doc/buste-paga/README.md § 11.3, D-BP18). Reference values worked out by hand from the synthetic
 * scenarios (invented, round figures):
 *
 * MARCH (scenario 03): earnings 2.540,00 = retribuzione 2.500,00 + ulteriore detrazione 40,00. INPS 229,75. Fiscal total
 *   473,83 = IRPEF netta 418,83 + addizionali 55,00 (40 regional + 15 municipal). Deductions 703,58 = 229,75 + 473,83, so the
 *   residual «cassa e altre» is 0. Collected = 2.540,00 − 703,58 = 1.836,42 = netPay.
 *
 * JULY (scenario 07): the plan's tax (9260) 2.500,00 is a deduction line. Deductions 3.222,83 = 2.500,00 (plan) + 229,75
 *   (INPS) + 468,08 (fiscal: 413,08 + 55,00) + 25,00 (health fund employee) → «cassa e altre» = 3.222,83 − 229,75 − 468,08 −
 *   2.500,00 = 25,00. Net pay 0,00 with 682,83 of incapacity: collected = 0 − 682,83 = −682,83 (= 2.540,00 − 3.222,83).
 */
import { describe, expect, it } from 'vitest';
import { buildExplodedYear, explodePayslip, payslipYears } from '@/lib/payslips/summary/exploded';
import { SCENARIO_MONTHS, SCENARIO_YEAR, buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip } from '@/types/payslip';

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
    expect(r.netTax).toBe(41883);
    expect(r.surtaxes).toBe(5500);
    expect(r.oneOff).toBe(0);
    expect(r.fundsAndOther).toBe(0);
    expect(r.collected).toBe(183642);
    expect(r.gross + r.further - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff).toBe(r.collected);
  });

  it('July: the plan tax is its own column, the incapacity makes the collected figure negative', () => {
    const july = asPayslips()[SCENARIO_MONTHS.indexOf(7)];
    const r = explodePayslip(july);
    expect(r.oneOff).toBe(250000);
    expect(r.fundsAndOther).toBe(2500);
    expect(r.net).toBe(0);
    expect(r.collected).toBe(-68283);
    expect(r.gross + r.further - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff).toBe(r.collected);
  });
});

describe('buildExplodedYear', () => {
  it('has one row per month, oldest first, and every row adds up', () => {
    const { rows, totals } = buildExplodedYear(asPayslips(), SCENARIO_YEAR);
    expect(rows.map((r) => r.period)).toEqual(SCENARIO_MONTHS.map((m) => `${SCENARIO_YEAR}-${String(m).padStart(2, '0')}`));
    for (const r of rows) {
      const sum = r.gross + r.further - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff;
      expect(Math.round(sum * 100)).toBe(Math.round(r.collected * 100));
    }
    // Nine months of 2.500,00 retribuzione + 40,00 ulteriore detrazione.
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
