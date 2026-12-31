/**
 * The running month as Rendimenti measures it: its snapshot together with the copy of its movements, never the live
 * movements — doc/rendimenti-review/ren15b.md §§ 4–5 (D-REN75, D-REN82).
 *
 * The server decides whether the pair can be read (`lib/server/runningMonthReader.ts`) and answers one
 * `RunningMonthCapture`. Here it is applied to what the page has read live: the closed months stay live, the running
 * one comes from the copy or is left out whole. Every figure of Rendimenti and of the PDF starts from this result; the
 * dividend yields and «Plusvalenze realizzate» keep the live lists.
 */
import type { MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Expense } from '@/types/expenses';
import type { ItalyMonth } from '@/types/expenseTotals';
import type { PensionContribution } from '@/types/pension';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import { getItalyDayBoundsUtc } from '@/lib/utils/dateHelpers';
import { italyMonthEnd, italyMonthLabel, italyMonthOf, monthIndex, parseItalyMonthLabel } from '@/lib/utils/expenseTotals';
import { valueEffectMonth } from '@/lib/utils/pensionReturn';
import { snapshotFromData } from '@/lib/utils/snapshotDocument';
import { sortTransactionsForReplay } from '@/lib/utils/assetTransactionUtils';

export type WithheldReason = 'no-copy' | 'mismatch' | 'unreadable' | 'oversize' | 'future-trade' | 'moved' | 'unreachable';

/** A copied document as it travels: only the fields a reader uses, every date an ISO string. */
export type CapturedRow = Record<string, unknown> & { id: string };

export type CaptureSourceName = 'expenses' | 'trades' | 'dividends' | 'contributions';
export type CapturedRows = Record<CaptureSourceName, CapturedRow[]>;

/** A copied document that does not count yet (§ 2.1). No figure reads it before REN1 (D-REN54). */
export interface WaitingRow {
  source: CaptureSourceName;
  reason: 'after-capture-day' | 'balance-pending' | 'no-day' | 'settlement-skipped' | 'not-paid' | 'row-not-counted';
  row: CapturedRow;
}

export interface RunningMonthCapture extends ItalyMonth {
  /** `none`: no snapshot of the month. `withheld`: there is one, and its movements cannot be read as they were. */
  state: 'none' | 'ready' | 'withheld';
  reason?: WithheldReason;
  /** Names what the running month contributes: part of the key of every metric. Independent of the expenses' fingerprint. */
  captureKey: string;
  /** Italian day of the reading, YYYY-MM-DD. The four fields below only when `ready`. */
  captureDay?: string;
  snapshot?: Record<string, unknown>;
  /** The movements that count. */
  sources?: CapturedRows;
  waiting?: WaitingRow[];
}

/** The route did not answer: what was read before for the running month is not used again (§ 4.2 rule 5). */
export function unreachableCapture(now: Date): RunningMonthCapture {
  const month = italyMonthOf(now);
  return { ...month, state: 'withheld', reason: 'unreachable', captureKey: `unreachable-${month.year}-${month.month}` };
}

/**
 * Whether the capture is of the month the clock is in. Across midnight of the last day it is not, until the new day's
 * is read: the month it belonged to is closed, and counts whole from the live lists.
 */
const isCurrent = (capture: RunningMonthCapture, now: Date) => monthIndex(capture) >= monthIndex(italyMonthOf(now));

/** The first month that is not read live. */
const openIndex = (capture: RunningMonthCapture, now: Date) => Math.max(monthIndex(capture), monthIndex(italyMonthOf(now)));

/** The day the measure stops at, when it includes the running month; null when it ends with a closed month. */
export function measuredCaptureDay(capture: RunningMonthCapture, now: Date): string | null {
  return capture.state === 'ready' && isCurrent(capture, now) ? (capture.captureDay ?? null) : null;
}

const copiedRows = (capture: RunningMonthCapture, now: Date, source: CaptureSourceName): CapturedRow[] =>
  measuredCaptureDay(capture, now) ? (capture.sources?.[source] ?? []) : [];

/** The copied rows, minus those the live closed months already hold: a movement never counts in two months. */
function joinCopied<T extends { id: string }>(live: T[], copied: T[]): T[] {
  const ids = new Set(live.map((row) => row.id));
  return [...live, ...copied.filter((row) => !ids.has(row.id))];
}

function withDates<T>(row: CapturedRow, fields: string[]): T {
  const revived: Record<string, unknown> = { ...row };
  for (const field of fields) if (typeof row[field] === 'string') revived[field] = new Date(row[field]);
  return revived as T;
}

/** The movements of Rendimenti: closed months as given, running month from the copy. */
export function measuredExpenses(rows: Expense[], capture: RunningMonthCapture, now: Date): Expense[] {
  const open = openIndex(capture, now);
  return joinCopied(
    rows.filter((row) => monthIndex(italyMonthOf(row.date)) < open),
    copiedRows(capture, now, 'expenses').map((row) => withDates<Expense>(row, ['date', 'createdAt', 'updatedAt'])),
  );
}

interface MeasuredLists {
  snapshots: MonthlySnapshot[];
  trades: AssetTransaction[];
  dividends: DividendReceipt[];
  contributions: PensionContribution[];
}

/** The four lists the base, the flows, the attribution and the invested capital are computed from. */
export function measuredInputs<T extends MeasuredLists>(inputs: T, capture: RunningMonthCapture, now: Date): T {
  const open = openIndex(capture, now);
  const closed = (date: Date) => monthIndex(italyMonthOf(date)) < open;
  const isClosedMonth = (label: string) => {
    const month = parseItalyMonthLabel(label);
    return month !== null && monthIndex(month) < open;
  };
  const snapshots = inputs.snapshots.filter((snapshot) => monthIndex(snapshot) < open);
  if (measuredCaptureDay(capture, now) && capture.snapshot) snapshots.push(snapshotFromData(capture.snapshot));
  // Keep the closed version when an existing receipt moved into the captured month.
  const dividends = copiedRows(capture, now, 'dividends').map((row) => withDates<DividendReceipt>(row, ['paymentDate']));
  const closedDividends = inputs.dividends.filter(d => closed(d.paymentDate));
  const liveIds = new Set(closedDividends.map(d => d.id).filter(Boolean));
  return {
    ...inputs,
    snapshots,
    trades: sortTransactionsForReplay(
      joinCopied(
        inputs.trades.filter((trade) => closed(trade.date)),
        copiedRows(capture, now, 'trades').map((row) => withDates<AssetTransaction>(row, ['date', 'createdAt', 'updatedAt'])),
      ),
    ),
    dividends: [...closedDividends, ...dividends.filter(d => !d.id || !liveIds.has(d.id))],
    contributions: joinCopied(
      inputs.contributions.filter((contribution) => isClosedMonth(valueEffectMonth(contribution))),
      copiedRows(capture, now, 'contributions').map((row) => withDates<PensionContribution>(row, ['date', 'createdAt'])),
    ),
  };
}

/** The last instant a window that closes on `endMonth` measures: the capture day's in the running month. */
export function measuredEnd(endMonth: ItalyMonth, captureDay: string | null): Date {
  const inside = captureDay !== null && captureDay.slice(0, 7) === italyMonthLabel(endMonth);
  // Noon UTC is that same day in Italy, in both halves of the year.
  return inside ? getItalyDayBoundsUtc(new Date(`${captureDay}T12:00:00Z`)).end : italyMonthEnd(endMonth);
}

/**
 * The month left out although it has a snapshot, for the line under the verdict. When the route did not answer nobody
 * knows whether there is one: the page's own list says it.
 */
export function withheldMonth(capture: RunningMonthCapture, liveSnapshots: MonthlySnapshot[], now: Date): (ItalyMonth & { reason: WithheldReason }) | null {
  if (capture.state !== 'withheld' || !capture.reason || !isCurrent(capture, now)) return null;
  if (capture.reason === 'unreachable' && !liveSnapshots.some((snapshot) => monthIndex(snapshot) === monthIndex(capture))) return null;
  return { year: capture.year, month: capture.month, reason: capture.reason };
}
