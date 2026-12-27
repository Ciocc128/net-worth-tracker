/**
 * Which spending a JUDGEMENT reads (doc/impegni-da-pagare/README.md § 9.1). Every row has two readings:
 * the money (what moved, by `date`: totals, savings, bars, accounts) and the judgement (what a month is
 * compared on: the ceiling, the budgets, «Andamento del mese», the change in spending). This module is the
 * one place that says which rows the judgement leaves out.
 *
 * A «Fuori dal budget» row belongs to no month (D-IM25): every comparison between spending takes it out of
 * BOTH sides, while every total keeps it. Income and transfers never pass through here. The set-aside of
 * IM6 (`spendingMonth`) lands here too.
 */

import type { Expense } from '@/types/expenses';

/** True when the row is money spent that no comparison reads. */
export function isLeftOutOfJudgement(row: Pick<Expense, 'type' | 'excludeFromBudget'>): boolean {
  return row.type !== 'income' && row.type !== 'transfer' && row.excludeFromBudget === true;
}

/** The rows a spending comparison reads, and the euros it left out, as a magnitude. */
export function splitJudgedRows(rows: readonly Expense[]): { judged: Expense[]; leftOut: number } {
  const judged: Expense[] = [];
  let leftOut = 0;
  for (const row of rows) {
    if (isLeftOutOfJudgement(row)) leftOut += Math.abs(row.amount);
    else judged.push(row);
  }
  return { judged, leftOut };
}

/** An amount the page names beside a figure: under half a euro it would print «0 €», so it is not named. */
export function isNamedAmount(amount: number): boolean {
  return Math.round(amount) !== 0;
}
