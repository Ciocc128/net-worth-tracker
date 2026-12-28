/**
 * The Cashflow sentences that OTHER pages print too: Panoramica (the two category rankings) and Analisi.
 *
 * Apart from `cashflowNarrative.ts`, which holds Tracciamento's own: importing one sentence from there brought all of
 * them, and the modules they judge with, into the first load of those pages (doc/guide/velocita.md).
 */

import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import type { CategoryRanking, PeriodCashflowTotals, PeriodDelta, ScheduledSlice } from '@/lib/utils/tracciamentoSummary';
import { cachedFormatCurrencyEUR, formatNumberIt as formatNumber, formatPercentageIt as formatPercentage } from '@/lib/utils/formatters';
import { articleForPercent, ofThePercent } from '@/lib/utils/patrimonioNarrative';

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });
const signed = (text: string, sign: 'positive' | 'negative'): NarrativeSegment => ({ text, mono: true, sign });
const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "il 40%", "l'8%", "lo 0%" — the printed integer decides the article. */
export function percentWithArticle(value: number): NarrativeSegment[] {
  return [prose(articleForPercent(value, 0)), figure(formatPercentage(value, 0))];
}

/**
 * "Il 40% va in Casa; le prime tre fanno il 68%." / "L'87% arriva da Stipendio." — the
 * concentration a ranked list shows but does not say. The phrasing works for any category
 * name because the name is never the grammatical subject.
 */
export function describeCategoryShare(ranking: CategoryRanking, kind: 'expenses' | 'income'): Narrative | null {
  const [top, ...rest] = ranking.rows;
  if (!top) return null;
  const verb = kind === 'income' ? 'arriva da' : 'va in';

  const preposition = kind === 'income' ? 'da' : 'in';
  if (rest.length === 0) return [prose(`Tutto ${preposition} ${top.category}.`)];

  // Decided on the printed integer: a 99,6% share prints as 100% and must not claim it all.
  const narrative: Narrative =
    Math.round(top.percentage) >= 100
      ? [prose(`Quasi tutto ${preposition} ${top.category}`)]
      : (() => {
          const [article, share] = percentWithArticle(top.percentage);
          return [{ ...article, text: capitalise(article.text) }, share, prose(` ${verb} ${top.category}`)];
        })();

  // The top-three clause only when something lies beyond them — otherwise it is a tautology.
  const beyondThree = ranking.rows.length > 3 || ranking.remainder !== null;
  if (kind === 'expenses' && ranking.rows.length >= 3 && beyondThree) {
    const topThree = ranking.rows.slice(0, 3).reduce((sum, row) => sum + row.percentage, 0);
    narrative.push(
      prose('; le prime tre fanno '),
      ...(Math.round(topThree) >= 100 ? [prose('quasi tutto')] : percentWithArticle(topThree)),
    );
  }
  narrative.push(prose('.'));
  return narrative;
}

/**
 * A category ranking as a closed row answers it: «Auto 29%», the first row as `RankedRows` prints
 * it (the share rounded to the integer). One category is «tutto in Casa» with no figure (it is the
 * whole total), and a first share that PRINTS as 100% beside other rows is «quasi tutto in Casa»,
 * the reading's own words — the row never claims it all. Null without rows (the empty state).
 * Shared by Tracciamento and Analisi, whose category tiles are the same tile.
 */
export function describeCategoryShareAnswer(ranking: CategoryRanking, kind: 'expenses' | 'income'): Narrative | null {
  const [top, ...rest] = ranking.rows;
  if (!top) return null;
  const preposition = kind === 'income' ? 'da' : 'in';
  if (rest.length === 0) return [prose(`tutto ${preposition} ${top.category}`)];
  const share = Math.round(top.percentage);
  if (share >= 100) return [prose(`quasi tutto ${preposition} ${top.category}`)];
  return [prose(top.category), figure(`${share}%`)];
}

/**
 * A delta as the reader sees it: one decimal, so a change that prints as 0,0% is narrated as
 * no change — the direction follows the figure AS PRINTED, like the article does.
 */
export function printedDelta(delta: number): number {
  return Math.round(Math.abs(delta) * 10) / 10;
}

/**
 * "Entrate in aumento del 3,2% su luglio; per ogni euro speso ne entrano 1,67." — the two
 * facts the verdict does not state: how income moved, and the coverage ratio (kept next to
 * the savings rate on purpose: same relationship, different unit).
 */
export function describePeriodCashflow(totals: PeriodCashflowTotals, delta: PeriodDelta | null, comparison: string | null): Narrative | null {
  const clauses: Narrative[] = [];

  if (delta && delta.income !== null && comparison) {
    const printed = printedDelta(delta.income);
    if (printed === 0) {
      clauses.push([prose(`entrate invariate ${comparison}`)]);
    } else {
      const rising = delta.income > 0;
      clauses.push([
        prose(`entrate in ${rising ? 'aumento' : 'calo'} ${ofThePercent(printed)}`),
        signed(formatPercentage(printed, 1), rising ? 'positive' : 'negative'),
        prose(` ${comparison}`),
      ]);
    }
  }
  if (totals.coverageRatio !== null) {
    clauses.push([prose('per ogni euro speso ne entrano '), figure(formatNumber(totals.coverageRatio, 2))]);
  }
  if (clauses.length === 0) return null;

  const narrative: Narrative = [];
  clauses.forEach((clause, index) => {
    if (index > 0) narrative.push(prose('; '));
    narrative.push(...clause);
  });
  narrative[0] = { ...narrative[0], text: capitalise(narrative[0].text) };
  narrative.push(prose('.'));
  return narrative;
}

/**
 * "Nel totale ci sono ancora 1850 € di spese e 500 € di entrate già in calendario da qui a fine
 * anno." — the second sentence of the verdict whenever the period reaches past today; null when
 * it does not.
 *
 * It opens on «Nel totale» and not on «In calendario» because the amount is INSIDE the figure
 * the verdict has just printed, not beside it. The bare existential form shipped until
 * 2026-08-30 and read as an addition — «spese 2910 €. In calendario ci sono ancora 1850 €»
 * invites the reader to sum to 4760, when 1850 is part of the 2910. Centri di Costo says the
 * same words about a total that genuinely EXCLUDES them, which is the other half of the reason
 * this one has to be unambiguous.
 *
 * The verb agrees with the AMOUNT, not with the number of clauses: «1850 €» is plural however
 * few clauses follow it. Only a lone «1 €» takes the singular, and «1 €» means the figure AS
 * PRINTED — the euro figures here are compact, so 1,40 € prints as «1 €» and reads as one.
 * Same rule as `articleForPercent`: Italian grammar follows what the reader sees.
 *
 * `horizon` closes the sentence with how far the figure reaches («a fine mese»); without one
 * the sentence still stands, it just stops at the amount.
 */
export function scheduledSentence(scheduled: ScheduledSlice, horizon: string | null): Narrative | null {
  const amounts: number[] = [];
  const parts: Narrative[] = [];
  if (scheduled.expenses > 0) {
    amounts.push(scheduled.expenses);
    parts.push([figure(euro(scheduled.expenses)), prose(' di spese')]);
  }
  if (scheduled.income > 0) {
    amounts.push(scheduled.income);
    parts.push([figure(euro(scheduled.income)), prose(' di entrate')]);
  }
  if (parts.length === 0) return null;

  const singular = amounts.length === 1 && Math.round(amounts[0]) === 1;
  const narrative: Narrative = [prose(' Nel totale '), prose(singular ? "c'è ancora " : 'ci sono ancora ')];
  parts.forEach((part, index) => {
    if (index > 0) narrative.push(prose(' e '));
    narrative.push(...part);
  });
  narrative.push(prose(' già in calendario'));
  if (horizon) narrative.push(prose(` da qui ${horizon}`));
  narrative.push(prose('.'));
  return narrative;
}

/**
 * The same words as a caption of their own — the leading space of `scheduledSentence` dropped, so
 * the clause can open a line instead of closing a sentence. The `scope` of a verdict whose strip
 * prints totals that CONTAIN the calendar (The Binding-Clause Rule, since 2026-10-10: rendered at
 * every width by `PageVerdict`, after the strip on a phone and under the paragraph at 1440).
 */
export function scheduledScope(scheduled: ScheduledSlice, horizon: string | null): Narrative | null {
  const sentence = scheduledSentence(scheduled, horizon);
  if (!sentence) return null;
  return [{ ...sentence[0], text: sentence[0].text.trimStart() }, ...sentence.slice(1)];
}
