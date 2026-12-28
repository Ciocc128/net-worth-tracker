/**
 * When a cashflow row moves the balance of its account — the ONE rule, shared by the expense form,
 * the deletes, «Collega la serie» and the server job that settles what came due.
 *
 * A row linked to an account moves it ON ITS OWN DATE (owner, 2026-09-19). Until then the row
 * carries `balancePending: true` and moves nothing; the day its Italian calendar date arrives the
 * server settles it (`lib/server/cashSettlement.ts`, run before every snapshot) and clears the
 * flag. Before this rule a series moved its account ONCE, for its first row, the day it was saved,
 * and the other occurrences never at all — a mortgage entered in January for the whole year left
 * the account eleven instalments too high by December — and a single row dated in the future moved
 * the account the day it was typed.
 *
 * The flag's ABSENCE means «applied» for a linked row: every row written before the rule moved its
 * account at save time, so no migration is needed and nothing old is ever applied twice.
 *
 * The same date, and the same flag, govern the OTHER thing a row can move: a `debt` row linked to a
 * property (`debtAssetId`) pays down its debt on its date (lib/utils/mortgageRepayment.ts). One
 * flag for both, so a row is never half-settled.
 *
 * SDK-free: plain rows in, balance effects out.
 */

import { toDate } from '@/lib/utils/dateHelpers';
import { roundToCents } from '@/lib/utils/cents';
import type { Expense } from '@/types/expenses';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

/** What a row does to one account: `delta` euro added to its balance (negative = debited). */
export interface BalanceEffect {
  assetId: string;
  delta: number;
}

/** The fields that decide a row's effect on the accounts. */
export type SettlementRow = Pick<Expense, 'type' | 'amount' | 'linkedCashAssetId' | 'transferCashAssetId' | 'debtAssetId'> & {
  balancePending?: boolean;
  settlementSkipped?: string[];
};

/**
 * A row dated AFTER today (Italian calendar day) waits for its date; today's and past rows move the
 * account at once. The same boundary as Tracciamento's «in calendario» (`isScheduledRow`).
 */
export function settlesLater(date: Date, now: Date): boolean {
  return getItalyDateIso(date) > getItalyDateIso(now);
}

/**
 * The effect of a row on its accounts, whether or not it has been applied: a transfer debits its
 * origin and credits its destination by the (positive) amount; any other row adds its signed
 * amount — income positive, spending negative — to the linked account. No account, no effect.
 */
export function balanceEffectsOf(row: SettlementRow): BalanceEffect[] {
  if (row.type === 'transfer') {
    const amount = Math.abs(row.amount);
    const effects: BalanceEffect[] = [];
    if (row.linkedCashAssetId) effects.push({ assetId: row.linkedCashAssetId, delta: -amount });
    if (row.transferCashAssetId) effects.push({ assetId: row.transferCashAssetId, delta: amount });
    return effects;
  }
  return row.linkedCashAssetId ? [{ assetId: row.linkedCashAssetId, delta: row.amount }] : [];
}

/**
 * The effect a row HAS HAD on its accounts: none while it waits for its date, and none on an account that was
 * already gone when it settled (`settlementSkipped`) — giving that leg back would create money that never moved.
 */
export function appliedBalanceEffectsOf(row: SettlementRow): BalanceEffect[] {
  if (row.balancePending) return [];
  return balanceEffectsOf(row).filter(({ assetId }) => !row.settlementSkipped?.includes(assetId));
}

/** The accounts of `row` that are in `missing`, as `settlementSkipped` stores them; undefined when there is none. */
export function skippedAccountsOf(row: SettlementRow, missing: Iterable<string>): string[] | undefined {
  const gone = new Set(missing);
  const skipped = [...new Set(balanceEffectsOf(row).map(({ assetId }) => assetId))].filter((assetId) => gone.has(assetId));
  return skipped.length > 0 ? skipped : undefined;
}

/** Whether a row has anything to settle: an account and a positive amount. */
export function movesAnAccount(row: SettlementRow): boolean {
  return balanceEffectsOf(row).some((effect) => Math.abs(effect.delta) > 0);
}

/** Whether a row pays down a property's debt on its date: a `debt` row linked to a property. */
export function repaysDebt(row: Pick<Expense, 'type' | 'amount' | 'debtAssetId'>): boolean {
  return row.type === 'debt' && !!row.debtAssetId && Math.abs(row.amount) > 0;
}

/**
 * Whether a row has anything that waits for its date — an account to move or a debt to repay —
 * and so is written `balancePending` when dated after today.
 */
export function hasDatedEffects(row: SettlementRow): boolean {
  return movesAnAccount(row) || repaysDebt(row);
}

/** The effects summed per account, the ones that cancel out dropped (a sub-cent residue is float noise). */
export function netBalanceEffects(effects: BalanceEffect[]): BalanceEffect[] {
  const byAsset = new Map<string, number>();
  for (const { assetId, delta } of effects) byAsset.set(assetId, (byAsset.get(assetId) ?? 0) + delta);
  return [...byAsset.entries()].filter(([, delta]) => Math.abs(delta) > 0.001).map(([assetId, delta]) => ({ assetId, delta }));
}

/** The opposite of each effect — what a delete, or the old side of an edit, gives back. */
export function reverseBalanceEffects(effects: BalanceEffect[]): BalanceEffect[] {
  return effects.map(({ assetId, delta }) => ({ assetId, delta: -delta }));
}

/**
 * «Collega la serie»: the occurrences a series can still be linked on — the ones dated after today
 * that have not moved an account yet (none linked, or linked and waiting). An occurrence already
 * happened is left alone: whatever it did is in today's balance, which the owner aligned to the
 * bank. One linked AND applied is never re-pointed: its account already moved.
 */
export function selectLinkableOccurrences<T extends SettlementRow & { date: Date }>(rows: T[], now: Date): T[] {
  return rows.filter((row) => settlesLater(row.date, now) && (!row.linkedCashAssetId || row.balancePending === true));
}

/**
 * What an edit does to the accounts: the old row's APPLIED effect given back, the new row's effect
 * applied unless its new date is still to come. Covers every change at once — amount, account,
 * type across the transfer boundary, and the date moving across today in either direction.
 *
 * An account the old row had found missing stays skipped while the row still names it: the browser cannot read a
 * document that does not exist, so moving it would refuse the whole save. `settlementSkipped` is what the row
 * must carry from now on; undefined means the field goes away. `alsoMissing` are accounts another row settled
 * with this one had found missing (a fee and its parent).
 */
export function editBalanceEffects(before: SettlementRow, after: SettlementRow & { date: Date }, now: Date, alsoMissing: string[] = []): EditSettlement {
  const pending = hasDatedEffects(after) && settlesLater(after.date, now);
  const missing = [...(before.balancePending ? [] : before.settlementSkipped ?? []), ...alsoMissing];
  const settlementSkipped = pending ? undefined : skippedAccountsOf(after, missing);
  const applied = appliedBalanceEffectsOf({ ...after, balancePending: pending, settlementSkipped });
  return { effects: netBalanceEffects([...reverseBalanceEffects(appliedBalanceEffectsOf(before)), ...applied]), pending, settlementSkipped };
}

/** What an edit moves, and the settlement fields the edited row is written with. */
export interface EditSettlement {
  effects: BalanceEffect[];
  pending: boolean;
  settlementSkipped?: string[];
}

/** An edit as a form states it: the amount unsigned, the type deciding the sign (see `signedAmountOf`). */
export interface RowEdit {
  type: Expense['type'];
  amount: number;
  date: Date;
  linkedCashAssetId?: string;
  transferCashAssetId?: string;
  debtAssetId?: string;
}

/** The stored sign of an amount: income and transfers positive, every other row negative (types/expenses.ts). */
export function signedAmountOf(type: Expense['type'], amount: number): number {
  const magnitude = Math.abs(amount);
  return type === 'income' || type === 'transfer' ? magnitude : -magnitude;
}

/**
 * The balance side of editing ONE row, shared by the expense dialog and the payslip's income (doc/buste-paga/README.md
 * § 21.6 C-R5): the edit signed as the service stores it, the destination kept only on a transfer, then `editBalanceEffects`
 * — what the old row applied given back, the new one applied unless its date is still to come.
 */
export function editedRowSettlement(before: SettlementRow, edit: RowEdit, now: Date): EditSettlement & { amount: number } {
  const amount = signedAmountOf(edit.type, edit.amount);
  const settlement = editBalanceEffects(
    before,
    {
      type: edit.type,
      amount,
      date: edit.date,
      linkedCashAssetId: edit.linkedCashAssetId,
      transferCashAssetId: edit.type === 'transfer' ? edit.transferCashAssetId : undefined,
      debtAssetId: edit.debtAssetId,
    },
    now,
  );
  return { ...settlement, amount };
}

/** The stored fields an edit computes its money from. */
export type EditedRowState = SettlementRow &
  Pick<Expense, 'date'> &
  Partial<Pick<Expense, 'expectedFrom' | 'debtAssetId' | 'isDebtPayoff' | 'debtPrincipalRepaid' | 'transferFeeExpenseId'>>;

const MONEY_FIELDS = [
  'type', 'amount', 'date', 'linkedCashAssetId', 'transferCashAssetId', 'balancePending', 'settlementSkipped',
  'debtAssetId', 'isDebtPayoff', 'debtPrincipalRepaid', 'expectedFrom', 'transferFeeExpenseId',
];

/** One spelling per stored value: the writers use absent, null, false and '' alike, a date arrives as either type. */
function comparable(value: unknown): unknown {
  if (value instanceof Date || (typeof value === 'object' && value !== null && 'toDate' in value)) return toDate(value as Date).getTime();
  if (typeof value === 'number') return roundToCents(value);
  return value || null;
}

/**
 * Whether a stored row is still the one an edit was opened on: the fields its money is computed from, and every
 * field the save is about to overwrite (`written`), so a change made meanwhile is never undone. `updatedAt` is
 * not compared: every save writes it, and the readers invent one for a row that has none.
 */
export function sameEditedState(opened: EditedRowState, stored: object, written: string[] = []): boolean {
  const fields = [...new Set([...MONEY_FIELDS, ...written])].filter((field) => field !== 'updatedAt');
  const key = (row: object) => JSON.stringify(fields.map((field) => comparable((row as Record<string, unknown>)[field])));
  return key(opened) === key(stored);
}

/** What a question about a row was asked on: its money and its day, and whether it was already answered. */
const QUESTION_FIELDS = [
  'type', 'amount', 'date', 'linkedCashAssetId', 'transferCashAssetId', 'debtAssetId', 'isDebtPayoff',
  'expectedFrom', 'transferFeeExpenseId', 'debitCheck',
];

/**
 * Whether the stored row is still the one «Da controllare» showed. Unlike `sameEditedState` it leaves out what
 * the server writes when it settles a row (`balancePending`, the principal repaid): a row settled meanwhile is
 * the same question, and the caller computes the money from the STORED row, so it is given back once.
 */
export function sameQuestion(shown: object, stored: object): boolean {
  const key = (row: object) => JSON.stringify(QUESTION_FIELDS.map((field) => comparable((row as Record<string, unknown>)[field])));
  return key(shown) === key(stored);
}
