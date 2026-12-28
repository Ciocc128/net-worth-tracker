# Registro operazioni (Asset Trade Ledger)

> **Quando aprire questa guida** — chi tocca `lib/utils/assetTransactionUtils.ts`, `lib/server/{assetTransactionUseCase,tradeFxService}.ts`, `app/api/asset-transactions/*`, `components/assets/{TransactionDialog,AssetMovementsDialog}.tsx`. Esercizio: `__tests__/assetTransactionWriteTx.test.ts`. In `doc/guide/convenzioni.md` resta lo stub con l'essenziale; qui c'è la regola completa. File: § *Files*, sotto.

## Files

Moved here from `CLAUDE.md` → *Key Files* on 2026-09-19.

- **Asset trade ledger**: engine `lib/utils/assetTransactionUtils.ts` + `types/assetTransactions.ts`; server `lib/server/{assetTransactionUseCase,tradeFxService}.ts` (+ `backfillAverageCostEur`) + `app/api/asset-transactions/*` (incl. `backfill-average-cost-eur`); client `lib/services/assetTransactionService.ts`, UI `components/assets/{TransactionDialog,AssetMovementsDialog}.tsx` (+ pure `lib/utils/ledgerViewState.ts`, `lib/utils/instrumentReturn.ts`, `lib/hooks/{useInstrumentFigures,useItalyToday}.ts`, `lib/services/instrumentFiguresService.ts`, `lib/hooks/useSelectedInstrument.ts`; tests `__tests__/ledgerViewState.test.ts`, `e2e/assets.movements.spec.ts`); collections `assetTransactions`/`assetTransactionsMeta`
- **Suites to run after a change here — Asset Trade Ledger** (moved from `AGENTS.md` § Commands on 2026-09-30): **Ledger** `assetTransactionUtils`, `instrumentReturn`, `ledgerViewState`, `ledgerWindowsInstrument`, `dividendEuroFields`, `assetTransactionsRoutes`, `assetTransactionWriteTx`, `saleTax`, `cents`, `periodSales` · **Browser** `e2e/assets.sale-tax.spec.ts`, `e2e/assets.movements.spec.ts`

## Asset Trade Ledger

- Three trade types per asset — BUY / SELL / ADJUSTMENT — with an optional cash settlement that debits or credits a
  cash account atomically, so a settled trade is net-worth-neutral. `TransactionDialog` writes, `AssetMovementsDialog`
  reads (P&L, return, XIRR, per-sell realized % at the PMC of the trade). Feeds Rendimenti (invested capital, realized
  gains) and Dividendi (holding start).
### Engine (`lib/utils/assetTransactionUtils.ts`, pure and Firebase-free)
- ALL trade money-math lives here (replay, PMC, realized P&L, invested capital; an instrument's total and XIRR in `instrumentReturn.ts`, below); the service/route
  layer is a thin atomic writer. A new `AssetTransactionType` must update the replay switch, the zod schema AND
  `TransactionDialog`. **Neither PMC carries a purchase fee** (2026-10-21; the EUR one did until then) and a sell never moves them: the fee is a cashflow row of its own (§ Fee as a cashflow row).
  **The EUR side is the one the app measures against** (2026-09-07): `buildDerivedAssetFields` projects
  `averageCostEur` (= `costBasisEur / quantity`, fees excluded) onto the asset doc beside `quantity` and the native
  `averageCost`, and `lib/utils/costBasisEur.ts` is the ONE reader of the pair — doc/guide/patrimonio.md § Asset
  Pricing. `backfillAverageCostEur` (use case + route + the Patrimonio page's one-shot trigger) projects the field onto
  the docs written before it existed; it writes ONLY that field, and a ledger the replay rejects is counted in
  `skippedAssetCount`, never fatal.
- **The migration baseline (`isBaseline` BUY) NEVER stamps `holdingStartDate`**, and `replayTransactions` returning
  `holdingStartDate: undefined` means **leave the asset doc untouched** — never `deleteField()`, which would zero YOC for
  the whole portfolio.
- **Replay ordering is deterministic and internal** (date → baseline < buy < sell < adjustment → `createdAt` → `id`), and
  this same replay IS the pre-write validation: invalid histories throw `LedgerValidationError` with an Italian
  `userMessage` forwarded verbatim in a 422.
- **A trade date has ONE floor, the asset's own baseline, and the future as its only ceiling** (2026-09-13). Until then
  `assetTransactionsMeta.baselineDate` — the day the account opened the ledger — floored EVERY trade date in both
  dialogs and in `assertDateWithinBounds`, and on a new account that day is the first visit to Patrimonio, so «today»
  was the floor and no past purchase was recordable (a user's report: ENI shares bought in 2024 and 2025). Now the
  server checks only `assertDateNotInFuture`; a migrated asset keeps its baseline as the floor through the replay's
  `BASELINE_NOT_FIRST`, whose message names the day («Su questo asset le operazioni partono dalla posizione iniziale
  del 01/01/2024»), and `TransactionDialog` sets the input's `min` from the asset's OWN baseline (`existingTransactions`),
  never from the meta. The consequences are declared, not hidden: the Rendimenti flows read an instrument's first
  appearance as its entry (doc/guide/rendimenti.md § THE ENTRY MONTH); a settlement account is debited TODAY whatever
  the date, so with a date in a past month both dialogs replace the promise with a warning
  (`describeSettlementTiming`, `lib/utils/dialogNarrative.ts`); `holdingStartDate` moves back to the real purchase, so
  the registry's dividends after it count for YOC; realized P&L lands in the sale's fiscal year; the snapshots stay
  frozen photos (Storico does not rewrite history). Recording history BEFORE a migrated asset's baseline is not
  supported: the baseline is the frozen opening position, and the owner chose not to add a replacement story.
- **Every trade operation moves the instrument's OPEN dividends and coupons** (F09, 2026-11-18): after the commit of
  create, edit, delete and delete-all, `syncOpenPaymentsForAsset` (`lib/server/dividendLedgerSync.ts`) re-reads the
  quantity entitled at each open payment from the ledger (`entitledQuantity`: close of the day before the ex-date or
  the payment), deletes a payment left with none, recomputes the amounts of another quantity at the instrument's tax
  rate, and gives a bond with units back its next coupon and final premium. Outside the transaction, never critical:
  a failure is logged and the trade still answers 200; the cron re-checks on the payment day. A paid payment is never
  rewritten (listed by `npm run dividends:check`); a payment corrected by hand (`manuallyEdited`) is left alone.
  Spec: `doc/dividendi-quantita/README.md`.
- **`replayTransactions` replays ONE asset**, so `aggregateRealizedByYear`
  (same engine, consumed by `summarizeRealizedGains` → `PlusvalenzeTile.tsx`) must group by `assetId` FIRST: realized P&L is PMC-dependent
  per position.
- **Per-transaction derived data (a sell's own P&L %, PMC-at-trade) comes from `replayTransactionsWithEffects`**, never
  from re-running `replayTransactions` on every prefix (O(n²)). One pass emits one `LedgerTransactionEffect` per
  transaction, with the optional fields populated ONLY for `sell`, so a caller indexes by id with no holes.
  `replayTransactions(txs)` is just `.state` of the same call.

- **Fee as a cashflow row** (2026-10-21, `lib/utils/tradeFeeExpense.ts`, written by `assetTransactionUseCase` in the trade's own transaction): a buy or sell with `fees` and a fee category set in Impostazioni › Spese (`transferFeeCategoryId`, the one expense fees use) also writes a spending row on the trade's date, no account (the trade's settlement already debits `fees`, `computeCashDelta` unchanged — a second debit would pay twice), linked both ways (`AssetTransaction.feeExpenseId`, `Expense.feeOfTradeId`). An edit moves its amount and date, a delete or a cleared fee removes it (the form sends `fees: 0`, `resolveFeesToSend`: an absent key means «keep the old one», and until VI2 a cleared fee stayed); with no category the trade still saves and no row is written. `investedEur` and the XIRR flows still count the fee (the cash left); realized P&L stays net of the SELL fee. A trade saved before this has no row: saving it again creates it and recomputes the PMC, no script. Pinned by `tradeFeeExpense`, `assetTransactionWriteTx`.
- **A sell credits its account NET of the tax the broker withheld** (2026-09-20, `AssetTransaction.withheldTaxEur`,
  SELL only, `>= 0`). In regime amministrato the tax leaves the proceeds the day of the sale; crediting the gross left
  the owner to lower the account by hand, and every verdict read that as «altre variazioni». `computeCashDelta` =
  `quantity·priceEur − fees − withheldTaxEur`, **to the cent** (`lib/utils/cents.ts` — a bank moves cents, the record
  keeps its exact value; the rounding is sign-symmetric so a reversal cancels its application). Realized P&L, XIRR and
  invested capital stay GROSS of the tax: it is a fact of the settlement and of the period readings, never of the
  return. **The estimate stands on the gain the BROKER taxes — the price difference, no commission on either side**
  (`LedgerTransactionEffect.taxableGainEur`, from a fee-free cost basis the replay keeps beside `costBasisEur`; an
  adjustment resets it like the PMC). Two statements of the owner settle it (2026-09-20): settembre's four sells were
  taxed on 15.740,38 € — the app's net 15.726,38 € plus their 14 € of sale fees — which is the 4.092,50 € withheld to the
  cent (the net base said 4.088,86 €); and a purchase of 48 units at 123,48 € with 5 € of fees is carried by Directa at
  123,48 €, not at 5.932,04 / 48 = 123,58 €. Directa's «Gain/Loss lordo» is that base; the app's realized P&L stays NET
  of every fee (what the sale earned), so the two differ by the commissions and both are right. Never estimate a tax
  from `realizedPnlEur`.
  `lib/utils/saleTax.ts` owns the estimate (`estimateSaleTax`, shared with `periodSales`), the prefill and what
  the form sends: **a typed 0 is a value** (a gain offset by past losses), an empty field on a sale that stores no tax
  sends nothing, an emptied field on one that stores a tax sends 0 (an absent key means «keep» to the API). Where the
  tax is stored `summarizePeriodSales` reads it INSTEAD of the estimate, sell by sell, and `taxIsWithheld` lets
  `describeSales` drop «circa»; the field keeps the name `estimatedTax` because stored overview payloads carry it.
  Storico's Driver keeps «tasse stimate»: a multi-year window mixes facts and estimates.
- **«Tasse trattenute» follows the estimate until the owner types** (`TransactionDialog`): the gain moves with
  quantity, price and fees, so the prefill is an effect on the RHF value gated by `isTaxTyped` (the draft's own
  `edited`); an EDIT never prefills. On a sell that credited its account gross (recorded before the
  field) the clause under the field is a warning (`describeWithheldTaxField`): typing a tax lowers the account TODAY,
  and a balance already aligned to the bank would lose it twice. Pinned by `e2e/assets.sale-tax.spec.ts`.

### Service, API, migration (`lib/server/assetTransactionUseCase.ts`)
- **Writes are Admin-API-only**: a trade atomically rewrites the asset's derived fields from a full replay, and only the
  Admin SDK can `tx.get(query)` in a transaction. Reads stay client-SDK; auth = `assertCanAccessAccount`.
- All reads before any writes; `resolveTradePriceEur` (network) resolves BEFORE the transaction; derived fields written
  DIRECTLY in-tx, not via `updateAsset`.
- **A trade can close a line of the accumulation plan** (SP2, `doc/accumulo-semplice/README.md` § 5.4): the POST takes
  `planLink` and the plan is read, checked and written in the trade's own transaction (`closeLineWithTrades`); a plan
  that moved on, or accounts that hold less than on screen, refuse the trade too (`PlanWriteRefusal` → 409). The trade
  keeps `planRef`; `POST /api/accumulation-plans/[planId]/lines` sets it on a trade already recorded («Conferma») or
  takes it off («Scollega»). Editing or deleting such a trade leaves the plan alone: the line then reads «Collegamento
  perso».
- **Migration is idempotent**: meta doc present → done; else one baseline BUY per eligible asset, batched ≤400, **meta
  doc written LAST**. Mutation hooks invalidate a TRIPLE: `assetTransactions.all` + `assets.all` + `dashboard.overview`.
- **The first-trade guard and its remedy** (2026-11-24): an asset with a tracked quantity and NO operation refuses its
  first one (409), because the replay would overwrite the quantity. The way out is the opening position: the POST
  takes `withOpening: true` (literal `true` only) and, in the same transaction, writes a baseline BUY of the tracked
  quantity (`baseline-${assetId}`, the asset's PMC, dated the first trade's day, moves no money) before the trade.
  `TransactionDialog` shows a pre-ticked checkbox for it when the ledger is loaded, empty and the quantity is not 0;
  unticked, the 409 stands. An adjustment is no remedy: it is a `set` on an empty history too. (Berkshire Hathaway,
  0,05 quote: the first real case.)
- **`updateAssetMetadata` closes the `deleteField()` trap** — ledger-type edits go through it, never `updateAsset`.
  **Testing the atomic write**: the in-memory Admin fake is built inside the hoisted `vi.mock` factory, so reference
  `vi.hoisted(...)` state, never a plain const.

### The two ledger windows: live instrument, both reads (FIX Movimenti, D-REN32, 2026-12-22)

Contract: `doc/rendimenti-review/fix-movimenti.md`. Both windows value the instrument with TWO reads, the owner's
assets and the instrument's trades, and a trade changes both.

- **Never keep an `Asset` copy for a window that outlives a write**: Patrimonio holds the instrument's ID and owner
  (`useSelectedInstrument`) and resolves it from `assetsById` on every render. A copy replayed the new ledger against
  the old quantity (10 units bought, 5 more added: −350 € where the truth is +250 €) and «Vendi tutto» saved a partial
  sale. A zero quantity is a position; the window closes only when the account changes or a successful read no longer
  holds the instrument.
- **`resolveLedgerViewState` is the one rule**: a ledger failure that has settled is said at once, whatever the
  assets read is doing; otherwise figures and trade actions only when BOTH reads are idle and successful (in flight
  or paused = waiting, then an error, cached data or not) and no trade write of the account is running (`usePendingTradeWrites`, keyed by the `mutationKey` the three trade mutations carry). Never infer that the
  two reads agree from their quantities: a price edit moves none.
- **While locked**: Movimenti hides the three figures (a skeleton in their place), keeps the rows, locks Registra,
  Modifica and Elimina; the editor shows «Quantità posseduta: —», no «Vendi tutto», and cannot submit, keeping what
  was typed. A failed ledger read is an `ErrorNotice` with «Riprova» (reads only), never «Nessuna operazione».
  A failed assets read is the page's own error (decision D1). The editor's own write reads as `submitting`, not as
  locked. The same editor serves Allocazione, so the rule holds there too.
- **The instrument a window computes with comes from the same read it judges** (`resolveLiveInstrument`): the `asset`
  prop only names it. The page renders on its own schedule, and for a frame its copy can be the old holding while
  both of the window's reads are new. Pinned by `__tests__/ledgerWindowsInstrument.test.ts`. A successful read that no longer holds the instrument
  authorizes nothing (no figure, no action, no opening position) until the caller drops its selection.
- **The editor is filled once per opening** (instrument and trade): a reread of the instrument or a recomputed prefill
  never rewrites a draft. Reset the form and the «Vendi tutto» indicator on the same subject, never on derived values.
- **A price is read the way it was when the editor opened** (`priceConvention`, 2026-12-26): nominal, ISIN, indexation
  or currency changed by a reread stop the save and ask to reopen. «97,5» on a nominal gone from 1000 to 100 would
  otherwise store 97,50 € over 975 € with only the note edited.
- **«Vendi tutto» is an intent, the field is a number** (`isSellAllOutdated`, D3): a position that changes under the
  open editor after the shortcut was pressed stops the save and asks to press it again or correct the quantity. A
  typed quantity stays. A tab that never rereads is not covered: that needs a server-side «sell all».
- **Editing a saved sale, «Vendi tutto» is what that sale may take** (`maxSellableQuantity`, 2026-12-27), not the
  holding today, which has it already off: the holding on the form's date, lowered to what a later sale needs; later
  buys do not count and an adjustment ends the walk. The hint reads «Quantità vendibile». Pinned by
  `__tests__/assetTransactionUtils.test.ts` and `e2e/assets.movements.spec.ts`.
- **The editor's estimate is dated by the form** (`lib/utils/salePreview.ts`, 2026-12-27): dated today it averaged in
  later purchases (+100 € read as −400 €).
- **An edit or a delete prepared on a version of a trade that is gone is refused** (409, `targetVersion`): the cash
  reversal is computed outside the transaction, and two tabs would give it back twice.
- **An edit takes the settlement account or the note off with `null`** (`AssetTransactionUpdate`,
  `resolveClearedToSend`): an absent key keeps the stored value. Removing the account takes the trade's amount back
  off it, today.
- **Locked buttons use `aria-disabled`, not `disabled`**: a disabled «Registra operazione» cannot take focus back
  from the editor that just saved. Demo mode stays `disabled`.
- **Limit**: `getDocs` can answer from the Firestore cache when offline, and the window cannot tell (the rows; not the figures, since REN5).
- **Blind spot of the suites**: Vitest holds the rule and both completion orders but not the wiring; only
  `e2e/assets.movements.spec.ts` (1440) sees a page that goes back to holding a copy.

### What an instrument earned: total and XIRR (REN5, D-REN55–64, 2026-12-26)

Contract: `doc/rendimenti-review/ren5.md`. `computeInstrumentReturn` (`lib/utils/instrumentReturn.ts`) is the one source.

- **Total** = value now + sales + GROSS distributions − every purchase, commissions included once; its percentage is on
  everything spent buying, repurchases too. Each leg becomes signed EUR cents once, and total and XIRR share the legs.
- **XIRR** through `solveDatedXirr`, annual from 365 days with an open position; below, «XIRR del periodo» only when the
  days without units are at most 10% of the span. With an opening position the label is «Guadagno sul costo» and there is
  no XIRR for the whole life of the ledger. A figure the records cannot support is absent, never «–» or 0, and ONE line says why.
- **An adjustment is a split** when quantity AND average cost both move by more than 0.1% and the native cost stays
  within 0.1%; anything else corrects the cost in proportion and removes the XIRR. P&L realizzato, PMC and the tax
  estimate still come from the replay: nothing here changes them.
- **The records are read together and from the SERVER** (`readInstrumentRecords`), one read per opening, per ledger read
  and per Italian day, never from the shared dividends query: a five-minute-old or on-disk payment beside a new ledger is
  the defect. An empty ledger is checked too, before the window says «Nessuna operazione registrata» (`resolveEmptyLedger`). If the read brings other trades than the rows on screen, the rows are reread once per opening.
- **Two waits** (`resolveFiguresState` beside `resolveLedgerViewState`): actions are locked while the ledger is read, free
  while only the figures' records are; the three figures appear together. A failed read leaves «P&L realizzato» and «Riprova».
- **The trade mutations invalidate in `onSettled`**: a trade whose answer was lost is reread. `paymentsSynced: false` in the
  answer (the scheduled payments did not follow) is a warning toast; the trade is valid.
- **A payment is recalculated in the transaction that writes it** (`recalculateOpenPayment`, for the trade and for the cron): never write a plan
  computed on an earlier read, two trades saved together would leave the older quantity. `runWithRates` asks the exchange rate between two runs.
  Same rule for the money: `payDividend` takes amount, date and account from the payment its transaction reads, not from its argument, and there the cron
  asks whether it is still due.
- **The net and the euro fields of a payment follow its edit** (`resolveMoneyFields`), on the document as it is at the write; a partial edit that meets another one is refused (409): with no rate to be had the stored rate serves the
  same currency; a new currency refuses the save (503, nothing written).
- **`AssetMovementsDialog` is a lazy window** in Patrimonio, in the one chunk of the windows with an amount
  (`components/dialogs/amountDialogs.ts`, #390), preloaded when idle: it brings the XIRR solver. Never import a
  value from it in the page.
- **Blind spot**: a payment edited in Dividendi is covered
  through the reader, not by an e2e that crosses the two pages.

### UI and Rendimenti/Dividendi surfaces
- `resolveBondPrice` lives in `lib/utils/bondPricing.ts` (since 2026-09-11; it used to be exported from
  `AssetDialog.tsx`) and is REUSED by the dialog, the trade form and the price cron — a trade's `pricePerUnit` must mean
  exactly what `averageCost` means: euro per unit, the nominal defaulting to 1 € (doc/guide/patrimonio.md § Asset
  Pricing). For a BTP€i the trade form asks the indexation coefficient at the trade date and stores it beside the price
  (`indexationCoefficient`, optional, validated `> 0`, carried through `prepareEdit` only together with a new price);
  the edit form divides by it to show the quote again. **"Capitale investito" uses the page's OWN period bounds** and is deliberately a DIFFERENT number
  from "Contributi Netti"; "Plusvalenze Realizzate" is NOT period-scoped — a realized sale belongs to its fiscal year.
- **When a second computation path lands next to an existing card, audit the STATIC COPY**, not just the numbers.
