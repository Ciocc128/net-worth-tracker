/**
 * The fingerprint of an account's expenses (doc/rendimenti-review/ren12a.md § 2, D-REN44): what
 * Rendimenti's cache key says about the rows, without reading them all.
 *
 *   V | N | hash(C)
 *
 *   V  when the last nightly check started (`expense-totals-meta/{uid}.lastVerifiedAt`)
 *   N  how many rows the account has
 *   C  the rows changed since V, less a margin for the devices whose clock is slow
 *
 * Equal fingerprints mean equal rows: with the same V a created or edited row enters C with its
 * content, a deletion lowers N, and what compensates it is a creation, which enters C.
 *
 * SERVER ONLY by use (it hashes with `node:crypto`): the browser receives the string
 * (`POST /api/performance/expenses`) and never builds one.
 */

import { createHash } from 'node:crypto';
import type { Expense } from '@/types/expenses';

/**
 * How far before V the changed rows are read. The app stamps `updatedAt` with the server's time (D-REN72),
 * but a page still open on an older version, or a write it left waiting offline, carries the DEVICE's: without a
 * margin, an edit made just after the nightly check on a device that is behind would be dated before V and
 * never seen. More than a day behind is a declared limit.
 */
export const EXPENSE_CHANGE_MARGIN_MS = 24 * 60 * 60 * 1000;

/** Past this many changed rows (a large import) the fingerprint is not built: the rows are read. */
export const MAX_CHANGED_EXPENSE_ROWS = 200;

/** The instant after which a row counts as changed, for a check that started at `lastVerifiedAt`. */
export function changedSince(lastVerifiedAt: Date): Date {
  return new Date(lastVerifiedAt.getTime() - EXPENSE_CHANGE_MARGIN_MS);
}

/** Whether V can be trusted at all: present, a real date, not after the server's clock. */
export function isUsableVerification(lastVerifiedAt: Date | null, now: Date): lastVerifiedAt is Date {
  return lastVerifiedAt !== null && !Number.isNaN(lastVerifiedAt.getTime()) && lastVerifiedAt.getTime() <= now.getTime();
}

const cents = (value: number | undefined): number => Math.round((Number(value) || 0) * 100);

/**
 * One row as the hash reads it: identity, `updatedAt` and every field a return reader uses
 * (`getCashFlowsFromExpenses`, `buildReturnFlowAdjustments`), plus the links that say which accounts
 * and debts it moves. A list, not a joined string: no value can imitate a separator.
 */
function rowTokens(row: Expense): unknown[] {
  return [
    row.id,
    row.updatedAt.getTime(),
    row.date.getTime(),
    row.type ?? null,
    row.currency ?? null,
    row.expectedFrom ?? null,
    row.balancePending ?? false,
    row.settlementSkipped ?? [],
    row.categoryId ?? null,
    row.subCategoryId ?? null,
    cents(row.amount),
    row.linkedCashAssetId ?? null,
    row.transferCashAssetId ?? null,
    row.feeOfTradeId ?? null,
    row.feeOfTransferId ?? null,
    row.transferFeeExpenseId ?? null,
    row.debtAssetId ?? null,
    row.isDebtPayoff ?? null,
    cents(row.debtPrincipalRepaid),
  ];
}

/**
 * @param input.lastVerifiedAt - V, or null when the account was never checked
 * @param input.rowCount - N
 * @param input.changedRows - C, any order; more than `MAX_CHANGED_EXPENSE_ROWS` = too many
 * @param input.now - The server's clock
 * @returns The fingerprint, or null when the rows cannot be vouched for («unverified»)
 */
export function buildExpenseFingerprint(input: { lastVerifiedAt: Date | null; rowCount: number; changedRows: Expense[]; now: Date }): string | null {
  const { lastVerifiedAt, rowCount, changedRows, now } = input;
  if (!isUsableVerification(lastVerifiedAt, now) || changedRows.length > MAX_CHANGED_EXPENSE_ROWS) return null;
  // By code unit, not by locale: the order must be the same on every host.
  const sorted = [...changedRows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const hash = createHash('sha256').update(JSON.stringify(sorted.map(rowTokens))).digest('hex').slice(0, 20);
  return `v${lastVerifiedAt.getTime()}n${rowCount}c${hash}`;
}
