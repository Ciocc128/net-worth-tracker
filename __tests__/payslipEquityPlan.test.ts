/**
 * The equity plan as a source of its own and the Sell to Cover refund beside the payslip (doc/buste-paga/README.md § 16.4 R2,
 * D-BP30, D-BP32). Figures are invented and round (WORKFLOW.md rule 7), worked out by hand from the synthetic July
 * (scenario 07, `__tests__/fixtures/payslips/scenarios.ts`):
 *   - the plan: 923D taxable 5.000,00 + 9252 exempt 500,00 = assigned 5.500,00; 9260 taxes withheld 2.500,00;
 *   - the month: Lordo 2.500,00, INPS 229,75, cassa e altre 25,00, IRPEF 413,08 − 40,00 = 373,08, addizionali 55,00,
 *     una tantum (the plan's taxes) 2.500,00 → collected on the payslip −682,83 (net 0,00, incapienza 682,83);
 *   - the person types a Sell to Cover refund of 2.400,00 on July.
 */
import { describe, expect, it } from 'vitest';
import { applyReprocess, diffReprocess } from '@/lib/payslips/intake/reprocess';
import { toCents } from '@/lib/payslips/italianNumber';
import { equityPlanOf, hasEquityPlan, withSellToCoverRefund } from '@/lib/payslips/summary/equityPlan';
import { buildExplodedYear, explodePayslip } from '@/lib/payslips/summary/exploded';
import { buildGrossFlow, payslipBranches, sourceBranches } from '@/lib/payslips/summary/grossFlow';
import { buildCascade, buildCumulative, buildNetByMonth } from '@/lib/payslips/summary/history';
import { netShareOf } from '@/lib/payslips/summary/netShare';
import { SCENARIO_MONTHS, SCENARIO_YEAR, buildScenarios } from './fixtures/payslips/scenarios';
import type { OffPayslipEntry, Payslip } from '@/types/payslip';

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

const julyIndex = SCENARIO_MONTHS.indexOf(7);
const july = (offPayslip?: OffPayslipEntry[]): Payslip => ({ ...asPayslips()[julyIndex], offPayslip });
const refund = (amount: number, outside = false): OffPayslipEntry[] => [
  { kind: 'sellToCoverRefund', amount, date: '2026-07-24', ...(outside ? { soldSharesOutsideAssigned: true } : {}) },
];

describe('equityPlanOf — the plan event (R2, PA1 P4)', () => {
  it('without a refund: assigned 5.500,00 stays in the plan, the cash balance is −2.500,00 (the payslip took the taxes)', () => {
    const p = equityPlanOf(july());
    expect(p).toMatchObject({ taxable: 500000, exempt: 50000, assigned: 550000, taxes: 250000, refund: 0, cashBalance: -250000, remaining: 550000, overRefund: 0 });
  });

  it('with a refund of 2.400,00 inside the assigned value (D-BP32): balance −100,00, remaining 5.500,00 − 2.400,00 = 3.100,00', () => {
    expect(equityPlanOf(july(refund(2400)))).toMatchObject({ refund: 240000, separateRefund: 0, cashBalance: -10000, remaining: 310000, overRefund: 0 });
  });

  it('with the PA10 switch on: the refund is its own source, remaining is the whole 5.500,00', () => {
    expect(equityPlanOf(july(refund(2400, true)))).toMatchObject({ refund: 240000, separateRefund: 240000, cashBalance: -10000, remaining: 550000, overRefund: 0 });
  });

  it('a refund of 3.200,00 is inside the assigned value now (PA-K4: the threshold is 5.500,00, not 3.000,00): remaining 2.300,00', () => {
    expect(equityPlanOf(july(refund(3200)))).toMatchObject({ remaining: 230000, overRefund: 0 });
  });

  it('a refund of 5.700,00 exceeds the assigned value by 200,00: remaining 0, never negative', () => {
    expect(equityPlanOf(july(refund(5700)))).toMatchObject({ remaining: 0, overRefund: 20000 });
  });

  it('a month with no plan lines and no refund has no plan', () => {
    expect(hasEquityPlan(asPayslips()[0])).toBe(false);
    expect(hasEquityPlan(july())).toBe(true);
  });
});

describe('the Esploso with «Fuori busta» (RF-20, R2)', () => {
  it('July with the refund: Incassato = −682,83 + 2.400,00 = 1.717,17 and the row still adds up', () => {
    const r = explodePayslip(july(refund(2400)));
    expect(r.offPayslip).toBe(240000);
    expect(r.collected).toBe(171717);
    // 2.500,00 − 229,75 − 25,00 − 373,08 − 55,00 − 2.500,00 + 2.400,00 = 1.717,17
    expect(r.gross - r.inps - r.fundsAndOther - r.netTax - r.surtaxes - r.oneOff + r.offPayslip).toBe(r.collected);
  });

  it('the year totals carry the column: 2.400,00 off the payslip, 13.833,51 + 2.400,00 = 16.233,51 collected', () => {
    const list = asPayslips().map((p, i) => (i === julyIndex ? { ...p, offPayslip: refund(2400) } : p));
    const { totals } = buildExplodedYear(list, SCENARIO_YEAR);
    expect(totals.offPayslip).toBe(2400);
    expect(totals.collected).toBe(16233.51);
  });
});

describe('the Sankey with the plan (R2, PA1 P2, D-PA1)', () => {
  it('July, refund inside: the payslip pays its taxes — net −682,83 + plan taxes 2.500,00 = 1.817,17 …; plan 5.500,00 → cash 2.400 + remaining 3.100', () => {
    const flow = buildGrossFlow([july(refund(2400))], SCENARIO_YEAR);
    // The net on the payslip is the collected without the refund: −682,83 (the account is debited, 0,00 of net, incapienza).
    expect(flow.branches.find((b) => b.id === 'salaryNet')!.amount).toBe(-682.83);
    expect(flow.branches.find((b) => b.id === 'planTaxes')!.amount).toBe(2500);
    // The page's one salary net is unchanged: −682,83 + 2.500,00 = 1.817,17.
    expect(flow.salaryNet).toBe(1817.17);
    // 1.817,17 + 373,08 + 55,00 + 229,75 + 25,00 = 2.500,00, the gross
    expect(payslipBranches(flow).reduce((s, b) => s + toCents(b.amount), 0)).toBe(250000);
    expect(sourceBranches(flow, 'plan').map((b) => [b.id, b.amount])).toEqual([
      ['planCash', 2400],
      ['planRemaining', 3100],
    ]);
    expect(flow.sources.map((s) => [s.id, s.amount])).toEqual([
      ['salary', 2500],
      ['plan', 5500],
      ['benefits', 530.19], // pension fund 125,00 + health fund 75,00 + meal vouchers 15 × 8 + 5 × 5 = 145,00 + TFR 2.500 / 13,5 = 185,19 (R4)
    ]);
    // Shares of the plan's branches are of the assigned value: 2.400,00 / 5.500,00 = 43,64%.
    expect(flow.branches.find((b) => b.id === 'planCash')!.share).toBeCloseTo(43.636, 3);
    expect(flow.branches.find((b) => b.id === 'planRemaining')!.note).toBe('valore all’assegnazione');
  });

  it('with the PA10 switch: four sources, the refund 2.400,00 on its own and the plan stays 5.500,00 (PA-K4)', () => {
    const flow = buildGrossFlow([july(refund(2400, true))], SCENARIO_YEAR);
    expect(flow.sources.map((s) => [s.id, s.amount])).toEqual([
      ['salary', 2500],
      ['plan', 5500],
      ['refund', 2400],
      ['benefits', 530.19],
    ]);
    expect(sourceBranches(flow, 'plan').map((b) => [b.id, b.amount])).toEqual([['planRemaining', 5500]]);
  });

  it('an excess refund (5.700,00) keeps every source summing: plan 5.500 cash + 0 remaining, the 200,00 over on its own (PA-K4)', () => {
    const flow = buildGrossFlow([july(refund(5700))], SCENARIO_YEAR);
    expect(sourceBranches(flow, 'plan').map((b) => [b.id, b.amount])).toEqual([
      ['planCash', 5500],
      ['planRemaining', 0],
    ]);
    expect(sourceBranches(flow, 'refund').map((b) => [b.id, b.amount])).toEqual([['refundCash', 200]]);
  });

  it('a year without a plan has only the salary and the benefits, and the net reads «Netto incassato»', () => {
    const flow = buildGrossFlow([asPayslips()[0]], SCENARIO_YEAR);
    expect(flow.sources.map((s) => s.id)).toEqual(['salary', 'benefits']);
    expect(flow.branches.find((b) => b.id === 'salaryNet')!.label).toBe('Netto incassato');
  });
});

describe('the refund is not salary: the netto su lordo and the ordinary net do not move', () => {
  it('same share and ordinary with and without the refund', () => {
    expect(netShareOf([july(refund(2400))])).toEqual(netShareOf([july()]));
    const ord = (p: Payslip) => buildNetByMonth([p], SCENARIO_YEAR)[0];
    expect(ord(july(refund(2400))).ordinary).toBe(ord(july()).ordinary);
    // …but the collected of the month includes it: −682,83 + 2.400,00.
    expect(ord(july(refund(2400))).collected).toBe(1717.17);
  });

  it('the Cascata adds «Fuori busta» +2.400,00 and lands on 1.717,17; the Cumulati count it', () => {
    const steps = buildCascade([july(refund(2400))], july().period);
    expect(steps.find((s) => s.id === 'offPayslip')!.amount).toBe(2400);
    expect(steps.at(-1)).toMatchObject({ id: 'net', amount: 1717.17 });
    expect(buildCascade([july()], july().period).some((s) => s.id === 'offPayslip')).toBe(false);
    expect(buildCumulative([july(refund(2400))], SCENARIO_YEAR, 'year')!.current.collected).toBe(1717.17);
  });
});

describe('withSellToCoverRefund — what «Salva il rimborso» writes', () => {
  it('replaces the refund, drops it at 0 or blank, keeps the flag only when on', () => {
    expect(withSellToCoverRefund(undefined, { amount: 2400.004, date: '2026-07-24' })).toEqual([
      { kind: 'sellToCoverRefund', amount: 2400, date: '2026-07-24' },
    ]);
    expect(withSellToCoverRefund(refund(2400), { amount: 1000, soldSharesOutsideAssigned: true })).toEqual([
      { kind: 'sellToCoverRefund', amount: 1000, soldSharesOutsideAssigned: true },
    ]);
    expect(withSellToCoverRefund(refund(2400), { amount: null })).toEqual([]);
    expect(withSellToCoverRefund(refund(2400), { amount: 0 })).toEqual([]);
  });
});

describe('«Rielabora» never touches the refund (D-BP30)', () => {
  it('no difference is proposed and the patch does not carry the field', () => {
    const saved = july(refund(2400));
    const fresh = { ...asPayslips()[julyIndex] };
    const { id: _i, userId: _u, accountId: _a, employerId: _e, sequence: _s, parser: _p, fieldSources: _f, manualEdits: _m, checks: _c, createdAt: _cr, updatedAt: _up, ...data } = fresh;
    void [_i, _u, _a, _e, _s, _p, _f, _m, _c, _cr, _up];
    const diffs = diffReprocess(saved, data);
    expect(diffs.some((d) => d.path.startsWith('offPayslip'))).toBe(false);
    const { patch } = applyReprocess({ saved, fresh: data, freshSources: {}, freshParser: 'intesa-sanpaolo@2', diffs, accepted: {}, all: [saved] });
    expect('offPayslip' in patch).toBe(false);
  });
});
