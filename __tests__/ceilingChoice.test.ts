/** «Su quale tetto pesa?» in the expense window (doc/impegni-da-pagare/README.md § 9.4, cases § 10.6.8, 9 and 11). */
import type { Expense } from '@/types/expenses';
import { describe, expect, it } from 'vitest';
import {
  ceilingChoiceOf,
  ceilingOptions,
  ceilingQuestionFor,
  describeCeilingChoice,
  describeFeeCeiling,
  feeFollowsItsRow,
  describeStaleCeilingChoice,
  fieldsOfChoice,
  savedSetAsideMonth,
  settleSpendingMonth,
  type CeilingFormRow,
} from '@/lib/utils/ceilingChoice';

const TODAY = '2026-12-15';
const APRIL = { paymentMonth: '2027-04', setAsideMonth: '2026-12' };
const row = (extra: Partial<CeilingFormRow> = {}): CeilingFormRow => ({ type: 'variable', isPartOfAnother: false, paymentMonth: '2027-04', savedMonth: null, ...extra });

describe('when the choice is asked', () => {
  it('for a single spending row paid after this month', () => {
    expect(ceilingQuestionFor(row(), TODAY)).toEqual(APRIL);
    expect(ceilingQuestionFor(row({ type: 'fixed' }), TODAY)).toEqual(APRIL);
  });

  it.each([
    ['this month', { paymentMonth: '2026-12' }],
    ['a past month', { paymentMonth: '2026-11' }],
    ['no date yet', { paymentMonth: null }],
    ['a debt', { type: 'debt' }],
    ['an income', { type: 'income' }],
    ['a series, a plan or a fee', { isPartOfAnother: true }],
  ] as [string, Partial<CeilingFormRow>][])('not for %s', (_name, extra) => {
    expect(ceilingQuestionFor(row(extra), TODAY)).toBeNull();
  });

  it('a row already set aside offers its own month, also once it is paid', () => {
    expect(ceilingQuestionFor(row({ savedMonth: '2026-12', spendingMonth: '2026-12' }), '2027-05-02')).toEqual(APRIL);
    // «Aprile» pressed: the button to go back is still the row's own month.
    expect(ceilingQuestionFor(row({ savedMonth: '2026-12', spendingMonth: '' }), '2027-02-02')).toEqual(APRIL);
  });

  it('a month left behind on a row that is not set aside is not offered', () => {
    const base = { type: 'variable' as const, date: new Date('2026-12-30T10:00:00Z') };
    expect(savedSetAsideMonth({ ...base, spendingMonth: '2026-12' })).toBeNull();
    expect(savedSetAsideMonth({ ...base, spendingMonth: '2026-11' })).toBe('2026-11');
    expect(savedSetAsideMonth(null)).toBeNull();
  });
});

describe('what each button writes (case 11)', () => {
  it('one field at most, and moving between them clears the other', () => {
    expect(fieldsOfChoice('payment', APRIL)).toEqual({ excludeFromBudget: false, spendingMonth: '' });
    expect(fieldsOfChoice('setAside', APRIL)).toEqual({ excludeFromBudget: false, spendingMonth: '2026-12' });
    expect(fieldsOfChoice('none', APRIL)).toEqual({ excludeFromBudget: true, spendingMonth: '' });
  });

  it('reads the pressed button back from the fields', () => {
    for (const choice of ['payment', 'setAside', 'none'] as const) expect(ceilingChoiceOf(fieldsOfChoice(choice, APRIL))).toBe(choice);
  });
});

describe('at the save', () => {
  it('keeps the month of the pressed button', () => {
    expect(settleSpendingMonth(row({ spendingMonth: '2026-12' }), TODAY)).toEqual({ stale: false, spendingMonth: '2026-12' });
  });

  it('drops it when the date moved into that month (case 8), or the row changed kind', () => {
    expect(settleSpendingMonth(row({ spendingMonth: '2026-12', paymentMonth: '2026-12' }), TODAY)).toEqual({ stale: false, spendingMonth: undefined });
    expect(settleSpendingMonth(row({ spendingMonth: '2026-12', type: 'debt' }), TODAY)).toEqual({ stale: false, spendingMonth: undefined });
  });

  it('refuses when the month changed with the window open, and offers the new one', () => {
    expect(settleSpendingMonth(row({ spendingMonth: '2026-12' }), '2027-01-01')).toEqual({
      stale: true,
      question: { paymentMonth: '2027-04', setAsideMonth: '2027-01' },
    });
    // Until then the button stays the one pressed.
    expect(ceilingQuestionFor(row({ spendingMonth: '2026-12' }), '2027-01-01')).toEqual(APRIL);
  });

  it('refuses with no choice left when the new month is the one it is paid in', () => {
    expect(settleSpendingMonth(row({ spendingMonth: '2026-12', paymentMonth: '2027-01' }), '2027-01-01')).toEqual({ stale: true, question: null });
  });

  it('never refuses a row that already had its month', () => {
    expect(settleSpendingMonth(row({ spendingMonth: '2026-12', savedMonth: '2026-12' }), '2027-02-10')).toEqual({ stale: false, spendingMonth: '2026-12' });
  });
});

describe('the words', () => {
  it('names the two months and «Nessuno»', () => {
    expect(ceilingOptions(APRIL, false).map((option) => option.label)).toEqual(['Aprile', 'Dicembre', 'Nessuno']);
    expect(ceilingOptions(APRIL, true)[0].label).toBe('Quando la paghi');
  });

  it('tells apart two months with the same name', () => {
    expect(ceilingOptions({ paymentMonth: '2027-12', setAsideMonth: '2026-12' }, false)[0].label).toBe('Dicembre 2027');
  });

  it('explains the pressed one', () => {
    expect(describeCeilingChoice('payment', APRIL, '2027-04-15')).toBe('È una spesa di aprile, già in programma.');
    expect(describeCeilingChoice('setAside', APRIL, '2027-04-15')).toBe(
      'La accantoni adesso: pesa sul tetto e sui budget di dicembre, non su quelli di aprile. Il conto si muove il 15 aprile.',
    );
    expect(describeCeilingChoice('setAside', APRIL, null)).toBe('La accantoni adesso: pesa sul tetto e sui budget di dicembre, non su quelli di aprile.');
    expect(describeCeilingChoice('setAside', APRIL, '2027-04-08')).toMatch(/si muove l’8 aprile\.$/);
    expect(describeCeilingChoice('none', APRIL, null)).toBe('Non pesa sul tetto né sui budget di nessun mese.');
  });

  it('says why nothing was saved, and what a fee follows', () => {
    expect(describeStaleCeilingChoice({ paymentMonth: '2027-04', setAsideMonth: '2027-01' })).toContain('gennaio');
    expect(describeStaleCeilingChoice(null)).toContain('salva di nuovo');
    const fee = (extra: Partial<Expense>) => ({ type: 'fixed', date: new Date(2027, 3, 15, 12), ...extra }) as Expense;
    expect(describeFeeCeiling(fee({ spendingMonth: '2026-12' }))).toContain('dicembre');
    expect(describeFeeCeiling(fee({ excludeFromBudget: true }))).toContain('nessun tetto');
    expect(describeFeeCeiling(fee({}))).toContain('si sceglie da lì');
  });

  it('does not say «adesso» of a month it was set aside in before', () => {
    expect(describeCeilingChoice('setAside', APRIL, null, '2026-12')).toBe('L’hai già accantonata: pesa sul tetto e sui budget di dicembre, non su quelli di aprile.');
  });

  // Codex on PR #410: a fee opened on its own took a switch its row would undo at the next save.
  it('leaves a fee its own switch only under a row that weighs on no ceiling, or that is gone', () => {
    expect((['fixed', 'variable', 'debt'] as const).map(feeFollowsItsRow)).toEqual([true, true, true]);
    expect((['income', 'transfer', null] as const).map(feeFollowsItsRow)).toEqual([false, false, false]);
  });
});
