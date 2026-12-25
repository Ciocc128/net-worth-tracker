# REN5 — What an instrument earned over its whole history

```
Categoria: Critico e diffuso
Motivo: AssetMovementsDialog passes no dividends to computeAssetTotalReturn, which also drops purchase fees.
        computeAssetXirr counts those fees, returns the first root it meets and dates a migrated cost to the migration.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: REN5.1–3 and the variants by hand, Vitest, e2e on emulators, XIRR timing on Giorgio's iPhone (done, § 7).
```

2026-12-25 · Base `855d98d` · [Phase 1](tasks.md#ren5--economic-instrument-total-and-holding-cycles) · After [REN17a](ren17a.md) (#354) and [FIX Movimenti](fix-movimenti.md) (#350), both merged.
[D-REN1, D-REN6–7, D-REN11, D-REN18, D-REN20, D-REN33–34](README.md) apply. Audit R04, M02, T05, B7.
**D-REN55–64 are proposals.** Codex's critique and Giorgio's confirmation of decisions and cases are due. No code is authorized.

## 1. Outcome and scope (AFU)

In Patrimonio › Movimenti, «Rendimento totale» and XIRR answer one question: what did this instrument earn, before tax,
since its first recorded operation? They include every purchase, sale and repurchase, gross dividends and coupons, and every
commission once. A figure that the records cannot support is not shown, and a line says why.

| Example | Today | After |
| --- | --- | --- |
| Buy 1000 plus 10 of fees, worth 1000 after a year | Total 0%, XIRR −0.99% | Both −0.99% |
| Flat price, gross dividend 100 on 1000 | Total 0% | +10% |
| Migrated position, cost 1000, worth 1200 | XIRR dated from the migration | «Guadagno sul costo» +20%, no XIRR |

**Included**: the three figures of Movimenti, their labels and explanations, the reads they need.
**Excluded**: «P&L realizzato», both average costs, taxable gain and estimated tax. Patrimonio's G/P, which describes the open position.
Dividendi and its route (REN6), YOC, Rendimenti (REN17b), attribution (REN22), general investing costs (REN20).

Migrated instruments **lose the XIRR they show today**. That figure pairs a cost paid over years with a single recent date, so
it is wrong. Recording trades before the opening position is not supported and stays outside this task.

## 2. Calculation (ATE)

A new pure module `lib/utils/instrumentReturn.ts` receives the instrument, its trades, its receipts and today's Italian date.
It returns one result with cents, percentages and the reason for each missing figure. No Firebase import, no clock.

### 2.1 Money legs

| Leg | Cents | Day |
| --- | --- | --- |
| Buy, opening position included | −(quantity × `priceEur` + fees) | Trade |
| Sell | +(quantity × `priceEur` − fees) | Trade |
| Distribution | +`distributionGrossEur` | Payment |
| Open position | +quantity × EUR price | Today |

- Convert each leg **once**, at source precision, with a new `toCents` in `cents.ts` that shares the tolerance of `roundToCents`. Total and XIRR use the
  same integers. Never sum rounded euros.
- Days are Italian civil days. Offsets are differences between those dates, never milliseconds divided by 24 hours.
- Withheld tax is ignored: the figures are before tax. Fees come from the trade only. Their linked Cashflow row is never read.
- A distribution counts if its payment day is from the first operation to today, both included. Announced payments do not count.

### 2.2 Total

`gain = Σ legs − corrections` and `percentage = gain / (Σ purchases with fees + corrections)`. `corrections` is zero except in § 2.4.
The denominator grows with every purchase, repurchases included (D-REN11). If it is not positive there is no total.

Check in tests, without adjustments: gain = realized + unrealized of `replayTransactions` − purchase fees + gross distributions,
within one cent per leg.

### 2.3 Dates and XIRR

- **Opening** is the first operation. **End** is today for an open position, otherwise the later of the last sale and the last
  counted distribution (D-REN58). A closed instrument therefore gives the same figure whenever the window is opened.
- **Invested days** are the days with a positive quantity: for each holding cycle, closing day minus opening day.
- `solveDatedXirr` receives the legs at their real dates, the full span and `includeAnnual`.

| Invested days | Figure (D-REN57) |
| --- | --- |
| 365 or more | «XIRR», annual, beside the cumulative total |
| Fewer, no idle day between cycles | «XIRR del periodo», `periodReturn`, never annualized |
| Fewer, with idle days between cycles | None: `periodReturn` would also compound the time out of the market |

The last row is not cosmetic. Two ten-day holdings that earned 1% each, about three years apart, give a `periodReturn` of +173%.

A sale and a repurchase on the same day leave no idle day. A distribution paid after the last sale extends the span, not the invested days.

### 2.4 What the records can support

Coverage is `complete` or `costOnly`.

**Opening position (D-REN56).** Any `isBaseline` trade makes the ledger `costOnly` for its whole life, also after a full sale and a
repurchase. The total becomes «Guadagno sul costo» with the same formula. There is no XIRR.

**Adjustments (D-REN59).** An adjustment moves no money, so what it means depends on the cost it leaves, compared in the **native** currency:

- cost unchanged within 0.1%: a split. Ignored, coverage stays `complete`. The comparison is native because the new `priceEur`
  uses that day's exchange rate and would move the EUR cost of a split;
- cost changed, or a position opened or cleared by an adjustment: the EUR cost difference enters `corrections` and coverage becomes `costOnly`.

**Earlier distributions (D-REN55).** Receipts paid before the first operation may belong to units sold before the ledger existed. They stay out
and their sum is named. They do not remove the XIRR of a complete ledger, which measures the recorded operations.

### 2.5 Missing data (D-REN60)

The total and the XIRR are both withheld, with their reason, when:

| Condition | Why |
| --- | --- |
| Counted receipt in a foreign currency without a EUR amount | Today's helper would add dollars to euros |
| Open foreign position without `currentPriceEur`, or any open position without a positive price | `unitPriceEur` falls back to the native price |
| Foreign opening position with `priceEur` equal to `pricePerUnit` | Signature of the migration's last resort, which stored the native cost as euros |
| The ledger replay fails | No partial figures, as today |

Add `currency` to `DividendReceipt` and its client reader, and raise `PERSIST_CACHE_VERSION`: stored receipts lack the field.
A receipt without a gross amount keeps using its net, like Rendimenti.

### 2.6 Solver outcomes (D-REN61)

| `status` | Shown |
| --- | --- |
| `unique` | The figure of § 2.3. If only the annual conversion is `unresolved`, no XIRR and the «unresolved» line |
| `multiple` | «XIRR non univoco: più di un tasso spiega questi movimenti.» |
| `noRoot` | «XIRR non calcolabile: nessun tasso spiega questi movimenti.» |
| `unresolved` | «XIRR non disponibile: il calcolo non ha raggiunto un risultato certo.» |
| `insufficientDates` | Nothing: the position was opened today |
| `indeterminate`, `invalidInput` | Nothing on screen, `console.warn` without amounts |

Never fall back to the old solver or to the total's percentage under the XIRR label.

## 3. Reads and refresh (D-REN62)

- Movimenti reads `useDividendReceipts(ownerId)` while open and filters by instrument. It shares the cache of Rendimenti. No new query, rule or index.
- `invalidateTradeCaches` also invalidates `dividendReceipts.all`: a trade can rewrite a payment due today. So does the refresh
  after every dividend write in `app/dashboard/cashflow/page.tsx`, which today refreshes only `dividend-stats`.
- `resolveLedgerViewState` keeps deciding rows and trade actions from assets and trades alone. A separate verdict covers the figures:

| Receipts read | «P&L realizzato» | Total and XIRR | Trade actions |
| --- | --- | --- | --- |
| In flight or paused | Hidden with the others | Hidden | Allowed |
| Failed | Shown | Hidden, line with «Riprova» | Allowed |
| Current | Shown | Shown | Allowed |

The three figures appear together, once, after a trade. No old total may be painted between the two reads.

## 4. Window and wording

Same tile, same type and colours. The third cell exists only with a figure. With two cells the row has two columns from `sm`.
Reasons go in **one** line under the cells, `text-xs text-muted-foreground`, joined in the order below. «Oggi / proposta» sketch: [page](https://claude.ai/artifact/8eUx2pxG3YbBYWqg4iZJeY).

| Element | Oggi | Proposta |
| --- | --- | --- |
| Second cell, complete ledger | Rendimento totale | Rendimento totale |
| Second cell, `costOnly` | Rendimento totale | Guadagno sul costo |
| Third cell, 365 invested days or more | XIRR · annualizzato (from 180) | XIRR · annualizzato |
| Third cell, fewer | Rendimento sul periodo, a copy of the total | XIRR del periodo · in N giorni, non annualizzato |

- **Total, explanation**: «Valore attuale, vendite e proventi lordi, meno tutti gli acquisti. Comprende {x} di proventi e {y} di commissioni. Al
  lordo delle tasse. La percentuale è sul totale speso negli acquisti, riacquisti compresi.» Zero amounts drop their clause.
- **«Guadagno sul costo», explanation**: the same, opened by «Parte dal costo della posizione iniziale.» For a foreign currency add «Quel costo è convertito al cambio
  del giorno in cui è stata registrata.» With an adjustment instead of an opening position: «Tiene conto del costo corretto con una rettifica.»
- **XIRR, explanation**: «Tasso annuo che spiega acquisti, vendite e proventi alle loro date, commissioni comprese e tasse escluse.»
  Under 365 days: «Rendimento del denaro investito, dalle date reali. Sotto i 365 giorni non viene annualizzato.»

| Order | Reason | Line |
| --- | --- | --- |
| 1 | Missing data | «Rendimento non disponibile: manca il cambio di un provento.» · «…manca un prezzo in euro.» · «…il costo iniziale non è in euro.» · «…il costo registrato è zero.» |
| 2 | Receipts not read | «Rendimento non disponibile: i proventi non sono stati letti.» with «Riprova» |
| 3 | Opening position | «XIRR non disponibile: la posizione iniziale non ha la data d’acquisto.» |
| 4 | Adjustment | «XIRR non disponibile: una rettifica ha cambiato il costo senza un acquisto o una vendita.» |
| 5 | Idle time, under 365 invested days | «XIRR non disponibile: meno di 365 giorni investiti, con pause tra un acquisto e l’altro.» |
| 6 | Solver outcome | § 2.6 |
| 7 | Earlier distributions | «Esclusi {x} di proventi incassati prima della prima operazione.» |

Only the first of rows 1–6 is shown. Row 7 can follow it.

## 5. Shared code and delivery (D-REN63)

- `computeAssetTotalReturn` and the dividends route **stay as they are**. REN6 moves the route to the new module and deletes the old function.
- Delete `buildXirrFlows`, `computeAssetXirr`, `ledgerSpanDays` and `MIN_ANNUALIZABLE_DAYS`: Movimenti is their only caller.
- Until REN6 ships, Dividendi can show another total for the same instrument, because it counts net amounts per payment. REN6 follows immediately.
- `realizedPnlEur`, the average costs and `saleTax.ts` do not change by a cent.

Files: `instrumentReturn.ts` (new), `assetTransactionUtils.ts`, `cents.ts`, `dialogNarrative.ts`, `ledgerViewState.ts`,
`performanceAttribution.ts` (type), `dividendReceiptsService.ts`, `useAssetTransactions.ts`, `persistCache.ts`, the Cashflow page,
`AssetMovementsDialog.tsx`, `doc/guide/registro-operazioni.md`, `doc/guide/patrimonio.md`.

## 6. Acceptance cases

EUR, day 0 is the first operation. «Total» is gain and percentage. XIRR is annual unless marked «period».

| Case | Data | Expected |
| --- | --- | --- |
| REN5.1 | Day 0 buy 10 at 100 plus 10. Day 100 sell 4 at 120 less 5. Day 200 gross coupon 30. Day 400, 6 left at 110 | 660 + 475 + 30 − 1010 = **155**, 155 / 1010 = **15.35%**. XIRR **21.57%** |
| REN5.2 | Buy 1000 on day 0, sell 1000 on 200, rebuy 1000 on 400, worth 1100 on 600 | **100**, 100 / 2000 = **5%**. 400 invested days, XIRR **8.87%**. Patrimonio's G/P stays **+10%** |
| REN5.3 | Only an opening position, cost 1000, worth 1200 | «Guadagno sul costo» **200, 20%**, no XIRR, line 3 |
| N6 cents | Buy 1000, sell 1100 on 365. On 730 buy 33 at 0.10 and sell them for 3.30 the same day | Legs of exactly −330 and +330 cents cancel. 100 / 1003.30 = **9.97%**, XIRR **10%**, `unique` |
| A1 fee | Buy 1000 plus 10, worth 1000 on day 365 | −10 / 1010 = **−0.99%** for both |
| A2 coupon | Buy 1000, gross 100 (net 74) on 365, worth 1100 on 730 | 200 = **20%**. −1000(z − 1.1)(z + 1) = 0, XIRR **10%** |
| A3 period | Buy 1000 on 0 and 1000 on 30, worth 2310 on 60 | 310 / 2000 = **15.5%**. √q = 1.1, period XIRR **+21%** in 60 days |
| A4 threshold | Buy 1000, worth 1100 on day 364, then on day 365 | Period **+10%**, then annual **+10%** |
| A5 closed | Buy 1000, sell 1080 on 180, gross 20 paid on 190. Open the window on day 190 and on day 900 | **100, 10%**, period XIRR **+10.57%** in 190 days, both times |
| A6 idle | Buy 1000, sell 1010 on 10, rebuy 1000 on 1000, worth 1010 on 1010 | **20, 1%**, no XIRR, line 5. Never +173% or +43.79% |
| A7 two rates | −1000, +6000, −11000, +6000 on days 0, 365, 730, 1095 | Total 0. −(z−1)(z−2)(z−3) = 0: line «non univoco», never 0%, 100% or 200% |
| A8 total loss | Buy 1000, sell at price 0 after 365 days (unit test) | **−1000, −100%**, line «nessun tasso» |
| A9 split | Buy 10 at 100, adjust to 20 at 50, 20 at 60 on 365 | 200 = **20%**, XIRR **20%** |
| A9b split, dollars | Buy 10 at $100 worth €90. Adjust to 20 at $50 worth €40. Now 20 at €48 | 960 − 900 = **60, 6.67%**. Never 160 |
| A10 correction | Buy 10 at 100, adjust to 12 at 100, now 12 at 110 | 1320 − 1200 = **120, 10%** «sul costo», line 4. Never 32% |
| A11 earlier coupon | REN5.3 with gross 50 the day before the opening position and gross 30 after it | 230 = **23%**, line 3 and «Esclusi 50,00 €…» |
| A12 announced | REN5.1 with a coupon of 40 paid tomorrow | Unchanged, **155** |
| A13 dollars | Gross $20 without a EUR amount | No total, no XIRR, line 1. «P&L realizzato» present |
| A14 baseline, later trades | REN5.3, then buy 500 and sell everything for 1800 | 1800 − 1500 = **300, 20%**, still no XIRR |
| A15 midnight | A4 with trades stored at 23:30 UTC, runs in UTC and Europe/Rome, across a clock change | Same day counts and same figures |
| A16 opened today | Buy 1000, worth 1000, same day | **0, 0%**, no third cell, no line |

A5, A7 and REN5.1–2 were recomputed with the merged solver and the residual checked on the original flows. A5 also has an independent bisection.

**e2e.** The totals of the FIX Movimenti cases stay equal. Their third figure changes, because it was a copy of the total. Independent bisection
from the trades of `assets.movements.spec.ts`, over 82 days: case 1 **+20,00% · +18,88% · +27,26%**, case 2 **−19,51% · −18,92% · −24,63% · −24,35%**.
Case 3 has exactly 365 days and keeps its XIRR. Add one instrument with a fee, a coupon and an opening position.

**Refresh.** Record a purchase on an instrument with a payment due today, with the receipts read delayed, then failing: no stale or partial total is
painted, and the next trade can be entered. Edit a coupon in Dividendi, go back to Movimenti: the new amount is there without a reload.

## 7. XIRR on Giorgio's iPhone (D-REN64)

[Measurement page](https://claude.ai/artifact/9XYksKcZ3S51TiNHiyMpzF), private. It runs the merged `datedXirr.ts` on invented flows on the main thread, as the app would, and shows one
verdict and a table to screenshot. Giorgio opens it on the iPhone and presses one button.

| Group | Fixture | Decides |
| --- | --- | --- |
| Instrument | 10 years with 3 sales; 30 years of monthly buys, yearly sales and quarterly coupons; two-rate history | REN5 |
| Portfolio | 30 years daily, mixed, alternating and the exhausted tangency | REN17b, recorded here once |

Limit: 50 ms, cold run and maximum of ten warm runs. If every instrument fixture is within it, compute synchronously in `useMemo`. Otherwise a Web Worker
is part of REN5 and the third cell waits behind its skeleton. Record phone, iOS version and result here.

| Device | Instrument, max | Portfolio, max | Outcome |
| --- | --- | --- | --- |
| Giorgio's iPhone, Claude app (web view), 2026-12-25, one run | **17 ms** | **54 ms** (30 years daily, cold; 27 ms warm) | REN5 computes synchronously, no Web Worker |

The phone model and iOS version were not recorded, and the timer has a resolution of 1 ms. The portfolio result exceeds the limit on its
first run: REN17b must choose between chunking, a Web Worker and a measure on its real number of flows.

## 8. Declared limits

- The open position uses the last stored price with today's date, even when the quote is some days old.
- A foreign opening position has the exchange rate of the day it was recorded, as Patrimonio's G/P already does. Its currency gain before that day is unknown.
- An opening position without an average cost was recorded at that day's market price. Its gain starts there, and the record does not say so.
- A provisional inflation-linked coupon counts at its provisional amount until it is updated.
- A bond that matured but was not recorded as sold is still an open position.
- An adjustment entered with a rounded average cost can miss the 0.1% tolerance and lose the XIRR. Entering more decimals restores it.

## 9. Questions for the critique

1. Is «invested days» a sound floor, and is hiding the period figure after an idle gap better than converting the annual rate to those days?
2. Can `priceEur` equal to `pricePerUnit` reject a legitimate foreign position in a realistic case?
3. Does any long-only sequence reach `noRoot` other than a total loss?
4. Is there a trade or dividend writer that the invalidations of § 3 miss?

## 10. Gates

Failing regressions first, with the arithmetic in comments. Then `tsc`, ESLint, Vitest in both timezones, `e2e/assets.movements.spec.ts`, `perf:build` and
`perf:budget`. Codex reviews the diff. On the Mac: Movimenti at 1440 and 390 on a complete, a migrated and a closed instrument.
