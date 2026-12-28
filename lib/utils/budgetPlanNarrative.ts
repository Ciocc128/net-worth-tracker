/**
 * The words of the «Piano dei budget» window (PB2, doc/pianificazione-budget/README.md § 6) that belong
 * to the window alone: its opening line, the notes of its three cells and of its rows. The plan's own
 * sentences (the verdict, the ceiling, the fit) are in `budgetNarrative.ts` (PB1). A module of its own so
 * that only the window's chunk carries it.
 *
 * A clause the data cannot support is dropped: no history, no average; no totals document, no «Nel 2025».
 */

import { MONTH_NAMES } from '@/lib/constants/months';
import type { BudgetPeriod } from '@/types/budget';
import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import { PLAN_HISTORY_MONTHS, committedFloor, committedTotal, isBelowCommitted, planYear, writtenSpending, type BudgetPlan, type IncomeProposal, type PlanBarPart, type VoiceForecast, type VoiceReplacement } from '@/lib/utils/budgetPlan';
import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt } from '@/lib/utils/formatters';
import { getItalyDateIso, getItalyMonthYear, toDate } from '@/lib/utils/dateHelpers';
import { hasNoDay } from '@/lib/utils/expectedPeriod';
import { isSetAside } from '@/lib/utils/judgedMonth';
import { articleForPercent } from '@/lib/utils/patrimonioNarrative';
import { reminderName } from '@/lib/utils/recurringReminders';
import { averagesCover } from '@/lib/utils/budgetPlanReminder';

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });
const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);
const monthName = (month: number) => MONTH_NAMES[month - 1].toLowerCase();
/** «dicembre 2025» for a month index (`year × 12 + month − 1`). */
const monthLabel = (index: number) => `${monthName((index % 12) + 1)} ${Math.floor(index / 12)}`;
/** «ad agosto», «a ottobre»: the «d» only before the same vowel (§ 11.4). */
const toMonth = (index: number) => `${monthLabel(index).startsWith('a') ? 'ad' : 'a'} ${monthLabel(index)}`;

/** «3 ottobre 2026», «1° ottobre 2026». */
function longDay(date: Date): string {
  const [year, month, day] = getItalyDateIso(date).split('-').map(Number);
  return `${day === 1 ? '1°' : day} ${monthName(month)} ${year}`;
}

/** «25%», «20,5%»: a decimal only when it prints one. */
function percent(value: number): { text: string; article: string } {
  const decimals = Math.abs(value - Math.round(value)) < 0.05 ? 0 : 1;
  return { text: formatPercentageIt(value, decimals), article: articleForPercent(value, decimals) };
}

/**
 * The line under the title. In December the plan is next year's but the budgets start now (D-PB24), and a plan not
 * saved yet is better made in January, once December is in the averages (D-PB28).
 */
export function describePlanOpening(now: Date, compact: boolean, planSaved = false): string {
  const { year, month } = getItalyMonthYear(now);
  const start = compact
    ? 'Parti dal risparmio che vuoi.'
    : 'Parti dal risparmio che vuoi: quello che resta delle entrate è la spesa possibile.';
  const when =
    planYear(now) > year
      ? `Se salvi ora i budget valgono già da dicembre ${year}, anche per l'email di fine mese.`
      : `Valgono da ${monthName(month)} in poi.`;
  const advice = planYear(now) > year && !planSaved ? ' Conviene farlo a gennaio, quando le medie comprenderanno anche dicembre.' : '';
  return `${start}${advice} ${when}`;
}

/**
 * The box at the head of the window in January, on a plan saved before the year began: its averages had not the whole
 * of December (§ 11.5). Null in any other month, after a save made in the year, and without a history to speak of.
 */
export function describeJanuaryReview(savedAt: Date | null, now: Date, months: number): string | null {
  const { year, month } = getItalyMonthYear(now);
  if (!savedAt || month !== 1 || months === 0 || getItalyMonthYear(savedAt).year >= year) return null;
  return `Hai salvato il piano il ${longDay(savedAt)}. Ora le medie comprendono ${averagesCover(year - 1, months >= PLAN_HISTORY_MONTHS)}: ricontrolla entrate e previsioni.`;
}

/** «medie: da dicembre 2025 a novembre 2026»; a short history says how many months it has. */
export function describeAverageWindow(now: Date, months: number): string {
  if (months === 0) return 'nessuno storico';
  const { year, month } = getItalyMonthYear(now);
  const label = (back: number) => monthLabel(year * 12 + month - 1 - back);
  if (months === 1) return `media su 1 mese: ${label(1)}`;
  const range = `da ${label(months)} a ${label(1)}`;
  return months < PLAN_HISTORY_MONTHS ? `media su ${months} mesi: ${range}` : `medie: ${range}`;
}

const lastMonths = (months: number) => (months === 1 ? "Nell'ultimo mese" : `Negli ultimi ${months} mesi`);

/** Under the income's figure; `fromHistory` when that figure is the proposal, which a missing December leaves short. */
export function describeIncomeHistory(
  proposal: IncomeProposal,
  lastYear: { year: number; income: number } | null,
  fromHistory = false,
): Narrative {
  return [
    prose(`${lastMonths(proposal.months)} `),
    figure(euro(proposal.monthly * proposal.months)),
    ...(proposal.months > 1 ? [prose(', in media '), figure(euro(proposal.monthly)), prose(' al mese')] : []),
    prose('.'),
    ...(lastYear ? [prose(` Nel ${lastYear.year} `), figure(euro(lastYear.income)), prose('.')] : []),
    ...(fromHistory && proposal.missingDecember ? [prose(" Dicembre non c'è: se ricevi la tredicesima, aggiungila a mano.")] : []),
  ];
}

/** Under an income saved from the history: the figure is that day's, «Ricalcola» follows it. */
export function describeIncomeProposedOn(date: Date): string {
  return `Proposta il ${longDay(date)}.`;
}

/** Under the savings: the other unit of what is written, and what the history kept. */
export function describeSavings(
  written: { mode: 'amount' | 'percent'; euro: number; income: number | null } | null,
  proposal: IncomeProposal | null,
): Narrative {
  const out: Narrative = [];
  if (written?.mode === 'percent') out.push(prose('Sono '), figure(euro(written.euro)), prose(" nell'anno. "));
  else if (written && written.income !== null && written.income > 0) {
    const share = percent((written.euro / written.income) * 100);
    out.push(prose(`È ${share.article}`), figure(share.text), prose(' delle entrate. '));
  }
  if (!proposal) return out;
  if (proposal.savings < 0) {
    out.push(prose(`${lastMonths(proposal.months)} hai speso `), figure(euro(proposal.savings)), prose(' più delle entrate.'));
    return out;
  }
  out.push(prose(`${lastMonths(proposal.months)} hai risparmiato `), figure(euro(proposal.savings)));
  if (proposal.savingsPercent !== null) {
    const share = percent(proposal.savingsPercent);
    out.push(prose(`, ${share.article}${share.text}`));
  }
  out.push(prose('.'));
  return out;
}

/** Under «Spesa possibile». */
export function describeSpendable(plan: BudgetPlan): Narrative {
  if (plan.spendable === null) return [prose('Entrate meno risparmio.')];
  if (plan.status !== 'ok') return [];
  if (plan.outside < 0.5) return [prose('Tutta sotto il tetto: nessuna spesa «fuori dal budget» prevista.')];
  return [
    prose('Tolti '),
    figure(euro(plan.outside)),
    prose(' «fuori dal budget», restano '),
    figure(euro(plan.limit!)),
    prose(' sotto il tetto.'),
  ];
}

/** The legend of the plan's bar. */
export function planBarLabel(part: PlanBarPart, remaining: number): string {
  switch (part) {
    case 'spent':
      return 'Speso finora';
    case 'monthly':
      return `Budget del mese × ${remaining}`;
    case 'annual':
      return "Budget dell'anno";
    case 'unbudgeted':
      return 'Senza budget, alla previsione';
    case 'over':
      return 'Oltre';
  }
}

export interface VoiceNote {
  tone: 'calendar' | 'muted' | 'warning';
  text: string;
}

/**
 * The one note under a row's name. First a budget below what is already spent or promised, in amber; then
 * what the calendar holds: a series that moves the forecast away from the average, and the single expenses
 * promised; last, why a voice without a budget is proposed «all'anno» — the few months, or the one that
 * weighs too much («9 mesi su 12» would not explain a peak).
 */
export function describeVoiceNote(
  voice: VoiceForecast,
  remaining: number,
  proposed: BudgetPeriod | null,
  budget: { amount: number; period: BudgetPeriod } | null = null,
): VoiceNote | null {
  const promised = voice.promised > 0;
  if (budget && isBelowCommitted(budget.amount, voice, budget.period, remaining)) {
    const annual = budget.period === 'annual';
    const spent = voice.singlesAhead - voice.promised + (annual ? voice.spentInClosedMonths : 0) > 0.005;
    const ahead = voice.seriesAhead > 0 ? 'in calendario' : promised ? 'promessi' : null;
    // A closed month can hold money set aside and still in the account.
    const past = annual && voice.setAsideInClosedMonths > 0.005 ? 'Già spesi o accantonati' : 'Già spesi';
    let what = past;
    if (ahead && spent) what = past === 'Già spesi' ? `Già spesi o ${ahead}` : `Già spesi, accantonati o ${ahead}`;
    else if (ahead) what = voice.seriesAhead > 0 ? 'In calendario' : 'Già promessi';
    // Up to the euro: 900,40 promised against a budget of 900 must not read «già promessi 900».
    // Cents on the whole, before dividing: 960,04 a year is above 80 a month, and must print 81.
    const upToEuro = (total: number, months: number) => euro(Math.ceil(Math.round(total * 100) / (months * 100)));
    // Single expenses have no figure «al mese»: the lowest budget that covers them stands for it. A series has one.
    const monthly = () => (voice.singlesAhead > 0 ? euro(committedFloor(voice, 'monthly', remaining)) : upToEuro(voice.seriesAhead, remaining));
    const amount = annual ? upToEuro(committedTotal(voice, 'annual'), 1) : `${monthly()} al mese`;
    return { tone: 'warning', text: `${what} ${amount}: il budget è più basso.` };
  }
  const series = voice.seriesAhead / remaining;
  const calendar = [
    ...(series > 0 && Math.abs(voice.ordinaryAhead / remaining + series - voice.monthly) > 10 ? [`in calendario ${euro(series)} al mese`] : []),
    ...(promised ? [`già promessi ${euro(voice.promised)}`] : []),
  ];
  if (calendar.length > 0) return { tone: 'calendar', text: calendar.join(' · ') };
  if (proposed !== 'annual' || voice.monthsWithSpending === 0) return null;
  if (voice.monthsWithSpending > 6) {
    return { tone: 'muted', text: `${formatPercentageIt((voice.peak / voice.total) * 100, 0)} in un mese: meglio all'anno` };
  }
  const count = voice.monthsWithSpending === 1 ? '1 mese' : `${voice.monthsWithSpending} mesi`;
  return { tone: 'muted', text: `${count} su ${voice.months}: meglio all'anno` };
}

export interface ReplacedNote {
  /** The line under the name: how many rows, and why they left the forecast. */
  summary: string;
  /** What it opens on: one sentence per series, then what the rows still count in. */
  detail: string;
}

/** «Da dicembre 2025 ad agosto 2026, 500 € al mese.», without the capital and the full stop. */
function describeReplacedRows(rows: VoiceReplacement['rows']): string {
  const from = rows[0];
  const to = rows[rows.length - 1];
  if (rows.length === 1) {
    // A row without a certain day, or set aside in another month than its payment, is named by the month it weighs on.
    const when = hasNoDay(from.row) || isSetAside(from.row) ? monthLabel(from.month) : longDay(toDate(from.row.date));
    return `${when}, ${euro(from.row.amount)}`;
  }
  const amounts = rows.map(({ row }) => Math.abs(row.amount));
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  // Compared as printed: 12,20 and 12,40 are both 12 €.
  const amount = euro(low) === euro(high) ? euro(low) : `tra ${formatNumberIt(low, 0)} e ${euro(high)}`;
  const range = `da ${monthLabel(from.month)} ${toMonth(to.month)}, ${amount}`;
  // One row a month at most, so a month left out is one row short.
  return to.month - from.month + 1 === rows.length ? `${range} al mese` : `${rows.length} voci ${range} ciascuna`;
}

/**
 * The second note of a row (D-PB27): the rows written by hand that a series replaced, counted once. It opens on which
 * ones, because a rule that takes money out of a forecast must be checkable; null when there are none.
 */
export function describeReplaced(replaced: readonly VoiceReplacement[]): ReplacedNote | null {
  const count = replaced.reduce((sum, { rows }) => sum + rows.length, 0);
  if (count === 0) return null;
  const one = count === 1;
  const summary = replaced.some(({ ahead }) => ahead)
    ? one
      ? '1 voce a mano ora è in serie: contata una volta'
      : `${count} voci a mano ora sono in serie: contate una volta`
    : `${one ? '1 voce' : `${count} voci`} a mano di una serie finita: fuori dalla previsione`;

  const sentences = replaced.map(({ first, rows, countedUntil }) => {
    const what = describeReplacedRows(rows);
    const named = replaced.length > 1 ? `${reminderName(first)}: ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
    if (countedUntil === null) return `${named}.`;
    return `${named}. Nella previsione ${rows.length === 1 ? 'conta' : 'contano'} fino ${toMonth(countedUntil)}.`;
  });
  const partly = replaced.some(({ countedUntil }) => countedUntil !== null);
  sentences.push(`${one ? 'Resta' : 'Restano'} nella media${partly ? '' : ', non nella previsione'}.`);
  return { summary, detail: sentences.join(' ') };
}

/**
 * The sentence under a row's budget when it is not the forecast (D-PB33), per month or per year as the budget is. Null
 * within what «Usa» rounds away (60 € a year for a monthly budget, 25 for an annual one), without a budget, without a
 * forecast to compare with, and below what is spent or in the calendar: the amber note under the name says that
 * (D-IM18). It reads the budget as written (D-IM17).
 */
export function describeForecastGap(
  voice: VoiceForecast,
  budget: { amount: number; period: BudgetPeriod } | null,
  remaining: number,
): string | null {
  if (budget === null || (voice.months === 0 && voice.forecast === 0)) return null;
  const { period } = budget;
  if (isBelowCommitted(budget.amount, voice, period, remaining)) return null;
  const gap = writtenSpending(budget, voice, remaining) - voice.forecast;
  if (Math.abs(gap) <= (period === 'monthly' ? 60 : 25)) return null;
  const side = gap < 0 ? 'in meno' : 'in più';
  if (period === 'annual') return `${euro(gap)} all'anno ${side} della previsione`;
  return `${euro(gap / remaining)} al mese ${side} della previsione`;
}

/** The closed row «Obiettivi di entrata». */
export function describeIncomeTargets(count: number): string {
  if (count === 0) return 'nessuno';
  return count === 1 ? '1 obiettivo' : `${count} obiettivi`;
}

/** The closed row «Avvisi soglia». */
export function describeAlerts(enabled: boolean, thresholds: readonly number[]): string {
  if (!enabled) return 'spenti';
  return thresholds.length === 0 ? 'nessuna soglia' : `attivi a ${thresholds.join(' · ')}%`;
}
