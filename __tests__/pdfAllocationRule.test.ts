/**
 * AR4, D-AR2 — the PDF's Allocazione section reads the account's rebalance rule like the email and the page.
 * Reference, by hand: Obbligazioni 13 000 of 100 000 (13%) on a 10% target is +3 pp. ±2 ⇒ VENDI (3 > 2);
 * ±5 ⇒ OK (3 ≤ 5); 5/25 ⇒ band min(5; 10 × 0,25 = 2,5) = 2,5 ⇒ VENDI (3 > 2,5).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));

import { prepareAllocationData } from '@/lib/services/pdfDataService';
import type { Asset, AssetAllocationTarget } from '@/types/assets';

const asset = (id: string, assetClass: Asset['assetClass'], value: number): Asset =>
  ({ id, userId: 'u', ticker: id, name: id, type: 'etf', assetClass, currency: 'EUR', quantity: 1, currentPrice: value, lastPriceUpdate: new Date(0), createdAt: new Date(0), updatedAt: new Date(0) }) as Asset;

const assets = [asset('e', 'equity', 57000), asset('b', 'bonds', 13000), asset('c', 'cash', 30000)];
const targets: AssetAllocationTarget = { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 10 }, cash: { targetPercentage: 30 } };

describe('the PDF allocation section by the saved band', () => {
  it.each([
    ['±2', { type: 'fixed' as const, pp: 2 }, true],
    ['±5', { type: 'fixed' as const, pp: 5 }, false],
    ['5/25', { type: 'rule525' as const }, true],
  ])('Obbligazioni at 13%% on a 10%% target, %s: «da ribilanciare» = %s', (_name, band, sells) => {
    const data = prepareAllocationData(assets, targets, band);
    const action = data.rebalancingActions.find((row) => row.assetClass.toLowerCase().includes('obblig'));
    expect(Boolean(action)).toBe(sells);
    if (action) expect(action.action).toBe('sell');
  });
});
