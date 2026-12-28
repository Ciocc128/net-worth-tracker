/**
 * The draft and the words of the «Piano dei budget» window (PB2, doc/pianificazione-budget/README.md § 6),
 * and its bar. Figures are invented and round (WORKFLOW.md rule 7); the plan's own reference values are in
 * budgetPlan.test.ts.
 */
import { describe, expect, it } from 'vitest';

import type { BudgetItem, BudgetPeriod } from '@/types/budget';
import { buildPlanBar, computeBudgetPlan, type IncomeProposal, type PlanCategory, type VoiceForecast } from '@/lib/utils/budgetPlan';
import {
  draftsOf,
  findDraft,
  itemsOf,
  restartAmounts,
  sameBudgets,
  savingsRule,
  writeAmount,
  writeAmounts,
  writePeriod,
  type DraftVoice,
} from '@/lib/utils/budgetPlanDraft';
import {
  describeAlerts,
  describeAverageWindow,
  describeForecastGap,
  describeIncomeHistory,
  describeIncomeProposedOn,
  describePlanOpening,
  describeSavings,
  describeSpendable,
  describeVoiceNote,
} from '@/lib/utils/budgetPlanNarrative';
import { describePlanVerdict } from '@/lib/utils/budgetNarrative';
import { EMPTY_DRAFT, EURO, isUnreadable, readNumber, typeDraft } from '@/lib/utils/numberInput';
import { narrativeToText, type Narrative } from '@/lib/utils/narrative';

const DECEMBER = new Date(2026, 11, 20, 12);
const MARCH = new Date(2027, 2, 15, 12);
const text = (value: Narrative | string) => (typeof value === 'string' ? value : narrativeToText(value)).replace(/\u00a0/g, ' ');

const item = (id: string, amount: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({
  id, kind: 'expense', scope: 'category', categoryId: id, categoryName: id, amount, period: 'monthly', order: 0, ...extra,
});
const voice = (categoryId: string): DraftVoice => ({ kind: 'expense', scope: 'category', categoryId, categoryName: categoryId });

// Over 12 months, unless a test says otherwise.
const forecast = (extra: Partial<VoiceForecast> = {}): VoiceForecast => ({
  months: 12, total: 1200, monthly: 100, monthsWithSpending: 12, peakShare: 1 / 12, spentInClosedMonths: 0, spentToDate: 0, setAsideInClosedMonths: 0,
  ordinaryMonthly: 100, ordinaryAhead: (extra.ordinaryMonthly ?? 100) * 12, replaced: [], seriesAhead: 0, singlesAhead: 0, promised: 0, forecast: 1200, hasOpenMonthlySeries: false, ...extra,
});
const line = (budget: BudgetItem | null, voiceForecast = forecast()): PlanCategory => ({
  categoryId: budget?.id ?? 'x', name: budget?.id ?? 'x', type: 'variable', forecast: voiceForecast, budget,
});

/** A figure typed in a field that was empty. */
const typed = (value: string) => typeDraft(EMPTY_DRAFT, value, EURO);

describe('the savings', () => {
  it('reads a percentage with one decimal, within 100', () => {
    expect(readNumber('12,5 %', savingsRule('percent'))).toEqual({ status: 'value', value: 12.5 });
    expect(readNumber('12,55', savingsRule('percent'))).toEqual({ status: 'invalid', reason: 'decimals' });
    expect(readNumber('50 €', savingsRule('percent'))).toEqual({ status: 'invalid', reason: 'unit' });
    expect(readNumber('1.234,56 €', savingsRule('amount'))).toEqual({ status: 'value', value: 1234.56 });
  });
});

describe('the budgets of the draft', () => {
  const saved = [item('viaggi', 2500, { period: 'annual' }), item('spesa', 350)];

  it('takes an emptied field as no budget, and keeps the last amount behind an unreadable one', () => {
    const emptied = writeAmount(draftsOf(saved), voice('spesa'), 'monthly', typed(''), 'new');
    expect(itemsOf(emptied).map((i) => i.id)).toEqual(['viaggi']);
    const broken = writeAmount(draftsOf(saved), voice('spesa'), 'monthly', typed('35x'), 'new');
    expect(itemsOf(broken).find((i) => i.id === 'spesa')?.amount).toBe(350);
    expect(isUnreadable(findDraft(broken, voice('spesa'))!.field)).toBe(true);
  });

  it('creates a budget after the last of its period', () => {
    const drafts = writeAmount(draftsOf([item('spesa', 350, { order: 4 })]), voice('svago'), 'monthly', typed('250'), 'new');
    expect(itemsOf(drafts)[1]).toMatchObject({ id: 'new', categoryId: 'svago', categoryName: 'svago', amount: 250, period: 'monthly', order: 5 });
    expect(findDraft(drafts, voice('svago'))?.saved).toBe(false);
  });

  it('converts with the pill and gives the figure back untouched', () => {
    // 2.500 ÷ 12 = 208,33 → 210 a month (§ 10.3, 16e).
    const monthly = writePeriod(draftsOf(saved), voice('viaggi'), 'annual', 'monthly', 'new');
    expect(findDraft(monthly, voice('viaggi'))).toMatchObject({ field: { text: '210' }, item: { amount: 210, period: 'monthly', order: 1 } });
    const back = writePeriod(monthly, voice('viaggi'), 'monthly', 'annual', 'new');
    expect(findDraft(back, voice('viaggi'))).toMatchObject({ field: { text: '2500' }, item: { amount: 2500, period: 'annual' } });
    expect(sameBudgets(itemsOf(back), saved)).toBe(true);
  });

  it('keeps the chosen period of a row that has no figure yet', () => {
    const drafts = writePeriod([], voice('svago'), 'monthly', 'annual', 'new');
    expect(itemsOf(drafts)).toEqual([]);
    expect(itemsOf(writeAmount(drafts, voice('svago'), 'annual', typed('900'), 'other'))).toMatchObject([{ amount: 900, period: 'annual' }]);
  });

  it('saves the cents nobody touched, and the ones typed', () => {
    // A budget born from an import with three decimals reads «99,99» and stays 99,987 until it is written.
    const drafts = draftsOf([item('spesa', 99.987)]);
    expect(drafts[0].field.text).toBe('99,99');
    expect(sameBudgets(itemsOf(drafts), [item('spesa', 99.987)])).toBe(true);
    expect(itemsOf(writeAmount(drafts, voice('spesa'), 'monthly', typeDraft(drafts[0].field, '1.234,50', EURO), 'new'))[0].amount).toBe(1234.5);
  });

  it('sees a change of period alone', () => {
    expect(sameBudgets(saved, saved)).toBe(true);
    expect(sameBudgets([saved[0], { ...saved[1], period: 'annual' }], saved)).toBe(false);
  });

  it('goes back to the forecasts, each in its period', () => {
    // 100 a month; 1.200 a year. The first is already there, the second is not.
    const lines = [line(item('a', 100)), line(item('b', 900, { period: 'annual' })), line(null)];
    expect(restartAmounts(lines, 12)).toEqual({ b: 1200 });
    expect(itemsOf(writeAmounts(draftsOf([item('b', 900, { period: 'annual' })]), { b: 1200 }))[0].amount).toBe(1200);
  });
});

describe('the bar', () => {
  const plan = (income: number) =>
    computeBudgetPlan({
      // 200 a month = 2.400; 600 a year; 1.200 without a budget: A = 4.200.
      lines: [line(item('a', 200)), line(item('b', 600, { period: 'annual' })), line(null)],
      remaining: 12, income, savings: 0, outside: 0, ceiling: undefined,
    });

  it('says nothing computed from a budget that cannot be read', () => {
    const input = { lines: [line(item('a', 200))], remaining: 12, income: 36000, savings: 0, outside: 0, ceiling: 100 };
    const read = computeBudgetPlan(input);
    const unread = computeBudgetPlan({ ...input, unread: true });
    expect(read).toMatchObject({ status: 'ok', over: 2400 - 36000 });
    expect(unread).toMatchObject({ status: 'unread-budget', over: null, monthlyOverCeiling: null, annualShare: null });
    expect(buildPlanBar(unread)).toBeNull();
    expect(describePlanVerdict(unread)).toMatchObject({ tone: 'neutral', canFit: false });
    // What does not come from the budgets stays.
    expect(unread.proposedCeiling).toBe(read.proposedCeiling);
  });

  it('cuts the parts at the line and draws the rest as the overrun', () => {
    // L = 3.360 of A = 4.200: the line at 80%, the overrun 840 = 20%; without a budget 1.200 drawn for 360.
    const bar = buildPlanBar(plan(3360))!;
    expect(bar.limitPercent).toBeCloseTo(80);
    expect(bar.parts.map((p) => p.id)).toEqual(['monthly', 'annual', 'unbudgeted', 'over']);
    expect(bar.parts[2].value).toBe(1200);
    expect(bar.parts[2].percent).toBeCloseTo((360 / 4200) * 100);
    expect(bar.parts[3]).toMatchObject({ value: 840 });
    expect(bar.parts.reduce((sum, p) => sum + p.percent, 0)).toBeCloseTo(100);
  });

  it('leaves the margin empty when the plan holds', () => {
    const bar = buildPlanBar(plan(8400))!;
    expect(bar.limitPercent).toBe(100);
    expect(bar.parts.reduce((sum, p) => sum + p.percent, 0)).toBeCloseTo(50);
  });

  it('is not drawn without a plan', () => {
    expect(buildPlanBar({ ...plan(8400), over: null })).toBeNull();
  });
});

describe('the words of the window', () => {
  it('says from when the budgets hold (28)', () => {
    expect(describePlanOpening(DECEMBER, false)).toBe(
      "Parti dal risparmio che vuoi: quello che resta delle entrate è la spesa possibile. Se salvi ora i budget valgono già da dicembre 2026, anche per l'email di fine mese.",
    );
    expect(describePlanOpening(MARCH, true)).toBe('Parti dal risparmio che vuoi. Valgono da marzo in poi.');
  });

  it('names the months the averages are on', () => {
    expect(describeAverageWindow(DECEMBER, 12)).toBe('medie: da dicembre 2025 a novembre 2026');
    expect(describeAverageWindow(DECEMBER, 5)).toBe('media su 5 mesi: da luglio 2026 a novembre 2026');
    expect(describeAverageWindow(MARCH, 1)).toBe('media su 1 mese: febbraio 2027');
    expect(describeAverageWindow(MARCH, 0)).toBe('nessuno storico');
  });

  const proposal: IncomeProposal = { income: 36000, monthly: 3000, savings: 7200, savingsPercent: 20, months: 12 };

  it('explains the income, and drops the year it cannot read', () => {
    expect(text(describeIncomeHistory(proposal, { year: 2025, income: 34800 }))).toBe(
      'Negli ultimi 12 mesi 36.000 €, in media 3.000 € al mese. Nel 2025 34.800 €.',
    );
    // Five months at 3.000: 15.000 earned, not the 36.000 of the year.
    expect(text(describeIncomeHistory({ ...proposal, months: 5 }, null))).toBe('Negli ultimi 5 mesi 15.000 €, in media 3.000 € al mese.');
    expect(describeIncomeProposedOn(DECEMBER)).toBe('Proposta il 20 dicembre 2026.');
  });

  it('gives the savings in the other unit, beside what the history kept', () => {
    expect(text(describeSavings({ mode: 'amount', euro: 9000, income: 36000 }, proposal))).toBe(
      'È il 25% delle entrate. Negli ultimi 12 mesi hai risparmiato 7.200 €, il 20%.',
    );
    expect(text(describeSavings({ mode: 'percent', euro: 9000, income: 36000 }, null))).toBe("Sono 9.000 € nell'anno. ");
    expect(text(describeSavings(null, { ...proposal, savings: -500, savingsPercent: -1.4 }))).toBe(
      'Negli ultimi 12 mesi hai speso 500 € più delle entrate.',
    );
  });

  it('takes «fuori dal budget» off the spending', () => {
    const plan = computeBudgetPlan({ lines: [], remaining: 12, income: 36000, savings: 9000, outside: 600, ceiling: undefined });
    expect(text(describeSpendable(plan))).toBe('Tolti 600 € «fuori dal budget», restano 26.400 € sotto il tetto.');
    expect(text(describeSpendable({ ...plan, spendable: null }))).toBe('Entrate meno risparmio.');
  });

  it('gives a row one note: the calendar first, then why «all\'anno»', () => {
    // 25 on average, 1.200 ahead over 12 months: 100 a month.
    const course = forecast({ total: 300, monthly: 25, ordinaryMonthly: 0, seriesAhead: 1200, monthsWithSpending: 3 });
    expect(describeVoiceNote(course, 12, 'monthly')).toEqual({ tone: 'calendar', text: expect.stringMatching(/^in calendario 100\s€ al mese$/) });
    expect(describeVoiceNote(forecast({ monthsWithSpending: 6 }), 12, 'annual')?.text).toBe("6 mesi su 12: meglio all'anno");
    expect(describeVoiceNote(forecast({ monthsWithSpending: 9, peakShare: 0.5 }), 12, 'annual')?.text).toBe("50% in un mese: meglio all'anno");
    expect(describeVoiceNote(forecast(), 12, null)).toBeNull();
  });

  it('compares with the forecast within what «Usa» rounds away', () => {
    const gap = (amount: number, period: BudgetPeriod, voiceForecast = forecast()) => describeForecastGap(voiceForecast, { amount, period }, 12);
    expect(gap(105, 'monthly').tone).toBe('equal'); // 1260 against 1200
    expect(gap(1260, 'annual')).toMatchObject({ tone: 'above' });
    const saving = gap(260, 'monthly', forecast({ forecast: 4200 })); // 3120 against 4200
    expect([saving.tone, text(saving.text)]).toEqual(['below', '−1.080 €']);
    expect(describeForecastGap(forecast(), null, 12).text).toBe('—');
  });

  it('compares the budget as written, and never calls a short one a saving (D-IM17)', () => {
    // 900 promised against 600 a year: the plan counts 900, the column says the 300 missing.
    const promised = forecast({ singlesAhead: 900, promised: 900, forecast: 900 });
    const gap = (amount: number, period: BudgetPeriod, voiceForecast = promised, remaining = 12) => {
      const { tone, text: words } = describeForecastGap(voiceForecast, { amount, period }, remaining);
      return [tone, text(words)];
    };
    expect(gap(600, 'annual')).toEqual(['short', '−300 €']);
    expect(gap(890, 'annual')).toEqual(['short', '−10 €']); // too low by less than the rounding of «Usa»
    expect(gap(900, 'annual')).toEqual(['equal', '= previsione']);
    expect(gap(50, 'monthly')).toEqual(['short', '−300 €']); // 50 × 12 = 600
    // In March: 200 spent in the closed months, 600 this month, 40 a month written: 200 + 400 against 200 + 600.
    const spent = forecast({ spentInClosedMonths: 200, spentToDate: 800, singlesAhead: 600, forecast: 800 });
    expect(gap(40, 'monthly', spent, 10)).toEqual(['short', '−200 €']);
    expect(gap(500, 'annual', spent, 10)).toEqual(['short', '−300 €']);
    // 80,01 a month against 80: 12 cents a year short, never «= previsione» (Codex review).
    const fee = forecast({ ordinaryMonthly: 0, seriesAhead: 960.12, forecast: 960.12 });
    expect(gap(80, 'monthly', fee)).toEqual(['short', '−0,12 €']);
    // A rent of 800 a month in the calendar: 700 is not a saving (D-IM18).
    const rent = forecast({ ordinaryMonthly: 0, seriesAhead: 9600, forecast: 9600 });
    expect(gap(700, 'monthly', rent)).toEqual(['short', '−1.200 €']);
  });

  it('answers the closed rows', () => {
    expect(describeAlerts(true, [50, 75, 90, 100])).toBe('attivi a 50 · 75 · 90 · 100%');
    expect(describeAlerts(false, [50])).toBe('spenti');
  });
});
