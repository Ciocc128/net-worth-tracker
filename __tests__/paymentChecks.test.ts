/**
 * «Hai pagato?» — the pure rules (doc/impegni-da-pagare/README.md § 9.2), against the approved cases of § 10.4.
 * Figures invented and round. `FROM` stands for PAYMENT_CHECK_FROM, which never enters the tests.
 */
import { describe, it, expect } from 'vitest';
import {
  describePaymentCheckTitle,
  describePostponedToDay,
  describePostponedToPeriod,
  describeReminderReading,
  paymentCheckOnSave,
  selectDebitChecks,
  selectPaymentChecks,
} from '@/lib/utils/recurringReminders';
import { selectCommitments } from '@/lib/utils/commitments';
import type { Expense } from '@/types/expenses';

const FROM = '2026-12-01';

function day(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

let seq = 0;
function row(over: Partial<Expense> & { iso: string; written?: string }): Expense {
  const { iso, written = '2026-12-25', ...rest } = over;
  seq += 1;
  return {
    id: `p${seq}`,
    userId: 'u1',
    type: 'variable',
    categoryId: 'c1',
    categoryName: 'Viaggi',
    amount: -300,
    currency: 'EUR',
    date: day(iso),
    createdAt: day(written),
    updatedAt: day(written),
    ...rest,
  } as Expense;
}

const weekend = () => row({ iso: '2027-04-15', notes: 'Weekend' });

describe('who asks (§ 9.2, § 10.4.1 and § 10.4.7)', () => {
  it('the day before it is a commitment and asks nothing; on its day it leaves the list and asks', () => {
    const rows = [weekend()];
    expect(selectCommitments(rows, '2027-04-14')).toHaveLength(1);
    expect(selectPaymentChecks(rows, '2027-04-14', FROM)).toEqual([]);
    expect(selectCommitments(rows, '2027-04-15')).toEqual([]);
    expect(selectPaymentChecks(rows, '2027-04-15', FROM)).toEqual(rows);
  });

  it('a spend written on its day or after, an income, a transfer, a fee and a row with no day never ask', () => {
    const rows = [
      row({ iso: '2027-04-15', written: '2027-04-15' }),
      row({ iso: '2027-04-10', written: '2027-04-12' }),
      row({ iso: '2027-04-15', type: 'income', amount: 300 }),
      row({ iso: '2027-04-15', type: 'transfer', amount: 300 }),
      row({ iso: '2027-04-15', feeOfTransferId: 'x' }),
      row({ iso: '2027-04-15', feeOfTradeId: 'x' }),
      row({ iso: '2027-04-15', expectedFrom: '2027-04' }),
    ];
    expect(selectPaymentChecks(rows, '2027-04-30', FROM)).toEqual([]);
  });

  it('a debt asks too; series rows ask through their own question, not this one', () => {
    const debt = row({ iso: '2027-04-15', type: 'debt' });
    const series = row({ iso: '2027-04-15', type: 'fixed', isRecurring: true, recurringParentId: 's' });
    const plan = row({ iso: '2027-04-15', isInstallment: true, installmentParentId: 'i' });
    expect(selectPaymentChecks([debt, series, plan], '2027-04-15', FROM)).toEqual([debt]);
    expect(selectDebitChecks([debt], '2027-04-15', FROM)).toEqual([]);
  });

  it('an answered row and a day before the release do not ask', () => {
    const answered = row({ iso: '2027-04-15', debitCheck: 'arrived' });
    const old = row({ iso: '2026-11-30', written: '2026-11-01' });
    expect(selectPaymentChecks([answered, old], '2027-04-30', FROM)).toEqual([]);
  });

  it('newest day first, then the larger amount', () => {
    const a = row({ iso: '2027-04-10', amount: -50 });
    const b = row({ iso: '2027-04-15', amount: -20 });
    const c = row({ iso: '2027-04-15', amount: -80 });
    expect(selectPaymentChecks([a, b, c], '2027-04-20', FROM)).toEqual([c, b, a]);
  });
});

describe('what a save does to the answer (§ 10.4.6 and § 10.4.8)', () => {
  it('a save with a day come to is the answer', () => {
    expect(paymentCheckOnSave({ ...weekend(), amount: -320 }, '2027-04-15', FROM)).toBe('answer');
  });

  it('a day still to come, or none, forgets the answer so it asks again', () => {
    expect(paymentCheckOnSave({ ...weekend(), date: day('2027-05-20') }, '2027-04-15', FROM)).toBe('clear');
    expect(paymentCheckOnSave({ ...weekend(), expectedFrom: '2027-05', date: day('2027-06-30') }, '2027-04-15', FROM)).toBe('clear');
  });

  it('judged on the row as saved: a row with no day given today answers itself', () => {
    const lisbon = row({ iso: '2027-09-30', written: '2026-12-25', expectedFrom: '2027-05' });
    const saved = { ...lisbon, expectedFrom: undefined, date: day('2027-06-12') };
    expect(paymentCheckOnSave(saved, '2027-06-12', FROM)).toBe('answer');
  });

  it('a row written on its own day, and a series row, are left alone', () => {
    expect(paymentCheckOnSave(row({ iso: '2027-04-15', written: '2027-04-15' }), '2027-04-15', FROM)).toBe('keep');
    expect(paymentCheckOnSave(row({ iso: '2027-05-15', isRecurring: true, recurringParentId: 's' }), '2027-04-15', FROM)).toBe('keep');
  });
});

describe('the words', () => {
  it('title and reading, payments before the debits', () => {
    expect(describePaymentCheckTitle(weekend())).toBe('Hai pagato Weekend?');
    expect(describeReminderReading([], [], '2027-04-15', [weekend()])).toBe(
      "Una spesa prevista è arrivata al suo giorno: dimmi se l'hai pagata.",
    );
    expect(describeReminderReading([weekend()], [], '2027-04-15', [weekend(), weekend()])).toBe(
      "Due spese previste sono arrivate al loro giorno: dimmi se le hai pagate. L'addebito previsto di oggi è passato: controlla che sia arrivato.",
    );
  });

  it('after «Sposta»', () => {
    const expense = weekend();
    expect(describePostponedToDay(expense, day('2027-04-30'), '2027-04-15', null)).toBe('Weekend spostato al 30 aprile.');
    expect(describePostponedToDay(expense, day('2027-05-08'), '2027-04-15', { amount: 300, accountName: 'Conto' })).toBe(
      "Weekend spostato all'8 maggio: 300 € tornati su Conto.",
    );
    expect(describePostponedToDay(expense, day('2028-01-01'), '2027-04-15', null)).toBe('Weekend spostato al 1° gennaio 2028.');
    expect(describePostponedToPeriod(expense, '2027-05', '2027-06', '2027-04-15')).toBe('Weekend: da pagare tra maggio e giugno.');
    expect(describePostponedToPeriod(expense, '2027-08', '2027-08', '2027-04-15')).toBe('Weekend: da pagare ad agosto.');
  });
});
