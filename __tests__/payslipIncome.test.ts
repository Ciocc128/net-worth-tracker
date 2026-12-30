/**
 * DB3 — the payslip's salary in Cashflow, the pure side (doc/buste-paga/README.md § 21.6, DB-K11) and the edit's balance
 * effects shared with the expense dialog (C-R5). Figures invented and round.
 */
import { describe, expect, it } from 'vitest';
import { analisiMonthWindow } from '@/lib/utils/expenseWindows';
import { editBalanceEffects, editedRowSettlement, type RowEdit } from '@/lib/utils/cashSettlement';
import {
  describeIncomeAction,
  describeIncomeState,
  describeLinkedPayslip,
  freedRowFor,
  missingRowIds,
  incomeLinkOf,
  incomeTarget,
  incomeWriteOf,
  matchIncomeRow,
  payslipRowsWindow,
  type PayslipIncomeSource,
} from '@/lib/utils/payslipIncome';
import type { Expense } from '@/types/expenses';
import type { PayslipSettings } from '@/types/payslip';

// Intl writes a no-break space before «€».
const plain = (text: string) => text.replace(/\u00a0/g, ' ');
const noon = (iso: string) => new Date(`${iso}T12:00:00`);
const link = { categoryId: 'stipendio', cashAssetId: 'conto' };
const payslip = (extra: Partial<PayslipIncomeSource> = {}): PayslipIncomeSource => ({
  id: 'p-nov',
  employerId: 'fenicottero',
  period: '2026-11',
  sequence: 1,
  valueDate: '2026-11-27',
  totals: { netPay: 1800 },
  ...extra,
});
const income = (id: string, iso: string, extra: Partial<Expense> = {}): Expense =>
  ({ id, userId: 'owner', type: 'income', categoryId: 'stipendio', categoryName: 'Stipendio', amount: 2100, currency: 'EUR', date: noon(iso), linkedCashAssetId: 'conto', ...extra }) as Expense;

describe('matchIncomeRow (DB-K11, C-R2, C-R3)', () => {
  it('one row of the category in the month → that row', () => {
    const rows = [income('a', '2026-11-01'), income('b', '2026-10-27'), income('c', '2026-11-05', { categoryId: 'altro' })];
    expect(matchIncomeRow(rows, link, payslip())).toEqual({ kind: 'update', row: rows[0] });
  });
  it('none in the month → create (D-BP75)', () => {
    expect(matchIncomeRow([income('b', '2026-10-27')], link, payslip())).toEqual({ kind: 'create' });
  });
  it('two in the month → choose, by date', () => {
    const rows = [income('b', '2026-11-20'), income('a', '2026-11-01')];
    const match = matchIncomeRow(rows, link, payslip());
    expect(match.kind).toBe('choose');
    expect(match.kind === 'choose' && match.rows.map((r) => r.id)).toEqual(['a', 'b']);
  });
  it('a row already linked to ANOTHER payslip is left out; its own, or a replaced one, is not', () => {
    const other = income('a', '2026-11-01', { linkedPayslipId: 'p-altro' });
    expect(matchIncomeRow([other], link, payslip())).toEqual({ kind: 'create' });
    expect(matchIncomeRow([other], link, payslip(), ['p-altro'])).toEqual({ kind: 'update', row: other });
    const own = income('b', '2026-11-01', { linkedPayslipId: 'p-nov' });
    expect(matchIncomeRow([own], link, payslip())).toEqual({ kind: 'update', row: own });
  });
  it('the row the payslip points at wins over the others of the month', () => {
    const rows = [income('a', '2026-11-01'), income('b', '2026-11-27')];
    expect(matchIncomeRow(rows, link, payslip({ linkedExpenseId: 'b' }))).toEqual({ kind: 'update', row: rows[1] });
  });
  it('net pay 0 (incapienza) → skip, nothing written', () => {
    expect(matchIncomeRow([income('a', '2026-11-01')], link, payslip({ totals: { netPay: 0 } }))).toEqual({ kind: 'skip' });
    expect(describeIncomeAction({ kind: 'skip' }, '2026-11')).toBe('Netto 0,00 €: l’entrata di novembre resta com’è.');
  });
  it('no link, or a supplementary payslip → nothing shows', () => {
    expect(matchIncomeRow([income('a', '2026-11-01')], undefined, payslip())).toEqual({ kind: 'none' });
    expect(matchIncomeRow([income('a', '2026-11-01')], link, payslip({ sequence: 2 }))).toEqual({ kind: 'none' });
  });
  it('a sub-category, when written, narrows the rows; expenses and other months never match', () => {
    const rows = [income('a', '2026-11-01', { subCategoryId: 'bonus' }), income('b', '2026-11-02', { subCategoryId: 'mensile' }), income('c', '2026-11-03', { type: 'fixed' })];
    expect(matchIncomeRow(rows, { ...link, subCategoryId: 'mensile' }, payslip())).toEqual({ kind: 'update', row: rows[1] });
  });
  it('the month is the Italian one: 30 November at 23:30 in Rome is November', () => {
    // 2026-11-30T22:30Z = 23:30 of 30 November in Rome (CET, UTC+1).
    const late = income('a', '2026-11-30', { date: new Date('2026-11-30T22:30:00Z') });
    expect(matchIncomeRow([late], link, payslip())).toEqual({ kind: 'update', row: late });
  });
});

// PR #409, S2: the November salary paid on 10 December. The row is written on the value date, outside the payslip's month,
// and «Crea» would credit the net a second time.
describe('matchIncomeRow, value date in another month', () => {
  const late = payslip({ valueDate: '2026-12-10' });
  const written = income('a', '2026-12-10', { amount: 1800 });

  it('finds the row the payslip points at, and the one it wrote', () => {
    expect(matchIncomeRow([written], link, { ...late, linkedExpenseId: 'a' })).toEqual({ kind: 'update', row: written });
    const own = { ...written, linkedPayslipId: 'p-nov' };
    expect(matchIncomeRow([own], link, late)).toEqual({ kind: 'update', row: own });
  });
  it('finds the row of a replaced payslip, also when its value date differs', () => {
    const old = { ...written, linkedPayslipId: 'p-vecchio' };
    expect(matchIncomeRow([old], link, payslip({ id: undefined, valueDate: '2026-12-11' }), ['p-vecchio'])).toEqual({ kind: 'update', row: old });
  });
  it('after a delete has unlinked it, finds it by the value date', () => {
    expect(matchIncomeRow([written], link, { ...late, id: undefined })).toEqual({ kind: 'update', row: written });
  });
  it('another day of the next month is the next salary: left alone', () => {
    expect(matchIncomeRow([income('dic', '2026-12-27')], link, late)).toEqual({ kind: 'create' });
  });
  it('a row in the month and one on the value date → the person picks', () => {
    const rows = [income('nov', '2026-11-01'), written];
    expect(matchIncomeRow(rows, link, late)).toEqual({ kind: 'choose', rows });
  });
  it('a row another payslip wrote stays out, pointer or value date alike', () => {
    const other = { ...written, linkedPayslipId: 'p-altro' };
    expect(matchIncomeRow([other], link, { ...late, linkedExpenseId: 'a' })).toEqual({ kind: 'create' });
  });
  it('the rows read cover both months, and the year turn', () => {
    const months = (first: [number, number], last: [number, number]) => ({ from: analisiMonthWindow(...first).from, to: analisiMonthWindow(...last).to });
    expect(payslipRowsWindow(late)).toEqual(months([2026, 10], [2026, 12]));
    expect(payslipRowsWindow({ period: '2026-12', valueDate: '2027-01-08' })).toEqual(months([2026, 11], [2027, 1]));
    expect(payslipRowsWindow({ period: '2027-01', valueDate: '2026-12-31' })).toEqual(months([2026, 12], [2027, 2]));
    expect(payslipRowsWindow({ period: '2026-11' })).toEqual(months([2026, 10], [2026, 12]));
    expect(payslipRowsWindow({ period: '2026-11', valueDate: '2027-01-05' })).toEqual(months([2026, 10], [2027, 1]));
  });
});

// Codex on PR #425, R1 and R2: «Sostituisci».
describe('matchIncomeRow on a replaced payslip', () => {
  /** What the app sees: the rows the window reads, then the match. */
  const planOf = (rows: Expense[], source: PayslipIncomeSource, free: string[] = []) => {
    const { from, to } = payslipRowsWindow(source);
    return matchIncomeRow(rows.filter((r) => r.date >= from && r.date <= to), link, source, free);
  };
  const replacing = payslip({ id: undefined, totals: { netPay: 1900 } });

  it('R1: the replaced row does not win over the real credit on the value date → the person picks', () => {
    const rows = [income('a', '2026-11-30', { amount: 1800, linkedPayslipId: 'p-vecchio' }), income('b', '2026-12-10', { amount: 1900 })];
    const match = planOf(rows, { ...replacing, valueDate: '2026-12-10' }, ['p-vecchio']);
    expect(match).toEqual({ kind: 'choose', rows });
    expect(incomeWriteOf(match, null)).toBeNull();
  });
  it('R2: a replacement without value date (or with another) still reads the row paid the month after', () => {
    const old = income('a', '2026-12-10', { amount: 1800, linkedPayslipId: 'p-vecchio' });
    expect(planOf([old], { ...replacing, valueDate: undefined }, ['p-vecchio'])).toEqual({ kind: 'update', row: old });
    expect(planOf([old], { ...replacing, valueDate: '2026-11-30' }, ['p-vecchio'])).toEqual({ kind: 'update', row: old });
  });
  it('the saved replacement without value date finds that row again', () => {
    const row = income('a', '2026-12-10', { amount: 1900, linkedPayslipId: 'p-nov' });
    expect(planOf([row], payslip({ valueDate: undefined, linkedExpenseId: 'a' }))).toEqual({ kind: 'update', row });
  });
  it('once unlinked by the delete, the replaced row is still seen: a failed save never turns into «Crea»', () => {
    const freed = income('a', '2026-12-10', { amount: 1800 });
    expect(planOf([freed], { ...replacing, valueDate: undefined, replacedExpenseId: 'a' })).toEqual({ kind: 'update', row: freed });
  });
});

// Codex's check of PR #425: the two cases left.
describe('a row the payslips know by id', () => {
  const far = income('a', '2027-01-05', { amount: 1800, linkedPayslipId: 'p-vecchio' });
  const source = payslip({ id: undefined, valueDate: undefined, replacedExpenseId: 'a', totals: { netPay: 1900 } });

  it('is read by id when the window does not hold it: two months later, replaced without value date → updated', () => {
    const { to } = payslipRowsWindow(source);
    expect(far.date > to).toBe(true);
    expect(missingRowIds(source, [])).toEqual(['a']);
    expect(matchIncomeRow([far], link, source, ['p-vecchio'])).toEqual({ kind: 'update', row: far });
    expect(incomeTarget(source, link, far).date).toBe(far.date);
  });
  it('asks only for what is missing, each id once', () => {
    expect(missingRowIds(payslip({ linkedExpenseId: 'a', replacedExpenseId: 'a' }), [])).toEqual(['a']);
    expect(missingRowIds(payslip({ linkedExpenseId: 'a', replacedExpenseId: 'b' }), [income('a', '2026-11-01')])).toEqual(['b']);
    expect(missingRowIds(payslip(), [])).toEqual([]);
  });
  it('the freed row belongs to the employer and month of the replaced payslip only', () => {
    const freed = { expenseId: 'a', employerId: 'fenicottero', period: '2026-11' };
    expect(freedRowFor(freed, 'fenicottero', '2026-11')).toBe('a');
    expect(freedRowFor(freed, 'fenicottero', '2027-01')).toBeUndefined();
    expect(freedRowFor(freed, 'airone', '2026-11')).toBeUndefined();
    expect(freedRowFor(undefined, 'fenicottero', '2026-11')).toBeUndefined();
  });
});

// Codex on PR #409, R1: after a refusal the month held two rows, and «nothing picked» was written as a new income.
describe('incomeWriteOf', () => {
  const rows = [income('a', '2026-11-01'), income('b', '2026-11-20')];
  it('two rows and none picked write nothing; the picked one is updated', () => {
    const match = matchIncomeRow(rows, link, payslip());
    expect(incomeWriteOf(match, null)).toBeNull();
    expect(incomeWriteOf(match, 'gone')).toBeNull();
    expect(incomeWriteOf(match, 'b')).toEqual({ kind: 'update', row: rows[1] });
  });
  it('creates only when the month has no row', () => {
    expect(incomeWriteOf(matchIncomeRow([], link, payslip()), null)).toEqual({ kind: 'create' });
    expect(incomeWriteOf({ kind: 'skip' }, null)).toBeNull();
    expect(incomeWriteOf({ kind: 'none' }, null)).toBeNull();
  });
});

describe('incomeTarget and the sentences (C-R3, C-R4)', () => {
  it('net pay on the value date; the row keeps its account, a new row takes the link\'s', () => {
    const row = income('a', '2026-11-01', { linkedCashAssetId: 'altro-conto' });
    const t = incomeTarget(payslip(), link, row);
    expect(t.amount).toBe(1800);
    expect(t.cashAssetId).toBe('altro-conto');
    expect(t.date.toISOString()).toBe('2026-11-27T11:00:00.000Z'); // noon in Rome, CET
    expect(incomeTarget(payslip(), link).cashAssetId).toBe('conto');
  });
  it('without a value date the row keeps its date; a new row takes the month\'s last day', () => {
    const row = income('a', '2026-11-03');
    expect(incomeTarget(payslip({ valueDate: undefined }), link, row).date).toBe(row.date);
    expect(incomeTarget(payslip({ valueDate: undefined }), link).date.toISOString()).toBe('2026-11-30T11:00:00.000Z');
  });
  it('the detail says «coincide» or what differs', () => {
    const t = incomeTarget(payslip(), link);
    expect(describeIncomeState(income('a', '2026-11-27', { amount: 1800 }), t, '2026-11')).toEqual({ same: true, text: 'L’entrata di novembre coincide con il cedolino.' });
    expect(plain(describeIncomeState(income('a', '2026-11-27'), t, '2026-11').text)).toBe('L’entrata dice 2.100,00 €, il cedolino 1.800,00 €.');
    expect(plain(describeIncomeState(income('a', '2026-11-01'), t, '2026-11').text)).toBe('L’entrata dice 2.100,00 € il 01/11, il cedolino 1.800,00 € il 27/11.');
  });
  it('the actions name the month', () => {
    expect(describeIncomeAction({ kind: 'create' }, '2026-12')).toBe('Crea l’entrata di dicembre in Cashflow');
    expect(describeIncomeAction({ kind: 'update', row: income('a', '2026-12-01') }, '2026-12')).toBe('Aggiorna l’entrata di dicembre in Cashflow');
  });
  it('the expense dialog names the payslip\'s month on a linked row only', () => {
    expect(describeLinkedPayslip(income('a', '2026-11-27', { linkedPayslipId: 'p-nov' }))).toBe('Aggiornata dal cedolino di novembre 2026.');
    expect(describeLinkedPayslip(income('a', '2026-11-27'))).toBeNull();
  });
  it('the link is read per employer, and a link without category is none', () => {
    const settings = { employers: [{ id: 'fenicottero', name: 'F', cashflowIncome: link }, { id: 'x', name: 'X', cashflowIncome: { categoryId: '' } }] } as unknown as PayslipSettings;
    expect(incomeLinkOf(settings, 'fenicottero')).toEqual(link);
    expect(incomeLinkOf(settings, 'x')).toBeUndefined();
    expect(incomeLinkOf(null, 'fenicottero')).toBeUndefined();
  });
});

describe('editedRowSettlement: the expense dialog\'s edit, extracted (C-R5, non-regression)', () => {
  const now = noon('2026-11-15');
  // What the dialog computed inline before the extraction (ExpenseDialog, edit branch).
  const inline = (before: Expense, e: RowEdit) =>
    editBalanceEffects(
      before,
      {
        type: e.type,
        amount: e.type === 'income' || e.type === 'transfer' ? Math.abs(e.amount) : -Math.abs(e.amount),
        date: e.date,
        linkedCashAssetId: e.linkedCashAssetId,
        transferCashAssetId: e.type === 'transfer' ? e.transferCashAssetId : undefined,
        debtAssetId: e.debtAssetId,
      },
      now,
    );
  const cases: [string, Expense, RowEdit][] = [
    ['income past → past', income('a', '2026-11-01'), { type: 'income', amount: 1800, date: noon('2026-11-10'), linkedCashAssetId: 'conto' }],
    ['income past → future', income('a', '2026-11-01'), { type: 'income', amount: 1800, date: noon('2026-11-27'), linkedCashAssetId: 'conto' }],
    ['income pending → past', income('a', '2026-11-27', { balancePending: true }), { type: 'income', amount: 1800, date: noon('2026-11-10'), linkedCashAssetId: 'conto' }],
    ['spending, new account', { ...income('a', '2026-11-01'), type: 'variable', amount: -50 } as Expense, { type: 'variable', amount: 60, date: noon('2026-11-01'), linkedCashAssetId: 'carta' }],
    ['transfer kept', { ...income('a', '2026-11-01'), type: 'transfer', amount: 100, transferCashAssetId: 'deposito' } as Expense, { type: 'transfer', amount: 120, date: noon('2026-11-01'), linkedCashAssetId: 'conto', transferCashAssetId: 'deposito' }],
    ['transfer → spending drops the destination', { ...income('a', '2026-11-01'), type: 'transfer', amount: 100, transferCashAssetId: 'deposito' } as Expense, { type: 'fixed', amount: 100, date: noon('2026-11-01'), linkedCashAssetId: 'conto', transferCashAssetId: 'deposito' }],
  ];
  it.each(cases)('%s: the same effects and pending as the inline computation', (_name, before, edit) => {
    const extracted = editedRowSettlement(before, edit, now);
    const old = inline(before, edit);
    expect(extracted.effects).toEqual(old.effects);
    expect(extracted.pending).toBe(old.pending);
  });
  it('DB-K12 by hand: a past income row 2.100,00 → 1.800,00 on its account moves it by −300,00', () => {
    // Given back what the row applied (−2.100) and applied the new figure (+1.800): net −300.
    const s = editedRowSettlement(income('a', '2026-11-01'), { type: 'income', amount: 1800, date: noon('2026-11-10'), linkedCashAssetId: 'conto' }, now);
    expect(s).toEqual({ effects: [{ assetId: 'conto', delta: -300 }], pending: false, amount: 1800 });
  });
  it('DB-K12 by hand: moved to a day still to come, the row waits and the account gives back its 2.100,00', () => {
    const s = editedRowSettlement(income('a', '2026-11-01'), { type: 'income', amount: 1800, date: noon('2026-11-27'), linkedCashAssetId: 'conto' }, now);
    expect(s).toEqual({ effects: [{ assetId: 'conto', delta: -2100 }], pending: true, amount: 1800 });
  });
});

describe('the link in «Impostazioni delle buste paga» (C-R1)', () => {
  it('a changed link is a change of the employers; the same link is none', async () => {
    const { draftOf, settingsPatch } = await import('@/lib/payslips/settingsDraft');
    const saved = { userId: 'u', employers: [{ id: 'fenicottero', name: 'F' }], codeMappings: {}, residenceByYear: {} } as PayslipSettings;
    const draft = draftOf(saved);
    expect(settingsPatch(saved, draft)).toEqual({});
    draft.employers[0].cashflowIncome = { categoryId: 'stipendio', cashAssetId: 'conto' };
    expect(settingsPatch(saved, draft).employers?.[0].cashflowIncome).toEqual({ categoryId: 'stipendio', cashAssetId: 'conto' });
    const linked = { ...saved, employers: [{ id: 'fenicottero', name: 'F', cashflowIncome: { categoryId: 'stipendio' } }] } as PayslipSettings;
    expect(settingsPatch(linked, draftOf(linked))).toEqual({});
  });
});
