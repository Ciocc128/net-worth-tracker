# Indice del progetto — Net Worth Tracker

> **What it is + where it lives**, one line per area. Moved here whole from `CLAUDE.md` on 2026-12-21 (D-EXP-03 in
> `doc/decisions.md`), when `CLAUDE.md` became `@AGENTS.md` plus the notes for Claude. What the project is doing NOW is
> `doc/STATUS.md`; what shipped and when, `doc/cronologia.md`; the repo-wide rules, `doc/guide/convenzioni.md`.
>
> **Language**: this file is in English. Italian is reserved for user-facing UI text. Page and feature names stay
> Italian, because they are the labels the product shows: Panoramica, Patrimonio, Cashflow, Analisi, Rendimenti,
> Allocazione, Storico, Previdenza, Impostazioni.

## Stack
- Stack: Next.js 16, React 19 **with the React Compiler on** (since 2026-10-05), TypeScript 5, Tailwind v4, Firebase, Vitest, Framer Motion, Recharts, Yahoo Finance, Borsa Italiana scraping, Anthropic.
- `tsc` clean; **393 files / 8317 tests** green under `Europe/Rome` (2026-12-07) + **76 Playwright spec files** (last full run 2026-12-07, Mac, main ae6e8835, 9,6 min: 376 green, 1 skipped by design). Run Vitest under `TZ=Europe/Rome` too — every date fixture sits at noon, which structurally hides timezone bugs.

## Architecture Snapshot
- App Router; protected pages under `app/dashboard/*`.
- `lib/services/*` (service layer) → pure `lib/utils/*` → `lib/server/*` (server-only). React Query for caching/invalidation, its cache persisted to IndexedDB (doc/guide/cache-persistita.md). The expenses are read by WINDOW on Cashflow and FIRE, whole on Storico, Analisi and Centri (doc/guide/cashflow.md § Expenses by window).
- Italy timezone helpers in `lib/utils/dateHelpers.ts`; logic in pure, tested `lib/utils`/`lib/services` functions, Firestore-coupled code thin.

## Key Features (Active)
One line per area: the question it answers, then where it is described (README.md for what the user sees).

- **Where things live** (RU1, 2026-11-20): the menu's groups are `navGroups` (`lib/constants/navigation.ts`); DESIGN → The Home-Page Rule, The Adjust-Where-You-Look Rule, The Frequent-First Rule (`doc/riordino-ui/README.md` § 5.1).
- **Shell**: skip link · compact `PageHeader` · `PageTabBar` · `PageContainer` (1920) + `TileGridSkeleton` · sidebar · bottom pill + «Altro» drawer; a tile's eyebrow is an `<h3>`. Since 2026-09-28 the shell is in the prerendered HTML and renders BEFORE Firebase Auth resolves: `ProtectedRoute` wraps only the page inside `<main>`, with the generic skeleton («Verifica dell'accesso») as fallback; the profile waits as two `Skeleton` lines; a stored theme is on `<html>` from a `<head>` script. DESIGN → §5; doc/guide/shell.md (its stub: doc/guide/convenzioni.md → *Navigation*); doc/guide/stati.md, temi.md.
- **Shared account · Demo mode**: a second user as full co-owner (viewer `user.uid` ≠ owner `ownerId`); the demo auto-logs in from the landing and `useDemoMode()` gates every mutation. doc/guide/account-condiviso-demo.md.
- **Landing**: the Panoramica for someone with no data, the app's real tiles on a declared sample profile. doc/guide/landing.md.
- **Accesso e Registrazione**: one 420px tile, a verdict generated from the registration state, Italian errors only. doc/guide/accesso-registrazione.md.
- **Panoramica**: «come va il mese?» — rule-generated verdict over a tile grid on `GET /api/dashboard/overview`; the «Intestatari» tile (net worth by household member, payload `ownership`) when an asset names one. doc/guide/panoramica.md.
- **Patrimonio**: the portfolio's verdict (its driver an instrument) over six tiles, plus «Mutuo» per property with linked instalments (interest and principal by year, projected end); «Intestatari» (`Asset.ownerMemberId` / `ownerShares`, absent = in comune, `lib/utils/assetOwnership.ts`) with its Strumenti filter; Strumenti is the management table, a composite instrument's class chip split by class. doc/guide/patrimonio.md.
- **Registro operazioni**: BUY/SELL/ADJUSTMENT with cash settlement in cents (a sell net of the withheld tax), the asset doc rebuilt by full replay. doc/guide/registro-operazioni.md.
- **Cashflow › Tracciamento**: «come sta andando il mese?» on one period axis. doc/guide/cashflow-tracciamento.md; shared rules (sign, recurrence, a linked account moving on each row's own date, a transfer's fee as its own row, a mortgage instalment repaying its property's principal, CSV import, grouping, Sankey) in doc/guide/cashflow.md.
- **Budget** (no tab since CF10, 2026-12-16): the ceiling and the budgets are read in Tracciamento (verdict, Andamento, mosaic) and edited in «Piano dei budget» (doc/pianificazione-budget/README.md); the ceiling historicised by the daily cron; a row «Fuori dal budget» (`Expense.excludeFromBudget`, the ONE gate `countsTowardBudget`) counts in every figure but the budget's. doc/guide/cashflow-budget.md.
- **Centri di Costo** (optional): «quanto sta costando il progetto?», no axis and no pace. doc/guide/centri-di-costo.md.
- **Cashflow › Divisione** (optional): «quanto è costato in comune, e quanto resta a ciascuno?» — le entrate in comune pagano prima, le quote dividono il netto; il residuo è di denaro che si è mosso, il calendario è una clausola a parte. doc/guide/cashflow-divisione.md.
- **Analisi**: «dove vanno i soldi, e cosa è cambiato?» on a four-mode axis; the app's only Sankey, by type or — opt-in `spendingRolesEnabled` — by 50/30/20 role; below 640px the Flusso is a share bar and rows. doc/guide/cashflow-analisi.md; the roles in doc/guide/cashflow.md.
- **Dividendi**: «quanto rendono i miei flussi?»; received and announced never one figure; BTP Italia and BTP€i coupons; a payment credits the instrument's account, else the default, never an arrear. doc/guide/cashflow-dividendi.md.
- **Rendimenti**: «quanto rende il portafoglio, e rispetto a cosa?» — configurable base, six EUR benchmarks, per-instrument attribution; below a year the hero is the period's return, Contributi is the ONE capital the formulas neutralise. doc/guide/rendimenti.md.
- **Storico**: «come sono arrivato qui?» — wealth growth, contributions included; the Driver splits it into savings, measured market, sale taxes, mortgage, pension contributions and the rest, as a ledger that adds up to the euro behind each year. doc/guide/storico.md.
- **Allocazione**: «sono allineato al piano, e cosa faccio con i prossimi soldi?» — tre schede, Bilanciamento, Strategia (target per classe, portafoglio modello, criteri) e Accumulo (il PAC), legate dalla catena dei pesi — i tre piani nominano gli STRUMENTI da scambiare e prezzano la ritenuta; «prelevare X» significa X in mano; in Bilanciamento e nel PAC un prestito segue ciò che finanzia (`resolveAllocationRoleWithin`: classi nette dei debiti), l'ottimizzatore, il modello, FIRE, Monte Carlo ed Esposizione lo lasciano fuori. doc/guide/allocazione.md.
- **Previdenza**: «il fondo sta lavorando?» per contributor, the value typed from the statement ON the page, the year's contributions one row per month. doc/guide/previdenza.md.
- **FIRE**: Calcolatore (+ «Età obiettivo»: cosa serve per smettere a quell'età), Coast FIRE, What If, «Dopo il FIRE» (the Monte Carlo method: dal FIRE previsto, in euro di oggi; + «Spesa sostenibile»: quanto posso prelevare), Proiezione and Obiettivi, one verdict each (Proiezione: «quanto può valere il portafoglio tra N anni, e con che probabilità?», accumulo senza prelievi, euro di oggi). doc/guide/fire.md (+ fire-coast, fire-what-if, fire-monte-carlo, fire-proiezione, fire-obiettivi).
- **Assistente AI**: the verdict IS the context; SSE streaming, memory, goal proposals; flag `NEXT_PUBLIC_ASSISTANT_AI_ENABLED`, blocked in demo. doc/guide/assistente.md.
- **Hall of Fame**: «quali sono stati i mesi e gli anni migliori?», no axis. doc/guide/hall-of-fame.md.
- **Buste paga** (BP6–BP8, 2026-12-08; BP10–BP14 2026-12-09; BP8 = «Rielabora» a nuovo parser + il cron serale scrive l'HICP Italia in `ecb-rate-cache/hicp-italy`): «quanto mi arriva, e dove va il lordo?» — Cedolini with the Esploso, «Dove va il lordo» (Sankey) and the history tiles, Anno fiscale (the December saldo in four rows: plan, deductions recovered, December and the thirteenth, rest — BP10, D-BP31), ONE gross (the retribuzione) and ONE IRPEF (net − the further deduction) everywhere (BP10, D-BP29), the equity plan as a source of its own with the Sell to Cover refund typed on the payslip (`Payslip.offPayslip`, «Fuori busta» in the Esploso, BP11, D-BP30), complete benefits with the TFR, the policy premiums and the plan's net value, «Retribuzione totale» = the salary's net + benefits, fund and TFR on the thirteenth in the December estimate (BP12, D-BP33), the Marginale as a slope with its jumps as points (+1.000 € at 20.000, ±65 € of art. 13), the health fund's share among the contributions and the surtaxes «non calcolate» without a residence (BP13, D-BP34), the surtaxes of Bari, Milano, Padova, Torino and Roma from a dataset in the code (`lib/payslips/tax/surtaxes/2026.ts`, the residence saved as a reference or by hand, «presunto», the first year of work; BP14, D-BP36, D-BP37), upload and review of Intesa payslips with the PDF beside, manual entry; private to the uploader. doc/guide/buste-paga.md; dossier doc/buste-paga/README.md.
- **Impostazioni**: five tabs since RU9 (Account · Funzioni · Cashflow · Investimenti · Avanzate; Allocazione moved to Allocazione › Strategia with RU8), no verdict, one Save per page with the save state per tab (a dot, a bottom bar, «Annulla modifiche»); the write fan-out in doc/guide/impostazioni.md § Settings — the FIVE places.
- **States**: loading · nothing recorded · measured zero · failed read, on 20 surfaces — and, since 2026-09-29, «old but present»: the header's «Aggiornato alle HH:MM, sto rileggendo…» while a figure restored from the persisted cache is reread. doc/guide/stati.md; DESIGN → The Absence-Has-Three-Names Rule.
- **Dialogs and forms**: 40 modals on one vocabulary in `ResponsiveModal`; row deletes arm in the row. doc/guide/dialog.md; DESIGN → The Modal-Is-A-Tile Rule.
- **Periodic emails · budget email · PDF export**: rule-generated verdict first, AI comment second; every hex from `printTokens.ts`. doc/guide/email-pdf.md; DESIGN → The Out-Of-DOM Token Rule.
- **Solo fork** (dove il fork tiene il suo lato contro upstream: doc/guide/fork-scelte-ui.md): **Esposizione a cinque
  viste** (Titoli · Settori · Geografia · Valuta · Emittenti) su tabelle curate a cascata con Yahoo Finance, e ETF a leva
  come esposizione nozionale — doc/guide/allocazione.md; **Accumulo (PAC)**, un piano per strumento che propone e mai
  scrive da solo — doc/guide/accumulo.md; **Ottimizzatore dei pesi** dagli obiettivi di «Allocazione ideale» (QP
  convesso, secondo livello delle sottocategorie, due ingressi: il passo Target del PAC e il tile **Portafoglio modello** (ex Composizione ideale, A2: il risultato si salva, un solo solver); nel tile anche **«Con vendite mirate»**, tetto di tasse) — doc/guide/ottimizzatore.md; **import CSV** delle spese; **alias dei ticker** (`getAssetDisplayTicker`);
  la **guardia sulla prima operazione** del registro; il tema **Lime Frost** (una palette di ruoli) e i **ruoli
  50/30/20** nel Flusso di Analisi — doc/guide/temi.md, doc/guide/cashflow.md; il **motore Monte Carlo a sette classi**
  (lognormale su CAGR, ipotesi e matrice di correlazione in Impostazioni › Simulazioni, portafoglio a leva) — doc/guide/fire-monte-carlo.md.
- **Themes**: sixteen theme blocks (twelve + Lime Frost and Graphite light/dark, solo fork; the fork's default is Lime Frost since 2026-11-02, `:root` stays upstream's zinc) × nine chart slots through `useChartColors`, every block held to the distinctness floor by `__tests__/chartPaletteDistinctness.test.ts`. doc/guide/temi.md.

## Testing
- Vitest: `npx vitest run <file>`, `npm test -- <file>`, `npx tsc --noEmit`; new tests in `__tests__/`. Commands and traps: doc/guide/convenzioni.md § Commands. Guided verification, fixture accounts and probes: doc/guide/collaudo.md; spec retirement, release draft and critiques: doc/guide/documenti-rilascio.md.
- **Without production data**: the Firebase Emulator Suite (`npm run emulators` + `emulators:seed` + `dev:emulator`, a JDK) — SETUP.md → Step 6. **The owner's real data for a tour**: `npm run mirror:seed -- <email>` and `npm run mirror:remove` at the end (WORKFLOW.md § 3).
- **Browser (E2E)**: `npm run test:e2e` with the emulators up (Java ≥ 21), app on :3100 — SETUP.md → Step 7; doc/guide/e2e-emulatori.md. The FILENAME picks the project: `*.mobile.spec.ts` 390, `*.tablet.spec.ts` both 768×1024 and 1024×768 (since 2026-10-16).
- **Performance**: `npm run perf:budget`, `perf:bench`, `perf:census` — doc/guide/velocita.md (the budget, the benchmark, the census, the baselines and the register of raised ceilings; the fourteen PERF specs of 2026-09-26 were all implemented and retired by 2026-10-08). **First screen (mobile composition)**: `npm run mobile:census -- --email=census@example.com` and `npm run mobile:budget` on the same :3200 build, against `perf/mobile-budget.json` (doc/guide/prima-schermata.md; the baselines, the fixture table and the register of widened entries in doc/guide/prima-schermata-misure.md); a change to what a composed page shows first closes on both green. The nine MOB specs (2026-09-26 → 2026-10-17) are history: README.md § Documentation.

## Data & Integrations
Firestore client + admin (production in `eur3`; the Vercel functions in `fra1`, held by `__tests__/vercelConfig.test.ts`) · Yahoo Finance (prices, benchmark history) · Borsa Italiana scraping (Italian bonds, dividends) · Frankfurter (FX) · ECB Data API (no key: deposit rate history, market anchors, HICP Italy) · Anthropic (assistant, Rendimenti report, memory extraction) · OpenRouter (`OPENROUTER_API_KEY`: the email comments and TheBull's compilation, on an open model) · GitHub REST (`WIKI_GITHUB_TOKEN`, `WIKI_GITHUB_REPO`: the private vault — TheBull and `dati/` write it, F3/F4; the owner's periodic emails read it, F5) — which surface calls what: `lib/constants/aiModels.ts`.

## Known Issues (Active)
Only what crosses areas; an area's blind spots — behaviours that look like bugs and are not — close its `doc/guide/<tema>.md` (§ Per-page blind spots). The demo account's setup is in README.md → Known Issues, the shared account's in SETUP.md → Step 5b.

- **The AI surfaces do not share a model** (`lib/constants/aiModels.ts`): Rendimenti on `claude-sonnet-4-6`, the assistant on `claude-sonnet-5`, the periodic emails on GPT-6.1 Sol at effort high (2026-10-08, spec § 7.7; a closed model, declared exception), the weekly budget email on GLM 5.3 Flash (fp8/bf16/fp16 hosts only) and TheBull's compilation on DeepSeek V4.1 Flash with the reasoning off (spec § 7.3) — all definitive. A product decision each; the routes stay distinct.
- **Per-page blind spots** — the behaviours that look like bugs and are not — live at the end of each `doc/guide/<page>.md` (one *Per-page blind spots* section per page). Moved there verbatim from this file's Known Issues; this list keeps only the cross-cutting ones.
- **Every controlled `ResponsiveModal` opened without `returnFocusTo` drops focus on `body` when it closes** (Radix cancels its own restore when there is no `Trigger`; doc/guide/dialog.md). Rendimenti's two and Hall of Fame's two are fixed; the others take the opener when they are next touched.
- **Solo fork — `npm run lint` legge cartelle che git ignora** (`.claude/worktrees/`, `scratchpad/`): il lint vero è
  `npx eslint app components lib types e2e scripts __tests__`.
- **Solo fork — `CACHE_MATH_VERSION` è `'v{n}-fork'`** (`lib/services/performanceService.ts`): distinta da upstream qualunque
  forma abbia la chiave; un bump di upstream si porta come `v{n}-fork`. Il backfill di `averageCostEur` non riparte su
  un account che l'ha già eseguito con la versione del fork (stessa formula, innocuo).
- **`e2e/settings.mobile.spec.ts` › «Ripristina default» is intermittent in a FULL run** (2026-09-24, fork): the button
  measured 43,99999px against the `>= 44` floor once in two full runs — a sub-pixel height, green alone and in the whole
  `mobile` project. Upstream's own spec, left as is.
- **`e2e/modal.origin.spec.ts` is intermittent in a FULL run** (2026-09-21): it failed twice in a row and then passed
  twice with the same code — once with `components/ui/period-picker.tsx` reverted and once with it restored, so that
  change is not the cause (and it failed once more in the full run of 2026-09-22, green alone right after). When it fails, Rendimenti's «Periodo personalizzato» button has moved **23,4px** between the
  `boundingBox()` the spec takes and the origin captured at the click: a late reflow under suite load, roughly the
  height of the custom-period chip row. It passes alone, and in the `desktop` project alone. Not reproduced on demand,
  so not yet fixed — re-read this before trusting a single red run of it. **A second failure mode on 2026-09-29**
  (Windows laptop, the machine twice as slow as the day before): red at line 47 — no `data-state="closed"` frame inside
  the sampler's 2,6 s window, so the dialog opened more than ~1,5 s after the click — three times ALONE on a fresh
  `.next-e2e`, and identically with develop's `app/page.tsx` and `AuthShell.tsx` swapped in on the same server, so not
  the day's commit. The window is the spec's, not the app's: a slow machine can fail it without any regression.
- **`e2e/cashflow.dividendi.spec.ts` › «the form refuses…» is red after `cashflow.accounts` + `cashflow.budget`** (2026-09-30:
  3/3 on a clean `develop` worktree, 2/3 on the branch of PR #418, green alone): after the refusal the dialog stays open
  with its form reset — `reset` re-runs, cause not traced yet. Two of four full runs that day had it red; green in
  the evening's full run of the same day (162/162).
- **Thousands always separated** (2026-12-13, D-SM1, doc/guide/convenzioni.md): «1.100 €» on every surface; the four base specs that expected «1100 €» now expect the dot.
- **The icon rail's 44px targets are measured at 1440 with a mouse**; no fixture covers a ≥1440px tablet in landscape.
- **Two shared primitives stay below 44px on touch, on every page**: the `PageTabBar` pill below 1440 (inactive tabs
  38×32, icon only) and the `Switch` (36×20; its row's `Label` is clickable, the thumb alone is not). Measured on
  Impostazioni, 2026-09-22; left alone there because enlarging either changes every page at once.

## Key Files
Cross-cutting entry points only: each area's files open its guide (`doc/guide/<tema>.md` § Files), every pure module has
`__tests__/{module}.test.ts`, every page its `e2e/{page}*.spec.ts` where one exists.
- **Shell**: `app/dashboard/layout.tsx` (`<main>` = `page-main`), `app/dashboard/template.tsx`, `components/layout/{Sidebar,BottomNavigation,SecondaryMenuDrawer,SceneLink,PageHeader,PageTabBar,PageTabs,PageContainer,ThemePicker,LogoutDialog}.tsx`, `lib/utils/viewTransition.ts` (the ONE `startViewTransition`, `data-vt` scoping) + `lib/hooks/useSceneNavigation.ts` (the page scene), `lib/utils/themeTransition.ts`, `components/ui/sidebar.tsx` (`SIDEBAR_WIDTH_ICON`), `lib/constants/navigation.ts` (the ONE source of the nav arrays); tile primitives `components/ui/{tile,tile-method-note,series-legend,narrative-text,ranked-rows,tile-grid-skeleton,page-verdict}.tsx`, `lib/hooks/useRovingFocus.ts` (a list as ONE Tab stop), `lib/utils/narrative.ts` (`Narrative`, `VerdictTone`, `PageVerdictModel`)
- **Small-screen composition** (2026-10-10; the rules in DESIGN.md → Small-Screen Composition since 2026-10-17): `components/ui/{verdict-strip,page-rest}.tsx`, `Tile`'s `collapse`/`TileRowShell` and `ErrorNotice`'s `collapse`/`live`, `lib/hooks/{useMobileSections,useCompactLayout}.ts`, `lib/utils/{mobileSections,verdictStrip}.ts`, `--ease-spring` in `app/globals.css`; the tablet's columns and the landscape stage in `lib/utils/tabletComposition.ts` + `lib/hooks/useTabletComposition.ts`, the closed rows' answers in `components/ui/row-answers.tsx`, the landscape `components/layout/TabletRail.tsx` (2026-10-16); the sample page is Hall of Fame (doc/guide/hall-of-fame.md § Composizione mobile)
- **Shared primitives / utils** (each the single source of its rule): `components/ui/{composition-list,composition-bar,segmented-pill,drill-breadcrumb,chart-hover}.tsx`, `components/ui/charts/recharts.ts` (the ONE door to recharts); `lib/utils/numberInput.ts` + `components/ui/number-field.tsx` (the ONE reading and the ONE field of a typed figure, VI1); `lib/utils/expenseWindows.ts` (the ONE source of the expense windows) · `formatters.ts` · `metricColors.ts` (`getMetricValueColor`) · `assetPricing.ts` (`requiresManualPricing`) · `assetLiquidity.ts` · `expenseTypeTransition.ts` · `firestoreData.ts` (`removeUndefinedDeep`) · `dateHelpers.ts` (`endOfMonthBound`, `getItalyDateIso`, `isItalyDayAfter`) · `spendingProjection.ts` (the ONE month-end projection) · `recurrenceDates.ts` (the ONE source on recurrence)
- **Solo fork**: Esposizione `lib/utils/exposureEngine.ts` (`computeExposure`), `lib/server/portfolioExposureService.ts` +
  `lib/server/exposure/{profileResolver,yahooSource,issuerResolver}.ts`, `lib/constants/instrumentProfiles.ts`
  (`npm run exposure:report`/`exposure:refresh`); Accumulo `lib/utils/accumulationPlan{Utils,Schema,Matching}.ts`,
  `components/allocation/AccumuloTab.tsx` + `tiles/{QuestoMese,ClassiDelPiano,AccumuloVuoto,Obiettivi}Tile.tsx`, `lib/utils/accumuloSummary.ts`; Ottimizzatore `lib/utils/{boxProjection,activeSetQP,weightOptimizer,weightOptimizerNarrative}.ts`,
  `components/allocation/tiles/PortafoglioModelloTile.tsx` + `ModelEditDialog.tsx`, `lib/utils/modelPortfolio.ts`, `lib/services/modelPortfolioService.ts`, `types/modelPortfolio.ts`; temi `lib/utils/actionColor.ts` (i colori
  serviti sono `#hex`/`lab()`), il blocco Lime Frost in `app/globals.css`; Storico `lib/utils/storicoScrub.ts`
  (`resolveScrubView`); 50/30/20 `lib/utils/spendingRoles.ts`.
- **E2E**: `playwright.config.ts`, `e2e/*.ts`, `e2e/global-setup.ts`, fixtures `scripts/{seedEmulator.ts,seedPensionE2E,seedPensionBuchiE2E,seedAnalisiE2E,seedCoastFireE2E,seedCostCentersE2E,seedSplitE2E,seedHallOfFameE2E}.mts`; scripts `test:e2e`/`e2e:seed*`/`dev:e2e`; the production mirror `scripts/mirrorProdAccount.mts` (`mirror:seed`/`mirror:remove`)
- **`npm audit` keeps 20 advisories, none critical** (2026-10-08, after Next 16.4 / firebase-admin 14 / `npm audit fix`): all inside `firebase-tools` (the dev-only CLI; its fix is a semver-major downgrade) and `@grpc/grpc-js` under the client `firebase` SDK (fix = `firebase@9`, not an option). Re-read after the next `npm update`; never `npm audit fix --force`.
- **firebase-admin 14 pins the client `firebase` to ≥ 12.19 AND Node to 24** (2026-10-08): both want `@firebase/app` 0.16.2, and any lower `firebase` leaves two copies and kills the build on «Component auth has not been registered yet»; firebase 12.19 is +57 KB gz on every page (`doc/guide/velocita.md` § Registro). A Vercel Function never `require()`s an ESM-only package (`--no-experimental-require-module`, at any Node version): every Admin route was a 500 on the develop deploy of #436 (`ERR_REQUIRE_ESM` on `jose@6` via `jwks-rsa@4`), cured by the `overrides` → `jwks-rsa ^3.2.2` in `package.json`, held by `__tests__/vercelConfig.test.ts` (AGENTS.md § Server Layer).

## Design Context
Authoritative aesthetic spec: **DESIGN.md** — hand-maintained, **never regenerate it**; its YAML frontmatter is the normative layer read by the impeccable detector, `.impeccable/design.json` only the extensions sidecar (script-check before rewriting it). Product truth: **PRODUCT.md**. Rules are cited by name (DESIGN → **The X Rule**) and enforced by `components/ui/{tile,page-verdict,responsive-modal}.tsx`, `statesNarrative.ts` and `printTokens.ts`. A change to a page starts from its `doc/guide/<page>.md` and DESIGN.md's named rules.
