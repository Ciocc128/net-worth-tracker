/**
 * CF11 «Ritocchi» (doc/cashflow-revisione/README.md § 5.2 point 5, § 5.5 rule 10b; D-CF36): where the capsule's
 * labels sit (never clipped, never on each other), the y domain that keeps the scissors inside the plot, and the
 * mosaic legend that names only the marks drawn. Pure geometry and flags, no chart.
 */

import { describe, expect, it } from 'vitest';
import { layoutScissorsLabels, trendYMax } from '@/components/cashflow/tiles/AndamentoChart';
import { mosaicMarks, placeAnnualBudgets } from '@/components/cashflow/tiles/MosaicoTile';
import type { BudgetMosaic, MosaicCell } from '@/lib/utils/budgetMosaic';

const PLOT = { left: 52, right: 600, top: 8, bottom: 300 };

describe('layoutScissorsLabels', () => {
  it('puts the labels right of the capsule beside its two ends', () => {
    const l = layoutScissorsLabels(200, 100, 200, PLOT, false);
    expect(l).toMatchObject({ x: 208, anchor: 'start' });
    expect(l.topY).toBeLessThan(100);
    expect(l.bottomY).toBeGreaterThan(200);
  });

  it('puts them left of it in the last third of the month', () => {
    expect(layoutScissorsLabels(500, 100, 200, PLOT, true)).toMatchObject({ x: 492, anchor: 'end' });
  });

  it('pushes two close ends apart by at least a line', () => {
    const l = layoutScissorsLabels(200, 150, 152, PLOT, false);
    expect(l.bottomY - l.topY).toBeGreaterThanOrEqual(14);
  });

  it('keeps both labels inside the plot at the top and at the bottom', () => {
    const top = layoutScissorsLabels(200, 8, 12, PLOT, false);
    expect(top.topY).toBeGreaterThanOrEqual(PLOT.top + 10);
    expect(top.bottomY - top.topY).toBeGreaterThanOrEqual(14);
    const bottom = layoutScissorsLabels(200, 296, 300, PLOT, false);
    expect(bottom.bottomY).toBeLessThanOrEqual(PLOT.bottom - 3);
    expect(bottom.bottomY - bottom.topY).toBeGreaterThanOrEqual(14);
  });
});

describe('trendYMax with the scissors', () => {
  const datum = (high: number | null) => ({ day: 1, spent: 100, calendar: null, comparison: 200, high });

  it('lets the chart decide with neither a ceiling nor the scissors', () => {
    expect(trendYMax([datum(900)], null)).toBeNull();
  });

  it('keeps the scissors\' top inside the domain when they are drawn', () => {
    expect(trendYMax([datum(900)], null, true)).toBe(1000); // 900 × 1,08 = 972 → 1.000
    expect(trendYMax([datum(900)], 500, false)).toBe(700); // the ceiling only (the scissors left out): 500 × 1,25 = 625 → 700
  });
});

const cell = (o: Partial<MosaicCell>): MosaicCell => ({ key: 'k', label: 'X', used: 100, spent: 100, scheduled: 0, budget: null, left: 0, over: 0, size: 100, ...o }) as MosaicCell;
const mosaic = (o: Partial<BudgetMosaic>): BudgetMosaic => ({ frame: null, cells: [], overFrame: 0, ...o }) as BudgetMosaic;

describe('mosaicMarks (§ 5.5 rule 10b)', () => {
  it('names only «speso» in a period without budgets', () => {
    expect(mosaicMarks([mosaic({ cells: [cell({})] })])).toEqual({ scheduled: false, overBudget: false, overCeiling: false });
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
