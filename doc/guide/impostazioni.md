# Impostazioni

> **Quando aprire questa guida** — chi tocca `app/dashboard/settings/page.tsx`, `components/settings/*`, `lib/utils/settingsNarrative.ts`. Il fan-out di scrittura di un setting (le CINQUE/SEI/SETTE sedi) vive QUI, in § Settings — the FIVE places. In `doc/guide/convenzioni.md` resta lo stub con l'essenziale; qui c'è la regola completa. File: § *Files*, sotto.

## Files

Moved here from `CLAUDE.md` → *Key Files* on 2026-09-19.

- **Impostazioni**: `app/dashboard/settings/page.tsx` (the orchestrator, under 500 lines since 2026-10-08: the draft's `useReducer`, the observed read, the one «Salva», the bar, the tab), the six views `components/settings/tabs/{Generale,Spese,Dividendi,Condivisione,Aspetto,Simulazioni}Tab.tsx` (Allocazione left for Allocazione › Strategia on 2026-11-23, RU8: `?tab=allocazione` is an alias that `router.replace`s to `/dashboard/allocation?tab=strategia#target`) (+ `shared.tsx`: `SettingsTabPanel`, `DeclarationRow`, `runGuarded`, `INTERACTIVE_CONTROL_CLASS`; `CategoryRow` lives in `SpeseTab`, `SyncDividendsButton` in `DividendiTab`, the theme swatches in `AspettoTab`), `components/settings/{ExpenseImportSection,AccountSharingSection}.tsx`, pure `lib/utils/settingsDraft.ts` (the reducer, `sliceSettings`, `composeSettingsDocument`, `isSliceDirty`; the targets' slice, `revealTargetProblem`, `targetFieldId` and the class editors moved to `lib/utils/targetsDraft.ts` and `components/allocation/strategia/` with RU8 — doc/guide/allocazione.md § Strategia) and `lib/utils/{settingsNarrative,spendingRoles,equityBondsAutoTargets,allocationTargetValidation}.ts`, `lib/services/assetAllocationService.ts` (`getSettings`/`setSettings`, the FIVE places); browser `e2e/settings{,.mobile,.roles,.draft}.spec.ts`
- **Suites to run after a change here — Impostazioni** (moved from `AGENTS.md` § Commands on 2026-09-30): **Bozza** `settingsDraft` (the identity `compose ∘ slice` and the S1 block that pins the fork's fields, on the fixtures of `__tests__/fixtures/storedSettings.ts`) · **Letture** `settingsNarrative` · **Round-trip** `settingsRoundTrip` · **Formula** `equityBondsAutoTargets` · **Sblocco** `pensionUnlock` · and the compiler map `reactCompilerCoverage`

## RU9 — cinque schede (2026-11-25, `doc/riordino-ui/ondata-2.md` § 5.2–5.4, D-RU15–D-RU24)

**Where the rest of this guide stands:** it was written for the seven tabs (Preferenze · Spese · Dividendi · Condivisione · Aspetto · Simulazioni). Read every old name through this table; the rules (the five places, the draft, «Salva») have not moved.

| Tab (`?tab=`) | Holds | Old tabs it absorbed |
| --- | --- | --- |
| `account` (default) | Aspetto (`AppearanceTiles`: the Modalità pill in the tile's head, the palettes under it; ONE tile since 2026-11-25, its reading is `describeAppearance`: what the mode follows, that the palette is on the account) · Famiglia · Condivisione account (its footer is a `TileMethodNote`) · Email periodiche | Aspetto, Condivisione, Famiglia and Email of Preferenze |
| `funzioni` | «Cosa vedi» (F17, `CosaVediTile`: the viewer's «Essenziale · Completa» pill and one switch per area; it saves itself to `userPreferences/{uid}` like the theme, never enters the draft, never lights the dot; `doc/essenziale/README.md` § 5.3) above «Funzioni dell'account», ONE tile of four switches (Traguardi di investimento · Centri di Costo · Divisione delle spese · Ruoli 50/30/20), the roles' classification under its row | the switches of Preferenze and Spese |
| `cashflow` | Categorie · Conti di default · Commissioni bancarie · Import CSV · Reddito e storico · Dividendi (the sync, the category, the account) | Spese, Dividendi |
| `investimenti` | Calcolo dei rendimenti (risk-free) · Costi, a row each at `desktop:` (TB6, D-TL19), the home in the FIRE wealth having moved to FIRE › Il mio piano (RU10, D-RU31) · «Si regola altrove» | Preferenze |
| `avanzate` | Ipotesi di mercato (`MonteCarloMarketTile`) · the IRPEF brackets · the dev snapshot tools | Simulazioni |

- **Aliases** (`resolveRequestedTab`, `lib/utils/settingsDraft.ts`): `generale`/`condivisione`/`aspetto` → `account`, `spese` → `cashflow`, `dividendi` → `cashflow` with `focus=dividendi` (the Dividendi tile takes the focus; a query param, not a hash, so a tab change drops it), `simulazioni` → `avanzate`, `allocazione` → `/dashboard/allocation?tab=strategia#target`. An unknown id opens Account. The address is replaced by the canonical one.
- **Slices** renamed with the tabs: `account`, `funzioni`, `cashflow`, `investimenti`, `avanzate`; `isSliceDirty` puts the dot on the tab that edits the field. «Salva» writes no `rebalanceRule` (AR4: Strategia's, carried through from the document read just before), no `targets`, `autoCalculate`, `goalDrivenAllocationEnabled` (but see below), `cashUseFixedAmount`, `cashFixedAmount`: they are Strategia's, so a stale Impostazioni can no longer overwrite them (M1, held by `settingsRoundTrip`). `spendingTrendMonths` (CF13, 2026-12-25) has no control here: only «Andamento del mese» in Tracciamento writes it (`useTrendMonths`), always both lists, and «Salva» carries it through. Turning «Traguardi di investimento» off writes `goalDrivenAllocationEnabled: false`; turning it on touches nothing.
- **«Si regola altrove»** (`ElsewhereLine`, `tabs/shared.tsx`): a field another surface owns (the plan's parameters in FIRE › Il mio piano, the Assistant's preferences in its popover, the model's criteria in Allocazione › Strategia) is named with a link, not copied into a read-only tile. DESIGN → The Declaration-Tile Rule, corollary of 2026-11-25.
- **The view (F17, 2026-11-26):** Avanzate follows the Simulazioni area of the viewer's view (hidden from the bar, still opened by `?tab=avanzate`, with the «non è nel tuo menu» line); the other four tabs always (D-ES12). A hidden tab with unsaved edits still counts in «Modifiche non salvate in …». An `ElsewhereItem` may carry `area`: the pointer goes when that area is off (door P8: Strategia, Il mio piano).
- **Lazy tabs (P6):** each tab but the open one loads on demand (`lazyComponent`, `usePreloadWhenIdle`, skeletons in `lib/constants/settingsTabSkeletons.ts`); a direct `?tab=` shows the skeleton until the chunk arrives.
- **Not in this PR:** the «Ultimo aggiornamento automatico» line of the evening crons (`doc/cron-serale/README.md` D-CS3) — a follow-up with its own sketch; the budget ceilings (`perf/budget.json` for `/dashboard/settings` and `/dashboard/allocation`, `perf/mobile-budget.json` entry `impostazioni`) are remeasured on the Mac.

## Impostazioni — tessere senza verdetto (`app/dashboard/settings/page.tsx`, `lib/utils/settingsNarrative.ts`)

- **The page has NO verdict and must not grow one.** A configuration page measures nothing, so there is no question for
  a sentence to answer; what it keeps is the CADENCE — compact header + `PageTabBar`, then a 12-column grid where every
  group of settings is a `Tile`: eyebrow = the group, ONE reading line stating the current state in words, controls
  below. `settingsNarrative.ts` therefore exports 23 `describe*` functions (counted 2026-09-27, `describeSpendingRolesSetting` the newest) and NO `build*Verdict`.
- **A reading declares the effect DOWNSTREAM, not the control under it.** «Base gestita: fondi pensione e asset esclusi
  restano fuori» beats «due interruttori»: the reader is deciding, and a setting they cannot place is one they will not
  trust. The Narrative Honesty Rule holds — a missing input drops its clause and says what stalls without it («senza il
  risk-free rate l'auto-calcolo dei target non parte»), never a placeholder.
- **A field another page OWNS is DECLARED, never edited here** (The Declaration-Tile Rule, DESIGN.md). «Parametri del
  piano» and «Assistente» are read-only tiles: label · mono value rows (`DeclarationRow`) and a footer that LINKS the
  write surface. Two reasons, both structural: the FIRE parameters save from FIRE › Calcolatore/Coast FIRE, and a
  second surface would be a second write path (see the Dividendi Save in § Settings — the FIVE places); the assistant's preferences live in its
  memory document and the settings doc is a MIRROR THAT LOSES ON READ (`lib/server/assistant/store.ts` prefers the
  stored value), so an edit made here would be silently overwritten. A never-synced mirror prints no default — the
  reading says where the truth lives instead.
- **The applicative default is named as a default**: «pensione INPS a 67 anni (predefinita)» — printing 67 like a saved
  choice tells the reader they decided something they did not. The RITA age is never derived here: it comes from
  `resolveRitaUnlockAge`, the app's one unlock rule.
- **The color theme saves itself, the rest waits for Salva.** `setColorTheme` writes through `ColorThemeContext` and the
  Modalità pill through next-themes, both outside `handleSave` — say so in the tile's footer, or the page promises a
  save that never happens. The Modalità reading is `null` before hydration (`useSyncExternalStore`, the ThemePicker
  guard): the mode genuinely does not exist server-side, and guessing it is a hydration mismatch.
- **ONE draft, six views** (2026-10-08; seven until RU8, 2026-11-23, took the Allocazione view to Allocazione › Strategia). The page holds every field «Salva» writes in a single
  `useReducer(settingsDraftReducer)` (`lib/utils/settingsDraft.ts`) and each tab is a module-level CONTROLLED view of
  its slice (`components/settings/tabs/*Tab.tsx`): `slice` in, `onChange(patch)` out, NO form state of its own — Radix
  unmounts the content of an inactive panel, so a view holding its fields would lose them at the first tab change and
  a «Salva» from another tab would never see them (`e2e/settings.draft.spec.ts`, seen red with a `useState` planted
  inside the panel). What may stay local is ephemeral UI: a recipient being typed, a send or a sync in flight, the
  category dialogs (they live with the list, in `SpeseTab`). A slice holds the fields of the TAB THAT EDITS THEM;
  Condivisione and Aspetto have none (they write where they act). **Simulazioni (the fork's seventh view, tenth realignment T3)** has its own slice: the Monte Carlo market draft with its origin, the IRPEF brackets and the correlation corrections of R5. `composeSettingsDocument(slices, current, context)` writes `monteCarloMarket` only when the tab holds an edit or the stored market is a v1 to convert (`marketOrigin === 'migrated'`), `coastFireTaxBrackets` only when they were edited (a stored list equal to the old 2022 defaults is READ as the current three brackets by `normalizeCoastFireTaxBrackets`, so the draft is clean and nothing is written until the user edits them: doc/fire-ipotesi/README.md § 23 RN8), and CARRIES THROUGH from the document read just before `withdrawalRate`, `plannedAnnualExpenses`, `fireEmergencyFund`, `fireCashToInvestPct`, `fireDatedFlows` and `idealAllocation` — their editors are FIRE › Il mio piano and Allocazione › Strategia; since RU8 the TARGETS are carried through the same way (`targets`, `autoCalculateEquityBonds`, `goalDriven`, … from the document read just before), and `userAge` is NEVER written from here (D-T5). `__tests__/settingsRoundTrip.test.ts` composes a clean «Salva» and runs the real `setSettings` over the stored document: the assumptions, the dated flows and the Allocazione ideale must survive it. `sliceSettings(document, fallbackTargets)` seeds
  the slices (the old `loadTargets`, defaults included), `composeSettingsDocument(slices, current)` rebuilds the
  document or names the first broken target rule WITH its place, `isSliceDirty(tab, draft, saved)` is the dot:
  `__tests__/settingsDraft.test.ts` pins `compose ∘ slice ≡ document` on a fixture carrying EVERY written field
  (`FULL_PAGE_SETTINGS`) and on the round-trip fixture — a field one view forgets is a default with a green toast, the
  bug of 2026-09-25, and the identity is where it shows. The reducer settles the auto-calculated Azioni/Obbligazioni
  pair on every allocation action AND on reset (the formula, `calculateFormulaEquityPercentage`, is pure in
  `equityBondsAutoTargets.ts`); a class's rows are patched BY COPY — after a read `saved === slices`, and a row mutated
  in place would move the baseline with it.
- **The page's read is OBSERVED, not fetched** (2026-10-08, the owner's decision of 2026-09-29): `useSettings(ownerId)`
  seeds the draft DURING render on the `(ownerId, dataUpdatedAt)` subject — on a warm visit the persisted cache hands
  the document at once and there is no skeleton; the fresh read lands behind, «Aggiornato alle…» in the header
  meanwhile (`useFreshness` over the settings, categories and accounts queries), and RE-SEEDS the draft only while no
  tab is dirty: a co-owner's save never overwrites what the reader is typing (it lands at the next «Salva» or
  «Annulla», which re-read anyway). The skeleton is the first visit of an account (`data === undefined`, not failed);
  a failed FIRST read is the `ErrorNotice` with «Riprova» (`refetch`), never a form of defaults.
- **One «Salva», so the SAVE STATE is per tab** (critique of 2026-09-22). A tab holding edits carries a dot
  (`TabDef.unsaved` in `PageTabBar`, also in its accessible name) and a bar sticky to the bottom of `<main>` names
  them (`describeUnsavedChanges`) with «Annulla modifiche» beside «Salva». «Annulla» RE-READS the saved document
  (`fetchQuery(settingsQueryOptions)` with `staleTime: 0`, then `reset`) instead of keeping a second copy, so a
  co-owner's save comes back too; a failed re-read keeps the draft and says so in a toast. A reload or a closed tab
  asks first (`beforeunload`); an in-app link does not — the App Router has no guard, the bar is the reminder.
  «Ripristina default» is the FACTORY targets (`allocazione/replaceTargets`), a different act; the header chip
  «Anteprima attiva» is gone. The `?tab=` is canonicalised on mount ONLY when absent or invalid (as Cashflow does):
  an unconditional `router.replace` re-rendered every `useSearchParams` consumer of the shell.
- **The target rules live in `lib/utils/allocationTargetValidation.ts`, and they say WHERE they failed.**
  `findTargetProblem` returns the first broken rule (total, then each class top to bottom, subcategories before
  their assets) with its class/row indices; `describeTargetProblem` is its sentence, in the Target per classe
  reading live and in the toast «Salva» raises. **The focus crosses the tabs THROUGH THE DRAFT** (2026-10-08):
  `revealTargetProblem` (pure, `settingsDraft.ts`) returns the slice with the class's group opened (and the
  subcategory's asset list, for an asset rule — `expanded` flags on the rows, stripped from the dirty check and the
  document) and the id of the field (`targetFieldId`); the page dispatches it, sets `pendingFocus` and activates
  Allocazione; the view focuses the field an animation frame after the commit that mounted it and dispatches
  `focusConsumed`. No `useImperativeHandle` across an unmounted panel; seen red with the group left closed
  (`settings.spec.ts` › «porta il fuoco sul campo»). A collapsed group or asset list is NOT in the DOM
  (`CollapsibleContent` without `forceMount`, `AllocationClassEditor`/`SubTargetEditor`): a keystroke elsewhere renders
  no hidden editor. A group that does not add up prints its sum ON THE CLASS ROW, closed or open. Unnamed
  subcategory rows are dropped before validating (`cleanAllocazioneSlice` → `dropUnnamedSubTargets`) — the tree
  validated is the tree written. `validateSpecificAssets` (English messages, straight into a toast) was deleted from
  the service.
- **The risk-free rate lives in Preferenze › Calcolo dei rendimenti** (since RU8, 2026-11-23, D-ST4; before it in the
  Auto-calcolo tile of the Allocazione tab, 2026-09-22): it feeds Sharpe/Sortino AND Strategia's formula, and Strategia's
  formula row says whose figure it reads (`describeRiskFreeOrigin`: «impostato da te» · «stima BCE del …») with a link
  here. Typed, it is a Preferenze edit (`GeneraleSlice.riskFreeRate`); «Torna alla stima» clears it. The age is declared
  by FIRE › Il mio piano (D-T5), never edited here. The bullets above about the Allocazione tab's editors describe what
  moved to Strategia (doc/guide/allocazione.md § Strategia).
- **A failed read on this page is never an empty list.** The members (`AccountSharingSection`), the categories and
  the cash accounts each keep `loading`/`failed` and branch through `resolveSurfaceState`: Condivisione, Categorie,
  Conti di default and Entrate da dividendi give way to an `ErrorNotice` with «Riprova», and the Cashflow reading
  takes `categoriesUnread`. «Nessun accesso condiviso» about a list nobody read was the worst of them.
- **Every two-press confirm is `useArmedDelete`** — category delete (`CategoryRow`: with movements the reassignment
  dialog IS the confirmation, without them the row arms), dividend sync (`SyncDividendsButton`, armed in the primary
  tint: it writes, it does not destroy) and the revoke of an access (`MemberRow`, the row says what is taken away).
  One live region per list.
- **«Ruoli 50/30/20» is its own tile in Spese**, under the two the expense form reads — not a row of Categorie,
  because that tile gives way to an `ErrorNotice` when the categories fail, and the switch and its reading must not.
  The reading (`describeSpendingRolesSetting`) counts the classified spending categories
  (`summarizeCategoryClassification`) and says «non letti» on a failed read, never «0 classificate». Its spec builds
  the expected sentence from the counts it reads off the emulator at the assertion: the base account is shared, and
  other specs plant spending categories of their own. With the switch
  on, each `CategoryRow` badge wears its role's colour (`categoryRoleColor`: income `--positive` — in the fork `--flow-in`, a type marker (fork-scelte-ui.md
  § 1) —, a transfer its saved hue), and the category dialog shows the role picker. The flag's dirty snapshot is Spese's.
- **A category write invalidates what Analisi reads, where the write happens** (2026-09-27): the page used to keep
  its own category list (`loadExpenseCategories`, a private read until 2026-09-29 — now the page reads
  `useExpenseCategories` like Analisi and `loadExpenseCategories` IS the invalidation of that key), while Analisi
  reads `queryKeys.expenses.categories` under the global 5-minute staleTime, so a role set here reached its Flusso
  minutes later. `invalidateCategoryCaches`
  (`components/expenses/CategoryManagementDialog.tsx`) invalidates `expenses.categories` after the dialog's create or
  update — the dialog is also what `ExpenseDialog`, `CategoryMoveDialog` and `CategoryDeleteConfirmDialog` mount — and
  `expenses.all` too when the rows were rewritten: a rename or a type change (the cascades inside `updateCategory`), a
  subcategory's move or reassignment. The page's own move and delete handlers call it with the rows rewritten (the
  armed zero-row delete without). Pinned in the browser by `e2e/settings.roles.spec.ts` (Analisi reached client-side,
  back, the role saved, forward: the node is there).
- **`ExpenseImportSection` and `AccountSharingSection` render their own `Tile`** — the page places them in a grid cell
  and passes nothing but their props. Their reading lines come from the same pure module, so the wizard's phase
  («142 voci da importare, 6 righe scartate, 3 categorie da creare») and the grant list are stated in words before the
  controls, like every other tile.

> **H1 (2026-10-05)**: `userAge` is no longer written by the Settings page (declared in FIRE › «Il mio piano»); the IRPEF brackets (`coastFireTaxBrackets`) are edited in `components/settings/TaxBracketsTile.tsx`; «Parametri del piano» stays read-only. doc/guide/fire.md § H1.

## Settings — the FIVE places
- A new setting must be added to all five or it silently disappears: the type (`types/assets.ts`), the read mapping in
  `assetAllocationService.getSettings`, **BOTH** write chains in `setSettings` (the `targets` branch uses `setDoc` with
  no merge), and the draft wiring — since 2026-10-08 the slice of the tab that edits it in `lib/utils/settingsDraft.ts`
  (the field in the slice type, in `sliceSettings`, in `composeSettingsDocument` and, through the slice, in
  `isSliceDirty`) plus the control in that tab's view (`components/settings/tabs/<Tab>.tsx`, `onChange({ field })`) —
  but a FIRE-only toggle wires from `FireCalculatorTab.tsx` instead: the 5th place is "wherever the field's own save
  button lives". Guarded by `settingsRoundTrip`, whose `STORED_SETTINGS` fixture must carry the new field, or the
  round-trip stays green while the read mapping is still broken, AND by `settingsDraft` (`compose ∘ slice ≡ document`
  on `FULL_PAGE_SETTINGS`, `__tests__/fixtures/storedSettings.ts`, which must carry it at a non-default value — and the
  `WRITTEN_KEYS` checklist of that test names it). Worked example (2026-09-07): `performanceExcludesCash` («Liquidità
  fuori dalla base») — type, `getSettings`, both `setSettings` branches, the generale slice (`sliceSettings` default
  `?? false`, `composeSettingsDocument`), the Switch in `GeneraleTab`, the reading's `excludesCash` clause in
  `describePerformanceBase`, the two fixtures; its consumer is `resolvePerformanceBaseOptions` (Rendimenti + PDF), which
  reads it with the same `?? false` default as the two toggles beside it.
- **Second worked example, a whole nested object rather than a flag** (2026-09-18): `idealAllocation`
  (`IdealAllocationSettings`, doc/weight-optimizer-ate.md §7) — type on `AssetAllocationTarget`'s sibling
  `AssetAllocationSettings`, `getSettings`'s `idealAllocation: data.idealAllocation`, the `targets` branch's
  `serializeIdealAllocation`/`delete docData.idealAllocation`, the merge branch's `'idealAllocation' in settings` guard
  with `deleteField()`, the page's state/load/save/dirty-snapshot in the Allocazione tab, `IdealAllocationTile.tsx`'s
  own controls (since A1, 2026-10-07, EDITED in Allocazione — `ObiettiviDialog` writes `{ idealAllocation }` alone, from Strategia since RU8; `IdealAllocationSummary` was deleted with the Allocazione tab, and Impostazioni' «Salva» still carries the value it read), `describeIdealAllocation` for the reading, the `STORED_SETTINGS` fixture. **A SIXTH consumer outside
  Impostazioni reads it without going through `getSettings` at all**: `AccumuloTab`/`AccumulationPlanDialog`/
  `OptimizerPanel` (the PAC's Ottimizzato view) receive it as a prop from `app/dashboard/allocation/page.tsx`'s own
  `getSettings` call — a second independent load, same shape as the dashboard-overview/email sixth-and-seventh places
  above, because the Allocazione page already loads `settings` for `targets` and would otherwise fetch it twice.
- **Simulazioni shows what the typed numbers do to the portfolio** (2026-10-03, doc/fire-ipotesi/README.md L1): `MonteCarloMarketTile` takes `portfolio`
  (the weights of `useFireAssumptions`, from the SAVED targets) and prints «Il portafoglio target rende (composto): Bear · Base · Bull» with
  `portfolioScenarioBand` over the DRAFT, so a typed CAGR moves it at once (since Q1 2026-10-10: REAL, 30 years, Bear/Bull = 15th/85th percentile with the uncertainty). Read-only: it saves nothing.
- **`fireDatedFlows`** (F1, 2026-10-04, doc/fire-ipotesi/README.md § 12): the dated flows of the FIRE plan (at most 20), typed in FIRE › Calcolatore › Parametri › «Flussi nel tempo», saved by its «Salva» (plain write in both `setSettings` chains; an empty list is a value, absent = none), declared read-only in «Parametri del piano» («Flussi nel tempo»: «4» / «nessuno»). The settings page's own save re-passes it with the other FIRE fields; `settingsRoundTrip` carries it in `STORED_SETTINGS`.
- **`fireEmergencyFund`** (EF1, 2026-10-05, doc/fire-ipotesi/README.md § 14): the EUR (≥ 0) of the cash outside the portfolio the FIRE tabs keep out; typed in FIRE › Calcolatore › Parametri, saved by its «Salva», declared read-only in «Parametri del piano» («Fondo di emergenza»: the amount, «non impostato · …», or «da fissare nel Calcolatore (quota salvata 50%)»). USER-CLEARABLE like `plannedAnnualExpenses` (omitted in the `setDoc` chain, `deleteField()` in the merge chain); `0` is a value. The legacy **`fireCashToInvestPct`** (K1) is read ONLY by the RE5 conversion and is cleared (same two mechanisms) by the Calcolatore's first save; `settingsRoundTrip` carries both in `STORED_SETTINGS`.
- **`plannedAnnualExpenses` is the plan's expenses and CLEARABLE** (2026-10-03, doc/fire-ipotesi/README.md D5): typed in FIRE › Calcolatore › Parametri («Spesa del piano»,
  empty = from the Cashflow), never from Impostazioni (the «Parametri del piano» tile only declares it). Both `setSettings` chains guard it with
  `'plannedAnnualExpenses' in settings` (`delete docData.…` in the `targets` chain, `deleteField()` in the merge one), and so for the legacy
  `coastFireCustomExpenses` (also fixed in the merge chain, where `delete` kept the stale value); `settingsRoundTrip` carries both in `STORED_SETTINGS`.

- **Third worked example, a nested object saved ONLY when its tab is dirty** (2026-10-03, Monte Carlo T1): `monteCarloMarket`
  (`MonteCarloMarketSettings`, doc/montecarlo/README.md § 4.2) — type, `getSettings`, both `setSettings` branches
  (`'monteCarloMarket' in settings`: `delete docData.…` / `deleteField()`), the Simulazioni slice's `market` draft + origin + baseline
  (`marketSnapshotKey`, the seventh tab «Simulazioni», `?tab=simulazioni`), `MonteCarloMarketTile`, `describeMonteCarloMarket`,
  the dashboard-overview mapper (SIXTH place), the `STORED_SETTINGS` fixture. `handleSave` adds the key ONLY when the tab holds
  edits (`marketDirty`), so a Save in another tab never turns the defaults — or a legacy `monteCarloScenarios` — into a saved
  market behind the reader's back; it validates with `findMonteCarloMarketProblems` (bounds named by class and scenario) and
  writes the Oro sub-category EXPLICITLY (`undefined` in the draft = «never chosen, the default rule applies»; `null` =
  «Nessuna»). Consumers never read the field: `resolveMonteCarloMarketForPortfolio` (Monte Carlo tab, Ventaglio, this tab).
  **T2 added the correlations to the same draft** (2026-10-03): `marketDraft.correlations` (21 values) lives in the SAME
  snapshot, so the «Simulazioni» dot covers both tiles; `MonteCarloCorrelationsTile` (lists per class, the held classes open
  first) edits it. `handleSave` runs `correctUpperTriangle` (rule R5) and writes `correlations` only when they differ from the
  defaults; the pairs it moved (`changedPairs`) stay marked «scritto → usato» in `correlationCorrections` until the next Save
  or until the field is edited, and a toast says how many were adapted. Out-of-range pairs are refused BEFORE R5, by name.
  **T3 added the spread of the leverage** (2026-10-03): `marketDraft.leverageSpread` (a number, % — the resolver fills the 2,0%
  default), a row at the foot of `MonteCarloMarketTile`, in the SAME snapshot key; `toMonteCarloMarketSettings` writes
  `leverageSpread` only when it differs from `MONTE_CARLO_DEFAULT_LEVERAGE_SPREAD`, like the correlations, and
  `findMonteCarloMarketProblems` bounds it to 0–20%. No new top-level key: it lives inside `monteCarloMarket`, so no new place.
  **Q1 (2026-10-10) changed the shape**: `monteCarloMarket` is a v2 holding ONLY what the user typed (`classes` per class with `cagr` · `premium` · `volatility` ·
  `uncertainty`, `inflationRate`, `correlations`, `leverageSpread`, `goldSubCategory`); the draft is `MonteCarloMarketDraft.overrides`, the snapshot key is the
  NORMALISED document (a value typed back to the default is clean again), a saved v1 is migrated at read (`origin: 'migrated'`, `marketMigration` for the
  reading) and rewritten only by the next «Salva» of this tab. **The merge branch of `setSettings` writes `monteCarloMarketForMergeWrite`** (every missing key
  as `deleteField()`) — a plain v2 would leave the v1 body behind; `settingsRoundTrip` pins both chains.
- **A user-clearable field needs a different shape per branch**: `delete docData.x` in the no-merge branch,
  `deleteField()` in the merge branch — and the guard is `'x' in settings`, not `x !== undefined`. **The bug this
  prevents is invisible until a hard refresh**: the write succeeds, the toast says «salvate», the form still shows the
  cleared field — and the old value comes back on the next load, because the no-merge branch rebuilds the document from
  `...existingData` and `!== undefined` never overwrites it. On 2026-08-29 four fields were found without the guard and
  fixed — `userAge`, `riskFreeRate`, `dividendIncomeCategoryId`, `dividendIncomeSubCategoryId` — with the round-trip
  cases added to `settingsRoundTrip` (they fail on the pre-fix service, checked). **Adding the guard is safe only
  because `getSettings` returns EVERY key**: the callers that spread `...settings` (the FIRE tabs, Coast, Monte Carlo)
  carry the current value, so the guard rewrites it unchanged or deletes an already-absent field; callers that build a
  fresh object (registration) omit the key entirely. Re-check that before guarding a new field.
- **Only a hard refresh proves a setting was saved.** Reading the value back from Firestore proves the WRITE landed;
  it says nothing about whether `getSettings` maps the field back into the form. Verify a settings change by reloading
  the page and reading the FORM — that is the half of the round trip where the historical bugs live.
- **There is a SIXTH place for any setting the SERVER reads**: the settings mapper in
  `lib/services/dashboardOverviewService.ts` re-lists the same fields from the admin doc, independently of
  `getSettings`. `settingsRoundTrip` does not cover it — check it by hand. **And a SEVENTH for anything the periodic
  emails read**: `getSettingsAdmin` in `lib/server/monthlyEmailService.ts` is a third independent re-listing, narrow by
  default (it used to carry only the email fields). `familyMembers` was missing from BOTH server mappers until
  2026-08-31 and there is no type error for it — an absent field is simply `undefined` server-side.
  `pensionReturnStartMonth` joined it on 2026-10-14 (the email names the month's pension contributions only from
  there, doc/guide/email-pdf.md).
- **Store a boolean explicitly, never derive it** from other fields. All feature toggles live in
  `AssetAllocationSettings`, never in `UserPreferences`, and dirty-state snapshot keys contain **only persisted
  fields**, captured *after* the Firestore state is applied.
- **One Save button validates the whole page** — `handleSave` returns early when `composeSettingsDocument` names a broken
  target rule (before any read: a refused save costs no round trip), and must `invalidateQueries(queryKeys.settings.all(ownerId))`,
  the ONE settings key every reader shares (2026-09-29). The page's own reads go through the keys too: the form is seeded
  from `useSettings` (observed, 2026-10-08), «Annulla» re-reads with `queryClient.fetchQuery(settingsQueryOptions)` at
  `staleTime: 0` and so does the pre-read of «Salva» (the CURRENT document, for the two FIRE fields the write carries
  through), the cash accounts come from `useAssets` and the categories from `useExpenseCategories`. **A tab must not grow a second Save**: the
  Dividendi one was deleted on 2026-08-29 because `handleSave` already persisted its two fields, so the tab's own button
  was a second write path for the same data (it also re-read the doc first, and could therefore clobber a concurrent edit).
- **A field's slice must follow the TAB THAT EDITS IT, not the tab that consumes it**: `userAge`/`riskFreeRate`
  moved to the generale snapshot when the Profilo tile moved to Preferenze, BACK to the allocation one on
  2026-09-22 when they moved into the Auto-calcolo tile, and `riskFreeRate` to `GeneraleSlice` again with RU8
  (2026-11-23), when the targets left this page for Allocazione › Strategia (their draft: `lib/utils/targetsDraft.ts`,
  held by the Allocazione page; «Salva i target» writes through `setSettings`' `targets` branch); the default debit/credit accounts sit
  in `SpeseSlice` because Spese edits them. Get this wrong and the dot lands on the wrong tab, or on none, over an
  edited field.
- **Risk-free rate: typed or estimated** (2026-10-25, `lib/utils/riskFreeRate.ts`): `AssetAllocationSettings.riskFreeRate` is what the reader TYPED; absent, the rate in force is the ECB estimate — the AAA euro-area 10-year spot yield the daily cron already stores in `ecb-rate-cache/market-anchors` (Q3), the frozen anchor of 08/10/2026 before its first run (it replaced the old hard-coded 2.5). A typed value always wins (0 included); «Torna alla stima» (or an empty field) deletes the key on «Salva». The ONE rate feeds Sharpe/Sortino (page, PDF, periodic email — `resolveRiskFreeRate` at every call site), the metrics cache key, and The Bull's formula `125 − età − tasso × 5` in Allocazione (so a moving estimate moves the Azioni/Obbligazioni pair the draft shows while «Calcolo automatico» is on; the pair is written only by «Salva»). Existing documents keep their typed value: no migration. The targets' draft (`lib/utils/targetsDraft.ts`, Allocazione › Strategia since RU8) carries the estimate as `riskFreeEstimate` (action of the same name: both sides, never an edit, never written). FIRE and Monte Carlo do not read this field (they use the market anchors directly). The 10-year choice follows the formula's original source (BTP 10 anni); the €STR would be the textbook Sharpe rate, but the formula would then give ~5 points more equity — if the owner prefers it, only `resolveRiskFreeEstimate` changes.
- `cashflowHistoryStartYear` is shared (Cashflow / Storico / Assistant / overview) — never rename it page-specifically.
- **«Commissioni bancarie»** (Spese, 2026-09-25 as «Commissioni sui trasferimenti»; the fee of ANY row since 2026-10-10, doc/guide/cashflow.md — the keys keep their name): `transferFeeCategoryId` / `transferFeeSubCategoryId`, both
  user-clearable (`'x' in settings` in both `setSettings` branches), in the `spese` snapshot, read ONLY by the expense
  form (no server mapper). The Select lists the spending categories grouped by type — the fee row takes the category's
  type. `e2e/cashflow.transfer-fee.spec.ts` is the one spec that WRITES this page's settings: it picks the category,
  presses «Salva», reloads, and restores the WHOLE settings document in `afterAll`: «Salva» rewrites every field the page
  holds, and on the base seed it drops the allocation sub-targets (the seed's shape is not the page's), so restoring the
  two fee fields alone left `e2e/allocation.spec.ts` with no class row to open (seen red in the full run, 2026-09-25).

## Scaglioni IRPEF (R3, 2026-12-10)
Avanzate › «Scaglioni IRPEF» non è più una copia: i default sono gli scaglioni dell'anno fiscale in `lib/payslips/tax/years/` (gli stessi delle Buste paga, con la fonte). `coastFireTaxBrackets` salvato è una correzione solo se diverso da ogni legge con un file; «Simula una riforma» / «Torna alla legge» (`taxBracketsOverride` nella slice, `null` alla scrittura = campo tolto). Dossier: `doc/buste-paga/README.md` § 17, Esito R3.

## Composizione mobile

No composition, by design: a configuration page has no verdict and no question to answer first (DESIGN.md → The Declaration-Tile Rule), and every tile is a form the reader came to edit — a closed row would hide the control they came for. Below `desktop:` each tab keeps its grid in one column, two from `tablet:`; no strip, no closed row, no `mobile-sections:` key. `mobile:census` measures it as `target: false` (`perf/mobile-budget.json`), its screens a ceiling and not a goal.

## Per-page blind spots

- **Impostazioni**: `e2e/settings{,.mobile}.spec.ts` since 2026-09-22 — none of their tests WRITES (they edit and «Annulla», or press «Salva» on a tree the validation refuses, and compare the settings document's `updateTime`); `settings.roles.spec.ts` and `settings.draft.spec.ts` (2026-10-08) DO write, and restore the whole document in `afterAll`; the dialogs opened from here take the 2026-08-31 modal vocabulary; «Parametri del piano» and «Assistente» are READ-ONLY and list only the fields already saved — the assistant's mirror loses on read, so a never-synced preference makes the tile say where the truth lives instead of printing a default; the colour theme and the light/dark mode save themselves, outside the page's Salva, and mark no tab; the Costi tile shows the rate and the checking subcategory only with the duty on; the category count ignores types outside the four listed (transfers); the Allocazione panel's CONTENT unmounts on another tab (Radix keeps only the panel `div`), which is why an Auto-calcolo field is not in the DOM while Preferenze is open; the page never says WHOSE settings «Salva» writes when a co-owner is viewing another account (the readings no longer say «Hai …», but the header does not name the account); the tab pill measured 38×32 on touch until 2026-10-10, when `PageTabBar` grew to 44×44 (doc/guide/shell.md § Navigation; the switches got their 44×44 target on 2026-10-08). **Since 2026-10-08 a reload paints the form from the persisted document at once** (the skeleton was the page's until then, ~244 ms on the mirror, and its cells `[5], [7], [12×8]` did not match the tab's tiles): the header's line dates the settings document too while the fresh read is in flight, and that read RE-SEEDS the draft only while no tab is dirty — so an edit typed before the fresh document lands is kept, and a co-owner's change made meanwhile shows at the next «Salva» or «Annulla», not before. The skeleton remains for an account never read on this device. A view's own component stays mounted while its tab is inactive (only the panel's children unmount), so a `useState` at a view's ROOT would survive a tab change — which is why the rule says a view holds no FORM state at all, not «no state that would be lost»: `e2e/settings.draft.spec.ts` plants its falsification inside the panel. The dev-only snapshot tools (`NEXT_PUBLIC_ENABLE_TEST_SNAPSHOTS`) sit at the end of Preferenze as a full-width grid cell, inside the tab's panel.
