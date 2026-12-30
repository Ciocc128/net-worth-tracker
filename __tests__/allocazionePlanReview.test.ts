/**
 * Bilanciamento beside an active plan, on whole portfolios (doc/accumulo-semplice/README.md § 18, D1, D2, D3, B1): the
 * rows, the title, «Per classe» and the review's engine must say the same thing. Shares at 100 €, two installments,
 * January 2027 current, February's inflow in the end capital.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { RebalanceBand, RebalanceRule } from '@/lib/utils/allocationUtils';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { buildPageBandRows, resolvePlanEffects, selectCountedGaps, summarizeBandRows, summarizeClassGaps } from '@/lib/utils/allocazioneSummary';
import { buildAllocazioneVerdict, describeClassCure, describeClasses } from '@/lib/utils/allocazioneNarrative';
import { buildRebalanceReview } from '@/lib/utils/rebalanceReview';
import { describeIdleReviewHead, listReviewWarnings } from '@/lib/utils/reviewNarrative';
import { narrativeToText, type Narrative } from '@/lib/utils/narrative';

const plain = (narrative: Narrative | null) => narrativeToText(narrative ?? []).replace(/[\u00a0\u202f]/g, ' ');
const pp = (points: number): RebalanceBand => ({ type: 'fixed', pp: points });
const valueOf = (asset: Asset) => asset.quantity * asset.currentPrice;

interface Case {
  equity: number;
  bonds: number;
  cash: number;
  targets: { equity: number; bonds: number; cash: number | { fixed: number } };
  /** Shares bought in February. */
  buy: { equity?: number; bonds?: number };
  reserveEur: number;
  inflowEur: number;
  saved: RebalanceBand;
  trial?: RebalanceBand;
  model?: [number, number];
}

function read(input: Case) {
  const asset = (id: string, euro: number, assetClass: Asset['assetClass']) =>
    ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity: assetClass === 'cash' ? euro : euro / 100, currentPrice: assetClass === 'cash' ? 1 : 100 }) as Asset;
  const allAssets = [asset('E', input.equity, 'equity'), asset('O', input.bonds, 'bonds'), asset('conto', input.cash, 'cash')];
  const { cash } = input.targets;
  const targets = {
    equity: { targetPercentage: input.targets.equity },
    bonds: { targetPercentage: input.targets.bonds },
    cash: typeof cash === 'number' ? { targetPercentage: cash } : { targetPercentage: 0, useFixedAmount: true, fixedAmount: cash.fixed },
  } as unknown as AssetAllocationTarget;
  const line = (id: string, shares: number) => ({ positionId: `p${id}`, assetId: id, plannedQuantity: shares, priceEurAtPlan: 100, plannedAmountEur: shares * 100, status: 'planned' as const });
  const buys = [['E', input.buy.equity ?? 0], ['O', input.buy.bonds ?? 0]] as const;
  const total = buys.reduce((sum, [, shares]) => sum + shares, 0);
  const plan: AccumulationPlan = {
    id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2027-01', months: 2,
    liquidity: { sourceCashAssetIds: ['conto'], reserveEur: input.reserveEur, monthlyInflowEur: input.inflowEur },
    positions: buys.map(([id, shares]) => ({ id: `p${id}`, label: id, targetPercentage: total > 0 ? (shares / total) * 100 : 50, memberAssetIds: [id], buyAssetId: id })), disposals: [],
    installments: [
      { index: 1, month: '2027-01', lines: [], carryInEur: {} },
      { index: 2, month: '2027-02', lines: buys.filter(([, shares]) => shares > 0).map(([id, shares]) => line(id, shares)), carryInEur: {} },
    ],
    residualEur: 0, createdAt: new Date('2027-01-01'), updatedAt: new Date('2027-01-01'),
  };
  const rule: RebalanceRule = { band: input.saved, method: 'excessOnly' };
  const band = input.trial ?? input.saved;
  const allocation = compareAllocations(allAssets, targets);
  const effects = resolvePlanEffects({
    plan, currentIndex: 1, allAssets, targets, compare: compareAllocations,
    trial: { band, byAssetClass: allocation.byAssetClass }, saved: { band: rule.band, byAssetClass: allocation.byAssetClass },
  });
  const { counted, untargeted } = selectCountedGaps(summarizeClassGaps(allocation.byAssetClass), effects.page?.end);
  const rows = buildPageBandRows({ gaps: counted, band, rule, marketValue: allocation.marketValue, effects });
  const labels = untargeted.map((gap) => gap.label);
  const verdict = buildAllocazioneVerdict({ hasAssets: true, excludedValue: 0, bandRows: rows, untargetedClasses: labels, rule, leverage: null, nextMoney: null, orphans: [] });
  const model = input.model && ({ userId: 'u1', origin: 'manual', updatedAt: new Date(0), weights: [{ assetId: 'E', targetPercentage: input.model[0] }, { assetId: 'O', targetPercentage: input.model[1] }] } as ModelPortfolio);
  const review = buildRebalanceReview({
    date: '2027-01-15', cashInEur: 0, rule, allocation, assets: allAssets, model: model ?? null, losses: [], activePlan: effects.review ?? null,
    deps: { valueOf, priceOf: (asset: Asset) => asset.currentPrice },
  });
  return {
    rows, verdict, review, rule, effects, untargeted: labels,
    sentence: plain(verdict.sentence), perClasse: plain(describeClasses(rows, labels)),
    cure: (assetClass: string) => describeClassCure(rows.find((row) => row.assetClass === assetClass)!, rule),
  };
}

describe('D1: a class empty today that the plan leaves out of band', () => {
  // Cash 9.000 € under a fixed 10.000 €, so Azioni and Obbligazioni target 0 today. February: 12.000 €, cash 10.000
  // (83,33%, on target), Azioni 2.000 (16,67% against 8,33%), Obbligazioni 0 (against 8,33%).
  const page = read({ equity: 0, bonds: 0, cash: 9000, targets: { equity: 50, bonds: 50, cash: { fixed: 10000 } }, buy: { equity: 20 }, reserveEur: 10000, inflowEur: 3000, saved: pp(5) });

  it('the end of the plan, by hand', () => {
    const end = (assetClass: string) => page.rows.find((row) => row.assetClass === assetClass)!.planEnd!;
    expect(end('cash')).toMatchObject({ state: 'in' });
    expect(end('cash').percentage).toBeCloseTo(83.33, 2);
    expect(end('equity')).toMatchObject({ state: 'above' });
    expect(end('equity').percentage).toBeCloseTo(16.67, 2);
    expect(end('equity').targetPercentage).toBeCloseTo(8.33, 2);
    expect(end('bonds')).toMatchObject({ percentage: 0, state: 'below' });
    expect(page.effects.page?.inBand).toEqual({ inBand: 1, total: 3 });
  });

  it('the title does not promise the reentry, and the counts are on three classes', () => {
    expect(page.verdict.headline).toBe('Liquidità sotto la banda: il piano non basta.');
    expect(page.verdict.tone).toBe('warning');
    expect(summarizeBandRows(page.rows).total).toBe(3);
    expect(page.perClasse).toBe('Una classe su tre è fuori banda. Sotto trovi dove la porta il piano. Azioni e Obbligazioni sono in banda oggi, ma il piano le porta fuori.');
    expect(page.cure('equity')).toBe('con il piano: 16,7% a febbraio 2027, sopra la banda');
  });
});

describe('D2: a class held without a target', () => {
  // 20.000 €: Azioni 45%, Obbligazioni 45%, cash 10% with target 0. February: 100 € each, 9.100 / 20.200 = 45,05%.
  const page = read({ equity: 9000, bonds: 9000, cash: 2000, targets: { equity: 50, bonds: 50, cash: 0 }, buy: { equity: 1, bonds: 1 }, reserveEur: 2000, inflowEur: 200, saved: pp(5) });

  it('is named apart: out of the counts, and never sold', () => {
    expect(page.effects.page?.inBand).toEqual({ inBand: 2, total: 2 });
    expect(summarizeBandRows(page.rows)).toMatchObject({ inBand: 2, total: 2 });
    expect(page.untargeted).toEqual(['Liquidità']);
    expect(page.verdict.headline).toBe('Tutte le classi sono in banda.');
    expect(page.sentence).toContain('Liquidità non ha un target.');
    expect(page.sentence).not.toContain('vend');
    expect(page.perClasse).toMatch(/^Tutte e due le classi sono in banda.* Liquidità non ha un target\.$/);
  });

  it('and the review agrees: no order, no class above the band', () => {
    expect(page.review.orders).toEqual([]);
    expect(plain(describeIdleReviewHead(page.review, '2027-03-31', page.rule))).toContain('nessuna classe è sopra la banda');
  });
});

describe('B1: the band being tried never decides what the review sells (D-SP15)', () => {
  // 100.000 €: Azioni 76% against 70%. February buys 4.000 € of Obbligazioni: 76.000 / 104.000 = 73,08%.
  const base = { equity: 76000, bonds: 24000, cash: 0, targets: { equity: 70, bonds: 30, cash: 0 }, buy: { bonds: 40 }, reserveEur: 0, inflowEur: 4000 };
  const soldEur = (page: ReturnType<typeof read>) => page.review.orders.filter((order) => order.side === 'sell').reduce((sum, order) => sum + order.amountEur, 0);

  it('saved ±2, trial ±5: the plan is enough on the trial, and the sale of the rule is still said', () => {
    const page = read({ ...base, saved: pp(2), trial: pp(5) });
    // Half of ±2 is 71%: 5 points of 100.000 €.
    expect(soldEur(page)).toBe(5000);
    expect(page.verdict.headline).toContain('riporta in banda da febbraio 2027');
    expect(page.sentence).toContain('Con la tua regola, però, alla revisione le azioni si vendono fino a metà banda, 5.000 € di esposizione.');
    expect(plain(page.verdict.sentence.slice(0, page.verdict.leadLength))).toContain('5.000 €');
    expect(page.verdict.tone).toBe('warning');
    expect(page.cure('equity')).toContain('con la tua regola alla revisione si vende');
  });

  it('saved ±5, trial ±2: the plan is not enough on the trial, and no sale is announced', () => {
    const page = read({ ...base, saved: pp(5), trial: pp(2) });
    expect(soldEur(page)).toBe(0);
    expect(page.verdict.headline).toContain('il piano non basta');
    expect(page.sentence).toContain('con la tua regola alla revisione non si vende');
    expect(page.sentence).not.toContain('5.000 €');
    expect(page.cure('equity')).toMatch(/^con la tua regola alla revisione non si vende/);
  });

  it('a trial that puts every class in band still says the sale', () => {
    const page = read({ ...base, saved: pp(2), trial: pp(10) });
    expect(page.verdict.headline).toBe('Tutte le classi sono in banda.');
    expect(page.sentence).toContain('5.000 € di esposizione');
    expect(page.verdict.tone).toBe('warning');
  });

  it('on the saved band nothing is said twice', () => {
    const page = read({ ...base, saved: pp(2) });
    expect(page.sentence).toContain('alla revisione si vende fino a metà banda, 5.000 € di esposizione');
    expect(page.sentence).not.toContain('Con la tua regola');
  });
});

describe('D3: the idle review keeps its warnings (D-SP36)', () => {
  it('a model that does not translate the targets is still said', () => {
    const page = read({ equity: 5000, bonds: 5000, cash: 0, targets: { equity: 50, bonds: 50, cash: 0 }, buy: { equity: 1, bonds: 1 }, reserveEur: 0, inflowEur: 200, saved: pp(5), model: [100, 0] });
    expect(page.review.orders).toEqual([]);
    expect(listReviewWarnings(page.review)).toEqual(['Il portafoglio modello non traduce i target per classe: rivedilo in Strategia.']);
  });

  it('the head’s own sentence and the carry-forward row’s are not repeated', () => {
    expect(listReviewWarnings({ warnings: ['noModel', 'expiringLosses'] })).toEqual([]);
  });
});
