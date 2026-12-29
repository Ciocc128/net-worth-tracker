# REN3a — The annual PDF measures the page's year

```
Categoria: Critico (D-REN32)
Motivo: preparePerformanceData resolves the base on the sliced year. PerformanceSection prints
        index steps as months, raw capital flows and a net amount labelled gross.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Claude (new session, waiver)
Verifica: REN3.1–3 and the variants by hand, Vitest parity with the page, one export on the Mac.
```

2026-12-24 · Base `2e2338d` · [Phase 0](tasks.md#ren3a--correct-current-annual-pdf) · After REN11 (merged) and REN12a (same file).
[D-REN8, D-REN32](README.md) and [D-REN51–54](README.md#34-ren12a-ren9-and-ren3a-decisions) apply.
Audit R03, R13, R14, T04. Codex's critique of 2026-12-25 is integrated (§ 6). Giorgio approved the specification
and all cases on 2026-12-25. Code authorized and written on 2026-12-25 (#385). Giorgio waived Codex's review the same day, for its quota: a new Claude
session reviewed the diff, with no blocking finding. On 2026-12-26 he compared the PDFs of 2026 and 2025 with the page: they agree.

## 1. Outcome and scope (AFU)

The Rendimenti section of a yearly PDF gives the same figures as the page over the same months.
Four errors are corrected:

| Audit | Today | After |
| --- | --- | --- |
| R03 | The year is cut before measuring: the prior December is lost, so January has no return | January to December, opened by the prior December |
| R13 | Drawdown duration and recovery count snapshots | Calendar months, as the page |
| R14 | «Capitale entrato nella base» omits the dividend, fee and tax corrections | The page's adjusted total |
| T04 | «Dividendi incassati, lordi» prints the net credited amount | The registry's gross, with the net beside it |

Excluded: every other section and its filter, retirement of ROI and CAGR (REN13), period labels (REN14),
the AI prompt and email (REN3b), which months can be exported.

## 2. Period and base (ATE)

`PDFExportDialog` filters the snapshots by year and `preparePerformanceData` resolves the base on that slice.
Besides the opening month, the slice can also move the pension entry month, lose the backfill and shorten the
coverage of measured flows.

- Add `performanceSnapshots` to `PDFGenerateOptions` and `PDFDataContext`: the **complete** series, read only by
  the performance section. `snapshots` keeps its filter for every other section.
- Call `resolvePerformanceBase` on the complete series, then select the period:

| Export | Period passed to `calculatePerformanceForPeriod` |
| --- | --- |
| Current year | `YTD`, same clock and cutoff as the page |
| Past year Y | `CUSTOM`, {Y, 1} to {Y, 12} |
| Total | `ALL` |

- `selectSnapshotWindow` admits only the month immediately before the start. If that December is missing, the
  period opens on the first snapshot of the year and covers fewer months. «Durata del periodo» already prints them (D-REN51).
- The running-month cutoff comes from the complete series and does not shorten a past year.
- (Since REN15b the service reads the complete series itself, and the field is gone.) `performanceSnapshots` is required by type. A caller that omits it must fail at compile time, not fall back to the slice.

## 3. The three printed figures

**Drawdown.** Use `resolveDrawdownStory` on `selectSnapshotsForMetrics(base.snapshots, metrics)` and
`metrics.cashFlows`. Duration runs from peak to recovery, or to the last month while still under water. Recovery runs from
trough to recovery and is «N/D» while under water. Value, dates and months come from the same story.

**Capital.** Use `summarizeCapitalEntered(metrics.cashFlows, metrics.numberOfMonths)`, with the page's rounding.
The PDF keeps two rows: «Capitale entrato nella base» takes the measured and cashflow channels, «Flussi dei fondi
pensione» the pension channel. Their sum is the page's total, which already includes the pension.

**Dividends (D-REN53).** A pure function next to `buildReturnFlowAdjustments`, sharing its scope and window:

- gross = Σ `distributionGrossEur` of the receipts paid inside the period by instruments in the base, plus income
  rows of the dividend category that no receipt names (account interest);
- net = Σ (`netAmountEur` ?? `netAmount`) of the same receipts, plus the same interest rows;
- the window ends at the flow cutoff, so an announced coupon is not counted.

Net is read, not derived as gross − tax. An old receipt without a gross amount uses its net for both, and subtracting
the tax again would count it twice. The gross must equal −Σ `measuredAdjustment` of the period.

| Row | Oggi | Proposta |
| --- | --- | --- |
| Dividendi incassati | `37 €` · lordi, nel periodo | `50 €` · lordi, nel periodo · netti 37 € |

Files: `types/pdf.ts`, `PDFExportDialog.tsx`, `pdfGenerator.tsx`, `pdfDataService.ts`, `PerformanceSection.tsx`, `returnFlows.ts`.

## 4. Acceptance cases

| Case | Data | Expected |
| --- | --- | --- |
| REN3.1 | Dec 2000, Jan 2200, flat to Dec | 2200 / 2000 − 1 = **+10% in 12 months**. Today 0% in 11 |
| REN3.2 | Dec 1000, Feb 800, May 1000, no other snapshots | −20%, duration **5 months**, recovery **3**. Snapshot steps give 2 and 1 |
| REN3.3 | Gross 50, tax 13, account +37 | F = 37 − 50 = **−13**, gross **50**, net **37** |
| P1 pension | Funds on. Oct of Y−1: 1000 plus a fund entering at 500. Dec 1500, Dec of Y 1650, no contributions | 150 / 1500 = **+10%**, no entry flow in Y |
| P2 no December | Prior December missing, Jan 2200, Dec 2420 | 2420 / 2200 − 1 = **+10% in 11 months** |
| P3 under water | Dec 1000, Mar 800, Dec 900 | −20%, duration **12**, recovery **N/D** |
| P4 out of base | REN3.3 paid by an excluded instrument | Not in gross or net |
| P5 no gross | Receipt with net 37, tax 13, no gross | Gross 37, net 37, never 24 |
| P6 interest | Interest row of 10, no receipt, added to REN3.3 | Gross **60**, net **47** |
| P6b capital | Measured flow 1000, gross dividend 50, pension 200 | Capital **950**, pension **200**, sum **1150** as the page. Today 1000 |
| P6c rounding | Channels 100.40 measured, 100.40 cashflow, 50.40 pension | 100 + 100 = **200** and **50**, total **250**. Rounding the sum would give 251 |
| P6d opening flow | Prior Dec 1000 including an income of 100, Jan 1200 with income 200, Dec 1200 | **0%**, capital **200**, never 300 |
| P7 cutoff | Current year, snapshot on the 10th, coupon paid on the 20th | Not counted, as on the page |
| P8 other sections | Same export before and after | Every other section's data is identical |

**Parity test.** One synthetic account with a pension fund, an excluded asset and a dividend. For the current year compare
the PDF data with the page's YTD; for a past year with a January–December custom range. Every shared metric must be equal
before formatting. Run in Europe/Rome and UTC.

## 5. Declared limits

- With no dividend category set, the registry still gives gross and net, but unnamed interest rows are not recognised.
- A receipt without a link, next to a hand-written income row for the same payment, is counted twice: gross 50, net 37 and a row
  of 37 print 87 and 74 (critique R6). The page's returns contain the same duplicate, so correcting only the PDF would make
  the two disagree. REN1 owns it, for both (D-REN54). Matching by date and amount alone stays excluded.
- The annual AI commentary still reads snapshot steps for the drawdown until REN3b.
- The dialog's checks are unchanged, but a year with ONE snapshot can now be measured: with Rendimenti alone selected, the
  December before is enough (P1). One month is then printed annualised, as on the page: Dec 10000, Jan 10200 gives ROI
  +2,00% and TWR 1.02¹² − 1 = +26,82%. The basis below a year belongs to REN14.

## 6. Critique and disposition

Codex, round 1 on `b7077b2`, 2026-12-25. Verdict: approvable with corrections.

| Finding | Class | Disposition |
| --- | --- | --- |
| R6 Unlinked receipt plus manual row counted twice | Realistic corner case | Confirmed. Existing behaviour shared with the page, assigned to REN1 with its case |
| Two extra cases | — | Added as P6c and P6d |

## 7. Gates

Failing regressions first. `tsc`, ESLint, Vitest in both timezones, `perf:build`, `perf:budget`. A new Claude session reviews the diff (waiver above).
On the Mac: export the current and a past year, and compare them with the page.
