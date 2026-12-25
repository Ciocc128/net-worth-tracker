/**
 * Which months stand behind the mean of «Andamento del mese» (doc/cashflow-revisione/README.md § 5.2.1, D-CF43–D-CF45):
 * the app proposes (the out-of-scale months are out), the reader's choice wins, and only what differs from the proposal
 * is stored. A choice names a calendar month, so it holds for every period. Pure, SDK-free.
 */

import type { SpendingTrendMonths } from '@/types/assets';

/** Fewer than two months are not a mean: the last two kept cannot be taken out. */
export const TREND_MIN_AVERAGE_MONTHS = 2;

export const NO_TREND_CHOICE: SpendingTrendMonths = { out: [], in: [] };

export const trendMonthKey = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

/** A closed month as the window lists it: its whole spending is what the out-of-scale judgement reads. */
export interface TrendMonthChoice {
  year: number;
  month: number;
  total: number;
  /** The app's own judgement (D-CF7), never recomputed on what the reader takes out (D-CF44). */
  outOfScale: boolean;
  /** Behind the mean. */
  kept: boolean;
  /** Where the reader overrode the judgement; null = the app's proposal stands. */
  manual: 'out' | 'in' | null;
}

export interface ResolvedTrendMonths {
  months: TrendMonthChoice[];
  /** The stored choice would leave fewer than two of these months: here the proposal holds, the choice stays stored. */
  choiceIgnored: boolean;
}

/** The judgement and the stored choice, merged over the closed months of one period. */
export function resolveTrendMonths(months: readonly Omit<TrendMonthChoice, 'kept' | 'manual'>[], choice: SpendingTrendMonths): ResolvedTrendMonths {
  const chosen = months.map((m): TrendMonthChoice => {
    const key = trendMonthKey(m.year, m.month);
    // A stored choice that says what the judgement says by now is no override.
    const manual = choice.out.includes(key) && !m.outOfScale ? 'out' : choice.in.includes(key) && m.outOfScale ? 'in' : null;
    return { ...m, manual, kept: manual ? manual === 'in' : !m.outOfScale };
  });
  const overridden = chosen.some((m) => m.manual !== null);
  if (!overridden || chosen.filter((m) => m.kept).length >= TREND_MIN_AVERAGE_MONTHS) return { months: chosen, choiceIgnored: false };
  return { months: months.map((m) => ({ ...m, manual: null, kept: !m.outOfScale })), choiceIgnored: true };
}

/** With two kept, those two cannot be taken out. */
export function canToggleTrendMonth(months: readonly TrendMonthChoice[], target: TrendMonthChoice): boolean {
  return !target.kept || months.filter((m) => m.kept).length > TREND_MIN_AVERAGE_MONTHS;
}

/** The choice after a tap on `target`; the same choice when the tap is refused. */
export function toggleTrendMonth(choice: SpendingTrendMonths, resolved: ResolvedTrendMonths, target: TrendMonthChoice): SpendingTrendMonths {
  if (!canToggleTrendMonth(resolved.months, target)) return choice;
  const key = trendMonthKey(target.year, target.month);
  // An ignored choice is not what the reader sees: the tap starts from the proposal shown, for these months.
  const dropped = new Set(resolved.choiceIgnored ? resolved.months.map((m) => trendMonthKey(m.year, m.month)) : [key]);
  const next = { out: choice.out.filter((k) => !dropped.has(k)), in: choice.in.filter((k) => !dropped.has(k)) };
  const kept = !target.kept;
  if (kept === target.outOfScale) next[kept ? 'in' : 'out'].push(key);
  return { out: next.out.sort(), in: next.in.sort() };
}

/**
 * What the reader changed (`before` → `after`), laid over what the account holds NOW: a month chosen meanwhile on another
 * device is not in either list and stays as it is there.
 */
export function rebaseTrendMonths(stored: SpendingTrendMonths, before: SpendingTrendMonths, after: SpendingTrendMonths): SpendingTrendMonths {
  const side = (choice: SpendingTrendMonths, key: string) => (choice.out.includes(key) ? 'out' : choice.in.includes(key) ? 'in' : null);
  const changed = [...new Set([...before.out, ...before.in, ...after.out, ...after.in])].filter((key) => side(before, key) !== side(after, key));
  const list = (name: 'out' | 'in') => [...stored[name].filter((key) => !changed.includes(key)), ...changed.filter((key) => side(after, key) === name)].sort();
  return { out: list('out'), in: list('in') };
}

/** What Firestore holds, read safely: anything but the two lists is no choice; a month in both lists contradicts itself and drops. */
export function parseTrendMonths(raw: unknown): SpendingTrendMonths | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { out, in: back } = raw as { out?: unknown; in?: unknown };
  if (!Array.isArray(out) || !Array.isArray(back)) return undefined;
  const keys = (list: unknown[]) => [...new Set(list.filter((k): k is string => typeof k === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(k)))].sort();
  const [outKeys, inKeys] = [keys(out), keys(back)];
  return { out: outKeys.filter((k) => !inKeys.includes(k)), in: inKeys.filter((k) => !outKeys.includes(k)) };
}
