# REN9 — Model portfolios rebalanced once a year

```
Categoria: Critico (proposed, D-REN43)
Motivo: computeBenchmarkReturns applies the target weights every month. Every model figure,
        the ranking and «Tu − modello» read this one series.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: REN9.1–3 and the variants by hand, Vitest, comparison on public Yahoo prices.
```

2026-12-24 · Base `2e2338d` · [Phase 0](tasks.md#ren9--annual-model-rebalancing) · No prerequisites.
[D-REN2](README.md) and the proposed [D-REN43, D-REN48–50](README.md#34-ren12a-ren9-and-ren3a-proposals) apply.
Awaiting Codex's critique and Giorgio's approval. Implementation needs separate authorization.

## 1. Outcome and scope (AFU)

The page already says the models are rebalanced annually. The calculation resets them every month.
After REN9 the figures do what the text says: weights drift during the year and return to target after the December close.

Excluded: the EUR conversion, different end months in one ranking and the common window (REN8), new models,
transaction costs and taxes on the rebalance. The on-screen text does not change.

## 2. Calculation (ATE)

A pure module `lib/utils/benchmarkSeries.ts` receives, per component, its weight and its adjusted
closes by month, and returns the monthly return series or a typed reason for its absence.

1. **Anchor**: the first month in which every component has a price. Each component starts at its target weight.
2. **Drift**: component value = value after the last reset × price(t) / price(last reset). Model value V(t) = Σ of the components.
3. **Monthly return**: V(t) / V(t − 1) − 1. The first return is the month after the anchor.
4. **Reset**: after the December return is recorded, each component becomes target × V(December). January is the first month on the new weights.
5. **Selection comes last**: the page's window filters the finished series. It never restarts the weights (REN9.3).

If the anchor is itself a December, the reset changes nothing. From the first December onward the series
does not depend on the anchor, so the choice only affects the months before it (D-REN48).
Validate at the boundary that the weights are positive and sum to 1 within 1e−9.

### Prices

- Use `adjclose`. Fall back to `close` only for the running month, where the two coincide. In an older month
  a raw close inside an adjusted series would create a false return, so treat it as missing.
- Derive the month in the exchange time zone reported by Yahoo, never from the host's local clock.
- Two quotes in the same month: the latest wins. The running month stays a partial month, as today.

### Missing data (D-REN49)

All components or no series. A failed fetch or an internal gap in one component produces no figure.
Today weights totalling at least 0.95 are accepted without normalization, and a failed fetch can store
an **empty series for seven days**. After REN9:

- nothing incomplete is written to `benchmark-cache`;
- if a complete series of the current version exists, even if expired, serve it with its original date;
- otherwise answer 503. The model shows «—», and the portfolio and other models are unaffected.

### Precision and cache (D-REN50)

- `buildIndexedSeries` rounds the index to two decimals before annualization and ranking. Return the
  full value. Displays already format it. This also affects the portfolio line of «Crescita di 100»,
  whose displayed value can change only in its last digit.
- Add `mathVersion` to `benchmark-cache/{id}`. A document without it, or with another value, is a miss.
  The client entry is not persisted, so it needs no migration. The deploy starts a new page session.

Files: `benchmarkSeries.ts` (new), `app/api/benchmarks/returns/route.ts`, `benchmarkPeriodReturn.ts`, the
comments that describe the monthly formula.

## 3. Acceptance cases

A synthetic 50/50 model, total 100, second leg always flat.

| Case | Data | Expected |
| --- | --- | --- |
| REN9.1 | First leg +20% in June, −10% in July | 50 → 60 → 54, 54 + 50 = **104**. Monthly reset gives 104.5 |
| REN9.2 | +20% in June, −10% in January | December 110 → 55 / 55, then 49.5 + 55 = **104.5**. No reset gives 104 |
| REN9.3 | July alone in case 1 | 104 / 110 − 1 = **−5.45%**. Restarted weights give −5% |
| B1 large drift | +100% in July, −50% in January | 150 → 75 / 75 → 37.5 + 75 = 112.5, January **−25%**. No reset gives −33.33% |
| B2 December move | +20% in December, −10% in January | December +10% on the old weights, January **−5%** on the new ones |
| B3 late component | Second leg starts in May | Anchor May, first return June |
| B4 gap | Second leg has no price in August | No series, nothing cached |
| B5 failed fetch | One component fails, expired valid copy present | The old copy with its date. Without a copy, 503 |
| B6 old cache | Unversioned document one hour old | Recomputed |
| B7 precision | One month of +0.004% | Index 100.004, not 100.00 |
| B8 time zone | Quote at 1 July 00:00 New York, host in Los Angeles | July, not June |
| B9 single component | ACWI | Identical to the previous series |

## 4. Expected effect on real prices

Public Yahoo adjusted prices read on 24 December 2026, USD, annualized to November 2026, monthly → annual reset.
All ten ETFs were complete, with no gaps. These are a plausibility check, not acceptance values.

| Model | 12 months | 36 months | 60 months | From first common month |
| --- | --- | --- | --- | --- |
| 60/40 | 5.10 → 5.01 | 12.03 → 12.11 | 5.95 → 5.99 | 6.26 → 6.33 |
| All Weather | 2.19 → 2.02 | 9.23 → 9.46 | 2.22 → 2.61 | 6.15 → 6.44 |
| 90/10 | 7.79 → 7.73 | 17.04 → 17.07 | 10.59 → 10.61 | 10.12 → 10.18 |
| Golden Butterfly | 1.68 → 1.72 | 12.22 → 12.62 | 6.05 → 6.29 | 7.59 → 7.66 |
| Permanent | −1.93 → −2.06 | 11.10 → 11.59 | 5.00 → 5.38 | 6.90 → 7.05 |
| ACWI | unchanged | unchanged | unchanged | unchanged |

The largest shift is about half a point a year.

## 5. Questions for the critique

1. Is the reset placed correctly between the December return and the January return?
2. Can the running partial month, or a December still in progress, trigger an early reset?
3. Is any reader of `buildIndexedSeries` relying on the two-decimal value?

## 6. Gates

Failing regressions first. `tsc`, ESLint, Vitest, then compare the implementation with § 4 on fresh public
prices. Codex reviews the diff. On the Mac: open the Benchmark tile and check that every model has a figure.
