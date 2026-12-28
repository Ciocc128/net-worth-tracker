/**
 * A3 — the PAC's partial sales (RP2) and «Rivedi il piano» (RP4) on the dossier's fixture F
 * (doc/pac-ottimizzatore/README.md § 8, PP1–PP6), with the figures of doc/accumulo-semplice § 5: the first month's
 * inflow is not counted (D-SP16) and the last month pools what every position has left.
 */
import { describe, it, expect } from 'vitest';
import type { Asset } from '@/types/assets';
import type { AccumulationPlan, PlanDisposal, PlanLiquidity, PlanPosition } from '@/types/accumulationPlan';
import { unitPriceEur } from '@/lib/utils/costBasisEur';
import { buildRevisedPlan as revisePlan, type RevisedPlanResult } from '@/lib/utils/accumulationLivePlan';
import {
  computeAvailability,
  computeTotalPurchases,
  computeUsableLiquidity,
  consecutiveSlots,
  proceedsOfDisposal,
  resolvePositionStates,
  scheduleInstallments,
  seedDisposalsFromSale,
  type PlanRevisionInput,
  type PlanDeps,
} from '@/lib/utils/accumulationPlanUtils';
import { validateDraftAgainstAssets } from '@/lib/utils/accumulationPlanSchema';

let seq = 0;
function makeAsset(overrides: Partial<Asset> = {}): Asset {
  seq += 1;
  return {
    id: `a${seq}`, userId: 'u1', ticker: 'X', name: 'X', type: 'etf', assetClass: 'equity', currency: 'EUR',
    quantity: 0, currentPrice: 0, lastPriceUpdate: new Date(0), createdAt: new Date(0), updatedAt: new Date(0),
    ...overrides,
  };
}

const deps: PlanDeps = { valueOf: (a) => a.quantity * unitPriceEur(a), priceOf: (a) => unitPriceEur(a) };
const byId = (...assets: Asset[]) => new Map(assets.map((a) => [a.id, a]));

const vwce = (quantity = 100) => makeAsset({ id: 'vwce', name: 'VWCE', quantity, currentPrice: 120 });
const xdem = (quantity = 200) => makeAsset({ id: 'xdem', name: 'XDEM', quantity, currentPrice: 60 });
const conto = (value = 30000) => makeAsset({ id: 'conto', name: 'CONTO', type: 'cash', assetClass: 'cash', quantity: value, currentPrice: 1 });

const positions: PlanPosition[] = [
  { id: 'pv', label: 'VWCE', targetPercentage: 70, memberAssetIds: ['vwce'], buyAssetId: 'vwce' },
  { id: 'px', label: 'XDEM', targetPercentage: 30, memberAssetIds: ['xdem'], buyAssetId: 'xdem' },
];
const liquidity: PlanLiquidity = { sourceCashAssetIds: ['conto'], reserveEur: 10000, monthlyInflowEur: 500 };
const sale = (overrides: Partial<PlanDisposal> = {}): PlanDisposal => ({
  assetId: 'xdem', quantity: 100, monthIndex: 1, estimatedProceedsEur: 6000, status: 'planned', ...overrides,
});

function planOnF() {
  const assets = byId(vwce(), xdem(), conto());
  const disposals = [sale()];
  const liq = computeUsableLiquidity(liquidity, assets, disposals, 10, deps);
  const states = resolvePositionStates(positions, assets, deps, disposals);
  const totals = computeTotalPurchases(states, liq.L);
  const schedule = scheduleInstallments({
    states,
    slots: consecutiveSlots('2026-11', 10),
    availability: computeAvailability({ sourceCashEur: liq.sourceCashEur, liquidity, disposals, committed: [], assetsById: assets, deps, currentIndex: 1, lastIndex: 10 }),
  });
  const plan: AccumulationPlan = {
    id: 'p', userId: 'u1', name: 'PAC', status: 'active', startMonth: '2026-11', months: 10, liquidity, positions,
    disposals, installments: schedule.installments, residualEur: schedule.residualEur,
    createdAt: new Date(0), updatedAt: new Date(0),
  };
  return { assets, liq, totals, schedule, plan };
}

const buildRevisedPlan = (plan: AccumulationPlan, revision: PlanRevisionInput, assetsById: Map<string, Asset>, today: Date): RevisedPlanResult =>
  revisePlan(plan, revision, { assetsById, deps, today, transactions: [] });
/** The fourth installment's month: where the revisions below are made. */
const FEBRUARY = new Date('2027-02-10T12:00:00Z');

const qty = (plan: AccumulationPlan, index: number, positionId: string) =>
  plan.installments.find((i) => i.index === index)?.lines.find((l) => l.positionId === positionId)?.plannedQuantity ?? 0;

describe('RP2 — partial sales (PP1)', () => {
  it('PP1: L 30.500, purchases 21.950 / 8.550, the calendar and the 20 € residual', () => {
    const { liq, totals, schedule } = planOnF();
    // 30.000 − 10.000 + 6.000 + 500 × 9 = 30.500. Base 12.000 + 6.000 + 30.500 = 48.500: VWCE 33.950 − 12.000, XDEM
    // 14.550 − 6.000.
    expect(liq.L).toBeCloseTo(30500, 2);
    expect(totals.pv).toBeCloseTo(21950, 2);
    expect(totals.px).toBeCloseTo(8550, 2);
    const rows = (id: string) => schedule.installments.map((i) => i.lines.find((l) => l.positionId === id)?.plannedQuantity ?? 0);
    // 2.195 a month at 120 €: 18, 36, 54, 73, 91, 109, 128, 146, 164, 182 cumulated; 855 at 60 €: 14, 28, 42, 57, 71,
    // 85, 99, 114, 128, 142. What is left, 110 + 30 = 140 €, buys one more VWCE (the widest gap): 20 €.
    expect(rows('pv')).toEqual([18, 18, 18, 19, 18, 18, 19, 18, 18, 19]);
    expect(rows('px')).toEqual([14, 14, 14, 15, 14, 14, 14, 15, 14, 14]);
    expect(schedule.residualEur).toBeCloseTo(20, 2);
  });

  it('without the sale netted out, the purchases would be 26.150 / 4.350', () => {
    const assets = byId(vwce(), xdem(), conto());
    const liq = computeUsableLiquidity(liquidity, assets, [sale()], 10, deps);
    const totals = computeTotalPurchases(resolvePositionStates(positions, assets, deps), liq.L);
    // Base 24.000 + 30.500 = 54.500: 38.150 − 12.000, 16.350 − 12.000.
    expect(totals.pv).toBeCloseTo(26150, 2);
    expect(totals.px).toBeCloseTo(4350, 2);
  });

  it('an executed sale no longer comes off the position (it already left the ledger)', () => {
    const states = resolvePositionStates(positions, byId(vwce(), xdem(100), conto()), deps, [sale({ status: 'executed' })]);
    expect(states[1].currentValueEur).toBeCloseTo(6000, 2);
  });

  it('proceedsOfDisposal: quantity × price, capped at the held shares, whole value when absent', () => {
    expect(proceedsOfDisposal(sale(), xdem(), deps)).toBe(6000);
    expect(proceedsOfDisposal(sale({ quantity: 500 }), xdem(), deps)).toBe(12000);
    expect(proceedsOfDisposal(sale({ quantity: undefined }), xdem(), deps)).toBe(12000);
  });
});

describe('RP4 — «Rivedi il piano» (PP2–PP4)', () => {
  function afterThreeRates() {
    const { plan } = planOnF();
    for (const installment of plan.installments.filter((i) => i.index <= 3)) {
      installment.lines.forEach((l) => { l.status = 'executed'; l.transactionIds = ['t']; });
    }
    plan.disposals = [sale({ status: 'executed' })];
    const assets = byId(vwce(155), xdem(143), conto(28320));
    return { plan, assets };
  }
  const revision = (plan: AccumulationPlan, overrides = {}) => ({
    monthlyInflowEur: 800, reserveEur: 10000, remainingMonths: 7, positions: plan.positions, disposals: [], ...overrides,
  });

  it('PP2: k = 4, L 23.120, purchases 16.610 / 6.510, calendar, residual 20, months 10, one revision', () => {
    const { plan, assets } = afterThreeRates();
    const before = JSON.stringify(plan.installments.filter((i) => i.index <= 3));
    const result = buildRevisedPlan(plan, revision(plan), assets, FEBRUARY);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.firstIndex).toBe(4);
    // 28.320 − 10.000 + 800 × 6. Base 18.600 + 8.580 + 23.120 = 50.300: 35.210 − 18.600, 15.090 − 8.580.
    expect(result.liquidity.L).toBeCloseTo(23120, 2);
    const revised = result.plan;
    expect(JSON.stringify(revised.installments.filter((i) => i.index <= 3))).toBe(before);
    expect(revised.installments.map((i) => i.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(revised.installments[3].month).toBe('2027-02');
    // The first three rates left 105 € of VWCE (6.585 − 54 × 120) and 45 € of XDEM: 105 + 2.357,86 a month at 120 €
    // cumulates 20, 40, 59, 79, 99, 118, 138; 45 + 923,57 at 60 € 16, 31, 46, 62, 77, 93, 108. The 80 € left at the
    // end buy one more XDEM.
    expect([4, 5, 6, 7, 8, 9, 10].map((i) => qty(revised, i, 'pv'))).toEqual([20, 20, 19, 20, 20, 19, 20]);
    expect([4, 5, 6, 7, 8, 9, 10].map((i) => qty(revised, i, 'px'))).toEqual([16, 15, 15, 16, 15, 16, 16]);
    expect(revised.residualEur).toBeCloseTo(20, 2);
    expect(revised.months).toBe(10);
    expect(revised.revisions).toHaveLength(1);
    expect(revised.revisions![0]).toMatchObject({ fromIndex: 4, before: { monthlyInflowEur: 500, months: 10 } });
  });

  it('PP3: 10 months remaining → 13; 58 → months_range', () => {
    const { plan, assets } = afterThreeRates();
    const ok = buildRevisedPlan(plan, revision(plan, { remainingMonths: 10 }), assets, FEBRUARY);
    expect(ok.ok && ok.plan.months).toBe(13);
    const bad = buildRevisedPlan(plan, revision(plan, { remainingMonths: 58 }), assets, FEBRUARY);
    expect(bad).toEqual({ ok: false, issue: 'months_range' });
  });

  it('PP4: an installment with an executed line is not revised, k moves to the next', () => {
    const { plan, assets } = afterThreeRates();
    plan.installments[3].lines[0].status = 'executed';
    const result = buildRevisedPlan(plan, revision(plan, { remainingMonths: 6 }), assets, FEBRUARY);
    expect(result.ok && result.firstIndex).toBe(5);
  });

  it('nothing to revise when every installment is touched', () => {
    const { plan, assets } = afterThreeRates();
    for (const i of plan.installments) i.lines.forEach((l) => { l.status = 'skipped'; });
    expect(buildRevisedPlan(plan, revision(plan), assets, FEBRUARY)).toEqual({ ok: false, issue: 'nothing_to_revise' });
  });
});

describe('RP2 — validation (PP5) and seeding from the targeted sale (PP6)', () => {
  const draft = (disposals: PlanDisposal[]) => ({
    name: 'P', startMonth: '2026-11', months: 10, liquidity, positions, disposals,
  });

  it('PP5: a total sale of a position member is refused; a fractional quantity too', () => {
    const assets = byId(vwce(), xdem(), conto());
    const total = validateDraftAgainstAssets(draft([sale({ quantity: undefined })]), assets);
    expect(total.some((i) => i.code === 'disposal_full_on_position')).toBe(true);
    const all = validateDraftAgainstAssets(draft([sale({ quantity: 200 })]), assets);
    expect(all.some((i) => i.code === 'disposal_full_on_position')).toBe(true);
    const frac = validateDraftAgainstAssets(draft([sale({ quantity: 2.5 })]), assets);
    expect(frac.some((i) => i.code === 'disposal_quantity')).toBe(true);
    const partial = validateDraftAgainstAssets(draft([sale()]), assets);
    expect(partial).toEqual([]);
  });

  it('PP6: 6.916 € of XDEM at 60 € sells 115 shares (6.900 €); weight 0 is a total sale', () => {
    const assets = byId(vwce(), xdem(), conto());
    const kept = new Set(['vwce', 'xdem']);
    const [partial] = seedDisposalsFromSale([{ key: 'xdem', soldEur: 6916 }], kept, assets, deps);
    expect(partial).toMatchObject({ assetId: 'xdem', quantity: 115, estimatedProceedsEur: 6900 });
    const [whole] = seedDisposalsFromSale([{ key: 'xdem', soldEur: 6916 }], new Set(['vwce']), assets, deps);
    expect(whole.quantity).toBeUndefined();
    expect(whole.estimatedProceedsEur).toBe(12000);
    expect(seedDisposalsFromSale([{ key: 'xdem', soldEur: 30 }], kept, assets, deps)).toEqual([]);
  });
});

import {
  describeClosedPlanDrift,
  describeClosedPlanInstallments,
  describeClosedPlanInvested,
  describeClosedPlanPeriod,
  describeSuggestedInflow,
  suggestMonthlyInflow,
} from '@/lib/utils/accumulationNarrative';
import { selectClosedPlans, summarizeClosedPlan } from '@/lib/utils/accumuloSummary';
import type { AssetAllocationTarget } from '@/types/assets';

describe('RP6 — Piani conclusi (PP9)', () => {
  it('reads 6 / 6, 24.318 € su 24.500 €, the period and the largest final drift', () => {
    const { plan } = planOnF();
    const closed: AccumulationPlan = {
      ...plan,
      status: 'completed',
      name: 'PAC',
      startMonth: '2026-01',
      months: 6,
      liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 10000, monthlyInflowEur: 500 },
      disposals: [],
      baseline: {
        capturedAt: new Date(0), positionValuesEur: {}, pricesEur: {}, sourceCashEur: 31500,
        measurement: { measuredAt: new Date(0), classNotionalEur: {}, marketBaseEur: 1 },
      },
      installments: Array.from({ length: 6 }, (_, k) => ({
        index: k + 1,
        month: `2026-0${k + 1}`,
        carryInEur: {},
        lines: [{ positionId: 'pv', assetId: 'vwce', plannedQuantity: 1, priceEurAtPlan: 1, plannedAmountEur: 1, status: 'executed' as const, executedAmountEur: 24318 / 6 }],
        ...(k === 5 ? { measurement: { measuredAt: new Date(0), classNotionalEur: { equity: 60.6, bonds: 39.4 }, marketBaseEur: 100 } } : {}),
      })),
    };
    // 31.500 − 10.000 + 500 × 6 = 24.500
    const targets = { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } } as unknown as AssetAllocationTarget;
    const row = summarizeClosedPlan(closed, targets);
    expect(describeClosedPlanPeriod(row.startMonth, row.endMonth)).toBe('gen 2026 – giu 2026');
    expect(describeClosedPlanInstallments(row.closedCount, row.totalMonths, row.interrupted)).toBe('6 / 6');
    expect(describeClosedPlanInvested(row.investedEur, row.plannedEur)).toBe('24.318 € su 24.500 €');
    expect(describeClosedPlanDrift(row.finalDrift)).toBe('+0,6 pp su Azioni');
    expect(describeClosedPlanDrift(summarizeClosedPlan({ ...closed, installments: closed.installments.map((i) => ({ ...i, measurement: undefined })) }, targets).finalDrift)).toBe('—');
  });

  it('a cancelled plan reads «2 / 3 · interrotto»; the list is newest closure first', () => {
    expect(describeClosedPlanInstallments(2, 3, true)).toBe('2 / 3 · interrotto');
    const { plan } = planOnF();
    const a = { ...plan, id: 'a', status: 'completed' as const, closedAt: new Date('2026-01-01') };
    const b = { ...plan, id: 'b', status: 'cancelled' as const, closedAt: new Date('2026-06-01') };
    const open = { ...plan, id: 'c' };
    expect(selectClosedPlans([a, open, b]).map((p) => p.id)).toEqual(['b', 'a']);
  });
});

describe('RP7 — the suggested inflow (PP10)', () => {
  it('14.400 and 14.455 € a year both read 1200 € a month; 0 suggests nothing', () => {
    expect(suggestMonthlyInflow(14400)).toBe(1200);
    expect(suggestMonthlyInflow(14455)).toBe(1200);
    expect(suggestMonthlyInflow(0)).toBe(0);
    expect(describeSuggestedInflow(1200, 2025, false)).toBe('Il tuo risparmio medio è di 1200 € al mese (Cashflow 2025).');
    expect(describeSuggestedInflow(1200, 2026, true)).toBe('Il tuo risparmio medio è di 1200 € al mese (2026, finora).');
  });
});

import { applyWeightsToPositions, marketWeights, modelWeightMap } from '@/lib/utils/accumulationPlanUtils';
import type { ModelPortfolio } from '@/types/modelPortfolio';

describe('RP1 — «Parti da» (PP11)', () => {
  const model: ModelPortfolio = {
    userId: 'u1',
    origin: 'manual',
    updatedAt: new Date(0),
    weights: [
      { assetId: 'vwce', targetPercentage: 60 },
      { assetId: 'xdem', targetPercentage: 40 },
    ],
  };
  const ids = ['pv', 'px', 'pn'];
  const gen = () => ids.shift()!;
  const label = (id: string) => id.toUpperCase();

  it('a model VWCE 60 / XDEM 40 gives two positions at 60 and 40, even from empty seeds', () => {
    const seeded = applyWeightsToPositions([], modelWeightMap(model), new Set(), label, gen);
    expect(seeded.map((p) => [p.buyAssetId, p.targetPercentage])).toEqual([['vwce', 60], ['xdem', 40]]);
  });

  it('seeds at 0 for held instruments are re-weighted; an instrument outside the model stays at 0', () => {
    const extra: PlanPosition = { id: 'pe', label: 'EXTRA', targetPercentage: 0, memberAssetIds: ['extra'], buyAssetId: 'extra' };
    const out = applyWeightsToPositions([...positions.map((p) => ({ ...p, targetPercentage: 0 })), extra], modelWeightMap(model), new Set(), label);
    expect(out.map((p) => p.targetPercentage)).toEqual([60, 40, 0]);
  });

  it('«Pesi di oggi» on F gives 50 / 50 (before the sale)', () => {
    const weights = marketWeights([vwce(), xdem()], deps);
    expect(weights).toEqual({ vwce: 50, xdem: 50 });
    const thirds = marketWeights([vwce(100), xdem(100), makeAsset({ id: 'z', quantity: 100, currentPrice: 120 })], deps);
    expect(Object.values(thirds).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });

  it('a sold instrument never becomes a new position', () => {
    const out = applyWeightsToPositions([], { vwce: 100 }, new Set(['vwce']), label);
    expect(out).toEqual([]);
  });
});
