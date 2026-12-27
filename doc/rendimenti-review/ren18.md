# REN18 — Historical ECB deposit rate

```
Categoria: Critico e diffuso
Motivo: the rate enters Sharpe, Sortino and the verdict. Today `resolveRiskFreeRate` hands one number to the page, the PDF, the email
        and Allocazione, and `ecbRatesService` turns a missing rate into 0. New stored data, no history of the user is rewritten.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: the cases of § 5 by hand, Vitest in Europe/Rome and UTC, emulator rules suite, comparison with the live ECB series.
```

**Review of the diff, changed on 2026-12-27** (Giorgio, after the code): a fresh Claude thread reviews REN18, not Codex. No screen reads
the rate yet. Codex looks at the rate calculation (`lib/utils/depositRate.ts`) together with the diff of REN19, where the figures change.

2026-12-26, revised the same day after Codex's critique (§ 9) · [Phase 4](tasks.md#ren18--historical-ecb-deposit-rate) · After REN11 (merged). [D-REN16 and D-REN28](README.md#3-decisions) apply.
**[D-REN84–90](README.md#39-ren18-decisions) are taken**: Giorgio approved them and the cases on 2026-12-26. The code starts on his go.

## 1. Outcome and scope (AFU)

Sharpe and Sortino compare the portfolio with money that takes no risk. Today that comparison uses **one** rate for the whole
history: the 10-year AAA yield of the last few days, or the number typed in Impostazioni. A month of 2021, when deposits
paid −0.5%, is judged with the yield of today.

REN18 prepares the right comparison: for each month, the rate the ECB paid on deposits **in that month**. A personal fixed rate
stays possible. It is separate from the one Allocazione uses.

**Nothing changes on screen with REN18 alone.** It ships the data, the calculation and their tests. REN19 changes the formula of the two
ratios and switches the rate on in the same release (D-REN84). Two half changes would move the same figure twice.

Included: source, storage, validation, monthly rate, window rate, separate setting, cache token, contract for REN19.
Excluded: the formulas of Sharpe and Sortino, observation floors, verdict thresholds (REN19), rolling windows (REN4), FIRE and Monte Carlo.

| # | Use case | Result |
| --- | --- | --- |
| U1 | No fixed rate | Every month gets its own ECB rate |
| U2 | A fixed rate, 0 included | Every month gets that rate, even if the ECB cannot be reached |
| U3 | The fixed rate is cleared | Back to the ECB rate. Allocazione never notices |
| U4 | A month has no rate | Its hurdle is missing, never 0. The ratios that need it are absent, with the reason. TWR stays |
| U5 | The ECB does not answer for some days | The last rate is carried for up to 31 days, then U4 |

## 2. What was found

Checked on 26 December 2026 on the public sources and on the code at `1bf3f0f`.

- **The series is available directly from the ECB, without a key**: `FM/D.U2.EUR.4F.KR.DFR.LEV`, one value per calendar day, weekends included.
  From 1 January 1999 to today: 10,222 days, **no day missing**. FRED's ECBDFR has the same value on all of its 10,219 days and stops three days earlier.
- The ECB API already feeds `market-anchors` and `hicp-italy` every night. FRED needs `FRED_API_KEY`: without it the current refresh skips
  with a warning. Whether production has the key was not checked, and with this proposal it no longer matters.
- `buildMonthlyRatesFromFred` starts from 0 and carries forward without limit. A series that starts late, a hole and a real zero look the same (audit B8).
- **No page reads the result.** `/api/benchmarks/ecb-rates` and `queryKeys.benchmarks.ecbRates` have no caller.
- The refresh waits seven days. After a decision of the ECB the last month could keep the old rate for a week.

## 3. Data (ATE)

### 3.1 Source and document (D-REN85)

`GET https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?format=csvdata&detail=dataonly`: 28 KB compressed, 664 KB in memory.
The nightly phase `ecb-rates` keeps its name and calls it when the stored copy is older than 20 hours, like `market-anchors`, with a 15-second timeout.

```ts
// ecb-rate-cache/deposit-facility
interface StoredDepositRates {
  schemaVersion: 1;
  segments: { from: string; to: string; rate: number }[];  // ISO days, both included, ascending. Annual percent
  reportedThrough: string;                                  // last day PRESENT in the accepted answer, even with an empty value
  fetchedAt: string;                                        // last ACCEPTED answer
}
```

Consecutive days with the same rate form one segment: 65 today, a few KB. **A day covered by no segment was not observed.** Up to
`reportedThrough` the ECB has answered and said there is no value: a hole. After it the ECB has not answered yet: a delay. Zero and negative are ordinary values.

A new document, not a new shape of `deposit-rate`: after a rollback the previous version finds its own untouched. The old one is then unused.
Rules and backup registry already cover the whole collection: **nothing to publish by hand**.

Removed with it: the FRED reader, the route, its query key, `EcbMonthlyRate`, `EcbRatesResponse` and the mentions of `FRED_API_KEY`
(README, PRODUCT, SETUP, `doc/indice.md`, `doc/nuova-istanza`). Giorgio may delete the variable from Vercel once a rollback is no longer expected: the previous version needs it to refresh its own document.

### 3.2 Accepting an answer (D-REN86)

An answer is accepted whole or refused whole. Refused: the stored copy and its `fetchedAt` stay, the phase is `failed` in the cron log, the next night tries again.

| Check | Outcome |
| --- | --- |
| HTTP error, timeout, `KEY`, `TIME_PERIOD` or `OBS_VALUE` missing or repeated in the header, another `KEY` | Refused |
| Broken CSV: a quote left open, a row with another number of columns | Refused |
| A date that does not exist, or the same day twice | Refused |
| A value that is not entirely a number, or outside −2…15, limits included (those of `ANCHOR_LIMITS`) | Refused |
| **Calendar**: the rows are not one per day, without a jump, from 1 January 1999 to the last one | Refused: a part is missing |
| **Tail**: the last row comes before the stored `reportedThrough`, or the last day with a value is more than 31 days before today in Italy | Refused, with or without a stored copy |
| `OBS_VALUE` empty | Accepted, that day is a hole |
| A stored day changes value | Accepted: the ECB is the source |
| A stored day comes back **present but empty** | Accepted: the ECB withdrew it, and it becomes a hole |
| A day after today in Italy | That day is ignored, before the other checks |
| Rows in another order | Accepted, sorted first |

A row that is absent and a row that is present without a value are therefore never confused: the first refuses the answer, the second is information.
The log reports the changed days, the withdrawn ones and the **last observed day**, apart from the time of the download.

`parseEcbSeries` silently drops an unreadable row, and the shared `splitCsvLine` accepts an open quote. This reader needs a strict parser of its own next to them.
The other two series keep the current one.

## 4. Calculation (ATE)

Pure module `lib/utils/depositRate.ts`. Rates in annual percent on input, hurdles as decimals on output, full precision.

### 4.1 Monthly hurdle (D-REN87)

1. **Annual rate of the month**: p = mean of the daily rates over all calendar days of the month.
2. **Monthly hurdle**: h = (1 + p/100)^(1/12) − 1. Every closed month weighs the same, 28 or 31 days long.
3. **Running month**, measured up to day n of its D days: p = mean of the first n days, h = (1 + p/100)^(n/(12·D)) − 1. The caller passes n, the day of the
   valuation (D-REN8). A return of ten days is not asked to beat a whole month.
4. **Fixed rate**: p is that rate for every month, then steps 2 and 3. No ECB data is needed.

*Why the mean and not the last rate of the month*, as the dossier first proposed. The ECB changes its rate in the middle of a month: in January 2009 it went from 2% to 1% on
the 21st, and 1% for the whole month would understate it. On real data the choice is almost neutral: the largest gap is 0.053 points on one month, and
0.02 points a year over the last 1, 3 and 5 years. The mean costs nothing more and leaves no day out.

*Why the effective conversion.* «3% a year» means 3% after twelve months, for the ECB rate and for a fixed one. Strictly, the ECB pays daily on a 360-day year, which at 4% is worth 4.14%.
That difference, 0.011 points a month, is accepted. Daily mean and twelfth root together are a convention for comparison, not the interest of a real deposit.

### 4.2 Missing days (D-REN88)

| Day asked | Rate |
| --- | --- |
| Inside a segment | Observed |
| Up to `reportedThrough`, outside every segment | **Missing**, even if both sides have the same rate |
| Before 1 January 1999, or no document | Missing |
| After `reportedThrough`, at most 31 days after the last observed day | The last rate, `carried`, **only if the day `reportedThrough` itself has a value** |
| Any other later day | Missing: `hole` after an empty tail, otherwise `stale` |

An empty value in the tail stops the carry until the ECB publishes a rate again: the source has said that it does not know.
A month with one missing day has no hurdle. Its reason is `no-data`, `hole`, `stale` or `unread` (§ 6). When several apply, the first missing day decides.

*Why 31 days.* An official rate holds until the Council changes it, so a source that is late does not mean that the rate is unknown. The most the rate has moved in 31 days is 1.25
points, in November and December 2008: at most about 0.1 points on that month. When the data arrive, the month is recalculated. With no carry, one failed night would hide the ratios of every period,
because they all contain the running month.

**No substitute.** When the hurdle is missing the code never falls back to 0, to the 10-year yield, to its frozen value or to the rate of Allocazione.

### 4.3 Rate of a window (D-REN90)

`windowHurdle(months)` returns the cumulative rate, its annual equivalent, the duration it used and the coverage.

- **Limits**: the first snapshot is the opening valuation and its month stays out. The last month ends on the day of the closing valuation (D-REN8).
- **Period**: Π(1 + hᵢ) − 1 over every calendar month of the window, months without a snapshot included.
- **Duration** m: complete months plus n/D for the running one. **Annual**: Π(1 + hᵢ)^(12/m) − 1.
- One month without a hurdle leaves the window without a figure. The others are never averaged in its place.
- An empty window, or one with the opening valuation alone, has no figure. It is not 0%.

**«Does the return beat the risk-free rate?»** is answered on the two **cumulative** figures, between the same two valuations. Annualizing can then never reverse the answer. Today it could:
the code counts whole calendar months, so eleven months and ten days become twelve. With a TWR of 1.95% and a fixed 2% the hurdle is 1.8878%: the portfolio wins, while «1.95% against 2% a year» says it loses.

If both are annualized, they use **the same m**. Whether a running month counts as a whole one for the twelve-month floor of D-REN7 is decided once, for TWR and hurdle together,
where REN16 settles the annualization of partial windows. A tie is not a win: the difference must exceed 1e−9, or the twelfth root alone could decide.

This figure is a summary for reading. **It never enters Sharpe or Sortino**, which use the monthly excesses.

### 4.4 The separate setting (D-REN89)

`AssetAllocationSettings.performanceRiskFreeRate?: number`, from 0 to 100, absent = ECB rate. 0 is a valid choice. A stored value that is not a number or is out of range counts as absent.
Path: the readers in `assetAllocationService.ts` and `getSettingsAdmin` of `monthlyEmailService.ts`, both branches of `setSettings` with `'x' in settings`, the Investimenti slice of `settingsDraft.ts`,
the round-trip suites. The mapper of `dashboardOverviewService.ts` feeds no ratio and does not change.

`riskFreeRate` is not touched, moved or copied. Allocazione keeps reading it through `resolveRiskFreeEstimate` and `effectiveRiskFreeRate`, and its
automatic formula still depends on that field being present (`targetsDraft.ts`): neither is edited. **Consequence**: whoever has typed a rate today finds the
ECB rate in Rendimenti once REN19 is released, until they type one there. That is what D-REN16 and D-REN28 say, and copying the old number would keep the single rate
they set aside. The release note says so.

REN18 stores and reads the field, but no screen shows it: a field without effect would mislead. The row appears with REN19.

### 4.5 Cache token

`hurdleToken(mode, months)` is a hash of the mode and, for each measured month in order, of year and month, its hurdle at full precision or its reason, and n/D for the running one. It names the **values
used**, not the date of the download. A new day at the same rate changes nothing and costs no recalculation. A revision, a hole that gets filled or a new fixed rate changes the key. So does a revision **before** the window, when that rate was the one carried into it.
`carried` is not part of the token and is **not stored in the payload**: the page reads it from the document, so it cannot outlive the delay.
REN19 puts it in `buildCacheKey` in place of `riskFreeRate`, together with the new `CACHE_MATH_VERSION`.

## 5. Acceptance cases

Invented rates. «Last observed» is the end of the last segment. Hurdles are rounded here, tests use full precision.

### Monthly hurdle

| Case | Data | Expected |
| --- | --- | --- |
| REN18.1 | (1.01^12 − 1) × 100 = 12.68250301…% on every day | h = **1%** |
| H1 change inside the month | April: 1% on days 1–10, 4% on days 11–30 | p = (10 × 1 + 20 × 4)/30 = **3%**, h = 1.03^(1/12) − 1 = **0.246627%**. The last rate alone would give 0.327374% |
| H2 negative | −0.5% on every day | 0.995^(1/12) − 1 = **−0.041762%** |
| H3 real zero | 0% on every day | h = **0**, observed |
| REN18.2 hole | Twelve months at 2%, 10–12 March not observed | March has no hurdle (`hole`), the other eleven have **0.165158%**. No zero |
| H4 no data | No document, or December 1998 | `no-data` |
| H5 carried | 2%, last observed 20 March | March and April up to the 20th (31 days) valid and `carried` |
| H6 too old | As H5, April up to the 21st | `stale` |
| H7 running month | 2%, April up to day 10 | 1.02^(10/360) − 1 = **0.055022%** |
| H8 length | February 2024, 2024 whole at 2% | Same h as March 2024, 0.165158% |
| H9 fixed | Fixed 0 and fixed 3, no document | 0 and 0.246627% |
| H10 time zone | 2%, valuation on 1 April 00:30 in Rome, 31 March in UTC | April has one day: 1.02^(1/360) − 1 = **0.005501%** in both runtimes |
| H11 only elapsed days | April up to the 10th. 1% on days 1–10, 4% on days 11–30 | 1.01^(1/36) − 1 = **0.027644%** |
| H12 leap year | 2%, last observed 31 January 2024 | 29 February (+29) and 2 March (+31) carried, 3 March `stale` |
| H13 empty tail | 20 March 2%, 21 March present and empty, last row. Valuation on the 21st, then on the 22nd with no new answer | `hole` both times. Nothing carried |

### Window and setting

| Case | Data | Expected |
| --- | --- | --- |
| W1 | 24 months at h = 1% | Period 1.01^24 − 1 = **26.9735%**, annual **12.6825%** |
| W2 | Six months at 1% a year, six at 3% | √(1.01 × 1.03) − 1 = **1.9951%**, period and annual |
| W3 | REN18.2 | No figure, neither period nor annual |
| W4 | Three snapshots missing inside twelve months, rates complete | Twelve months counted, not nine. At a constant 2%, period and annual are 2% |
| W5 same duration | Eleven months and April up to the 10th at 2%, TWR 1.95% | Period 1.02^(11.3333/12) − 1 = **1.887847%**, m = 11.3333, annual 2%. The portfolio wins. Its TWR on the same m is 2.0659% |
| W6 half year | Six months at 2%, TWR 1.2% | Period **0.995049%**. The portfolio wins |
| W7 opening month | Valuations December to March. January 2%, February 3%, March 4%, December any | **0.740916%** |
| W8 one snapshot | No interval | No figure |
| W9 tie | Twelve months at 1% a year, TWR exactly 1% | Not a win |
| W10 missing return | Twelve hurdles, one monthly return absent | The window has its figure, the ratios do not |
| W11 only the running month | April up to the 10th, fixed 2% | Period 0.055022%, annual 2% |
| W12 carried | March at 2%, April up to the 20th, last observed 20 March | Period **0.275415%**, annual 2% |
| S1 | `riskFreeRate` 4, no fixed rate in Rendimenti | Rendimenti: ECB rate. Allocazione: 4, same split as before |
| S2 | As S1, fixed rate 1 typed, then cleared | 1%, then the ECB rate. Every other field is identical, `updatedAt` excepted |
| S3 | Stored value `"abc"`, `"0"`, null, NaN, ∞, −1 or 101. Then 0 and 100 | ECB rate. Then fixed |
| S4 | No field saved, age 40, then 3% typed for Rendimenti | Allocazione: same estimate, same state of the automatic formula, same split |
| S5 | Rendimenti rate saved, then «Salva i target», then another setting | The rate is still there after both |

### Source and cache

| Case | Event | Expected |
| --- | --- | --- |
| F1 | A day never observed, present and empty, inside the series | Hole on that day only |
| F2 | A day with the value `0`, one with `-0.1` | Observed |
| F3 | HTTP 500, timeout, a page of HTML | Copy unchanged, phase `failed` |
| F4 | The answer starts in 2019, or ends on 31 December 2019, **with and without a stored copy** | Refused, no document created |
| F5 | Value `n/a`, `2x`, −2.01, 15.01, the same day twice, 29/02/2023, a quote left open, another series | Refused, each one |
| F5b | Values −2 and 15 | Accepted |
| F6 | The ECB revises a past day from 2 to 2.5 | Accepted, one changed day in the log |
| F7 | Second run after one hour | No download |
| F8 | Rollback to the previous version, then again the new one | Each reads its own document |
| F9 | First day and last 30 days present, the rest omitted. Then only 2005–2010 omitted | Refused both times |
| F10 | A stored day at 2% comes back present and empty | Accepted, hole, one withdrawn day in the log |
| F11 | Every value empty | Refused |
| F12 | Today is the 26th, a row for the 27th | The 27th is ignored: no segment, no mean, `reportedThrough` is the 26th |
| C1 | One more day observed at the same rate, same window | **Same** token |
| C2 | Revision inside the window, then before it without effects on it | New token, then the same |
| C2b | April 1–10 carried from 31 March at 2%, which the ECB corrects to 3% | New token, although the day precedes the window |
| C3 | Fixed 0 → ECB rate at 0 | New token: the mode is part of what the page says |
| C4 | Carried day later observed at the same rate, then at another | Same token, then a new one |
| C5 | Hole filled | New token |
| C6 | ECB rate with a hole → fixed 0 → fixed cleared | Absent, valid zero, absent. The third token equals the first |
| C7 | Eleven months at 2%, April at 0%, valuation from the 10th to the 20th | April stays 0, annual from **1.940609%** to **1.884644%**: new token |

**REN18.3** (Sharpe from √11/2 to √11 with a fixed zero, TWR unchanged) needs the formula of REN19 and runs there. Here S1 and S2 hold the part about Allocazione.

### Bridge cases for REN19 and REN4

They fail if those tasks use the figure of the window instead of the monthly series. They run there. Percentage points a month.

| Case | Data | Expected |
| --- | --- | --- |
| P1 | Twelve returns of +1. Hurdles 0 six times, 1 six times | Excesses +1 and 0. Sharpe √11 = **3.3166**, although the volatility of the returns is 0. Sortino absent |
| P2a | +4 six times with hurdle 1, 0 six times with hurdle 0 | Excesses +3 and 0. Sharpe √11 = **3.3166**, Sortino absent |
| P2b | Same returns, hurdle 1 on the flat months instead | Excesses +4 and −1. Sharpe 3√11/5 = **1.9900**, Sortino 3√6 = **7.3485**. The window figure is 6.1520% in both |
| P3 | Valuations December 2024 to January 2026, rate missing in January 2025 | Window January–December: no Sharpe. Window February–January: Sharpe. Both have their TWR |

## 6. Contract for REN19

- **One resolution for all**: `resolvePerformanceSetup` turns settings and document into the monthly series. Every consumer changes in the same release:

| Consumer | Change |
| --- | --- |
| `performanceService.ts`: setup, key, periods, rolling windows | Monthly series instead of one number |
| `performanceQueries.ts`: custom range | It takes `riskFreeRate` from the setup on its own |
| `pdfDataService.ts`, `monthlyEmailService.ts` | They call `resolveRiskFreeRate` on their own |
| `performanceSummary.ts`: `computeSortinoRatio`, `summarizePerformance` | Monthly excesses. Comparison on cumulative figures |
| `types/performance.ts`, `RischioTile.tsx`, `performance/page.tsx` | The rate may be absent, with a reason and its basis |
| `usePerformanceData.ts` | Wait and «Aggiorna», below |

- **Monthly series**: year and month, hurdle or reason, origin (observed, carried, fixed), duration.
- **Matching**: excess of month i = its return − its h. The equivalent return of a gap of several months is not an observation for the ratios.
- **Partial month**: it counts for TWR and for the comparison of § 4.3. **Proposed to REN19**: it is not an observation of Sharpe and Sortino, because a proportional hurdle does not make a ten-day return as variable as a monthly one.
- **Verdict with three outcomes**: above, not above, **not comparable**. A missing hurdle never becomes 0. TWR stays visible, and the risk has no judgement without its twelve observations.
- **Basis shown** (D-REN7): the tile shows the rate on the basis of the return beside it, cumulative below a year and annual from a year, and names it.
- **Wait**: in automatic mode the page waits for the document as it waits for the anchors today, so the ratio does not print twice. With a valid fixed rate it does not wait.
- **«Aggiorna»** reads the document again too. Today it reuses the anchors the hook already holds.
- **Copy on the device**: persisted like `market-anchors` and usable when a new read fails. The 31 days run from its own last observation, so an old copy expires by itself.
  With no copy, a failed read gives `unread`: TWR and the other figures appear, and **the payload is not written to any cache**, or one device without network would erase the ratios for the others.
- **Old results**: the new `CACHE_MATH_VERSION` keeps a ratio of the single rate from being served as a new one.
- **Release condition**: before REN19 goes to production the document in Firestore has been read and has the current schema, an accepted answer and an observation of the last 31 days. A night gone by is not enough.
- **Parity**: page, custom range, PDF and email give the same rate for the same dates and base, also after «Aggiorna».
- **Texts and settings**, sketch [«oggi / proposta»](https://claude.ai/artifact/Tg6aVQRQVJQEKA9ttvFUV5): a row for Rendimenti beside the one for Allocazione, whose text no longer says «Vale anche per Sharpe e Sortino».
  The Rischio tile shows the rate of the window and, without a ratio, says why. The final wording is approved with REN19.

Expected effect, public data to November 2026. The automatic rate used today for every period is 3.30% (10-year AAA, 23 December).

| Window | Mean of the monthly rates | Annual rate the tile would show (D-REN90) |
| --- | --- | --- |
| 12 months | 2.17% | 2.17% |
| 36 months | 2.78% | 2.77% |
| 60 months | 2.27% | 2.26% |

So the ratios will tend to rise a little for whoever uses the automatic rate. It is a different yardstick, not a better portfolio.

## 7. Files and gates

`lib/utils/depositRate.ts` and its suite (new), strict parser in `lib/utils/ecbCsv.ts`, `lib/server/ecbRatesService.ts` rewritten, client reader beside `marketAnchorsReadService.ts`, settings path
of § 4.4, the removals of § 3.1. `snapshotCron`, `cronSecretAuth`, `cronAllowedUsers`, `serverOnlyGuard` and `routeAuthorization` follow the renamed or removed pieces.

Failing regressions first. `tsc`, ESLint, Vitest in both time zones, rules suite, `perf:build` and `perf:budget`. Then one real download compared with the figures of § 2.
After the merge: the nightly phase is `ok` and the document has its segments. Codex reviews the diff. No round on the Mac, since no screen changes.

## 8. Limits

- The deposit rate is what banks get from the ECB. A real account usually pays less. It is the convention chosen in D-REN28, not a promise of return.
- Before 1999 there is no rate. A history that starts earlier needs a fixed rate to have ratios.
- One row per calendar day from 1 January 1999 and the limits −2…15 are assumptions about the source. If the ECB changed them, the refresh would stop with a visible failure and, after 31 days, the ratios would disappear. No wrong figure.
- The search found no reader of the old route in the repository. A private caller outside it cannot be excluded without the production logs.

## 9. Critique and disposition

Codex, round 1 on `800c3c32`, 2026-12-26. Verdict: approvable with corrections. All figures of § 5 confirmed, the ECB series downloaded and confirmed. D-REN84, 85, 87 and 89 agreed as written,
86, 88 and 90 with the corrections below. The new figures were recalculated here.

| Finding | Class | Disposition |
| --- | --- | --- |
| R18-01 An empty value in the tail becomes a rate | Blocking | Accepted. `reportedThrough`, § 4.2, H13 |
| R18-02 A truncated first answer is accepted | Blocking | Accepted. Tail check of 31 days, F4 |
| R18-03 Two durations for a partial month | Blocking | Accepted. Comparison on cumulative figures, one duration, § 4.3, W5. How the partial month counts for the twelve-month floor stays with REN16, which decides it for TWR too |
| R18-04 A withdrawn value blocks every refresh | Realistic corner case | Accepted. Present and empty is accepted, absent is refused, F10 |
| R18-05 A hole of omitted rows | Realistic corner case | Accepted. Calendar check, F9 |
| R18-06 `carried` survives in the cache | Realistic corner case | Accepted. Not stored in the payload, § 4.5 |
| R18-07 «Aggiorna» reuses the old rate | Realistic corner case | Accepted, § 6. Confirmed in `usePerformanceData.ts` |
| R18-08 Failed read with a local copy | Realistic corner case | Accepted, § 6, with the addition that a payload without rates is not cached |
| R18-09 Comparison without a hurdle | Realistic corner case | Accepted. Three outcomes, § 6 |
| R18-10 Annual rate beside a period return | Realistic corner case | Accepted. Same basis, § 6, W6 |
| R18-11 `updatedAt` in S2 | Realistic corner case | Accepted |
| R18-12 Broken CSV | Unlikely corner case | Accepted, F5 |
| R18-13 Empty window | Unlikely corner case | Accepted, W8 |
| R18-14, R18-15 Wording | Style | Accepted |
| Additional cases | — | Integrated under the numbers of § 5, some merged. P1–P3 run in REN19 and REN4 |
| Partial month out of the ratios | Proposal | Passed to REN19 as a proposal, § 6 |

**Check of the corrections**: Codex, on `467db446`, 2026-12-26. Verdict: approvable. The three blocking findings are closed, no new one, W5 recalculated and confirmed. It agrees with leaving
the twelve-month floor to REN16, the partial month in the ratios to REN19, and `unread` out of the caches. One wording corrected: in C6 the third token equals the first.
