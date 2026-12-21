/**
 * The yearly budget plan (doc/pianificazione-budget/README.md § 5), on the reference values of
 * § 10.1–10.4, worked out by hand there. Figures are invented and round (WORKFLOW.md rule 7).
 */
import { describe, expect, it } from 'vitest';

import type { BudgetItem, BudgetPeriod } from '@/types/budget';
import type { Expense, ExpenseCategory, ExpenseType } from '@/types/expenses';
import {
  buildPlanCategories,
  buildVoiceForecast,
  changeItemPeriod,
  computeBudgetPlan,
  coveredMonths,
  fitVariableBudgets,
  incomeOfYear,
  isValidSavings,
  outsideBudget,
  planYear,
  proposeIncome,
  proposePeriod,
  remainingMonths,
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
    forecast: { ...forecastOf(id, []), spentToDate },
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
