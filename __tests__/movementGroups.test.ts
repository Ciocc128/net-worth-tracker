import { describe, expect, it } from 'vitest';
import { describeDayTotal, describeUpcomingTotal, signedMovementAmount, splitUpcoming, sumSignedMovements } from '@/lib/utils/movementGroups';
import { describeFilteredMovements } from '@/lib/utils/cashflowNarrative';
import { narrativeToText } from '@/lib/utils/narrative';
import type { Expense } from '@/types/expenses';

// Today is 10 December 2026 at noon (every date fixture sits at noon, doc/guide/convenzioni.md § Commands).
const NOW = new Date(2026, 11, 10, 12);
// The euro sign follows a no-break space (formatters.ts): the tests compare with a plain one.
const plain = (text: string) => text.replace(/\u00a0/g, ' ');
const row = (id: string, type: Expense['type'], amount: number, day: number, extra: Partial<Expense> = {}): Expense =>
  ({ id, type, amount, date: new Date(2026, 11, day, 12), categoryName: 'Ristoranti', categoryId: 'c1', ...extra }) as unknown as Expense;

describe('movement groups (CF8)', () => {
  it('signs a row by what it does to the money: income adds, a transfer is net-zero, the rest takes away', () => {
    expect(signedMovementAmount({ type: 'income', amount: 3100 })).toBe(3100);
    expect(signedMovementAmount({ type: 'variable', amount: 94.4 })).toBe(-94.4);
    expect(signedMovementAmount({ type: 'fixed', amount: -50 })).toBe(-50);
    expect(signedMovementAmount({ type: 'transfer', amount: 500 })).toBe(0);
  });

  it('splits what is dated after today from what happened, by Italian day: a row dated today has happened', () => {
    const rows = [row('a', 'variable', 10, 9), row('b', 'variable', 10, 10), row('c', 'fixed', 10, 11), row('d', 'income', 10, 27)];
    const { upcoming, happened } = splitUpcoming(rows, NOW);
    expect(upcoming.map((r) => r.id)).toEqual(['c', 'd']);
    expect(happened.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('prints the group total as spending and income apart: 30 + 64,40 out, 3.100 in → «−94,40 € · +3.100,00 €»', () => {
    const rows = [row('a', 'fixed', 30, 12), row('b', 'variable', 64.4, 15), row('c', 'income', 3100, 27), row('d', 'transfer', 500, 20)];
    expect(plain(describeUpcomingTotal(rows))).toBe('−94,40 € · +3.100,00 €');
    expect(plain(describeUpcomingTotal([rows[0]]))).toBe('−30,00 €');
    expect(plain(describeUpcomingTotal([rows[2]]))).toBe('+3.100,00 €');
  });

  it('prints a day as its net: 20,03 + 15 out, nothing in → −35,03 €', () => {
    expect(plain(describeDayTotal([row('a', 'variable', 20.03, 9), row('b', 'variable', 15, 9)]))).toBe('−35,03 €');
    expect(sumSignedMovements([row('a', 'income', 100, 9), row('b', 'variable', 40, 9)])).toBe(60);
  });

  it('reads a one-category filter: 3 rows of Ristoranti in December for 145 €, the largest on the 2nd', () => {
    // 68 + 40 + 37 = 145
    const rows = [row('a', 'variable', 68, 2, { notes: 'Cena fuori' }), row('b', 'variable', 40, 5), row('c', 'variable', 37, 8)];
    const text = narrativeToText(describeFilteredMovements('Ristoranti', rows, { kind: 'month', year: 2026, month: 12 }, NOW)!);
    expect(text).toMatch(/^3 voci di Ristoranti a dicembre per 145\s€: la più grande è Cena fuori del 2 \(68\s€\)\.$/);
    expect(describeFilteredMovements('Ristoranti', [], { kind: 'month', year: 2026, month: 12 }, NOW)).toBeNull();
  });

  // IM2 § 10.2 case 8: the technical date of a row with no day is never written.
  it('names the period of a largest row with no certain day, never its technical date', () => {
    const undated = row('a', 'variable', -300, 30, { notes: 'Weekend', expectedFrom: '2027-04', date: new Date('2027-04-30T12:00:00Z') });
    const rows = [undated, row('b', 'variable', -50, 5, { date: new Date(2027, 3, 5, 12) })];
    const read = (period: Parameters<typeof describeFilteredMovements>[2]) => plain(narrativeToText(describeFilteredMovements('Viaggi', rows, period, NOW)!));
    expect(read({ kind: 'month', year: 2027, month: 4 })).toBe('2 voci di Viaggi ad aprile 2027 per 350 €: la più grande è Weekend, aprile 2027, giorno da definire (300 €).');
    expect(read({ kind: 'year', year: 2027 })).toBe('2 voci di Viaggi nel 2027 per 350 €: la più grande è Weekend, aprile 2027, giorno da definire (300 €).');
  });
});
