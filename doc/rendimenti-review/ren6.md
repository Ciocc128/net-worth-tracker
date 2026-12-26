# REN6 — Dividendi shows the same total as Movimenti

```
Categoria: Critico (D-REN32)
Motivo: app/api/dividends/stats/route.ts sums net payments, each over its own cost, and drops purchase fees and every
        earlier holding. computeDividendReturnPercentage divides euros by a cost in the native currency.
Specifica: Claude | Critica: none (owner's waiver) | Codice: Claude | Review: Claude (new session, waiver)
Verifica: REN6.1–3 and the variants by hand, Vitest on the route, one e2e that reads both screens on the emulators.
```

2026-12-26 · Base `8d7c9243` · [Phase 1](tasks.md#ren6--dividendi-totals-in-eur) · After [REN5](ren5.md), which must be merged first. Its code was read on `7edb8a0d`, not yet reviewed.
[D-REN1, D-REN11, D-REN18, D-REN20, D-REN30](README.md) and [D-REN55–60](README.md#35-ren5-decisions) apply. Audit R08, M03, T06.
**D-REN73–79 are taken**: Giorgio approved the specification on 2026-12-26 and waived Codex for this task, because he does not use this tile.
Nobody has checked § 6 independently: the review of the diff recomputes its cases. The code waits for REN5 and for his go.

## 1. Outcome and scope (AFU)

In Cashflow › Dividendi › Dettaglio, «Rendimento totale per strumento» gives, instrument by instrument, the same percentage that Movimenti shows.
Same operations, same gross payments, same fees, same date. Where Movimenti shows no total, Dividendi shows none and says why.

| Example | Today | After |
| --- | --- | --- |
| Cost 800, gross 40, net 29.60, flat price | 3.70% | 5%, with 3.70% net beside it |
| Gross 100 on 1000, then buys 3000 | 7.40% | 2.50% |
| 10 units at $100, paid €80 each, net €80 | 8% | 12.50% gross, 10% net |
| Sold and bought back, gross 100 before the sale | 0% | 5% |

**Included**: the total block of the route, its payload type, the tile that prints it, its reading line, its refresh.
**Excluded**: YOC, current yield, dividend growth, every net tally of the tab, the server-day cutoff of those figures, the per-share annualization
(audit-calcoli D3), Movimenti's figures, XIRR in Dividendi, `realizedPnlEur` and taxes.

## 2. Calculation (ATE)

### 2.1 One function for the two screens (D-REN73)

- Split `computeInstrumentReturn`: a new exported `computeInstrumentTotal(input)` in `lib/utils/instrumentReturn.ts` returns `total`, `missingData` and
  `earlierReceipts` with REN5's rules. `computeInstrumentReturn` calls it and adds the XIRR. The route never runs the solver.
- `InstrumentTotal` gains `spentCents` (purchases with fees plus corrections, the denominator) and `netIncomeCents: number | null`. No REN5 figure moves.
- The route calls it once per instrument with **all** its trades and **all** its payments. `holdingStartDate` no longer filters them.
- `todayIso` is `getItalyDateIso(now)`, not the end of the server's day. The other figures of the route keep their cutoff.
- `Dividend` is already a `DividendReceipt` by shape. `getAllDividends` dates a record without `paymentDate` today, while Movimenti skips it: such a record is not written by the app (§ 7).
- Run `replayTransactions` first, inside its own `try`: an invalid ledger withholds that instrument, never the route. It also gives `isClosed` (final quantity zero).

### 2.2 The components (D-REN74)

All percentages divide by the same `spentCents`.

| Part | Formula | Column |
| --- | --- | --- |
| Price | (`gainCents` − `incomeCents`) / `spentCents` | Plusval. |
| Distributions, gross | `incomeCents` / `spentCents` | Proventi |
| Total | `gainCents` / `spentCents` | Totale |
| Distributions, net | `netIncomeCents` / `spentCents` | Under Proventi, «netti» |

Price + gross distributions = total, exactly, before rounding. Printed parts can differ from the printed total by 0.01. The net part is information: it never enters the total.

**Net of a payment**, `receiptNetCents`, beside `receiptGrossCents` and sharing its currency and rate checks:

1. Native net: `netAmount` if positive, otherwise gross − tax when both are recorded.
2. In EUR the native net is the amount, even if a `netAmountEur` exists.
3. In a foreign currency use `netAmountEur`. With an `exchangeRate`, net × rate must agree within one cent.
4. Otherwise null. One counted payment without a net makes `netIncomeCents` null: the «netti» line disappears, the total stays.

### 2.3 Which instruments have a row (D-REN73, D-REN76)

| Instrument | Row |
| --- | --- |
| With operations, open or closed, with or without payments | Figures, or a reason if REN5 withholds the total |
| Invalid ledger | Reason. Today it vanishes |
| No operations, units held, at least one payment received | Reason «nessuna operazione registrata» |
| No operations, no units or no payments | None, as today |

The static fallback (current price against the average cost) is **deleted**. It mixes dollars and euros, ignores fees, and its payments may belong to units already sold.
Movimenti shows nothing for such an instrument either.

Rows with figures go by total, highest first, then by name. Rows with a reason follow, by name.

### 2.4 The reading line (D-REN77)

Today «In media +25,6% sul capitale investito» is the plain mean of the rows, so 100 euros weigh as much as 10 000. Replace it with
Σ `gainCents` / Σ `spentCents` over the rows with figures. Best and worst stay as they are.

## 3. Payload

Rows without a total travel in their own field. A page opened before the deploy then keeps reading complete rows and never meets a null percentage.

```ts
interface TotalReturnAsset {
  assetId: string; assetTicker: string; assetName: string;
  isClosed: boolean;
  basis: 'history' | 'cost';
  gainCents: number; spentCents: number;
  capitalGainPercentage: number;        // price part, fees included
  dividendReturnPercentage: number;     // gross distributions
  netDividendReturnPercentage?: number; // absent when a net is unknown
  totalReturnPercentage: number;
  earlierReceipts: { count: number; cents: number | null } | null;
}
interface UnavailableReturnAsset {
  assetId: string; assetTicker: string; assetName: string; isClosed: boolean;
  reason: MissingData | 'noTrades' | 'invalidLedger';
  earlierReceipts: TotalReturnAsset['earlierReceipts'];
}
```

`stats.totalReturnAssets` and the new `stats.totalReturnUnavailable` are present only when not empty. The unread fields go away (`quantity`, `averageCost`, `currentPrice`, `costBasis`,
`currentValue`, `netDividends`, `capitalGainAbsolute`, `realizedPnlEur`): `DividendiDettaglio` is the only reader. Every other field of the answer stays identical.

## 4. Refresh (D-REN78)

`['dividend-stats', owner]` has `staleTime: 0`, is not persisted and comes from the Admin SDK, so no disk copy can answer. Two gaps remain: the old answer is painted
while the new one is in flight, and no operation touches this key.

- `useDividendStats` also returns whether a request is in flight or paused over an answer already held (`fetchStatus !== 'idle'`). Meanwhile the total tile shows a
  skeleton in place of rows and reading, or, when paused, `UNREAD_FIGURES_TEXT` of REN5. The payment list and the other tiles stay drawn, as decided on 2026-10-05.
- The three operation mutations, in `onSettled`, call `removeQueries` on this key. A request started before the operation then has nowhere to land. Invalidating is not enough: an unmounted query
  keeps its pending request and the next opening reuses it.
- A failed reread already sets `isError`: the notice of today replaces the whole Dettaglio, old total included.

| Sequence | Expected |
| --- | --- |
| Dividendi seen with 100, purchase in Patrimonio, back to Dividendi › Dettaglio | Skeleton, then the new total. 100 never painted |
| Request pending, operation saved, back before the old answer arrives | The old answer is discarded |
| Payment edited in the tab | List drawn. Total hidden until the reread |
| Reread fails | Error notice, no total |
| Cron or another device changed a payment, tab reopened | Skeleton, then the new total |

## 5. Tile and wording

«Oggi / proposta» sketch: [page](https://claude.ai/artifact/FCSV4Yd58HBTHjAzetkuNb), invented figures (K15). Same tile, columns, sizes and colours.

| Element | Oggi | Proposta |
| --- | --- | --- |
| Second column | Dividendi | Proventi. Gross, with «netti +1,85%» under it, `text-[11px] text-muted-foreground`, no line without payments |
| Under the name (D-REN75) | Nothing | `text-[11px]`, muted: «Guadagno sul costo» when `basis` is `cost`, then the payments left out. Joined by « · » |
| Total not available | Row missing, or a wrong number | «—» in the figures and the reason under the name |
| Aside | «5 posizioni» | «4 posizioni, 1 senza dato» |
| Reading | In media +10,6% sul capitale investito; … | Insieme +4,7% sul totale speso negli acquisti; … |
| Reading, one row | In media +5,0% sul capitale investito. | +5,0% sul totale speso negli acquisti. |

- **Payments left out**: «esclusi 50,00 € incassati prima della prima operazione». Without a reliable amount: «escluso 1 provento incassato prima della prima operazione» or «esclusi N proventi incassati…».
- **Reasons**: «Non disponibile: » plus REN5's text for the same `MissingData`, one source, or «nessuna operazione registrata.» / «le operazioni registrate non sono coerenti.»
- **Footer**: «Plusvalenza: valore attuale e vendite, meno acquisti e commissioni. Proventi: dividendi e cedole lordi, sotto i netti. Le percentuali sono sul totale speso negli acquisti, riacquisti
  compresi, su tutta la storia registrata.» With at least one `cost` row add «“Guadagno sul costo”: parte da un costo registrato, non da tutti gli acquisti.»
- Below `tablet` only the total is shown, as today. The line under the name wraps, never truncated. «Chiusa» stays.
- With rows without a total only, the tile appears without a reading. Today's guard would hide it.

## 6. Acceptance cases

EUR, day 0 is the first operation. Columns: price, gross distributions, total, net distributions. Taxes at 26% unless stated.

| Case | Data | Today | Expected |
| --- | --- | --- | --- |
| REN6.1 | Buy 8 at 100. Gross 40, tax 10.40. Price 100 | 3.70% | 0, 40/800 = 5%, **5%**, net 29.60/800 = **3.70%** |
| REN6.2 | Buy 10 at 100. Gross 100. Buy 30 at 100. Price 100 | 7.40% | 0, 2.50%, 100/4000 = **2.50%**, net 74/4000 = 1.85% |
| REN6.3 | Opening position of 10 at $100 with `priceEur` 100. Gross $30 = €27. Now $120 = €110 | 12% | No figure, «il cambio della posizione iniziale è incerto» |
| K4 two holdings | Buy 1000, gross 100, sell 1000, buy 1000. Price flat | 0% | 0, 100/2000 = 5%, **5%**, net 3.70%. YOC: the payment before the repurchase still counts nothing |
| K5 dollars (R08) | Buy 10 at $100 = €80. Gross $125 = €100, tax $25 = €20. Now $100 = €80 | 8% | 0, 100/800 = 12.50%, **12.50%**, net 80/800 = **10%** |
| K6 fees and sale | [REN5.1](ren5.md#6-acceptance-cases): −1010, +475, gross 30, worth 660 | 17.07% | 125/1010 = 12.38%, 30/1010 = 2.97%, **15.35%**, net 22.20/1010 = 2.20%. Never 13.37% + 2.97% |
| K7 closed | Buy 1000, sell 1080 on 180, gross 20 on 190. Read on day 900 | 9.48% | 8%, 2%, **10%**, net 1.48%, «Chiusa» |
| K8 opening position | Opening 10 at 100. Gross 50 the day before, gross 30 after. Price 120 | 25.92% | 20%, 3%, **23%**, net 2.22%, «Guadagno sul costo · esclusi 50,00 €…» |
| K9 split abroad | Buy 10 at $100 = €90. Adjust to 20 at $50 = €40. Now €48 | 17.78% | 960 − 900 = 60, **6.67%** |
| K10 fee only | Buy 2000 plus 10, now 1960, no payment | −1.99% | −50/2010 = −2.49%, 0, **−2.49%**, no «netti» line |
| K11 net missing | K5 without `netAmountEur` | 12.50% | **12.50%**, no «netti» line |
| K12 gross missing | Net 74 alone, in EUR | A number | No figure, «l’importo lordo in euro di un provento manca o non è coerente» |
| K13 old euros | REN6.1 with `netAmountEur` 25 and `grossAmountEur` 35 left over | 3.13% | Same as REN6.1 |
| K14 reading | A: 10 000 → 10 100. B: 100 → 200 | +50.5% | 200/10 100 = **+1.98%** |
| K15 sketch | REN6.2, K8, K7, REN6.3, K10 together | Mean +10.6% | (100 + 230 + 100 − 50) / (4000 + 1000 + 1000 + 2010) = 380/8010 = **+4.74%**, 4 rows and 1 without a total |
| K16 Italian day | Payment at 2025-12-31T23:00Z = 1 January in Italy. Now 2025-12-31T22:30Z, then 23:30Z | Counted both times | Not counted, then counted. Same with the server in UTC and in Europe/Rome |
| K17 invalid ledger | One instrument sells more than it holds, another is REN6.1 | First vanishes | First has a reason, second 5%, answer 200 |
| K18 bounds | K6 with `startDate`, `endDate` or `assetId` | — | Same totals. The bounds narrow only `period` |

**Route fixture** (`dividendStatsRoute.test.ts`). Eni: 1200 paid, worth 1500, gross 25 + 26: 25%, 4.25%, **29.25%**, net 37.74/1200 = 3.145%. Saipem: 2000 paid, 2400 sold, gross 40: 20%, 2%,
**22%**, net 1.48%, closed. Apple and the BTP have payments and no operations: two reasons. In the captured JSON only the total block may change, checked key by key against the old one.

**Same number on two screens.** Unit: on every case of REN5 § 6, `computeInstrumentTotal` equals the total of `computeInstrumentReturn`. e2e: REN5's instrument with a fee, a coupon and an
opening position shows the same percentage in Movimenti and in Dividendi › Dettaglio, before and after an edited payment.

**YOC unchanged.** On K4 and on the fixture, YOC, current yield and growth are identical before and after.

«Today» was computed with the code of `7edb8a0d`, whose old route is untouched. The expected figures were worked out by hand and, for the totals of REN6.1–3 and K4–K9, matched by REN5's module.

## 7. Declared limits

- All of [REN5 § 8](ren5.md#8-declared-limits), old quotes and approximate opening costs included.
- The combined figure counts reinvested money again, like D-REN11: selling and buying back 1000 makes 2000 spent. It has no time dimension: it says how much was earned, not how fast.
- Payments and operations are two reads of the same request. A write from another device between them can show a mixed total until the next opening.
- A tab left open across midnight keeps the total of its last read.
- A payment document without a payment date would count today here and not at all in Movimenti.
- `Dividend.costPerShare` keeps being written: only the payment's own detail window still reads it.

## 8. Files, delivery and gates

`lib/utils/instrumentReturn.ts`, `app/api/dividends/stats/route.ts`, `types/dividend.ts`, `lib/utils/dividendAnalytics.ts` (`summarizeTotalReturn`), `lib/utils/dividendiNarrative.ts`
(`describeTotalReturn`), `lib/utils/dialogNarrative.ts` (reasons exported), `components/dividends/{DividendiDettaglio,DividendTrackingTab}.tsx`, `lib/hooks/{useDividendStats,useAssetTransactions}.ts`.
Delete `computeDividendReturnPercentage`, `resolveLedgerAssetValueEur`, `computeAssetTotalReturn`, `AssetTotalReturn` and their tests, once no reader is left.
Docs: `doc/guide/cashflow-dividendi.md` (the total is no longer scoped to the current holding), `doc/guide/registro-operazioni.md` (the two paths), `README.md` (Total Return per Asset).

Before the code: reread REN5 as merged. If its names or rules differ from § 2, update this file first.
Failing regressions first, with the arithmetic in comments. Then `tsc`, ESLint, Vitest in both timezones, `e2e/cashflow.dividendi*.spec.ts`, `perf:build` and `perf:budget` (Cashflow is close to its cap).
A new Claude session reviews the diff. On the Mac: the tile at 1440, 768 and 390 with a migrated, a closed and an unavailable instrument.

## 9. Questions for the review of the diff

1. Is there a history where `computeInstrumentTotal` is right for Movimenti and misleading as a row of this list?
2. Is Σ gain / Σ spent the honest single figure for the list, or should the line have none?
3. Can an old total still be painted after § 4?
4. Does moving the total to gross leave a text of the tab that still says net?
