import { describe, expect, it } from 'vitest';

/** The words of a payment to check (doc/rendimenti-review/ren1.md §§ 4.1, 4.3–4.7). Invented, round figures. */

import { offeredReceipts, type IncomeReviewCase, type MatchableReceipt } from '@/lib/utils/incomeMatching';
import {
  describeDifference, describeIncomeQuestion, describeLinkedCredit, describeMatchEffect, describeSelection, describeUnlinkConsequence, linkedIncomeOf, paymentsIncomeNotice,
} from '@/lib/utils/incomeReviewNarrative';
import { awaitingSnapshotNotice, describeAnswerBlock, incomeCountSentence, incomeNotice, incomeNoticeSentence } from '@/lib/utils/performanceNotices';
import type { Expense } from '@/types/expenses';

const at = (day: string) => new Date(`${day}T10:00:00Z`);
const NOW = at('2026-06-20');
const coupon = (id: string, name: string, day: string, net = 37, extra: Partial<MatchableReceipt> = {}): MatchableReceipt =>
  ({ id, assetId: id, assetName: name, dividendType: 'coupon', paymentDate: at(day), currency: 'EUR', grossAmount: 50, taxAmount: 50 - net, netAmount: net, ...extra });
const income = (amount: number, day = '2026-06-10', extra: Partial<Expense> = {}): Expense =>
  ({ id: 'manual', userId: 'u', type: 'income', categoryId: 'div', categoryName: 'Dividendi', amount, currency: 'EUR', date: at(day), createdAt: at(day), updatedAt: at(day), ...extra }) as Expense;
const GHIANDAIA = coupon('a', 'BTP Ghiandaia', '2026-06-10');
const OKAPI = coupon('b', 'BTP Okapi', '2026-06-10');
const spaces = (text: string) => text.replace(/\u00a0/g, ' ');

describe('Rendimenti, PDF, email and comment', () => {
  const first = { kind: 'candidate' as const, name: 'BTP Ghiandaia', dividendType: 'coupon' as const, day: '2026-06-10' };

  it('names the newest payment', () => {
    expect(incomeNotice({ incomeIds: ['x'], first })).toEqual({
      title: 'Un incasso può essere contato due volte.',
      detail: "Cedola di BTP Ghiandaia del 10 giugno: c'è anche un'entrata manuale. Finché non controlli, le cifre possono non essere esatte.",
    });
    expect(incomeNotice({ incomeIds: ['x', 'y'], first })?.title).toBe('2 incassi possono essere contati due volte.');
  });

  it('says when a link stopped matching, and elides the day', () => {
    const notice = incomeNotice({ incomeIds: ['x'], first: { kind: 'changed', name: 'Nibbio USA', dividendType: 'ordinary', day: '2026-04-08' } });
    expect(notice?.title).toBe('Un incasso collegato è cambiato.');
    expect(notice?.detail).toContain("Dividendo di Nibbio USA dell'8 aprile: l'entrata collegata è cambiata.");
    expect(incomeNotice({ incomeIds: ['x'], first: { ...first, day: '2026-05-01' } })?.detail).toContain('del 1° maggio');
  });

  it('is silent without a question, and says only that a saved link waits', () => {
    expect(incomeNotice(undefined)).toBeNull();
    expect(incomeNoticeSentence(undefined)).toBeNull();
    expect(awaitingSnapshotNotice({ isAwaitingSnapshot: true })).toBe('Risposta salvata: Rendimenti si aggiorna con il prossimo snapshot.');
    expect(awaitingSnapshotNotice({})).toBeNull();
  });

  it('the PDF says that an answer waits for the next snapshot, alone or after an open question', () => {
    const waits = 'Risposta salvata: Rendimenti si aggiorna con il prossimo snapshot.';
    expect(incomeNoticeSentence({ incomeIds: [], isAwaitingSnapshot: true })).toBe(waits);
    const both = incomeNoticeSentence({ incomeIds: ['x'], first, isAwaitingSnapshot: true });
    expect(both).toMatch(/^Un incasso può essere contato due volte\./);
    expect(both).toContain(`non essere esatte. ${waits}`);
  });

  it('gives the comment a count and nothing else', () => {
    expect(incomeCountSentence(0)).toBeNull();
    expect(incomeCountSentence(undefined)).toBeNull();
    expect(incomeCountSentence(2)).toMatch(/^2 incassi possono essere contati due volte\./);
  });

  it('only the owner answers', () => {
    expect(describeAnswerBlock({ isDemo: false, isOwner: true })).toBeNull();
    expect(describeAnswerBlock({ isDemo: false, isOwner: false })).toContain('titolare');
    expect(describeAnswerBlock({ isDemo: true, isOwner: true })).toContain('demo');
  });
});

describe('Dividendi', () => {
  const one: IncomeReviewCase<MatchableReceipt, Expense> = { kind: 'candidate', incomeId: 'manual', income: income(37), receipts: [GHIANDAIA] };

  it('the box over the payments', () => {
    expect(paymentsIncomeNotice([])).toBeNull();
    expect(spaces(paymentsIncomeNotice([one])!.detail)).toBe("BTP Ghiandaia, 37,00 € del 10/06/2026: c'è anche un'entrata manuale.");
    expect(paymentsIncomeNotice([{ ...one, kind: 'changed', income: null }])!.detail).toContain("l'entrata collegata non c'è più");
  });

  it('asks about one payment, or about several', () => {
    expect(describeIncomeQuestion([GHIANDAIA], income(37), true).title).toBe('Sono lo stesso incasso?');
    const several = describeIncomeQuestion([GHIANDAIA, OKAPI], income(74, '2026-06-12'), true);
    expect(several.title).toBe('Quali cedole comprende?');
    expect(spaces(several.reading)).toBe("Un'entrata manuale di 74,00 € del 12/06/2026 può coprire più incassi. Scegli quelli giusti.");
    expect(describeIncomeQuestion([GHIANDAIA, { ...OKAPI, dividendType: 'ordinary' }], income(74), true).title).toBe('Quali pagamenti comprende?');
  });

  it('counts the choice and says what is missing', () => {
    // 37 + 37 = 74
    expect(describeSelection([GHIANDAIA, OKAPI], [GHIANDAIA, OKAPI], 'EUR').label).toBe('Scelte 2 cedole');
    expect(spaces(describeSelection([GHIANDAIA, OKAPI], [GHIANDAIA, OKAPI], 'EUR').total)).toBe('74,00 €');
    expect(describeDifference(0)).toBeNull();
    expect(spaces(describeDifference(-1000)!)).toBe('Mancano 10,00 €');
    expect(spaces(describeDifference(1000)!)).toBe("10,00 € in più dell'entrata");
    expect(describeDifference(null)).toContain('non si può confrontare');
  });

  it('promises the next snapshot only when a side falls in the running month', () => {
    expect(describeMatchEffect([GHIANDAIA], income(37), NOW)).toMatch(/Rendimenti si aggiorna con il prossimo snapshot\.$/);
    expect(describeMatchEffect([GHIANDAIA], income(37), at('2026-08-01'))).toMatch(/Rendimenti si aggiorna subito\.$/);
    expect(describeMatchEffect([coupon('c', 'x', '2026-05-29')], income(37, '2026-06-01'), NOW)).toContain('prossimo snapshot');
  });

  it('a choice of several waits for the snapshot when one of them, or one it frees, is of the running month', () => {
    const may = [coupon('m1', 'x', '2026-05-29'), coupon('m2', 'y', '2026-05-30')];
    const row = income(74, '2026-05-30');
    expect(describeMatchEffect(may, row, NOW)).toMatch(/^conta una volta sola e le cedole scelte non verranno accreditate di nuovo\..* si aggiorna subito\.$/);
    expect(describeMatchEffect(may, row, NOW, [GHIANDAIA])).toContain('prossimo snapshot');
    expect(describeMatchEffect([may[0], GHIANDAIA], row, NOW)).toContain('prossimo snapshot');
  });

  it('undoing a group frees every payment of it', () => {
    expect(describeUnlinkConsequence([GHIANDAIA])).toBe('Senza collegamento questa cedola può essere accreditata di nuovo sul conto.');
    expect(describeUnlinkConsequence([GHIANDAIA, OKAPI])).toBe('Senza collegamento queste 2 cedole possono essere accreditate di nuovo sul conto.');
  });

  it('«Accredito»: linked, changed, gone, not read yet', () => {
    expect(spaces(describeLinkedCredit([GHIANDAIA], income(37), 'div', false).title)).toBe('Entrata manuale del 10/06/2026, 37,00 €');
    expect(describeLinkedCredit([GHIANDAIA], income(37), 'div', false).detail).toBe('Collegata da te: conta una volta sola.');
    const changed = describeLinkedCredit([GHIANDAIA], income(40), 'div', true);
    expect(changed.state).toBe('changed');
    expect(spaces(changed.title)).toBe("L'entrata collegata è cambiata: ora è di 40,00 €");
    expect(spaces(changed.detail)).toBe('La cedola è di 37,00 € netti. Controlla se sono ancora lo stesso incasso.');
    expect(describeLinkedCredit([GHIANDAIA], income(37, '2026-06-10', { categoryId: 'other' }), 'div', true).title).toContain('non è più tra i dividendi');
    expect(describeLinkedCredit([GHIANDAIA], null, 'div', true).title).toBe("L'entrata collegata non c'è più");
    // No category in the settings: the row did not leave it, its amount changed.
    expect(spaces(describeLinkedCredit([GHIANDAIA], income(40), undefined, true).title)).toBe("L'entrata collegata è cambiata: ora è di 40,00 €");
  });

  it('«conta una volta sola» is never said of an income that was not read', () => {
    const incomes = new Map([['manual', income(37)]]);
    expect(linkedIncomeOf({ incomes, isError: false }, 'manual')).toBe(incomes.get('manual'));
    expect(linkedIncomeOf({ incomes, isError: false }, 'gone')).toBeNull();
    expect(linkedIncomeOf({ incomes: undefined, isError: false }, 'manual')).toBeUndefined();
    // A cold read that failed, and one that failed over an older answer.
    expect(linkedIncomeOf({ incomes: undefined, isError: true }, 'manual')).toBe('failed');
    expect(linkedIncomeOf({ incomes, isError: true }, 'manual')).toBe('failed');
    for (const [row, state] of [[undefined, 'unread'], ['failed', 'failed']] as const) {
      const credit = describeLinkedCredit([GHIANDAIA], row, 'div', false);
      expect(credit.state).toBe(state);
      expect(credit.detail).not.toContain('una volta sola');
    }
  });
});

describe('which payments a question offers', () => {
  const linked = { ...GHIANDAIA, matchedExpenseId: 'manual' };
  const changed = (row: Expense | null): IncomeReviewCase<MatchableReceipt, Expense> => ({ kind: 'changed', incomeId: 'manual', income: row, receipts: [linked] });
  const ids = (c: IncomeReviewCase<MatchableReceipt, Expense>, registry: MatchableReceipt[]) => {
    const { receipts, canMatch } = offeredReceipts(c, registry, 'div', '2026-06-20');
    return { ids: receipts.map((r) => r.id), canMatch };
  };

  it('a corrected income may cover another open payment of its months', () => {
    const far = coupon('far', 'x', '2026-03-10');
    const credited = coupon('paid', 'x', '2026-06-10', 37, { expenseId: 'auto' });
    const announced = coupon('later', 'x', '2026-06-25');
    expect(ids(changed(income(74)), [linked, OKAPI, far, credited, announced])).toEqual({ ids: ['a', 'b'], canMatch: true });
  });

  it('an income that is gone, left the category or was written by the app can only be released', () => {
    expect(ids(changed(null), [linked, OKAPI])).toEqual({ ids: ['a'], canMatch: false });
    expect(ids(changed(income(37, '2026-06-10', { categoryId: 'other' })), [linked, OKAPI])).toEqual({ ids: ['a'], canMatch: false });
    expect(ids(changed(income(37)), [linked, { ...OKAPI, expenseId: 'manual' }])).toEqual({ ids: ['a'], canMatch: false });
  });
});
