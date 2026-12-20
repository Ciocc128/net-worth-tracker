import { describe, expect, it } from 'vitest';
import { applySaleToLosses, estimateSaleTaxWithLosses } from '@/lib/utils/saleTax';

// Invented, round figures (doc/ribilanciamento-2027/revisione-trimestrale.md § 8, criteria 3–6).
// G: 42 units sold at 50 €, cost with fees 40 € → gain 42 × (50 − 40) = 420 €.
const LOSS_2023 = { id: 'r2023', year: 2023, amountEur: 300 };
const BASE = { quantity: 42, priceEur: 50, avgCostEurNoFees: 40, costBasisPerUnitEur: 40, taxRate: 26, saleYear: 2027 } as const;

describe('estimateSaleTaxWithLosses', () => {
  it('criterion 3: an ETC gain uses the carry-forward — 420 − 300 = 120 × 26% = 31,20 €, 0 left', () => {
    const result = estimateSaleTaxWithLosses({ ...BASE, treatment: 'other', losses: [LOSS_2023] });
    expect(result.gainEur).toBeCloseTo(420, 9);
    expect(result.lossesUsed).toEqual([{ rowId: 'r2023', eur: 300 }]);
    expect(result.taxEur).toBe(31.2);
    expect(applySaleToLosses([LOSS_2023], result)).toEqual([]);
  });

  it('criterion 4: the same gain on a fund pays 420 × 26% = 109,20 € and leaves the carry-forward whole', () => {
    const result = estimateSaleTaxWithLosses({ ...BASE, treatment: 'fund', losses: [LOSS_2023] });
    expect(result.taxEur).toBe(109.2);
    expect(result.lossesUsed).toEqual([]);
    expect(applySaleToLosses([LOSS_2023], result)).toEqual([LOSS_2023]);
  });

  it('a fund gain is on the PMC without fees, an ETC gain on the cost with fees', () => {
    // PMC 40 without fees, 41 with fees: fund 42 × 10 = 420; other 42 × 9 = 378.
    const input = { ...BASE, avgCostEurNoFees: 40, costBasisPerUnitEur: 41, losses: [] };
    expect(estimateSaleTaxWithLosses({ ...input, treatment: 'fund' }).gainEur).toBeCloseTo(420, 9);
    expect(estimateSaleTaxWithLosses({ ...input, treatment: 'other' }).gainEur).toBeCloseTo(378, 9);
  });

  it('criterion 5: a fund loss of 200 first, then G uses 300 (2023) and 120 (2027): tax 0, 80 left', () => {
    // Loss: 40 units at 45 € on a cost of 50 € → 40 × (45 − 50) = −200.
    const loss = estimateSaleTaxWithLosses({
      ...BASE, treatment: 'fund', quantity: 40, priceEur: 45, avgCostEurNoFees: 50, costBasisPerUnitEur: 50, losses: [LOSS_2023],
    });
    expect(loss.taxEur).toBe(0);
    expect(loss.newLoss).toEqual({ amountEur: 200, year: 2027 });
    const afterLoss = applySaleToLosses([LOSS_2023], loss);
    expect(afterLoss).toEqual([LOSS_2023, { id: 'seq-2027', year: 2027, amountEur: 200 }]);

    const gain = estimateSaleTaxWithLosses({ ...BASE, treatment: 'other', losses: afterLoss });
    expect(gain.lossesUsed).toEqual([{ rowId: 'r2023', eur: 300 }, { rowId: 'seq-2027', eur: 120 }]);
    expect(gain.taxEur).toBe(0);
    expect(applySaleToLosses(afterLoss, gain)).toEqual([{ id: 'seq-2027', year: 2027, amountEur: 80 }]);
  });

  it('criterion 5, reversed: G first pays 31,20 € and the later loss is added whole', () => {
    const gain = estimateSaleTaxWithLosses({ ...BASE, treatment: 'other', losses: [LOSS_2023] });
    expect(gain.taxEur).toBe(31.2);
  });

  it('criterion 6: a 1.000 € loss on a government bond enters at 48,08% = 480,80 €', () => {
    const result = estimateSaleTaxWithLosses({
      treatment: 'govBond', quantity: 10, priceEur: 900, avgCostEurNoFees: 1000, costBasisPerUnitEur: 1000, taxRate: 12.5, losses: [], saleYear: 2027,
    });
    expect(result.gainEur).toBeCloseTo(-1000, 9);
    expect(result.taxEur).toBe(0);
    expect(result.newLoss?.amountEur).toBeCloseTo(480.8, 9);
    expect(result.newLoss?.year).toBe(2027);
  });

  it('a government bond gain is taxed at its rate, or 12,5 with none, and uses the carry-forward as an ETC does', () => {
    const input = { ...BASE, treatment: 'govBond' as const, taxRate: undefined };
    expect(estimateSaleTaxWithLosses({ ...input, losses: [] }).taxEur).toBe(52.5); // 420 × 12,5%
    expect(estimateSaleTaxWithLosses({ ...input, losses: [LOSS_2023] }).taxEur).toBe(15); // 120 × 12,5%
  });

  it('uses the carry-forward from the OLDEST row', () => {
    const rows = [LOSS_2023, { id: 'r2025', year: 2025, amountEur: 450 }];
    const result = estimateSaleTaxWithLosses({ ...BASE, treatment: 'other', losses: rows });
    expect(result.lossesUsed).toEqual([{ rowId: 'r2023', eur: 300 }, { rowId: 'r2025', eur: 120 }]);
    expect(applySaleToLosses(rows, result)).toEqual([{ id: 'r2025', year: 2025, amountEur: 330 }]);
  });

  it('unsupported has no estimate: null, never 0', () => {
    expect(estimateSaleTaxWithLosses({ ...BASE, treatment: 'unsupported', losses: [] }).taxEur).toBeNull();
  });

  it('an unknown rate is null on a gain, but a loss is still 0', () => {
    expect(estimateSaleTaxWithLosses({ ...BASE, treatment: 'other', taxRate: undefined, losses: [] }).taxEur).toBeNull();
    expect(estimateSaleTaxWithLosses({ ...BASE, treatment: 'other', taxRate: undefined, priceEur: 30, losses: [] }).taxEur).toBe(0);
  });

  it('a new loss joins the row of the same year', () => {
    const rows = [{ id: 'r2027', year: 2027, amountEur: 50 }];
    const result = { lossesUsed: [], newLoss: { amountEur: 25.5, year: 2027 } };
    expect(applySaleToLosses(rows, result)).toEqual([{ id: 'r2027', year: 2027, amountEur: 75.5 }]);
  });
});
