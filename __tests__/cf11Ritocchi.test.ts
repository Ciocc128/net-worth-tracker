/**
 * CF11 «Ritocchi» (doc/cashflow-revisione/README.md § 5.2, § 5.5 rule 10b): the y domain that leaves the
 * «oltre il tetto» zone its room, and the mosaic legend that names only the marks drawn. Pure, no chart.
 */

import { describe, expect, it } from 'vitest';
import { trendYMax } from '@/components/cashflow/tiles/AndamentoChart';
import { mosaicMarks, placeAnnualBudgets } from '@/components/cashflow/tiles/MosaicoTile';
import type { BudgetMosaic, MosaicCell } from '@/lib/utils/budgetMosaic';

describe('trendYMax', () => {
  const datum = (comparison: number | null) => ({ day: 1, spent: 100, aside: 0, calendar: null, comparison, actual: null });

  it('lets the chart decide without a ceiling', () => {
    expect(trendYMax([datum(900)], null)).toBeNull();
  });

  it('keeps room above the ceiling, or above the highest curve that passes it', () => {
    expect(trendYMax([datum(200)], 500)).toBe(700); // 500 × 1,25 = 625 → 700
    expect(trendYMax([datum(900)], 500)).toBe(1000); // 900 × 1,08 = 972 → 1.000
  });
});

const cell = (o: Partial<MosaicCell>): MosaicCell => ({ key: 'k', label: 'X', used: 100, spent: 100, scheduled: 0, budget: null, left: 0, over: 0, size: 100, ...o }) as MosaicCell;
const mosaic = (o: Partial<BudgetMosaic>): BudgetMosaic => ({ frame: null, cells: [], overFrame: 0, ...o }) as BudgetMosaic;

describe('mosaicMarks (§ 5.5 rule 10b)', () => {
  it('names only «speso» in a period without budgets', () => {
    expect(mosaicMarks([mosaic({ cells: [cell({})] })])).toEqual({ scheduled: false, setAside: false, overBudget: false, overCeiling: false });
  });

  it('names each mark only when one is drawn', () => {
    expect(mosaicMarks([mosaic({ cells: [cell({ scheduled: 20 })] })]).scheduled).toBe(true);
    expect(mosaicMarks([mosaic({ cells: [cell({ budget: 80, over: 20 })] })]).overBudget).toBe(true);
    expect(mosaicMarks([mosaic({ frame: { label: 'Tetto', kind: 'ceiling', amount: 50 }, overFrame: 50 })]).overCeiling).toBe(true);
    expect(mosaicMarks([mosaic({ frame: { label: 'Alimentari', kind: 'budget', amount: 50 }, overFrame: 10 })]).overBudget).toBe(true);
  });

  it('reads the year\'s mosaic too', () => {
    expect(mosaicMarks([mosaic({}), mosaic({ cells: [cell({ budget: 80, over: 20 })] })]).overBudget).toBe(true);
    expect(mosaicMarks([mosaic({}), null]).overBudget).toBe(false);
  });
});

describe('placeAnnualBudgets — the year\'s budgets beside the month or under it', () => {
  it('puts few budgets beside the month in the year\'s view (a 1.400 px row)', () => {
    expect(placeAnnualBudgets(1400, 1)).toEqual({ placement: 'side', sideWidth: 200 });
    expect(placeAnnualBudgets(1400, 2)).toEqual({ placement: 'side', sideWidth: 320 });
    expect(placeAnnualBudgets(1400, 4)).toEqual({ placement: 'side', sideWidth: 560 });
  });

  it('keeps the band under the month when its cells are not stretched (≤ 3:1)', () => {
    expect(placeAnnualBudgets(1400, 5)).toEqual({ placement: 'below' }); // 280 px a cell at 96 px
  });

  it('keeps the band under the month when the month would fall under 480 px (beside Andamento, ~650 px)', () => {
    expect(placeAnnualBudgets(650, 1)).toEqual({ placement: 'below' });
    expect(placeAnnualBudgets(650, 2)).toEqual({ placement: 'below' });
    expect(placeAnnualBudgets(900, 2)).toEqual({ placement: 'side', sideWidth: 320 });
  });

  it('waits for a measured width', () => {
    expect(placeAnnualBudgets(null, 2)).toEqual({ placement: 'below' });
  });
});
