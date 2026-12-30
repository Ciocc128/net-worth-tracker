# Velocità e dimensione (budget, benchmark, census)

> **When to open this guide** — anyone touching `perf/budget.json`, `perf/routes.json`, the four scripts `scripts/perf{Budget.mts,Benchmark.mjs,Serve.mjs,RenderCensus.mjs}` or `lib/utils/perfBudget.ts`, a PR that makes a route grow past its ceiling, or anyone who has to say whether a change made the app faster or heavier. The tooling is in repo since 2026-09-28 (PR #409); this manual lived in `perf/README.md` until 2026-10-08, when the last of the fourteen PERF specs of 2026-09-26 was retired and their dossier (`doc/perf/`) with it — the measure they all started from is § Baseline storica below. `doc/guide/convenzioni.md` keeps the stub (`doc/guide/convenzioni.md § Performance tooling`, `doc/guide/convenzioni.md § Commands`); here is the full rule: how each tool is run, what every column means, the baseline in force, the before/after of every speed session and the register of raised ceilings (the body is in Italian, as the manual was written). The environment — the production build on :3200, the emulators, the mirror — is SETUP.md → Step 6-7 and WORKFLOW.md § 3. The first-screen census, which runs on the same build and port but measures composition rather than time, has its own guide since 2026-10-10: `doc/guide/prima-schermata.md`.

## Files

| File | Cosa | Tracciato |
|---|---|---|
| `scripts/perfBudget.mts` · `lib/utils/perfBudget.ts` (la metà pura, tenuta da `__tests__/perfBudget.test.ts`) | `npm run perf:budget` | sì |
| `scripts/perfBenchmark.mjs` · `scripts/perfServe.mjs` | `npm run perf:bench` · `npm run perf:serve` (la build di `npm run perf:build`, in `.next-perf`) | sì |
| `scripts/perfRenderCensus.mjs` | `npm run perf:census` | sì |
| `scripts/macRound.mts` · `lib/utils/macRound.ts` | `npm run mac:round` (§ Il giro Mac) | sì |
| `budget.json` | Il tetto di JS iniziale (gzip, KB) per route e per i chunk condivisi | sì |
| `routes.json` | Le route che il benchmark visita, uguali a `lib/constants/navigation.ts` (`__tests__/perfRoutes.test.ts`) | sì |
| `last-run.json` | Tutte le run e le mediane dell'ultimo `perf:bench` | no |
| `last-census.json` | Tutte le run e le mediane dell'ultimo `perf:census` | no |

**Le simulazioni FIRE fuori dal thread principale (F12, 2026-11-24, `doc/simulazioni-worker/README.md`)**: «Dopo il FIRE» e Proiezione calcolano in
un Web Worker (un chunk a sé, `fireSimulation.worker`) e tengono in memoria le ultime tre corse per tipo. Sonda nel cloud, `next dev` a CPU 4×,
seed di base: il long task più lungo all'apertura di Dopo il FIRE passa da 7361 ms (simulazione sul thread principale) a 1248 ms (il resto è il
disegno della scheda in sviluppo); al ritorno sulla scheda 695 ms, nessuna corsa. Sulla build di produzione (Mac, 2026-11-24, CPU 4×): apertura di Dopo il FIRE 3045 → 628 ms a 1440 e 3025 → 313 ms a 390, Proiezione 1640 → 449 ms e 1652 → 0; al ritorno sotto i 100 ms (dossier § 9).

## Il giro Mac — `npm run mac:round` (D-WF-35, 2026-12-30)

`npm ci && npm run mac:round` (macOS o Linux, senza opzioni) esegue nell'ordine `perf:build`, `perf:budget`,
`mobile:census -- --email=census@example.com` e `mobile:budget`, e avvia e chiude da sé emulatori e `perf:serve`.
I log completi stanno in `.mac-round/` (gitignored, svuotata a ogni giro), il riepilogo in `.mac-round/summary.md`,
senza percorsi locali. Esce 1 per un rosso o per una misura che doveva girare e non ha girato.

| Esito | Quando |
|---|---|
| verde | il comando è uscito 0 |
| rosso | è uscito con errore: il riepilogo riporta le violazioni (prime 15), o la coda del log |
| avviso | `mobile:budget` verde con voci informative oltre il budget; una nota a parte se Node non è il 24 |
| non eseguito | porta 4000, 8080, 9099 o 3200 già occupata (non parte nulla), build fallita, un servizio che non parte, censimento senza corsa; oppure dal 1 al 4 del mese e l'ultimo giorno, che non fa uscire 1 |

- **Gli emulatori partono vuoti**, senza `--import`/`--export-on-exit` di `npm run emulators`: `.emulator-data` può
  contenere il mirror di produzione, e il censimento semina da sé il suo fixture. Lo stato salvato non viene toccato.
- **Chiude solo ciò che ha avviato** (un gruppo di processi per servizio, anche con Ctrl-C); non uccide mai «chi
  ascolta sulla porta».
- `mobile:budget` non legge mai la corsa di un giro precedente: se il censimento non ha scritto la sua, è «non eseguito».
- La parte pura è `lib/utils/macRound.ts` (`__tests__/macRound.test.ts`), il resto `scripts/macRound.mts`.
- Le cifre di `mobile:budget` valgono solo sul Mac: in un contenitore Linux i font cambiano la composizione.

## Il budget — «quanto JS spedisce ogni route?»

```bash
npm run perf:build && npm run perf:budget                          # legge .next-perf (predefinito dal 2026-11-23)
npm run build && npm run perf:budget -- --dist=.next             # la build normale, esplicita
npm run perf:budget -- --write   # abbassa i tetti alla misura di oggi (+2%); non ne alza mai uno
```

Due secondi, nessun server. Per ogni `server/app/<route>.html` della build somma il gzip dei `<script
src="/_next/static/chunks/…">` e lo confronta con il tetto (`lib/utils/perfBudget.ts`, `compareRoutesToBudget`).
**Esce 1** se una route supera il suo tetto, se una pagina nuova non ha un tetto, se un tetto guarda una pagina che la
build non ha più, o se un tetto è più alto di quello in `HEAD` senza un `raisedBy` nuovo.

| Colonna | Significato |
|---|---|
| chunk | quanti `<script>` iniziali la pagina carica prima di poter disegnare |
| raw KB / gz KB | la loro somma su disco, prima e dopo gzip (1 KB = 1024 byte) |
| testo | caratteri di testo nel `body` dell'HTML prerenderizzato. Fino al 2026-09-28 era 0 su ogni route dashboard (solo lo spinner); da allora ogni route porta la shell — skip link, le voci della sidebar, la bottom nav, l'attesa dell'auth — e conta qualche centinaio. Una route tornata a 0 ha rimesso la shell dietro il cancello (`e2e/shell.boot.spec.ts` legge lo stesso HTML) |
| tetto | `initialJsGzKB` di `budget.json`; `(condivisi)` = i chunk che OGNI route dashboard carica, `sharedGzKB` |

Sotto la tabella, i chunk iniziali più grandi con le route che li usano: è così che si sono viste le copie di recharts
(quattro chunk da 350 KB raw, uno per pagina) e il PDF nel grafo di Storico, fino al 2026-09-30.

**Le copie di una libreria** (`libraryCopies` in `budget.json`, dal 2026-09-30): quante chunk di TUTTA la build — iniziali
e pigri — possono contenere una libreria, riconosciuta da una firma che solo il suo codice scrive
(`LIBRARY_SIGNATURES` in `lib/utils/perfBudget.ts`: per recharts `recharts-wrapper`, il div che ogni suo grafico rende).
`{ "recharts": 1 }`: una seconda copia è ROSSO, e lo è anche una firma che non trova nulla (il controllo non guarderebbe
più niente). È una regola, non una misura: `--write` la ricopia com'è. Visto rosso il 2026-09-30 con una sparkline che
importava `'recharts'` direttamente — e con la firma `recharts-cartesian-grid` di allora rimasto VERDE, perché la
sparkline non usa quel modulo: la firma va presa dal cuore che OGNI uso della libreria si porta dietro.

**Lasciati stare, senza una spec che li prenda** (2026-09-30): il modulo di Firestore resta nel grafo del root
layout, anche su `/login` (con `firebase/auth` 136 KB gz, misura del 2026-09-26) — la LETTURA bloccante davanti alla
shell è già andata (`contexts/AuthContext.tsx`, 2026-09-28), il modulo no, e toglierlo dal login è un lavoro a parte;
`radix-ui` (il pacchetto ombrello), `date-fns/locale` e papaparse (solo Impostazioni › spese, in una tab) non sono
stati verificati nell'analizzatore: il dubbio sul tree-shaking di `radix-ui` resta aperto.

### Il ratchet e il tetto alzato

- Un tetto nasce dalla misura +2%, arrotondato per eccesso (535 → 546), e **si abbassa solo con una misura**
  (`--write`), mai a mano. Una spec che riduce una route abbassa il suo tetto nello stesso commit.
- **Una funzione nuova può alzare un tetto** (proprietario, 2026-09-27): la PR che fa crescere una route oltre il tetto lo
  ALZA a mano nello stesso commit, con `"raisedBy": "#NNN: perché"` sulla route (`sharedRaisedBy` per i condivisi), la
  misura prima/dopo di `perf:budget` e una riga nel registro qui sotto. Un `raisedBy` uguale a quello del rialzo
  precedente non basta: una motivazione vecchia non copre una crescita nuova. Il tetto alzato torna a scendere con la
  prossima spec che riduce, e `--write` allora toglie il `raisedBy`.
- Il tetto precedente è quello di `git show HEAD:perf/budget.json`: il controllo guarda il commit, non l'indice.

### Registro dei tetti alzati

**2026-12-28, giro Mac di PB4 (#419, `1dca17f` contro main 21f608ff, stessa sessione)**: `/dashboard/hall-of-fame` passa da
653,0 a 653,1 KB gz (30 byte gz in un chunk iniziale), tetto 653 → 654; confermato dal proprietario. `/dashboard/cashflow`
passa da 870,5 a 871,2 e resta rossa di proposito con il tetto a 804; `/dashboard` e allocation sono rosse anche su main.

**2026-12-07, giro Mac su main ae6e8835 (dopo #254)**: 17 voci su 17 sotto il tetto, nessun rialzo. `/dashboard/assets` è
**al tetto**: 757,9 KB gz su main, 758,0 su 758 con le correzioni della finestra di eliminazione dello stesso giorno. La prossima
aggiunta a Patrimonio alleggerisce qualcosa o alza il tetto.

**2026-12-24, giro Mac di VI1 (#367, `7fce25b` contro main 291f4759)**: `/dashboard/cashflow` passa da 840,6 a 846,3 KB gz,
+5,7 per il campo degli importi nella finestra Spese e nel piano dei budget. Era già rossa su main e il tetto resta 804
di proposito: si alleggerisce, non si alza.

**2026-12-28, giro Mac di IM6 (#410, main d09ee48 contro il ramo, `perf:build` nel cloud con le cifre del Mac)**: sei route
oltre il tetto per il codice degli accantonati. Nessun tetto alzato: Panoramica, landing e Analisi caricavano TUTTE le frasi di
Tracciamento per una sola (`netFigureClass` e `printedDelta` dal trio, `describeCategoryShare`, `describePeriodCashflow`), e
quasi ogni pagina le letture degli accantonati dentro `expenseService` e `useExpenses`. Le frasi condivise sono ora in
`cashflowSharedNarrative.ts`, il colore in `netFigureClass.ts`, i fatti della riga in `setAsideRow.ts`, le letture in
`setAsideExpenseService.ts` e `useJudgedExpenses.ts`. Rispetto a main: `/` 556,1 → 540,0 (tetto 557 → 551), Panoramica 666,3 →
653,0, Analisi 707,1 → 699,5, FIRE 880,6 → 880,0, Impostazioni 686,0 → 685,3, Hall of Fame 652,7 → 653,0. Cashflow
861,1 → 870,5: è la pagina della funzione, rossa di proposito come `/dashboard` e allocation. **Regola: una pagina che non è
Tracciamento non importa valori da `cashflowNarrative.ts` né da `judgedMonth.ts`.**

**2026-12-26, giro Mac di VI2 (#390, `a4e3740` contro main 73a4026)**: il campo degli importi portava tre route oltre il
tetto (Patrimonio 777,2 → 784,9, Storico 811,1 → 816,6, Impostazioni 683,3 → 688,3). Invece di alzarli, le finestre con un
importo sono ora UN chunk pigro (`components/dialogs/amountDialogs.ts`, aperto da `lazyAmountDialogs.ts` e precaricato a
pagina pronta). Con main d21b54d: Patrimonio 697,2, Storico 809,3, Impostazioni 677,4; `--write` abbassa i tetti di Patrimonio
e di Previdenza, già alleggerita su main. Una finestra nuova con un importo entra in quel file: con due o più chunk il
bundler rimescola il codice condiviso e altre route passano il loro tetto. Misura `perf:build` nel cloud, che dà le cifre
del Mac al decimo.

| Data | Route | Da → a (KB gz) | PR | Perché |
|---|---|---|---|---|
| 2026-12-27 | due route (fork) | analisi 707 → 708 (707.2) · buste-paga 701 → 702 (701.2) | #409 (REN15b, parte 1) | Il segno dei conti saltati (`settlementSkipped`) è codice condiviso; crescita non bisecata, misura nel cloud. **Restano rosse come su main**: `/dashboard`, allocation, cashflow, hall-of-fame, settings, traguardi. Confermato dal proprietario il 2026-12-28 |
| 2026-12-27 | quattro route (fork) | hall-of-fame 652 → 653 (652.8) · performance 696 → 697 (696.6) · settings 685 → 686 (685.9) · traguardi 841 → 842 (841.1) | giro Mac di IM4 e della virgola | Meno di 1 KB ciascuna, dalla crescita del codice condiviso e delle funzioni unite il 27/12 (misura Mac su main a14bc2d). **Restano rosse di proposito** `/dashboard`, allocation e cashflow: si alleggeriscono, non si alzano. Confermato dal proprietario |
| 2026-12-27 | due route (fork) | `/` 556 → 557 (556.2) · analisi 706 → 707 (706.3) | #408 (IM5) | Il confronto senza le spese «Fuori dal budget» è codice condiviso: +0,3 KB contro main ec5d6c9 nella stessa sessione (Mac). **Restano rosse come su main**: `/dashboard`, allocation, cashflow (860,5 → 861,3), hall-of-fame, performance, settings, traguardi. Confermato dal proprietario |
| 2026-12-26 | /dashboard/fire-simulations (fork) | 874 → 875 (874.2) | PD2, capitale entrato nel grafico del fondo | La seconda linea di `NetWorthSparkline` pesa 0,3 KB nel codice condiviso con questa route, che era a 873.9. Confermato dal proprietario. |
| 2026-12-26 | cinque route (fork) | / 555 → 556 (555.3) · /dashboard/fire-simulations 873 → 874 (873.9) · /dashboard/hall-of-fame 651 → 652 (651.8) · /dashboard/performance 695 → 696 (695.9) · /dashboard/traguardi 833 → 834 (833.1) | IM2, spese senza un giorno certo (#391) | Il codice condiviso della voce senza giorno (il form, la lettura del periodo) pesa circa 1,3 KB su queste route. Confermato dal proprietario. |
| 2026-12-27 | /dashboard/buste-paga (fork) | 699 → 701 | VI3c, la virgola negli importi | +1,7 KB gz (698,4 → 700,1, build cloud contro il ramo VI3b): il campo importo condiviso nelle finestre dei cedolini. Confermato dal proprietario il 2026-12-27. |
| 2026-12-27 | fire-simulations · settings · traguardi (fork) | 875 → 881 · 684 → 685 · 840 → 841 | VI3b, la virgola negli importi | +5,8 · +6,0 · +0,7 KB gz (874,6 → 880,4 · 679,0 → 685,0 · 839,5 → 840,2, build cloud contro main 4c66ce8): il campo importo condiviso in FIRE e nelle schede di Impostazioni. Le altre route rosse (`/dashboard`, allocation, cashflow, hall-of-fame, performance) lo sono già su main e non sono toccate. Confermato dal proprietario il 2026-12-27. |
| 2026-12-27 | /dashboard/traguardi (fork) | 834 → 840 | VI3a, la virgola negli importi | +6,1 KB gz (833,1 → 839,2, build cloud contro main 93319f3): il campo importo condiviso nelle finestre dei traguardi e nel Dettaglio. Caricare le due finestre a richiesta portava la route a 807 ma ridistribuiva i chunk e faceva sforare altre route. Da confermare dal proprietario. |
| 2026-12-26 | `/dashboard/buste-paga` (fork) | 697 → 699 (698.2) | VI2 (#390) | La route non carica codice di VI2: cambia il raggruppamento dei chunk condivisi quando le finestre con un importo escono dal JS iniziale di Patrimonio (−74 KB), Storico e Impostazioni. Sei divisioni diverse provate, nessuna sotto 698.2. Confermato dal proprietario il 2026-12-26. |
| 2026-12-26 | due route (fork) | /dashboard/traguardi 832 → 833 (832.3) · /dashboard/history 812 → 813 (812.9) | REN5 «quanto ha reso uno strumento» | Le due route non caricano codice di REN5: cambia il raggruppamento dei chunk condivisi (`perf:build` nel cloud, main 15ee442 e ramo nella stessa sessione). Movimenti è ora un chunk a sé e Patrimonio scende da 777,2 a 771,5 KB gz sotto il tetto di 778. Da confermare dal proprietario. |
| 2026-12-25 | `/dashboard/performance` (fork) | 694 → 695 (694.2; main 694.0 nella stessa sessione) | REN3a (#385) | `listDistributions` in `returnFlows.ts`: un solo elenco dei dividendi per i rendimenti della pagina e per i totali del PDF. Main era già al tetto. Due varianti più compatte arrivavano a 694.1, sempre oltre: tenuto il codice già rivisto. Misura `perf:build` nel cloud, dove le altre route danno le cifre del Mac. Confermato dal proprietario il 2026-12-26 |
| 2026-12-25 | otto route (fork) | / 554 → 555 (554.2) · /login 493 → 494 (493.5) · /dashboard/assets 776 → 778 (777.2) · /dashboard/assistant 720 → 721 (720.1) · /dashboard/fire-simulations 872 → 873 (872.1) · /dashboard/hall-of-fame 650 → 651 (650.6) · /dashboard/performance 692 → 694 (693.9) · /dashboard/settings 683 → 684 (683.2) | REN12a «i Rendimenti seguono le spese» (#382) | Rendimenti +2,2 KB gz (691,7 → 693,9): l'impronta delle spese, la lettura con le sue righe, il periodo personalizzato come query; le altre +0,1…0,8 dal codice condiviso. `/`, /login e /dashboard/assets erano già sopra il tetto su main (554,1 · 493,3 · 776,4). Misura `perf:build` sul Mac, main aaeb3e9 contro 27e5cb611 nella stessa sessione, tetto = misura arrotondata su. Restano rosse, come prima, Panoramica, Allocazione e Cashflow. **Da confermare dal proprietario.** |
| 2026-12-24 | `/dashboard/assets` (fork) | 773 → 776 (775.4) | TB6, D-TL24 | La terza riga di Patrimonio misura lo spazio libero (`useFillRows`, `tileFill`, `BreathingRows`, che la route non caricava) ed elenca gli asset di ogni intestatario: +2,5 KB contro i 772.9 del ramo di partenza b1d0534d. Misura uguale sul Mac e nel cloud; confermato dal proprietario il 2026-12-24. `/dashboard` +1,0 (663,3 → 664,3, già rossa): gli stessi moduli di prima, che il bundler ora divide in due chunk invece di uno e si comprimono meno; l’elenco nuovo non c’è dentro |
| 2026-12-24 | `/dashboard/pension` (fork) | 706 → 711 (710.4) | #367 (VI1) | Il campo degli importi e la sua lettura entrano nelle due finestre del fondo, importate dalla pagina: +4,7 KB contro i 705.7 di main 291f4759 nella stessa sessione. Confermato dal proprietario |
| 2026-12-23 | `/dashboard/buste-paga` (fork) | 696 → 697 (696.3) | #361 | Correzioni della review: confronto sul conguaglio in ogni punto, ritenute prima di dicembre nel conto. Confermato dal proprietario |
| 2026-12-23 | `/dashboard/buste-paga` (fork) | 695 → 696 (695.6) | #361 | Conguaglio e IRPEF di dicembre separati nella stima: righe, frasi e calcolo nuovi nella tab Anno fiscale, importata dalla pagina. Confermato dal proprietario |
| 2026-12-23 | cinque route (fork) | traguardi 831 → 832 (831.7) · hall-of-fame 649 → 650 (649.2) · history 811 → 812 (811.2) · performance 691 → 692 (691.7) · settings 682 → 683 (682.2) | REN11 (D-REN36–41) | `perf:build` Mac, rispetto a main 6b360c17 (830.7 · 648.9 · 811.0 · 690.7 · 682.0 KB gz). Calendario e chiavi mensili, rollover della cache; crescita condivisa da 0,2 a 1 KB per route. Analisi resta sotto il tetto dopo TB4. |
| 2026-12-23 | `/dashboard/assets` (fork) | 772 → 773 (772.1) | #350 (FIX Movimenti) | Correzioni della seconda review (strumento assente nella lettura, modulo compilato una volta per apertura): +0,1 KB sopra i 772.0 del ramo con main 2680311f. Confermato dal proprietario |
| 2026-12-22 | `/dashboard/assets` (fork) | 770 → 772 (771.5) | #350 (FIX Movimenti) | Le finestre Movimenti e operazione, importate staticamente dalla pagina, hanno ora lo stato di attesa, l’errore con «Riprova» e il blocco delle azioni: +2,3 KB contro i 769.2 di main 0add19a2 nella stessa sessione (+0,3–0,4 KB di `useIsMutating` anche su history e performance, sotto il tetto). Confermato dal proprietario |
| 2026-12-22 | `/dashboard/performance` (fork) | 690 → 691 (690.1) | #346 (TB1) | «Strategia senza buchi»: +0,1 KB di codice condiviso (690.0 su main nella stessa sessione). Confermato dal proprietario |
| 2026-12-22 | sette route (fork) | analisi 705 → 706 (705.8) · assets 768 → 770 (769.2) · fire-simulations 871 → 872 (871.3) · traguardi 830 → 831 (830.5) · hall-of-fame 648 → 649 (648.8) · history 809 → 811 (810.5) · `/register` 494 → 495 (494.1) | #344 (PB2) | La finestra «Piano dei budget» porta i chunk condivisi da 557.4 a 557.8 KB e queste route +0,3–1,5 KB (confronto con main prima di #343, stessa macchina; causa non bisecata). Cashflow scende da 846.9 a 840.7. **Restano rosse**: `/dashboard`, allocation, cashflow, già oltre prima. Confermato dal proprietario. |
| 2026-12-20 | tredici route (fork) | `/` 546 → 554 (553.4) · analisi 695 → 705 (704.4) · assets 761 → 768 (767.7) · assistant 717 → 720 (719.3) · buste-paga 688 → 695 (694.3) · fire-simulations 865 → 871 (870.7) · traguardi 826 → 830 (830.0) · hall-of-fame 644 → 648 (647.8) · history 806 → 809 (809.0) · pension 702 → 706 (705.3) · performance 685 → 690 (689.9) · settings 676 → 682 (681.3) · `/register` 493 → 494 (494.0) | giro Mac di RB1–RC3 e DB1–DB3 (#325–#335, main 16193bf7) | Cresciute tra il 10 e il 20 dicembre. Buste paga: dicembre a consuntivo, CU, «Chiudi anno», lo stipendio in Cashflow; le quattro finestre (dettaglio, impostazioni e revisione, chiusura e CU) sono diventate chunk pigri, da 747.3 a 694.3. Patrimonio: tipo fiscale e zainetto (RC1) più deriva. Le altre: deriva dei merge, causa non bisecata. **Restano rosse di proposito**, da alleggerire in un lavoro a parte: `/dashboard` 660.3 su 644, allocation 713.6 su 688 (era 729.7, `TaxLossesDialog` ora pigro), cashflow 846.9 su 804 (842.4 già prima di DB2). Tetto = misura arrotondata su; confermato dal proprietario. |
| 2026-12-10 | cinque route (fork) | buste-paga 673 → 688 (687.9) · traguardi 824 → 826 (825.3) · pension 700 → 702 (701.3) · settings 675 → 676 (675.6) · `/login` 492 → 493 (492.1) | giro Mac di BU1–BU3 e R3 (#289–#292, main fa71f32a) | Buste paga +15 KB: «Fonti e calcolo» (`TileMethodNote`) e «per mese» di Cumulati portano nel JS iniziale il popover di Radix (un chunk di 9,5 KB gz solo di questa route; la misura del giro precedente, sul suo worktree, ne aveva 33 invece di 34), il resto sono i dialoghi Residenza e Impostazioni delle buste paga, le fonti in parole e le risposte (+3,8 KB nel chunk della pagina). Traguardi, Previdenza e Impostazioni: R3, `fireService` importa gli scaglioni da `lib/payslips/tax/params` e Impostazioni ha la tile con la legge. `/login` +0,1, deriva del codice condiviso. Misura `perf:build` sul Mac, tetto = misura arrotondata su; confermato dal proprietario («ok vai» nel thread). |
| 2026-12-10 | una route (fork) | buste-paga 670 → 673 (672.5) | giro Mac della revisione Buste paga (BP10–BP15, #282–#286, main c890d748) | La revisione aggiunge alla pagina la scomposizione del conguaglio in quattro righe, il piano azionario come fonte, i benefit completi, la marginale a pendenza e salti, le addizionali da elenco con Parametri, la riga di dicembre stimato e il form delle voci attese. Le altre route nei loro tetti. Tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-12-09 | tre route (fork) | allocation 677 → 688 (687.5) · history 805 → 806 (805.9) · pension 699 → 700 (699.7) | giro Mac della revisione di Allocazione (AR1–AR6, main d9753853) | Allocazione +10,5 KB: le tre schede in ordine B · S · A, il tile Regola, Effetto dei target, la pillola `sm` e la terza cifra di Bilanciamento; history e pension sforano di meno di 1 KB, probabilmente il codice condiviso (la pillola `sm`), causa non bisecata. Tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-12-08 | sette route + una nuova (fork) | allocation 676 → 677 (676.5) · cashflow 803 → 804 (803.2) · fire-simulations 864 → 865 (865.0) · traguardi 823 → 824 (823.4) · hall-of-fame 643 → 644 (643.4) · pension 698 → 699 (698.3) · settings 674 → 675 (674.2) · `/dashboard/buste-paga` nuova: 670 (656.8 + 2%) | giro Mac di BP8 (#266) | Le sette route misurano lo stesso su main 7a8e2123 e sul ramo di BP8: la deriva era già su main, non è di questa PR. Buste paga non aveva ancora un tetto (BP6/BP7). Misura `perf:build` sul Mac in un worktree senza `.env.local`. **Da confermare dal proprietario.** |
| 2026-12-07 | sette route (fork) | assets 758 → 761 (760.7) · cashflow 800 → 803 (802.5) · fire-simulations 863 → 864 (864.0) · traguardi 822 → 823 (822.7) · performance 683 → 685 (684.1) · `/` 545 → 546 (545.1) · assistant 716 → 717 (716.1) | calendario dei campi data (#256 + chunk lazy del volto con il mouse) | `DateField` (`components/ui/date-field.tsx`) entra nel JS iniziale delle route con un modulo che ha un campo data: ramo nativo, segnaposto, caricatore; il volto con il mouse (`date-field-desktop.tsx`) e la griglia sono chunk a sé, il Popover c'era già in quelle route. #256 da sola pesava +2,8…+5,9 KB (sei route rosse al giro Mac), il chunk lazy la porta a +0,6…+2,7; pension torna sotto il suo tetto. `/` e assistant: deriva di 0,1 KB, erano già al tetto. Misura `perf:build` sul Mac (branch 85efbd76), tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-27 | quindici route (fork) | `/dashboard/traguardi` 800 → 822 (821.2, misura reale della rotta nuova) · `/` 539 → 545 · allocation 669 → 676 · analisi 691 → 695 · assets 755 → 758 · assistant 712 → 716 · cashflow 799 → 800 · hall-of-fame 640 → 643 · history 801 → 805 · pension 694 → 698 · performance 679 → 683 · settings 668 → 674 · /login 487 → 492 · /register 488 → 493 · `/dashboard/fire-simulations` 879 → 863 (862.5, scende) | giro Mac dopo RU10, RU11, ES1, ES2 | Deriva dei merge dal 2026-11-22; misura `perf:build` sul Mac (main c0cfdb13). **`/dashboard` NON sale**: ES2 («Verso il FIRE») l'aveva portata da 641.0 a 707.6 perché `page.tsx` importava lo skeleton dal modulo del tile e così il motore FIRE finiva nel chunk iniziale; lo skeleton ora è in `VersoIlFireTileSkeleton.tsx` e la route misura 642.6 (tetto 644 invariato). **Da confermare dal proprietario.** |
| 2026-11-25 | tre route (fork) | /dashboard/settings 812 → 668 (667.8) · /dashboard/allocation 686 → 669 (669.0) · /register 487 → 488 (487.4) | RU9 «Impostazioni in cinque schede» | Settings e Allocazione **scendono** (RU9, P6: le schede di Impostazioni sono a richiesta; Allocazione già a chunk dopo RU8): misura `perf:build` sul Mac (ramo `claude/project-thread-qjs7zh`, a1769793), tetto = misura arrotondata su. `/register` sale di 0,4 KB: deriva dei merge, la route non è toccata da RU9. Le nove voci `impostazioni` di `mobile-budget.json` si riscrivono al misurato (5,04 → 3,01 a 390, 3,44 → 2,10 a 768, 4,55 → 2,82 a 1024; nessuna sale), senza `raisedBy`. **Da confermare dal proprietario.** |
| 2026-11-25 | due route (fork) | /dashboard/analisi 690 → 691 (690.4) · /dashboard/assets 753 → 755 (754.4) | giro Mac dopo RU8 (#236) | Deriva dei merge dei giorni, nessun modulo solo suo; misura `perf:build` sul Mac (main c47998c6), tetto = misura arrotondata su. `/dashboard/allocation` scende invece 849 → 686 (671.7, `--write`): Accumulo e Strategia sono chunk a sé (criterio 18 di `doc/allocazione-strategia/README.md`). **Da confermare dal proprietario.** |
| 2026-11-24 | tre route (fork) | /dashboard/fire-simulations 876 → 879 (878.4) · /dashboard/pension 693 → 694 (693.3) · /login 486 → 487 (486.1) | F12 «simulazioni FIRE in un worker» (#238) | Il client del worker, il deposito e l'hook entrano nel JS iniziale di FIRE (+2,8 KB gz); il guscio del worker è un chunk a sé (632 B gz). Pension e login: deriva dei merge, nessun modulo solo loro; misura `perf:build` sul Mac (main eee66b10), tetto = misura arrotondata su |
| 2026-11-23 | una route (fork) | /dashboard/analisi 686 → 690 (689.7; main 687.1 nella stessa sessione) | Totali mensili Fase B | Analisi legge i totali (`useExpenseFlows`, `loadExpenseFlows` e il client dei totali nel suo JS iniziale, +2,6 KB gz); misura `perf:build` nel cloud contro main nella stessa sessione, tetto = misura arrotondata su. Da riconfermare sul Mac e da allineare con #231. **Da confermare dal proprietario.** |
| 2026-11-23 | `/dashboard/assets` (fork) | 752 → 753 (752.8) | RU7 «Patrimonio, prima schermata» (#234) | Il totale basso a desktop, la riga Operazioni/Conti alta come il totale e `useScrollsVertically` pesano +1 KB gz su questa route; misura `perf:build` sul Mac (main d0811384), tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-23 | otto route (fork) | /dashboard/allocation 847 → 849 (848.3) · /dashboard/assets 750 → 752 (751.8) · /dashboard/cashflow 797 → 799 (798.3) · /dashboard/fire-simulations 875 → 876 (875.6) · /dashboard/history 799 → 801 (800.5) · /dashboard/pension 691 → 693 (692.1) · /dashboard/performance 676 → 679 (678.3) · /dashboard/settings 809 → 812 (811.3) | thread «Alleggerire Storico dal motore PDF» | Deriva dei merge, nessun modulo solo suo: il motore del PDF non è nel JS iniziale di Storico (`import()` al clic, verificato). La misura rossa di 1196 KB era di una `.next` vecchia di ottobre letta per errore; ora `perf:budget` legge `.next-perf` di default. Misura `perf:build` pulita sul Mac, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-22 | due route (fork) | /dashboard 643 → 644 (643.1) · /dashboard/cashflow 796 → 797 (796.2) | giro Mac su main 7fdd33c7 (dopo #218–#221) | Deriva dei merge del giorno, nessun modulo solo suo; misura `perf:build` sul Mac, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-22 | (condivisi) e una route (fork) | /dashboard/analisi 685 → 686 (685.4) · condivisi 558 → 559 (558.1) | Giro UM5 (PR #228) e deriva dei merge di UM5a/UM5b | Nessun modulo solo suo (il feed a 720 px, il menu degli anni e il contorno in Accumulo sono classi e condizioni); misura `perf:build` sul Mac, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-22 | cinque route (fork) | /dashboard/allocation 846 → 847 (846.1) · /dashboard/assistant 711 → 712 (711.2) · /dashboard/fire-simulations 874 → 875 (874.1) · /dashboard/history 798 → 799 (798.4) · /dashboard/pension 690 → 691 (690.7) | giro Mac dopo UM1 (#214), UM3 (#215), #216 | Deriva dei merge del giorno, nessun modulo solo suo (UM1 toglie lo stagger e riscrive le uscite, #212/#216 la forma delle schede); misura `perf:build` sul Mac su main 9d73b0bc, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-22 | nove route (fork) | / 538 → 539 (538.1) · /dashboard/allocation 845 → 846 (845.7) · /dashboard/assets 745 → 750 (749.4) · /dashboard/cashflow 795 → 796 (795.5) · /dashboard/history 797 → 798 (798.0) · /dashboard/pension 689 → 690 (689.9) · /dashboard/performance 675 → 676 (675.1) · /dashboard/settings 808 → 809 (808.5) · /register 486 → 487 (486.1) | F14 (#209), RU3 (#207) e deriva dei merge | La finestra `AssetDeleteDialog` e il rapporto «dove è usato» pesano +4,4 KB gz su /dashboard/assets; le altre route +0,1…1,0 (RU3 e deriva); misura `perf:build` sul Mac, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-21 | quattro route (fork) | /dashboard/analisi 684 → 685 (684.1) · /dashboard/assistant 710 → 711 (710.2) · /dashboard/fire-simulations 872 → 874 (873.3) · /dashboard/hall-of-fame 639 → 640 (639.2) | RU4 (#204) e deriva dei merge del giorno | I grafici FIRE sull'asse di `fireChartAxis` (+1,3 KB gz su /fire-simulations); le altre tre route +0,1…0,2; misura `perf:build` sul Mac, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-21 | (condivisi) e quattordici route (fork) | / 536 → 538 (537.1) · /dashboard 639 → 643 (642.1) · /dashboard/allocation 842 → 845 (844.6) · /dashboard/analisi 681 → 684 (683.8) · /dashboard/assets 742 → 745 (744.5) · /dashboard/assistant 707 → 710 (709.9) · /dashboard/cashflow 792 → 795 (794.4) · /dashboard/fire-simulations 869 → 872 (871.5) · /dashboard/hall-of-fame 636 → 639 (638.9) · /dashboard/history 794 → 797 (796.6) · /dashboard/pension 686 → 689 (688.3) · /dashboard/performance 672 → 675 (674.4) · /dashboard/settings 805 → 808 (807.7) · /login 485 → 486 (485.7) · condivisi 554 → 558 (557.3) | Fascia desktop (PR #197, doc/fascia-desktop/README.md) | `ShellBand`, `ShellBandPortals` e le varianti `band:`/`max-band:` stanno nei condivisi di route: +2…+3 KB gz su ognuna (i tetti erano del 2026-11-20, il giorno prima); misura `perf:build` sul Mac, tetto = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-11-20 | nove route (fork) | /dashboard 636 → 638 (637.3) · /dashboard/assets 737 → 740 (739.7) · /dashboard/assistant 705 → 706 (705.1) · /dashboard/fire-simulations 865 → 867 (866.7) · /dashboard/hall-of-fame 633 → 635 (634.1) · /dashboard/history 790 → 792 (791.8) · /dashboard/pension 682 → 684 (683.5) · /dashboard/performance 667 → 670 (669.6) · /dashboard/settings 801 → 803 (802.9) | F06 / P1 «perf:budget verde su main» (riallineamento) | Misura `perf:build` + `perf:budget -- --dist=.next-perf` (2026-11-20, base «main + CI F06», 6cccf28a); solo rialzi, tetto = misura arrotondata su; le altre sette voci restano sotto il tetto del 2026-11-16. Deriva dei merge di main (F07, S2a, F11 ecc.). **Da confermare dal proprietario.** |
| 2026-11-16 | (condivisi) e quattordici route (fork) | condivisi 551 → 553 (552,4) · / 535 → 536 (535,7) · Panoramica 634 → 636 (635,5) · Allocazione 838 → 840 (839,6) · Analisi 678 → 679 (679,0) · Patrimonio 735 → 737 (736,6) · Assistente 704 → 705 (705,0) · Cashflow 788 → 790 (789,5) · FIRE 864 → 865 (864,8) · Hall of Fame 631 → 633 (632,3) · Storico 788 → 790 (789,1) · Previdenza 680 → 682 (681,7) · Rendimenti 665 → 667 (666,1) · Impostazioni 799 → 801 (800,7) · accesso 484 → 485 (484,8) · registrazione 486 invariato (485,2) | F06 / P1 «perf:budget verde su main» | Misura `perf:build` + `perf:budget -- --dist=.next-perf` (2026-11-16, branch claude/project-thread-jvtsj4 89370a92, non ancora con main a1131479); tetto = misura arrotondata su, scelta del proprietario (2026-11-16) invece di cercare 1–2 KB. Deriva dei merge dopo il 2026-11-03 (fascia in alto, F07 ecc.), nessun modulo solo suo. **Da confermare dal proprietario.** |
| 2026-11-03 | (condivisi) e tredici route (fork) | condivisi 550 → 551 · / 534 → 535 · Panoramica 629 → 634 · Allocazione 828 → 838 · Analisi 662 → 678 · Patrimonio 730 → 735 · Assistente 702 → 704 · FIRE 855 → 864 · Hall of Fame 626 → 631 · Storico 784 → 788 · Previdenza 675 → 680 · Rendimenti 661 → 665 · Impostazioni 794 → 799 · registrazione 484 → 486 | CS1 (#166) e riallineamento dei tetti | Misura sul Mac, 2026-11-03, `perf:build` + `perf:budget` su main 91c4f14b e sul suo padre 533905d4. **Il Calendario delle spese pesa +8,2 KB gz solo su Analisi** (669,2 → 677,4; 32 chunk iniziali prima e dopo). Il resto è deriva anteriore alla PR: tredici route erano già sopra il tetto sul padre con gli stessi numeri (±0,2 KB), Analisi di +7,2. Cashflow (787,8 su 788) e accesso (483,9 su 484) restano dentro. Tetti = misura arrotondata su, scelta del proprietario 2026-11-03 («alzo le 14 route ai valori misurati»). |
| 2026-10-18 | undici route (fork) | / 533 → 534 · Panoramica 628 → 629 · Allocazione 818 → 828 · Patrimonio 718 → 730 · Assistente 701 → 702 · Cashflow 775 → 776 · Hall of Fame 625 → 626 · Rendimenti 660 → 661 · Impostazioni 793 → 794 · accesso 482 → 484 · registrazione 482 → 484 | R11-T1 dell'undicesimo riallineamento | Upstream #471–#476: gli Intestatari e le quote di un asset (`assetSlice`, `assetOwnership`, il tile in Panoramica e Patrimonio, il filtro in Strumenti), «Fuori dal budget», i prestiti netti in Allocazione, `ThemeColorSync`; misure su `perf:build`, tetto = misura arrotondata su. |
| 2026-10-17 | (condivisi) e quindici route (fork) | condivisi 544 → 550 · tutte le route +1…+11, la più grande Allocazione 807 → 818 | T5 del decimo riallineamento | La composizione mobile e tablet di upstream (MOB-01…09: rail di icone, `VerdictStrip`, `PageRest`, righe chiuse, composizione tablet) sulle pagine condivise, fianco a fianco con i moduli solo-fork; misure su `perf:build`, tetti = misura arrotondata su. **Da confermare dal proprietario.** |
| 2026-10-17 | sette route (fork) | / 519 → 520 · Panoramica 608 → 609 · Allocazione 805 → 807 · Patrimonio 700 → 703 · FIRE 841 → 843 · Previdenza 662 → 663 · Impostazioni 778 → 779 | T4 del decimo riallineamento | I debiti come asset `loan` di upstream (#445/#446): la migrazione, il «Mutuo» per prestito, la commissione su ogni riga e la lettura del mutuo del piano FIRE attraverso il prestito (`lib/utils/fireMortgages.ts`) stanno nei condivisi di route; misure 519.3 · 608.5 · 806.5 · 702.7 · 842 · 662.2 · 778.6 KB gz. |
| 2026-10-17 | (condivisi) e sei route (fork) | condivisi 534 → 544 · / 511 → 519 · Allocazione 593 → 805 · Patrimonio 699 → 700 · FIRE 736 → 841 · Previdenza 661 → 662 · Impostazioni 701 → 778 | T3 del decimo riallineamento | Il codice solo-fork che upstream non ha: la scheda Accumulo, il Portafoglio modello e l'ottimizzatore in Allocazione, le schede FIRE (Il mio piano, Proiezione, Monte Carlo a sette classi), la settima vista Simulazioni di Impostazioni, il tutto sotto il React Compiler. Misura: `perf:build` + `perf:budget -- --dist=.next-perf`. Debito aperto: caricare in lazy le schede Accumulo e Proiezione, che spostano ~200 KB fuori da Allocazione. |
| 2026-10-17 | `/` | 458 → 479 | T2 fork | Misura 468.7 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard` | 546 → 561 | T2 fork | Misura 549.2 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard/allocation` | 527 → 775 | T2 fork | Misura 759.1 KB gz. fork (T2, riallineamento a upstream #422): la pagina porta le due schede Bilanciamento e Accumulo, il PAC, l'ottimizzatore, il portafoglio modello e l'Esposizione a cinque viste, che upstream non ha; il tetto di upstream (527) misura la sua pagina |
| 2026-10-17 | `/dashboard/analisi` | 576 → 588 | T2 fork | Misura 576.3 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard/assets` | 733 → 761 | T2 fork | Misura 745.9 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard/cashflow` | 744 → 763 | T2 fork | Misura 747.9 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard/fire-simulations` | 667 → 774 | T2 fork | Misura 758 KB gz. fork (T2, riallineamento a upstream #422): «Il mio piano», la Proiezione, i flussi datati, il motore Monte Carlo a sette classi e Dopo il FIRE, che upstream non ha |
| 2026-10-17 | `/dashboard/hall-of-fame` | 545 → 561 | T2 fork | Misura 549.6 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard/pension` | 601 → 619 | T2 fork | Misura 606.6 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/dashboard/settings` | 625 → 721 | T2 fork | Misura 706.8 KB gz. fork (T2, riallineamento a upstream #422): la scheda Simulazioni (ipotesi di mercato, correlazioni, scaglioni IRPEF) e la copertura del cambio, che upstream non ha |
| 2026-10-17 | `/login` | 424 → 436 | T2 fork | Misura 426.5 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-17 | `/register` | 424 → 436 | T2 fork | Misura 426.9 KB gz. fork (T2, riallineamento a upstream #422): il codice del fork sopra la base di upstream (Lime Frost, ruoli 50/30/20, import CSV, guardie del registro, funzioni solo-fork) |
| 2026-10-16 | Allocazione · Analisi · Patrimonio · Cashflow · FIRE · Hall of Fame · Storico · Previdenza · Rendimenti · Impostazioni | 593 → 595 · 648 → 651 · 704 → 707 · 764 → 766 · 736 → 738 · 615 → 617 · 772 → 773 · 661 → 663 · 651 → 653 · 701 → 702 | #467 (ritiro) | **Lo stage del tablet in orizzontale** (DESIGN.md → The First-Screen Rule e The Closed-Row Rule): la rail di icone `components/layout/TabletRail.tsx` nel layout di ogni pagina della dashboard, e le risposte delle righe chiuse — `components/ui/row-answers.tsx` e una funzione `describe*ClosedAnswers` per pagina. Stessa macchina, stessa sessione: la build del codice mergiato (conservata per la prova N / N+1) e quella del ritiro, `perf:budget` sulle due: Allocazione 592,6 → 595, Analisi 647,6 → 650,5, Patrimonio 703,7 → 706,8, Cashflow 763,3 → 765,9, FIRE 735,4 → 737,7, Hall of Fame 613,8 → 616,2, Storico 770,1 → 772,6, Previdenza 660,6 → 663, Rendimenti 649,7 → 652,5 (32 → 33 chunk iniziali), Impostazioni 699,7 → 701,6 (condivisi fermi a 265); sotto i loro tetti Panoramica 613,4 → 616,2, Assistente 689,9 → 692, la landing 513,5 → 515,3, login e register +1,1. I tetti sono la misura arrotondata su, OK del proprietario in sessione |
| 2026-10-16 | Patrimonio | 703 → 704 | #466 | **La composizione tablet** (DESIGN.md → The First-Screen Rule; doc/guide/convenzioni.md § Tailwind Breakpoints and Responsive Layout): le diciannove griglie composte prendono `lib/utils/tabletComposition.ts` e `lib/hooks/useTabletComposition.ts` (il layout puro e tre funzioni di classe e stile) e ogni cella una classe e uno stile in più. Stessa macchina, stessa sessione, `perf:build` prima/dopo: Patrimonio 702,8 → 703,7 (condivisi fermi a 265); sotto i loro tetti Panoramica 612,5 → 613,4, Allocazione 590,9 → 592,6, Analisi 646,6 → 647,5, Cashflow 762,3 → 763,3, FIRE 734,1 → 735,4, Hall of Fame 612,9 → 613,8, Storico 769,2 → 770,1, Previdenza 659,6 → 660,6, Rendimenti 648,7 → 649,7. La prima versione (il `collapse` avvolto con `flushSync`) pesava ~0,7 KB in più per route e ne mandava cinque oltre il tetto; con la colonna di righe che si aprono sul posto resta Patrimonio. Il tetto è la misura arrotondata su, scelta del proprietario in sessione |
| 2026-10-15 | Patrimonio | 702 → 703 | #464 | **La composizione mobile di Allocazione, Previdenza e FIRE** (le guide § Composizione mobile): Patrimonio non importa nulla della spec, ma con le primitive della composizione mobile (2026-10-10) su nove route Turbopack riequilibra i chunk comuni — stessa macchina, stessa sessione, `perf:build` prima/dopo: Patrimonio 701,4 → 702,8 (35 chunk iniziali, condivisi fermi a 265), Analisi 645,2 → 646,6 e Storico 768,6 → 769,2 sotto i loro tetti; le tre route della spec Allocazione 586,3 → 590,7, Previdenza 654,9 → 659,5, FIRE 728,4 → 734,1 (le primitive, i selettori, `FireLockScope`) sotto i loro. Il tetto è 703 per scelta del proprietario in sessione |
| 2026-10-14 | Patrimonio · Cashflow | Patrimonio 699 → 702 · Cashflow 763 → 764 | #462 | **La composizione mobile di Patrimonio** (doc/guide/patrimonio.md § Composizione mobile): la route carica ora le primitive della composizione mobile (2026-10-10) — `VerdictStrip`, `PageRest`, `useMobileSections`, `TileRowShell` su Radix `Collapsible` — come la Panoramica il 2026-10-11. Misura sulla stessa macchina, stessa sessione, `perf:build` prima/dopo: Patrimonio 696,1 → 701,4 (33 → 34 chunk iniziali, condivisi fermi a 265); Analisi 640,5 → 645,2 e Storico 764,7 → 768,6, composte nella stessa spec, restano sotto i loro tetti (648, 772); Hall of Fame 612,8 → 612,9. **Cashflow** sfora senza codice suo: con sei route che caricano le primitive Turbopack le sposta in un chunk comune, che anche Cashflow carica — 761,6 → 763,1, 37 → 38 chunk iniziali (0,1 KB è la prop nuova di `CashflowKpiTrio`). I tetti sono 702 e 764, non la misura +2%: scelte del proprietario in sessione |
| 2026-10-11 | Panoramica · / | Panoramica 608 → 623 · / 511 → 521 | #452 | **La composizione mobile della Panoramica** (doc/guide/panoramica.md § Composizione mobile): la pagina carica ora le primitive della composizione mobile (2026-10-10) — `VerdictStrip`, `PageRest`, `useMobileSections`, `TileRowShell` su Radix `Collapsible` — e il nuovo `lib/utils/overviewSummary.ts`. Misura sulla stessa macchina, stessa sessione, `perf:build` prima/dopo: Panoramica 603,3 → 610,7 (29 → 30 chunk iniziali, condivisi fermi a 265); la landing, che rende le stesse tessere (`CashflowTile` con la didascalia del calendario e `NarrativeText`, `PatrimonioTile` con i blocchi sollevabili), 509,5 → 511,2; Patrimonio 693,8 → 695,1 e Hall of Fame 611,7 → 612 restano sotto i loro tetti. I due tetti sono la misura +2% come per #432 e #436; OK del proprietario in sessione |
| 2026-10-08 | (condivisi) e quattordici route (tutte tranne Assistente) | condivisi 483 → 534 · / 469 → 511 · Panoramica 569 → 608 · Allocazione 553 → 593 · Analisi 611 → 648 · Patrimonio 669 → 699 · Cashflow 732 → 763 · FIRE 698 → 736 · Hall of Fame 574 → 615 · Storico 735 → 772 · Previdenza 631 → 661 · Rendimenti 612 → 651 · Impostazioni 670 → 701 · login 424 → 474 · register 424 → 475 | #436 | **Una dipendenza, non una funzione**: `firebase` 12.13 → 12.19 (`@firebase/firestore` 4.14.1 → 4.17.2, +5% unpacked; auth e app invariati) porta +57 KB gz nel chunk vendor che ogni pagina carica (135,6 → 192,2), e `next` 16.2.12 → 16.4.0 ne toglie 16 (→ 190,7). Misurato a parità dell'altra: condivisi 482,8 → 539,5 con Next 16.2 + firebase 12.19, → 523,5 con Next 16.4. **Non si può restare a 12.13**: `firebase-admin` 14 vuole `@firebase/app` 0.16.2, che solo firebase ≥ 12.19 porta — con ogni versione inferiore `npm ls @firebase/app` ne mostra due e la build muore su «Component auth has not been registered yet» (provato su 12.13, 12.16, 12.18). Il tetto è la misura +2%; l'Assistente resta sotto il suo (680,8 su 700) |
| 2026-10-05 | dodici route (tutte tranne Cashflow, login e register) | / 458 → 469 · Panoramica 546 → 569 · Allocazione 527 → 553 · Analisi 576 → 611 · Patrimonio 733 → 780 · Assistente 670 → 700 · FIRE 667 → 698 · Hall of Fame 545 → 574 · Storico 698 → 735 · Previdenza 601 → 631 · Rendimenti 578 → 612 · Impostazioni 625 → 670 | #432 | Il React Compiler acceso: ogni componente porta la sua memo cache, +20–26% gz sul codice dei componenti (stimato file per file e confermato dalla build). Misura senza / con il compiler, stessa sessione, Mac: condivisi 475,5 → 482,8 (dentro il tetto) · / 452,4 → 459,4 · Panoramica 538,3 → 557,0 · Allocazione 520,5 → 542,0 · Analisi 565,6 → 598,2 · Patrimonio 731,7 → 764,7 · Assistente 660,7 → 686,1 · FIRE 655,3 → 683,7 · Hall of Fame 541,3 → 562,5 · Storico 684,9 → 720,0 · Previdenza 593,5 → 618,0 · Rendimenti 569,4 → 599,5 · Impostazioni 624,3 → 656,7. **Cashflow SCENDE** 736,2 → 717,3 (tetto 744 → 732): con il compiler cresceva a 832,5 e il primo numero a freddo da 616 a 730 ms, quindi le quattro tab non di default sono diventate `lazyComponent` nella stessa spec. I tempi non regrediscono: A/B ravvicinato, 7 run, Cashflow 593 / 593 ms, long task 0 / 0; Analisi (controllo) 920 / 951 |
| 2026-09-30 | (condivisi) | 470 → 483 | #418 | Il condiviso non sale perché una route è cresciuta: `date-fns`, `date-fns-tz`, `lib/utils/dateHelpers.ts` e `lib/utils/formatters.ts` (54 moduli, ~14 KB) che ogni pagina carica stavano in chunk PER PAGINA, una copia a pagina, e ora stanno nei chunk condivisi (analizzatore Turbopack, prima/dopo: l'insieme dei moduli che ogni pagina carica è lo stesso). Misura 464,6 → 473,5. Patrimonio cresce a parte (+7,4, dentro il suo tetto): recharts è ora UN chunk con i moduli di tutti i grafici |

## Il benchmark — «quanto ci mette l'app a mostrare un numero?»

In tre terminali, con gli emulatori e l'account mirror (dati veri, nessuna scrittura in produzione):

```bash
npm run emulators                              # terminale 1
npm run mirror:seed -- <email di produzione>   # una volta; a fine sessione: npm run mirror:remove
npm run perf:build                             # build di produzione in .next-perf, puntata agli emulatori
npm run perf:serve                             # terminale 2: lo standalone su http://localhost:3200
npm run perf:bench -- --runs=3                 # terminale 3: ~3 minuti su 11 route
```

**Le opzioni vanno SEMPRE dopo `--`**: senza, npm le tiene come `npm_config_*` e lo script non le vede. **E da
PowerShell 5.1 il `--` viene mangiato** (2026-09-28): `npm run perf:budget -- --dist=.next-perf` ha letto in silenzio la
`.next` di due settimane prima — la riga `[perf:budget] build <dir> (BUILD_ID of <data>)` in testa dice quale build sta
leggendo, e da Git Bash i due comandi ricevono le opzioni. `--email=`
(default `mirror@example.com`), `--runs=`, `--routes=assets,history` (nomi di `routes.json`, con o senza
`/dashboard/`, o il nome della pagina), `--warm-only`, `--cold-only`, `--mobile` (390×844 e CPU 4×), `--cpu=N`,
`--revisit` (il secondo caricamento della route dopo una prima visita: la cache persistita, § Revisit). La porta è :3200 perché :3000 è
il server del giro e :3100 quello di Playwright. `perf:serve` cerca `server.js` sotto `.next-perf/standalone/`, perché
Next ci ricopia il percorso del progetto: su un checkout Windows sta in `Documents/GitHub/net-worth-tracker/`. Un `perf:serve`
rimasto vivo tiene quella cartella e fa fallire il `perf:build` successivo con `EBUSY: rmdir …/standalone` (2026-10-12):
prima della build si ferma per PID (`Get-CimInstance Win32_Process … -match 'perfServe'`), e un `curl 127.0.0.1:3200`
che risponde 000 non prova che sia morto — ascolta su `localhost` (IPv6).

**Cold** — contesto nuovo, login vero sul form, caricamento completo della route; ms dal `navigationStart`:

| Colonna | Significato |
|---|---|
| auth | Firebase Auth risolto: l'attesa dell'auth — lo skeleton generico che `ProtectedRoute` mostra dentro `main`, etichettato «Verifica dell'accesso» — se ne va, nello stesso commit in cui il nome del profilo compare nel piè della sidebar (dal 2026-09-28; prima era lo spinner). Il marcatore vive in UNA funzione dello script, `isAuthPending`; legge `main` e non la sidebar perché con `--mobile` la sidebar è uno Sheet chiuso, fuori dal DOM |
| h1 | il titolo della pagina è nel DOM |
| primo numero (run 1) | la prima cifra in euro dentro `main`: la mediana, e fra parentesi la prima run — una run 1 molto più lenta è una cache fredda, non una regressione (sotto) |
| LCP · long task · CLS | dal `PerformanceObserver` |
| Firestore · API | richieste del browser a Firestore emulato e alle route `/api/*` (in `last-run.json` con durata e `Server-Timing`) |
| a regime | run che hanno visto titolo e cifra entro 20 s |

**Warm** — un contesto, un login, poi le route una dopo l'altra cliccando i link della shell (la scena di pagina,
aprendo il menu del profilo per Impostazioni); ms dal click: `url` (il pathname è cambiato), `skeleton mostrato` (in
quante run la pagina nuova ha mostrato un'attesa — una cache di React Query non ne mostra), `primo numero` (una cifra in
euro, nessuno skeleton, sulla pagina NUOVA: nulla conta finché il titolo della vecchia è a schermo), long task nel frattempo.

**Letture che sembrano difetti e non lo sono**:
- Firestore emulato risponde in ~1 ms: in produzione ogni round trip vale 50–150 ms, quindi le pagine con più richieste
  in serie sono più lente di quanto la tabella mostri.
- Subito dopo `mirror:seed` la prima run cold di Rendimenti e di FIRE sta intorno ai 10 s: il mirror non copia le cache
  (`performance-cache`, riepiloghi) e l'app le ricalcola alla prima apertura. Una seconda corsa non lo mostra più.
- Allocazione chiama Yahoo solo per un ticker assente o scaduto in `instrument-profile-cache`; il benchmark lo vede come
  tempo della route `/api/portfolio/instrument-profiles`, non come chiamata esterna.
- I TEMPI si confrontano solo sulla stessa macchina, nella stessa sessione (rumore ±10%); i CONTEGGI ovunque.

## Baseline in vigore (cold 2026-09-28 · warm 2026-09-29, macchina Windows, mirror, nessun throttling)

Build di `develop` con #400, #401, #403 e la nuova Esposizione (#407). Mirror: 1539 spese, 45 snapshot, 31 operazioni.

**Cold** (mediane di 3):

| Pagina | primo numero (ms) | LCP | long task | Firestore | API |
|---|---|---|---|---|---|
| Panoramica | 146 | 624 | 89 | 3 | 1 |
| Patrimonio | 680 | 1132 | 193 | 8 | 1 |
| Cashflow | 2191 | 2256 | 372 | 3 | 0 |
| Analisi | 1715 | 1756 | 538 | 3 | 0 |
| Rendimenti | 1093 | 1124 | 158 | 12 | 17 |
| Storico | 2363 | 2380 | 600 | 3 | 0 |
| Hall of Fame | 464 | 476 | 79 | 3 | 0 |
| Allocazione | 548 | 564 | 152 | 3 | 1 |
| FIRE e Simulazioni | 1940 | 1952 | 250 | 8 | 0 |
| Previdenza | 526 | 540 | 79 | 4 | 0 |
| Impostazioni | 470 | 480 | 80 | 3 | 0 |

Auth risolto fra 92 e 227 ms su ogni pagina.

**2026-09-28, la shell prima dell'auth (PR #411), due route rimisurate prima/dopo nella stessa sessione, macchina Windows,
mirror.** Cold, mediane di 3 — Panoramica: auth 102 → 135, primo numero 149 → 178 (run 1: 792 → 570), LCP 580 → 628;
Cashflow: auth 159 → 171, primo numero 1895 → 1775, LCP 1956 → 1820, long task 234 → 176; CLS 0 in entrambe, Firestore e
API invariati. Quello che il marcatore non dice: lo skeleton della shell è nel DOM a 23–31 ms (dall'HTML, prima di ogni
JS) e l'FCP a 80–112 ms — prima, fino ad `auth`, c'era solo lo spinner. `auth` è ora il montaggio della pagina dopo
l'idratazione di un albero più grande: +12/+33 ms, dentro il rumore. «testo» 0 → 265 su ogni route dashboard; nessun
tetto alzato (`/dashboard` 535,0 → 535,7 gz KB, condivisi 459,9 → 461,4).

**Warm** (2026-09-29, build con PERF-05 — PR #413; mediane di 3, ms dal click):

| Pagina | skeleton | primo numero | long task | Firestore | API |
|---|---|---|---|---|---|
| Panoramica | 0/3 | 77 | 0 | 0 | 0 |
| Patrimonio | 0/3 | 100 | 0 | 0 | 0 |
| Cashflow | 3/3 | 1429 | 320 | 4 | 0 |
| Analisi | 0/3 | 188 | 135 | 0 | 0 |
| Rendimenti | 3/3 | 458 | 0 | 12 | 17 |
| Storico | 0/3 | 261 | 190 | 0 | 0 |
| Hall of Fame | 3/3 | 103 | 0 | 2 | 0 |
| Allocazione | 3/3 | 157 | 0 | 2 | 1 |
| FIRE e Simulazioni | 0/3 | 114 | 0 | 0 | 0 |
| Previdenza | 0/3 | 76 | 0 | 0 | 0 |
| Impostazioni | 3/3 | 307 | 0 | 0 | 0 |

**2026-09-29, un solo binario per i dati (PR #413), warm rimisurato prima/dopo nella stessa sessione, macchina Windows,
mirror.** Prima (la stessa build del 2026-09-28 rimisurata quel giorno): Patrimonio 108 · Cashflow 1478 · Analisi 177 ·
Rendimenti 588 (13 Firestore) · Storico 1165 (6) · Hall of Fame 108 · Allocazione 209 (4) · FIRE 1556 (6) · Previdenza 112
· Impostazioni 337 (6). Dopo, la tabella sopra: Storico e FIRE aprono dalla cache senza skeleton (0 letture), Patrimonio,
Analisi, Previdenza e Impostazioni a 0 letture; Cashflow invariato (tutta E, PERF-06); Rendimenti 13 → 12 (gli stadi 2-5
sono PERF-09). Il **cold** NON è stato rimisurato: la tabella cold sopra è quella del 2026-09-28, e FIRE a freddo legge
ora l'intera collezione delle spese (una volta per sessione) invece di due range — doc/guide/fire.md.

**2026-09-30, le spese per finestra (PERF-06, branch `feat/perf-06-spese-per-finestra`), prima/dopo nella stessa
sessione, macchina Windows, mirror (1547 spese: 838 nei 13 mesi di Tracciamento, 675 nel 2026 di Budget, 1299 + 48 nelle
due finestre di FIRE; Analisi resta sull'intera collezione per decisione del proprietario).** Cold, mediane di 5, primo
numero · LCP · long task · Firestore: Cashflow 1898 → **1072** · 1936 → 1132 · 210 → 217 · 3 → 4 (la finestra più i due
documenti dei bordi); FIRE 1737 → **1291** · 1748 → 1304 · 283 → 153 · 3 → 6 (la finestra recente, poi la vecchia
dietro gli snapshot); Analisi 1398 → 1480 (codice invariato: rumore). Revisit, mediane di 3: Cashflow 192 → 164,
Analisi 237 → 206, FIRE 213 → 161, Panoramica 103 → 109. **Warm** (mediane di 3, ms dal click): Cashflow 1429 → 937,
Analisi 188 → **1403**, Storico 261 → 270, FIRE 114 → **1137**, il resto ±: la prima apertura in sessione di Analisi e
FIRE non parte più dalla lista che Cashflow leggeva (Analisi la legge intera da sé, poi Storico e Centri la trovano in
cache; FIRE legge la sua). **Il record persistito dopo un giro** di Tracciamento, Budget, Divisione, FIRE e Storico:
6 chiavi `expenses.*`, 4407 righe, 2,2 MB — una chiave, 1547 righe e 0,8 MB con la sola lista intera — e l'auth
della Panoramica con quel record 165 ms contro ~109 con il record di una route sola (5 caricamenti, mediana). Il
guadagno è a freddo e sulle pagine a finestra; il costo sta nella prima apertura warm delle altre e nel ripristino di
chi gira molte pagine. Nessuna route cresce oltre il tetto (Cashflow 735,4 → 736,8, FIRE 653,7 → 654,7, Analisi 564,6
→ 565,1).

**2026-10-04, Rendimenti legge ogni collezione una volta (PERF-09, branch `perf/09-rendimenti-una-lettura`),
prima/dopo nella stessa sessione, sulla seconda macchina (i tempi non si confrontano con le tabelle sopra, della macchina
Windows; i conteggi sì), mirror (46 snapshot, 25 asset, 7 dividendi).** Solo `--routes=performance`. Cold, mediane di
5: primo numero 511 → 311 ms, LCP 524 → 328, Firestore 10 → 5, API 17 → 8. Warm, mediane di 5: 424 → 241 ms, Firestore
15 → 8, API 17 → 8, lo skeleton resta (5/5: una prima apertura in sessione legge comunque la cache delle metriche).
Rivisita, mediane di 3: 442 → 90 ms, e la cifra è a schermo allo stesso istante di `auth` — i due payload di Rendimenti
sono nella cache persistita dal 2026-10-04; `skeletonGone − auth` resta 56 ms, non della pagina (il suo skeleton non
compare più, `e2e/performance.degraded.spec.ts`): quale tessera lo tenga non è stato verificato. La route
`POST /api/performance/yields`: 30 ms di mediana (11 chiamate) contro 60 e 67 delle due vecchie (55 ciascuna). Bundle:
Rendimenti 566,3 → 569,2 gz KB (tetto 578), condivisi 473,5 → 475,4 (tetto 483): nessun tetto toccato.

**2026-10-05, le route server leggono una volta (PERF-10, branch `perf/10-route-server-una-lettura`), prima/dopo
nella stessa sessione, sul Mac, mirror (7 dividendi, 25 asset, 6 conversazioni).** `--routes=allocation,cashflow`,
mediane di 5: Allocazione cold 222 → 194 ms, warm 218 → 216; Cashflow cold 620 → 598, warm 519 → 531 — nessun file
client di queste due pagine toccato: rumore. Il benchmark di Cashflow NON chiama `/api/dividends/stats`: la tab
Dividendi non è quella di default e `routes.json` non porta query, quindi la misura di Dividendi è la route, 20
chiamate dirette due volte: **25/22 → 12/11 ms** di mediana, `Server-Timing` `db` ~8–10 · `compute` ~1 · `total`
~10–13 (dividendi letti 4 → 1 volta, sette letture in serie → un `Promise.all` di quattro). La route dei profili ora
porta `Server-Timing` (`auth, db, yahoo, total, hits, fetched, source`): nel benchmark `source=cache`, `hits=12`,
`fetched=0`, `total` 14–24 ms, zero chiamate a Yahoo a regime. Bundle: Assistente 660,6 gz KB (tetto 670), le altre
invariate; nessun tetto toccato. **`npm run perf:budget` senza `--dist=.next-perf` legge `.next`**: sul Mac era una
build del 15/08, ROSSA su cinque route e su recharts — la riga `[perf:budget] build …` in testa lo dice.
**Lo stesso giorno, ritirando la spec**: la tab Dividendi apre con UNA richiesta invece di due (la lista viaggia nella
risposta di `/api/dividends/stats`; `/api/dividends` non è più chiamata all'apertura) e la collezione dei dividendi è
letta una volta per apertura invece di due — contato in richieste da `e2e/cashflow.dividendi.spec.ts` (visto rosso a
due) e in letture da `__tests__/dividendStatsRoute.test.ts`; nessun tempo misurato. La route del contesto
dell'assistente non rilegge memoria e impostazioni quando la pagina le manda la preferenza (due documenti in meno, in
serie prima del builder; tenuto da `__tests__/assistantRoutes.test.ts`).

**2026-10-07, Patrimonio a righe leggere (PR #434, branch `perf/11-patrimonio-righe-leggere`), prima/dopo nella
stessa sessione, macchina Windows, mirror (25 asset, 18 strumenti), mediane di 5.** Solo Patrimonio. Cold a 1440: primo
numero 521 → 443 ms, LCP 956 → 852, long task 73 → 54. Cold a 390 con CPU 4× (`--mobile`): primo numero 2001 → 1466 ms,
LCP 2508 → 1712, long task 1327 → 754. Grafici montati a 390: 15 → 0 (1 dopo l'apertura di una riga); righe di
Strumenti nel DOM 36 → 18 a ogni larghezza. Bundle: Patrimonio 764,7 → 655,8 gz KB, recharts fuori dal suo grafo
iniziale (tetto 780 → 669, `raisedBy` tolto). Il census per tasto è in § Il census. Trascritto il giorno stesso,
ritirando la spec: la chiusura l'aveva scritto solo nell'indice del dossier e in CLAUDE.md.

**Bundle dal 2026-10-08 (PR #436, Next 16.4 + firebase 12.19 + firebase-admin 14)**: condivisi 523,5 (22 chunk) ·
landing 500,8 · login 464,7 · register 465,1 · Panoramica 595,4 · Patrimonio 685,1 · Cashflow 747,2 · Analisi 634,8 ·
Rendimenti 637,3 · Storico 756,7 · Hall of Fame 602,2 · Allocazione 580,6 · FIRE 720,6 · Previdenza 647,4 · Assistente
680,8 · Impostazioni 686,9 — +38…43 per route, tutto nel chunk vendor (il registro sopra dice di chi). Prima, il 2026-10-07
(PR #434): condivisi 482,8 · landing 459,4 · login 422,1 · Panoramica 557,1 · Patrimonio 655,8 · Cashflow 717,6 · Analisi
598,3 · Rendimenti 599,5 · Storico 720,0 · Hall of Fame 562,5 · Allocazione 542,0 · FIRE 683,7 · Previdenza 618,0 ·
Assistente 686,1 · Impostazioni 656,7.

**Bundle** (gz KB, chunk iniziali; il tetto in `budget.json` è +2%) — **dal 2026-09-30, PR #418**: condivisi 473,5
(22 chunk) · landing 452,0 · login 418,2 · Panoramica 538,0 · Patrimonio 731,1 · Cashflow 735,4 · **Analisi 564,6** ·
**Rendimenti 566,3** · **Storico 684,0** · Hall of Fame 541,2 · Allocazione 520,6 · **FIRE 653,7** · Previdenza 592,6 ·
Assistente 659,4 · Impostazioni 623,9; recharts in UN chunk (93,2 gz), iniziale solo su Patrimonio, Storico e FIRE — su Patrimonio non più dal 2026-10-07
(PR #434, sopra).
Prima (2026-09-28): condivisi 459,9 · Patrimonio 718,2 · Cashflow 729,2 · Analisi 741,4 · Rendimenti 680,2 · Storico
1189,2 (il PDF: un chunk da 513 KB gz) · FIRE 743,5 · le altre ±1.

**Il prefetch dei link della shell** (osservato il 2026-09-30): Next prefetcha la route di ogni link visibile e con il
payload arrivano i chunk client di quella route — a freddo, la finestra di una pagina qualsiasi scaricava ~2057 KB di JS
(tutte le route, le quattro copie di recharts e il PDF compresi), dal 2026-09-30 ~1030. Un chunk raggiunto SOLO da un
`import()` (il PDF, il Sankey sul telefono, le icone, le tab di FIRE) non viene prefetchato; uno nel grafo iniziale di
un'altra route sì. La colonna JS del benchmark lo include: è una traccia, non il budget.

## Baseline storica (2026-09-26, macchina Windows, mirror, nessun throttling CPU)

La misura usa-e-getta da cui sono partite le quattordici spec PERF (dossier `doc/perf/`, 2026-09-26 → 2026-10-08), presa su
`develop` PRIMA dei contributi del 2026-09-27 (#400, #401, #403) e della nuova Esposizione (PERF-00, #407), con uno script
Playwright usa-e-getta poi diventato `scripts/perfBenchmark.mjs`: 3 run cold, 2 warm, mediane; i grezzi restano in git
(`git show d8d3d98:doc/perf/reference/baseline-2026-09-26-cold.log`, e `…-warm.json`). Superata il 2026-09-28 dalla
baseline in vigore sopra; resta come «prima» di tutto il lavoro. I «46 caratteri di testo» dell'HTML erano il `<title>`:
il `body` ne aveva 0.

**Le tre domande di partenza, con le risposte.** Firebase non è il limite: con Firestore emulato (round trip ~1 ms)
Cashflow impiegava 2,1 s a mostrare un numero, Storico 2,3 s, Analisi 1,7 s — CPU del browser (deserializzare 1533
documenti, ridurli, montare la pagina) e catena d'avvio (HTML vuoto → JS → Firebase Auth → query); in produzione ogni
round trip vale 50–150 ms, quindi contano i round trip IN SERIE (Rendimenti ne faceva 4–5 con 17 chiamate API; la
Panoramica ricalcolava il riepilogo in sei stadi sequenziali con le funzioni Vercel a Washington). Non serviva migrare
(doc/guide/convenzioni.md § React Query and Derived State): le due leve lato Firebase erano la regione delle funzioni e i riassunti
materializzati per pagina. Lato codice stava quasi tutto: la shell che non esisteva finché Auth non risolveva, la cache
che moriva al reload, 460 KB gz di JS su ogni pagina con recharts quattro volte e il PDF nel grafo di Storico, le stesse
collezioni lette con meccanismi diversi, le spese intere per mostrare un mese, N grafici montati al buio su Patrimonio,
il React Compiler mai acceso e 70 stati in un componente, il lavoro di layout e colori a ogni mount.

**Cold** — reload della route dopo il login (ms; mediane di 3):

| Pagina | primo numero | LCP | long task | Firestore | API | note |
|---|---|---|---|---|---|---|
| Panoramica | 150 | 680 | 93 | 3 | 1 | un payload materializzato |
| Patrimonio | 790 | 1230 | 270 | 8 | 1 | N sparkline montate; waterfall mutuo e ledger |
| Cashflow › Tracciamento | 2110 | 2200 | 400 | 3 | 0 | tutta E (1533 doc) |
| Analisi | 1690 | 1710 | 565 | 3 | 0 | tutta E |
| Rendimenti | 1110 (1000–2070) | 1140 | 144–377 | 10–14 | 17 | 5 collezioni lette due volte + 10 route yield |
| Storico | 2285 | 2300 | 670 | 3 | 0 | tutta E; PDF nel bundle |
| Allocazione | 590 | 610 | 165 | 4 | 1 | Esposizione → Yahoo ogni volta |
| Previdenza | 584 | 600 | 96 | 4 | 0 | il modello: tutto su React Query |
| FIRE | 2040 | 2050 | 300 | 7–8 | 0–1 | catena a 3 |
| Hall of Fame | 510 | 530 | 88 | 3 | 0 | un documento |
| Impostazioni | 527 | 548 | 93 | 5 | 0 | 71 `useState` |

Lo spinner di `ProtectedRoute` (Firebase Auth) se ne andava fra 86 e 228 ms dal `navigationStart`.

**Warm** — navigazione client dalla sidebar, stessa sessione (ms dal click; mediane di 2):

| Pagina | skeleton mostrato | primo numero | long task | Firestore | API |
|---|---|---|---|---|---|
| Panoramica | no | 141 | 0 | 5 | 0 |
| Patrimonio | sì | 314 | 83 | 11 | 0 |
| Cashflow | sì | 1226 | 124 | 4 | 0 |
| Analisi (spese già in cache) | **no** | **242** | 153 | 2 | 0 |
| Rendimenti | sì | 574 | 0 | 13 | 17 |
| Storico | sì | 1250 | 255 | 8 | 0 |
| Allocazione | sì | 606 | 55 | 4 | 1 |
| Previdenza | sì | 131 | 0 | 2 | 0 |
| FIRE | sì | 1757 | 75 | 6 | 0 |
| Hall of Fame | sì | 127 | 0 | 2 | 0 |

Analisi con le spese già in cache (242 ms, nessuno skeleton) contro Analisi a freddo (1690 ms): la stessa pagina, con lo
stesso dato già in memoria, sette volte più veloce — la misura che ha giustificato la cache persistita e un solo binario
per i dati (doc/guide/cache-persistita.md, doc/guide/convenzioni.md § React Query and Derived State).

**Bundle** (gzip, chunk iniziali per route): condivisi da ogni pagina 460 KB (21 chunk; 136 KB firebase, 69 react-dom, 43
framer-motion) · login 415 · Panoramica 535 · Patrimonio 717 · Cashflow 726 · Analisi 734 · Rendimenti 681 · **Storico
1192** · Allocazione 510 · Previdenza 589 · FIRE 743 · Hall of Fame 534 · Impostazioni 610 · Assistente 657; recharts in
QUATTRO chunk da 350 KB raw (uno per pagina); lucide-react intero (575 KB raw / 143 KB gz) alla prima icona di
categoria; 93 chunk su disco, 9,0 MB raw.

## Il census — «quanta pagina ri-renderizza UN tasto?» (2026-10-05)

`scripts/perfRenderCensus.mjs`, sulla stessa build e la stessa porta del benchmark, ma con il profiling di React:

```bash
npm run perf:build -- --profile                     # next build --profile: React di profiling, i tempi nei fiber
npm run perf:serve                                  # :3200
npm run perf:census -- --runs=5 --label=prima       # ~2 minuti; --scenario=settings,expense,tabs,asset · --mobile
npm run perf:census -- --scenario=mount,nav --route=history,fire-simulations,dashboard   # un caricamento, un cambio di pagina
npm run perf:census -- --mobile --scenario=hall-of-fame                                 # un tap su una riga chiusa (dal 2026-10-10)
npm run perf:census -- --email=census@example.com --scenario=view,period,analisi-period,drill   # le trasformazioni di AN2 (dal 2026-10-23)
```

**Gli scenari delle trasformazioni (AN2, 2026-10-23, doc/animazioni/README.md § 5.4–5.6)**, sul fixture `census@example.com`:
**view** (Allocazione › Esposizione, Settori → Paesi → Valute → Titoli; con `--mobile` apre prima la riga), **period**
(Tracciamento, «Quest'anno» ⇄ «Questo mese» dopo un giro non misurato, così ogni finestra è già in cache e si misura la
trasformazione, non la lettura), **analisi-period** («Da inizio anno» ⇄ «Anno corrente») e **drill** (la Scheda giù alla
prima sottocategoria e su dalla briciola, due volte). Ogni passo ha 900 ms, più della glide più lunga (620 ms), così ogni
frame dell'animazione cade nella finestra. La base «prima» del 23/10/2026 è nella PR di AN2.

Otto scenari (i cinque di default qui, poi i tre aggiunti), ognuno in un contesto nuovo con il login vero, nulla salvato: **settings** (10 tasti in «Anno inizio
storico cashflow» di Impostazioni › Preferenze, un input controllato della pagina), **allocation** (dal 2026-10-08,
PR #439: 10 tasti in «Target Criptovalute» di Impostazioni › Allocazione, la tab più grande — Crypto perché la formula
non la possiede mai, quindi il campo è abilitato su ogni account), **expense** (10 tasti in «Importo» di
«Nuova Spesa» › Spesa variabile, letto da `useWatch` alla radice del dialog), **tabs** (Cashflow Tracciamento ⇄ Budget,
quattro cambi con entrambe le tab già montate), **asset** (dal 2026-10-07, PR #434: 10 tasti in «Quantità» di
«Aggiungi asset» › ETF, la posizione iniziale — non «Modifica»: un ETF è un tipo del registro, e in modifica quantità e
PMC sono in sola lettura). Dal 2026-10-08 (PR #441) due scenari che non digitano: **mount** (un caricamento pieno della
route di `--route=`, una o più separate da virgole, default `history`: la registrazione si accende con un init script
PRIMA della navigazione e si ferma a «dati a schermo» — `main h1`, una cifra in euro, nessuno skeleton — più 1 s; il
login è già atterrato sulla Panoramica e le sue letture hanno 2 s per entrare nella cache persistita, quindi ogni run
parte dallo stesso record) e **nav** (Hall of Fame ⇄ Previdenza dai link della sidebar, quattro cambi, ognuno atteso
fino alla pagina nuova senza skeleton + 800 ms). **I contatori CDP sono del DOCUMENTO**: ripartono da zero a una
navigazione piena (LayoutCount 5 → 2 su un reload, misurato), quindi `mount` legge il documento nuovo da zero. Dal
2026-10-10 **hall-of-fame**: un tap su una riga chiusa della composizione mobile, sul modello di `tabs` — Hall of
Fame a 390 (`--mobile` obbligatorio: a 1440 non c'è riga e lo scenario esce nominandolo), la riga Anni aperta e chiusa
una volta prima di misurare (il contenuto monta alla prima apertura e resta), poi quattro tap; un tap deve ri-renderizzare
quella riga, `PageRest` e la pagina che tiene il controller, nessun'altra tessera né `PageVerdict` né `VerdictStrip` —
si legge in `byName` su una build `--no-mangling`. **Misurato il 2026-10-10** (fixture `census@example.com`, mediane
di 3, build `--profile --no-mangling`): **35 → 20 componenti per tap**, 1 commit, render 1,7 → 1,1 ms. I 35 erano la
pagina intera — `PageVerdict`, `VerdictStrip` e i tre `RecordBoardTile` a ogni tap — per due cause lette nell'output
compilato: `handleStripOpen` chiudeva su `sections` (nuovo a ogni render → `onOpen` nuovo → striscia e verdetto
ri-renderizzati: ora la pagina passa `reveal` stesso, che il hook tiene stabile), e il compiler lasciava
`describeIncomeRecords` e `describeSavingsRecords` fuori dalla cache accanto a chiamate identiche che cachava (un
`useMemo` a mano, doc/guide/convenzioni.md § Motion). I 20 di oggi: la pagina, `PageContainer`, `PageHeader`, `PageRest`, la riga toccata
(`RecordBoardTile` → `Tile` → `TileRowShell` → i primitivi Radix del `Collapsible`). Il JSON
porta anche `byName` intero per run: un host che deve renderizzare una volta invece di due si legge per nome (build
`--no-mangling`). Le colonne sono PER TASTO (per cambio, in `tabs` e `nav`; per caricamento, in `mount`):

| Colonna | Significato |
|---|---|
| commitsPerUnit | commit di React |
| renderedPerUnit | componenti la cui funzione è stata ESEGUITA in quei commit: un finto hook delle DevTools (`__REACT_DEVTOOLS_GLOBAL_HOOK__`, iniettato prima del bundle) percorre l'albero a ogni commit come le DevTools — un sottoalbero condiviso col commit prima non è stato visitato, un fiber visitato ha girato solo se porta il flag `PerformedWork`. Funziona anche su una build senza `--profile` |
| renderMsPerUnit | `actualDuration` della radice: solo sulla build `--profile`, altrimenti «-» |
| layoutPerUnit · recalcStylePerUnit | `LayoutCount` e `RecalcStyleCount` di CDP (`Performance.getMetrics`) |
| scriptMs · layoutMs · recalcStyleMs · taskMs | le durate CDP sull'intera finestra (10 tasti + 600 ms) |
| longTasks · longTaskMs | dal `PerformanceObserver` |

Sotto la tabella, i nomi dei componenti più renderizzati (minificati: `?`, lettere — i primitivi di Radix tengono il
`displayName`). I conteggi sono deterministici: cinque run danno lo stesso numero, quindi un cambio di UNO è un
cambio vero.

**Prima/dopo del React Compiler** (PR #432, 2026-10-05, Mac, mirror, mediane di 5, build `--profile` senza / con
`reactCompiler`, con ogni componente compilato — `__tests__/reactCompilerCoverage.test.ts`): **Impostazioni 423 → 318**
componenti per tasto (render 6,12 → 4,09 ms); **Nuova spesa 242 → 1** (2,87 → 0,40 ms; commit 2 → 1); **cambio tab
1785,5 → 121,5** (18,42 → 2,55 ms; commit 5,5 → 3,5). A metà strada, col compiler acceso ma 48 componenti ancora saltati
(fra cui `SettingsPage`, `CashflowPage` ed `ExpenseDialog`), i numeri erano 401 · 76 · 1013,5: un componente saltato
rende di nuovo tutto il suo sottoalbero. Layout e style recalc quasi invariati, long task 0: il compiler toglie lavoro
di React, non del DOM. Il benchmark completo prima/dopo di quella sessione (`perf:bench -- --runs=3`) NON fu trascritto:
restano gli A/B ravvicinati di Cashflow (593 / 593 ms) e di Analisi (920 / 951) in § Registro, e la baseline in vigore
resta quella sopra.

**Prima/dopo delle righe leggere di Patrimonio** (PR #434, 2026-10-07, macchina Windows, mirror, mediane di 5, build `--profile`): **asset 562 → 0**
componenti per tasto, commit 2 → 0 (render 1,8 ms → nessuno; script sulla finestra 93 → 7 ms); expense 1 → 1. Il
compiler compilava `AssetDialog` ma lasciava il form del passo 2 fuori da ogni scope di memo, quindi un `useWatch` alla
radice ri-renderizzava tutto: i campi digitati sono letti da foglie che li osservano (doc/guide/patrimonio.md § Two-Step).
Per leggere i NOMI dei componenti al posto di `?`: `npm run perf:build -- --profile --no-mangling` (stessi conteggi).

**Prima/dopo dei colori letti una volta e del motion senza misure** (PR #441, 2026-10-08, macchina Windows, mirror
riseminato quel giorno, mediane di 5, build `--profile --no-mangling`): **mount Storico** commit 67 → 62, componenti
11357 → 10859, render 416,9 → 352,0 ms, script 1024 → 854 ms, Layout 173 → 168; **mount FIRE** 3344 → 3203 componenti,
render 123,4 → 96,8 ms, script 635 → 477 ms; **mount Panoramica** 1088 → 1046 (−13 `motion.div`, −6 `MeasureLayout`: il
wrapper `layout="position"`); per host 2 → 1 (Storico `ComposizioneTile`, FIRE `FIREProjectionChart` e `ScenariTile`, la
`CompositionBar` della Panoramica), `ChartColorsProvider` 3 render per sessione. **nav**: −1 `MeasureLayout` per cambio
(la pill nascosta), ma LayoutCount 31 → 34,3 — dentro il rumore (due giri «prima» davano 34 e 31): una misura su un
sottoalbero `display:none` non forza layout, il guadagno è lavoro di React e Framer. Il benchmark cold di quella sessione
(quattro giri alternati prima/dopo) NON separa i due: anche `auth`, che il cambio non tocca, oscillava 136–201 ms; CLS 0
ovunque, long task dentro il rumore.

**Prima/dopo di Impostazioni per tab** (PR #439, 2026-10-08, macchina Windows, mirror riseminato quel giorno, mediane di 5,
build `--profile`): **settings 286,1 → 32,1** componenti per tasto (commit 2 → 1, render 2,88 → 0,64 ms, script sulla
finestra 85 → 31 ms — −64%, sotto il −70% che la spec chiedeva: lo script della finestra porta anche Radix e il DOM, non solo
React —, task 185 → 97); **allocation 405,1 → 112,1** (render 2,43 → 1,33 ms, script 74 → 45 ms). Il 318 di
PERF-12 era il Mac con il mirror del 2026-10-05: il «prima» si rimisura sulla stessa macchina e lo stesso mirror del
«dopo». Dove sono andati: la pagina era un componente solo con 70 stati e ogni tasto lo rieseguiva intero (il compiler
non spezza un componente); ora è un orchestratore sotto 500 righe con UNA bozza (`useReducer`) e sei viste controllate
(`components/settings/tabs/*Tab.tsx`), quindi un tasto in Preferenze rende la vista Preferenze e l'orchestratore, mai le
altre; in Allocazione un gruppo di sottocategorie chiuso non è nel DOM (`CollapsibleContent` senza `forceMount`). A
metà strada il census leggeva 78 e 158: le due barre dei tab (12 `motion.button` e le icone) si ri-renderizzavano a ogni
tasto perché l'array dei tab era ricostruito a ogni render — memoizzato sulla STRINGA delle tab sporche, l'unico `useMemo`
a mano che il census ha giustificato. Il resto del `settings` sono i `TabsContent`/`Presence` di Radix e la vista stessa.

## Revisit — «il secondo caricamento della route» (2026-09-29)

`--revisit` misura il RELOAD di una route già visitata nello stesso contesto: login, prima visita fino a `data`, poi
la seconda `goto`. Dal 2026-09-29 fra le due aspetta che la cache persistita di React Query sia su disco (un record NON
vuoto scritto dopo la prima visita: il persister scrive ~1 s dopo l'ULTIMO evento di cache, e il primo salvataggio, a
mount, è vuoto — una rivisita presa a `data` non ripristinava nulla e misurava l'app di prima); con il persister spento
(`NEXT_PUBLIC_PERSIST_QUERIES=false`) il record non arriva mai e ogni rivisita paga il timeout di 8 s, per questo quella
run dura di più. Lo «skeleton della pagina» non è una colonna della tabella: si legge in `last-run.json` da
`marks.skeletonGone − marks.auth` (0 = dopo l'attesa dell'auth nessun altro skeleton, la pagina è nata con le cifre).

**Prima/dopo nella stessa sessione** (macchina Windows, mirror, 3 run, mediane, ms dal `navigationStart` al primo numero;
«prima» = la stessa build con il persister spento, «dopo» = con il persister; fra parentesi le richieste Firestore):

| Pagina | prima | dopo | skeleton della pagina prima → dopo |
|---|---|---|---|
| Panoramica | 148 (3) | 115 (3) | sì → no |
| Patrimonio | 437 (8) | 144 (4) | sì → no |
| Cashflow | 1208 (4) | 179 (4) | sì → no |
| Analisi | 1150 (3) | 259 (3) | sì → no |
| Rendimenti | 686 (13) | 685 (14) | sì → sì (lo stadio 1 legge con `fetchQuery`: PERF-09 — dal 2026-10-04 nessuno skeleton, sopra) |
| Storico | 1455 (5) | 385 (1) | sì → no |
| Hall of Fame | 235 (3) | 113 (3) | sì → no |
| Allocazione | 344 (4) | 106 (3) | sì → 53 ms (lo skeleton di UNA tessera, l'Esposizione) |
| FIRE e Simulazioni | 1199 (5) | 181 (3) | sì → no |
| Previdenza | 355 (4) | 122 (3) | sì → no |
| Impostazioni | 398 (3) | 348 (3) | sì → sì (il documento delle impostazioni era letto con `staleTime: 0` — dal 2026-10-08 la pagina osserva `useSettings` e si semina dalla cache persistita: nessuno skeleton al reload, visto nel giro sul mirror, non rimisurato con `--revisit`) |

Quello che la tabella non dice: con il persister l'attesa dell'auth INCLUDE il ripristino (JSON di 0,3–1,5 MB dal
mirror: `auth` 115 → 179 su Cashflow, 161 → 385 su Storico, dove il record ha sei chiavi) — un costo che PERF-06 ha
spostato, non abbassato: la finestra di una route sola è più leggera della lista intera, ma un giro di pagine lascia
nel record una finestra per pagina più la lista intera di Storico (misurato il 2026-09-30, sopra); le richieste Firestore scendono perché le riletture partono in un colpo solo sul
canale già aperto, non perché si legga di meno (ogni ripristino rilegge tutto). La misura precedente della stessa sera,
con la rivisita presa a `data` e senza attesa, dava «dopo» = «prima» su ogni route: è il motivo dell'attesa.

**Due letture scritte il 2026-09-30, rileggendo la misura contro il suo obiettivo** (primo numero sotto 300 ms alla
rivisita). Raggiunto su otto route e **mancato su Storico (385)**, dove quasi tutto il tempo è il ripristino dentro
`auth`; Rendimenti e Impostazioni non erano nell'obiettivo. E la tabella SOTTOSTIMA il ripristino di una sessione vera:
ogni run apre un contesto nuovo per route (`measureCold`), quindi il record che ripristina contiene solo le chiavi di
quella route più l'overview del login, mentre il persister scrive UN record con tutte le chiavi lette nelle ultime 24
ore — chi ha aperto Storico paga poi il suo JSON a ogni caricamento di QUALSIASI route, Panoramica compresa. Le
finestre delle spese (dal 2026-09-30, `lib/utils/expenseWindows.ts`) alleggeriscono il record di chi apre solo Cashflow o
FIRE, non quello di chi apre anche Storico, Analisi o Centri, che leggono tutte le spese per scelta: finché
`expenses.all` è nel record, quel costo resta — e un giro di pagine vi aggiunge una finestra per pagina (sopra, 2026-09-30).
Per misurarlo serve una rivisita presa dopo aver aperto tutte le route nello stesso contesto, che lo script oggi non fa.

## Il censimento della prima schermata → `doc/guide/prima-schermata.md`

`npm run mobile:census` e `npm run mobile:budget` girano sulla STESSA build `.next-perf` servita da `perf:serve` su
:3200, mai accanto a `perf:bench` né alla suite Playwright: misurano la composizione della prima schermata, non il tempo.
Comandi, metriche, fixture e ratchet stanno nella loro guida (scorporata da qui il 2026-10-10, quando questa superò le
500 righe).
