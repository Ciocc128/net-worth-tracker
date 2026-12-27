/**
 * «Impegni da pagare» — doc/impegni-da-pagare/README.md § 10.1. «Today» is 25/12/2026; figures are invented.
 */
import { describe, expect, it } from 'vitest';
import {
  describeCommitmentSubtitle,
  describeCommitmentsAnswer,
  describeCommitmentsReading,
  describeShowMore,
  selectCommitments,
  totalBeyondMonth,
  totalCommitments,
} from '@/lib/utils/commitments';
import { appendCommitmentsClause } from '@/lib/utils/cashflowNarrative';
import { reminderWindow } from '@/lib/utils/expenseWindows';
import { narrativeToText, splitVerdict } from '@/lib/utils/narrative';
import type { Expense } from '@/types/expenses';

const TODAY = '2026-12-25';

let counter = 0;
function row(day: string, amount: number, extra: Partial<Expense> = {}): Expense {
  counter += 1;
  return {
    id: extra.id ?? `row-${String(counter).padStart(3, '0')}`,
    userId: 'u',
    type: 'variable',
    categoryId: 'gifts',
    categoryName: 'Regali',
    amount,
    currency: 'EUR',
    date: new Date(`${day}T12:00:00+01:00`),
    createdAt: new Date('2026-12-20T12:00:00+01:00'),
    updatedAt: new Date('2026-12-20T12:00:00+01:00'),
    ...extra,
  } as Expense;
}

/** Intl writes a no-break space before «€». */
const text = (narrative: Parameters<typeof narrativeToText>[0] | null) => narrativeToText(narrative ?? []).replace(/\s/g, ' ');

const two = () => [row('2027-04-15', -300), row('2027-01-15', -100)];

// § 9.4: with a ceiling, what is set aside this month is already in the verdict; without one the promise is said whole.
describe('the rows set aside', () => {
  const setAside = () => [row('2027-04-15', -300, { spendingMonth: '2026-12' }), row('2027-01-15', -100), row('2027-02-10', -50, { spendingMonth: '2026-11' })];

  it('leave the promise only on the ceiling of the month they were set aside in', () => {
    expect(totalBeyondMonth(setAside(), TODAY, true)).toBe(150);
    expect(totalBeyondMonth(setAside(), TODAY)).toBe(450);
  });

  it('stay in the list and in its total, and say their month', () => {
    const rows = selectCommitments(setAside(), TODAY);
    expect(totalCommitments(rows)).toBe(450);
    expect(describeCommitmentSubtitle(rows[2], TODAY)).toMatch(/accantonata a dicembre/);
    expect(describeCommitmentSubtitle(rows[0], TODAY)).not.toMatch(/accantonata/);
  });
});

describe('selectCommitments', () => {
  it('keeps the single expenses after today, soonest first (criterion 1)', () => {
    expect(selectCommitments(two(), TODAY).map((r) => r.amount)).toEqual([-100, -300]);
  });

  it('leaves out today, series, income, transfers and fee rows (criterion 3)', () => {
    const rows = [
      row('2026-12-25', -10),
      row('2027-01-10', -20, { isRecurring: true, recurringParentId: 'p' }),
      row('2027-01-10', -30, { isInstallment: true, installmentParentId: 'q' }),
      row('2027-01-10', 40, { type: 'income' }),
      row('2027-01-10', -50, { type: 'transfer' }),
      row('2027-01-10', -1, { feeOfTransferId: 't' }),
      row('2027-01-10', -2, { feeOfTradeId: 't' }),
      row('2027-01-10', -60, { excludeFromBudget: true }),
    ];
    expect(selectCommitments(rows, TODAY).map((r) => r.amount)).toEqual([-60]);
  });

  it('is read through a window that ends with the thirteenth month (criterion 3)', () => {
    const window = reminderWindow(new Date('2026-12-25T12:00:00+01:00'));
    expect(new Date('2028-01-31T12:00:00+01:00') <= window.to).toBe(true);
    expect(new Date('2028-02-01T12:00:00+01:00') <= window.to).toBe(false);
  });

  it('orders one day by amount, then by id', () => {
    const rows = [row('2027-01-10', -5, { id: 'b' }), row('2027-01-10', -9, { id: 'c' }), row('2027-01-10', -5, { id: 'a' })];
    expect(selectCommitments(rows, TODAY).map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('the words', () => {
  it('lists up to three months (criteria 1 and 2)', () => {
    expect(text(describeCommitmentsReading(selectCommitments(two(), TODAY), TODAY))).toBe(
      'Hai promesso 400 €: 100 € a gennaio e 300 € ad aprile.',
    );
    const three = selectCommitments([...two(), row('2026-12-28', -50)], TODAY);
    expect(text(describeCommitmentsReading(three, TODAY))).toBe('Hai promesso 450 €: 50 € a dicembre, 100 € a gennaio e 300 € ad aprile.');
  });

  it('says one month alone, and names the first expense past three (criterion 4)', () => {
    expect(text(describeCommitmentsReading([row('2027-04-15', -300)], TODAY))).toBe('Hai promesso 300 € ad aprile.');
    const four = selectCommitments(
      [row('2027-01-05', -100), row('2027-02-05', -300), row('2027-03-05', -400), row('2027-04-05', -600)],
      TODAY,
    );
    expect(text(describeCommitmentsReading(four, TODAY))).toBe('Hai promesso 1.400 € in 4 spese: la prima è a gennaio, 100 €.');
    expect(describeCommitmentsReading([], TODAY)).toBeNull();
  });

  it('adds the year twelve months ahead, and rounds after the sum', () => {
    expect(text(describeCommitmentsReading([row('2027-12-05', -10.4), row('2027-12-06', -10.4)], TODAY))).toBe(
      'Hai promesso 21 € a dicembre 2027.',
    );
    expect(text(describeCommitmentsAnswer([row('2027-01-05', -900)], TODAY))).toBe('900 €');
  });

  it('writes a row\'s second line: when, category, account', () => {
    const noted = row('2027-01-15', -100, { notes: 'Regalo per Anna' });
    expect(describeCommitmentSubtitle(noted, TODAY, { accountName: 'Conto BNL' })).toBe('15 gennaio 2027 · Regali · Conto BNL');
    expect(describeCommitmentSubtitle(noted, TODAY, { accountName: 'Conto BNL', compact: true })).toBe('15 gennaio 2027 · Regali');
    // The category is already the row's name, and this year needs no year.
    expect(describeCommitmentSubtitle(row('2026-12-28', -50), TODAY)).toBe('28 dicembre');
  });

  it('asks for the rest past five rows (criterion 6)', () => {
    expect(describeShowMore(5)).toBeNull();
    expect(describeShowMore(6)).toBe("Mostra l'altra");
    expect(describeShowMore(8)).toBe('Mostra le altre 3');
  });
});

describe('the verdict', () => {
  const rows = selectCommitments([...two(), row('2026-12-28', -50)], TODAY);

  it('counts only what is beyond the month (criterion 2)', () => {
    expect(totalCommitments(rows)).toBe(450);
    expect(totalBeyondMonth(rows, TODAY)).toBe(400);
  });

  it('closes the sentence, behind «Il perché» when the verdict is split', () => {
    const verdict = { headline: 'h', tone: 'neutral' as const, sentence: [{ text: 'Lead.' }, { text: ' Rest.' }], leadLength: 1 };
    const out = appendCommitmentsClause(verdict, 400);
    expect(text(out.sentence)).toBe('Lead. Rest. Hai anche 400 € da pagare più avanti.');
    expect(text(splitVerdict(out).lead)).toBe('Lead.');
    expect(appendCommitmentsClause(verdict, 0)).toBe(verdict);
  });

  it('goes behind «Il perché» in a month with no movement, whose verdict has no split of its own', () => {
    const empty = { headline: 'h', tone: 'neutral' as const, sentence: [{ text: 'Nessun movimento registrato.' }] };
    const split = splitVerdict(appendCommitmentsClause(empty, 400));
    expect(text(split.lead)).toBe('Nessun movimento registrato.');
    expect(text(split.rest)).toBe(' Hai anche 400 € da pagare più avanti.');
  });
});
