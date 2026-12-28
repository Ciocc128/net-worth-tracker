# Budget: configurazione, cron, «Fuori dal budget», email

> **When to open this guide** — you are editing the budget CONFIGURATION or its readers outside the page:
> `budgets/{userId}` (`lib/services/budgetService.ts`), `components/cashflow/budget/*` (the window «Piano dei budget»),
> `lib/utils/{budgetPlan,budgetUtils,budgetSummary,budgetNarrative,budgetDraft,budgetPlanDraft,budgetPlanNarrative,budgetHistory}.ts`, the cron's `budget-history`
> phase, the weekly budget email. **There is no Budget tab since CF10 (2026-12-16, D-CF1)**: the ceiling and the
> budgets are read and edited in Cashflow › Tracciamento (the verdict, the Andamento's ceiling, the mosaic «Spese e
> budget per categoria»), doc/guide/cashflow-tracciamento.md; the design in doc/cashflow-revisione/README.md.

## Files

- Config `lib/services/budgetService.ts` (`getBudgetConfig`, `saveBudgetConfig`), collection `budgets/{userId}`; the window
  `components/cashflow/budget/BudgetPlanDialog.tsx` (+ its `Plan*` parts, `BudgetVoiceList`, `BudgetDeleteButton`, `BudgetTrack` and `budgetProgressStyle.ts`,
  which Centri di costo's Costo tile reads too); pure `lib/utils/{budgetPlan,budgetUtils,budgetSummary,budgetNarrative,budgetDraft,budgetPlanDraft,budgetPlanNarrative,budgetHistory}.ts`;
  `lib/server/budgetHistoryService.ts` (cron phase 8), collection `budgetHistory/{userId}/months/{YYYY-MM}`;
  `lib/server/weeklyBudgetEmailService.ts`, `lib/server/monthlyEmailService.ts` (`evaluateBudgetAlerts`).
- Specs: `e2e/cashflow.budget{,.mobile}.spec.ts` (base account: the pencil, `?tab=budget` → Tracciamento) and
  `e2e/cashflow.piano{,.mobile}.spec.ts` (projects `piano` and `piano-mobile`, account of `scripts/seedPianoE2E.mts`, clock at
  20/12/2026; `-- marzo` and `-- vuoto` seed the other two states for a look).
- **Suites to run after a change here**: `budgetPlan`, `budgetPlanDraft`, `budgetService`, `budgetUtils`, `budgetSummary`, `budgetNarrative`, `budgetDraft`, `budgetHistory`,
  `expenseWindows`, `trackingBudget`, `budgetMosaic`, `weeklyBudgetEmailService`, `monthlyEmailService`.

## Rules that stay

- **`?tab=budget` is an alias of Tracciamento** (`CASHFLOW_TAB_ALIASES` in `app/dashboard/cashflow/page.tsx`): an old
  bookmark lands on Tracciamento and the URL is rewritten to `tab=tracking`. Impostazioni › Cashflow's «Si regola
  altrove» line says «Piano dei budget · Cashflow › Tracciamento».
- **Opt-in**: `reconcileBudgetItems` only refreshes denormalized names and drops orphans, never auto-creates.
  `BudgetItem` fields are all required, fixtures included: `amount`, `period`, `kind`, `order`.
- **Period semantics** (`getPeriodActual`): monthly = the month's spend, annual = year-to-date; the **overall** budget (the ceiling) is a cap on ALL
  the month's spending, not the sum of the category budgets (D-CF3).
- **ONE window, «Piano dei budget · {year}»** (PB2, D-PB1–D-PB24; `BudgetPlanDialog`; it replaces «Tetto e budget»):
  opened by the mosaic's pencil («Modifica il piano dei budget»). Three steps: income − savings = what one can spend
  (`PlanLedger`), the ceiling with the bar and the verdict (`PlanBarChart`, `describePlanVerdict`), every spending category
  beside its average and its forecast (`BudgetVoiceList`); «Obiettivi di entrata» and «Avvisi soglia» are closed rows.
  The component holds no arithmetic: figures from `budgetPlan.ts`, the draft from `budgetPlanDraft.ts`, words from
  `budgetPlanNarrative.ts` and `budgetNarrative.ts`.
- **When to plan, and the gap in words** (PB4, 2026-12-28, doc/pianificazione-budget/README.md § 11.5). In December without a
  plan for the year the opening advises January; in January a plan saved before the year shows a box
  (`describeJanuaryReview`), and an account with a ceiling or a budget and no plan gets a row in «Da controllare»
  (`selectPlanReminder`, `lib/utils/budgetPlanReminder.ts`: a module apart, so that the page does not load `budgetPlan.ts`).
  A budget away from the forecast says so under its field (`describeForecastGap`: nothing within 60 € a year for a monthly
  one, 25 for an annual one, or below what is committed, which the amber note says). There is no «vs previsione» column.
- **The draft is born from the saved document, so the window opens only once it is read**: the pencil is disabled until
  the `budget-config` query has answered, in EVERY period (`editReady`): a draft born empty would erase the document.
  `saveBudgetWindow` awaits the write and rejects on failure; the window closes on success and otherwise stays open with
  its draft (D-PB24). It passes `yearPlans` back whole.
- **An empty field is «no budget», an unreadable one is an error**: `itemsOf` keeps the last amount behind an unreadable
  text; «Salva» stays on, writes nothing, and goes to the field (VI1; before, it was off without saying why). «Adatta» and «Riparti dalle previsioni» can be undone until something else is written.
- **Layout follows the window's width**, not the viewport's: table from 880px, cards below, the sticky strip and one
  button below 640px. On a phone the opening sentence is in the body, so that it scrolls away.
- **The yearly plan's figures** (PB1, 2026-12-22, doc/pianificazione-budget/README.md § 5; `lib/utils/budgetPlan.ts`). The planned year is the next one from December on; the averages are on the 12 CLOSED
  months before today's, from the account's first row on; a forecast is what is spent in the planned year, plus the
  ordinary monthly spending times the months left, plus the series in the calendar (an open recurring series continues
  past its last row, instalments never). **Single expenses dated in the months left** (IM3, 2026-12-25,
  doc/impegni-da-pagare/README.md § 5.6) are not added to the history: the forecast takes the larger of the two
  (`singlesAhead`), «Aggiungili» adds them on request (`addPromisedAmount`), and no figure goes below what is already spent
  or in the calendar, series included (D-IM18; `committedTotal`, compared in cents before dividing by the months: «Usa», `expectedSpending`, the floor of «Adatta», the amber note). Only CATEGORY budgets enter the account of the plan. The rows are real rows
  (`planWindow`), never the monthly totals. The plan is saved in `budgets/{uid}.yearPlans['YYYY']`: the document is
  REPLACED, so every writer of `saveBudgetConfig` passes back the plans it does not change; no savings = no plan
  (`upsertYearPlan`).
- **An expense that became a series is counted once** (PB3, 2026-12-28, doc/pianificazione-budget/README.md § 11): `replacedBySeries`, run once
  per reader, finds the history's rows written by hand that a recurring series now stands for (same category and subcategory, within 20% or
  1 €, one a month going back from the start, one row to one series at most, in ONE order from the latest start; instalments never). They
  leave `ordinaryMonthly` but stay in `total` and in the average. **Read `ordinaryAhead` for the months left, never `ordinaryMonthly × remaining`**:
  it also holds the months before a series that starts later on. The note is `describeReplaced`, a closed line under the row's own note: a rule
  that takes money out of a forecast must show what it took.
- **ONE month-end estimate** (CF1, D-CF4, D-CF23): `projectMonthEnd` in `lib/utils/spendingProjection.ts` — fixed and
  debt rows booked count once, the variable pace runs on the days left, the scheduled rows are added. The weekly
  email's per-item forecast keeps `buildSpendingForecast` with `resolveItemPace` (a fixed item never follows the pace;
  every server caller passes the categories).
- **The crossing day is a fact of the EXPENSE DATES** (`findCrossingDay`, `projectCrossingDay`): the first Italian day the
  running total goes past the limit; a scheduled row can put it in the future, a backdated row moves it. The
  Tracciamento verdict's «Il tetto è superato dal 12» reads it (CF4).
- **Thresholds are facts of what is BOOKED** (`evaluateBudgetAlerts`, the monthly email): `BudgetAlert.spent` is the
  spend up to today against its own calendar; forecast-only alerts are flagged `thresholdCrossed: false`.
- **«Speso» is the booked part, «in calendario» its own clause** (DESIGN.md → The Scheduled-Is-Not-Spent Rule):
  `CeilingSummary.spent` includes the scheduled rows for ratios and `remaining`, but no sentence prints it as spending.
- **The ceiling is historicised by the cron** (D-CF25): the `budget-history` phase of `/api/cron/monthly-snapshot`
  (`captureBudgetHistory`) merges every `budgets/{uid}` into `budgetHistory/{uid}/months/{YYYY-MM}` every day, so a
  month's record is its LAST captured configuration. The client never writes it (rule `allow write: if false`) and,
  since CF10, no client reads it: the capture is kept for a later reader.
- **A row «Fuori dal budget» counts in no budget figure and in every other figure** (owner, 2026-10-17;
  `Expense.excludeFromBudget`, the form's checkbox for spending types, every occurrence of a series or an instalment plan
  carrying it): ONE gate, `countsTowardBudget` (`budgetUtils.ts`; a transfer fails it too) — the ceiling, the
  per-category and annual items, the verdict and the mosaic of Tracciamento, `splitMonthlyTotalExpenses`, the crossing
  day, the weekly email's overspend list and `evaluateBudgetAlerts`. Tracciamento's totals, Analisi, Panoramica, Storico
  and FIRE keep the row (the refund compensates it). The feed and the table print a «fuori budget» chip; the words are
  `EXPENSE_BUDGET_EXCLUSION_*` in `dialogNarrative.ts`. Pinned by `__tests__/budgetUtils.test.ts`.
- **A row set aside** (`spendingMonth`, IM6, doc/impegni-da-pagare § 9.4) weighs on the ceiling, on the annual budget and on
  «Piano dei budget» of the month it was decided in; a MONTHLY category budget never holds it (its cell is «Accantonati»).
  The weekly email reads to the end of the month plus the rows set aside in the year, and sends nothing if a read fails.
- **GOTCHA**: never reconcile items against `categories` while `categories.length === 0` (they load async) — every
  category budget is dropped as an orphan and a later edit can persist the empty set.

## Per-page blind spots

- **A fee follows its row's ceiling** (IM6, 2026-12-27; until then it stayed in the budget): `excludeFromBudget` and
  `spendingMonth` are written on the fee at every save and postponement of its row, so a flag put by hand on the fee alone
  goes at the next save. A transfer's fee keeps its own. The CSV import writes neither.
- **The ceiling history starts with the first cron run after the deploy** and nothing reads it since CF10.
- **`BudgetPlanDialog` is the one place to create and edit** a budget: no inline editing in the mosaic.
