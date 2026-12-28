/**
 * A4 «aderenza al render» — the pure pieces: the model written by hand starts from what is held
 * (PO1), the empty-state preview with the suggested inflow (RV4), the model tile's sentences and the
 * installment tile's header, reading, match note and reserve footer.
 */
import { describe, it, expect } from 'vitest';
import type { Asset } from '@/types/assets';
import { redistributeRemainder } from '@/lib/utils/accumulationPlanUtils';
import { seedModelFromToday } from '@/lib/utils/modelPortfolio';
import { describeModelOrigin, describeModelSalesHint, MODEL_TARGETED_HINT } from '@/lib/utils/weightOptimizerNarrative';
import {
  describeAccumuloPreview,
  describeAccumuloIntro,
  describeAccumuloPreviewLead,
  describeAccumulationOutcomeFooter,
  describeClosedPlansAside,
  describeMatchNote,
  describeMonthReading,
  describeMonthTileAside,
  describeMonthTileEyebrow,
  describeLineFigures,
} from '@/lib/utils/accumulationNarrative';
import { narrativeToText } from '@/lib/utils/narrative';

const flat = (text: string) => text.replace(/[  ]/g, ' ');

function asset(id: string, overrides: Partial<Asset> = {}): Asset {
  return { id, name: id, ticker: id, type: 'etf', assetClass: 'equity', quantity: 1, currentPrice: 100, ...overrides } as Asset;
}
const valueOf = (a: Asset) => a.quantity * (a.currentPrice ?? 0);

describe('seedModelFromToday (M2)', () => {
  it('weights the held tradable instruments by value, Σ = 100, leaving out accounts, frozen and empty ones', () => {
    const weights = seedModelFromToday(
      [
        asset('A', { quantity: 3 }),
        asset('B', { quantity: 1 }),
        asset('EMPTY', { quantity: 0 }),
        asset('FROZEN', { allocationRole: 'frozen' } as Partial<Asset>),
        asset('CONTO', { type: 'cash', assetClass: 'cash' }),
      ],
      valueOf,
    );
    expect(weights).toEqual([
      { assetId: 'A', targetPercentage: 75 },
      { assetId: 'B', targetPercentage: 25 },
    ]);
  });

  it('is empty when nothing tradable is held', () => {
    expect(seedModelFromToday([asset('CONTO', { type: 'cash', assetClass: 'cash' })], valueOf)).toEqual([]);
  });
});

describe('describeAccumuloPreview (M3)', () => {
  const base = { months: 12, reserveEur: 10000, monthlyEur: 3208, weightsFrom: 'today' as const };
  it('says the suggested inflow when there is one', () => {
    expect(flat(narrativeToText(describeAccumuloPreview({ ...base, inflowEur: 1000 })))).toContain('e 1.000 € al mese di entrate.');
  });
  it('keeps «senza entrate mensili» at zero', () => {
    expect(narrativeToText(describeAccumuloPreview({ ...base, inflowEur: 0 }))).toContain('senza entrate mensili');
  });
});

describe('model tile sentences (M4)', () => {
  it('names who stays above the model, then points at «Ricalcola»', () => {
    expect(describeModelSalesHint(['NTSG', 'CL2', 'XDEM'])).toBe(`Senza vendere, NTSG, CL2 e XDEM restano sopra il modello. ${MODEL_TARGETED_HINT}`);
    expect(describeModelSalesHint(['XDEM'])).toContain('XDEM resta sopra il modello.');
  });
  it('is the fixed hint when nobody is above the model', () => {
    expect(describeModelSalesHint([])).toBe(MODEL_TARGETED_HINT);
  });
  it('names the mode and the manual change of a model that started from a calculation', () => {
    const snapshot = { computedAt: new Date('2026-10-02T12:00:00'), mode: 'reachable' as const };
    const updatedAt = new Date('2026-10-05T12:00:00');
    expect(describeModelOrigin('optimizer', updatedAt, snapshot)).toBe("Proposto dall'ottimizzatore il 02/10/2026 (Raggiungibile col PAC).");
    expect(describeModelOrigin('manual', updatedAt, snapshot)).toBe("Proposto dall'ottimizzatore il 02/10/2026 (Raggiungibile col PAC), poi cambiato a mano.");
    expect(describeModelOrigin('manual', updatedAt)).toBe('Scritto a mano il 05/10/2026.');
  });
});

describe('Questo mese (M5, M6)', () => {
  it('the header names the month, its aside the installment', () => {
    expect(describeMonthTileEyebrow('2026-10')).toBe('Rata di ottobre');
    expect(describeMonthTileAside(3, 12)).toBe('rata 3 di 12');
  });
  it('the match note says what the Registro holds', () => {
    expect(flat(describeMatchNote(24, 3134))).toMatch(/^Trovato nel Registro: 24 quote, 3\.?134,00 €$|^Trovato nel Registro: 24 quote, 3.134 €$/);
  });
  it('the footer names the reserve only while it is intact', () => {
    const input = { maxDrift: null, residualEur: 0 };
    expect(flat(narrativeToText(describeAccumulationOutcomeFooter({ ...input, reserve: { eur: 10000, intact: true } })))).toContain('riserva di 10.000 € intatta');
    expect(narrativeToText(describeAccumulationOutcomeFooter({ ...input, reserve: { eur: 10000, intact: false } }))).not.toContain('intatta');
  });
  it('closed plans count', () => {
    expect(describeClosedPlansAside(1)).toBe('1 piano');
    expect(describeClosedPlansAside(2)).toBe('2 piani');
  });
});

describe('the installment’s reading (doc/accumulo-semplice § 6)', () => {
  const base = { totalEur: 1200, toBuyCount: 0, toBuyEur: 0, settledCount: 0, toConfirmCount: 0, prices: 'today' as const, shortfallEur: 0 };
  const read = (input: Partial<Parameters<typeof describeMonthReading>[0]>) => flat(narrativeToText(describeMonthReading({ ...base, ...input })));

  it('counts the purchases still to make, singular and plural', () => {
    expect(read({ toBuyCount: 4, toBuyEur: 1200 })).toBe('Quattro acquisti per 1.200 €, ai prezzi di oggi.');
    expect(read({ toBuyCount: 1, toBuyEur: 500 })).toBe('Un acquisto per 500 €, ai prezzi di oggi.');
  });
  it('once something is bought says what is left of the installment', () => {
    expect(read({ toBuyCount: 2, toBuyEur: 500, settledCount: 3 })).toBe('Restano due acquisti per 500 €, su una rata di 1.200 €, ai prezzi di oggi.');
  });
  it('all bought, some still to confirm; nothing to buy; late purchases not covered', () => {
    expect(read({ settledCount: 3, toConfirmCount: 1 })).toBe('Rata di 1.200 €: un acquisto da confermare.');
    expect(read({ settledCount: 3 })).toBe('Rata di 1.200 €, tutta registrata.');
    expect(read({})).toContain('non c’è niente da comprare');
    expect(read({ shortfallEur: 20 })).toBe('Questo mese non compri niente: per gli acquisti in ritardo mancano 20 €.');
  });
  it('a line names its saved quantity only when it is another one', () => {
    const line = { quantity: 5, amountEur: 560 };
    expect(flat(describeLineFigures({ ...line, savedQuantity: 6 }))).toBe('5 quote · erano 6 · 560 €');
    expect(flat(describeLineFigures({ ...line, savedQuantity: 5 }))).toBe('5 quote · 560 €');
    expect(flat(describeLineFigures({ ...line, savedQuantity: null }))).toBe('5 quote · 560 €');
  });
});

describe('redistributeRemainder', () => {
  const pos = (id: string, pct: number) => ({ id, label: id, targetPercentage: pct, memberAssetIds: [id], buyAssetId: id });
  it('shares the gap in proportion and lands on exactly 100,0', () => {
    const out = redistributeRemainder([pos('a', 50), pos('b', 30), pos('c', 0)]);
    expect(out.reduce((s, p) => s + p.targetPercentage, 0)).toBeCloseTo(100, 5);
    expect(out[2].targetPercentage).toBe(0);
    expect(out[0].targetPercentage).toBeGreaterThan(out[1].targetPercentage);
  });
  it('shares equally when every weight is 0', () => {
    const out = redistributeRemainder([pos('a', 0), pos('b', 0), pos('c', 0)]);
    expect(out.reduce((s, p) => s + p.targetPercentage, 0)).toBeCloseTo(100, 5);
  });
  it('takes weight back when the sum is above 100', () => {
    const out = redistributeRemainder([pos('a', 80), pos('b', 40)]);
    expect(out.reduce((s, p) => s + p.targetPercentage, 0)).toBeCloseTo(100, 5);
  });
});

describe('empty-tile reading and preview lead (RV4, render)', () => {
  it('says the cash, then the lead with reserve, inflow and rata', () => {
    expect(flat(narrativeToText(describeAccumuloIntro({ cashEur: 36500, weightsFrom: 'model' })))).toContain('Nei conti di liquidità hai 36.500 €');
    expect(flat(narrativeToText(describeAccumuloPreviewLead({ months: 12, reserveEur: 10000, monthlyEur: 3208, inflowEur: 1000 })))).toBe(
      'Con una riserva di 10.000 € e 1.000 € al mese, 12 rate da 3.208 € porterebbero:',
    );
  });
});
