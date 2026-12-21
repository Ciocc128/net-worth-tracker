# Revisione di Allocazione e selettori dell'app (dossier)

> Card Todoist «Revisione di Allocazione» (epic `epic-allocazione-revisione`). Fonte: la review della scheda Allocazione
> dell'8 dicembre 2026 (Library `review-allocazione/README.md`, pagina con gli schizzi oggi/proposta nel thread della
> review), con l'aggiornamento del 9 dicembre (D-SE1) e il «Piano di allineamento» (passi 0–6).
>
> **Stato: specifica scritta il 2026-12-09 su main `6050046`.** Decisioni D-RA1–D-RA6 e D-SE1 **prese** da Giorgio
> (8–9 dicembre, § 8). D-RA7 è assorbita da D-SE1. Le scelte di dettaglio D-AR1–D-AR8
> sono **prese** da Giorgio il 2026-12-09 («Confermo tutte», § 8.2). D-RA8 (Esposizione) è **fuori** da questo dossier: è aperta e ha un thread di ricerca suo (§ 9).
> **AR4 implementata il 2026-12-09** (branch `claude/project-thread-dvj2c5`, PR in bozza): § 5.2, criteri 13–17; vedi `doc/guide/allocazione.md` § AR4. Misure sul Mac ancora da fare.
> **AR5 implementata il 2026-12-09** (branch `claude/project-thread-okz5t8`, PR in bozza): § 5.4, criteri 18–20; vedi `doc/guide/allocazione.md` § AR5. Misure sul Mac ancora da fare.
> **AR6 implementata il 2026-12-09** (branch `claude/project-thread-rps74f`, PR in bozza): § 5.5, criteri 21–24; vedi `doc/guide/allocazione.md` § AR6. Misure sul Mac ancora da fare.
> La regola dei selettori in DESIGN.md (The Selector-By-Role Rule) è già riscritta in questo ramo; il codice la segue dal
> passo AR3.

## 1. In breve

Allocazione regge, ma si contraddice in quattro punti, e l'app ha tre forme per lo stesso gesto «scelgo uno fra pochi».
La revisione:

- **schede e catena** (D-RA1, D-RA2): l'ordine diventa Bilanciamento · Strategia · Accumulo, la catena dei pesi perde i
  numeri e si abbassa;
- **una regola di ribilanciamento salvata** (D-RA3, D-RA4): soglia e «come ribilanci» si decidono una volta in Strategia;
  Bilanciamento, Accumulo, l'email mensile e il PDF leggono la stessa regola; chi non ha mai scelto ha 5/25;
- **il patrimonio senza target** (D-RA6) diventa una cifra sua, e Ribilancia dice con quali soldi compra;
- **Target per classe su 7 colonne** (D-RA5) con accanto «Effetto dei target», che mostra cosa farebbe Bilanciamento con la
  bozza prima di salvarla;
- **selettori** (D-SE1): una scelta fra 2 e 5 voci è sempre `SegmentedPill`, grande accanto al verdetto e compatta nei
  tile e nei dialoghi; `AsideToggle` sparisce;
- **tre difetti** senza decisione: i criteri irraggiungibili, l'asse del grafico di Accumulo, la barra di salvataggio
  non centrata.

Sei task, AR1–AR6, in sequenza (§ 7). Un solo dato nuovo: `rebalanceRule` nelle impostazioni (AR4).

## 2. Stato di partenza (main `6050046`)

| Cosa | Dove | Oggi |
|---|---|---|
| Ordine delle schede | `lib/utils/allocationChain.ts:24` `ALLOCATION_TAB_IDS`; `app/dashboard/allocation/page.tsx:196-199` | Bilanciamento · Accumulo · Strategia (D-ST1 del 23/11) |
| Catena | `components/allocation/AllocazioneChain.tsx` (`StepNumber`), `allocationChain.ts` (`CURRENT_CELLS`, `ariaLabel` «Passo 1, …») | celle numerate 1–4, ~84 px a 1440; a 390 «60·30·…», «3 stru…» troncati |
| Soglia | `page.tsx:310` `useState(DEFAULT_REBALANCE_BAND)` = ±2; `BandToggle.tsx` | stato di sessione, ±2 a ogni visita; Accumulo e il tile Portafoglio modello ricevono la stessa `band` |
| Soglia dell'email | `lib/utils/emailPortfolio.ts:89` `EMAIL_REBALANCE_BAND` = 5/25; `monthlyEmailService.ts:2137` «banda 5/25» | fissa, indipendente dalla pagina |
| Soglia del PDF | `lib/services/pdfDataService.ts:246` `compareAllocations` senza banda | ±2 cablato in `compareAllocations` |
| Patrimonio senza target | `page.tsx:508-511` `untargeted`, `describeBalance` lo nomina nella lettura | nessuna cifra nel tile; «Fuori posizione 0,0% · 0 € da spostare» accanto a un punteggio di 15; Ribilancia compra senza dire con che soldi |
| Target per classe | `StrategiaTab.tsx:230-371` | tile a 12 colonne, righe `max-w-[720px]` centrate |
| Criteri | `ObiettiviTile.tsx:127` `disabled={… \|\| !idealAllocation}`; `ObiettiviDialog.tsx:160` eyebrow «Accumulo» | chi non li ha mai salvati non li può accendere da qui |
| Asse di Classi del piano | `ClassDriftChart.tsx:123` `gridStep = hi - lo > 12 ? 4 : 2` | ~25 etichette su 100 punti |
| Punto di avvio | `accumulationNarrative.ts:55-56` `trajectoryPointLabel('baseline')` = «Oggi» | «Oggi» sul punto di ottobre, mentre l'oggi vero è la linea su dicembre |
| Barra «Salva i target» | `StrategiaTab.tsx:411` `desktop:ml-0` | allineata a sinistra a 1440 |
| Selettori | `components/ui/aside-toggle.tsx` (14 chiamate), `components/ui/segmented-pill.tsx` (33 chiamate) | due forme per lo stesso gesto; altezze passate a mano con `optionClassName` |

## 3. Obiettivo e perimetro

**Obiettivo.** Una sola risposta a «sono fuori banda?» in tutta l'app, una pagina che non si contraddice sul patrimonio
senza target, un percorso delle schede che la catena non smentisce, e un solo controllo per scegliere fra poche voci.

**Incluso.**
- Allocazione: schede, catena, Bilanciamento (tile e Piano), Strategia (Target per classe, nuovo blocco Regola, nuovo
  tile Effetto, Criteri), Accumulo (grafico Classi del piano, banda).
- L'email mensile e il PDF: leggono la regola salvata.
- I selettori di tutta l'app (§ 5.3).
- DESIGN.md → The Selector-By-Role Rule e Segmented Pill Control; doc/guide/convenzioni.md § Accessibility (riga dei 28 px);
  `doc/guide/allocazione.md`, `doc/guide/accumulo.md`, `doc/guide/email-pdf.md`, `doc/guide/impostazioni.md` (la sede del
  campo nuovo).

**Escluso.**
- Esposizione: recupero dei dati (D-RA8, thread suo). Il tile cambia solo il selettore delle viste (AR3).
- La cifra dei 1000 € di Versa/Preleva e la modalità del Piano come preferenza: non si salvano (G1 della review). Solo
  `contributionsOnly` apre il Piano su Versa.
- I pulsanti-interruttore di Patrimonio › Strumenti («Andamento», «Raggruppa per classe»), lo Switch dei moduli, le soglie
  di avviso di Budget (scelta multipla): restano come sono.
- Le note minori della review (il bottone «Ripristina default» più grande, il 110% senza conferma, «606 €» tre volte su
  Accumulo, il salto del primo mese del grafico): non sono in nessuna task. Il salto si verifica sul mirror in AR1, senza
  correzione se non è un difetto.

## 4. Casi d'uso

| # | Chi, quando | Oggi | Dopo |
|---|---|---|---|
| U1 | Apro Allocazione e passo alla scheda successiva | Accumulo accende i passi 3–4 della catena, Strategia (terza) i passi 1–2 | Strategia è la seconda e accende Target e Modello, Accumulo la terza e accende Piano e Rata; nessun numero |
| U2 | Ho deciso di ribilanciare con 5/25 | a ogni visita ±2; l'email mi dice 5/25 | salvo «5/25» in Strategia: Bilanciamento, Accumulo, email e PDF usano 5/25 |
| U3 | Voglio vedere cosa cambia con ±5% senza cambiare la regola | — | scelgo ±5% nel tile Bilanciamento: la pagina si riclassifica, la riga sotto dice «Prova · la tua regola è 5/25 · cambiala in Strategia»; alla prossima visita torna 5/25 |
| U4 | Ribilancio solo con nuovi versamenti | — | salvo «Solo con nuovi versamenti»: il Piano si apre su Versa |
| U5 | Ho casa e conto senza target | «Fuori posizione 0,0%» e un Ribilancia che compra 170.000 € dal nulla | «Senza target 85% · 170.000 € · Immobili, Liquidità»; Ribilancia dice che quei soldi oggi stanno in classi senza target |
| U6 | Cambio i target e voglio sapere cosa comporta | salvo, cambio scheda, guardo | «Effetto dei target» accanto ai campi cambia mentre scrivo |
| U7 | Non ho mai salvato i criteri | «Modifica i criteri» disabilitato | «Accendi i criteri» apre il dialogo con i default |
| U8 | Scelgo una vista in un tile (Storico, Analisi, Proiezione…) | bottoni contornati che vanno a capo | pillola compatta, come quella della pagina ma più piccola |

## 5. Regole

### 5.1 Schede e catena (AR2; D-RA1, D-RA2)

- `ALLOCATION_TAB_IDS = ['bilanciamento', 'strategia', 'accumulo']`; l'array delle schede di `page.tsx` nello stesso
  ordine. Default Bilanciamento; gli id e `?tab=` non cambiano; i filtri della vista Essenziale non cambiano.
- `CURRENT_CELLS` resta (bilanciamento `[1]`, strategia `[1, 2]`, accumulo `[3, 4]`): i passi restano l'ordine interno,
  non si stampano.
- `AllocazioneChain`: `StepNumber` tolto. Cella a 1440: due righe, il titolo con la freccia (12 px) e sotto la cifra
  (15 px) seguita dal dettaglio sulla stessa riga (11 px, muted, troncato per primo), `py-3`: altezza ~64 px (oggi ~84).
  La cella corrente resta `bg-muted`.
- `ariaLabel` senza «Passo N»: «Target per classe: 60, 30, 10, a mano. Apri Strategia».
- Sotto `desktop:` la cella è la sola `compactFigure`, centrata, **mai troncata**. `buildAllocationChain` la sceglie già
  corta: per i target la lista «60·30·10» fino a 9 caratteri, oltre «N classi»; «3 strum.», «3/12», «606 €» restano.
- Il testo «(2)» nel piede di Target per classe e i commenti «numbered as the strip» (`StrategiaTab.tsx:5`, `:315`) si
  tolgono.
- D-ST1 è superata da D-RA1 (si scrive nella sezione Decisioni di `doc/allocazione-strategia/README.md`).

### 5.2 La regola di ribilanciamento (AR4; D-RA3, D-RA4)

**Il dato.** Nel documento delle impostazioni (`AssetAllocationSettings`, `types/assets.ts`):

```ts
export interface RebalanceRule {
  band: RebalanceBand;                          // { type: 'fixed'; pp } | { type: 'rule525' }
  method: 'trade' | 'contributionsOnly';
}
rebalanceRule?: RebalanceRule;                  // assente = DEFAULT_REBALANCE_RULE
```

- `DEFAULT_REBALANCE_RULE = { band: { type: 'rule525' }, method: 'trade' }` in `lib/utils/allocationUtils.ts`, con
  `resolveRebalanceRule(settings)`: l'unica lettura. Un valore non valido (pp fuori da 0,5–50, tipo sconosciuto) vale il
  default.
- `DEFAULT_REBALANCE_BAND` (±2) resta solo come soglia cablata di `compareAllocations`; nessuna superficie la usa più come
  soglia di partenza. `EMAIL_REBALANCE_BAND` si cancella.
- Le cinque sedi (`doc/guide/impostazioni.md` § Settings — the FIVE places): tipo, `getSettings`, i due rami di
  `setSettings` (nel ramo `targets` il valore letto subito prima si conserva), la bozza dei target, la fixture
  `STORED_SETTINGS` (valore non di default, es. `{ band: { type: 'fixed', pp: 5 }, method: 'contributionsOnly' }`) e
  `WRITTEN_KEYS`. Il «Salva» di Impostazioni non scrive il campo e non lo perde (round-trip).
- Nessuna regola Firestore nuova (il documento è già dell'utente); il registro del backup copre già il documento
  (`backupRegistry.test.ts` resta verde, si verifica).

**Dove si sceglie.** Un tile «Regola di ribilanciamento» in Strategia, dentro la bozza dei target:

- `TargetsSlice` riceve `rebalanceRule`; `snapshotTargets` lo confronta (il pallino di Strategia si accende);
  `composeTargetsWrite` lo scrive insieme a `targets`. Si salva con «Salva i target» e si annulla con «Annulla». Se i
  target non sono validi la regola non si salva da sola (D-AR8): la barra dice il problema dei target, come oggi.
- Due righe, ognuna un `SegmentedPill size="sm" semantics="radio"`:
  - «Soglia»: `±2% · ±5% · 5/25 · Personalizza`; con Personalizza il campo «± [3] pp» accanto (0,5–50, passo 0,5),
    come oggi in `BandToggle`;
  - «Come ribilanci»: `Vendendo e comprando · Solo con nuovi versamenti`.
- La lettura del tile (`describeRebalanceRule`, in `allocazioneNarrative.ts`): «5/25: una classe è fuori quando si sposta
  di 5 punti o di un quarto del suo target, il limite più stretto. Ribilanci vendendo e comprando.» Con una soglia fissa:
  «±5%: una classe è fuori quando si sposta di più di 5 punti, qualunque sia il suo target.» Con il default mai salvato
  aggiunge «(predefinita)».
- Nel modo Demo i controlli sono disabilitati, come i target.
- Posizione: fino ad AR6 una riga a 12 colonne sotto Target per classe (righe `max-w-[720px]`); da AR6 nella colonna di
  destra, sopra Effetto dei target (§ 5.5).

**Chi la legge.**

| Superficie | Oggi | Dopo |
|---|---|---|
| Bilanciamento (verdetto, tile, Piano, Per classe) | `band` di sessione, ±2 | parte da `rule.band`; `BandToggle` resta e prova un'altra soglia per la sessione |
| Piano | Ribilancia | si apre su Versa se `rule.method === 'contributionsOnly'`, altrimenti Ribilancia; il cambio resta libero |
| Accumulo (banda del grafico, «fuori banda», Il perché, Questo mese) | `band` della pagina | `rule.band` salvata, mai la prova di sessione (D-AR1) |
| Strategia › Portafoglio modello | `band` della pagina | `rule.band` salvata (D-AR1) |
| Effetto dei target (AR6) | — | la regola della **bozza** |
| Email mensile | 5/25 fisso | `resolveRebalanceRule(settings).band`; la frase «banda 5/25» diventa `describeBand` della regola |
| PDF, sezione Allocazione | ±2 cablato | `applyRebalanceBand(…, rule.band)` (D-AR2) |

**La riga sotto il toggle.** In `BandToggle` (che da AR3 è una pillola `sm`), sotto la pillola, una riga 11 px:
- soglia uguale alla regola: «La tua regola · cambiala in Strategia» (link a `?tab=strategia#regola`);
- soglia diversa: «Prova · la tua regola è 5/25 · cambiala in Strategia».

L'annuncio per lo screen reader (`describeBandChange`) resta. L'ancora `regola` si aggiunge a `STRATEGIA_ANCHORS`.

**Valori di riferimento** (calcolati a mano con `bandForTarget`):
- 5/25, target 60%: banda min(5; 60 × 0,25 = 15) = **5** punti; target 10%: min(5; 2,5) = **2,5**; target 4%: min(5; 1) = **1**.
- Obbligazioni target 10%, oggi 13% (scarto +3): con 5/25 (banda 2,5) **VENDI**; con ±5 **OK**; con ±2 **VENDI**.

### 5.3 Selettori in tutta l'app (AR3; D-SE1 = A2)

**La regola** (DESIGN.md → The Selector-By-Role Rule, riscritta in questo ramo):

| Cosa fa il controllo | Forma |
|---|---|
| Uno fra 2–5, asse della pagina (accanto al verdetto) | `SegmentedPill`, taglia di oggi |
| Uno fra 2–5, in un tile o in un dialogo | `SegmentedPill size="sm"` |
| Più di cinque voci | `Select` |
| Acceso/spento che si somma a qualunque vista | interruttore con icona nel tile (Strumenti), `Switch` nei moduli |
| Fa una cosa | pulsante, uno solo pieno per pagina |

**La taglia `sm`** (in `components/ui/segmented-pill.tsx`, prop `size?: 'md' | 'sm'`, default `md`):
- con il mouse (`[@media(hover:hover)_and_(pointer:fine)]`): testo 11 px, altezza dipinta 28 px (`h-7`), `px-2.5`;
  l'area di tocco è 32 px con uno pseudo-elemento (`before:absolute before:-inset-y-0.5`), il pavimento dei controlli densi
  di doc/guide/convenzioni.md (D-AR3);
- al tocco: 44 px (`h-11`), testo 11 px, `px-3`;
- contenitore, segmento attivo (`bg-segment-active`), molla 400/35 e colori invariati;
- `optionClassName` resta per i casi speciali (`flex-1` a tutta larghezza), non più per l'altezza: le chiamate che oggi
  la usano per il 44 px la perdono.

**`AsideToggle` si cancella** (D-AR4): le 14 chiamate passano a `<SegmentedPill size="sm" semantics="radio">` con un
`layoutId` proprio; si cancellano `components/ui/aside-toggle.tsx` e la riesportazione
`components/cashflow/analisi/AsideToggle.tsx`. Le classi `ASIDE_TOGGLE_ON_CLASS`/`ASIDE_TOGGLE_OFF_CLASS` si spostano in
`components/ui/seed-button.ts` (`SEED_ON_CLASS`/`SEED_OFF_CLASS`) per i pulsanti-seme (eccezioni sotto).

| File | Etichetta del gruppo | Voci | Diventa |
|---|---|---|---|
| `components/allocation/BandToggle.tsx:85` | Soglia di ribilanciamento | ±2% · ±5% · 5/25 · Personalizza | `sm` |
| `components/allocation/tiles/PianoTile.tsx:216` | Tipo di piano | Ribilancia · Versa · Preleva | `sm` |
| `components/allocation/tiles/EsposizioneTile.tsx:201` | Vista dell'esposizione | Titoli · Settori · Emittenti · Paesi · Valute | `sm` (5 voci: entra a 390, si misura) |
| `components/history/StoricoDettaglio.tsx:95` | Unità della variazione | € · % | `sm` |
| `components/history/tiles/RaddoppiTile.tsx:136` | Lettura dei raddoppi | Geometrico · Traguardi | `sm` |
| `components/history/tiles/ComposizioneTile.tsx:219` | Taglio della composizione | Asset class · Liquidità | `sm` |
| `components/projection/tiles/TappeTile.tsx:46` | Scenario delle tappe | Bear · Base · Bull | `sm` |
| `components/fire-simulations/tiles/TraguardoTile.tsx:69` | Vista della proiezione | Ventaglio · Distribuzione | `sm` |
| `components/cashflow/SavingsRateTrendSection.tsx:171` | Finestra temporale | 12m · 24m · Tutto | `sm` |
| `components/cashflow/ConfrontoAnnualeSection.tsx:262` | (vista del confronto) | Mensile · Per categoria | `sm` |
| `components/cashflow/AndamentoStoricoSection.tsx:151, 180, 211` | granularità, tipo, unità | Mese · Anno; Uscite · Entrate; € · % | `sm` ×3 |
| `components/cashflow/analisi/tiles/FlussoTile.tsx:298` | Raggruppa il flusso | Per ruolo · Per tipo | `sm` |

**Le `SegmentedPill` di oggi** prendono la taglia dal posto: `md` dove sono l'asse della pagina (Panoramica
`PeriodSelector`, Rendimenti `PerformancePeriodPicker`, Analisi `AnalisiPeriodControls`, Dividendi periodo, Previdenza
anno fiscale, Assistente, Hall of Fame Dettaglio, FIRE `ApprofondimentiTab`, Buste paga anno); `sm` nei tile e nei
dialoghi (Strategia fonte dei target, Analisi `CalendarioTile`, Cashflow `AndamentoTile`, Dividendi «Vista dei
pagamenti», Buste paga `HistoryTiles` ×2 e «Dove va il lordo», Monte Carlo `ParametriTile`, `CosaVediTile`, e i dialoghi
`ExpenseDialog`, `AssetDialog`, `AssetAssignmentDialog`, `AccumulationPlanDialog`, `IdealCompositionDialog`,
`OptimizerPanel`, `PayslipReviewDialog`). Ogni pillola che sceglie un valore passa a `semantics="radio"`; resta `tabs` solo
dove mostra un pannello con `aria-controls`. L'impl rilegge l'elenco con `grep -rn "<SegmentedPill"` e lo riporta nella PR.

**Due gruppi di bottoni diventano pillola** (D-AR6):
- `components/assets/TaxCalculatorModal.tsx:198` «Modalità di calcolo» (Per quantità · Per valore target) → `sm`;
- `components/allocation/AccumulationPlanDialog.tsx:1650` `KeepSellToggle` (Tieni · Vendi) → `sm`. Il colore d'azione
  del segmento attivo si perde: lo stato lo dice l'etichetta, come in ogni altra pillola.

**Eccezioni dichiarate** (restano come sono, D-AR5):
- liste di scelte con etichette lunghe o con controlli dentro: `RadioGroup` (`AssetDeleteDialog`, `PDFExportDialog`);
- campioni di colore (`AppearanceTiles`, `CostCenterDialog`) e le carte con icona del What If (`EventoTile`);
- pulsanti-seme, azioni che riempiono campi e mostrano quale seme li riempie: «Usa i target · Importa il portafoglio di
  oggi» (`components/monte-carlo/WeightsFields.tsx`), «Numero FIRE» (`components/projection/tiles/ParametriTile.tsx`);
- scelta multipla: le soglie di avviso di Budget (`BudgetImpostazioni.tsx`), i filtri di Strumenti;
- navigazione: `PageTabBar`, barra in basso, fascicolo.

**Tastiera.** Con `AsideToggle` le frecce spostavano solo il fuoco; con la pillola selezionano anche (attivazione
automatica, come oggi su ogni `SegmentedPill`). Un solo stop di Tab per gruppo, sull'opzione scelta: invariato.

**Spec da aggiornare.** `e2e/allocation.spec.ts` (gruppo → `radiogroup`, `button` → `radio`, il test delle frecce:
ora la freccia seleziona), `e2e/analisi.spec.ts`, `e2e/analisi.mobile.spec.ts`, `e2e/fire.spec.ts`,
`e2e/fork-features.spec.ts`, `e2e/assets.composite-chip.spec.ts`, `e2e/cashflow.centri.spec.ts`,
`e2e/cashflow.dividendi.spec.ts`, `e2e/performance.degraded.spec.ts` (quelle che cercano `aria-pressed` o i nomi dei
gruppi sopra; l'impl riesegue il `grep`).

### 5.4 Patrimonio senza target (AR5; D-RA6)

- Una funzione pura `summarizeUntargeted(holdings, byAssetClass, marketValue)` in `allocazioneSummary.ts` →
  `{ value, pct, labels } | null`: la somma dei valori delle posizioni in classi che i target non nominano, la sua quota sul
  `marketValue`, i nomi in ordine di `ASSET_CLASS_SEQUENCE`. `null` sotto 0,5% e quando la leva è in gioco (oggi la pagina
  fa lo stesso: lo scarto netto è letto come leva). Su un portafoglio senza leva `pct` coincide con `−leverageGapPp`:
  il test lo tiene.
- `BilanciamentoTile`: una terza cifra «Senza target» (valore `85%`, didascalia «170.000 € · Immobili, Liquidità») accanto a
  «Fuori posizione» e «Fuori target», nella stessa griglia che oggi accoglie «Leva». La pagina passa `untargeted` invece
  di calcolarlo a parte.
- La lettura del Piano in modo Ribilancia (`describeMoves` e `describeLargePlan`), quando `untargeted` non è `null` e gli
  acquisti superano le vendite di almeno 1 €:
  - senza vendite: «… e compra 100.000 € di azioni e 70.000 € di obbligazioni, due operazioni, senza vendere nulla:
    servono 170.000 € che oggi stanno in classi senza target (Immobili, Liquidità).»
  - con vendite: «…; le vendite ne coprono 20.000 €, gli altri 150.000 € oggi stanno in classi senza target (…).»
  - poi, sempre: «Dai un target a quelle classi in Strategia, o usa Versa con la cifra che hai.» («Strategia» è un link a
    `?tab=strategia#target`, «Versa» cambia il modo del Piano).
- Il verdetto della pagina e la striscia sotto `desktop:` non cambiano: già nominano il patrimonio senza target.

**Valori di riferimento** (inventati e tondi; calcolo a mano): patrimonio allocato 200.000 € = Azioni 20.000,
Obbligazioni 10.000, Immobili 120.000, Liquidità 50.000, tutto negoziabile; target Azioni 60%, Obbligazioni 40%, nessun
altro target.
- Quote di oggi: Azioni 10%, Obbligazioni 5%; scarti −50 e −35; Σ scarti = −85 → `untargeted.pct` = **85**, `value` =
  120.000 + 50.000 = **170.000 €**.
- Fuori posizione = (Σ|scarto| − |Σ scarto|) / 2 = (85 − 85) / 2 = **0,0%**; punteggio = 100 − 0 − 85 = **15**.
- Ribilancia: Azioni 60% × 200.000 = 120.000 − 20.000 = **100.000 €** da comprare; Obbligazioni 80.000 − 10.000 =
  **70.000 €**; vendite **0** → «servono **170.000 €**».

### 5.5 Target per classe su 7 colonne ed Effetto dei target (AR6; D-RA5)

**La griglia del blocco 1** di Strategia diventa `desktop:grid-cols-12`:
- sinistra, `desktop:col-span-7`: Target per classe; le righe dei campi, il blocco della formula e «Residuo da allocare»
  perdono `max-w-[720px] mx-auto` e riempiono il tile;
- destra, `desktop:col-span-5`, una colonna di due tile: «Regola di ribilanciamento» (§ 5.2) sopra, «Effetto dei target»
  sotto (D-AR7).
- Da `tablet:` a `desktop:` e sotto: una colonna, Target per classe, poi Regola, poi Effetto come **riga chiusa**
  (`Tile collapse`, chiave `strategia-effetto`) con la risposta «compri 20.000 € · vendi 20.000 €» o «niente da muovere».

**Effetto dei target.** Una funzione pura `buildTargetsEffect` in un modulo nuovo `lib/utils/targetsEffect.ts`:

```ts
buildTargetsEffect({
  inAllocation,            // le posizioni tradable+frozen che la pagina ha già
  draftTargets,            // composeTargets(draft.slice), o i target dai traguardi se la fonte è quella
  band,                    // la regola della BOZZA
  model,                   // ModelPortfolio | null (useModelPortfolio, già letto in Strategia)
  compare,                 // compareAllocations, iniettata
}) → {
  rows: { assetClass, label, currentPct, targetPct, action: 'COMPRA' | 'VENDI' | 'OK', amount }[];
  bought: number; sold: number;
  modelGaps: { label, modelPct, targetPct }[];   // classi dove il modello differisce dal target di più di 1 punto
} | { problem: TargetProblem }
```

- Usa `compareAllocations` + `applyRebalanceBand` + `buildRebalancePlan` a livello di classe, come Bilanciamento: nessun
  motore nuovo, nessuna lettura nuova.
- Le classi del modello sono la somma dei pesi dei suoi strumenti per classe (la stessa aggregazione di `comparePlanToModel`).
- Con la bozza non valida (totale sotto 100%, un gruppo di sottocategorie che non fa 100) dice il problema: «Il totale è
  95%: l'effetto si calcola quando arriva a 100.» Nessuna riga.
- Il tile: eyebrow «Effetto dei target», lettura («Con questi target, con la regola 5/25, Bilanciamento venderebbe
  20.000 € di azioni e comprerebbe 20.000 € di obbligazioni.» / «… non muoverebbe nulla.»), poi le righe
  `Classe  oggi% → target%  chip  importo` (`ActionChip`, cifre Geist tnum), poi, se `modelGaps` non è vuoto, una riga:
  «Il portafoglio modello pesa le azioni 60%, 10 punti sopra il nuovo target: ricalcolalo dopo il salvataggio.» con il link
  al tile del modello. Si aggiorna a ogni tasto (memo sulla bozza).
- Nessuna azione nel tile: è una lettura. Il bottone pieno della pagina resta «Salva i target».

**Valori di riferimento**: 100.000 € = Azioni 70.000, Obbligazioni 30.000, tutto negoziabile; regola 5/25.
- Bozza 70/30: nessuno scarto → «non muoverebbe nulla», `bought` = `sold` = 0.
- Bozza 50/50: Azioni scarto +20 (banda min(5; 12,5) = 5) → **VENDI 20.000 €**; Obbligazioni −20 → **COMPRA 20.000 €**.
- Con un modello che pesa Azioni 60%: `modelGaps` = Azioni 60 contro 50, «10 punti sopra».
- Bozza 50/45: «Il totale è 95%…», nessuna riga.

### 5.6 I tre difetti (AR1)

1. **Criteri.** In `ObiettiviTile` il bottone dipende da `disabled || isDemo`, non più da `!idealAllocation`. Etichetta
   «Accendi i criteri» quando i criteri non sono accesi (`!idealAllocation?.enabled`), «Modifica i criteri» altrimenti
   (`OBJECTIVES_ACTION_ENABLE` in `weightOptimizerNarrative.ts`). Il dialogo parte da `DEFAULT_IDEAL_ALLOCATION` (già oggi
   `objectivesSaved`). Eyebrow del dialogo «Strategia».
2. **Asse di Classi del piano.** `ClassDriftChart` sceglie il passo dalla scala `1, 2, 5, 10, 20, 25, 50`: il più piccolo
   che dà al massimo 6 righe (`floor((hi − lo) / passo) + 1 ≤ 6`), in una funzione pura `driftGridStep(lo, hi)` accanto a
   `driftExtent`. Riferimenti: escursione 100 → **20**; 30 → **10**; 12 → **5**; 6 → **2**; 3 → **1**.
3. **Punto di avvio.** `trajectoryPointLabel(point, startMonth?)`: con `startMonth` il punto `baseline` si chiama
   «ott 2026 · avvio» (`monthLabelShort(startMonth)` + « · avvio»); senza (la bozza nel dialogo del piano, dove l'avvio è
   davvero oggi) resta «Oggi». `ClassDriftChart` passa `plan.startMonth`.
4. **Barra «Salva i target».** Si toglie `desktop:ml-0`: centrata (`mx-auto max-w-[720px]`) a ogni larghezza.
5. Il salto del primo mese del grafico (da +44 a −1 punti con la fixture) si guarda sul mirror nel giro sul Mac: se la
   misura d'avvio è su un'altra base è un difetto e diventa una card; altrimenti una riga in `doc/guide/accumulo.md`.

Ogni correzione con il suo test di regressione (WORKFLOW regola 9), il valore atteso calcolato a mano nel commento.

## 6. Interfaccia

- **Accessibilità.** Le pillole che scelgono un valore sono `radiogroup` con `radio` e `aria-checked`; un solo stop di
  Tab. «Senza target» e la riga «Prova · …» sono testo visibile, non `title`. La catena senza numeri: il nome del passo e
  la freccia bastano (D-RA2); l'ordine lo dice anche la lista `<ol>`.
- **Movimento.** Nessuna animazione nuova: la pillola `sm` scivola con la molla 400/35 di sempre; «Effetto dei target»
  cambia le cifre senza animarle (`SettledFigure` non serve: è una lettura mentre si scrive).
- **Composizione mobile.** Bilanciamento: la terza cifra entra nel tile aperto, non nella striscia. Strategia resta senza
  composizione (moduli); Effetto è una riga chiusa. Accumulo invariato.
- **Misure sul Mac** (non nel cloud): `perf:build` + `perf:budget` per ogni task che tocca codice; `mobile:census` e
  `mobile:budget` per AR2, AR3 (tutte le pagine), AR5 (`allocazione`), AR6 (`allocazione-strategia`); il giudizio visivo
  a 1440 e 390, Lime Frost e Graphite.

## 7. Piano

| Task | Cosa | Decisioni | Dipende da | Modello |
|---|---|---|---|---|
| **AR1** fix | criteri, asse, punto di avvio, barra centrata (§ 5.6) | — | — | Sonnet 5.5 |
| **AR2** schede e catena | ordine B · S · A, catena senza numeri e bassa, figure compatte intere (§ 5.1) | D-RA1, D-RA2 | AR1 (stesso `StrategiaTab`) | Sonnet 5.5 |
| **AR3** selettori | `size="sm"`, `AsideToggle` cancellato, 14 + 2 posti, le pillole esistenti alla loro taglia, DESIGN/AGENTS, spec (§ 5.3) | D-SE1, D-AR3–D-AR6 | AR2 (tocca gli stessi file di Strategia) | Opus 5.5 |
| **AR4** regola di ribilanciamento | `rebalanceRule`, tile Regola, Bilanciamento/Accumulo/modello/email/PDF (§ 5.2) | D-RA3, D-RA4, D-AR1, D-AR2, D-AR8 | AR3 (usa la pillola `sm`) | Opus 5.5 |
| **AR5** patrimonio senza target | terza cifra e lettura di Ribilancia (§ 5.4) | D-RA6 | AR4 (stesso tile Bilanciamento) | Sonnet 5.5 |
| **AR6** Target 7 + Effetto 5 | griglia, Effetto dei target, Regola nella colonna di destra (§ 5.5) | D-RA5, D-AR7 | AR4 (il tile Regola e la banda della bozza) | Sonnet 5.5 |

Ordine: AR1 → AR2 → AR3 → AR4 → AR5 → AR6, un thread impl alla volta. **AR3 tocca tutta l'app**: nessun altro thread UI
in parallelo, nemmeno l'eventuale impl dell'Esposizione (stesso `EsposizioneTile`). AR5 e AR6 non si toccano e potrebbero
andare in parallelo dopo AR4, ma toccano entrambe `page.tsx`: in sequenza.

## 8. Decisioni

### 8.1 Prese da Giorgio (8–9 dicembre 2026)

| ID | Decisione | Alternative scartate e motivo |
|---|---|---|
| D-RA1 | Schede **Bilanciamento · Strategia · Accumulo**, default Bilanciamento. Supera D-ST1. | Strategia per prima: si apre una o due volte l'anno, non deve essere la porta (la ragione di D-ST1 regge). Com'è: la scheda «successiva» accende i passi 3–4 e la terza i passi 1–2, la catena smentisce le schede. |
| D-RA2 | La catena resta **sulle tre schede, senza numeri, più bassa** (~64 px). | Solo su Strategia e Accumulo: Bilanciamento perderebbe il legame con le decisioni a monte. Toglierla: rimette target, modello e piano in tre posti senza legame visibile, il difetto che RU8 ha curato. |
| D-RA3 | Una **«Regola di ribilanciamento» salvata** in Strategia (soglia + come ribilanci), letta da Bilanciamento, Accumulo ed email; il toggle di Bilanciamento prova per la sessione. | Ricordare l'ultima scelta sul dispositivo: resta una vista, non una politica, e l'email non la vede. Com'è: tre risposte diverse a «sono fuori banda?». |
| D-RA4 | Chi non ha mai scelto ha **5/25** (`method: 'trade'`). | ±2% come oggi: due punti non sono la stessa tolleranza su un target del 60% (3% relativo) e su uno del 10% (20%); 5/25 è la regola che l'email già usa e scala con il peso. |
| D-RA5 | Target per classe su **7 colonne** con **«Effetto dei target»** accanto. | Righe a tutta larghezza: un modulo a 1360 px mette 1000 px fra il nome e il campo (DESIGN: un modulo sta a 560/720). Com'è: 340 px vuoti per lato e nessun modo di vedere l'effetto prima di salvare. |
| D-RA6 | **Terza cifra «Senza target»** e Ribilancia che **nomina da dove vengono i soldi**. | Com'è: «Allineato al 15%» sopra «Fuori posizione 0,0%» e un piano che compra 170.000 € senza dire con cosa. |
| D-RA7 | Assorbita da D-SE1 (la fonte dei target è una pillola `sm`). | `AsideToggle` per la fonte: la regola per ruolo spariva con D-SE1. |
| D-SE1 | **A2**: una scelta fra 2 e 5 voci è `SegmentedPill` ovunque; nei tile e nei dialoghi la taglia `sm` (11 px, 28 px col mouse, 44 px al tocco); più di 5 voci un `Select`; gli interruttori che si sommano restano; i pulsanti solo per le azioni. | B, tenere la regola del «dove» con `AsideToggle` come gruppo unito: due forme per lo stesso gesto. C, pillola anche per gli interruttori: «Andamento» e «Raggruppa per classe» si sommano a qualunque vista, non si sostituiscono. A1, una taglia sola: la pillola da 14 px nello slot da 10 px dell'aside del tile pesa come l'asse della pagina. |

### 8.2 Scelte di dettaglio della spec (prese da Giorgio il 2026-12-09)

| ID | Proposta | Alternative scartate e motivo |
|---|---|---|
| D-AR1 | Accumulo e Strategia › Portafoglio modello leggono la regola **salvata**; la prova di sessione vale solo in Bilanciamento. | La banda della pagina anche lì (oggi): una prova su Bilanciamento cambierebbe «fuori banda» in Accumulo, dove nessuno l'ha scelta. |
| D-AR2 | Anche il **PDF** legge la regola. | ±2 cablato: una quarta risposta alla stessa domanda, l'incoerenza che D-RA3 toglie. |
| D-AR3 | La pillola `sm` **dipinge 28 px** col mouse e **tocca 32 px** con uno pseudo-elemento. | 28 px anche al tocco del mouse: doc/guide/convenzioni.md vieta un bersaglio da 28 px (`desktop:h-7` «never a target»). 32 px dipinti: non è la taglia decisa in D-SE1. |
| D-AR4 | `AsideToggle` **si cancella**; le chiamate usano `SegmentedPill size="sm"`. | Riscriverlo come involucro della pillola: un secondo nome per lo stesso controllo, che la regola nuova non nomina più. |
| D-AR5 | **Eccezioni**: liste `RadioGroup` con etichette lunghe, campioni di colore, carte del What If, pulsanti-seme, scelta multipla, navigazione. | Pillola anche lì: una frase intera o un campione non stanno in un segmento; un seme è un'azione che riempie campi. |
| D-AR6 | «Modalità di calcolo» del calcolatore delle tasse e **Tieni · Vendi** del dialogo del piano diventano pillole `sm`; Tieni/Vendi perde il colore d'azione. | Tenere il colore: la pillola ha un solo colore attivo in tutta l'app; il colore d'azione resta sui chip COMPRA/VENDI/OK. |
| D-AR7 | Colonna di destra: **Regola sopra Effetto**; sotto `desktop:` Effetto è una riga chiusa. | Regola in un tile a 12 colonne sotto: allontana la soglia dall'effetto che la usa. Effetto aperto sul telefono: un modulo lungo più una lettura lunga. |
| D-AR8 | La regola si salva **solo con target validi**, con lo stesso «Salva i target». | Un salvataggio a parte: due bottoni pieni nella stessa pagina. |
| D-AR9 | **Effetto dei target legge come Bilanciamento** (9 dicembre, seguito di AR6): una classe a 0% nella bozza è «senza target» e resta fuori dal confronto (né venduta né comprata, la cifra «N € restano in classi senza target (…)» chiude la lettura, `summarizeUntargeted`); con «solo nuovi versamenti» (`rebalanceRule.method`) le vendite spariscono e restano gli acquisti; **«Salva i target» non scrive le classi a 0% senza sotto-target**, così dopo il salvataggio Bilanciamento legge ciò che l'Effetto ha mostrato. | Tenere lo 0% come target di vendita: sulla fixture diceva «venderebbe 250.000 € di immobili» mentre Bilanciamento dice «servono 255.305 € in classi senza target», due risposte alla stessa domanda. Un secondo motore per il modo: si riusa `buildRebalancePlan` e si azzerano solo le vendite. |

## 9. Punti aperti

- **D-RA8 Esposizione**: aperta, thread di ricerca dedicato. Qui solo il selettore delle viste (AR3). Se un'impl
  dell'Esposizione parte prima di AR3, AR3 la aspetta.
- **Il salto del primo mese** del grafico di Accumulo: da verificare sul mirror (§ 5.6 punto 5), con l'OK di Giorgio per il
  `mirror:seed`.
- **La pillola a cinque voci di Esposizione a 390**: si misura in AR3; se non entra senza scorrere, etichette più corte
  (non un `Select`, sono cinque).
- **Schizzi**: i tile nuovi (Regola, Effetto, «Senza target») non hanno uno schizzo proprio oltre a quelli della review.
  Se servono, si fanno nel thread impl sul render vero della fixture `census@example.com`, clonando il DOM di
  `SegmentedPill`, mai disegnando una pillola simile a mano.

## 10. Criteri di accettazione

**AR1**
1. Un account senza `idealAllocation` vede «Accendi i criteri» attivo; il dialogo si apre con i default; eyebrow «Strategia».
2. `driftGridStep`: 100 → 20, 30 → 10, 12 → 5, 6 → 2, 3 → 1; mai più di 6 righe della griglia.
3. Il punto `baseline` del grafico di un piano avviato a ottobre 2026 si chiama «ott 2026 · avvio»; nel dialogo di un
   piano nuovo resta «Oggi».
4. A 1440 la barra «Salva i target» è centrata nella pagina (centro della barra = centro di `<main>` ± 1 px).

**AR2**
5. Le schede sono, nell'ordine, Bilanciamento · Strategia · Accumulo; `?tab=accumulo` e `?tab=strategia` aprono le stesse
   schede di prima.
6. Nessuna cifra 1–4 nella catena (né visibile né nel nome accessibile); la cella a 1440 è alta al più 68 px.
7. A 390 nessuna cella della catena è troncata (`scrollWidth ≤ clientWidth`), con 3 e con 5 classi a target (5 classi →
   «5 classi»).

**AR3**
8. Nessun `AsideToggle` nel codice (`grep` vuoto); 14 gruppi convertiti, ciascuno `radiogroup` con il suo nome.
9. Pillola `sm` col mouse: segmento alto 28 px, `elementFromPoint` a 2 px sopra e sotto il bordo dipinto colpisce il segmento
   (area 32 px); al tocco (390, progetto mobile) ogni segmento ≥ 44 px.
10. Tieni · Vendi e Modalità di calcolo sono pillole; le eccezioni di D-AR5 non cambiano.
11. A 390 nessuna pillola `sm` fa scorrere la pagina in orizzontale; Esposizione (5 voci) e la fonte dei target («A mano ·
    Formula per età · Dai traguardi», o le etichette corte «A mano · Formula · Traguardi») stanno nel tile.
12. DESIGN.md → The Selector-By-Role Rule descrive il codice; doc/guide/convenzioni.md § Accessibility nomina la pillola `sm` (28 dipinti,
    32 al tocco del mouse).

**AR4**
13. Senza `rebalanceRule` salvato Bilanciamento parte da 5/25 e la riga dice «La tua regola · cambiala in Strategia».
14. Salvata `±5%`, una nuova visita parte da ±5%; scelto ±2 nel tile, la riga dice «Prova · la tua regola è ±5% · …» e
    Accumulo resta su ±5%.
15. Con `method: 'contributionsOnly'` il Piano si apre su Versa.
16. L'email con la regola ±2 salvata classifica Obbligazioni 13% su target 10% come fuori banda e scrive «banda ±2%»; senza
    regola scrive «banda 5/25»; con ±5 la stessa classe è in linea. Stesso esito nel PDF.
17. `settingsRoundTrip` e `settingsDraft` portano `rebalanceRule`; il «Salva» di Impostazioni non lo cancella; con target
    non validi «Salva i target» non scrive la regola.

**AR5**
18. Sulla fixture del § 5.4: «Senza target 85% · 170.000 € · Immobili, Liquidità»; «Fuori posizione 0,0%»; punteggio 15;
    la lettura di Ribilancia dice «servono 170.000 € che oggi stanno in classi senza target (Immobili, Liquidità)».
19. Con target su tutte le classi la terza cifra non c'è e la lettura è quella di oggi (test di invarianza).
20. Sotto leva la terza cifra non c'è (resta «Leva»).

**AR6**
21. A 1440 Target per classe occupa 7 colonne e le righe dei campi la sua larghezza; a destra Regola sopra Effetto.
22. Sulla fixture del § 5.5: bozza 50/50 → «venderebbe 20.000 € di azioni e comprerebbe 20.000 € di obbligazioni»; bozza
    70/30 → «non muoverebbe nulla»; bozza 50/45 → il problema del totale, nessuna riga; con il modello ad Azioni 60% la riga
    «10 punti sopra il nuovo target».
23. L'effetto cambia senza salvare (la bozza) e non scrive nulla (nessuna scrittura Firestore nel test).
24. Sotto `desktop:` Effetto è una riga chiusa con la risposta «compri 20.000 € · vendi 20.000 €».

**Per tutte**: `tsc`, lint e Vitest verdi in CI; le e2e di Allocazione (e per AR3 quelle elencate in § 5.3) verdi;
`perf:budget` e, dove indicato in § 6, `mobile:budget` verdi sul Mac; le cifre dei test inventate e tonde (WORKFLOW
regola 7).
