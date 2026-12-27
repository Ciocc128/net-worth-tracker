import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock assetService before importing the module under test.
// Every write goes through updateCashAssetBalancesAtomic (one transaction per save).
const mockUpdateCashAssetBalancesAtomic = vi.fn();
vi.mock('@/lib/services/assetService', () => ({
  updateCashAssetBalancesAtomic: (...args: unknown[]) => mockUpdateCashAssetBalancesAtomic(...args),
}));

// The property half of a delete (a mortgage instalment's principal) has its own transaction.
const mockReverseDebtRepayments = vi.fn();
vi.mock('@/lib/services/debtRepaymentService', () => ({
  reverseDebtRepayments: (...args: unknown[]) => mockReverseDebtRepayments(...args),
}));

import {
  applyBalanceEffects,
  reverseAppliedBalances,
} from '@/lib/services/cashBalanceReconciliation';

describe('cashBalanceReconciliation', () => {
  beforeEach(() => {
    mockUpdateCashAssetBalancesAtomic.mockReset();
    mockUpdateCashAssetBalancesAtomic.mockResolvedValue(undefined);
    mockReverseDebtRepayments.mockReset();
    mockReverseDebtRepayments.mockResolvedValue(false);
  });

  // ─── applyBalanceEffects / reverseAppliedBalances ────────────────────────────

  describe('applyBalanceEffects', () => {
    it('should commit the effects netted per account in ONE atomic transaction', async () => {
      const result = await applyBalanceEffects([
        { assetId: 'bnl', delta: -559 },
        { assetId: 'bnl', delta: -100 },
        { assetId: 'carta', delta: 300 },
      ]);
      expect(result).toBe(true);
      expect(mockUpdateCashAssetBalancesAtomic).toHaveBeenCalledTimes(1);
      expect(mockUpdateCashAssetBalancesAtomic).toHaveBeenCalledWith([
        { assetId: 'bnl', signedDelta: -659 },
        { assetId: 'carta', signedDelta: 300 },
      ]);
    });

    it('should write nothing when there is no effect or they cancel out', async () => {
      expect(await applyBalanceEffects([])).toBe(false);
      expect(await applyBalanceEffects([{ assetId: 'bnl', delta: 50 }, { assetId: 'bnl', delta: -50 }])).toBe(false);
      expect(mockUpdateCashAssetBalancesAtomic).not.toHaveBeenCalled();
    });
  });

  describe('reverseAppliedBalances', () => {
    it('should give back what a series applied, skipping the occurrences still waiting for their date', async () => {
      const result = await reverseAppliedBalances([
        { type: 'debt', amount: -559, linkedCashAssetId: 'bnl' },
        { type: 'debt', amount: -559, linkedCashAssetId: 'bnl' },
        { type: 'debt', amount: -559, linkedCashAssetId: 'bnl', balancePending: true },
        { type: 'debt', amount: -559 },
      ]);
      expect(result).toBe(true);
      expect(mockUpdateCashAssetBalancesAtomic).toHaveBeenCalledWith([{ assetId: 'bnl', signedDelta: 1118 }]);
    });

    it('should give back both accounts of a transfer, and nothing for one that never moved', async () => {
      await reverseAppliedBalances([{ type: 'transfer', amount: 300, linkedCashAssetId: 'bnl', transferCashAssetId: 'carta' }]);
      expect(mockUpdateCashAssetBalancesAtomic).toHaveBeenCalledWith([
        { assetId: 'bnl', signedDelta: 300 },
        { assetId: 'carta', signedDelta: -300 },
      ]);
      mockUpdateCashAssetBalancesAtomic.mockClear();
      expect(await reverseAppliedBalances([{ type: 'transfer', amount: 300, linkedCashAssetId: 'bnl', transferCashAssetId: 'carta', balancePending: true }])).toBe(false);
      expect(mockUpdateCashAssetBalancesAtomic).not.toHaveBeenCalled();
    });

    it('should hand every deleted row to the debt reversal too, and report a debt that moved', async () => {
      mockReverseDebtRepayments.mockResolvedValue(true);
      const rows = [{ type: 'debt' as const, amount: -750, debtAssetId: 'casa', debtPrincipalRepaid: 412.3 }];
      // No account on the row: only the property moves, and that still counts as a write.
      expect(await reverseAppliedBalances(rows)).toBe(true);
      expect(mockReverseDebtRepayments).toHaveBeenCalledWith(rows);
      expect(mockUpdateCashAssetBalancesAtomic).not.toHaveBeenCalled();
    });
  });
});
