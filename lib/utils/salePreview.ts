/**
 * The estimate the trade editor shows for a sale before it is saved, run through the SAME engine as the server.
 * Pure, tested.
 */
import { LedgerValidationError, replayTransactions, replayTransactionsWithEffects } from '@/lib/utils/assetTransactionUtils';
import type { AssetTransaction } from '@/types/assetTransactions';

export interface SaleInTheForm {
  assetId: string;
  /** The form's date (`YYYY-MM-DD`), the one a save sends: what a sale realizes depends on what was held then. */
  date: string;
  quantity: number;
  /** Native price, and its estimate in euro. */
  pricePerUnit: number;
  priceEur: number;
  feesEur: number;
}

/**
 * Marginal realized P&L of the sale (cumulative with it minus cumulative without) and its own taxable gain, or the
 * reason the ledger refuses the sequence.
 *
 * @param ledger the instrument's trades; the stored version of `edited` is left out, so an edit re-prices against the rest.
 */
export function previewSale(
  ledger: AssetTransaction[],
  sale: SaleInTheForm,
  edited: AssetTransaction | null | undefined,
): { value: number; taxableGain: number } | { error: string } {
  const now = new Date();
  const draft: AssetTransaction = {
    id: edited?.id ?? '__draft__',
    userId: edited?.userId ?? '',
    assetId: sale.assetId,
    type: 'sell',
    date: sale.date ? new Date(sale.date) : now,
    quantity: sale.quantity,
    pricePerUnit: sale.pricePerUnit,
    priceEur: sale.priceEur,
    fees: sale.feesEur > 0 ? sale.feesEur : undefined,
    isBaseline: false,
    createdAt: edited?.createdAt ?? now,
    updatedAt: now,
  };
  const base = ledger.filter((t) => t.id !== edited?.id);
  try {
    const replayed = replayTransactionsWithEffects([...base, draft]);
    const without = replayTransactions(base).realizedPnlEur;
    // The tax base is the draft's own effect: the price difference, no commission on either side.
    const taxableGain = replayed.effects.find((effect) => effect.transactionId === draft.id)?.taxableGainEur ?? 0;
    return { value: replayed.state.realizedPnlEur - without, taxableGain };
  } catch (error) {
    if (error instanceof LedgerValidationError) return { error: error.userMessage };
    return { error: 'Sequenza non valida.' };
  }
}
