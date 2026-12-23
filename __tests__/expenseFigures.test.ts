/** The euro figures of the expense form and its instalments (doc/specs/virgola-importi.md § 4.3, 6.2.11, D-VI8). */
import { describe, expect, it } from 'vitest';

import { readExpenseFigures, shownInstallments, type ExpenseFigureDrafts } from '@/lib/utils/expenseFigures';
import { splitIntoInstallments, sumInstallments } from '@/lib/utils/installments';
import { EMPTY_DRAFT, EURO, seedDraft, typeDraft } from '@/lib/utils/numberInput';

const typed = (text: string) => typeDraft(EMPTY_DRAFT, text, EURO);
const form = (extra: Partial<ExpenseFigureDrafts>): ExpenseFigureDrafts => ({ amount: EMPTY_DRAFT, fee: EMPTY_DRAFT, installmentTotalAmount: EMPTY_DRAFT, ...extra });
const plan = (total: string, amounts: string[], count = amounts.length) =>
  readExpenseFigures(
    form({ isInstallment: true, installmentMode: 'manual', installmentCount: count, installmentTotalAmount: typed(total), installmentAmounts: amounts.map(typed) }),
  );
const paths = (result: ReturnType<typeof readExpenseFigures>) => result.problems.map((problem) => problem.path.join('.'));

describe('a single expense', () => {
  it('takes the amount and the fee, with the comma', () => {
    const { figures, problems } = readExpenseFigures(form({ amount: typed('1.234,50'), fee: typed('1,50') }));
    expect(problems).toEqual([]);
    expect(figures).toMatchObject({ amount: 1234.5, fee: 1.5 });
  });

  it('tells an empty fee from one it cannot read', () => {
    expect(readExpenseFigures(form({ amount: typed('10') }))).toMatchObject({ figures: { fee: undefined }, problems: [] });
    expect(paths(readExpenseFigures(form({ amount: typed('10'), fee: typed('1,5,0') })))).toEqual(['fee']);
  });

  it('sends back the figure nobody touched', () => {
    expect(readExpenseFigures(form({ amount: seedDraft(12.345, EURO) })).figures.amount).toBe(12.345);
  });

  it('wants an amount above zero', () => {
    expect(readExpenseFigures(form({})).problems).toEqual([{ path: ['amount'], message: "L'importo è obbligatorio" }]);
    expect(paths(readExpenseFigures(form({ amount: typed('0') })))).toEqual(['amount']);
  });

  it('ignores what is written in the half not on screen', () => {
    expect(readExpenseFigures(form({ amount: typed('10'), installmentTotalAmount: typed('abc') })).problems).toEqual([]);
    const auto = readExpenseFigures(
      form({ amount: typed('abc'), isInstallment: true, installmentMode: 'auto', installmentCount: 3, installmentTotalAmount: typed('100'), installmentAmounts: [typed('x')] }),
    );
    expect(auto.problems).toEqual([]);
    expect(auto.figures.installmentTotalAmount).toBe(100);
  });
});

describe('the instalments typed one by one', () => {
  it('refuses one that is not above zero', () => {
    // 50 and −20 used to show 30 and to save 50 and 20.
    expect(paths(plan('30', ['50', '-20']))).toEqual(['installmentAmounts.1']);
    expect(paths(plan('50', ['50', '0']))).toEqual(['installmentAmounts.1']);
    expect(paths(plan('50', ['50', '']))).toEqual(['installmentAmounts.1']);
  });

  it('takes a plan that adds up', () => {
    expect(plan('70', ['50', '20'])).toMatchObject({ problems: [], figures: { installmentAmounts: [50, 20] } });
    // 0,1 + 0,2 is not 0,3 in binary.
    expect(plan('0,30', ['0,10', '0,20']).problems).toEqual([]);
  });

  it('stops one that does not, naming both figures', () => {
    // 100 + 100 + 90 = 290, not 300.
    const { problems } = plan('300', ['100', '100', '90']);
    expect(problems).toHaveLength(1);
    expect(problems[0].path).toEqual(['installmentAmounts']);
    expect(problems[0].message.replace(/\u00a0/g, ' ')).toBe('Le rate sommano 290,00 €, il totale è 300,00 €');
    expect(plan('290', ['100', '100', '90']).problems).toEqual([]);
  });

  it('counts the instalments on screen, no more and no fewer', () => {
    expect(plan('200', ['100', '100', '90'], 2)).toMatchObject({ problems: [], figures: { installmentAmounts: [100, 100] } });
    expect(paths(plan('200', ['100', '100'], 3))).toEqual(['installmentAmounts.2']);
    expect(paths(plan('200', [], 2))).toEqual(['installmentAmounts']);
  });

  it('leaves an instalment never written empty, whatever is written after it', () => {
    // Four instalments, the fourth typed before the third: the form holds a hole.
    const holed = [typed('50'), typed('50'), undefined, typed('20')];
    expect(shownInstallments(holed, 4).map((draft) => draft.reading.status)).toEqual(['value', 'value', 'empty', 'value']);
    const result = readExpenseFigures(
      form({ isInstallment: true, installmentMode: 'manual', installmentCount: 4, installmentTotalAmount: typed('100'), installmentAmounts: holed }),
    );
    expect(paths(result)).toEqual(['installmentAmounts.2']);
  });

  it('wants a whole number of instalments, from 2 to 60', () => {
    // 2,5 used to pass with two amounts, and the write went looking for a third.
    expect(paths(plan('100', ['50', '50'], 2.5))).toEqual(['installmentCount']);
    for (const count of [NaN, 0, 1, 61]) expect(paths(plan('100', ['50', '50'], count))).toEqual(['installmentCount']);
  });

  it('does not ask how many instalments when there is no plan', () => {
    expect(readExpenseFigures(form({ amount: typed('100'), isInstallment: false, installmentCount: NaN })).problems).toEqual([]);
  });

  it('splits a total with the rest on the last', () => {
    expect(splitIntoInstallments(100, 3)).toEqual([33.33, 33.33, 33.34]);
    expect(splitIntoInstallments(0.3, 3)).toEqual([0.1, 0.1, 0.1]);
    expect(sumInstallments(splitIntoInstallments(1234.57, 7))).toBe(1234.57);
  });
});
