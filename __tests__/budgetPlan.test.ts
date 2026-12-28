/**
 * The yearly budget plan (doc/pianificazione-budget/README.md § 5), on the reference values of
 * § 10.1–10.4, worked out by hand there. Figures are invented and round (WORKFLOW.md rule 7).
 */
import { describe, expect, it } from 'vitest';

import type { BudgetItem, BudgetPeriod } from '@/types/budget';
import type { Expense, ExpenseCategory, ExpenseType } from '@/types/expenses';
import {
  addPromisedAmount,
  buildPlanCategories,
  buildVoiceForecast,
  changeItemPeriod,
  computeBudgetPlan,
  coveredMonths,
  expectedSpending,
  fitVariableBudgets,
  incomeOfYear,
  isValidSavings,
  outsideBudget,
  planYear,
  proposeIncome,
  proposePeriod,
  remainingMonths,
  replacedBySeries,
  savingsInEuro,
  suggestBudgetAmount,
  switchPeriod,
  upsertYearPlan,
  forecastAmount,
  type PlanCategory,
  type PlanContext,
} from '@/lib/utils/budgetPlan';
import {
  describeAnnualShare,
  describeCeilingExcess,
  describeFitShortfall,
  describeMonthlyOverCeiling,
  describePlanVerdict,
} from '@/lib/utils/budgetNarrative';
import { describeReplaced, describeVoiceNote } from '@/lib/utils/budgetPlanNarrative';
import { narrativeToText } from '@/lib/utils/narrative';

const DECEMBER = new Date(2026, 11, 20, 12);
const MARCH = new Date(2027, 2, 15, 12);
const text = (value: Parameters<typeof narrativeToText>[0]) => narrativeToText(value).replace(/\u00a0/g, ' ');

// ─── Ledger builders ──────────────────────────────────────────────────────────

let rowId = 0;
/** `month` is 1-12; a spending row is stored negative, income positive. */
function row(year: number, month: number, amount: number, categoryId: string, extra: Partial<Expense> = {}): Expense {
  const type: ExpenseType = extra.type ?? TYPES[categoryId] ?? 'variable';
  const date = extra.date ?? new Date(year, month - 1, 10, 12);
  return {
    id: `r${rowId++}`,
    userId: 'owner',
    categoryId,
    categoryName: categoryId,
    currency: 'EUR',
    createdAt: date,
    updatedAt: date,
    ...extra,
    type,
    date,
    amount: type === 'income' ? amount : -amount,
  };
}

/** One row of `amount` in each of `count` months from `(year, month)`. */
function monthly(year: number, month: number, count: number, amount: number, categoryId: string, extra: Partial<Expense> = {}): Expense[] {
  return Array.from({ length: count }, (_, i) => {
    const index = year * 12 + month - 1 + i;
    return row(Math.floor(index / 12), (index % 12) + 1, amount, categoryId, { ...extra });
  });
}

const series = (year: number, month: number, count: number, amount: number, categoryId: string, id = `s-${categoryId}`) =>
  monthly(year, month, count, amount, categoryId, { isRecurring: true, recurringParentId: id, recurringFrequency: 'monthly' });

const TYPES: Record<string, ExpenseType> = {
  affitto: 'fixed', spesa: 'variable', svago: 'variable', viaggi: 'variable', ristoranti: 'variable',
  casa: 'variable', trasporti: 'variable', bollette: 'fixed', abbigliamento: 'variable', regali: 'variable',
  salute: 'variable', abbonamenti: 'fixed', corso: 'fixed', palestra: 'fixed', stipendio: 'income',
};

const voice = (categoryId: string) => ({ kind: 'expense', scope: 'category', categoryId }) as const;
const forecastOf = (categoryId: string, rows: Expense[], now = DECEMBER) => buildVoiceForecast(voice(categoryId), { rows, now });

const categories: ExpenseCategory[] = Object.entries(TYPES).map(([id, type]) => ({
  id, userId: 'owner', name: id, type, subCategories: [], createdAt: DECEMBER, updatedAt: DECEMBER,
}));

function item(categoryId: string, amount: number, period: BudgetPeriod = 'monthly', extra: Partial<BudgetItem> = {}): BudgetItem {
  return { id: `b-${categoryId}`, kind: 'expense', scope: 'category', categoryId, amount, period, order: 0, ...extra };
}

// ─── § 10.1 The year and the window ───────────────────────────────────────────

describe('the planned year', () => {
  it.each([
    [new Date(2026, 11, 20, 12), 2027, 12],
    [new Date(2027, 2, 15, 12), 2027, 10],
    [new Date(2026, 10, 30, 12), 2026, 2],
    [new Date(2027, 0, 10, 12), 2027, 12],
  ])('%s plans %i with %i months left', (now, year, remaining) => {
    expect(planYear(now)).toBe(year);
    expect(remainingMonths(now)).toBe(remaining);
  });

  it('averages the 12 closed months, on the Italian calendar', () => {
    // 30/11/2026 23:30 in Italy is inside, 01/12/2026 is not.
    const rows = [
      row(2026, 11, 100, 'spesa', { date: new Date('2026-11-30T23:30:00+01:00') }),
      row(2026, 12, 900, 'spesa', { date: new Date('2026-12-01T00:30:00+01:00') }),
    ];
    expect(forecastOf('spesa', rows).total).toBe(100);
  });

  it('suggests from the last 12 closed months, not from the year before last', () => {
    // 3600 from December 2025 to November 2026 → 300 a month; the 9999 before is out (§ 10.1.3).
    const rows = [...monthly(2025, 12, 12, 300, 'spesa'), row(2025, 3, 9999, 'spesa')];
    const allVariable = { kind: 'expense', scope: 'type', expenseType: 'variable' } as const;
    expect(suggestBudgetAmount(allVariable, 'monthly', { rows, now: DECEMBER })).toBe(300);
  });

  it('counts the months from the account\'s first row, not from the window\'s', () => {
    const rows = monthly(2026, 7, 5, 800, 'affitto');
    expect(coveredMonths(rows, DECEMBER)).toBe(5);
    expect(coveredMonths(rows, DECEMBER, new Date(2024, 0, 1))).toBe(12);
    expect(coveredMonths([], DECEMBER)).toBe(0);
  });
});

// ─── § 10.2 Averages and forecasts ────────────────────────────────────────────

describe('average and forecast per voice', () => {
  const rows = [
    ...monthly(2025, 12, 12, 800, 'affitto'),
    ...[1, 4, 7, 10].map((m) => row(2026, m, 600, 'viaggi')),
    ...monthly(2026, 1, 6, 150, 'abbigliamento'),
    row(2026, 1, 240, 'salute'),
    ...monthly(2026, 2, 8, 30, 'salute'),
    row(2026, 5, 100, 'ristoranti', { excludeFromBudget: true }),
  ];

  it.each([
    // category, total, monthly, forecast, period, «Usa»
    ['affitto', 9600, 800, 9600, 'monthly', 800],
    ['viaggi', 2400, 200, 2400, 'annual', 2400],
    ['abbigliamento', 900, 75, 900, 'annual', 900], // 6 months of 12: ≤ 6
    ['salute', 480, 40, 480, 'annual', 500], // 9 months, peak 240/480 = 0.5 > 0.4; 480 to the 50
  ] as const)('%s', (category, total, average, forecast, period, used) => {
    const result = forecastOf(category, rows);
    expect(result.total).toBe(total);
    expect(result.monthly).toBe(average);
    expect(result.forecast).toBe(forecast);
    expect(proposePeriod(result)).toBe(period);
    expect(forecastAmount(result, period, 12)).toBe(used);
  });

  it('leaves «Fuori dal budget» out of the categories and counts it in F', () => {
    expect(forecastOf('ristoranti', rows).total).toBe(0);
    expect(forecastAmount(forecastOf('ristoranti', rows), 'monthly', 12)).toBeNull();
    expect(outsideBudget({ rows, now: DECEMBER })).toBeCloseTo(100, 6);
    const listed = buildPlanCategories(categories, [], { rows, now: DECEMBER }).map((c) => c.categoryId);
    expect(listed).not.toContain('ristoranti');
  });

  it('averages a short history on its own months', () => {
    const result = forecastOf('affitto', monthly(2026, 7, 5, 800, 'affitto'));
    expect([result.months, result.monthly, result.forecast, proposePeriod(result)]).toEqual([5, 800, 9600, 'monthly']);
  });

  it('proposes the year only above 40% of the total, to the cent (Codex review, B2)', () => {
    // One month of 40.84 and six of 10.21: 102.10, and 40.84 / 102.10 is 40% exactly: by the month. As floats it is
    // 0.4000000000000001. A cent more in that month: 40.85 × 5 = 204.25 > 102.11 × 2 = 204.22, by the year.
    const seven = (peak: number) => [old, row(2026, 5, peak, 'salute'), ...monthly(2026, 6, 6, 10.21, 'salute')];
    for (const rows of [seven(40.84), seven(40.84).reverse()]) {
      const health = forecastOf('salute', rows);
      expect([health.months, health.total, health.monthsWithSpending, health.peak]).toEqual([12, 102.1, 7, 40.84]);
      // 102.10 / 12 = 8.51 → 10 a month.
      expect([proposePeriod(health), forecastAmount(health, 'monthly', 12)]).toEqual(['monthly', 10]);
    }
    expect(proposePeriod(forecastOf('salute', seven(40.85)))).toBe('annual');
  });

  // The account is a year old in each of the series cases: one older row of another category.
  const old = row(2025, 12, 10, 'svago');

  it('reads a new open series from the calendar and continues it (9a)', () => {
    // Rows September 2026 → August 2027: 8 of them in 2027 + 4 months that continue = 1200.
    const result = forecastOf('corso', [old, ...series(2026, 9, 12, 100, 'corso')]);
    expect([result.total, result.monthly, result.forecast]).toEqual([300, 25, 1200]);
    expect(proposePeriod(result)).toBe('monthly');
    expect(forecastAmount(result, 'monthly', 12)).toBe(100);
  });

  it('stops at the last row once «Lascia finire» (9b)', () => {
    const rows = [old, ...series(2026, 9, 12, 100, 'corso')];
    rows[rows.length - 1].seriesEndConfirmedOn = '2026-12-01';
    expect(forecastOf('corso', rows).forecast).toBe(800);
  });

  it('never continues instalments (9c)', () => {
    const rows = [old, ...monthly(2026, 10, 7, 50, 'casa', { isInstallment: true, installmentParentId: 'i1' })];
    expect(forecastOf('casa', rows).forecast).toBe(200);
  });

  it('expects nothing from a finished series, and keeps it in the average (9d)', () => {
    const result = forecastOf('palestra', [...series(2025, 12, 7, 40, 'palestra')]);
    expect([result.total, result.forecast]).toEqual([280, 0]);
  });

  it('continues a series that is due for renewal (9e)', () => {
    expect(forecastOf('affitto', series(2025, 12, 13, 800, 'affitto')).forecast).toBe(9600);
  });

  it('keeps a yearly series whose last row is eleven months old', () => {
    const rows = [
      old,
      row(2026, 1, 120, 'abbonamenti', { isRecurring: true, recurringParentId: 'y1', recurringFrequency: 'yearly' }),
    ];
    expect(forecastOf('abbonamenti', rows).forecast).toBe(120);
  });

  it('gathers the rows of no known category under «Senza categoria»', () => {
    const rows = monthly(2025, 12, 12, 25, 'uncategorized');
    const last = buildPlanCategories(categories, [], { rows, now: DECEMBER }).at(-1)!;
    expect([last.name, last.forecast.forecast, last.budget]).toEqual(['Senza categoria', 300, null]);
  });
});

// ─── § 10.3 The sketch's ledger ───────────────────────────────────────────────

const ORDINARY: Array<[string, number]> = [
  ['affitto', 800], ['spesa', 350], ['svago', 250], ['viaggi', 200], ['ristoranti', 150], ['casa', 150],
  ['trasporti', 120], ['bollette', 110], ['abbigliamento', 75], ['regali', 50], ['salute', 40], ['abbonamenti', 30],
];

const LEDGER: Expense[] = [
  ...monthly(2025, 12, 12, 3000, 'stipendio'),
  ...ORDINARY.flatMap(([category, amount]) => monthly(2025, 12, 12, amount, category)),
  ...series(2026, 9, 12, 100, 'corso'),
  row(2026, 6, 600, 'ristoranti', { excludeFromBudget: true }),
];

const BUDGETS: BudgetItem[] = [
  item('affitto', 800), item('spesa', 350), item('ristoranti', 150), item('trasporti', 120),
  item('bollette', 110), item('abbonamenti', 30), item('viaggi', 2400, 'annual'), item('regali', 600, 'annual'),
];

function planFor(context: PlanContext, items: BudgetItem[], savings: number | null, ceiling?: number, income: number | null = 36000) {
  const lines = buildPlanCategories(categories, items, context);
  const remaining = remainingMonths(context.now);
  return { lines, plan: computeBudgetPlan({ lines, remaining, income, savings, outside: outsideBudget(context), ceiling }) };
}

const sketch = { rows: LEDGER, now: DECEMBER };
const verdictOf = (plan: ReturnType<typeof planFor>['plan']) => text(describePlanVerdict(plan).sentence);

describe('the income and the account of the plan', () => {
  it('proposes the income of the 12 months (10)', () => {
    // Spending 28200 + 600 «fuori dal budget» = 28800 → savings 7200, 20%. The Corso series is
    // 300 of the history, inside the 28200 with the rest (its forecast, not its total, is 1200).
    const proposal = proposeIncome(sketch)!;
    expect([proposal.income, proposal.monthly, proposal.savings, proposal.savingsPercent]).toEqual([36000, 3000, 7200, 20]);
  });

  it('reads the last calendar year from the monthly totals', () => {
    const cell = (type: ExpenseType, sum: number) => ({ type, sum, categoryId: 'c', categoryName: 'c', subCategoryId: null, subCategoryName: null, tradeFee: false, negative: sum < 0, count: 1 });
    const totals = {
      userId: 'owner', year: 2025, schemaVersion: 1,
      months: { '01': { builtAt: DECEMBER, rowCount: 2, amountSum: 0, cells: [cell('income', 34800), cell('fixed', -800)] } },
    } as unknown as Parameters<typeof incomeOfYear>[0];
    expect(incomeOfYear(totals)).toBe(34800);
    expect(incomeOfYear(undefined)).toBeNull();
  });

  it('computes what is left under the ceiling and by how much the plan is over (11, 12)', () => {
    const { plan } = planFor(sketch, BUDGETS, 9000);
    expect([plan.spendable, plan.outside, plan.limit, plan.proposedCeiling]).toEqual([27000, 600, 26400, 2200]);
    expect([plan.expected, plan.over]).toEqual([29100, 2700]);
    expect(plan.bar).toEqual({ spent: 0, monthly: 18720, annual: 3000, unbudgeted: 7380 });
    expect(text(describeAnnualShare(plan.annualShare!))).toContain('250 € al mese per le spese annuali (viaggi, regali)');
    expect(verdictOf(plan)).toContain('2.700 € oltre i 26.400 € sotto il tetto');
    expect(verdictOf(plan)).toContain('225 € in meno al mese');
    expect(describePlanVerdict(plan)).toMatchObject({ tone: 'warning', canFit: true });
  });

  it('takes the savings as a percentage of the income (13)', () => {
    expect(savingsInEuro(36000, 'percent', 25)).toBe(9000);
    expect(isValidSavings('percent', 25.5)).toBe(true);
    expect(isValidSavings('percent', 101)).toBe(false);
    expect(isValidSavings('percent', 25.55)).toBe(false);
    expect(isValidSavings('amount', -1)).toBe(false);
    expect(isValidSavings('amount', 0)).toBe(true);
  });

  it('does not add type and subcategory budgets (14)', () => {
    const extra = [
      item('spesa', 50, 'monthly', { id: 'sub', scope: 'subcategory', subCategoryId: 'extra' }),
      { id: 'type', kind: 'expense', scope: 'type', expenseType: 'variable', amount: 1400, period: 'monthly', order: 0 } as BudgetItem,
    ];
    const { plan } = planFor(sketch, [...BUDGETS, ...extra], 9000, 1600);
    expect(plan.expected).toBe(29100);
    expect(plan.monthlyOverCeiling).toBeNull();
  });

  it('says what a ceiling lets one spend above the plan (15)', () => {
    // 12 × 2400 − 26400 = 2400.
    const { plan } = planFor(sketch, BUDGETS, 9000, 2400);
    expect(text(describeCeilingExcess(plan.ceilingExcess!))).toBe('Il tetto lascia spendere 2.400 € più del piano.');
  });

  it('stops at savings above the income (16)', () => {
    const { plan } = planFor(sketch, BUDGETS, 40000);
    expect([plan.status, plan.over, plan.proposedCeiling]).toEqual(['savings-exceed', null, null]);
    expect(verdictOf(plan)).toBe('Il risparmio supera le entrate.');
  });

  it('asks for the savings when empty, and takes 0 as an answer (16a)', () => {
    expect(verdictOf(planFor(sketch, BUDGETS, null).plan)).toContain('Scrivi il risparmio che vuoi');
    expect(verdictOf(planFor(sketch, BUDGETS, 9000, undefined, null).plan)).toBe("Scrivi le entrate dell'anno.");
    const { plan } = planFor(sketch, BUDGETS, 0);
    expect(plan.spendable).toBe(36000);
    expect(describePlanVerdict(plan).tone).toBe('neutral');
  });

  it('says the month\'s budgets above the ceiling (16b)', () => {
    const { plan } = planFor(sketch, BUDGETS, 20000, 1280);
    expect(plan.proposedCeiling).toBe(1280);
    expect(text(describeMonthlyOverCeiling(plan.monthlyOverCeiling!))).toBe(
      'I budget del mese sommano 1.560 €: 280 € oltre il tetto.',
    );
  });

  it('proposes the whole ten when the division lands on it, float residue or not', () => {
    // 10000,05 − 3640,05 is 6359,999999999999 in binary: 6360 ÷ 12 is 530, not 520.
    const plan = computeBudgetPlan({ lines: [], remaining: 12, income: 10000.05, savings: 3640.05, outside: 0, ceiling: undefined });
    expect(plan.proposedCeiling).toBe(530);
    const short = computeBudgetPlan({ lines: [], remaining: 12, income: 10000, savings: 3640.01, outside: 0, ceiling: undefined });
    expect(short.proposedCeiling).toBe(520);
  });

  it('keeps a real fraction of a cent under the ten, as a percentage of savings leaves', () => {
    // 30 % of 30857,14 is 9257,142: 21599,998 are left, 1799,99983 a month, so 1790.
    const savings = savingsInEuro(30857.14, 'percent', 30);
    const plan = computeBudgetPlan({ lines: [], remaining: 12, income: 30857.14, savings, outside: 0, ceiling: undefined });
    expect(plan.proposedCeiling).toBe(1790);
  });

  it('knows when no December is in the income (39)', () => {
    const pay = [...monthly(2026, 1, 11, 2000, 'stipendio', { type: 'income' }), row(2026, 12, 4000, 'stipendio', { type: 'income' })];
    expect(proposeIncome({ rows: pay, now: DECEMBER })).toMatchObject({ income: 24000, months: 11, missingDecember: true });
    expect(proposeIncome({ rows: pay, now: new Date(2027, 0, 8, 12) })).toMatchObject({ income: 26000, months: 12, missingDecember: false });
  });

  it('enters an annual budget already exceeded with what was spent (16d)', () => {
    const rows = [...monthly(2026, 3, 12, 10, 'svago'), row(2027, 1, 620, 'regali')];
    const { lines } = planFor({ rows, now: MARCH }, [item('regali', 500, 'annual')], 0);
    const line = lines.find((l) => l.categoryId === 'regali')!;
    expect(computeBudgetPlan({ lines: [line], remaining: 10, income: 36000, savings: 0, outside: 0, ceiling: undefined }).expected).toBe(620);
  });

  it('converts a figure with the pill, and gives it back untouched (16e)', () => {
    expect(switchPeriod({ period: 'monthly', amount: 800 }, 'annual').amount).toBe(9600);
    const toMonthly = switchPeriod({ period: 'annual', amount: 2500 }, 'monthly');
    expect(toMonthly.amount).toBe(210);
    expect(switchPeriod(toMonthly, 'annual')).toEqual({ period: 'annual', amount: 2500 });
    expect(switchPeriod({ ...toMonthly, amount: 300 }, 'annual').amount).toBe(3600);
    expect(changeItemPeriod(item('viaggi', 2400, 'annual'), 'monthly', 200, BUDGETS).order).toBe(1);
  });
});

// Today 15/03/2027 (16c): January and February are spent, March has nothing yet. The history is
// written so that each ordinary average over March 2026 → February 2027 stays the sketch's.
const SPENT_IN_2027: Array<[string, number]> = [
  ['affitto', 1600], ['spesa', 560], ['svago', 500], ['casa', 300], ['ristoranti', 260], ['bollette', 220],
  ['trasporti', 180], ['abbigliamento', 100], ['salute', 80], ['abbonamenti', 60],
];
const MARCH_LEDGER: Expense[] = [
  ...monthly(2026, 3, 12, 3000, 'stipendio'),
  ...ORDINARY.flatMap(([category, amount]) => {
    const early = SPENT_IN_2027.find(([c]) => c === category)?.[1] ?? 0;
    return [
      ...monthly(2026, 3, 10, (amount * 12 - early) / 10, category),
      ...(early > 0 ? monthly(2027, 1, 2, early / 2, category) : []),
    ];
  }),
  ...series(2026, 9, 12, 100, 'corso'),
  ...monthly(2026, 4, 1, 600, 'ristoranti', { excludeFromBudget: true }),
];

const FITTED: BudgetItem[] = [
  item('affitto', 800), item('spesa', 260), item('ristoranti', 110), item('trasporti', 90),
  item('bollette', 110), item('abbonamenti', 30), item('viaggi', 1780, 'annual'), item('regali', 440, 'annual'),
];

describe('a correction in March (16c)', () => {
  const context = { rows: MARCH_LEDGER, now: MARCH };

  it('counts what is spent plus the months left', () => {
    const { plan } = planFor(context, FITTED, 9000, 2240);
    expect([plan.spentSoFar, plan.limit, plan.expected, plan.proposedCeiling]).toEqual([4060, 26500, 26430, 2240]);
    expect(plan.over).toBe(-70);
    expect(verdictOf(plan)).toMatch(/^Speso finora 4\.060 €\. Il piano torna.*70 € di margine\.$/);
  });

  it('charges a raise over ten months, not twelve', () => {
    const raised = FITTED.map((i) => (i.categoryId === 'ristoranti' ? { ...i, amount: 130 } : i));
    const { plan } = planFor(context, raised, 9000);
    expect([plan.expected, plan.over]).toEqual([26630, 130]);
    expect(verdictOf(plan)).toContain('13 € in meno al mese');
  });
});

// ─── § 10.4 «Adatta le variabili» ─────────────────────────────────────────────

/** A variable category with a budget, for the cases that need nothing else. */
function variable(id: string, amount: number, period: BudgetPeriod = 'monthly', spentToDate = 0): PlanCategory {
  return {
    categoryId: id, name: id, type: 'variable', budget: item(id, amount, period),
    forecast: { ...forecastOf(id, []), spentInClosedMonths: spentToDate, spentToDate },
  };
}

describe('fitVariableBudgets', () => {
  it('cuts the variable budgets in proportion until the plan holds (17, 18)', () => {
    const { lines, plan } = planFor(sketch, BUDGETS, 9000);
    const fit = fitVariableBudgets(lines, plan.over!, 12);
    // k = 1 − 2700 / 10440 = 0.74138. Affitto, Bollette and Abbonamenti (fixed) are not in it.
    expect(fit).toEqual({
      status: 'fitted', count: 5,
      amounts: { 'b-spesa': 260, 'b-ristoranti': 110, 'b-trasporti': 90, 'b-viaggi': 1780, 'b-regali': 440 },
    });
    const after = planFor(sketch, FITTED, 9000).plan;
    expect([after.expected, after.over]).toEqual([26400, 0]);
    expect(verdictOf(after)).toMatch(/senza margine\.$/);
  });

  it('changes nothing when the minimum is not enough (19)', () => {
    const { lines, plan } = planFor(sketch, BUDGETS, 20000);
    const fit = fitVariableBudgets(lines, plan.over!, 12);
    expect(fit).toEqual({ status: 'insufficient', missing: 3640 });
    expect(text(describeFitShortfall(3640))).toContain('mancano 3.640 €');
  });

  it('takes 10 € more off after the rounding (20)', () => {
    expect(fitVariableBudgets([variable('a', 105)], 60, 12)).toMatchObject({ amounts: { 'b-a': 100 } });
    expect(fitVariableBudgets([variable('a', 105)], 70, 12)).toMatchObject({ amounts: { 'b-a': 90 } });
  });

  it('never loops below the minimum (20a)', () => {
    expect(fitVariableBudgets([variable('a', 20), variable('b', 30)], 500, 12)).toEqual({ status: 'insufficient', missing: 140 });
  });

  it('never raises a budget (20b)', () => {
    const fit = fitVariableBudgets([variable('a', 500), variable('b', 96), variable('c', 75)], 60, 12);
    expect(fit).toMatchObject({ amounts: { 'b-c': 70 }, count: 1 });
    expect(fitVariableBudgets([variable('a', 5), variable('b', 500)], 60, 12)).toMatchObject({ amounts: { 'b-b': 490 } });
  });

  it('keeps what an annual budget already spent (20c)', () => {
    const fit = fitVariableBudgets([variable('viaggi', 2000, 'annual', 1500), variable('a', 200)], 300, 10);
    expect(fit).toMatchObject({ amounts: { 'b-viaggi': 1940, 'b-a': 170 } });
  });

  it('terminates within its bounds on many combinations (20d)', () => {
    let seed = 7;
    const next = (max: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % max;
    };
    for (let run = 0; run < 500; run++) {
      const remaining = 1 + next(12);
      const lines = Array.from({ length: 1 + next(5) }, (_, i) =>
        next(3) === 0 ? variable(`c${i}`, 1 + next(3000), 'annual', next(3500)) : variable(`c${i}`, 1 + next(900)),
      );
      const over = 1 + next(5000);
      const fit = fitVariableBudgets(lines, over, remaining);
      if (fit.status === 'insufficient') continue;
      let cut = 0;
      for (const line of lines) {
        const { id, amount, period } = line.budget!;
        const value = fit.amounts[id] ?? amount;
        const spent = period === 'annual' ? line.forecast.spentToDate : 0;
        const floor = Math.min(amount, period === 'annual' ? Math.max(10, Math.ceil(spent / 10) * 10) : 10);
        expect(value).toBeLessThanOrEqual(amount);
        expect(value).toBeGreaterThanOrEqual(floor);
        const weight = (b: number) => (period === 'annual' ? Math.max(0, b - spent) : b * remaining);
        cut += weight(amount) - weight(value);
      }
      expect(over - cut).toBeLessThanOrEqual(0.005);
    }
  });
});

// ─── Single expenses already in the calendar (IM3) ───────────────────────────

/**
 * doc/impegni-da-pagare/README.md § 10.3: the fourteen cases the owner approved before the code, each
 * worked out by hand there. `R` spent in the closed months, `O × r` the usual spending of the months
 * left, `I` the single rows dated in them, `G` the part of `I` after today.
 */
describe('the single expenses already in the calendar (IM3)', () => {
  const CHRISTMAS = new Date(2026, 11, 25, 12);
  const TENTH = new Date(2027, 2, 10, 12);
  const on = (year: number, month: number, date: number, amount: number, category: string, extra: Partial<Expense> = {}) =>
    row(year, month, amount, category, { ...extra, date: new Date(year, month - 1, date, 12) });
  /** Makes the account a year old: twelve months of history, in another category. */
  const old = row(2025, 12, 10, 'svago');
  const noteOf = (...args: Parameters<typeof describeVoiceNote>) => describeVoiceNote(...args)?.text.replace(/\u00a0/g, ' ');
  /** A category on its own, with or without a budget. */
  const lineOf = (category: string, rows: Expense[], now: Date, items: BudgetItem[] = []) =>
    buildPlanCategories(categories, items, { rows, now }).find((l) => l.categoryId === category)!;

  const trips = [row(2026, 2, 800, 'viaggi'), row(2026, 8, 400, 'viaggi'), old, row(2027, 5, 500, 'viaggi')];

  it('keeps a commitment inside the usual spending, and adds it only when asked (1)', () => {
    const trip = forecastOf('viaggi', trips, CHRISTMAS);
    expect([trip.singlesAhead, trip.promised, trip.forecast]).toEqual([500, 500, 1200]); // max(1200, 500)
    expect(noteOf(trip, 12, 'annual')).toBe('già promessi 500 €');
    expect(forecastAmount(trip, 'annual', 12)).toBe(1200);
    expect(addPromisedAmount(trip, 'annual', 12, null)).toBe(1700); // 1200 + 500
    // 1700 / 12 = 141.67 → 140: the commitment itself, 41.67 a month, is far below.
    expect(addPromisedAmount(trip, 'monthly', 12, null)).toBe(140);
    // Written already, there is nothing left to add.
    expect(addPromisedAmount(trip, 'annual', 12, 1700)).toBeNull();
    expect(addPromisedAmount(trip, 'annual', 12, 1200)).toBe(1700);
  });

  it('does not count twice commitments as large as the history (2)', () => {
    const gifts = forecastOf('regali', [old, row(2026, 11, 400, 'regali'), row(2027, 1, 100, 'regali'), row(2027, 4, 300, 'regali')], CHRISTMAS);
    expect(gifts.forecast).toBe(400);
    expect(addPromisedAmount(gifts, 'annual', 12, null)).toBe(800);
  });

  it('lists a category that has only a commitment (3)', () => {
    const promised = row(2027, 3, 900, 'casa');
    const house = lineOf('casa', [old, promised], CHRISTMAS).forecast;
    expect([house.total, house.forecast, proposePeriod(house)]).toEqual([0, 900, 'annual']);
    expect(forecastAmount(house, 'annual', 12)).toBe(900);
    expect(addPromisedAmount(house, 'annual', 12, null)).toBeNull(); // max(0, 0) + 900 = «Usa»
    // Under six months of history the proposal is by the month.
    expect(proposePeriod(lineOf('casa', [row(2026, 9, 10, 'svago'), promised], CHRISTMAS).forecast)).toBe('monthly');
  });

  it('raises the forecast to commitments larger than the history (4)', () => {
    const dinners = forecastOf('ristoranti', [...monthly(2025, 12, 12, 100, 'ristoranti'), row(2027, 6, 1800, 'ristoranti')], CHRISTMAS);
    expect([dinners.forecast, proposePeriod(dinners), forecastAmount(dinners, 'monthly', 12)]).toEqual([1800, 'monthly', 150]);
  });

  it('counts the commitments «fuori dal budget» in F, once on the whole (5)', () => {
    const apart = (month: number, amount: number, extra: Partial<Expense> = {}) => row(2027, month, amount, 'casa', { excludeFromBudget: true, ...extra });
    expect(outsideBudget({ rows: [old, apart(4, 250)], now: CHRISTMAS })).toBe(250);
    // 600 of history in one category, 250 promised in another: max(600, 250), not 850.
    const history = row(2026, 6, 600, 'ristoranti', { excludeFromBudget: true });
    expect(outsideBudget({ rows: [old, history, apart(4, 250)], now: CHRISTMAS })).toBeCloseTo(600, 6);
    // Income, transfers and series stay out of it, and so does a row of another year.
    const not = [apart(4, 90, { type: 'income' }), apart(4, 90, { type: 'transfer' }), apart(4, 90, { isRecurring: true, recurringParentId: 's' }), row(2028, 1, 90, 'casa', { excludeFromBudget: true })];
    expect(outsideBudget({ rows: [old, ...not], now: CHRISTMAS })).toBe(0);
    // And none of it is a category's.
    expect(forecastOf('casa', [old, apart(4, 250)], CHRISTMAS).forecast).toBe(0);
  });

  it('counts what this month already spent, during the year (6)', () => {
    // History March 2026 → February 2027: 1200 + the 300 of January = 1500, 125 a month.
    const rows = [row(2026, 3, 10, 'svago'), row(2026, 7, 1200, 'viaggi'), row(2027, 1, 300, 'viaggi'), on(2027, 3, 3, 100, 'viaggi'), on(2027, 7, 1, 2000, 'viaggi')];
    const trip = forecastOf('viaggi', rows, TENTH);
    expect([trip.spentInClosedMonths, trip.singlesAhead, trip.promised, trip.ordinaryMonthly]).toEqual([300, 2100, 2000, 125]);
    expect(trip.forecast).toBe(2400); // 300 + max(1250, 2100)
    expect(addPromisedAmount(trip, 'annual', 10, null)).toBe(3550); // 300 + max(1250, 100) + 2000
  });

  it('charges a budget below the commitment with the commitment, and says so (7)', () => {
    const line = lineOf('casa', [old, row(2027, 3, 900, 'casa')], CHRISTMAS, [item('casa', 600, 'annual')]);
    expect(expectedSpending(line, 12)).toBe(900);
    expect(noteOf(line.forecast, 12, null, line.budget)).toBe('Già promessi 900 €: il budget è più basso.');
    expect(noteOf(line.forecast, 12, null, item('casa', 900, 'annual'))).toBe('già promessi 900 €');
    // 900,40 against 900: the figure goes up to the euro, or the sentence would contradict itself.
    const cents = lineOf('casa', [old, row(2027, 3, 900.4, 'casa')], CHRISTMAS).forecast;
    expect(noteOf(cents, 12, null, item('casa', 900, 'annual'))).toBe('Già promessi 901 €: il budget è più basso.');
    // 900 / 12 = 75 a month, printed as the lowest budget that covers it.
    expect(noteOf(line.forecast, 12, null, item('casa', 70))).toBe('Già promessi 80 € al mese: il budget è più basso.');
    expect(noteOf(line.forecast, 12, null, item('casa', 75))).toBe('già promessi 900 €');
  });

  it('says «spesi o promessi» when part of it is already paid', () => {
    // 300 in January and 500 in July: 800 against 600 a year. By the month only the 500 ahead weigh.
    const trip = forecastOf('viaggi', [row(2026, 3, 10, 'svago'), row(2027, 1, 300, 'viaggi'), row(2027, 7, 500, 'viaggi')], TENTH);
    expect(noteOf(trip, 10, null, item('viaggi', 600, 'annual'))).toBe('Già spesi o promessi 800 €: il budget è più basso.');
    expect(noteOf(trip, 10, null, item('viaggi', 40))).toBe('Già promessi 50 € al mese: il budget è più basso.');
  });

  it('never cuts a budget below what is promised (8)', () => {
    const line = lineOf('viaggi', trips, CHRISTMAS, [item('viaggi', 1200, 'annual')]);
    expect(fitVariableBudgets([line], 900, 12)).toEqual({ status: 'insufficient', missing: 200 }); // 1200 − 500 = 700
    expect(fitVariableBudgets([line], 400, 12)).toMatchObject({ amounts: { 'b-viaggi': 800 } });
    expect(fitVariableBudgets([line], 700, 12)).toMatchObject({ amounts: { 'b-viaggi': 500 } });
  });

  it('leaves out the rows of the years beside, and the series as they were (9)', () => {
    const beside = [on(2026, 12, 28, 400, 'corso'), on(2028, 1, 10, 400, 'corso')];
    const course = forecastOf('corso', [old, ...series(2026, 9, 12, 100, 'corso'), ...beside], CHRISTMAS);
    expect([course.singlesAhead, course.promised, course.seriesAhead, course.forecast]).toEqual([0, 0, 1200, 1200]);
    // The edges of the planned year are inside.
    const edges = forecastOf('casa', [old, on(2027, 1, 1, 30, 'casa'), on(2027, 12, 31, 40, 'casa')], CHRISTMAS);
    expect(edges.promised).toBe(70);
  });

  it('splits today from tomorrow on the Italian calendar', () => {
    const at = (iso: string, amount: number) => row(2027, 3, amount, 'casa', { date: new Date(iso) });
    const now = new Date('2027-03-10T22:30:00Z'); // 23:30 in Italy
    const house = forecastOf('casa', [at('2027-03-10T22:59:00Z', 100), at('2027-03-10T23:00:00Z', 200)], now);
    expect([house.singlesAhead, house.promised, house.spentToDate]).toEqual([300, 200, 100]);
  });

  it('changes no figure without single rows in the months left (10)', () => {
    for (const { rows, now } of [sketch, { rows: MARCH_LEDGER, now: MARCH }]) {
      for (const line of buildPlanCategories(categories, BUDGETS, { rows, now })) {
        const { forecast: f, budget } = line;
        const remaining = remainingMonths(now);
        expect([f.singlesAhead, f.promised]).toEqual([0, 0]);
        expect(f.forecast).toBeCloseTo(f.spentInClosedMonths + f.ordinaryMonthly * remaining + f.seriesAhead, 9);
        expect(addPromisedAmount(f, 'annual', remaining, null)).toBeNull();
        if (budget?.period === 'annual') expect(expectedSpending(line, remaining)).toBe(Math.max(budget.amount, f.spentInClosedMonths + f.seriesAhead));
        if (budget?.period === 'monthly') expect(expectedSpending(line, remaining)).toBe(f.spentInClosedMonths + Math.max(budget.amount * remaining, f.seriesAhead));
      }
    }
  });

  it('counts the current month whole, paid and to pay (11)', () => {
    // History 50 a month and nothing in 2027's closed months: March → December 2026, 60 each.
    const past = monthly(2026, 3, 10, 60, 'casa');
    const paid = on(2027, 3, 3, 800, 'casa');
    const house = forecastOf('casa', [...past, paid, on(2027, 3, 20, 200, 'casa')], TENTH);
    expect([house.ordinaryMonthly, house.singlesAhead, house.promised, house.forecast]).toEqual([50, 1000, 200, 1000]);
    expect(forecastAmount(house, 'annual', 10)).toBe(1000);
    expect(addPromisedAmount(house, 'annual', 10, null)).toBeNull(); // max(500, 800) + 200 = 1000
    const alone = forecastOf('casa', [...past, paid], TENTH);
    expect(alone.forecast).toBe(800);
    expect(noteOf(alone, 10, null)).toBeUndefined();
  });

  it('adds series and instalments beside the maximum, and enters the category once (12)', () => {
    const inSub = { subCategoryId: 'lavori' };
    const rows = [
      ...monthly(2025, 12, 12, 50, 'casa'),
      row(2027, 5, 900, 'casa', inSub),
      ...series(2027, 1, 12, 50, 'casa'),
      ...monthly(2027, 1, 4, 50, 'casa', { isInstallment: true, installmentParentId: 'rate' }),
    ];
    const sub = item('casa', 300, 'annual', { scope: 'subcategory', subCategoryId: 'lavori' });
    const { lines, plan } = planFor({ rows, now: CHRISTMAS }, [sub], 0);
    const house = lines.find((l) => l.categoryId === 'casa')!;
    expect([house.forecast.seriesAhead, house.forecast.forecast]).toEqual([800, 1700]); // 800 + max(600, 900)
    expect(plan.expected).toBe(1700);
    // (600 + 200) / 12 = 66.67 a month in the calendar, against an average of 50 without them.
    expect(noteOf(house.forecast, 12, 'monthly')).toBe('in calendario 67 € al mese · già promessi 900 €');
  });

  it('stops a monthly budget at the month\'s share of the commitment (13)', () => {
    const rows = [row(2026, 3, 10, 'svago'), on(2027, 3, 3, 300, 'viaggi'), on(2027, 8, 1, 750, 'viaggi')];
    const at = (amount: number) => lineOf('viaggi', rows, TENTH, [item('viaggi', amount)]);
    expect(at(150).forecast.singlesAhead).toBe(1050);
    expect(expectedSpending(at(150), 10)).toBe(1500);
    expect(expectedSpending(at(100), 10)).toBe(1050); // 100 × 10 would not pay for it
    expect(fitVariableBudgets([at(150)], 500, 10)).toEqual({ status: 'insufficient', missing: 100 }); // (150 − 110) × 10 = 400
    expect(fitVariableBudgets([at(150)], 400, 10)).toMatchObject({ amounts: { 'b-viaggi': 110 } });
    expect(expectedSpending(at(110), 10)).toBe(1100);
  });

  it('rounds «Usa» up when rounding down would not cover the commitment (14)', () => {
    const house = (amount: number) => forecastOf('casa', [old, row(2027, 5, amount, 'casa')], CHRISTMAS);
    expect(forecastAmount(house(1000), 'monthly', 12)).toBe(90); // 83.33 → 80 would be 960 a year
    expect(forecastAmount(house(1000), 'annual', 12)).toBe(1000);
    expect(forecastAmount(house(1020), 'annual', 12)).toBe(1020);
    const allVariable = { kind: 'expense', scope: 'type', expenseType: 'variable' } as const;
    const context = { rows: [row(2025, 12, 0, 'svago'), row(2027, 5, 1000, 'casa')], now: CHRISTMAS };
    expect(suggestBudgetAmount(allVariable, 'monthly', context)).toBe(90);
  });

  it('covers the last cent of a commitment split over the months (Codex review)', () => {
    // 960.04 / 12 = 80.0033: 80 a month pay 960 and leave 4 cents out, so the lowest budget is 90.
    const rows = [old, row(2027, 5, 960.04, 'casa')];
    const at = (amount: number) => lineOf('casa', rows, CHRISTMAS, [item('casa', amount)]);
    expect(forecastAmount(at(100).forecast, 'monthly', 12)).toBe(90);
    expect(noteOf(at(80).forecast, 12, null, item('casa', 80))).toBe('Già promessi 90 € al mese: il budget è più basso.');
    expect(noteOf(at(90).forecast, 12, null, item('casa', 90))).toBe('già promessi 960 €');
    expect(fitVariableBudgets([at(100)], 240, 12)).toEqual({ status: 'insufficient', missing: 120 }); // (100 − 90) × 12
    // A cent is enough, by the month and by the year; 960 on the dot stays at 80.
    const promised = (amount: number) => forecastOf('casa', [old, row(2027, 5, amount, 'casa')], CHRISTMAS);
    expect(forecastAmount(promised(960.01), 'monthly', 12)).toBe(90);
    expect(forecastAmount(promised(1000.01), 'annual', 12)).toBe(1010);
    expect(forecastAmount(promised(960), 'monthly', 12)).toBe(80);
  });

  it('treats a series in the calendar as money already committed (D-IM18)', () => {
    // A rent of 800 a month against a budget of 700: 9600 to pay, 8400 written.
    const rent = (amount: number, budget?: BudgetItem) => lineOf('casa', series(2025, 12, 25, amount, 'casa'), CHRISTMAS, budget ? [budget] : []);
    const short = rent(800, item('casa', 700));
    expect(expectedSpending(short, 12)).toBe(9600);
    expect(noteOf(short.forecast, 12, null, short.budget)).toBe('In calendario 800 € al mese: il budget è più basso.');
    expect(noteOf(short.forecast, 12, null, item('casa', 9000, 'annual'))).toBe('In calendario 9.600 €: il budget è più basso.');
    expect(noteOf(short.forecast, 12, null, item('casa', 800))).toBeUndefined();
    // «Adatta» stops at the rent, and «Usa» never proposes less than it.
    expect(fitVariableBudgets([{ ...rent(800, item('casa', 850)), type: 'variable' }], 1000, 12)).toEqual({ status: 'insufficient', missing: 400 });
    expect(forecastAmount(rent(804.5).forecast, 'monthly', 12)).toBe(810);
    expect(noteOf(rent(804.5).forecast, 12, null, item('casa', 800))).toBe('In calendario 805 € al mese: il budget è più basso.');
  });

  it('never prints as short the very figure of the budget (Codex review)', () => {
    // 960,04 once a year is 80,0033 a month: 80 leaves 4 cents out, so the sentence says 81.
    const yearly = row(2026, 5, 960.04, 'casa', { isRecurring: true, recurringParentId: 'polizza', recurringFrequency: 'yearly' });
    const line = lineOf('casa', [old, yearly], CHRISTMAS, [item('casa', 80)]);
    expect(line.forecast.seriesAhead).toBe(960.04);
    expect(noteOf(line.forecast, 12, null, line.budget)).toBe('In calendario 81 € al mese: il budget è più basso.');
    expect(noteOf(line.forecast, 12, null, item('casa', 960, 'annual'))).toBe('In calendario 961 €: il budget è più basso.');
  });

  it('counts a series row already paid this month once', () => {
    // March: January and February paid, March paid on the 1st, nine more until December: 12 × 50, not 13.
    const line = lineOf('casa', series(2027, 1, 12, 50, 'casa'), TENTH, [item('casa', 500, 'annual')]);
    expect(expectedSpending(line, 10)).toBe(600);
    expect(noteOf(line.forecast, 10, null, line.budget)).toBe('Già spesi o in calendario 600 €: il budget è più basso.');
  });

  it('says why an annual budget already overspent is short, with nothing promised', () => {
    const line = lineOf('viaggi', [row(2026, 3, 10, 'svago'), row(2027, 1, 620, 'viaggi')], TENTH, [item('viaggi', 500, 'annual')]);
    expect(expectedSpending(line, 10)).toBe(620);
    expect(noteOf(line.forecast, 10, null, line.budget)).toBe('Già spesi 620 €: il budget è più basso.');
    expect(noteOf(line.forecast, 10, null, item('viaggi', 620, 'annual'))).toBeUndefined();
  });

  it('takes a sum of cents on a multiple of 10 as that multiple', () => {
    // 68.39 + 24.59 + 74.19 + 2.83 = 170, but 170.00000000000003 in floats: the floor is 170, not 180.
    const amounts = [68.39, 24.59, 74.19, 2.83];
    expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBeGreaterThan(170);
    const rows = [old, ...amounts.map((amount) => row(2027, 5, amount, 'casa'))];
    const line = lineOf('casa', rows, CHRISTMAS, [item('casa', 250, 'annual')]);
    expect(line.forecast.promised).toBe(170);
    expect(fitVariableBudgets([line], 80, 12)).toMatchObject({ amounts: { 'b-casa': 170 } });
  });
});

// ─── § 11.6 One expense, counted once (PB3) ───────────────────────────────────

describe('the rows a series took the place of', () => {
  /** The account is a year old: one older row of another category. */
  const old = row(2025, 12, 10, 'svago');
  /** 500 by hand from December to August, then in a series from September: the case the fix is born from. */
  const RENT = [...monthly(2025, 12, 9, 500, 'affitto'), ...series(2026, 9, 12, 500, 'affitto')];
  const yearly = (year: number, month: number, amount: number, categoryId: string, id = 'annuale') =>
    row(year, month, amount, categoryId, { isRecurring: true, recurringParentId: id, recurringFrequency: 'yearly' });
  const replacedCount = (rows: Expense[], now = DECEMBER) => replacedBySeries(rows, now).reduce((sum, r) => sum + r.rows.length, 0);
  const plain = (value: string) => value.replace(/\u00a0/g, ' ');
  const noteOf = (rows: Expense[], categoryId: string, now = DECEMBER) => {
    const note = describeReplaced(forecastOf(categoryId, rows, now).replaced);
    return note && [plain(note.summary), plain(note.detail)];
  };

  const JANUARY = new Date(2027, 0, 8, 12);
  const finished = series(2026, 7, 5, 40, 'palestra');
  finished[4].seriesEndConfirmedOn = '2026-11-10';

  it.each<[string, Expense[], number, Date?]>([
    // Before the fix, 4500 + 6000 = 10500.
    ['a. by hand, then in a series: 500 × 12', RENT, 6000],
    ['b. on ten months of history: 500 × 12', [row(2026, 2, 10, 'svago'), ...RENT.slice(3)], 6000],
    ['c. a price rise within 20%: 550 × 12', [...RENT.slice(0, 9), ...series(2026, 9, 12, 550, 'affitto')], 6600],
    ['d. a rise of 200 on 700, above 140: 4500 + 8400', [...RENT.slice(0, 9), ...series(2026, 9, 12, 700, 'affitto')], 12900],
    ['e. with 80 a month beside it: 6000 + 960', [...RENT, ...monthly(2025, 12, 12, 80, 'affitto')], 6960],
    ['f. a yearly renewal: 60 × 1', [old, row(2026, 10, 60, 'abbonamenti'), yearly(2027, 10, 60, 'abbonamenti')], 60],
    [
      'g. 12 in a series, 10 still by hand, one of the two a month: 144 + 120',
      [...monthly(2025, 12, 9, 12, 'abbonamenti'), ...series(2026, 9, 12, 12, 'abbonamenti'), ...monthly(2025, 12, 12, 10, 'abbonamenti')],
      264,
    ],
    ['h. 12 born in a series, 10 by hand: 144 + 120', [...series(2026, 9, 12, 12, 'abbonamenti'), ...monthly(2025, 12, 12, 10, 'abbonamenti')], 264],
    [
      'i. two subscriptions, each into its series: 156 + 132',
      [
        ...monthly(2025, 12, 9, 13, 'abbonamenti'), ...series(2026, 9, 12, 13, 'abbonamenti', 'uno'),
        ...monthly(2025, 12, 11, 11, 'abbonamenti'), ...series(2026, 11, 12, 11, 'abbonamenti', 'due'),
      ],
      288,
    ],
    ['l. a finished series leaves nothing', [...monthly(2025, 12, 7, 40, 'palestra'), ...finished], 0],
    ['m. the series starts in March: 500 × 2 + 500 × 10', [...monthly(2025, 12, 12, 500, 'affitto'), ...series(2027, 3, 12, 500, 'affitto')], 6000],
    ['n. during the year: 1000 spent + 500 × 10', [...monthly(2026, 3, 6, 500, 'affitto'), ...series(2026, 9, 12, 500, 'affitto')], 6000, MARCH],
    ['o. always in a series: 500 × 12', series(2025, 12, 21, 500, 'affitto'), 6000],
  ])('%s (30)', (_, rows, expected, now = DECEMBER) => {
    const category = rows.at(-1)!.categoryId;
    expect(forecastOf(category, rows, now).forecast).toBeCloseTo(expected, 6);
  });

  it('proposes the rent once, and leaves the average as it was (30, 31)', () => {
    const rent = forecastOf('affitto', RENT);
    expect([rent.total, rent.monthly, proposePeriod(rent)]).toEqual([6000, 500, 'monthly']);
    expect(forecastAmount(rent, 'monthly', 12)).toBe(500);
    expect(forecastAmount(rent, 'annual', 12)).toBe(6000);
    // b: March → November, 9 × 500 on 10 months = 450. c: 9 × 500 + 3 × 550 = 6150, 512.50 a month.
    const average = (rows: Expense[]) => {
      const read = forecastOf('affitto', rows);
      return [read.total, read.monthly, proposePeriod(read)];
    };
    expect(average([row(2026, 2, 10, 'svago'), ...RENT.slice(3)])).toEqual([4500, 450, 'monthly']);
    expect(average([...RENT.slice(0, 9), ...series(2026, 9, 12, 550, 'affitto')])).toEqual([6150, 512.5, 'monthly']);
    // The same rows make the type's and the subcategory's forecast.
    const inSub = RENT.map((r) => ({ ...r, subCategoryId: 'canone' }));
    const context = { rows: inSub, now: DECEMBER };
    expect(buildVoiceForecast({ kind: 'expense', scope: 'type', expenseType: 'fixed' }, context).forecast).toBe(6000);
    expect(buildVoiceForecast({ ...voice('affitto'), scope: 'subcategory', subCategoryId: 'canone' }, context).forecast).toBe(6000);
  });

  it('expects exactly nothing from a finished series with cents', () => {
    // 0.1 + 0.2 style residues would make «Usa 10 €» out of a voice that ended.
    const rows = [...monthly(2025, 12, 7, 39.99, 'palestra'), ...finished.map((r) => ({ ...r, amount: -39.99 })), row(2026, 1, 0.01, 'svago')];
    const gym = forecastOf('palestra', rows);
    expect(gym.forecast).toBe(0);
    expect(forecastAmount(gym, 'monthly', 12)).toBeNull();
  });

  it.each([
    [100, 80, 1], [100, 120, 1], [100, 79.99, 0], [100, 120.01, 0], // 20% of 100 = 20
    [2, 3, 1], [2, 3.01, 0], // 20% of 2 is 0.40: the euro holds
  ])('a series of %d and %d by hand: %d replaced (32)', (inSeries, byHand, count) => {
    expect(replacedCount([row(2026, 8, byHand, 'affitto'), ...series(2026, 9, 12, inSeries, 'affitto')])).toBe(count);
  });

  it('skips one empty month and stops at two (33)', () => {
    const tail = series(2026, 9, 12, 500, 'affitto');
    const gapped = [...monthly(2025, 12, 6, 500, 'affitto'), row(2026, 7, 500, 'affitto'), ...tail];
    expect([replacedCount(gapped), forecastOf('affitto', gapped).forecast]).toEqual([7, 6000]);
    // June, July and August empty: 6 × 500 stay, 3000 + 6000.
    const apart = [...monthly(2025, 12, 6, 500, 'affitto'), ...tail];
    expect([replacedCount(apart), forecastOf('affitto', apart).forecast]).toEqual([0, 9000]);
  });

  it('replaces nothing once the expense is back to being written by hand (34)', () => {
    const back = [...monthly(2025, 12, 9, 500, 'affitto'), ...series(2026, 9, 2, 500, 'affitto'), row(2026, 11, 500, 'affitto')];
    expect(replacedCount(back)).toBe(0);
  });

  it('leaves out instalments, other subcategories, «fuori dal budget», fees and the start month (35)', () => {
    const hand = (extra: Partial<Expense>) => monthly(2025, 12, 9, 500, 'affitto', extra);
    const tail = RENT.slice(9);
    const instalments = monthly(2026, 9, 12, 500, 'affitto', { isInstallment: true, installmentParentId: 'rate' });
    expect(replacedCount([...hand({}), ...instalments])).toBe(0);
    expect(replacedCount([...hand({ subCategoryId: 'box' }), ...tail])).toBe(0);
    expect(replacedCount([...hand({ excludeFromBudget: true }), ...tail])).toBe(0);
    expect(replacedCount([...hand({}), ...tail.map((r) => ({ ...r, excludeFromBudget: true }))])).toBe(0);
    expect(replacedCount([...hand({ feeOfTransferId: 'giro' }), ...tail])).toBe(0);
    expect(replacedCount([...hand({ feeOfTradeId: 'ordine' }), ...tail])).toBe(0);
    // A tenth by hand in September: October and November have none, so nine go and that one stays, 500 + 6000.
    const twice = [...RENT, row(2026, 9, 500, 'affitto')];
    expect([replacedCount(twice), forecastOf('affitto', twice).forecast]).toEqual([9, 6500]);
  });

  /** The rows in 40 other orders, from a fixed pseudo-random sequence: a failure repeats. */
  function shuffles(rows: Expense[]): Expense[][] {
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 40 }, () => rows.map((r) => ({ r, at: next() })).sort((a, b) => a.at - b.at).map(({ r }) => r));
  }

  it('does not depend on the order of the rows (36, 46)', () => {
    // Ids by hand, «name-month», the history's months from 01 (December 2025) to 12 (November 2026).
    const named = (name: string, list: Expense[]) => list.map((r, i) => ({ ...r, id: `${name}-${String(i + 1).padStart(2, '0')}` }));
    const months = (name: string, list: number[]) => list.map((m) => `${name}-${String(m).padStart(2, '0')}`);
    const rows = [
      ...named('mano120', monthly(2025, 12, 12, 120, 'abbonamenti')),
      ...named('mano110', monthly(2025, 12, 11, 110, 'abbonamenti')),
      { ...row(2026, 4, 120, 'abbonamenti'), id: 'zeta-aprile' },
      ...named('b', series(2026, 11, 12, 120, 'abbonamenti', 'b')),
      ...named('a', series(2027, 3, 10, 118, 'abbonamenti', 'a')),
      ...named('c', [yearly(2027, 4, 120, 'abbonamenti', 'c')]),
      ...named('d', [yearly(2027, 4, 120, 'abbonamenti', 'd')]),
      // The last two rows are of the same day: the higher id is the last, and it closes the series.
      ...named('e', [...series(2026, 7, 5, 40, 'abbonamenti', 'e'), row(2026, 11, 40, 'abbonamenti', { isRecurring: true, recurringParentId: 'e', recurringFrequency: 'monthly', seriesEndConfirmedOn: '2026-11-10' })]),
    ];
    // Latest start first. April 2027: c and d (by series id) take the two 120 of April 2026, in the order of their ids.
    // March 2027: a, 118, takes the 120 of every month (gap 2 against 8), in April the 110 left. November 2026: b finds no
    // row by hand left in its month (k = 0) and takes the other 110, April being skipped. e has nothing near 40.
    const expected = [
      ['c-01', ['mano120-05']],
      ['d-01', ['zeta-aprile']],
      ['a-01', [...months('mano120', [1, 2, 3, 4]), 'mano110-05', ...months('mano120', [6, 7, 8, 9, 10, 11, 12])]],
      ['b-01', months('mano110', [1, 2, 3, 4, 6, 7, 8, 9, 10, 11])],
    ];
    for (const list of [rows, ...shuffles(rows)]) {
      expect(replacedBySeries(list, DECEMBER).map((r) => [r.first.id, r.rows.map(({ row: { id } }) => id)])).toEqual(expected);
      // Nothing ordinary is left. B = (11 × 120 + 110) / 12 × 2 = 238.33; in the calendar 120 + 120 + 10 × 118 + 12 × 120 = 2860.
      expect(forecastOf('abbonamenti', list).forecast).toBeCloseTo(3098.3333, 3);
    }
  });

  it('proposes the same «Usa» in any order, half a step included (Codex review, B1)', () => {
    // 40 by hand for 12 months, then a series from March: 7 × 34 + 2 × 33.96 + 34.08 = 340. B = 480 / 12 × 2 = 80.
    // 420 / 12 = 35 → 40. Added up in calendar order the floats make 419.99999999999994, which rounded to 30.
    const amounts = [34, 34, 34, 34, 34, 34, 34, 33.96, 33.96, 34.08];
    const rows = [
      ...monthly(2025, 12, 12, 40, 'abbonamenti'),
      ...series(2027, 3, 10, 34, 'abbonamenti').map((r, i) => ({ ...r, amount: -amounts[i] })),
    ];
    for (const list of [rows, [...rows].reverse(), ...shuffles(rows)]) {
      const used = forecastOf('abbonamenti', list);
      expect([used.ordinaryAhead, used.seriesAhead, used.forecast, forecastAmount(used, 'monthly', 12)]).toEqual([80, 340, 420, 40]);
    }
  });

  it('takes the closest amount, then the latest day, then the lowest id (46)', () => {
    const tail = series(2026, 9, 12, 100, 'affitto');
    const august = (id: string, amount: number, date: number) => row(2026, 8, amount, 'affitto', { id, date: new Date(2026, 7, date, 12) });
    const chosen = (rows: Expense[]) => replacedBySeries([...rows, ...tail], DECEMBER)[0].rows.map(({ row: { id } }) => id);
    expect(chosen([august('a', 90, 20), august('b', 95, 5)])).toEqual(['b']);
    expect(chosen([august('a', 95, 5), august('b', 105, 20)])).toEqual(['b']);
    expect(chosen([august('b', 100, 5), august('a', 100, 5)])).toEqual(['a']);
    // A yearly series prefers the row a year before to a later one 11 months before; 10 months is too near.
    const before = (id: string, month: number) => row(2026, month, 100, 'affitto', { id });
    const forYearly = (rows: Expense[]) => replacedBySeries([...rows, yearly(2027, 8, 100, 'affitto')], DECEMBER).flatMap((r) => r.rows.map(({ row: { id } }) => id));
    expect(forYearly([before('a', 9), before('b', 8), before('c', 7)])).toEqual(['b']);
    // August 2027: 11 and 13 months before are in, 10 and 14 are out.
    expect([10, 9, 7, 6].map((month) => forYearly([before(`m${month}`, month)]).length)).toEqual([0, 1, 1, 0]);
  });

  it('gives the plan its margin back (37)', () => {
    const rows = [
      ...RENT,
      ...monthly(2025, 12, 12, 600, 'spesa'), ...monthly(2025, 12, 12, 300, 'ristoranti'), ...monthly(2025, 12, 12, 250, 'viaggi'),
    ];
    const items = [item('spesa', 600), item('ristoranti', 300), item('viaggi', 3000, 'annual')];
    // 7200 + 3600 + 3000 + 6000 = 19800 of 21000. Before the fix, 24300: 3300 over, and «Adatta» cut for nothing.
    const { plan } = planFor({ rows, now: DECEMBER }, items, 9000, undefined, 30000);
    expect([plan.expected, plan.limit, plan.over]).toEqual([19800, 21000, -1200]);
    expect(describePlanVerdict(plan)).toMatchObject({ tone: 'neutral', canFit: false });
  });

  it('keeps a second subscription still written by hand in the month the series starts (42)', () => {
    // One a month goes on: 1440 + 1440.
    const both = [...monthly(2025, 12, 12, 120, 'abbonamenti'), ...series(2026, 11, 12, 120, 'abbonamenti')];
    const used = forecastOf('abbonamenti', both);
    expect([replacedCount(both), used.forecast, forecastAmount(used, 'monthly', 12)]).toEqual([0, 2880, 240]);
    // The same with a series that starts this very month, December still open.
    const now = [...monthly(2025, 12, 13, 120, 'abbonamenti'), ...series(2026, 12, 12, 120, 'abbonamenti')];
    expect([replacedCount(now), forecastOf('abbonamenti', now).forecast]).toEqual([0, 2880]);
  });

  it('drops a duplicate of the start month once the next month closes (43)', () => {
    const rows = [...monthly(2026, 1, 11, 120, 'abbonamenti'), ...series(2026, 11, 12, 120, 'abbonamenti')];
    expect([forecastOf('abbonamenti', rows).months, replacedCount(rows)]).toEqual([11, 0]);
    // December closed without one by hand: January → October go, November's duplicate stays, 1440 + 120.
    expect([replacedCount(rows, JANUARY), forecastOf('abbonamenti', rows, JANUARY).forecast]).toEqual([10, 1560]);
  });

  it('gives a row to one series only (44)', () => {
    const rows = [old, ...monthly(2026, 4, 8, 120, 'abbonamenti'), ...series(2027, 3, 12, 120, 'abbonamenti'), yearly(2027, 4, 120, 'abbonamenti')];
    const used = forecastOf('abbonamenti', rows);
    // The yearly one, the latest to start, takes April; the monthly one the other seven.
    expect(used.replaced.map((r) => r.rows.length)).toEqual([1, 7]);
    // 7 × 120 / 12 × 2 months before March = 140; 1200 + 120 in the calendar.
    expect([used.ordinaryAhead, used.seriesAhead, used.forecast]).toEqual([140, 1320, 1460]);
  });

  it('reads a row set aside in the month it weighs on (45)', () => {
    const setAside = row(2027, 6, 240, 'casa', { spendingMonth: '2027-02' });
    const rows = [row(2026, 3, 10, 'svago'), setAside, ...series(2027, 8, 12, 240, 'casa'), row(2027, 5, 50, 'casa')];
    const house = forecastOf('casa', rows, MARCH);
    // 240 / 12 × 5 months, March → July = 100.
    expect(house).toMatchObject({
      total: 240, monthly: 20, spentInClosedMonths: 240, ordinaryMonthly: 0, ordinaryAhead: 100, singlesAhead: 50, promised: 50, seriesAhead: 1200, forecast: 1540,
    });
    expect(forecastAmount(house, 'annual', 10)).toBe(1550);
    expect(addPromisedAmount(house, 'annual', 10, null)).toBe(1600); // 240 + 100 + 50 + 1200 = 1590, to the 50
    // Its day is June's, its month is February: the note names the month.
    expect(noteOf(rows, 'casa', MARCH)![1]).toBe('Febbraio 2027, 240 €. Nella previsione conta fino a luglio 2027. Resta nella media.');
  });

  it('counts how many go on by hand, not which (48, 49)', () => {
    const by = series(2026, 11, 12, 120, 'abbonamenti');
    // An occasional second one in October: it goes, twelve stay.
    const occasional = [...monthly(2025, 12, 12, 120, 'abbonamenti'), row(2026, 10, 120, 'abbonamenti'), ...by];
    const once = forecastOf('abbonamenti', occasional);
    expect([replacedCount(occasional), once.forecast, forecastAmount(once, 'monthly', 12)]).toEqual([1, 2880, 240]);
    // Two alike, one of which became the series: eleven go. Untouched it would be 2760 + 1440 = 4200.
    const alike = [...monthly(2025, 12, 12, 120, 'abbonamenti'), ...monthly(2025, 12, 11, 120, 'abbonamenti'), ...by];
    expect([replacedCount(alike), forecastOf('abbonamenti', alike).forecast]).toEqual([11, 2880]);
  });

  it('says which rows left the forecast (38)', () => {
    expect(noteOf(RENT, 'affitto')).toEqual([
      '9 voci a mano ora sono in serie: contate una volta',
      'Da dicembre 2025 ad agosto 2026, 500 € al mese. Restano nella media, non nella previsione.',
    ]);
    const renewal = row(2026, 10, 60, 'abbonamenti', { date: new Date(2026, 9, 3, 12) });
    expect(noteOf([old, renewal, yearly(2027, 10, 60, 'abbonamenti')], 'abbonamenti')).toEqual([
      '1 voce a mano ora è in serie: contata una volta',
      '3 ottobre 2026, 60 €. Resta nella media, non nella previsione.',
    ]);
    expect(noteOf([...monthly(2025, 12, 7, 40, 'palestra'), ...finished], 'palestra')![0]).toBe('7 voci a mano di una serie finita: fuori dalla previsione');
    expect(noteOf([old], 'affitto')).toBeNull();
    // The amber note of a budget too low stays beside it, and «in calendario» says nothing: 500 a month is the average.
    const rent = forecastOf('affitto', RENT);
    expect(plain(describeVoiceNote(rent, 12, null, item('affitto', 400))!.text)).toBe('In calendario 500 € al mese: il budget è più basso.');
    expect(describeVoiceNote(rent, 12, 'monthly')).toBeNull();
  });

  it('says until when they still count, and how many when a month is missing (47)', () => {
    const later = [...monthly(2025, 12, 12, 500, 'affitto'), ...series(2027, 3, 12, 500, 'affitto')];
    expect(noteOf(later, 'affitto')).toEqual([
      '12 voci a mano ora sono in serie: contate una volta',
      'Da dicembre 2025 a novembre 2026, 500 € al mese. Nella previsione contano fino a febbraio 2027. Restano nella media.',
    ]);
    expect(describeVoiceNote(forecastOf('affitto', later), 12, 'monthly')).toBeNull();
    const gapped = [...monthly(2025, 12, 6, 500, 'affitto'), row(2026, 7, 500, 'affitto'), ...RENT.slice(9)];
    expect(noteOf(gapped, 'affitto')![1]).toContain('7 voci da dicembre 2025 a luglio 2026, 500 € ciascuna.');
  });

  it('names each series when there are more, and gives the range of the amounts', () => {
    const rows = [
      ...monthly(2025, 12, 5, 13, 'abbonamenti'), ...monthly(2026, 5, 4, 14, 'abbonamenti'), ...series(2026, 9, 12, 14, 'abbonamenti', 'uno').map((r) => ({ ...r, notes: 'Musica' })),
      ...monthly(2025, 12, 11, 30, 'abbonamenti'), ...series(2026, 11, 12, 30, 'abbonamenti', 'due').map((r) => ({ ...r, notes: 'Film' })),
    ];
    expect(noteOf(rows, 'abbonamenti')![1]).toBe(
      'Film: da dicembre 2025 a ottobre 2026, 30 € al mese. Musica: da dicembre 2025 ad agosto 2026, tra 13 e 14 € al mese. Restano nella media, non nella previsione.',
    );
  });

  it('names a row without a certain day by its month', () => {
    const someday = row(2026, 10, 60, 'abbonamenti', { type: 'variable', date: new Date(2026, 9, 31, 12), expectedFrom: '2026-10-01' });
    expect(noteOf([old, someday, yearly(2027, 10, 60, 'abbonamenti')], 'abbonamenti')![1]).toMatch(/^Ottobre 2026, 60 €\./);
  });
});

// ─── § 10.5 The saved plan ────────────────────────────────────────────────────

describe('upsertYearPlan', () => {
  const old = { income: 30000, incomeSource: 'manual', savingsMode: 'amount', savingsValue: 5000, savedAt: new Date(2025, 11, 1) } as const;
  const draft = { income: 36000, incomeSource: 'history', savingsMode: 'amount', savingsValue: 9000 } as const;

  it('adds the year and leaves the others as they were (21)', () => {
    const plans = upsertYearPlan({ '2026': old }, 2027, draft, DECEMBER);
    expect(plans['2026']).toEqual(old);
    expect(plans['2027']).toEqual({ ...draft, savedAt: DECEMBER, incomeProposedAt: DECEMBER });
  });

  it('drops the year when the savings is empty (22a)', () => {
    const existing = upsertYearPlan({ '2026': old }, 2027, draft, DECEMBER);
    expect(upsertYearPlan(existing, 2027, { ...draft, savingsValue: null }, MARCH)).toEqual({ '2026': old });
  });

  it('does not re-date the proposal when only a budget is saved (22b)', () => {
    const existing = upsertYearPlan(undefined, 2027, draft, DECEMBER);
    const plan = upsertYearPlan(existing, 2027, draft, MARCH)['2027'];
    expect([plan.incomeProposedAt, plan.savedAt]).toEqual([DECEMBER, MARCH]);
    expect(upsertYearPlan(existing, 2027, { ...draft, incomeProposedAt: MARCH }, MARCH)['2027'].incomeProposedAt).toBe(MARCH);
  });
});
