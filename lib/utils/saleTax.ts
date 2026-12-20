/**
 * The capital-gains tax of a sale: the ONE estimate, and what the sale form does with the field
 * that lets the owner replace it with the figure on the broker's statement.
 *
 * In regime amministrato the broker withholds the tax from the proceeds the day of the sale, so
 * the settlement account receives the NET (`computeCashDelta`). The app can only estimate it —
 * taxable gain × the instrument's `taxRate`, with no loss compensation (minusvalenze pregresse) —
 * good enough to prefill a field, not to be the amount that moves an account. So the sale form
 * prefills «Tasse trattenute» with the estimate and stores what the owner leaves or types
 * (`AssetTransaction.withheldTaxEur`).
 *
 * SDK-free (periodSales, read by the email Lambda, imports the estimate).
 */

import { roundToCents } from '@/lib/utils/cents';
import { GOV_BOND_TAX_RATE } from '@/lib/utils/taxTreatment';
import type { TaxLossRow, TaxTreatment } from '@/types/assets';

/**
 * Loss → no tax; missing rate → unknown (`null`), never zero. Unrounded.
 *
 * Takes the TAXABLE gain — the replay's `LedgerTransactionEffect.taxableGainEur`, the pure price
 * difference with no commission on either side — never the realized P&L, which is net of the
 * sale's fees over a cost basis that includes the purchase fees. On the owner's statement the four
 * sells of settembre 2026 were taxed on 15.740,38 € (the net 15.726,38 € plus their 14 € of fees):
 * 4.092,50 € to the cent, where the net gain gave 4.088,86 €.
 */
export function estimateSaleTax(taxableGain: number, taxRate: number | undefined | null): number | null {
  if (taxRate === undefined || taxRate === null) return null;
  return taxableGain > 0 ? (taxableGain * taxRate) / 100 : 0;
}

/**
 * What a NEW sale's «Tasse trattenute» field shows until the owner types in it: the estimate, to
 * the cent. `undefined` (an empty field) when the gain is not computable yet or the instrument
 * has no `taxRate` — an unknown is never prefilled as 0.
 */
export function prefillWithheldTax(taxableGain: number | null, taxRate: number | undefined | null): number | undefined {
  if (taxableGain === null) return undefined;
  const estimate = estimateSaleTax(taxableGain, taxRate);
  return estimate === null ? undefined : roundToCents(estimate);
}

/**
 * The `withheldTaxEur` a sale form sends, from what its field holds at submit.
 *
 *   - a number ≥ 0 is sent as typed, to the cent (0 is a value: a gain offset by past losses);
 *   - an EMPTY field on a new sale sends nothing: the trade carries no tax, the account receives
 *     the proceeds net of fees only and the readings keep estimating, as before the field existed;
 *   - an empty field on an edit sends nothing either when the stored trade had none (an old sale
 *     is never given a tax — and its account moved — by merely being re-saved), and 0 when it had
 *     one, because an absent key means «keep the old value» to the API.
 */
export function resolveWithheldTaxToSend(input: {
  fieldValue: number | undefined;
  storedTax: number | undefined;
}): number | undefined {
  const { fieldValue, storedTax } = input;
  if (fieldValue !== undefined && !Number.isNaN(fieldValue) && fieldValue >= 0) return roundToCents(fieldValue);
  return storedTax !== undefined ? 0 : undefined;
}

// ─── RC1 · the estimate that knows the tax-loss carry-forward ──────────────────────────────────────────

/** A loss on a government bond enters the carry-forward at 12,5 / 26 = 48,08% (D-RC3, doc § 5.1). */
export const GOV_BOND_LOSS_FACTOR = 0.4808;

export interface SaleTaxWithLossesInput {
  treatment: TaxTreatment;
  quantity: number;
  /** Sale price per unit, EUR. */
  priceEur: number;
  /** The average cost per unit WITHOUT the purchase fees: the base of a `fund` gain. */
  avgCostEurNoFees: number;
  /** The cost per unit WITH the purchase fees: the base of an `other` or `govBond` gain. */
  costBasisPerUnitEur: number;
  /** The instrument's `taxRate` (%); `undefined`/`null` = unknown (a `govBond` then uses 12,5). */
  taxRate: number | undefined | null;
  /** The usable rows, oldest first (`liveTaxLosses`). */
  losses: ReadonlyArray<TaxLossRow>;
  saleYear: number;
}

export interface SaleTaxWithLossesResult {
  /** To the cent; `null` = no estimate («stima non disponibile»): `unsupported`, or no rate. A loss is 0, never `null`. */
  taxEur: number | null;
  /** The gain on the treatment's base, unrounded; negative = a loss. */
  gainEur: number;
  lossesUsed: Array<{ rowId: string; eur: number }>;
  /** What this sale adds to the carry-forward (a loss), in the year of the sale; `null` when it adds nothing. */
  newLoss: { amountEur: number; year: number } | null;
}

/**
 * The tax of a sale with the carry-forward (D-RC5, doc § 5.4), pure and unrounded but for the output `taxEur`.
 *
 *   - `fund`: gain on the PMC without fees; a gain pays `taxRate` and never touches the carry-forward; a loss adds to it.
 *   - `other`: gain on the cost with fees; a gain uses the carry-forward from the OLDEST row (P-F1) up to the gain, the
 *     rest pays `taxRate`; a loss adds to it.
 *   - `govBond`: like `other` for the use; the rate is `taxRate` or 12,5; a loss adds at 48,08%.
 *   - `unsupported`: no estimate.
 *
 * The sale's own fees do not enter (P-F2). `estimateSaleTax` stays the reader of the email, `periodSales` and the
 * Piano; this is the one the review and the sale form opened from it read.
 */
export function estimateSaleTaxWithLosses(input: SaleTaxWithLossesInput): SaleTaxWithLossesResult {
  const { treatment, quantity, priceEur, avgCostEurNoFees, costBasisPerUnitEur, taxRate, losses, saleYear } = input;
  if (treatment === 'unsupported') return { taxEur: null, gainEur: 0, lossesUsed: [], newLoss: null };

  const basis = treatment === 'fund' ? avgCostEurNoFees : costBasisPerUnitEur;
  const gain = quantity * (priceEur - basis);
  const rate = treatment === 'govBond' ? (taxRate ?? GOV_BOND_TAX_RATE) : taxRate;

  if (gain <= 0) {
    const lossEur = -gain;
    const added = treatment === 'govBond' ? lossEur * GOV_BOND_LOSS_FACTOR : lossEur;
    return {
      taxEur: 0,
      gainEur: gain,
      lossesUsed: [],
      newLoss: added > 0 ? { amountEur: added, year: saleYear } : null,
    };
  }

  const lossesUsed: Array<{ rowId: string; eur: number }> = [];
  let remaining = gain;
  if (treatment !== 'fund') {
    for (const row of losses) {
      if (remaining <= 0) break;
      const used = Math.min(row.amountEur, remaining);
      if (used > 0) {
        lossesUsed.push({ rowId: row.id, eur: used });
        remaining -= used;
      }
    }
  }
  if (rate === undefined || rate === null) return { taxEur: null, gainEur: gain, lossesUsed, newLoss: null };
  return { taxEur: roundToCents((remaining * rate) / 100), gainEur: gain, lossesUsed, newLoss: null };
}

/**
 * The carry-forward AFTER a sale of the same sequence: the rows used are reduced (and removed at zero), a new loss
 * joins the row of its year (or opens it). Residuals are kept to the cent so 80 stays 80. The order of the rows is kept
 * (oldest first once `liveTaxLosses` has sorted them), the new year's row last.
 */
export function applySaleToLosses(
  losses: ReadonlyArray<TaxLossRow>,
  result: Pick<SaleTaxWithLossesResult, 'lossesUsed' | 'newLoss'>
): TaxLossRow[] {
  const usedById = new Map(result.lossesUsed.map((entry) => [entry.rowId, entry.eur]));
  const rows = losses
    .map((row) => ({ ...row, amountEur: roundToCents(row.amountEur - (usedById.get(row.id) ?? 0)) }))
    .filter((row) => row.amountEur > 0);
  if (result.newLoss) {
    const { amountEur, year } = result.newLoss;
    const same = rows.find((row) => row.year === year);
    if (same) same.amountEur = roundToCents(same.amountEur + amountEur);
    else rows.push({ id: `seq-${year}`, year, amountEur: roundToCents(amountEur) });
  }
  return rows.sort((a, b) => a.year - b.year);
}
