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
**D-REN55–64 and all the cases are approved** by Giorgio, 2026-12-26. Codex's critique and the check of its corrections are integrated (§ 9). The code starts on his go.

## 1. Outcome and scope (AFU)

In Patrimonio › Movimenti, «Rendimento totale» and XIRR answer one question: what did this instrument earn, before tax,
since its first recorded operation? They include every purchase, sale and repurchase, gross dividends and coupons, and every
commission once. A figure that the records cannot support is not shown, and a line says why.

| Example | Today | After |
| --- | --- | --- |
| Buy 1000 plus 10 of fees, worth 1000 after a year | Total 0%, XIRR −0.99% | Both −0.99% |
| Flat price, gross dividend 100 on 1000 | Total 0% | +10% |
| Migrated position, cost 1000, worth 1200 | XIRR dated from the migration | «Guadagno sul costo» +20%, no XIRR |

**Included**: the three figures of Movimenti, their labels and explanations, the reads they need, and the EUR amounts that editing a dividend leaves behind (§ 2.5).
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
| Distribution | +gross in euros, § 2.5 | Payment |
| Open position | +quantity × EUR price | Today |

- Convert each leg **once**, at source precision, with a new `toCents` in `cents.ts` that shares the tolerance of `roundToCents`. Total and XIRR use the
  same integers. Never sum rounded euros.
- Days are Italian civil days. Offsets are differences between those dates, never milliseconds divided by 24 hours.
- Withheld tax is ignored: the figures are before tax. Fees come from the trade only. Their linked Cashflow row is never read.
- A distribution counts if its payment day is from the first operation to today, both included. Announced payments do not count.

### 2.2 Total

`gain = Σ legs − corrections` and `percentage = gain / (Σ purchases with fees + corrections)`. `corrections` is zero except in § 2.4.
The denominator grows with every purchase, repurchases included (D-REN11). If it is not positive there is no total.

Check in tests, on ledgers without adjustments: gain = realized + unrealized of `replayTransactions` − purchase fees + gross distributions,
within one cent per leg. After the split of a foreign instrument the identity does not hold (I2, § 8).

### 2.3 Dates and XIRR

- **Opening** is the first operation. **End** is today for an open position, otherwise the later of the last sale and the last
  counted distribution (D-REN58). A closed instrument therefore gives the same figure whenever the window is opened.
- **Invested days** are the days that end with a positive quantity, by Italian date, the last day of the span excluded. A sale and a repurchase on the same day leave no
  day without units, and a purchase resold the same day adds none. The replay order does not change.
- **Idle days** are the span minus the invested days: pauses between holdings and the wait for a distribution after the last sale.
- `solveDatedXirr` receives the legs at their real dates, the full span and `includeAnnual`.

| Invested days | Figure (D-REN57) |
| --- | --- |
| 365 or more | «XIRR», annual, beside the cumulative total |
| Fewer, idle days at most 10% of the span | «XIRR del periodo», `periodReturn`, never annualized |
| Fewer, more idle days | None: `periodReturn` would also compound the time out of the market |

The last row is not cosmetic. Two ten-day holdings that earned 1% each, about three years apart, give a `periodReturn` of +173%. One day of
holding followed by a dividend a month later gives +64% on a total of 2% (A18). At 10% the distortion is small: 2% becomes 2.22%.

### 2.4 What the records can support

Coverage is `complete`, `costOnly` or `unavailable`, and never improves during the life of a ledger.

**Opening position (D-REN56).** Any `isBaseline` trade makes the ledger `costOnly` for its whole life, also after a full sale and a
repurchase. The total becomes «Guadagno sul costo» with the same formula. There is no XIRR.

**Adjustments (D-REN59).** An adjustment moves no money. The module keeps its own **economic cost** of the open position in euros, separate from the
replay: purchases add quantity × `priceEur`, sales remove their average share, fees stay out. An adjustment multiplies it by
the ratio between the new and the old **native** cost (quantity × average cost), and the difference enters `corrections`.

| Adjustment | Economic cost | Coverage |
| --- | --- | --- |
| From zero to zero | None | Unchanged |
| Clears a positive quantity | None | `unavailable` |
| Opens a position from zero, or the old native cost is zero | Quantity × `priceEur` of the adjustment | `costOnly` |
| Quantity **and** average cost each moved by more than 0.1%, native cost unchanged within 0.1%, limit included (a split) | Unchanged, no correction | Unchanged |
| Any other | × new / old native cost | `costOnly` |

The first row that applies wins.

- Each factor must move by more than the tolerance (Giorgio, 2026-12-26, on Codex's finding B1): a quantity corrected by a hair with its average cost
  retyped at two decimals is a correction. A split moves both by a lot. Case A9e.

- The ratio keeps the exchange rate paid at purchase. The replay instead resets the cost at the rate of the adjustment day, so its euros cannot be the base.
- Reducing the quantity to a positive number **corrects the record**: it is not a loss. The app defines an adjustment that way and books no result for it.
- An adjustment to zero may be an error corrected, a transfer or a loss. The ledger does not say which, so total and XIRR are withheld. «P&L realizzato» stays.

**Earlier distributions (D-REN55).** Receipts paid before the first operation may belong to units sold before the ledger existed. They stay out
and their sum is named. They do not remove the XIRR of a complete ledger, which measures the recorded operations.

### 2.5 Amounts in euros and missing data (D-REN60)

**Gross of a receipt**, in a new helper of the module. `distributionGrossEur` stays as it is for Rendimenti until REN17b.

1. Native gross: `grossAmount`, otherwise `netAmount + taxAmount` when the tax is recorded. The net alone is not a gross.
2. In EUR the native gross **is** the amount, even if a `grossAmountEur` exists: it may be left over from another currency.
3. In a foreign currency use `grossAmountEur`. If the record has an `exchangeRate`, gross × rate must agree within one cent.
4. A record without a currency is inconsistent, not in euros.

**Writer.** `updateDividend` drops undefined fields, so a payment moved from dollars to euros keeps its old euro amounts. It also stores new dollars beside old euros
when the conversion fails. The cron and the payment update after a trade use it too, so it must not stop them:

| Save | Euro fields |
| --- | --- |
| In EUR | The four conversion fields are deleted |
| Foreign, conversion available | Rewritten together, as today |
| Foreign, conversion failed, same currency, rate stored | Recomputed with the stored `exchangeRate` |
| Foreign, conversion failed, same currency, no rate | Deleted, as on creation. REN5 withholds the total |
| Conversion failed and the currency changed, possible only from the form | The save fails: «Cambio non disponibile: il pagamento non è stato modificato. Riprova più tardi.» |

The amounts converted are those of the document at the moment of the write. A save that carries the whole payment (currency, gross and tax) wins over the one before it. A save of only some
amounts that finds the others changed since the route read them is refused with 409: «Il pagamento è stato modificato nel frattempo: riaprilo e ripeti la correzione.» The net follows a gross or
a tax changed without it.

The total and the XIRR are both withheld, with their reason, when:

| Condition | Why |
| --- | --- |
| Counted receipt without a gross, or with a missing or inconsistent conversion | Today's helper would add net amounts, dollars or old euros |
| Open foreign position without `currentPriceEur`, or any open position without a positive price | `unitPriceEur` falls back to the native price |
| Foreign opening position with a positive `priceEur` equal to `pricePerUnit` | It may be the migration's last resort, which stored the native cost as euros, or a real exchange rate of 1. The record cannot tell, and the line says «incerto» |
| An adjustment cleared the position | § 2.4 |
| The ledger replay fails | No partial figures, as today |

Add `currency` and `exchangeRate`, optional, to `DividendReceipt` and its client reader.

### 2.6 Solver outcomes (D-REN61)

| `status` | Shown |
| --- | --- |
| `unique` | The figure of § 2.3. If only the annual conversion is `unresolved`, no XIRR and the «unresolved» line |
| `multiple` | «XIRR non univoco: più di un tasso spiega questi movimenti.» |
| `noRoot` | «XIRR non calcolabile: nessun tasso spiega questi movimenti.» |
| `unresolved` | «XIRR non disponibile: il calcolo non ha raggiunto un risultato certo.» |
| `insufficientDates` | Nothing: the position was opened today |
| `indeterminate` | «XIRR non calcolabile: ogni giorno le entrate pareggiano le uscite.» |
| `invalidInput` | Nothing on screen, `console.warn` without amounts |

Never fall back to the old solver or to the total's percentage under the XIRR label.

## 3. Reads and refresh (D-REN62)

**Rule: total and XIRR come from one read of instrument, trades and payments, made on the server after the window opened and after the last trade.** The shared queries do
not give this. React Query reuses a first request that is still pending and keeps answers fresh for five minutes. `getDocs` succeeds with the old documents on disk when
the server is unreachable (`persistentLocalCache`).

- A new reader fetches the three together with `getDocFromServer` and `getDocsFromServer`, as `expenseTotalsClient.ts` does. Without a server it **fails**: line 2 with «Riprova».
  Payments and trades are filtered by `userId` and `assetId`, equalities only, so no new index or rule.
- It runs once the ledger verdict is `ready`. Its key holds owner, instrument, an identifier new at every opening, the ledger's `dataUpdatedAt` and today's Italian date.
  Every opening, trade or change of day is a **new key**: an answer to an older request lands on a key nobody reads. `gcTime` is 0 and the prefix is outside the persisted ones.
- It runs on an empty ledger too. The rows can be a cached empty list, read before another device registered the first purchase: «Nessuna operazione registrata» waits for this
  read to confirm it, and a failed read says that the ledger was not reread, with «Riprova».
- If its trades differ from the rows on screen (ids and `updatedAt`), the rows are old: ledger and assets are invalidated, once per opening. If they still differ, line 2.
- The three trade mutations invalidate in `onSettled`, not only `onSuccess`: a saved trade whose answer is lost is reread too.
- Today's Italian date is state, updated at midnight and when the app becomes visible again. It also feeds the calculation.
- The trade is saved and its payments are updated on the server **before** the response, so the read that follows sees both.

| Writer | Why the next figure is right |
| --- | --- |
| Trade, from any dialog | Ledger reread, new key |
| Dividendi, coupon scheduling in `AssetDialog`, cron, another device | New key at the next opening, trades and payments of the same moment |
| First migration of the ledger | `assets/page.tsx` also invalidates `assetTransactions.all`: today the empty list can survive it |

`resolveLedgerViewState` keeps deciding rows and trade actions from assets and trades alone. A separate verdict covers the figures:

| Read of the figures | «P&L realizzato» | Total and XIRR | Trade actions |
| --- | --- | --- | --- |
| In flight or paused | Hidden with the others | Hidden | Allowed |
| Failed | Shown | Hidden, line with «Riprova» | Allowed |
| Current | Shown | Shown | Allowed |

The three figures appear together, once, after a trade. No old total may be painted between the reads.

**Payments follow the ledger as it is when they are written.** The update of a payment after a trade, and the cron's recheck, read payment, instrument and ledger in the
transaction that writes, so of two trades saved together the slower one cannot put back the older quantity. A payment corrected by hand or paid meanwhile is left alone.
If the transaction cannot settle, `paymentsSynced` is false. The Cashflow row too is written on the payment as its own transaction reads it, never on the copy the cron
listed, and the same transaction checks that the payment is still due in that run: a payment corrected, paid, moved to another day or removed meanwhile is paid as it is now, or not at all. The exchange rate is asked outside the transaction.

**What is not guaranteed.**

- Another device that opens the window in the moment between a trade and the update of its payments can see the new ledger with the old payment, until its next opening.
- A payment changed elsewhere while the window stays open on the same day appears at the next opening. A live subscription is not worth its cost here.
- Figures describe the **recorded** payments. After a trade, the server updates the payments due today or later. If that step fails the trade is still valid: the response
  carries `paymentsSynced: false` and a notice says «Operazione salvata. I proventi in calendario di questo strumento non sono stati aggiornati: controllali in Dividendi.»
  The total can use the old payment until it is corrected. The evening cron rechecks it only when a dividend category is set.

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
- **«Guadagno sul costo», explanation**: the same, opened by «Parte dal costo della posizione iniziale.» For a foreign currency add «Quel costo in euro è
  approssimato: il cambio dell’acquisto non è noto.» With an adjustment instead of an opening position: «Tiene conto del costo corretto con una rettifica.»
- **XIRR, explanation**: «Tasso annuo che spiega acquisti, vendite e proventi alle loro date, commissioni comprese e tasse escluse.»
  Under 365 days: «Rendimento del denaro investito, dalle date reali. Sotto i 365 giorni non viene annualizzato.»

| Order | Reason | Line |
| --- | --- | --- |
| 1 | Missing data | «Rendimento non disponibile: l’importo lordo in euro di un provento manca o non è coerente.» · «…manca un prezzo in euro.» · «…il cambio della posizione iniziale è incerto.» · «…una rettifica ha azzerato la posizione senza una vendita.» · «…il costo registrato è zero.» |
| 2 | Figures not read | «Rendimento non disponibile: operazioni e proventi non sono stati riletti.» with «Riprova» |
| 3 | Opening position | «XIRR non disponibile: la posizione iniziale non ha la data d’acquisto.» |
| 4 | Adjustment, `costOnly` | «XIRR non disponibile: una rettifica ha cambiato il costo senza un acquisto o una vendita.» |
| 5 | Idle days over 10%, under 365 invested days | «XIRR non disponibile: meno di 365 giorni investiti e troppi giorni senza quote.» |
| 6 | Solver outcome | § 2.6 |
| 7 | Earlier distributions | «Esclusi {x} di proventi incassati prima della prima operazione.» If one has no reliable euro amount: «Esclusi N proventi incassati prima della prima operazione.» They never withhold the total |

Only the first of rows 1–6 is shown. Row 7 can follow it.

## 5. Shared code and delivery (D-REN63)

- `computeAssetTotalReturn` and the dividends route **stay as they are**. REN6 moves the route to the new module and deletes the old function.
- Delete `buildXirrFlows`, `computeAssetXirr`, `ledgerSpanDays` and `MIN_ANNUALIZABLE_DAYS`: Movimenti is their only caller.
- Until REN6 ships, Dividendi can show another total for the same instrument, because it counts net amounts, a percentage per payment on the current
  position, and no purchase fees. A regression pins its figures until REN6, which follows immediately.
- `realizedPnlEur`, the average costs and `saleTax.ts` do not change by a cent. F1 in § 6 is run before and after the change.

Files: `instrumentReturn.ts` (new), `assetTransactionUtils.ts`, `cents.ts`, `dialogNarrative.ts`, `ledgerViewState.ts`,
`performanceAttribution.ts` (type), `dividendReceiptsService.ts`, `queryKeys.ts`, a reader and hook for the figures, `dividendService.ts` (writer),
`app/api/dividends/[dividendId]/route.ts` (message), `assetTransactionUseCase.ts` (`paymentsSynced`), `useAssetTransactions.ts` (`onSettled`, notice), `app/dashboard/assets/page.tsx`,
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
| A9c small correction | Cost 100 000, average cost alone corrected so that it becomes 100 090, worth 100 090 | **0**, line 4. Not a split: the quantity did not change |
| A9d small quantity correction | Buy 10 000 at 10, adjust to 10 009 at 10, price still 10 | 100 090 − 100 090 = **0**, line 4. Not a split: the average cost did not change. Never +90 |
| A9e both corrected by a hair | Buy 10 000 at 10.001, adjust to 10 009 at 10.00, price still 10 | 100 090 − 100 010 − 80 = **0**, line 4, no XIRR. Never +80 |
| A9f the limit | Buy 1000 at 100, adjust to 2000 at 49.95 or 50.05, price equal to the new average cost, day 365 | Splits: **−100, −0.10%** and **+100, +0.10%**, with XIRR. At 49.9495 and 50.0505: **0**, line 4 |
| A10 correction | Buy 10 at 100, adjust to 12 at 100, now 12 at 110 | 1320 − 1200 = **120, 10%** «sul costo», line 4. Never 32% |
| A11 earlier coupon | REN5.3 with gross 50 the day before the opening position and gross 30 after it | 230 = **23%**, line 3 and «Esclusi 50,00 €…» |
| A12 announced | REN5.1 with a coupon of 40 paid tomorrow | Unchanged, **155** |
| A13 dollars | Gross $20 without a EUR amount | No total, no XIRR, line 1. «P&L realizzato» present |
| A14 baseline, later trades | REN5.3, then buy 500 and sell everything for 1800 | 1800 − 1500 = **300, 20%**, still no XIRR |
| A15 midnight | A4, bought at 2025-12-31T23:30Z = 1 January 2026 in Italy. Now 2026-12-31T12:00Z, then 23:30Z | **364** days, period +10%. Then **365**, annual +10%. UTC dates would already give 365 |
| A15b clock change | A4, bought at 2026-03-28T23:30Z = 29 March, winter time. Now 2027-03-28T21:30Z, then 22:30Z = 29 March, summer time | **364**, period +10%. Then **365**, annual +10%, although only 364.96 × 24 hours have passed. Both in UTC and Europe/Rome |
| A16 opened today | Buy 1000, worth 1000, same day | **0, 0%**, no third cell, no line |
| A17 no rate, position open | Buy 1000, sell 1100 on 365. On 730 buy 20 000, worth 19 600 | 20 700 − 21 000 = **−300, −1.43%**. 1000z² − 1100z + 400 has discriminant −390 000: line «nessun tasso» |
| A18 tail | Buy 1000, sell 1010 on day 1, gross 10 paid on 31 | **20, 2%**. 30 idle days of 31: line 5, never +64.46% |
| A19 cleared | Buy 10 at 100, sell 4 at 120, adjust to 0 | No total, no XIRR, line 1. «P&L realizzato» **+80** |
| A20 split, sale, correction | Buy 10 at $100 worth €90. Adjust to 20 at $50 worth €40. Sell 10 at €50. Adjust to 11 at $50 worth €40. Now 11 at €50 | Economic cost 900, 900, 450, 495: correction 45. 500 + 550 − 945 = **105, 11.11%** «sul costo» |
| A20b same, no sale | Buy and split of A20, then adjust to 22 at $50 worth €40. Now 22 at €50 | 1100 − 990 = **110, 11.11%**. Never 120 or 220 |
| A21 edited payment | On a cost of 1000 flat, gross $100 stored as €90, edited to €120 | **120, 12%**, also on a record that still holds the 90 |
| A21b rate not available | Gross $100 stored as €90 at 0.90, edited to $120 while the conversion fails | Stored rate: €108. On a cost of 1000 flat **108, 10.8%**. From $ to £ instead: the save fails, nothing changes |
| A22 gross absent | On a cost of 1000 flat, net 74 and tax 26 in EUR. Then net 74 alone | **100, 10%**. Then no total, line 1 |
| A23 rate of 1 | Opening position of 10 at $100, `priceEur` 100, worth 1100 | No total, line «incerto» |
| A24 earlier, no rate | A11 with the earlier coupon of $50 and no euros | 230 = **23%**, line 3 and «Escluso 1 provento incassato prima della prima operazione.» |
| A25 resold every time | Buy and sell for 100 on day 0, again on day 10 | **0, 0%**. No invested day out of 10: line 5 |
| A25b flat every day | Day 0 buy 20 at 10 and sell 10 at 20. Day 10 sell the other 10 at price 0 (unit test) | **0, 0%**, 10 invested days, line «pareggiano» |
| I1 opening, tail, rebuy | Opening position 10 at 100. Sell all at 110 less 5 on 30, gross 50 on 40, buy 5 at 120 plus 5 on 100, now 5 at 130 | 1095 + 50 + 650 − 1605 = **190, 11.84%** «sul costo», line 3. Realized **+95** |
| I2 split abroad, sale, fees | Buy 10 at $100 worth €90 plus 10. Adjust to 20 at $50 worth €40. On 365 sell 10 at €55 less 5, 10 left at €50 | 1045 − 910 = **135, 14.84%**, XIRR **14.84%**. Realized stays **+145** |
| I3 same-day rebuy | Buy 1000, sell 1100 and rebuy 1100 on 365, worth 1210 on 730 | 210 / 2100 = **10%**, XIRR **10%**, 730 invested days |
| F1 tax sentinel | REN5.1 | Average cost **100**, realized **+75**, taxable gain **+80**, tax at 26% **20.80**, unrealized **+60**, before and after |

Codex recomputed REN5.1–A16 with its own bisection and confirmed every figure. A17–A20b, I1–I3 were recomputed here with a separate script.
A5, A7 and REN5.1–2 were recomputed with the merged solver and the residual checked on the original flows. A5 also has an independent bisection.

**e2e.** The totals of the FIX Movimenti cases stay equal. Their third figure changes, because it was a copy of the total. Independent bisection
from the trades of `assets.movements.spec.ts`, over 82 days: case 1 **+20,00% · +18,88% · +27,26%**, case 2 **−19,51% · −18,92% · −24,63% · −24,35%**.
Case 3 has exactly 365 days and keeps its XIRR. Add one instrument with a fee, a coupon and an opening position.

`watchSummaries` today requires locked actions whenever the figures are hidden. It must tell the two waits apart: locked while the ledger is read, free while only the receipts are.

**Refresh.** A trade due to change today's payment must be **backdated before the entitlement day**: a purchase made today does not move it.

| Sequence | Expected |
| --- | --- |
| First receipts read still pending with 100, save a trade that makes it 200, then the old answer arrives | 100 is never painted with the new ledger |
| A second trade while the receipts of the first are pending | The first answer never restores its total |
| Receipts read fails after a trade, then «Riprova» succeeds | Only «P&L realizzato», actions free. Then one complete appearance |
| Coupon 100 → 200 in Dividendi, immediate return to Movimenti | The old amount is never painted |
| Payment changed by a server write within five minutes, window reopened | New amount |
| Window open across Italian midnight, payment of 100 due the new day | Total moves by 100 without a reload |
| Figures read with 100, server unreachable after a trade that makes it 200 | Only «P&L realizzato» and «Riprova». Never the 100 kept on disk |
| Another device adds 10 backdated units and the payment goes 100 → 200, window reopened within five minutes | Rows and total both new: 200 / 2000 = 10%. Never 20% |
| Another device registers the first purchase, window reopened within five minutes on a cached empty ledger | Row and total: 1100 + 50 − 1000 = 150, 15% |
| Two backdated purchases saved together, 10 → 20 → 30 units, the first update of the payment ends last | Payment on 30 units, 300. Never 200 |
| Trade saved, its answer lost | Ledger reread, new figures |
| Cron on a payment in dollars with a new quantity, conversion down | Euros at the stored rate, Cashflow row created |
| Trade saved, update of the payment fails | Trade valid, notice shown, figures on the recorded payment |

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
- The euro cost of a foreign opening position is approximate, as in Patrimonio's G/P: the rate of the real purchase is unknown, and editing the position can recompute it.
- After the split of a foreign instrument, the replay resets the euro cost at that day's rate. «P&L realizzato», G/P and the tax estimate follow it, so they can disagree with
  the total (I2: 145 realized, 135 in total). Correcting the replay would change taxes and is a separate task.
- A foreign opening position whose rate really was 1.0000 loses its total until the position is saved again with another rate.
- An opening position without an average cost was recorded at that day's market price. Its gain starts there, and the record does not say so.
- A provisional inflation-linked coupon counts at its provisional amount until it is updated.
- A bond that matured but was not recorded as sold is still an open position.
- An adjustment entered with a rounded average cost can miss the 0.1% tolerance and lose the XIRR. Entering more decimals restores it.

## 9. Critique and disposition

Codex, round 1 on `31b610b`, 2026-12-26. Verdict: approvable with corrections. All the figures of § 6 and of the e2e confirmed. The code claims behind B3–B6 were checked here on the sources.

| Finding | Class | Disposition |
| --- | --- | --- |
| B1 Adjustment to zero | Blocking | Accepted. Coverage `unavailable`, A19. A reduction to a positive quantity stays a correction, now stated |
| B2 Base of a correction after a split | Blocking | Accepted. Separate economic cost, scaled by the native cost, A20 and A20b |
| B3 Old euros after an edit | Blocking | Accepted. Precedence and check in § 2.5, writer fixed, A21 |
| B4 Pending first read reused | Blocking | Accepted. New key per opening and ledger read. Completed by V1 |
| B5 Payment update fails after a trade | Blocking | Accepted with the second remedy offered: guarantee limited to recorded payments, plus a notice |
| B6 Cache and other writers | Blocking | Accepted. Read at every opening and change of day. No live subscription, declared in § 3 |
| C1 Rate of exactly 1 | Realistic corner case | Accepted in the wording, A23. Provenance is **not** stored: opening positions come almost only from the migration, already run |
| C2 Small correction of the average cost | Realistic corner case | Accepted. A split needs a changed quantity, A9c |
| C3 Tail after the sale | Realistic corner case | Accepted. One rule on idle days for pauses and tails, A18 |
| C4 Excluded payment without euros | Realistic corner case | Accepted. The line counts them, A24 |
| C5 Net without gross | Realistic corner case | Accepted, A22 |
| C6 Same-day sale and repurchase | Realistic corner case | Accepted. End-of-day quantity, I3 |
| C7 Rate of the opening position | Realistic corner case | Accepted. Wording of §§ 4 and 8 |
| C8 Late invalidation in Dividendi | Realistic corner case | Solved by B4's remedy: Movimenti no longer depends on that refresh |
| C9 Midnight | Realistic corner case | Accepted. The Italian date is reactive |
| N1, N2, N3 | Nit | Accepted: § 6 e2e, A15 and A15b, `indeterminate` in § 2.6 and A25 |

**Check of the corrections**: Claude, new session, on `8b98da0`, 2026-12-26, chosen by Giorgio instead of Codex. B1, B2, B3 solved, B5 with another notice, B6 in part, B4 not. All recomputed figures confirmed.

| Finding | Class | Disposition |
| --- | --- | --- |
| V1 `getDocs` answers from disk without a server | Blocking | Accepted. Server-only read |
| V2 Small quantity correction taken for a split | Realistic corner case | Accepted. Both quantity and average cost must change, order of the rows stated, A9d |
| V3 Fresh payments with a cached ledger | Realistic corner case | Accepted, with another remedy: the three are read together instead of rereading the shared queries at every opening |
| V4 Notice names a payment that may not exist | Realistic corner case | Accepted. New text |
| V5 A failing save stops the cron | Realistic corner case | Accepted, with another remedy: stored rate instead of an error, so the Cashflow row is still created. A21b |
| Nits: A25, last day, missing currency | Nit | Accepted |

This last text has not been reviewed: the review of the diff covers it.

Answers to the four questions: the invested-days floor holds; the equality of prices can reject a legitimate position (C1); `noRoot` can occur with a small loss (A17);
some writers were missing (§ 3). Rendimenti keeps its own cache of receipts and its five-minute freshness: REN17b must decide on it.

Codex, review of the code on `8b57ea8`, 2026-12-26. Verdict: approvable with corrections. Figures of § 6 recomputed, tax invariance confirmed.

| Finding | Class | Disposition |
| --- | --- | --- |
| B1 Tolerance on each factor, not in D-REN59 | Blocking | Decided by Giorgio: the code stays, D-REN59 and § 2.4 now say it. A9e |
| B2 The exact 0.1% limit fails on one side | Blocking | Fixed. A9f |
| B3 A cached empty ledger is never checked | Blocking | Fixed, § 3 |
| B4 Euros converted on a superseded payment | Blocking | Fixed, § 2.5 |
| B5 Two concurrent updates restore the old payment | Blocking | Fixed, § 3 |
| C1 The net does not follow a gross changed alone | Older than REN5 | Fixed with B4, same function |

Codex, check of the fixes on `30ba3cd`, 2026-12-26. B1, B2, B3 and C1 closed.

| Finding | Class | Disposition |
| --- | --- | --- |
| B4 A partial edit can be superseded between the route's read and the first transaction | Blocking | Fixed: the save compares with the amounts the route read |
| B5 The cron pays the copy it listed when the recheck answers «unchanged» | Blocking | Fixed: it reads the payment again, and the row is written on the stored one. An edit saved while the cron writes the row reaches the row too |
| T1 The in-memory transactions can lose a write | Medium, tests only | Fixed: version taken with the snapshot, check and writes in one step, `adminFake.test.ts` |

Codex, second check on `8d6c888`, 2026-12-26. B4 and T1 closed.

| Finding | Class | Disposition |
| --- | --- | --- |
| B5.1 A payment moved to tomorrow after the cron's last check is credited today | Blocking | Fixed: `payDividend` asks `isPayable` of the payment its transaction reads |
| B5.2 A failed read after the save makes the PUT answer 500 | Blocking | Fixed: everything after the save is non-blocking, as before |
| B5.3 The cron reports the amount and the count of its own copy | Medium | Fixed: it reports what the transaction wrote. `dividendPaymentDay.test.ts` |

## 10. Implementation notes (2026-12-26)

- **Reading id.** The read is keyed by opening and by each return of the ledger's verdict to `ready`, beside `dataUpdatedAt`: two reads can share a millisecond.
- **Where the refresh sequences run.** e2e: payment and trade written elsewhere, Italian midnight, server unreachable then «Riprova», lost answer,
  payments not updated (simulated answer), backdated purchase that raises today's payment. Vitest: late answer of an earlier reading, conversion down.
  A coupon edited in Dividendi goes through the same read as the payment written elsewhere; no e2e crosses the two pages.

## 11. Gates

Failing regressions first, with the arithmetic in comments. Then `tsc`, ESLint, Vitest in both timezones, `e2e/assets.movements.spec.ts`, `perf:build` and
`perf:budget`. Codex reviews the diff. On the Mac: Movimenti at 1440 and 390 on a complete, a migrated and a closed instrument.
