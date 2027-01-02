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
import { getItalyDateIso, getItalyDayBoundsUtc } from '@/lib/utils/dateHelpers';
import { italyMonthEnd, italyMonthLabel, italyMonthOf, monthIndex, parseItalyMonthLabel } from '@/lib/utils/expenseTotals';
import { valueEffectMonth } from '@/lib/utils/pensionReturn';
import { snapshotFromData } from '@/lib/utils/snapshotDocument';
import { sortTransactionsForReplay } from '@/lib/utils/assetTransactionUtils';

export type WithheldReason = 'no-copy' | 'mismatch' | 'unreadable' | 'oversize' | 'future-trade' | 'moved' | 'unreachable';

/** A copied document as it travels: only the fields a reader uses, every date an ISO string. */
export type CapturedRow = Record<string, unknown> & { id: string };

export type CaptureSourceName = 'expenses' | 'trades' | 'dividends' | 'contributions';
export type CapturedRows = Record<CaptureSourceName, CapturedRow[]>;

/** A copied document that does not count yet (§ 2.1). No figure reads it; the unpaid dividends feed the questions to the owner. */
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
  /** Payments of other months whose income is in the copy, as they were linked when it was taken. Absent = an older copy, which did not look. */
  incomeLinks?: IncomeLink[];
}

/** One link made by hand between a payment and the income it is. */
export interface IncomeLink {
  dividendId: string;
  incomeId: string;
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

/**
 * A closed payment with the link the copy knew, when its income is a copied row (ren1.md § 3.3 «Read»): the income of the
 * running month stops counting as interest only from the copy that was taken with the link, and keeps not counting until
 * the next one, also when the payment now names another income. Any other link is of closed months, and is read live.
 */
function withCopiedLink(receipt: DividendReceipt, linkedInCopy: Map<string, string>, copiedIncomes: Set<string>): DividendReceipt {
  if (!receipt.id) return receipt;
  const live = receipt.matchedExpenseId;
  const copied = linkedInCopy.get(receipt.id);
  const measured = { ...receipt };
  if (copied && copied !== live && copiedIncomes.has(copied)) measured.releasedMatchId = copied;
  if (live && copied !== live && copiedIncomes.has(live)) {
    measured.matchedExpenseId = undefined;
    measured.savedMatchId = live;
  }
  return measured;
}

/** A copied payment with what the copy cannot say and no figure reads: its name, the answers given since. */
function withLiveAnswers(copied: DividendReceipt, live: DividendReceipt | undefined): DividendReceipt {
  if (!live) return copied;
  const isAnsweredSince = !copied.expenseId && copied.matchedExpenseId !== live.matchedExpenseId;
  return {
    ...copied,
    assetName: live.assetName,
    dividendType: live.dividendType,
    distinctIncomeReviews: live.distinctIncomeReviews,
    ...(isAnsweredSince ? { savedMatchId: live.matchedExpenseId, releasedMatchId: copied.matchedExpenseId } : {}),
  };
}

/** The four lists the base, the flows, the attribution and the invested capital are computed from, and the payments that wait. */
export function measuredInputs<T extends MeasuredLists>(inputs: T, capture: RunningMonthCapture, now: Date): T & { waitingDividends: DividendReceipt[] } {
  const open = openIndex(capture, now);
  const closed = (date: Date) => monthIndex(italyMonthOf(date)) < open;
  const isClosedMonth = (label: string) => {
    const month = parseItalyMonthLabel(label);
    return month !== null && monthIndex(month) < open;
  };
  const snapshots = inputs.snapshots.filter((snapshot) => monthIndex(snapshot) < open);
  if (measuredCaptureDay(capture, now) && capture.snapshot) snapshots.push(snapshotFromData(capture.snapshot));
  // Keep the closed version when an existing receipt moved into the captured month.
  const liveById = new Map(inputs.dividends.flatMap((d) => (d.id ? [[d.id, d] as const] : [])));
  const fromCopy = (row: CapturedRow) => withLiveAnswers(withDates<DividendReceipt>(row, ['paymentDate']), liveById.get(row.id));
  const dividends = copiedRows(capture, now, 'dividends').map(fromCopy);
  const waiting = measuredCaptureDay(capture, now) ? (capture.waiting ?? []) : [];
  const waitingDividends = waiting
    .filter(({ source, reason }) => source === 'dividends' && reason === 'not-paid')
    .map(({ row }) => fromCopy(row))
    // Announced for a later day: nobody can have typed its income yet.
    .filter((d) => getItalyDateIso(d.paymentDate) <= (capture.captureDay ?? ''));
  const copiedIncomes = new Set([...copiedRows(capture, now, 'expenses'), ...waiting.filter(({ source }) => source === 'expenses').map(({ row }) => row)].map((row) => row.id));
  const linkedInCopy = new Map(copiedIncomes.size > 0 ? (capture.incomeLinks ?? []).map((link) => [link.dividendId, link.incomeId]) : []);
  const closedDividends = inputs.dividends.filter(d => closed(d.paymentDate)).map((d) => withCopiedLink(d, linkedInCopy, copiedIncomes));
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
    waitingDividends: waitingDividends.filter((d) => !d.id || !liveIds.has(d.id)),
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
