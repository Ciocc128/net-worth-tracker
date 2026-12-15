/**
 * Tests for lib/utils/trackingBudget.ts and the budget verdict of lib/utils/cashflowNarrative.ts
 * (CF4, doc/cashflow-revisione/README.md § 5.4, values worked out by hand in § 10.3).
 *
 * «Oggi» = 10 November 2026, d = 10, n = 30, ceiling 2.000 €. Rows: 02/11 rent 900 (fixed); 03/11 shopping 120
 * and 06/11 dinner 180 (variable); 05/11 gift 200 (variable, «Fuori dal budget»); 20/11 bill 100 (fixed, in
 * the calendar); 27/11 salary 3.000 (income, in the calendar). F = 900, V = 300, C = 100, X = 200.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import { narrativeToText } from '@/lib/utils/narrative';
import { buildTrackingBudgetVerdict, describeCeilingClosing } from '@/lib/utils/cashflowNarrative';
import {
  estimatedSavings,
  resolveTrackingBudget,
  selectNoCeilingStrip,
  selectTrackingBudgetStrip,
  type TrackingBudgetReading,
} from '@/lib/utils/trackingBudget';
import { formatStripFigure, validateStrip } from '@/lib/utils/verdictStrip';
import { TRACKING_SECTION_IDS } from '@/lib/utils/tracciamentoSummary';
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import type { Period } from '@/lib/utils/period';

const NOW = new Date(2026, 10, 10, 12);
const NOVEMBER: Period = { kind: 'month', year: 2026, month: 11 };

function row(overrides: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: crypto.randomUUID(),
    userId: 'u1',
    type: 'variable',
    categoryId: 'cat',
    categoryName: 'Spesa',
    currency: 'EUR',
    ...overrides,
    createdAt: overrides.date,
    updatedAt: overrides.date,
  } as Expense;
}

const day = (d: number, month = 10) => new Date(2026, month, d, 12);

function fixture(extra: Expense[] = []): Expense[] {
  return [
    row({ type: 'fixed', amount: -900, date: day(2), categoryName: 'Affitto' }),
    row({ amount: -120, date: day(3) }),
    row({ amount: -180, date: day(6) }),
    row({ amount: -200, date: day(5), excludeFromBudget: true }),
    row({ type: 'fixed', amount: -100, date: day(20), categoryName: 'Bollette' }),
    row({ type: 'income', amount: 3000, date: day(27), categoryName: 'Stipendio' }),
    ...extra,
  ];
}

function budgetReading(rows: Expense[], period: Period = NOVEMBER): TrackingBudgetReading {
  const state = resolveTrackingBudget({ period, rows, now: NOW, ceiling: 2000, configKnown: true });
  if (state.kind !== 'budget') throw new Error(`expected a budget reading, got ${state.kind}`);
  return state.reading;
}

const text = (reading: TrackingBudgetReading, month = 11) => {
  const verdict = buildTrackingBudgetVerdict(reading, month);
  return { headline: verdict.headline.replace(/\u00a0/g, ' '), sentence: narrativeToText(verdict.sentence).replace(/ /g, ' '), verdict };
};

describe('resolveTrackingBudget — the figures', () => {
  it('should split F, V, C, X and read remaining, per day, pace and the estimate (10.3 case 1)', () => {
    const r = budgetReading(fixture());
    expect([r.fixedToDate, r.variableToDate, r.scheduled, r.excluded]).toEqual([900, 300, 100, 200]);
    expect(r.remaining).toBe(700); // 2.000 − 1.200 − 100
    expect(r.perDay).toBe(35); // 700 / 20
    expect(r.pace).toBe(30); // 300 / 10
    expect(r.estimate).toBe(1900); // 900 + 300 / 10 × 30 + 100
    expect(r.estimateAll).toBe(2100); // + the 200 of the gift, once
    expect(r.crossingDay).toBeNull();
    expect(estimatedSavings(r)).toBe(900); // 3.000 − 2.100
  });

  it('should take the pace over the ceiling on a 300 € variable more (case 2)', () => {
    const r = budgetReading(fixture([row({ amount: -300, date: day(8) })]));
    expect(r.estimate).toBe(2800); // 900 + 600 / 10 × 30 + 100
    expect(r.remaining).toBe(400); // 2.000 − 1.500 − 100
    expect(r.perDay).toBe(20);
    expect(r.pace).toBe(60);
    expect(r.crossingDay).toBe(19); // 1.500 + 60 × 9 = 2.040 > 2.000; at 18: 1.980
  });

  it('should leave the exceeded ceiling to the generic verdict, with the day and the excess (case 3)', () => {
    const state = resolveTrackingBudget({ period: NOVEMBER, rows: fixture([row({ amount: -900, date: day(4) })]), now: NOW, ceiling: 2000, configKnown: true });
    // 02: 900, 03: 1.020, 04: 1.920, 06: 2.100 > 2.000; the gift of the 5th does not count
    expect(state).toEqual({ kind: 'exceeded', ceiling: 2000, day: 6, excess: 100 });
  });

  it('should read a month ahead on its calendar alone (case 4)', () => {
    const state = resolveTrackingBudget({
      period: { kind: 'month', year: 2026, month: 12 },
      rows: [row({ type: 'fixed', amount: -900, date: day(1, 11) })],
      now: NOW,
      ceiling: 2000,
      configKnown: true,
    });
    expect(state.kind).toBe('budget');
    if (state.kind !== 'budget') return;
    expect(state.reading.mode).toBe('future');
    expect(state.reading.remaining).toBe(1100);
    expect(state.reading.estimate).toBeNull();
  });

  it('should say there is no ceiling in a running month, and nothing elsewhere (cases 5 and 6)', () => {
    const base = { rows: fixture(), now: NOW, configKnown: true } as const;
    expect(resolveTrackingBudget({ ...base, period: NOVEMBER, ceiling: undefined })).toEqual({ kind: 'no-ceiling' });
    expect(resolveTrackingBudget({ ...base, period: NOVEMBER, ceiling: 0 })).toEqual({ kind: 'no-ceiling' });
    expect(resolveTrackingBudget({ ...base, period: { kind: 'month', year: 2026, month: 10 }, ceiling: 2000 })).toEqual({ kind: 'none' });
    expect(resolveTrackingBudget({ ...base, period: { kind: 'year', year: 2026 }, ceiling: 2000 })).toEqual({ kind: 'none' });
    expect(resolveTrackingBudget({ ...base, period: NOVEMBER, ceiling: 2000, configKnown: false })).toEqual({ kind: 'none' });
  });

  it('should give no estimate nor pace before the 4th day, and keep the remaining', () => {
    const early = new Date(2026, 10, 3, 12);
    const state = resolveTrackingBudget({ period: NOVEMBER, rows: [row({ type: 'fixed', amount: -900, date: day(2) })], now: early, ceiling: 2000, configKnown: true });
    if (state.kind !== 'budget') throw new Error('budget expected');
    expect(state.reading.estimate).toBeNull();
    expect(state.reading.pace).toBeNull();
    expect(state.reading.remaining).toBe(1100);
  });
});

describe('the budget verdict — words and strip', () => {
  it('should say what can still be spent, under the ceiling (case 1)', () => {
    const { headline, sentence, verdict } = text(budgetReading(fixture()));
    expect(headline).toBe('A novembre puoi spendere ancora 700 €.');
    expect(sentence).toBe(
      'Sul tetto di 2.000 € hai speso 1.200 € e ne hai 100 € già in calendario: restano 700 €, circa 35 € al giorno per 20 giorni. ' +
        'Al ritmo attuale chiudi a ~1.900 €, dentro il tetto. Con lo stipendio del 27 il mese chiude con un risparmio di circa 900 €.',
    );
    expect(verdict.tone).toBe('neutral');
    expect(verdict.leadLength).toBe(0);
  });

  it('should name the day the pace crosses the ceiling, as a warning (case 2)', () => {
    const { headline, sentence, verdict } = text(budgetReading(fixture([row({ amount: -300, date: day(8) })])));
    expect(headline).toBe('A novembre puoi spendere ancora 400 €, ma al ritmo attuale lo superi il 19.');
    expect(sentence).toContain('per restarci servono 20 € al giorno, oggi ne spendi 60 €. Al ritmo attuale chiudi a ~2.800 €.');
    expect(verdict.tone).toBe('warning');
  });

  it('should say the calendar of a month ahead (case 4)', () => {
    const state = resolveTrackingBudget({
      period: { kind: 'month', year: 2026, month: 12 },
      rows: [row({ type: 'fixed', amount: -900, date: day(1, 11) })],
      now: NOW,
      ceiling: 2000,
      configKnown: true,
    });
    if (state.kind !== 'budget') throw new Error('budget expected');
    const { headline, sentence } = text(state.reading, 12);
    expect(headline).toBe('A dicembre hai già 900 € in calendario.');
    expect(sentence).toBe('Sul tetto di 2.000 € restano 1.100 € per il resto del mese.');
  });

  it('should close the generic verdict with the ceiling sentence (cases 3 and 5)', () => {
    const exceeded = describeCeilingClosing({ kind: 'exceeded', ceiling: 2000, day: 6, excess: 100 });
    expect(narrativeToText(exceeded!).replace(/ /g, ' ')).toBe(' Il tetto di 2.000 € è superato dal 6, di 100 €.');
    const none = describeCeilingClosing({ kind: 'no-ceiling' });
    expect(narrativeToText(none!)).toBe(' Imposta un tetto per sapere ogni giorno quanto puoi spendere ancora.');
    expect(describeCeilingClosing({ kind: 'none' })).toBeNull();
  });

  it('should say a deficit, and the arrived income, in the closing line', () => {
    const arrived = fixture().filter((r) => r.type !== 'income');
    const received = [...arrived, row({ type: 'income', amount: 1500, date: day(5), categoryName: 'Stipendio' })];
    // 1.500 arrived − 2.100 estimated = −600
    expect(text(budgetReading(received)).sentence).toContain('Il mese chiude con un disavanzo di circa 600 €.');
  });

  it('should print Restano · Al giorno · Fine mese, open known sections and never colour Restano', () => {
    const strip = selectTrackingBudgetStrip(budgetReading(fixture()));
    expect(strip.map((f) => f.label)).toEqual(['Restano', 'Al giorno', 'Fine mese']);
    expect(strip.map((f) => formatStripFigure(f)?.text.replace(/ /g, ' '))).toEqual(['700 €', '35 €', '~1.900 €']);
    expect(strip[0].tone).toBeUndefined();
    expect(validateStrip(strip, [TRACKING_SECTION_IDS.spese, TRACKING_SECTION_IDS.andamento, VERDICT_REST_SECTION])).toEqual([]);
  });

  it('should print Spese · Entrate · Fine mese without a ceiling', () => {
    const strip = selectNoCeilingStrip({ totals: { income: 3000, expenses: 1500 }, projected: 2100 });
    expect(strip.map((f) => f.label)).toEqual(['Spese', 'Entrate', 'Fine mese']);
    expect(selectNoCeilingStrip({ totals: { income: 3000, expenses: 1500 }, projected: null })).toHaveLength(2);
  });
});
