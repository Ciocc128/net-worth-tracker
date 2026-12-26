/**
 * An expense with no certain day — doc/impegni-da-pagare/README.md § 10.2 (approved by the owner on
 * 2026-12-25). «Today» is 25/12/2026; figures are invented.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  describeCommitmentsAnswer,
  describeCommitmentsReading,
  describeCommitmentSubtitle,
  describeCommitmentWhen,
  selectCommitments,
  totalBeyondMonth,
} from '@/lib/utils/commitments';
import {
  describeExpenseWhen,
  describeExportNote,
  expectedPeriodProblems,
  hasNoDay,
  initialExpectedPeriod,
  lastDayOfMonth,
  untilMonthOf,
} from '@/lib/utils/expectedPeriod';
import { buildBudgetMosaic, collectMosaicSpending } from '@/lib/utils/budgetMosaic';
import { describeCellShort } from '@/lib/utils/budgetMosaicNarrative';
import { rankCategories } from '@/lib/utils/tracciamentoSummary';
import { describeMovementDetailReading } from '@/lib/utils/dialogNarrative';
import { editedRowSettlement, hasDatedEffects, sameEditedState, type EditedRowState } from '@/lib/utils/cashSettlement';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { narrativeToText } from '@/lib/utils/narrative';
import type { Expense } from '@/types/expenses';

const TODAY = '2026-12-25';
const NOW = new Date('2026-12-25T12:00:00+01:00');

let counter = 0;
function row(day: string, amount: number, extra: Partial<Expense> = {}): Expense {
  counter += 1;
  return {
    id: extra.id ?? `row-${String(counter).padStart(3, '0')}`,
    userId: 'u',
    type: 'variable',
    categoryId: 'travel',
    categoryName: 'Viaggi',
    amount,
    currency: 'EUR',
    date: new Date(`${day}T12:00:00+01:00`),
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  } as Expense;
}

/** Intl writes a no-break space before «€». */
const text = (narrative: Parameters<typeof narrativeToText>[0] | null) => narrativeToText(narrative ?? []).replace(/\s/g, ' ');

// The three cases of § 4: a day, a month, a period.
const gift = () => row('2027-01-15', -100, { notes: 'Regalo per Anna' });
const weekend = () => row('2027-04-30', -300, { notes: 'Weekend', expectedFrom: '2027-04' });
const lisbon = () => row('2027-09-30', -500, { notes: 'Lisbona', expectedFrom: '2027-05' });

describe('the period', () => {
  it('dates the row on the last day of «Entro» (case 1)', () => {
    expect(getItalyDateIso(lastDayOfMonth('2027-04'))).toBe('2027-04-30');
    expect(getItalyDateIso(lastDayOfMonth('2028-02'))).toBe('2028-02-29');
    expect(untilMonthOf(lisbon())).toBe('2027-09');
  });

  it('opens on the written month when it is still to come, otherwise the next', () => {
    expect(initialExpectedPeriod('2027-04-12', TODAY)).toEqual({ from: '2027-04', until: '2027-04' });
    expect(initialExpectedPeriod('2026-12-28', TODAY)).toEqual({ from: '2026-12', until: '2026-12' });
    expect(initialExpectedPeriod(TODAY, TODAY)).toEqual({ from: '2027-01', until: '2027-01' });
    expect(initialExpectedPeriod('2029-05-01', TODAY)).toEqual({ from: '2028-01', until: '2028-01' });
  });

  it('refuses «Entro» before «Da» and past the thirteenth month (case 6)', () => {
    expect(expectedPeriodProblems({ from: '2027-09', until: '2027-05' }, TODAY)).toEqual([
      { path: 'expectedUntil', message: '«Entro» viene prima di «Da»' },
    ]);
    // December 2026 + 13 months = January 2028.
    expect(expectedPeriodProblems({ from: '2028-01', until: '2028-01' }, TODAY)).toEqual([]);
    expect(expectedPeriodProblems({ from: '2028-01', until: '2028-02' }, TODAY)).toHaveLength(1);
  });

  it('keeps a saved «Da» that is past, never a past «Entro»', () => {
    expect(expectedPeriodProblems({ from: '2026-10', until: '2027-01' }, TODAY, '2026-10')).toEqual([]);
    expect(expectedPeriodProblems({ from: '2026-10', until: '2027-01' }, TODAY)).toHaveLength(1);
    expect(expectedPeriodProblems({ from: '2026-10', until: '2026-11' }, TODAY, '2026-10')).toHaveLength(1);
  });

  it('is a spending row\'s only: a row moved to another type has its date again (case 7)', () => {
    expect(hasNoDay(weekend())).toBe(true);
    expect(hasNoDay({ ...weekend(), type: 'fixed' })).toBe(true);
    expect(hasNoDay({ ...weekend(), type: 'debt' })).toBe(false);
    expect(hasNoDay(gift())).toBe(false);
  });
});

describe('the technical date is never printed (case 8)', () => {
  it('says the month or the period', () => {
    expect(describeExpenseWhen(weekend(), NOW)).toBe('aprile 2027');
    expect(describeExpenseWhen(lisbon(), NOW)).toBe('tra maggio e settembre 2027');
    expect(describeExpenseWhen(row('2027-02-28', -1, { expectedFrom: '2026-12' }), NOW)).toBe('tra dicembre 2026 e febbraio 2027');
    expect(describeExpenseWhen(gift(), NOW)).toBeNull();
  });

  it('adds it to the CSV note, beside the technical date', () => {
    expect(describeExportNote(weekend(), NOW)).toBe('Weekend (aprile 2027, giorno da definire)');
    expect(describeExportNote(gift(), NOW)).toBe('Regalo per Anna');
  });

  it('says it in the movement\'s detail', () => {
    const reading = describeMovementDetailReading({
      date: weekend().date,
      when: 'aprile 2027',
      scheduled: true,
      phase: 'idle',
      deletion: { type: 'variable', amount: -300, hasAccount: false, hasFee: false },
    });
    expect(text(reading.narrative)).toBe('Spesa prevista aprile 2027, senza un giorno certo.');
  });

  it('says «entro fine mese» in the mosaic, beside the days that are certain', () => {
    const cell = (rows: Expense[]) =>
      describeCellShort(
        buildBudgetMosaic({ spending: collectMosaicSpending(rows, NOW), items: [], ceiling: null, budgetsOn: false, scope: { kind: 'all' } }).cells[0],
      ).replace(/\s/g, ' ');
    expect(cell([row('2026-12-31', -300, { expectedFrom: '2026-12' })])).toBe('Viaggi 300 € (in calendario entro fine mese)');
    expect(cell([row('2026-12-31', -300, { expectedFrom: '2026-12' }), row('2026-12-28', -50)])).toBe(
      'Viaggi 350 € (in calendario il 28 e entro fine mese)',
    );
  });

  it('says the month in the category ranking', () => {
    const rows = [row('2027-04-30', -300, { expectedFrom: '2027-04' })];
    expect(rankCategories(rows, 'expenses', 5, { now: NOW, withMonth: false }).rows[0].detail).toBe('in calendario entro fine mese');
    expect(rankCategories(rows, 'expenses', 5, { now: NOW, withMonth: true }).rows[0].detail).toBe('in calendario entro apr');
  });
});

describe('the list (cases 3 and 9)', () => {
  it('reads the three cases of § 4', () => {
    const rows = selectCommitments([lisbon(), weekend(), gift()], TODAY);
    expect(rows.map((r) => r.notes)).toEqual(['Regalo per Anna', 'Weekend', 'Lisbona']);
    // 100 + 300 + 500 = 900.
    expect(text(describeCommitmentsReading(rows, TODAY))).toBe(
      'Hai promesso 900 €: 100 € a gennaio, 300 € ad aprile e 500 € tra maggio e settembre.',
    );
  });

  it('says «entro» once the period has begun', () => {
    const rows = selectCommitments([lisbon()], '2027-06-01');
    expect(text(describeCommitmentsReading(rows, '2027-06-01'))).toBe('Hai promesso 500 € entro settembre.');
    expect(describeCommitmentWhen(rows[0], '2027-06-01')).toEqual({ text: 'entro settembre', overdue: false });
    expect(describeCommitmentWhen(rows[0], '2027-09-30')).toEqual({ text: 'entro questo mese', overdue: false });
    expect(describeCommitmentWhen(rows[0], TODAY).text).toBe('tra maggio e settembre 2027');
  });

  it('keeps a passed period on top, out of the total (case 3)', () => {
    const today = '2027-10-01';
    const rows = selectCommitments([row('2027-10-15', -100), lisbon()], today);
    expect(rows.map((r) => r.amount)).toEqual([-500, -100]);
    expect(describeCommitmentSubtitle(rows[0], today)).toBe('doveva essere entro settembre · Viaggi');
    expect(text(describeCommitmentsReading(rows, today))).toBe(
      "Hai promesso 100 € ad ottobre. Una spesa doveva essere entro settembre: scrivi quando l'hai pagata.",
    );
    expect(text(describeCommitmentsAnswer(rows, today))).toBe('100 €');
    expect(text(describeCommitmentsAnswer([lisbon()], today))).toBe('da rivedere');
    expect(totalBeyondMonth(rows, today)).toBe(0);
    const two = selectCommitments([lisbon(), weekend()], today);
    expect(two.map((r) => r.notes)).toEqual(['Weekend', 'Lisbona']);
    expect(text(describeCommitmentsReading(two, today))).toBe('2 spese dovevano essere già pagate: scrivi quando.');
  });

  it('puts the dated rows of a month before the ones without a day (D-IM7)', () => {
    const rows = selectCommitments([weekend(), row('2027-04-30', -10), lisbon(), row('2027-05-20', -20)], TODAY);
    expect(rows.map((r) => r.amount)).toEqual([-10, -300, -20, -500]);
  });
});

describe('the accounts (cases 1, 4 and 5)', () => {
  it('has nothing for the server to settle without an account', () => {
    expect(hasDatedEffects(weekend())).toBe(false);
  });

  it('gives the money back when a paid row loses its day, and moves nothing for a waiting one', () => {
    const edit = { type: 'variable' as const, amount: 100, date: lastDayOfMonth('2027-01') };
    const paid = editedRowSettlement({ type: 'variable', amount: -100, linkedCashAssetId: 'a' }, edit, NOW);
    expect(paid).toMatchObject({ effects: [{ assetId: 'a', delta: 100 }], pending: false });
    const waiting = editedRowSettlement({ type: 'variable', amount: -100, linkedCashAssetId: 'a', balancePending: true }, edit, NOW);
    expect(waiting).toMatchObject({ effects: [], pending: false });
  });

  it('takes the money when the day and the account come (case 2)', () => {
    const edit = { type: 'variable' as const, amount: 520, date: new Date('2027-06-12T00:00:00'), linkedCashAssetId: 'a' };
    const paid = editedRowSettlement(lisbon(), edit, new Date('2027-06-12T12:00:00+02:00'));
    expect(paid).toMatchObject({ effects: [{ assetId: 'a', delta: -520 }], pending: false });
  });
});

describe('the technical date away from Italy (IM2)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['Asia/Tokyo', 'Pacific/Auckland', 'Pacific/Apia', 'Pacific/Honolulu', 'America/Los_Angeles', 'Europe/Rome'])('is the last day of the month, in Italy and on a device in %s', (zone) => {
    vi.stubEnv('TZ', zone);
    const date = lastDayOfMonth('2027-04');
    expect(getItalyDateIso(date)).toBe('2027-04-30');
    expect([date.getMonth(), date.getDate()]).toEqual([3, 30]);
  });
});

describe('sameEditedState — an edit opened on a row that moved since', () => {
  const pending: EditedRowState = { type: 'variable', amount: -100, date: new Date('2026-12-25T11:00:00Z'), linkedCashAssetId: 'a', balancePending: true };

  it('refuses the row the server settled meanwhile', () => {
    expect(sameEditedState(pending, { ...pending, balancePending: undefined })).toBe(false);
  });

  it('refuses the row another tab paid meanwhile', () => {
    const open: EditedRowState = { type: 'variable', amount: -500, date: new Date('2027-06-30T12:00:00Z'), expectedFrom: '2027-05' };
    const paid: EditedRowState = { type: 'variable', amount: -520, date: new Date('2027-06-12T12:00:00Z'), linkedCashAssetId: 'a', balancePending: false };
    expect(sameEditedState(open, paid)).toBe(false);
  });

  // Codex rounds 2 and 3: whatever the save writes back must be what the form read.
  it.each([
    { categoryId: 'other' },
    { categoryName: 'Vacanze' },
    { excludeFromBudget: true },
    { notes: 'x' },
    { debitCheck: 'arrived' },
    { debitCheckOn: '2026-12-25' },
  ])('refuses a row changed meanwhile in a field the save overwrites: %o', (change) => {
    const [field] = Object.keys(change);
    expect(sameEditedState(pending, { ...pending, ...change }, [field])).toBe(false);
    // Left alone by the save, the change survives it.
    expect(sameEditedState(pending, { ...pending, ...change }, [])).toBe(true);
  });

  it('accepts the same row as it is stored: a timestamp for the date, null or false for nothing', () => {
    const stored = { ...pending, date: { toDate: () => new Date('2026-12-25T11:00:00Z') } as unknown as Date, transferCashAssetId: null as unknown as string, updatedAt: new Date() };
    expect(sameEditedState(pending, stored)).toBe(true);
  });
});
