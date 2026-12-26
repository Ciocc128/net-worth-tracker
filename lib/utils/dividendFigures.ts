import { PRECISE, draftProblem, priceRule, readableValue, type NumberDraft, type NumberLimits, type NumberRule } from '@/lib/utils/numberInput';

/**
 * The totals of a payment typed per unit (doc/specs/virgola-importi.md § 4.2). A stored total is not computed
 * again from its own per-unit figure: 10 € of tax on 3000 units is 0,00333… each, and rounding that back gave 9,90 €.
 */
export interface PerUnitFigures {
  grossPerUnit: number;
  taxPerUnit: number;
  units: number;
}

export interface DividendTotals {
  grossAmount: number;
  taxAmount: number;
  netAmount: number;
}

/** The stored payment and the per-unit figures the form opened with. */
export type OpenedDividend = PerUnitFigures & DividendTotals;

/**
 * The stored payment as the form shows it, per unit. The gross per unit is the stored one, noise included: the
 * field shows eight decimals anyway, and an edit of the note alone must send back what it read (§ 4.2).
 */
export function openDividend(payment: DividendTotals & { dividendPerShare: number; quantity: number }): OpenedDividend {
  const { dividendPerShare, quantity, grossAmount, taxAmount, netAmount } = payment;
  return { grossPerUnit: dividendPerShare, taxPerUnit: quantity > 0 ? taxAmount / quantity : 0, units: quantity, grossAmount, taxAmount, netAmount };
}

export function dividendTotals(figures: PerUnitFigures, opened: OpenedDividend | null = null): DividendTotals {
  const { grossPerUnit, taxPerUnit, units } = figures;
  const keepsUnits = opened !== null && units === opened.units;
  const keepsGross = keepsUnits && grossPerUnit === opened.grossPerUnit;
  const keepsTax = keepsUnits && taxPerUnit === opened.taxPerUnit;
  const grossAmount = keepsGross ? opened.grossAmount : grossPerUnit * units;
  const taxAmount = keepsTax ? opened.taxAmount : taxPerUnit * units;
  return { grossAmount, taxAmount, netAmount: keepsGross && keepsTax ? opened.netAmount : grossAmount - taxAmount };
}

// ─── The figures of the form ──────────────────────────────────────────────────

export type DividendFigureName = 'grossAmountPerShare' | 'withholdingTax' | 'sharesHeld';

const FIGURE_LIMITS: Record<DividendFigureName, NumberLimits & { required: string }> = {
  grossAmountPerShare: { required: 'Inserisci l’importo lordo per unità', positive: 'L’importo lordo deve essere maggiore di zero' },
  withholdingTax: { required: 'Inserisci la ritenuta per unità, anche 0', nonnegative: 'La ritenuta non può essere negativa' },
  sharesHeld: { required: 'Inserisci le unità possedute', positive: 'Le unità devono essere più di zero' },
};

/** What the three fields read as in the payment's currency, and what stops the save. */
export function readDividendFigures(
  drafts: Record<DividendFigureName, NumberDraft>,
  currency: string
): { figures: Record<DividendFigureName, number>; problems: { field: DividendFigureName; message: string }[] } {
  const problems: { field: DividendFigureName; message: string }[] = [];
  const read = (field: DividendFigureName, rule: NumberRule): number => {
    const message = draftProblem(drafts[field], rule, FIGURE_LIMITS[field]);
    if (message !== null) problems.push({ field, message });
    return readableValue(drafts[field]) ?? 0;
  };
  return {
    figures: {
      grossAmountPerShare: read('grossAmountPerShare', priceRule(currency)),
      withholdingTax: read('withholdingTax', priceRule(currency)),
      sharesHeld: read('sharesHeld', PRECISE),
    },
    problems,
  };
}

/** The withholding proposed on a payment: eight decimals, as many as its field can show. */
export const proposeWithholding = (grossPerUnit: number, ratePercent: number): number => Number(((grossPerUnit * ratePercent) / 100).toFixed(8));
