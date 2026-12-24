import { describe, expect, it } from 'vitest';
import { centerDetailLayout, centerListLayout } from '@/lib/utils/costCenterLayout';

describe('centerListLayout', () => {
  it('should keep the two lists beside Totale, every dormant row drawn, with a few centers', () => {
    expect(centerListLayout({ active: 2, dormant: 2 })).toEqual({ dormantUnderTotal: false, dormantRows: 2 });
    expect(centerListLayout({ active: 5, dormant: 3 })).toEqual({ dormantUnderTotal: false, dormantRows: 3 });
  });

  it('should shorten Dormienti before the chart passes its ceiling', () => {
    // Totale at most 338 + 520 = 858. Centri with 8 rows = 124 + 472 = 596. Left for Dormienti's rows:
    // 858 − 596 − 12 − 124 = 126: two rows of 59 (118), not three. With three dormant: (126 − 44) / 59 → 1.
    expect(centerListLayout({ active: 8, dormant: 2 }).dormantRows).toBe(2);
    expect(centerListLayout({ active: 8, dormant: 3 }).dormantRows).toBe(1);
  });

  it('should move Dormienti under Totale from nine active centers', () => {
    expect(centerListLayout({ active: 8, dormant: 0 }).dormantUnderTotal).toBe(false);
    expect(centerListLayout({ active: 9, dormant: 0 }).dormantUnderTotal).toBe(true);
    // Centri with 12 rows = 832; plus 48 of breath, minus Totale 442, the gap and Dormienti's 138 = 288: four rows (236);
    // with six dormant (354) the closing line's 44 leave 244: still four.
    expect(centerListLayout({ active: 12, dormant: 4 })).toEqual({ dormantUnderTotal: true, dormantRows: 4 });
    expect(centerListLayout({ active: 12, dormant: 6 }).dormantRows).toBe(4);
  });

  it('should always draw one dormant center when there is one', () => {
    expect(centerListLayout({ active: 9, dormant: 9 }).dormantRows).toBe(1);
    expect(centerListLayout({ active: 9, dormant: 0 }).dormantRows).toBe(0);
  });
});

describe('centerDetailLayout', () => {
  const layout = (categories: number, subCategories: number, hasBudget = false) => centerDetailLayout({ categories, subCategories, hasBudget });

  it('should put the months under the dates when one category has subcategories or a ceiling', () => {
    expect(layout(1, 4).months).toBe('dates');
    expect(layout(1, 1, true).months).toBe('dates');
  });

  it('should keep the months beside the figures when Costo would stand alone and short', () => {
    expect(layout(1, 1)).toMatchObject({ months: 'wide', figuresInLines: false, showSubCategories: false });
    expect(layout(0, 0)).toMatchObject({ months: 'wide', figuresInLines: false, showSubCategories: true });
  });

  it('should put Per categoria under Costo, the months beside, when no expense has a subcategory', () => {
    // «Senza sottocategoria» is one entry: its tile is dropped, and the wide arrangement would leave Ciclo di vita alone on its column.
    for (const categories of [2, 3, 6]) {
      expect(layout(categories, 1)).toMatchObject({ months: 'dates', showSubCategories: false });
      expect(layout(categories, 1, true)).toMatchObject({ months: 'dates', showSubCategories: false });
    }
  });

  it('should drop the tile of the only subcategory, and only that one', () => {
    expect([layout(1, 1), layout(1, 2), layout(2, 2)].map((l) => l.showSubCategories)).toEqual([false, true, true]);
  });

  it('should show six subcategories under Costo, or five and «Mostra tutte»', () => {
    expect([layout(1, 6), layout(1, 7), layout(1, 12)].map((l) => l.subCategoryRows)).toEqual([6, 5, 5]);
  });

  it('should show as many subcategories as the column of Costo and Per categoria is tall', () => {
    // Left 367 + 12 + 125 + 3 × 36 = 612, + 36; minus Ciclo di vita 231, the gap and the tile's 118 = 287: six rows of 46 (276).
    expect(layout(3, 6)).toMatchObject({ months: 'wide', subCategoryRows: 6, datesInTwoColumns: true });
    // Seven do not: (287 − 44) / 46 → 5.
    expect(layout(3, 7).subCategoryRows).toBe(5);
    // The ceiling makes Costo 76 taller: 363, seven rows (322).
    expect(layout(3, 7, true).subCategoryRows).toBe(7);
  });

  it('should write the dates one per line when every subcategory still fits', () => {
    // Two categories: room 251; three rows 138 + 57 = 195 fit, five rows 230 + 57 do not.
    expect(layout(2, 3).datesInTwoColumns).toBe(false);
    expect(layout(2, 5).datesInTwoColumns).toBe(true);
  });

  it('should count «Altro» as the sixth row whatever the categories are', () => {
    expect(layout(9, 20)).toEqual(layout(6, 20));
  });
});
