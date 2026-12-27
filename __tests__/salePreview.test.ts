/** The editor's estimate of a sale stands on the date of the form. Every figure is invented. */
import { describe, expect, it } from 'vitest';
import { previewSale, type SaleInTheForm } from '@/lib/utils/salePreview';
import type { AssetTransaction, AssetTransactionType } from '@/types/assetTransactions';

const trade = (id: string, type: AssetTransactionType, date: string, quantity: number, price: number): AssetTransaction => ({
  id, userId: 'u1', assetId: 'a1', type, date: new Date(date), quantity, pricePerUnit: price, priceEur: price,
  createdAt: new Date(date), updatedAt: new Date(date),
});
const sale = (over: Partial<SaleInTheForm> = {}): SaleInTheForm => ({
  assetId: 'a1', date: '2026-02-01', quantity: 10, pricePerUnit: 110, priceEur: 110, feesEur: 0, ...over,
});
const bought = trade('b1', 'buy', '2026-01-01', 10, 100);
const edited = trade('s1', 'sell', '2026-02-01', 5, 110);

describe('previewSale', () => {
  it('does not average in what was bought after the sale', () => {
    // 10 held at 100 on the day: 10 × (110 − 100) = +100. At today's PMC of 150 it would read −400.
    const ledger = [bought, edited, trade('b2', 'buy', '2026-03-01', 10, 200)];
    expect(previewSale(ledger, sale(), edited)).toEqual({ value: 100, taxableGain: 100 });
  });

  it('is not refused for a reset that came after the sale', () => {
    // 15 held on the day, the holding reset to 3 a month later: 15 × (110 − 100) = +150.
    const ledger = [trade('b1', 'buy', '2026-01-01', 15, 100), edited, trade('r1', 'adjustment', '2026-03-01', 3, 100)];
    expect(previewSale(ledger, sale({ quantity: 15 }), edited)).toEqual({ value: 150, taxableGain: 150 });
  });

  it('refuses a sale dated before what it sells was bought', () => {
    expect(previewSale([bought, edited], sale({ date: '2025-12-01' }), edited)).toHaveProperty('error');
  });
});
