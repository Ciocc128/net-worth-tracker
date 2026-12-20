/**
 * The tax-loss carry-forward («zainetto fiscale», RC1, D-RC3/D-RC4; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.3).
 *
 * ONE per account, TYPED BY HAND from the broker's tax position (the app cannot see sales made outside the
 * ledger nor losses carried from before it): rows of (year the loss was realised, euro still usable). A loss
 * can be used in the year it was realised and the four after: it expires 31/12 of year + 4. The app never
 * writes the figure on its own — it estimates with it (`estimateSaleTaxWithLosses`) and proposes the figure
 * the broker should show after a sale.
 *
 * SDK-free, pure.
 */

import type { TaxLossRow, TaxLosses } from '@/types/assets';

export const TAX_LOSS_VALIDITY_YEARS = 4;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

/** The last day a row can be used, ISO: 31/12 of year + 4. */
export function taxLossExpiry(year: number): string {
  return `${year + TAX_LOSS_VALIDITY_YEARS}-12-31`;
}

/** A row is expired on a date when its last year is before that date's year (year + 4 < year of the date). */
export function isTaxLossExpired(row: Pick<TaxLossRow, 'year'>, onDateIso: string): boolean {
  return row.year + TAX_LOSS_VALIDITY_YEARS < Number(onDateIso.slice(0, 4));
}

/** The rows still usable on `onDateIso`, the oldest first (the order they are used in). */
export function liveTaxLosses(losses: TaxLosses | undefined | null, onDateIso: string): TaxLossRow[] {
  if (!losses) return [];
  return losses.rows
    .filter((row) => !isTaxLossExpired(row, onDateIso))
    .slice()
    .sort((a, b) => a.year - b.year);
}

export function totalTaxLossEur(rows: ReadonlyArray<Pick<TaxLossRow, 'amountEur'>>): number {
  return rows.reduce((sum, row) => sum + row.amountEur, 0);
}

/** Rows whose last day falls in the year of `onDateIso`: the ones the reader should use first. */
export function expiringThisYear(rows: ReadonlyArray<TaxLossRow>, onDateIso: string): TaxLossRow[] {
  const year = Number(onDateIso.slice(0, 4));
  return rows.filter((row) => row.year + TAX_LOSS_VALIDITY_YEARS === year);
}

/**
 * Reads what Firestore holds: a year between 2000 and 2100 (an integer) and an amount above zero keep a
 * row, anything else drops it; no valid `asOf` or no rows left = nothing saved (`undefined`).
 */
export function parseTaxLosses(raw: unknown): TaxLosses | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { rows, asOf } = raw as { rows?: unknown; asOf?: unknown };
  if (!Array.isArray(rows) || typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return undefined;
  const parsed: TaxLossRow[] = [];
  rows.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const { id, year, amountEur } = entry as Record<string, unknown>;
    if (typeof year !== 'number' || !Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return;
    if (typeof amountEur !== 'number' || !Number.isFinite(amountEur) || amountEur <= 0) return;
    parsed.push({ id: typeof id === 'string' && id ? id : `row-${index}`, year, amountEur });
  });
  return parsed.length > 0 ? { rows: parsed, asOf } : undefined;
}

// ─── Words ─────────────────────────────────────────────────────────────────────────────────────────────

/** The line under the dialog's rows: the total and what the app does with it. */
export const TAX_LOSSES_DIALOG_NOTE =
  'Si usano dalla più vecchia. Una perdita su un titolo di Stato entra al 48,08%: scrivi la cifra che mostra il broker.';

export const TAX_LOSSES_DIALOG_READING =
  "Le perdite che il broker può ancora usare contro le plusvalenze di ETC, azioni e obbligazioni (mai contro i guadagni degli ETF). Copiale dalla posizione fiscale del broker: l'app le usa per stimare, non le cambia da sola.";

/** What a row says about its expiry: «scade il 31/12/2027», plus «quest'anno» when it is the last year. */
export function describeTaxLossExpiry(year: number, onDateIso: string): string {
  const expiry = taxLossExpiry(year);
  const text = `scade il ${expiry.slice(8, 10)}/${expiry.slice(5, 7)}/${expiry.slice(0, 4)}`;
  if (isTaxLossExpired({ year }, onDateIso)) return 'scaduta';
  return year + TAX_LOSS_VALIDITY_YEARS === Number(onDateIso.slice(0, 4)) ? `${text} · quest'anno` : text;
}

/** The row in the Piano: «Zainetto fiscale 750 € · aggiornato al 28/03/2027», or that none is entered. */
export function describeTaxLossesLine(losses: TaxLosses | undefined, onDateIso: string): string {
  const rows = liveTaxLosses(losses, onDateIso);
  if (!losses || rows.length === 0) return 'Zainetto fiscale: non inserito. Le imposte delle vendite si stimano senza.';
  const total = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2, useGrouping: 'always' }).format(totalTaxLossEur(rows));
  const [y, m, d] = losses.asOf.split('-');
  const expiring = expiringThisYear(rows, onDateIso);
  const tail = expiring.length > 0 ? ` · ${expiring.length === 1 ? 'una riga scade' : `${expiring.length} righe scadono`} quest'anno` : '';
  return `Zainetto fiscale: ${total} · aggiornato al ${d}/${m}/${y}${tail}`;
}
