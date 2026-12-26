/**
 * The manual snapshot's class amounts. The load-bearing property is the FIRST test: the form
 * offers a field for every member of the union, because its sum is validated against the total
 * — a missing field does not make a snapshot incomplete, it makes it unenterable.
 */
import { describe, it, expect } from 'vitest';
import { ASSET_CLASS_SEQUENCE } from '@/lib/utils/allocationUtils';
import { emptyClassAmounts, readManualSnapshot, snapshotAssetValue, sumClassAmounts, type ManualSnapshotDrafts } from '@/lib/utils/manualSnapshotAmounts';
import { EMPTY_DRAFT, EURO, PRECISE, priceRule, readableValue, typeDraft } from '@/lib/utils/numberInput';

const euro = (text: string) => typeDraft(EMPTY_DRAFT, text, EURO);

describe('emptyClassAmounts', () => {
  it('should offer one field per member of the AssetClass union, never a hand-written subset', () => {
    const amounts = emptyClassAmounts();
    expect(Object.keys(amounts).sort()).toEqual([...ASSET_CLASS_SEQUENCE].sort());
    // The two classes the six hard-coded fields used to drop.
    expect(readableValue(amounts.trendFollowing)).toBe(0);
    expect(readableValue(amounts.carry)).toBe(0);
  });
});

describe('sumClassAmounts', () => {
  it('should let a portfolio holding Trend Following and Carry reconcile against its total', () => {
    // The regression this module exists for: with six fields the sum could reach at most
    // 80.000 against a 100.000 total, so the guard rejected every honest attempt.
    const amounts = { ...emptyClassAmounts(), equity: euro('55.000'), bonds: euro('25000'), trendFollowing: euro('12000,50'), carry: euro('7.999,50') };
    expect(sumClassAmounts(amounts)).toBe(100000);
  });

  it('should ignore a key the union does not know', () => {
    // A stale key from an older document must not inflate the figure the user reconciles.
    expect(sumClassAmounts({ ...emptyClassAmounts(), equity: euro('100'), legacyClass: euro('999') })).toBe(100);
  });

  it('should count an empty class as 0 and give no sum around one that cannot be read', () => {
    expect(sumClassAmounts(emptyClassAmounts())).toBe(0);
    expect(sumClassAmounts({ ...emptyClassAmounts(), equity: euro('100'), bonds: EMPTY_DRAFT })).toBe(100);
    expect(sumClassAmounts({ ...emptyClassAmounts(), equity: euro('100'), bonds: euro('1,5,0') })).toBeNull();
  });
});

describe('readManualSnapshot', () => {
  const form = (over: Partial<ManualSnapshotDrafts> = {}): ManualSnapshotDrafts => ({
    totalNetWorth: euro('1.120,50'),
    liquidNetWorth: euro('1120,50'),
    illiquidNetWorth: euro('0'),
    byClass: { ...emptyClassAmounts(), equity: euro('1120,50') },
    assets: [],
    ...over,
  });
  const row = (quantity: string, price: string) => ({
    assetId: 'a',
    ticker: 'UPU',
    name: 'Upupa',
    quantity: typeDraft(EMPTY_DRAFT, quantity, PRECISE),
    price: typeDraft(EMPTY_DRAFT, price, priceRule('EUR')),
  });

  it('should read the three tabs, a class at 0 left out of the document', () => {
    const { figures, problems } = readManualSnapshot(form({ assets: [row('2,5', '80,50')] }));
    expect(problems).toEqual([]);
    expect(figures).toEqual({
      totalNetWorth: 1120.5,
      liquidNetWorth: 1120.5,
      illiquidNetWorth: 0,
      byAssetClass: { equity: 1120.5 },
      byAsset: [{ assetId: 'a', ticker: 'UPU', name: 'Upupa', quantity: 2.5, price: 80.5, totalValue: 201.25 }],
    });
  });

  it('should name the field and the tab of what stops it, the first tab first', () => {
    const { problems } = readManualSnapshot(
      form({ illiquidNetWorth: EMPTY_DRAFT, byClass: { ...emptyClassAmounts(), bonds: euro('1,5,0') }, assets: [row('1.234', '80')] })
    );
    expect(problems.map(({ field, tab, label, isMissing }) => [field, tab, label, isMissing])).toEqual([
      ['illiquid-net-worth', 'general', 'Patrimonio illiquido', true],
      ['bonds', 'assetclass', 'Obbligazioni', false],
      ['quantity-0', 'assets', 'Quantità di UPU', false],
    ]);
  });

  it('should give no value to a row it cannot read', () => {
    expect(snapshotAssetValue(row('10', '50'))).toBe(500);
    expect(snapshotAssetValue(row('10', '5,0,0'))).toBeNull();
  });
});
