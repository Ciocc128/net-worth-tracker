# FIX Movimenti — instrument returns after a trade

```
Categoria: Critico (D-REN32)
Motivo: AssetsPage passes the selected Asset to AssetMovementsDialog. Its value enters
        computeAssetTotalReturn and buildXirrFlows alongside independently refreshed trades (§ 2).
Specifica: Codex | Critica: Claude | Codice: Claude | Review: Codex (sessione nuova)
Verifica: Independent manual cases, failing regression, browser on emulators, open vs reopened.
```

Revised after Claude’s independent static critique · 2026-12-22 · base 70f7e487. Separate P1 card in
[phase 0](tasks.md), outside the 25 tasks, required before REN5.
[D-REN32](README.md) approves the category. Giorgio decided D1 and D2 below. He approved the revised specification and all three acceptance cases. Implementation is pending.

## 1. User outcome and scope (AFU)

In Patrimonio, open Movimenti from an instrument or a recent movement. Save a trade
from inside that window. The user must be able to read the correct result and enter
the next trade without closing Movimenti. The [report](audit.md#3-separate-operation-defect)
describes recovery on reopening. It does not establish the entry point or cause.

- Cover creation, editing and deletion through this window. Keep it open for the
  same instrument through successful refreshes (exceptions in § 3). Closing the nested editor must remain possible.
- At a fixed quote, FX rate and clock, the settled list, per-row effects, narrative,
  P&L realizzato, Rendimento totale (EUR and percentage), third figure and its label
  or absence must match a fresh opening after each successful change. Check amounts
  independently too. Reopening can reproduce the same error.
- The next editor must use the updated holding for Quantità posseduta and Vendi tutto.
  A stale 10 after buying 2 more units can submit a valid partial sale of 10,
  leaving 2 despite the user's intent to sell all 12. Verify the saved trade itself.
  Preserve existing opening-balance rules, permissions and demo restrictions.
- Keep today's ledger, pricing, rounding, dividend exclusion and annualization rules.
  REN5 owns changes to instrument returns. REN15b owns portfolio snapshot timing.
  Exclude portfolio caches, historical rebuilds, tax, settlement and write semantics.

## 2. Verified mechanism and limits of the evidence (ATE)

Line references below are on the base commit.

| Step | Evidence |
| --- | --- |
| Selection | `app/dashboard/assets/page.tsx:204–210,317–318,344,535,778,821–822,930,956–958` reads owner assets via useAssets. MovimentiTile and StrumentiTile pass an Asset into state. That object is passed back to the dialog. |
| Write | `components/assets/TransactionDialog.tsx:475–501` saves and closes the editor. `components/assets/AssetMovementsDialog.tsx:139–145,296–305` handles deletion and supplies the editor's asset. `lib/server/assetTransactionUseCase.ts:577–621` replays the sequence and writes the trade change and derived holding in one transaction. |
| Refresh | `lib/hooks/useAssetTransactions.ts:31–94` invalidates both lists on success without awaiting both reads. `lib/query/queryKeys.ts:13–14,129–132` confirms the owner prefix matches byAsset. `lib/hooks/useAssets.ts:44–45` reads the invalidated assets key. |
| Display | `components/assets/AssetMovementsDialog.tsx:74–123,175–214` replays queried trades but values the supplied asset. `lib/services/assetService.ts:617–622` uses quantity × EUR unit price for a regular security. `lib/utils/assetTransactionUtils.ts:382–409,554–561` uses current value in the terminal flow and open gain. Realized P&L comes from replay alone. |
| Next order | `components/assets/TransactionDialog.tsx:185,331,660–680` uses the supplied quantity for opening detection and selling controls. |

**F1, F7, F10.** The page retains the opening object. No setter replaces it on
asset refresh. If a trade changes quantity while Movimenti stays mounted, the
new ledger is valued with the old quantity. The code establishes this mechanism.
The exact reported path and visible timings still need browser reproduction.
The standalone trade editor also retains an object, but closes on save. Its own
save does not demonstrate the same persistent symptom.

Vendi tutto copies heldQuantity into the form. Submission sends that numeric
quantity (`TransactionDialog.tsx:416,480–493,663`). The server accepts a sale
within the holding (`lib/utils/assetTransactionUtils.ts:245–256`) and stores the
submitted quantity (`lib/server/assetTransactionUseCase.ts:117–118,348–349,600–606`).
There is no instruction to liquidate the remaining balance at execution time.

**F3, F4, F5.** `page.tsx:608–622` returns the page error before rendering the dialogs.
`AssetMovementsDialog.tsx:74,216–235,343,417–425,475–482` ignores ledger errors.
An initial failure can look empty. A failed refresh can leave cached rows visible.
Row buttons check demo mode only. A second edit can resubmit old fields because
`TransactionDialog.tsx:304–315,462–475` populates and sends both price and quantity
and `assetTransactionUseCase.ts:395–399` merges supplied fields. For example, a
price edit opened on an old row can undo a prior quantity edit. This is a risk,
not an observed overwrite.

## 3. View and recovery contract

**D1 (Giorgio, FIX Movimenti).** Accept the existing page error if the asset
read fails, including a refetch. The dialogs unmount. No requirement to preserve
the open window or unsaved form through that error.

**D2 (Giorgio, FIX Movimenti).** Hide all three summary figures during refresh.
The following action and recovery rules are part of the proposed spec (F6).

**D3 (Giorgio, FIX Movimenti, review of PR #350).** «Vendi tutto» writes a number
in the form. If the held quantity changes before saving, the editor does not
save: it says so and asks to press Vendi tutto again or to correct the quantity.
A quantity typed by hand is kept. Discarded: rewriting the field by itself, which
changes the proceeds and taxes under the reader's eyes. Not covered: a tab that
never rereads; that needs a server-side sell-all intent, outside this FIX.

**Follow-up (2026-12-27), «Vendi tutto» on a saved sale.** Categoria: critico (it proposed a wrong quantity to save).
Specifica e codice: Claude. Review: Codex. The shortcut offered the holding today, which has the edited sale already
off (15 bought, 5 sold: 10, and saving kept 5). It now offers the most that sale may take on the form's date without
any trade selling more than it holds. Reference cases, sale of 5 being edited: 15 bought → 15; then 4 sold later → 11;
10 bought before and 10 after → 10; a later adjustment → its earlier holding, 15. *Proposed by Claude, not yet
confirmed by the owner:* with later sales the shortcut leaves what they need. The same change lets an edit remove the
settlement account and the note.

Resolve both Movimenti and the standalone trade selection from the active
owner's existing `assetsById` by ID. Clear selection on owner change or when the
instrument disappears from a successful read. Zero quantity is a valid holding.
Do not reset a draft merely because a refetch supplied a new object.

| Condition | Display and actions |
| --- | --- |
| Asset query fails | D1 takes precedence. Keep the existing Patrimonio notice. |
| Instrument ledger fails, even with cached rows | Hide the figures and stale reading. Show an Italian read error with **Riprova**. No empty-history message. Disable trade actions. Retry the read only. |
| Initial load or either read fetching or paused | Use the loading reading. Hide the figures, disable Registra operazione, Modifica and Elimina, including armed deletion. Keep Chiudi available. Do not offer a stale Vendi tutto or allow submission from the editor. |
| Both queries successful and idle | Render the refreshed summary and enable permitted actions. Show empty history only on successful empty data. Retain the existing closed-position rules. |
| Write rejected | Report the write error and retain the prior valid data. Never replay a successful write to recover a failed read. |

Use both queries' success/error and fetchStatus, including background reads.
Keep actions blocked across the handover from a pending write to refetches.
An idle query alone need not have data. Matching quantities do not prove that
price or cost is current. No timing delays, extra writes or new valuation rules.

**Limit.** `lib/services/assetService.ts:63` and `assetTransactionService.ts:84`
use Firestore getDocs. Offline it may return cached data or fail. Successful
query state cannot certify server freshness. Test the settled figures online
against emulators. Changing offline policy or shared readers requires reassessment.

## 4. Verification plan

**F2, F9.** Separate browser evidence from deterministic ordering. The current
Playwright setup has no reliable per-query control over client SDK reads
([Patrimonio guide](../guide/patrimonio.md), line 404). `vitest.config.ts:6`
selects TypeScript tests. It says nothing about network ordering in a browser.

1. After approval, reproduce on unchanged application code with seeded emulators
   following `e2e/assets.sale-tax.spec.ts:45–93`. Fix browser time and use an
   eligible server date. Start with case 1. Wait for the second row, then require
   +€250 and Vendi tutto (15) without reopening. Capture the failure before
   fixing it. If unreproduced, report paths and observations before proceeding.
2. In Playwright, observe rendered summaries across the save, allowing only
   coherent snapshots or hidden figures. Assert the settled result, enabled
   controls and reopening parity. Run an uninterrupted sequence and a separate
   reopening check so the control never resets the regression. Verify the saved
   sale document and remaining holding on the emulator in case 3.
3. In Vitest, exercise the pure view-state rule and feed it states from two
   active QueryObservers with controlled promises and cached data. Release assets
   first, then repeat with ledger first. Check each partial state, both settled,
   paused reads, initial and refetch errors, retry, and unchanged quantity.
   Check rejection separately. A pure formula test cannot prove selection wiring.
4. Check the three Movimenti entry points where available at 1440 and 390 px:
   Strumenti desktop menu, compact expanded row and the Movimenti tile at both
   widths. Smoke-test direct registration and registration from the asset form.
   Check focus on nested close and visible flicker. Follow [WORKFLOW](../../WORKFLOW.md)
   and [SETUP](../../SETUP.md), including perf:build and perf:budget on the Mac.

Retain the [phase 0](tasks.md) sanity check. At €100, 10 units plus 2 then
minus 1 give €1,200 then €1,100 with zero gain. Repeat after editing the buy.
Drop separate table-filter, synthetic zero-value and per-read browser tracing
requirements. No production data or mirror.

## 5. Independent acceptance cases

Claude supplied the cases. Codex checked the arithmetic independently.
Use a regular EUR security, recorded opening buys, no fees, taxes, dividends or
settlement, fixed quotes, all dates at 00:00 UTC and clock 2026-12-22T00:00Z.
Keep the dialog open throughout each sequence. Verify the same settled numbers
on reopening. Cost is remaining cost at weighted average. Gain equals market
value plus sale proceeds less all purchases. Divide by all purchases for the
percentage. Monetary columns are EUR. Inputs need no new UI fields.

### 5.1 Buy and partial sale at a gain, quote €120

| Event (2026) | Units | Value | Cost | Realized | Gain | Return | Predicted with opening quantity |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Oct 1 buy 10 at 100 | 10 | 1200 | 1000 | 0 | +200 | +20.00% | Same |
| Nov 2 buy 5 at 110 | 15 | 1800 | 1550 | 0 | +250 | +16.13% | −350 / −22.58% |
| Dec 1 sell 6 at 130 | 9 | 1080 | 930 | +160 | +310 | +20.00% | +430 / +27.74% |

The six units cost 6 × 1550 / 15 = 620 and bring 780. Gain is
1080 + 780 − 1550 = 310. Check Vendi tutto (15), then (9).

### 5.2 Edit and delete at a loss, quote €80

Start with 20 at 100 on Oct 1, 2026, buy 5 at 90 on Nov 2 and sell 10 at 85
on Dec 1. Edit the Nov 2 purchase twice in succession.

| Event | Units | Value | Cost | Realized | Gain | Return | Predicted with opening quantity |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Open | 15 | 1200 | 1470 | −130 | −400 | −16.33% | Same |
| Change 5 to 20 | 30 | 2400 | 2850 | −100 | −550 | −14.47% | −1750 / −46.05% |
| Change 90 to 100 | 30 | 2400 | 3000 | −150 | −750 | −18.75% | −1950 / −48.75% |
| Delete sale | 40 | 3200 | 4000 | 0 | −800 | −20.00% | −2800 / −70.00% |

Purchases total 2450, 3800 and 4000. Average costs are 98, 95 and 100.
Proceeds stay 850 until deletion. Check Vendi tutto (40). In both short cases,
the third figure is **Rendimento sul periodo**, equal to Return over 82 days.

### 5.3 One year, sale quantity and reversal, quote €120

| Event | Units | Value | Cost | Realized | Gain | Return | XIRR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dec 22, 2025 buy 10 at 100 | 10 | 1200 | 1000 | 0 | +200 | +20.00% | +20.00% |
| Dec 22, 2026 buy 2 at 110 | 12 | 1440 | 1220 | 0 | +220 | +18.03% | +22.00% |
| Vendi tutto at 125 that day | 0 | 0 | 0 | +280 | +280 | +22.95% | +28.00% |
| Delete that sale | 12 | 1440 | 1220 | 0 | +220 | +18.03% | +22.00% |

Exactly 365 days separate the dates. Net terminal inflows are 1200,
1440 − 220 = 1220, 1500 − 220 = 1280 and 1220. Divide each by 1000 and
subtract one. The stale value after buying predicts −€20, −1.64% and −2% XIRR.
Assert the persisted sale quantity is **12** and the holding is **0** before
deletion. The old shortcut can submit 10 and leave 2.

**F8.** A correctly entered full sale excludes the terminal value and unrealized
gain (`assetTransactionUtils.ts:408–409,559`). A price-only edit from a fresh
opening keeps the same quantity. Neither alone exposes stale valuation. The
wrong price-edit row above assumes the earlier quantity change without reopening.
The full-sale shortcut tests persisted intent independently of the summary.
