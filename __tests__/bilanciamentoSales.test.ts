/**
 * Bilanciamento and the emails WITHOUT an active plan (doc/specs/vendite-bilanciamento.md § 4, D-BV1–3): a sale is
 * announced only if the review's engine proposes it, for the engine's amount. Shares at 100 € unless said, 20.000 €.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import type { Asset, AssetAllocationTarget, MonthlySnapshot } from '@/types/assets';
import type { SavedReviewOrder } from '@/types/rebalanceReview';
import type { RebalanceBand, RebalanceRule } from '@/lib/utils/allocationUtils';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { buildPageBandRows, selectCountedGaps, summarizeBandRows, summarizeClassGaps } from '@/lib/utils/allocazioneSummary';
import { buildAllocazioneVerdict, describeBalance, describeClassCure, describeClasses } from '@/lib/utils/allocazioneNarrative';
import { buildRebalanceReview } from '@/lib/utils/rebalanceReview';
import { summarizeEmailAllocation } from '@/lib/utils/emailPortfolio';
import { narrativeToText, type Narrative } from '@/lib/utils/narrative';

const plain = (narrative: Narrative | null) => narrativeToText(narrative ?? []).replace(/[\u00a0\u202f]/g, ' ');
const pp = (points: number): RebalanceBand => ({ type: 'fixed', pp: points });

interface Case {
  /** Euro of Azioni, Obbligazioni and Liquidità, and their targets. */
  euro: [number, number, number];
  targets: [number, number, number];
  saved: number;
  trial?: number;
  equityPrice?: number;
  method?: RebalanceRule['method'];
  minSaleEur?: number;
  openOrders?: SavedReviewOrder[];
}

function read(input: Case) {
  const asset = (id: string, euro: number, assetClass: Asset['assetClass'], price: number) =>
    ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity: euro / price, currentPrice: price }) as Asset;
  const assets = [asset('E', input.euro[0], 'equity', input.equityPrice ?? 100), asset('O', input.euro[1], 'bonds', 100), asset('conto', input.euro[2], 'cash', 1)];
  const targets = { equity: { targetPercentage: input.targets[0] }, bonds: { targetPercentage: input.targets[1] }, cash: { targetPercentage: input.targets[2] } } as unknown as AssetAllocationTarget;
  const rule: RebalanceRule = { band: pp(input.saved), method: input.method ?? 'excessOnly', ...(input.minSaleEur ? { minSaleEur: input.minSaleEur } : {}) };
  const band = pp(input.trial ?? input.saved);
  const allocation = compareAllocations(assets, targets);
  const review = buildRebalanceReview({
    date: '2027-01-15', cashInEur: 0, rule, allocation, assets, model: null, losses: [], activePlan: null,
    deps: { valueOf: (item) => item.quantity * item.currentPrice, priceOf: (item) => item.currentPrice },
  });
  const { counted, untargeted } = selectCountedGaps(summarizeClassGaps(allocation.byAssetClass));
  const rows = buildPageBandRows({ gaps: counted, band, rule, marketValue: allocation.marketValue, review, openOrders: input.openOrders });
  const labels = untargeted.map((gap) => gap.label);
  const verdict = buildAllocazioneVerdict({ hasAssets: true, excludedValue: 0, bandRows: rows, untargetedClasses: labels, rule, leverage: null, nextMoney: null, orphans: [] });
  const byAsset = assets.filter((item) => item.quantity > 0).map((item) => ({ assetId: item.id, ticker: item.id, name: item.name, quantity: item.quantity, price: item.currentPrice, totalValue: item.quantity * item.currentPrice }));
  const email = summarizeEmailAllocation({
    assets, snapshot: { byAsset } as Pick<MonthlySnapshot, 'byAsset'>, targets, fromGoals: false, rule,
    review: { date: '2026-12-31', model: null, losses: [], openOrders: input.openOrders },
  })!;
  return {
    sales: review.orders.filter((order) => order.side === 'sell').map((order) => [order.assetId, order.amountEur]),
    headline: verdict.headline, tone: verdict.tone, sentence: plain(verdict.sentence), perClasse: plain(describeClasses(rows, labels)),
    summary: summarizeBandRows(rows), untargeted: labels, email, emailReading: plain(describeClasses(email.bandRows, email.untargeted)),
    cure: (assetClass: string) => describeClassCure(rows.find((row) => row.assetClass === assetClass)!, rule).replace(/[\u00a0\u202f]/g, ' '),
  };
}

const openSale = (status: SavedReviewOrder['status']) =>
  [{ seq: 1, side: 'sell', assetId: 'E', quantity: 20, priceEur: 100, amountEur: 2000, status, reason: { kind: 'sellToHalfBand', assetClass: 'equity', fromPct: 65, toPct: 55 } }] as SavedReviewOrder[];

describe('A: a class held without a target', () => {
  // Liquidità 2.000 / 20.000 = 10% with target 0: the engine never sells it. Azioni and Obbligazioni 45% against 50%, on
  // the edge of ±5, which is inside. Before: (10 − 2,5)% × 20.000 = 1.500 € announced, 2 classes in band out of 3.
  const page = read({ euro: [9000, 9000, 2000], targets: [50, 50, 0], saved: 5 });

  it('is out of the counts and never sold, on the page', () => {
    expect(page.sales).toEqual([]);
    expect(page.headline).toBe('Tutte le classi sono in banda.');
    expect(page.sentence).toContain('Liquidità non ha un target.');
    expect(page.sentence).not.toContain('vend');
    expect(page.summary).toMatchObject({ inBand: 2, total: 2 });
  });

  it('is out of the judgements of the email', () => {
    expect(page.emailReading).toMatch(/^Tutte e due le classi sono in banda.* Liquidità non ha un target\.$/);
    expect(page.email.untargeted).toEqual(['Liquidità']);
    expect(page.email.offTarget).toEqual([]);
    // Its money is still listed.
    expect(page.email.classes.map((gap) => gap.assetClass)).toContain('cash');
  });
});

describe('B: a trial band tighter than the rule', () => {
  // Azioni 11.600 / 20.000 = 58%, 8 points over: outside the ±5 being tried, inside the saved ±10.
  const page = read({ euro: [11600, 8400, 0], targets: [50, 50, 0], saved: 10, trial: 5 });

  it('shows the class out of the trial band and announces no sale', () => {
    expect(page.sales).toEqual([]);
    expect(page.summary).toMatchObject({ inBand: 0, total: 2 });
    expect(page.headline).not.toContain('vendita alla');
    expect(page.cure('equity')).toBe('con la tua regola alla revisione non si vende');
    expect(page.sentence).toContain('con la tua regola alla revisione non si vende');
  });

  it('names the trial in the title when the class above leads it', () => {
    // 42 / 29 / 29 against 34 / 33 / 33: +8, −4, −4. Only Azioni is out of ±5.
    const alone = read({ euro: [8400, 5800, 5800], targets: [34, 33, 33], saved: 10, trial: 5 });
    expect(alone.headline).toBe('Azioni sopra la banda di prova: con la tua regola nessuna vendita.');
    expect(alone.tone).toBe('neutral');
  });
});

describe('C: a trial band wider than the rule', () => {
  // Azioni 65%, 15 over: inside the ±20 being tried; the rule sells (15 − 2,5)% × 20.000 = 2.500 €, 25 shares.
  const page = read({ euro: [13000, 7000, 0], targets: [50, 50, 0], saved: 5, trial: 20 });

  it('says the sale that the saved rule makes', () => {
    expect(page.sales).toEqual([['E', 2500]]);
    expect(page.summary).toMatchObject({ inBand: 2, total: 2 });
    expect(page.sentence).toContain('Con la tua regola, però, alla revisione le azioni si vendono fino a metà banda, 2.500 € di esposizione.');
    expect(page.tone).toBe('warning');
  });
});

describe('D: too much cash, with a target', () => {
  // Liquidità 4.000 / 20.000 = 20% against 10%, outside ±5; an account is not an instrument the review can sell.
  const input: Case = { euro: [8000, 8000, 4000], targets: [45, 45, 10], saved: 5 };

  it.each(['excessOnly', 'trade'] as const)('announces no sale of an account (%s)', (method) => {
    const page = read({ ...input, method });
    expect(page.sales).toEqual([]);
    expect(page.headline).toBe('Liquidità sopra la banda: nessuna vendita alla revisione.');
    expect(page.summary).toMatchObject({ inBand: 2, total: 3 });
    expect(page.perClasse).toContain("Liquidità è sopra la banda: alla revisione non si vende, non c'è uno strumento da vendere.");
    expect(page.emailReading).toBe(page.perClasse);
  });
});

describe('E: whole shares', () => {
  it("prints the order's amount, not the theoretical one", () => {
    // 2.500 € of excess at 1.625 € a share: 1,53 → 1 share, 1.625 €.
    const page = read({ euro: [13000, 7000, 0], targets: [50, 50, 0], saved: 5, equityPrice: 1625 });
    expect(page.sales).toEqual([['E', 1625]]);
    expect(page.headline).toBe('Azioni sopra la banda: vendita alla prossima revisione.');
    expect(page.sentence).toContain('1.625 € di esposizione');
    expect(page.sentence).not.toContain('2.500 €');
  });

  it('says the order stays under the minimum when one share is under it', () => {
    // 2.500 € is over a minimum of 2.000 €, but one share at 1.625 € is not.
    const page = read({ euro: [13000, 7000, 0], targets: [50, 50, 0], saved: 5, equityPrice: 1625, minSaleEur: 2000 });
    expect(page.sales).toEqual([]);
    expect(page.headline).toBe("Azioni sopra la banda, sotto l'ordine minimo: nessuna vendita.");
    expect(page.sentence).toContain('il minimo di 2.000 €');
    // The reading does not know the account's minimum: it must not print the default one.
    expect(page.perClasse).toContain("Azioni è sopra la banda: la vendita resterebbe sotto l'ordine minimo: nessuna vendita.");
  });
});

describe('a confirmed review still open', () => {
  const input: Case = { euro: [13000, 7000, 0], targets: [50, 50, 0], saved: 5 };

  it('announces its order, not the new proposal', () => {
    const page = read({ ...input, openOrders: openSale('todo') });
    expect(page.headline).toBe('Azioni sopra la banda: vendita confermata, da registrare.');
    expect(page.sentence).toContain('la revisione confermata vende 2.000 €, ancora da registrare');
    expect(page.sentence).not.toContain('2.500 €');
    expect(page.emailReading).toContain('la revisione confermata vende 2.000 €, da registrare');
  });

  it('announces nothing more once its sale is registered', () => {
    expect(read({ ...input, openOrders: openSale('executed') }).headline).toBe("Azioni sopra la banda: nessun'altra vendita da registrare.");
  });
});

describe('no class has a target', () => {
  it('does not say that every class is in band', () => {
    const page = read({ euro: [13000, 7000, 0], targets: [0, 0, 0], saved: 5 });
    expect(page.headline).toBe('Nessuna classe ha un target.');
    expect(page.tone).toBe('neutral');
    expect(page.perClasse).toBe('Nessuna classe ha un target.');
    const balance = plain(describeBalance({ marketValue: 20000, misallocationPct: 50, leverageGapPp: 0, above: [], below: [], classCount: 0, band: pp(5) }));
    expect(balance).toMatch(/; nessuna classe ha un target\.$/);
  });
});
