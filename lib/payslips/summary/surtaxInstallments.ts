/**
 * The surtax instalments of the year after, planned against withheld (doc/buste-paga/README.md § 20.4 R8, D-BP49). Pure.
 *
 * The plan is the Anno fiscale's (`model.surtaxes`), from the snapshot when the year is closed; what was withheld is read from
 * row M of the payslips of N+1 (main and extra payslips of a month summed): the balance of N (regional and municipal) and the
 * municipal advance of N+1. One cell per month, January to November of N+1.
 */
import type { Payslip } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { eur } from '../payslipNarrative';
import type { SurtaxResult } from '../tax/surtaxes';

export interface InstallmentCell {
  /** 'YYYY-MM' of N+1. */
  period: string;
  /** Balance + advance instalment of the month, in euros; null without a plan (no residence). */
  planned: number | null;
  /** Σ of the month's withheld surtaxes, in euros; null when the month has no payslip yet. */
  withheld: number | null;
}

export interface InstallmentsComparison {
  year: number;
  hasPlan: boolean;
  cells: InstallmentCell[];
  /** Σ of the planned cells; null without a plan. */
  totalPlanned: number | null;
  /** The months that have a payslip of N+1. */
  monthsRead: number;
  withheldSoFar: number;
  /** Σ of the planned cells of the months read; null without a plan. */
  plannedSoFar: number | null;
  /** withheldSoFar − plannedSoFar, in euros (+ = more withheld than planned); null without a plan or before any month. */
  difference: number | null;
}

/** Below this gap, in cents, the instalments are «in linea» (R8: under 1 € in absolute value). */
const IN_LINE_CENTS = 100;
const MONTHS = 11;

const pad = (m: number) => String(m).padStart(2, '0');

/** True when a payslip of N+1 exists: from then on the tile of the instalments replaces the Addizionali of today (R8). */
export function hasNextYearPayslip(payslips: readonly Payslip[], year: number): boolean {
  return payslips.some((p) => p.period.startsWith(`${year + 1}-`));
}

/** R8: one cell per month January–November of `year + 1`. */
export function compareSurtaxInstallments(plan: SurtaxResult, payslips: readonly Payslip[], year: number): InstallmentsComparison {
  const next = year + 1;
  const hasPlan = plan.status === 'ok';
  const plannedCents = new Map<string, number>();
  if (plan.status === 'ok') {
    for (const r of [...plan.balanceInstallments, ...plan.advanceInstallments]) plannedCents.set(r.period, (plannedCents.get(r.period) ?? 0) + toCents(r.amount));
  }
  const withheldCents = new Map<string, number>();
  for (const p of payslips) {
    if (!p.period.startsWith(`${next}-`)) continue;
    const m = p.surtaxes.M;
    const cents = toCents(m?.regionalPrev ?? 0) + toCents(m?.municipalPrev ?? 0) + toCents(m?.municipalAdvance ?? 0);
    withheldCents.set(p.period, (withheldCents.get(p.period) ?? 0) + cents);
  }
  const cells: InstallmentCell[] = Array.from({ length: MONTHS }, (_, i) => {
    const period = `${next}-${pad(i + 1)}`;
    const w = withheldCents.get(period);
    return { period, planned: hasPlan ? (plannedCents.get(period) ?? 0) / 100 : null, withheld: w === undefined ? null : w / 100 };
  });
  const read = cells.filter((c) => c.withheld !== null);
  const withheldSoFar = read.reduce((s, c) => s + toCents(c.withheld ?? 0), 0);
  const plannedSoFar = hasPlan ? read.reduce((s, c) => s + toCents(c.planned ?? 0), 0) : null;
  const totalPlanned = hasPlan ? cells.reduce((s, c) => s + toCents(c.planned ?? 0), 0) : null;
  return {
    year,
    hasPlan,
    cells,
    totalPlanned: totalPlanned === null ? null : totalPlanned / 100,
    monthsRead: read.length,
    withheldSoFar: withheldSoFar / 100,
    plannedSoFar: plannedSoFar === null ? null : plannedSoFar / 100,
    difference: plannedSoFar === null || read.length === 0 ? null : (withheldSoFar - plannedSoFar) / 100,
  };
}

const monthsWord = (k: number) => `${k} ${k === 1 ? 'mese' : 'mesi'}`;

/**
 * R8: «Previste 745,10 € nel 2027. Finora trattenuti 122,70 € in 2 mesi su 122,68 € previsti: in linea.» Beyond 1 €:
 * «… 124,06 € in 2 mesi, 1,38 € più del previsto.» Without a plan only what was withheld, and what is missing.
 * `closed`: the year is closed, so the residence cannot be given any more (the sentence says it was not given).
 */
export function describeInstallments(c: InstallmentsComparison, closed = false): string {
  const next = c.year + 1;
  if (!c.hasPlan || c.totalPlanned === null) {
    const so = c.monthsRead > 0 ? `Finora trattenuti ${eur(c.withheldSoFar)} in ${monthsWord(c.monthsRead)}. ` : '';
    return closed
      ? `${so}Alla chiusura la residenza al 1° gennaio ${c.year} non era indicata: non c’è una previsione.`
      : `${so}Indica la residenza al 1° gennaio ${c.year} per la previsione.`;
  }
  const head = `Previste ${eur(c.totalPlanned)} nel ${next}.`;
  if (c.monthsRead === 0 || c.difference === null || c.plannedSoFar === null) return `${head} Nessun cedolino del ${next} ancora.`;
  const gap = toCents(c.difference);
  if (Math.abs(gap) < IN_LINE_CENTS) {
    return `${head} Finora trattenuti ${eur(c.withheldSoFar)} in ${monthsWord(c.monthsRead)} su ${eur(c.plannedSoFar)} previsti: in linea.`;
  }
  return `${head} Finora trattenuti ${eur(c.withheldSoFar)} in ${monthsWord(c.monthsRead)}, ${eur(Math.abs(c.difference))} ${gap > 0 ? 'più' : 'meno'} del previsto.`;
}

/** R11: the closed row's answer, «2 di 11 · in linea», «2 di 11 · 1,38 € più»; «nessun mese» before January's payslip. */
export function answerInstallments(c: InstallmentsComparison): string {
  if (c.monthsRead === 0) return 'nessun mese ancora';
  const head = `${c.monthsRead} di ${MONTHS}`;
  if (c.difference === null) return `${head} · ${eur(c.withheldSoFar)}`;
  const gap = toCents(c.difference);
  if (Math.abs(gap) < IN_LINE_CENTS) return `${head} · in linea`;
  return `${head} · ${eur(Math.abs(c.difference))} ${gap > 0 ? 'più' : 'meno'}`;
}
