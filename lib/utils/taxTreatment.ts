/**
 * The tax treatment of an instrument's sales (RC1, D-RC2; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.2).
 *
 * The treatment decides what the tax-loss carry-forward («zainetto») does: a `fund` gain never uses it, an
 * `other` or `govBond` gain does (lib/utils/saleTax.ts `estimateSaleTaxWithLosses`). It is PROPOSED from the
 * instrument's type and confirmed by the owner: a gold ETC saved as `etf` is the typical case the proposal
 * gets wrong, so the stored value and the proposal stay distinct (`confirmed`).
 *
 * SDK-free (the email Lambda and the pure estimate import it).
 */

import type { Asset, AssetType, TaxTreatment } from '@/types/assets';
import { isLedgerAssetType } from '@/types/assetTransactions';

/** The four choices, in the order the pill shows them, with the label the owner reads. */
export const TAX_TREATMENT_OPTIONS: ReadonlyArray<{ value: TaxTreatment; label: string }> = [
  { value: 'fund', label: 'ETF o fondo' },
  { value: 'other', label: 'ETC, azione, obbligazione' },
  { value: 'govBond', label: 'Titolo di Stato' },
  { value: 'unsupported', label: 'Non gestito' },
];

/** The treatment of a government bond is told by its rate: 12,5%. */
export const GOV_BOND_TAX_RATE = 12.5;

/**
 * What the type proposes. `null` = the type has no sale tax to estimate (cash, property, pension fund,
 * loan): the instrument is outside the review.
 */
export function proposeTaxTreatment(asset: Pick<Asset, 'type' | 'taxRate'>): TaxTreatment | null {
  const type: AssetType = asset.type;
  if (!isLedgerAssetType(type)) return null;
  switch (type) {
    case 'etf':
      return 'fund';
    case 'stock':
    case 'commodity':
      return 'other';
    case 'bond':
      return asset.taxRate === GOV_BOND_TAX_RATE ? 'govBond' : 'other';
    case 'crypto':
      return 'unsupported';
    default:
      return null;
  }
}

/**
 * The treatment the app uses, and whether the owner chose it. `confirmed: false` = it comes from the
 * proposal. `null` for a type with no sale tax.
 */
export function resolveTaxTreatment(
  asset: Pick<Asset, 'type' | 'taxRate' | 'taxTreatment'>
): { treatment: TaxTreatment; confirmed: boolean } | null {
  const proposed = proposeTaxTreatment(asset);
  if (proposed === null) return null;
  if (asset.taxTreatment) return { treatment: asset.taxTreatment, confirmed: true };
  return { treatment: proposed, confirmed: false };
}

/** The label of a treatment, as the pill and the sentences print it. */
export function taxTreatmentLabel(treatment: TaxTreatment): string {
  return TAX_TREATMENT_OPTIONS.find((option) => option.value === treatment)?.label ?? treatment;
}

/** What each type is called in the sentence «il tipo «ETF» proponeva …». */
const TYPE_WORD: Partial<Record<AssetType, string>> = {
  etf: 'ETF',
  stock: 'Azione',
  commodity: 'Materia prima',
  bond: 'Obbligazione',
  crypto: 'Cripto',
};

/**
 * The line under the pill: «Proposto dal tipo «ETF»» while nothing is saved; once the owner chose, «Scelta da te»
 * with what the type proposed when it differs, and what the choice changes. Every clause says what the choice DOES.
 */
export function describeTaxTreatmentChoice(
  asset: Pick<Asset, 'type' | 'taxRate'>,
  chosen: TaxTreatment | undefined
): string | null {
  const proposed = proposeTaxTreatment(asset);
  if (proposed === null) return null;
  const typeWord = TYPE_WORD[asset.type] ?? asset.type;
  const effect = describeEffect(chosen ?? proposed);
  if (!chosen) return `Proposto dal tipo «${typeWord}». ${effect}`;
  const differs = chosen !== proposed ? ` · il tipo «${typeWord}» proponeva «${taxTreatmentLabel(proposed)}»` : '';
  return `Scelta da te${differs}. ${effect}`;
}

function describeEffect(treatment: TaxTreatment): string {
  switch (treatment) {
    case 'fund':
      return 'Il guadagno di un ETF non usa lo zainetto; una perdita lo alimenta.';
    case 'other':
      return 'Il guadagno di un ETC o di un titolo usa lo zainetto; una perdita lo alimenta.';
    case 'govBond':
      return 'Il guadagno è tassato al 12,5% e usa lo zainetto; una perdita entra al 48,08%.';
    case 'unsupported':
      return 'Nessuna stima delle imposte: il campo resta da scrivere a mano.';
  }
}
