/**
 * RC2 — the rebalance review (doc/ribilanciamento-2027/revisione-trimestrale.md § 5.5–5.7, § 8, § 9.2).
 * Invented, round figures (WORKFLOW.md rule 7); every expected value is worked out by hand in the comment
 * above its assertion, never copied from the code's output.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import { compareAllocations } from '@/lib/utils/allocationComparison';
import { buildRebalanceReview, rankSaleCandidates, type ReviewInput, type SaleCandidate } from '@/lib/utils/rebalanceReview';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';
import type { Asset, AssetAllocationTarget, TaxLossRow } from '@/types/assets';
import type { ModelPortfolioWeight } from '@/types/modelPortfolio';

function makeAsset(id: string, overrides: Partial<Asset> = {}): Asset {
  return {
    id,
    userId: 'u1',
    ticker: id,
    name: id,
    type: 'etf',
    assetClass: 'equity',
    currency: 'EUR',
    quantity: 1,
    currentPrice: 100,
    averageCost: 100,
    taxRate: 26,
    lastPriceUpdate: new Date(0),
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

const deps = { valueOf: (asset: Asset) => asset.quantity * asset.currentPrice, priceOf: (asset: Asset) => asset.currentPrice };

const EXCESS_ONLY: RebalanceRule = { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 };
const LOSS_2023: TaxLossRow = { id: 'r2023', year: 2023, amountEur: 300 };

const weights = (entries: Record<string, number>): ModelPortfolioWeight[] =>
  Object.entries(entries).map(([assetId, targetPercentage]) => ({ assetId, targetPercentage }));

function review(overrides: Partial<ReviewInput> & { assets: Asset[]; targets: AssetAllocationTarget }): ReturnType<typeof buildRebalanceReview> {
  const { targets, ...rest } = overrides;
  return buildRebalanceReview({
    date: '2027-03-31',
    cashInEur: 0,
    rule: EXCESS_ONLY,
    allocation: compareAllocations(overrides.assets, targets),
    model: null,
    losses: [],
    activePlan: null,
    deps,
    ...rest,
  });
}

// ─── The portfolio of the sketches (P-C1, § 9.2) ──────────────────────────────────────────────
//
// Six instruments, M = 120.000 €, targets Azioni 70 · Obbligazioni 20 · Trend 20 · Materie prime 10 · Carry 10
// (Σ 130: the portfolio is leveraged by AZ2, a 2× equity ETF). Values and exposure on M:
//   AZ   144 × 100 = 14.400  → Azioni 14.400
//   AZ2  180 × 200 = 36.000  → Azioni 72.000 (2×)        Azioni 86.400 / 120.000 = 72,0%  (70 ± 5: in)
//   OBB  240 × 100 = 24.000  → Obbligazioni 20,0%                                         (20 ± 5: in)
//   TRD  540 ×  40 = 21.600  → Trend 18,0%                                                (20 ± 5: in)
//   ORO  312 ×  50 = 15.600  → Materie prime 13,0%  (10 ± 2,5: ABOVE, 13 > 12,5)
//   CRY  336 ×  25 =  8.400  → Carry 7,0%           (10 ± 2,5: below, 7 < 7,5)
// ORO is an ETC saved as `etf`, its treatment confirmed by hand as `other`; cost 40 €.
// Model (market weights, Σ 100): AZ 10, AZ2 30, OBB 20, TRD 20, ORO 10, CRY 10 → mix Azioni 10 + 60 = 70, the rest
// equal to the targets: coherent.
const AZ = makeAsset('AZ', { quantity: 144, currentPrice: 100, averageCost: 80 });
const AZ2 = makeAsset('AZ2', { quantity: 180, currentPrice: 200, averageCost: 150, leverageRatio: 2 });
const OBB = makeAsset('OBB', { assetClass: 'bonds', quantity: 240, currentPrice: 100, averageCost: 100 });
const TRD = makeAsset('TRD', { assetClass: 'trendFollowing', quantity: 540, currentPrice: 40, averageCost: 40 });
const ORO = makeAsset('ORO', { assetClass: 'commodity', quantity: 312, currentPrice: 50, averageCost: 40, taxTreatment: 'other' });
const CRY = makeAsset('CRY', { assetClass: 'carry', quantity: 336, currentPrice: 25, averageCost: 25 });
const SKETCH = [AZ, AZ2, OBB, TRD, ORO, CRY];
const SKETCH_TARGETS: AssetAllocationTarget = {
  equity: { targetPercentage: 70 },
  bonds: { targetPercentage: 20 },
  trendFollowing: { targetPercentage: 20 },
  commodity: { targetPercentage: 10 },
  carry: { targetPercentage: 10 },
};
const SKETCH_MODEL = { weights: weights({ AZ: 10, AZ2: 30, OBB: 20, TRD: 20, ORO: 10, CRY: 10 }) };

describe('buildRebalanceReview — the portfolio of the sketches', () => {
  // Sale (criterion 1): E = (13 − 11,25)/100 × 120.000 = 2.100 € of exposure; ORO is 1× → 2.100 € of capital,
  // 2.100 / 50 = 42 shares. Tax (criterion 3): gain 42 × (50 − 40) = 420; the 2023 row covers 300, taxable 120 ×
  // 26% = 31,20 €, carry-forward left 0.
  // Cash K = 3.000 + 2.100 − 31,20 = 5.068,80. Base after the sales B' = 117.900 + 5.068,80 = 122.968,80.
  // Gaps w × B' − V: CRY 0,10 × 122.968,80 − 8.400 = 3.896,88 · TRD 0,20 × B' − 21.600 = 2.993,76 ·
  // AZ2 0,30 × B' − 36.000 = 890,64 · OBB 593,76 · AZ and ORO negative. The two largest: CRY, TRD.
  // CRY: min(3.896,88; 5.068,80) / 25 → 155 shares = 3.875 €; left 1.193,80.
  // TRD: min(2.993,76; 1.193,80) / 40 → 29 shares = 1.160 € (≥ 1.000); left 33,80 €.
  const result = review({ assets: SKETCH, targets: SKETCH_TARGETS, cashInEur: 3000, model: SKETCH_MODEL, losses: [LOSS_2023] });

  it('sells 42 ORO with 31,20 € of tax, then buys 155 CRY and 29 TRD, 33,80 € left', () => {
    expect(result.orders.map((o) => [o.seq, o.side, o.assetId, o.quantity, o.amountEur])).toEqual([
      [1, 'sell', 'ORO', 42, 2100],
      [2, 'buy', 'CRY', 155, 3875],
      [3, 'buy', 'TRD', 29, 1160],
    ]);
    expect(result.orders[0].tax).toEqual({ taxEur: 31.2, gainEur: 420, lossesUsedEur: 300, newLossEur: 0 });
    expect(result.taxEur).toBe(31.2);
    expect(result.cashAvailableEur).toBe(5068.8);
    expect(result.cashLeftEur).toBe(33.8);
    expect(result.lossesAfter).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it('says where each order takes its class or row', () => {
    // ORO: Materie prime 13,0% → 13 − 2.100/120.000 = 11,25%.
    expect(result.orders[0].reason).toMatchObject({ kind: 'sellToHalfBand', assetClass: 'commodity', fromPct: 13 });
    expect(result.orders[0].reason.toPct).toBeCloseTo(11.25, 9);
    // CRY: 8.400 / 120.000 = 7,0% today; (8.400 + 3.875) / 122.968,80 = 9,982% after; model 10.
    expect(result.orders[1].reason.fromPct).toBeCloseTo(7, 9);
    expect(result.orders[1].reason.toPct).toBeCloseTo(9.982, 3);
    expect(result.orders[1].reason.modelPct).toBe(10);
    expect(result.orders[0].treatment).toBe('other');
    expect(result.orders[0].treatmentConfirmed).toBe(true);
  });

  it('warns that the 2023 row expires this year (2023 + 4 = 2027) and nothing else', () => {
    expect(result.warnings).toEqual(['expiringLosses']);
  });

  it('does not depend on the order of the assets', () => {
    const shuffled = review({ assets: [CRY, ORO, TRD, OBB, AZ2, AZ], targets: SKETCH_TARGETS, cashInEur: 3000, model: SKETCH_MODEL, losses: [LOSS_2023] });
    expect(shuffled.orders).toEqual(result.orders);
  });

  it('flags an ETC whose treatment only the type proposed', () => {
    // Without `taxTreatment`, ORO (`etf`) is proposed as a fund: the gain 420 pays 26% = 109,20 €, the
    // carry-forward is untouched, and the order says the treatment is not confirmed.
    const unconfirmed = { ...ORO, taxTreatment: undefined };
    const r = review({ assets: [AZ, AZ2, OBB, TRD, unconfirmed, CRY], targets: SKETCH_TARGETS, cashInEur: 3000, model: SKETCH_MODEL, losses: [LOSS_2023] });
    expect(r.orders[0].tax?.taxEur).toBe(109.2);
    expect(r.lossesAfter).toEqual([LOSS_2023]);
    expect(r.warnings).toContain('unconfirmedTreatment');
  });
});

describe('buildRebalanceReview — sales', () => {
  it('criterion 2: a 2× instrument sells half the exposure in capital — 2.100 → 1.050 €, 21 shares', () => {
    // ORO2 2×, 50 €: 156 shares = 7.800 € of value, 15.600 € of exposure = 13% of M = 120.000 (the other
    // instruments hold the rest). E = 2.100 € of exposure → 1.050 € of capital → 21 shares.
    const ORO2 = makeAsset('ORO2', { assetClass: 'commodity', quantity: 156, currentPrice: 50, averageCost: 50, leverageRatio: 2, taxTreatment: 'other' });
    const filler = makeAsset('FILL', { quantity: 1122, currentPrice: 100 }); // 112.200 → M = 120.000
    const r = review({ assets: [filler, ORO2], targets: { equity: { targetPercentage: 95 }, commodity: { targetPercentage: 10 } } });
    const sale = r.orders.find((o) => o.side === 'sell');
    expect(sale).toMatchObject({ assetId: 'ORO2', quantity: 21, amountEur: 1050 });
  });

  it('criterion 2: an excess of 1.900 € on a 2× instrument is 950 € of capital — under the minimum, no order', () => {
    // Exposure 13.500 + 1.900 = 15.400 → 154 shares × 50 = 7.700 € of value; M = 7.700 + 112.300 = 120.000.
    // E = (12,8333 − 11,25)% × 120.000 = 1.900 → capital 950 < 1.000.
    const ORO2 = makeAsset('ORO2', { assetClass: 'commodity', quantity: 154, currentPrice: 50, averageCost: 50, leverageRatio: 2, taxTreatment: 'other' });
    const filler = makeAsset('FILL', { quantity: 1123, currentPrice: 100 });
    const r = review({ assets: [filler, ORO2], targets: { equity: { targetPercentage: 95 }, commodity: { targetPercentage: 10 } } });
    expect(r.orders.filter((o) => o.side === 'sell')).toEqual([]);
    expect(r.skipped).toEqual([{ assetClass: 'commodity', why: 'belowMinimum' }]);
  });

  it('criterion 5: the loss is sold first, then the ETC uses 300 (2023) and 120 (2027) — tax 0, 80 left', () => {
    // M = 120.000: AZ 14.400 + AZ2 29.000 (2×) → Azioni 72.400 (60,3%, below 65: no sale);
    // OBB 310 × 100 = 31.000 at a cost of 105 → Obbligazioni 25,83% vs 20 ± 5: above by 0,83;
    // ORO 13% vs 10 ± 2,5: above by 0,5. Obbligazioni come first (farther beyond the edge).
    // Obbligazioni: E = (25,8333 − 22,5)% × 120.000 = 4.000 → 40 OBB at 100, loss 40 × (100 − 105) = −200.
    // ORO: 42 shares, gain 420: with the loss first the carry-forward is 300 (2023) + 200 (2027) → covers 420,
    // tax 0, left 80 (2027).
    const OBB_LOSS = makeAsset('OBB', { assetClass: 'bonds', quantity: 310, currentPrice: 100, averageCost: 105 });
    const AZ2_SMALL = { ...AZ2, quantity: 145 };
    const r = review({ assets: [AZ, AZ2_SMALL, OBB_LOSS, TRD, ORO, CRY], targets: SKETCH_TARGETS, losses: [LOSS_2023] });
    const sells = r.orders.filter((o) => o.side === 'sell');
    expect(sells.map((o) => [o.seq, o.assetId, o.quantity, o.tax?.taxEur])).toEqual([
      [1, 'OBB', 40, 0],
      [2, 'ORO', 42, 0],
    ]);
    expect(sells[0].tax?.newLossEur).toBeCloseTo(200, 9);
    expect(sells[1].tax?.lossesUsedEur).toBeCloseTo(420, 9);
    expect(r.lossesAfter).toEqual([{ id: 'seq-2027', year: 2027, amountEur: 80 }]);
  });

  it('criterion 5: the loss goes first even when its class is picked second', () => {
    // Same portfolio with Obbligazioni only 0,25 beyond (30.000 + 300 → 25,25%) and ORO at 14% (1,5 beyond):
    // ORO is picked first, yet the fund loss leads the execution order.
    // Obbligazioni: E = (25,25 − 22,5)% × 120.000 = 3.300 → 33 OBB, loss 33 × 5 = 165.
    // ORO: E = (14 − 11,25)% × 120.000 = 3.300 → 66 shares, gain 660; carry-forward 300 + 165 = 465 → taxable
    // 195 × 26% = 50,70 €.
    const OBB_LOSS = makeAsset('OBB', { assetClass: 'bonds', quantity: 303, currentPrice: 100, averageCost: 105 });
    const ORO_14 = { ...ORO, quantity: 336 }; // 16.800 = 14%
    const AZ2_ADJ = { ...AZ2, quantity: 142.5 }; // 28.500 → M = 14.400 + 28.500 + 30.300 + 21.600 + 16.800 + 8.400 = 120.000
    const r = review({ assets: [AZ, AZ2_ADJ, OBB_LOSS, TRD, ORO_14, CRY], targets: SKETCH_TARGETS, losses: [LOSS_2023] });
    const sells = r.orders.filter((o) => o.side === 'sell');
    expect(sells.map((o) => [o.assetId, o.quantity])).toEqual([
      ['OBB', 33],
      ['ORO', 66],
    ]);
    expect(sells[1].tax?.taxEur).toBe(50.7);
  });

  it('criterion 7: the ETC covered by the carry-forward before the ETF in gain; the instrument outside the model before both', () => {
    // Commodity class at 13% of M = 120.000, E = 2.100. ETF «GLD»: price 100, cost 75 → 25% gain, 26% → 0,065 €
    // per euro sold. ETC «ORO»: gain 420 on 42 shares, covered by the 300 + a 2024 row of 200 → 0 €.
    const GLD = makeAsset('GLD', { assetClass: 'commodity', quantity: 78, currentPrice: 100, averageCost: 75 });
    const ORO_HALF = { ...ORO, quantity: 156 }; // 7.800 + 7.800 = 15.600 = 13%
    const filler = makeAsset('FILL', { quantity: 1044, currentPrice: 100 });
    const targets: AssetAllocationTarget = { equity: { targetPercentage: 90 }, commodity: { targetPercentage: 10 } };
    const losses = [LOSS_2023, { id: 'r2024', year: 2024, amountEur: 200 }];
    const inModel = review({ assets: [filler, GLD, ORO_HALF], targets, losses, model: { weights: weights({ FILL: 87, GLD: 6.5, ORO: 6.5 }) } });
    expect(inModel.orders.filter((o) => o.side === 'sell').map((o) => o.assetId)).toEqual(['ORO']);

    // GLD outside the model: sold first, whatever its tax.
    const outside = review({ assets: [filler, GLD, ORO_HALF], targets, losses, model: { weights: weights({ FILL: 90, ORO: 10 }) } });
    expect(outside.orders.filter((o) => o.side === 'sell').map((o) => [o.assetId, o.quantity])).toEqual([['GLD', 21]]);
  });

  it('a second instrument enters only when the first has too few shares, at most two per class', () => {
    // Commodity E = 2.100 at M = 120.000 (minimum 0, to read the instruments alone). ORO, an ETC with a gain of
    // 10 × 10 = 100 covered by the 300 of carry-forward, ranks first but holds 10 shares (500 €): all sold. Then the
    // cheaper per euro of GLD (10% gain × 26% = 0,026) and SLV (5% × 26% = 0,013) is SLV: 1.600 / 100 = 16 shares.
    // GLD never enters: two instruments per class at most.
    const ORO_FEW = { ...ORO, quantity: 10 }; // 500
    const GLD = makeAsset('GLD', { assetClass: 'commodity', quantity: 101, currentPrice: 100, averageCost: 90 }); // 10.100
    const SLV = makeAsset('SLV', { assetClass: 'commodity', quantity: 50, currentPrice: 100, averageCost: 95 }); // 5.000
    const filler = makeAsset('FILL', { quantity: 1044, currentPrice: 100 }); // M = 104.400 + 15.600 = 120.000
    const targets: AssetAllocationTarget = { equity: { targetPercentage: 90 }, commodity: { targetPercentage: 10 } };
    const rule: RebalanceRule = { ...EXCESS_ONLY, minSaleEur: 0 };
    const r = review({ assets: [filler, ORO_FEW, GLD, SLV], targets, rule, losses: [LOSS_2023] });
    expect(r.orders.filter((o) => o.side === 'sell').map((o) => [o.assetId, o.quantity])).toEqual([
      ['ORO', 10],
      ['SLV', 16],
    ]);
  });

  it('«Riporta al target» sells down to the target: 13% → 10%, 3.600 € = 72 ORO', () => {
    // E = (13 − 10)/100 × 120.000 = 3.600 → 72 shares at 50.
    const r = review({ assets: SKETCH, targets: SKETCH_TARGETS, rule: { band: { type: 'rule525' }, method: 'trade' }, losses: [LOSS_2023] });
    expect(r.orders.filter((o) => o.side === 'sell').map((o) => [o.assetId, o.quantity, o.reason.kind])).toEqual([['ORO', 72, 'sellToTarget']]);
  });

  it('criterion 9: «Solo versamenti» sells nothing, even above the band, and still buys', () => {
    const r = review({ assets: SKETCH, targets: SKETCH_TARGETS, cashInEur: 3000, model: SKETCH_MODEL, rule: { band: { type: 'rule525' }, method: 'contributionsOnly' } });
    expect(r.orders.filter((o) => o.side === 'sell')).toEqual([]);
    expect(r.skipped).toEqual([{ assetClass: 'commodity', why: 'contributionsOnly' }]);
    // K = 3.000, B' = 120.000 + 3.000 = 123.000: CRY 12.300 − 8.400 = 3.900 → 3.000 / 25 = 120 shares, nothing left for TRD.
    expect(r.orders.map((o) => [o.assetId, o.quantity])).toEqual([['CRY', 120]]);
    expect(r.cashLeftEur).toBe(0);
  });

  it('criterion 9 and D-RC12: a class the PAC brings back is not sold, and with a PAC the review does not buy', () => {
    const r = review({ assets: SKETCH, targets: SKETCH_TARGETS, cashInEur: 3000, model: SKETCH_MODEL, activePlan: { reentries: { commodity: '2027-06' }, endsBelow: [] } });
    expect(r.orders).toEqual([]);
    expect(r.skipped).toEqual([{ assetClass: 'commodity', why: 'reenter' }]);
    expect(r.noBuys).toBe('activePlan');
    expect(r.cashLeftEur).toBe(3000);
  });

  it('with a PAC a class that does not come back is still sold, and the proceeds stay on the account', () => {
    // 2.100 − 31,20 = 2.068,80 left on the account.
    const r = review({ assets: SKETCH, targets: SKETCH_TARGETS, model: SKETCH_MODEL, losses: [LOSS_2023], activePlan: { reentries: {}, endsBelow: [] } });
    expect(r.orders.map((o) => [o.side, o.assetId, o.quantity])).toEqual([['sell', 'ORO', 42]]);
    expect(r.cashLeftEur).toBe(2068.8);
  });

  it('case 20 (doc/accumulo-semplice): a class the plan takes under the band is not sold, and the reason is said', () => {
    const r = review({ assets: SKETCH, targets: SKETCH_TARGETS, model: SKETCH_MODEL, losses: [LOSS_2023], activePlan: { reentries: {}, endsBelow: ['commodity'] } });
    expect(r.orders).toEqual([]);
    expect(r.skipped).toEqual([{ assetClass: 'commodity', why: 'planEndsBelow' }]);
  });

  it('a composite sold for one class lowers the other: the second class needs no sale of its own', () => {
    // M = 120.000, fixed band ±2 (half 1). BAL 50% Azioni / 50% Obbligazioni, 40.000 € at no gain; EQ 34.000, BD
    // 34.000, GLD 12.000. Azioni 20.000 + 34.000 = 45% vs 40: above, E = (45 − 41)% × 120.000 = 4.800; same for
    // Obbligazioni. Azioni first (class order): BAL has no gain (tier 0) → 4.800 / 0,5 = 9.600 € = 96 shares,
    // which also removes 4.800 € of Obbligazioni: nothing left to sell there.
    const BAL = makeAsset('BAL', { quantity: 400, currentPrice: 100, averageCost: 100, composition: [{ assetClass: 'equity', percentage: 50 }, { assetClass: 'bonds', percentage: 50 }] });
    const EQ = makeAsset('EQ', { quantity: 340, currentPrice: 100, averageCost: 50 });
    const BD = makeAsset('BD', { assetClass: 'bonds', quantity: 340, currentPrice: 100, averageCost: 50 });
    const GLD = makeAsset('GLD', { assetClass: 'commodity', quantity: 120, currentPrice: 100 });
    const targets: AssetAllocationTarget = { equity: { targetPercentage: 40 }, bonds: { targetPercentage: 40 }, commodity: { targetPercentage: 20 } };
    const r = review({ assets: [BAL, EQ, BD, GLD], targets, rule: { band: { type: 'fixed', pp: 2 }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 } });
    expect(r.orders.map((o) => [o.side, o.assetId, o.quantity])).toEqual([['sell', 'BAL', 96]]);
    expect(r.skipped).toEqual([{ assetClass: 'bonds', why: 'coveredByOtherSale' }]);
  });

  it('never sells a class below or inside its band, nor a cash account', () => {
    const CONTO = makeAsset('CONTO', { type: 'cash', assetClass: 'cash', quantity: 1, currentPrice: 20000 });
    // Liquidità 20.000 / 140.000 with a target of 0 is not «above» a class with a target: it is never sold.
    const r = review({ assets: [...SKETCH, CONTO], targets: SKETCH_TARGETS });
    expect(r.orders.filter((o) => o.side === 'sell').every((o) => o.assetId !== 'CONTO')).toBe(true);
    expect(r.skipped.find((s) => s.assetClass === 'cash')).toBeUndefined();
  });
});

describe('buildRebalanceReview — buys', () => {
  // Criterion 8: K = 3.000 €; base 7.000 + K = 10.000. Model X 30 (V 1.200), Y 25 (V 1.000), Z 45 (V 4.100);
  // W (700) outside the model, in the base at weight 0. Gaps: X 3.000 − 1.200 = 1.800, Y 2.500 − 1.000 = 1.500,
  // Z 4.500 − 4.100 = 400. X: 1.800 / 100 = 18 shares = 1.800; Y: 1.200 / 70 → 17 shares = 1.190; Z nothing
  // (at most two). Left 3.000 − 1.800 − 1.190 = 10 €.
  const X = makeAsset('X', { quantity: 12, currentPrice: 100 });
  const Y = makeAsset('Y', { quantity: 1000 / 70, currentPrice: 70 });
  const Z = makeAsset('Z', { quantity: 410, currentPrice: 10 });
  const W = makeAsset('W', { quantity: 7, currentPrice: 100 });
  const targets: AssetAllocationTarget = { equity: { targetPercentage: 100 } };
  const model = { weights: weights({ X: 30, Y: 25, Z: 45 }) };

  it('criterion 8: fills the most-below row to its gap, then the second with what is left; at most two', () => {
    const r = review({ assets: [X, Y, Z, W], targets, model, cashInEur: 3000 });
    expect(r.orders.map((o) => [o.side, o.assetId, o.quantity, o.amountEur])).toEqual([
      ['buy', 'X', 18, 1800],
      ['buy', 'Y', 17, 1190],
    ]);
    expect(r.cashLeftEur).toBe(10);
  });

  it('skips a buy under the minimum, and the cash stays on the account', () => {
    // Minimum 1.500: X 1.800 passes, Y 1.190 does not → 1.200 left.
    const r = review({ assets: [X, Y, Z, W], targets, model, cashInEur: 3000, rule: { ...EXCESS_ONLY, minSaleEur: 1500 } });
    expect(r.orders.map((o) => o.assetId)).toEqual(['X']);
    expect(r.cashLeftEur).toBe(1200);
  });

  it('a group buys its buyer, its value the sum of its members', () => {
    // Row G = {X (buyer), W} weight 30: V = 1.200 + 700 = 1.900 → gap 3.000 − 1.900 = 1.100 → 11 X.
    // Y gap 1.500 is the largest: 1.500 / 70 → 21 shares = 1.470; then X 11 = 1.100; left 3.000 − 2.570 = 430.
    const grouped = { weights: [{ assetId: 'X', memberAssetIds: ['X', 'W'], targetPercentage: 30 }, ...weights({ Y: 25, Z: 45 })] };
    const r = review({ assets: [X, Y, Z, W], targets, model: grouped, cashInEur: 3000 });
    expect(r.orders.map((o) => [o.assetId, o.quantity, o.amountEur])).toEqual([
      ['Y', 21, 1470],
      ['X', 11, 1100],
    ]);
    expect(r.cashLeftEur).toBe(430);
  });

  it('without a model it buys nothing and says so', () => {
    const r = review({ assets: [X, Y, Z, W], targets, cashInEur: 3000 });
    expect(r.orders).toEqual([]);
    expect(r.noBuys).toBe('noModel');
    expect(r.warnings).toContain('noModel');
    expect(r.cashLeftEur).toBe(3000);
  });

  it('flags a «Raggiungibile» model as a stage', () => {
    const stage = { ...model, optimizerSnapshot: { mode: 'reachable' } as never };
    expect(review({ assets: [X, Y, Z, W], targets, model: stage, cashInEur: 3000 }).warnings).toContain('modelStage');
  });
});

describe('rankSaleCandidates', () => {
  const base = (id: string, overrides: Partial<SaleCandidate>): SaleCandidate => ({
    asset: makeAsset(id),
    exposure: 1,
    priceEur: 100,
    heldQuantity: 100,
    outsideModel: false,
    overModelPp: 0,
    treatment: 'fund',
    treatmentConfirmed: true,
    cost: { avgCostEurNoFees: 100, costBasisPerUnitEur: 100 },
    taxRate: 26,
    ...overrides,
  });

  it('ranks loss → covered → tax per euro of exposure, ties by the most above the model weight', () => {
    // All sell 1.000 € (10 shares). LOSS: cost 110 → loss. COVERED: ETC, gain 10 × 10 = 100 ≤ 300 of carry-forward.
    // CHEAP: fund, gain 10 × 5 = 50 → 13 € on 1.000 € of exposure. LEV: same gain but 2× → 5 shares, gain 25, 6,50 €
    // on 1.000 € of exposure: cheaper per euro of exposure removed. TIE_A/TIE_B: equal to CHEAP, TIE_B 2 points over.
    const candidates = [
      base('CHEAP', { cost: { avgCostEurNoFees: 95, costBasisPerUnitEur: 95 } }),
      base('TIE_B', { cost: { avgCostEurNoFees: 95, costBasisPerUnitEur: 95 }, overModelPp: 2 }),
      base('LEV', { exposure: 2, cost: { avgCostEurNoFees: 95, costBasisPerUnitEur: 95 } }),
      base('COVERED', { treatment: 'other', cost: { avgCostEurNoFees: 90, costBasisPerUnitEur: 90 } }),
      base('LOSS', { cost: { avgCostEurNoFees: 110, costBasisPerUnitEur: 110 } }),
    ];
    expect(rankSaleCandidates(candidates, 1000, [LOSS_2023], 2027).map((c) => c.asset.id)).toEqual(['LOSS', 'COVERED', 'LEV', 'TIE_B', 'CHEAP']);
  });
});
