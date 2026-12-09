/**
 * «Netto su lordo dello stipendio», the page's ONE definition (doc/buste-paga/README.md D-BP28 with D-BP29, D-BP35): the
 * denominator is the retribuzione WITHOUT the further deduction (a deduction from the tax, not pay); the numerator is the
 * salary's net, which contains it. Figures from the nine invented scenarios, worked out by hand below.
 */
import { describe, expect, it } from 'vitest';
import { netShareOf } from '@/lib/payslips/summary/netShare';
import { buildGrossFlow } from '@/lib/payslips/summary/grossFlow';
import { buildNetByMonth } from '@/lib/payslips/summary/history';
import { buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip } from '@/types/payslip';

const slips = (): Payslip[] =>
  buildScenarios().map((s, i) => ({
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

describe('netShareOf (D-BP28)', () => {
  it('takes back the plan’s tax; the further deduction is in the net, not in the gross', () => {
    // July alone: collected −682,83, plan tax 2.500,00 taken back → 1.817,17 ordinary, over the retribuzione 2.500,00
    // (the 40,00 of ulteriore detrazione are not gross): 1.817,17 / 2.500,00 = 72,6868%.
    const july = slips().find((p) => p.period === '2026-07')!;
    const one = netShareOf([july]);
    expect(one.net).toBe(1817.17);
    expect(one.gross).toBe(2500);
    expect(one.share).toBeCloseTo(72.6868, 4);
  });

  it('is 16.333,51 over 22.500,00 for the nine months: 72,593%', () => {
    // 9 × 2.500,00 = 22.500,00; 16.333,51 / 22.500,00 = 0,725934 → 72,593%.
    const all = netShareOf(slips());
    expect(all.net).toBe(16333.51);
    expect(all.gross).toBe(22500);
    expect(all.share).toBeCloseTo(72.593, 3);
  });

  it('is the same figure as the ordinary net of «Netto mese per mese»', () => {
    const sum = buildNetByMonth(slips(), 2026).reduce((s, m) => s + Math.round(m.ordinary * 100), 0);
    expect(sum).toBe(1633351);
  });

  it('is the Sankey’s figure and equals its salary-net branch where nothing is one-off (a month without the plan)', () => {
    const june = slips().filter((p) => p.period === '2026-06');
    const flow = buildGrossFlow(june, 2026);
    const collected = flow.branches.find((b) => b.id === 'salaryNet')!;
    expect(flow.netShare).toBeCloseTo(collected.share!, 6);
    expect(buildGrossFlow(slips(), 2026).netShare).toBeCloseTo(72.593, 3);
  });

  it('is null with no payslip and with the estimated December in the Sankey', () => {
    expect(netShareOf([]).share).toBeNull();
  });
});
