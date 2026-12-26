# REN18 — Historical ECB deposit rate

```
Categoria: Critico e diffuso
Motivo: the rate enters Sharpe, Sortino and the verdict. Today `resolveRiskFreeRate` hands one number to the page, the PDF, the email
        and Allocazione, and `ecbRatesService` turns a missing rate into 0. New stored data, no history of the user is rewritten.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: the cases of § 5 by hand, Vitest in Europe/Rome and UTC, emulator rules suite, comparison with the live ECB series.
```

2026-12-26 · [Phase 4](tasks.md#ren18--historical-ecb-deposit-rate) · After REN11 (merged). [D-REN16 and D-REN28](README.md#3-decisions) apply.
**[D-REN84–90](README.md#39-ren18-decisions-proposed) are proposed**: they wait for Codex's critique and Giorgio's approval. No code before then.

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
  fetchedAt: string;                                        // last ACCEPTED answer
}
```

Consecutive days with the same rate form one segment: 65 today, a few KB. **A day covered by no segment was not observed.** So
missing, zero and negative are three different things in the data itself, with no flag to keep aligned.

A new document, not a new shape of `deposit-rate`: after a rollback the previous version finds its own untouched. The old one is then unused.
Rules and backup registry already cover the whole collection: **nothing to publish by hand**.

Removed with it: the FRED reader, the route, its query key, `EcbMonthlyRate`, `EcbRatesResponse` and the mentions of `FRED_API_KEY`
(README, PRODUCT, SETUP, `doc/indice.md`, `doc/nuova-istanza`). Giorgio may then delete the variable from Vercel. It is not required.

### 3.2 Accepting an answer (D-REN86)

An answer is accepted whole or refused whole. Refused: the stored copy and its `fetchedAt` stay, the phase is `failed` in the cron log, the next night tries again.

| Check | Outcome |
| --- | --- |
| HTTP error, timeout, no `KEY`, `TIME_PERIOD` or `OBS_VALUE` column, another `KEY` | Refused |
| A date that does not exist, or the same day twice | Refused |
| A value that is not a number, or outside −2…15 (the limits of `ANCHOR_LIMITS`) | Refused |
| The first day is not 1 January 1999, or a day already stored is no longer covered | Refused: the answer is truncated |
| `OBS_VALUE` empty | Accepted, that day is not observed |
| A stored day changes value | Accepted: the ECB is the source. The number of changed days goes to the log |
| A day after today in Italy | That day is ignored |
| Rows in another order | Accepted, sorted first |

`parseEcbSeries` silently drops an unreadable row, so it cannot tell the third row from the fifth. This reader needs a strict parser of its own next to it, on the
shared `splitCsvLine`. The other two series keep the current one.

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
0.02 points a year over the last 1, 3 and 5 years. The mean costs nothing more and is exact for a deposit that follows the rate.

*Why the effective conversion.* «3% a year» means 3% after twelve months, for the ECB rate and for a fixed one. Strictly, the ECB pays daily on a 360-day year, which at 4% is worth 4.14%.
That difference, 0.011 points a month, is accepted as part of the convention.

### 4.2 Missing days (D-REN88)

| Day asked | Rate |
| --- | --- |
| Inside a segment | Observed |
| Between two segments | **Missing**, even if both sides have the same rate |
| Before 1 January 1999, or no document | Missing |
| After the last observed day, by at most 31 days | The last rate, `carried` |
| Beyond 31 days | Missing |

A month with one missing day has no hurdle. Its reason is `no-data`, `hole` or `stale`.

*Why 31 days.* An official rate holds until the Council changes it, so a source that is late does not mean that the rate is unknown. The most the rate has moved in 31 days is 1.25
points, in November and December 2008: at most about 0.1 points on that month. When the data arrive, the month is recalculated. With no carry, one failed night would hide the ratios of every period,
because they all contain the running month.

**No substitute.** When the hurdle is missing the code never falls back to 0, to the 10-year yield, to its frozen value or to the rate of Allocazione.

### 4.3 Rate of a window (D-REN90)

`windowHurdle(months)` gives one figure for a period, for the tile and for «does the return beat the risk-free rate?».

- Period: Π(1 + hᵢ) − 1 over **every calendar month** of the window, months without a snapshot included.
- Annual: Π(1 + hᵢ)^(12/m) − 1, with m the months of the window and the running one counted n/D.
- One month without a hurdle leaves the window without a figure. The others are never averaged in its place.

REN19 compares annual with annual and period with period (D-REN7).

### 4.4 The separate setting (D-REN89)

`AssetAllocationSettings.performanceRiskFreeRate?: number`, from 0 to 100, absent = ECB rate. 0 is a valid choice. A stored value that is not a number or is out of range counts as absent.
It follows the path of every clearable setting: both mappers, both branches of `setSettings` with `'x' in settings`, the slice of Investimenti, the round-trip suites.

`riskFreeRate` is not touched, moved or copied. Allocazione keeps reading it through `resolveRiskFreeRate`. **Consequence**: whoever has typed a rate today finds the
ECB rate in Rendimenti once REN19 is released, until they type one there. That is what D-REN16 and D-REN28 say, and copying the old number would keep the single rate
they set aside. The release note says so.

REN18 stores and reads the field, but no screen shows it: a field without effect would mislead. The row appears with REN19.

### 4.5 Cache token

`hurdleToken(mode, months)` is a hash of the mode and, for each month from the first snapshot to the last, of its hurdle at full precision or of its reason. It names the **values
used**, not the date of the download. A new day at the same rate changes nothing and costs no recalculation. A revision, a hole that gets filled or a new fixed rate changes the key.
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
| H10 time zone | «Today» 1 April 00:30 in Rome, 31 March in UTC | Same result in both runtimes |

### Window and setting

| Case | Data | Expected |
| --- | --- | --- |
| W1 | 24 months at h = 1% | Period 1.01^24 − 1 = **26.9735%**, annual **12.6825%** |
| W2 | Six months at 1% a year, six at 3% | √(1.01 × 1.03) − 1 = **1.9951%**, period and annual |
| W3 | REN18.2 | No figure, neither period nor annual |
| W4 | Three snapshots missing inside twelve months, rates complete | Twelve months counted, not nine |
| S1 | `riskFreeRate` 4, no fixed rate in Rendimenti | Rendimenti: ECB rate. Allocazione: 4, same split as before |
| S2 | As S1, fixed rate 1 typed, then cleared | 1%, then the ECB rate. The rest of the settings document is identical |
| S3 | Stored value `"abc"`, −1 or 101 | ECB rate |

### Source and cache

| Case | Event | Expected |
| --- | --- | --- |
| F1 | A day with an empty value | Hole on that day only |
| F2 | A day with the value `0`, one with `-0.1` | Observed |
| F3 | HTTP 500, timeout, a page of HTML | Copy unchanged, phase `failed` |
| F4 | The answer ends in 2019, or starts in 2019 | Refused |
| F5 | Value `n/a`, value 40, the same day twice, another series | Refused |
| F6 | The ECB revises a past day from 2 to 2.5 | Accepted, one changed day in the log |
| F7 | Second run after one hour | No download |
| F8 | Rollback to the previous version, then again the new one | Each reads its own document |
| C1 | One more day observed at the same rate, same window | **Same** token |
| C2 | Revision inside the window, then before the window | New token, then the same |
| C3 | Fixed 0 → ECB rate at 0 | New token: the mode is part of what the page says |
| C4 | Carried day later observed at the same rate, then at another | Same token, then a new one |
| C5 | Hole filled | New token |

**REN18.3** (Sharpe from √11/2 to √11 with a fixed zero, TWR unchanged) needs the formula of REN19 and runs there. Here S1 and S2 hold the part about Allocazione.

## 6. Contract for REN19

- **One resolution for all**: `resolvePerformanceSetup` turns settings and document into the rate. Page, custom range, rolling windows, PDF (`pdfDataService`) and periodic email
  (`monthlyEmailService`) receive it from there. None calls `resolveRiskFreeRate` for a return any more.
- **Matching**: excess of month i = its return − its h. A month without either is not an observation. Whether one missing month hides the ratios is REN19's rule (D-REN15, strict coverage).
- **Partial month**: REN18 gives its proportional hurdle. Whether it counts among the twelve observations is for REN19 to decide.
- **Wait**: in automatic mode the page waits for this document as it waits for the anchors today, so the ratio does not print twice. With a fixed rate it does not wait. A failed read
  leaves the hurdles missing and never blocks TWR and the other figures. The document is persisted on the device like `market-anchors`.
- **First evening**: a new instance has no document until the first nightly run. REN18 must run at least one night in production before REN19 is released.
- **Texts and settings**, sketch [«oggi / proposta»](https://claude.ai/artifact/Tg6aVQRQVJQEKA9ttvFUV5): a row for Rendimenti beside the one for Allocazione, whose text no longer says «Vale anche per Sharpe e Sortino». The Rischio tile
  shows the annual rate of the window and, without a ratio, says why. The final wording is approved with REN19.

Expected effect, public data to November 2026. The automatic rate used today for every period is 3.30% (10-year AAA, 23 December).

| Window | Mean ECB deposit rate |
| --- | --- |
| 12 months | 2.17% |
| 36 months | 2.78% |
| 60 months | 2.27% |

So the ratios will tend to rise a little for whoever uses the automatic rate. It is a different yardstick, not a better portfolio.

## 7. Files and gates

`lib/utils/depositRate.ts` and its suite (new), strict parser in `lib/utils/ecbCsv.ts`, `lib/server/ecbRatesService.ts` rewritten, client reader beside `marketAnchorsReadService.ts`, settings path
of § 4.4, the removals of § 3.1. `snapshotCron`, `cronSecretAuth`, `cronAllowedUsers`, `serverOnlyGuard` and `routeAuthorization` follow the renamed or removed pieces.

Failing regressions first. `tsc`, ESLint, Vitest in both time zones, rules suite, `perf:build` and `perf:budget`. Then one real download compared with the figures of § 2.
After the merge: the nightly phase is `ok` and the document has its segments. Codex reviews the diff. No round on the Mac, since no screen changes.

## 8. Limits

- The deposit rate is what banks get from the ECB. A real account usually pays less. It is the convention chosen in D-REN28, not a promise of return.
- Before 1999 there is no rate. A history that starts earlier needs a fixed rate to have ratios.
- 1 January 1999 as the first day and the limits −2…15 are constants. If the ECB changed them, the refresh would stop with a visible failure and, after 31 days, the ratios would disappear. No wrong figure.
