/**
 * Bilanciamento beside an active plan, on whole portfolios (doc/accumulo-semplice/README.md § 18, D1, D2, D3, B1, R1–R3, N1–N3): the
 * rows, the title, «Per classe» and the review's engine must say the same thing. Shares at 100 €, two installments,
 * January 2027 current, February's inflow in the end capital.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { SavedReviewOrder } from '@/types/rebalanceReview';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { RebalanceBand, RebalanceRule } from '@/lib/utils/allocationUtils';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { buildPageBandRows, hasAboveWithoutTarget, resolvePlanEffects, selectCountedGaps, summarizeBandRows, summarizeClassGaps } from '@/lib/utils/allocazioneSummary';
import { buildAllocazioneVerdict, describeClassCure, describeClasses } from '@/lib/utils/allocazioneNarrative';
import { describePlanDestination } from '@/lib/utils/accumulationNarrative';
import { classesWithTarget, countInBand, selectClassStripRows } from '@/lib/utils/accumulationPlanUtils';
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
  method?: RebalanceRule['method'];
  /** Price of a share of Azioni; 100 € without it. */
  equityPrice?: number;
  /** The orders of a review already confirmed. */
  openOrders?: SavedReviewOrder[];
  trial?: RebalanceBand;
  model?: [number, number];
}

function read(input: Case) {
  const priceOf = (id: string) => (id === 'conto' ? 1 : id === 'E' ? (input.equityPrice ?? 100) : 100);
  const asset = (id: string, euro: number, assetClass: Asset['assetClass']) =>
    ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity: euro / priceOf(id), currentPrice: priceOf(id) }) as Asset;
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
  const rule: RebalanceRule = { band: input.saved, method: input.method ?? 'excessOnly' };
  const band = input.trial ?? input.saved;
  const allocation = compareAllocations(allAssets, targets);
  const effects = resolvePlanEffects({
    plan, currentIndex: 1, allAssets, targets, compare: compareAllocations,
    trial: { band, byAssetClass: allocation.byAssetClass }, saved: { band: rule.band, byAssetClass: allocation.byAssetClass },
  });
  const model = input.model && ({ userId: 'u1', origin: 'manual', updatedAt: new Date(0), weights: [{ assetId: 'E', targetPercentage: input.model[0] }, { assetId: 'O', targetPercentage: input.model[1] }] } as ModelPortfolio);
  const review = buildRebalanceReview({
    date: '2027-01-15', cashInEur: 0, rule, allocation, assets: allAssets, model: model ?? null, losses: [], activePlan: effects.review ?? null,
    deps: { valueOf, priceOf: (asset: Asset) => asset.currentPrice },
  });
  const counts = classesWithTarget(Object.fromEntries(Object.entries(allocation.byAssetClass).map(([key, data]) => [key, { currentPct: 0, targetPct: data.targetPercentage, driftPp: 0, outOfBand: false }])), effects.page?.end.byClass);
  const { counted, untargeted } = selectCountedGaps(summarizeClassGaps(allocation.byAssetClass), counts);
  const rows = buildPageBandRows({ gaps: counted, band, rule, marketValue: allocation.marketValue, effect: effects.page, review, openOrders: input.openOrders });
  const labels = untargeted.map((gap) => gap.label);
  const verdict = buildAllocazioneVerdict({ hasAssets: true, excludedValue: 0, bandRows: rows, untargetedClasses: labels, rule, leverage: null, nextMoney: null, orphans: [] });
  return {
    rows, verdict, review, rule, inBandAtEnd: countInBand(effects.page!.end, counts), untargeted: labels,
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
    expect(page.inBandAtEnd).toEqual({ inBand: 1, total: 3 });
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
    expect(page.inBandAtEnd).toEqual({ inBand: 2, total: 2 });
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

describe('R1: a sale the engine refuses is never announced', () => {
  const targets = { equity: 70, bonds: 30, cash: 0 };

  it('«Taglia il sovrappeso»: 1.000 € in theory, two shares of 400 € in fact, under the minimum', () => {
    // 20.000 €, Azioni 76%: half of ±2 is 71%, 5 points = 1.000 € = 2 shares = 800 €. February: 15.200 / 20.800 = 73,08%.
    const base = { equity: 15200, bonds: 4800, cash: 0, targets, buy: { bonds: 8 }, reserveEur: 0, inflowEur: 800, equityPrice: 400, saved: pp(2) };
    const page = read({ ...base, trial: pp(5) });
    expect(page.review.orders).toEqual([]);
    expect(page.review.skipped).toEqual([{ assetClass: 'equity', why: 'belowMinimum' }]);
    expect(page.sentence).not.toContain('vend');
    expect(page.cure('equity')).toBe('rientra con il piano da febbraio 2027, 73,1% a fine piano');
    expect(page.verdict.tone).toBe('neutral');
    // On the saved band the class stays out, and the reason is the engine's.
    const saved = read(base);
    expect(saved.sentence).toContain("alla revisione non si vende, l'ordine resterebbe sotto il minimo di 1.000 €");
    expect(saved.sentence).not.toContain('di esposizione');
  });

  it('«Riporta al target»: 600 € to the target, under the minimum', () => {
    const base = { equity: 7600, bonds: 2400, cash: 0, targets, buy: { bonds: 4 }, reserveEur: 0, inflowEur: 400, saved: pp(2), method: 'trade' as const };
    expect(read(base).review.orders).toEqual([]);
    expect(read({ ...base, trial: pp(5) }).sentence).not.toContain('vend');
    expect(read(base).sentence).toContain('alla revisione non si vende');
    expect(read(base).rows.some((row) => row.cure === 'sellToTarget')).toBe(false);
  });

  it('the amount said is the one the whole shares make', () => {
    // 100.000 €, 5 points = 5.000 € = 12 shares of 400 € = 4.800 €.
    const page = read({ equity: 76000, bonds: 24000, cash: 0, targets, buy: { bonds: 40 }, reserveEur: 0, inflowEur: 4000, equityPrice: 400, saved: pp(2) });
    expect(page.review.orders[0].amountEur).toBe(4800);
    expect(page.sentence).toContain('alla revisione si vende fino a metà banda, 4.800 € di esposizione');
  });

  it('«Solo versamenti» never says a sale', () => {
    const page = read({ equity: 76000, bonds: 24000, cash: 0, targets, buy: { bonds: 40 }, reserveEur: 0, inflowEur: 4000, saved: pp(5), trial: pp(2), method: 'contributionsOnly' });
    expect(page.review.orders).toEqual([]);
    expect(page.sentence).toContain('nessuna vendita');
  });
});

describe('R2: a class held with a target of 0 today and a positive one at the end', () => {
  it('counts at the end, and is not sold today', () => {
    // 9.000 € under a fixed 10.000 € of cash: Azioni 33,3% against 0. February: 14.000 €, Azioni 21,43% against 14,29%.
    const page = read({ equity: 3000, bonds: 0, cash: 6000, targets: { equity: 50, bonds: 50, cash: { fixed: 10000 } }, buy: { bonds: 10 }, reserveEur: 10000, inflowEur: 5000, saved: pp(5) });
    expect(page.rows.find((row) => row.assetClass === 'equity')!.planEnd!.targetPercentage).toBeCloseTo(14.29, 2);
    expect(summarizeBandRows(page.rows).total).toBe(3);
    expect(page.review.orders).toEqual([]);
    expect(page.sentence).toContain('oggi il target è 0%, quindi alla revisione non si vende');
    expect(page.sentence).not.toContain('di esposizione');
    expect(page.cure('equity')).toMatch(/^oggi il target è 0%, quindi alla revisione non si vende · con il piano: 21,4%/);
    expect(plain(describeIdleReviewHead(page.review, '2027-03-31', page.rule, { aboveWithoutTarget: true }))).toContain('nessuna classe con un target oggi è sopra la banda');
  });

  it('N3: one that the plan brings back is still above today, and still has no target', () => {
    // February 16.000 €: Azioni 18,75% against 18,75%.
    const page = read({ equity: 3000, bonds: 0, cash: 6000, targets: { equity: 50, bonds: 50, cash: { fixed: 10000 } }, buy: { bonds: 30 }, reserveEur: 10000, inflowEur: 7000, saved: pp(5) });
    const equity = page.rows.find((row) => row.assetClass === 'equity')!;
    expect(equity).toMatchObject({ cure: 'reenter', state: 'above' });
    expect(hasAboveWithoutTarget(page.rows)).toBe(true);
  });
});

describe('N1: once a review is confirmed, its orders are the ones said', () => {
  // Azioni 760 shares, half of ±2 at 100 € = 50 shares; the price then goes to 110 €: a new proposal would sell 65.
  const base = { equity: 76000, bonds: 24000, cash: 0, targets: { equity: 70, bonds: 30, cash: 0 }, buy: { bonds: 40 }, reserveEur: 0, inflowEur: 4000, saved: pp(2) };
  const confirmed = read(base).review.orders.map((order) => ({ ...order, status: 'todo' as const }));
  const risen = { ...base, equity: 83600, equityPrice: 110 };

  it('the amount is the open order’s, not the new proposal’s', () => {
    expect(confirmed.map((order) => [order.quantity, order.amountEur])).toEqual([[50, 5000]]);
    const page = read({ ...risen, openOrders: confirmed });
    expect(page.review.orders[0].amountEur).toBe(7150);
    expect(page.sentence).toContain('la revisione confermata vende 5.000 €, ancora da registrare');
    expect(page.sentence).not.toContain('7.150');
    expect(page.cure('equity')).toMatch(/^la revisione confermata vende 5\.000\s€, da registrare/);
    expect(page.verdict.tone).toBe('warning');
  });

  it('on a trial that brings the class back the open order is still said', () => {
    const page = read({ ...risen, trial: pp(10), openOrders: confirmed });
    expect(page.sentence).toContain('La revisione confermata ha ancora da registrare 5.000 € di vendite per le azioni.');
  });

  it('N4: where the plan ends below a trial band, no advice against selling beside the confirmed sale', () => {
    // The price goes to 83 € instead: 63.080 of 87.080 = 72,4% today, 69,3% at the end, under 70 − 0,5.
    const fallen = { ...base, equity: 63080, equityPrice: 83, trial: pp(0.5) };
    const page = read({ ...fallen, openOrders: confirmed });
    expect(page.rows.find((row) => row.assetClass === 'equity')?.cure).toBe('endsBelow');
    expect(page.sentence).toContain('quindi conviene cambiare il piano.');
    expect(page.sentence).toContain('da registrare 5.000 € di vendite per le azioni.');
    expect(page.sentence).not.toContain('non vendere');
    expect(page.cure('equity')).toMatch(/^si cambia il piano, una vendita confermata è da registrare/);
    expect(read(fallen).sentence).toContain('conviene cambiare il piano, non vendere');
  });

  it('registered or skipped, it sells nothing more', () => {
    const page = read({ ...risen, openOrders: confirmed.map((order) => ({ ...order, status: 'skipped' as const })) });
    expect(page.sentence).toContain('la revisione confermata non ha altre vendite da registrare');
    expect(page.sentence).not.toMatch(/5\.000|7\.150/);
  });
});

describe('R3: one denominator, the classes with a target today or at the end', () => {
  it('a class that loses its target on the way stays in both counts', () => {
    // Today 12.000 €, cash fixed at 10.000: 83,33 · 8,33 · 8,33. At the end 10.000 €: cash 90% against 100%, bonds 10% against 0.
    const entry = (currentPct: number, targetPct: number) => ({ currentPct, targetPct, driftPp: currentPct - targetPct, outOfBand: Math.abs(currentPct - targetPct) > 5 });
    const today = { cash: entry(75, 83.33), equity: entry(25, 8.33), bonds: entry(0, 8.33) };
    const end = { index: 2, month: '2027-02' as const, source: 'projected' as const, byClass: { cash: entry(90, 100), equity: entry(0, 0), bonds: entry(10, 0) } };
    const gaps = Object.entries(today).map(([assetClass, e]) => ({ assetClass, label: assetClass, currentPercentage: e.currentPct, targetPercentage: e.targetPct, differencePp: e.driftPp, differenceValue: 0, currentValue: e.currentPct * 120, action: 'OK' as const, dormant: false }));
    const count = countInBand(end, classesWithTarget(today, end.byClass));
    expect(count).toEqual({ inBand: 1, total: 3 });
    expect(selectCountedGaps(gaps, classesWithTarget(today, end.byClass)).counted).toHaveLength(count.total);
    const strip = selectClassStripRows([end], today, 1, pp(5), classesWithTarget(today, end.byClass));
    expect(plain(describePlanDestination(strip, count))).toBe('A fine piano 1 classe su 3 è in banda: Obbligazioni finisce sopra, Liquidità resta sotto.');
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
