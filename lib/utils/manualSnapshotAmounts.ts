/**
 * The euro amounts of a manual snapshot's asset-class tab, as data rather than as six pieces
 * of component state.
 *
 * Why it is its own module: the form cross-validates the sum of the class fields against the
 * declared total, so the set of fields it offers is not cosmetic — a class the form does not
 * ask for makes an honest snapshot *impossible to enter*, because the fields it does offer can
 * never reach the total. Six hard-coded fields did exactly that to `trendFollowing` and `carry`
 * from the day the union was widened until 2026-08-30. Keyed off `ASSET_CLASS_SEQUENCE`, the
 * app-wide enumeration, the shape follows the union by construction.
 *
 * The values are `NumberDraft`s (lib/utils/numberInput.ts): an empty field, a figure half written and a 0 are
 * three different things to the form. `readManualSnapshot` turns them into the figures of a save, or says which
 * field stops it and in which tab it is, since a field of a closed tab is not on the page.
 */

import { ASSET_CLASS_LABELS, ASSET_CLASS_SEQUENCE } from '@/lib/utils/allocationUtils';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import {
  EURO,
  PRECISE,
  draftProblem,
  isEmptyDraft,
  isUnreadable,
  priceRule,
  readableValue,
  seedDraft,
  type NumberDraft,
  type NumberLimits,
  type NumberRule,
} from '@/lib/utils/numberInput';

/** One entry per asset class, every field starting at 0. */
export function emptyClassAmounts(): Record<string, NumberDraft> {
  return Object.fromEntries(ASSET_CLASS_SEQUENCE.map((assetClass) => [assetClass, seedDraft(0, EURO)]));
}

/**
 * The total the form validates against the declared net worth; null while a class cannot be read. An empty class
 * is worth 0: a class left alone did not happen, it is not an error.
 *
 * It sums the CLASSES the union knows, not the keys present in the record: a stale key left by
 * an older document must not silently inflate the sum the user is asked to reconcile.
 */
export function sumClassAmounts(amounts: Record<string, NumberDraft>): number | null {
  const known = ASSET_CLASS_SEQUENCE.flatMap((assetClass) => amounts[assetClass] ?? []);
  return known.some(isUnreadable) ? null : known.reduce((total, draft) => total + (readableValue(draft) ?? 0), 0);
}

// ─── The reading of the form ──────────────────────────────────────────────────

export type SnapshotTab = 'general' | 'assetclass' | 'assets';

/** A row of «Strumenti» as the form holds it. */
export interface SnapshotAssetDraft {
  assetId: string;
  ticker: string;
  name: string;
  quantity: NumberDraft;
  price: NumberDraft;
}

export interface SnapshotAssetRow {
  assetId: string;
  ticker: string;
  name: string;
  quantity: number;
  price: number;
  totalValue: number;
}

export interface ManualSnapshotDrafts {
  totalNetWorth: NumberDraft;
  liquidNetWorth: NumberDraft;
  illiquidNetWorth: NumberDraft;
  byClass: Record<string, NumberDraft>;
  assets: readonly SnapshotAssetDraft[];
}

export interface SnapshotFieldProblem {
  /** The id of the field, to focus it. */
  field: string;
  tab: SnapshotTab;
  /** The field's name in the refusal sentence. */
  label: string;
  isMissing: boolean;
  message: string;
}

export const SNAPSHOT_PRICE = priceRule('EUR');

const TOTAL_FIELDS = [
  { key: 'totalNetWorth', field: 'total-net-worth', label: 'Patrimonio totale', required: 'Inserisci il patrimonio totale' },
  { key: 'liquidNetWorth', field: 'liquid-net-worth', label: 'Patrimonio liquido', required: 'Inserisci il patrimonio liquido, anche 0' },
  { key: 'illiquidNetWorth', field: 'illiquid-net-worth', label: 'Patrimonio illiquido', required: 'Inserisci il patrimonio illiquido, anche 0' },
] as const;

/** The value of a row, null while one of its two figures cannot be read. */
export function snapshotAssetValue({ quantity, price }: Pick<SnapshotAssetDraft, 'quantity' | 'price'>): number | null {
  if (isUnreadable(quantity) || isUnreadable(price)) return null;
  return (readableValue(quantity) ?? 0) * (readableValue(price) ?? 0);
}

export function readManualSnapshot(drafts: ManualSnapshotDrafts): {
  figures: ManualSnapshotTotals & { byAsset: SnapshotAssetRow[] };
  problems: SnapshotFieldProblem[];
} {
  const problems: SnapshotFieldProblem[] = [];
  const read = (draft: NumberDraft, rule: NumberRule, at: Omit<SnapshotFieldProblem, 'isMissing' | 'message'>, limits?: NumberLimits): number => {
    const message = draftProblem(draft, rule, limits);
    if (message !== null) problems.push({ ...at, message, isMissing: isEmptyDraft(draft) });
    return readableValue(draft) ?? 0;
  };

  const [totalNetWorth, liquidNetWorth, illiquidNetWorth] = TOTAL_FIELDS.map(({ key, field, label, required }) =>
    read(drafts[key], EURO, { field, label, tab: 'general' }, { required })
  );
  // A class left at 0 is absent from the document, not stored as a zero: `byAssetClass` is
  // read with `?? 0` everywhere, and an explicit zero would claim the user measured it.
  const byAssetClass: Partial<Record<string, number>> = {};
  for (const assetClass of ASSET_CLASS_SEQUENCE) {
    const draft = drafts.byClass[assetClass];
    if (!draft) continue;
    const value = read(draft, EURO, { field: assetClass, label: ASSET_CLASS_LABELS[assetClass] ?? assetClass, tab: 'assetclass' });
    if (value > 0) byAssetClass[assetClass] = value;
  }
  const byAsset = drafts.assets.map(({ assetId, ticker, name, quantity: units, price: unitPrice }, index) => {
    const row = ticker.trim() || `strumento ${index + 1}`;
    const quantity = read(units, PRECISE, { field: `quantity-${index}`, label: `Quantità di ${row}`, tab: 'assets' });
    const price = read(unitPrice, SNAPSHOT_PRICE, { field: `price-${index}`, label: `Prezzo di ${row}`, tab: 'assets' });
    return { assetId, ticker, name, quantity, price, totalValue: quantity * price };
  });

  return { figures: { totalNetWorth, liquidNetWorth, illiquidNetWorth, byAssetClass, byAsset }, problems };
}

/** The figures a manual snapshot declares, as the coherence check reads them. */
export interface ManualSnapshotTotals {
  totalNetWorth: number;
  liquidNetWorth: number;
  illiquidNetWorth: number;
  byAssetClass: Partial<Record<string, number>>;
}

/** The tolerance of both sums, in euro: floating-point rounding, never a real gap. */
export const MANUAL_SNAPSHOT_TOLERANCE = 0.01;

/**
 * RI8 — the two sums a month must satisfy, on the server as in the dialog: the classes sum to the
 * total, liquid plus illiquid sum to the total (± 0,01). Returns the Italian sentence the dialog
 * shows, or null when the month is coherent.
 */
export function describeManualSnapshotIncoherence(totals: ManualSnapshotTotals): string | null {
  const classSum = ASSET_CLASS_SEQUENCE.reduce((sum, assetClass) => sum + (totals.byAssetClass[assetClass] ?? 0), 0);
  if (Math.abs(classSum - totals.totalNetWorth) > MANUAL_SNAPSHOT_TOLERANCE) {
    return `Le classi sommano a ${cachedFormatCurrencyEUR(classSum)}, il patrimonio totale è ${cachedFormatCurrencyEUR(totals.totalNetWorth)}: i due devono coincidere.`;
  }
  const split = totals.liquidNetWorth + totals.illiquidNetWorth;
  if (Math.abs(split - totals.totalNetWorth) > MANUAL_SNAPSHOT_TOLERANCE) {
    return `Liquido e illiquido sommano a ${cachedFormatCurrencyEUR(split)}, il patrimonio totale è ${cachedFormatCurrencyEUR(totals.totalNetWorth)}: i due devono coincidere.`;
  }
  return null;
}
