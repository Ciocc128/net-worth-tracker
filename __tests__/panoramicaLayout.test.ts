import { describe, expect, it } from 'vitest';
import { choosePanoramicaArrangement, panoramicaBand, panoramicaCells, type FirstArrangementMeasure } from '@/lib/utils/panoramicaLayout';

/** Patrimonio on its own is 500 with its curve at 180; beside a month of 700 the curve is 180 + 200 = 380. */
const month = (height: number, over: Partial<FirstArrangementMeasure> = {}): FirstArrangementMeasure => ({
  patrimonio: height,
  curve: 180 + height - 500,
  classes: 400,
  incomesBottom: 480,
  expenseRows: 6,
  ...over,
});

describe('choosePanoramicaArrangement', () => {
  it('keeps the first while the month is shorter than Patrimonio and Composizione by more than Spese can hold', () => {
    // Left column of the second: 500 + 12 + 400 = 912. A month of 700 lacks 212.
    expect(choosePanoramicaArrangement(month(700))).toBe('first');
    // 912 − 863 = 49, one over the 48 of a tile (six rows of 8).
    expect(choosePanoramicaArrangement(month(863))).toBe('first');
  });

  it('takes the second as soon as what is missing is air for the rows of Spese', () => {
    // 912 − 864 = 48. Patrimonio ends at 912 − 400 − 12 = 500, past the incomes (480).
    expect(choosePanoramicaArrangement(month(864))).toBe('second-beside-spese');
    // Two rows hold 16: 912 − 896 = 16 yes, 17 no.
    expect(choosePanoramicaArrangement(month(896, { expenseRows: 2 }))).toBe('second-beside-spese');
    expect(choosePanoramicaArrangement(month(895, { expenseRows: 2 }))).toBe('first');
  });

  it('puts the end of Patrimonio on the side of the Entrate line where it falls', () => {
    // A month of 1040: Patrimonio ends at 1040 − 400 − 12 = 628, before incomes that end at 660.
    expect(choosePanoramicaArrangement(month(1040, { incomesBottom: 660 }))).toBe('second-above-spese');
    // Few classes: 1040 − 260 − 12 = 768, past them.
    expect(choosePanoramicaArrangement(month(1040, { incomesBottom: 660, classes: 260 }))).toBe('second-beside-spese');
  });

  it('counts the gap between the two lines when Patrimonio ends just past the incomes', () => {
    // Patrimonio ends at 500; incomes that end at 498 push it to 510: 912 + 10 − 874 = 48 fits, 49 does not.
    expect(choosePanoramicaArrangement(month(874, { incomesBottom: 498 }))).toBe('second-beside-spese');
    expect(choosePanoramicaArrangement(month(873, { incomesBottom: 498 }))).toBe('first');
  });

  it('takes the second without a curve: Patrimonio has nothing that grows', () => {
    expect(choosePanoramicaArrangement(month(700, { curve: null }))).toBe('second-above-spese');
  });
});

describe('panoramicaCells', () => {
  it('gives Patrimonio and Cashflow a row each, and no label to the month, without its figures', () => {
    const cells = panoramicaCells('first', false);
    expect(cells.patrimonio).toContain('desktop:col-span-12');
    expect(cells.cashflow).toContain('desktop:col-span-12');
    expect(cells.monthLabel).toBe('');
  });

  it('never puts Asset principali under four columns (D-RU5)', () => {
    for (const arrangement of ['first', 'second-above-spese', 'second-beside-spese'] as const) {
      expect(Number(/col-span-(\d+)/.exec(panoramicaCells(arrangement, true).asset)![1])).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('panoramicaBand', () => {
  it('fills the twelve columns with one to four tiles', () => {
    for (const tiles of [1, 2, 3, 4]) {
      const spans = panoramicaBand(tiles).map((cell) => Number(/col-span-(\d+)/.exec(cell)![1]));
      expect(spans).toHaveLength(tiles);
      expect(spans.reduce((a, b) => a + b)).toBe(12);
    }
  });
});
