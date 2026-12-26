# Impegni da pagare (dossier)

> Card Todoist «FEAT: Accantonamenti per le spese future» (`6jFqWQw2VpjVFv4J`). Nasce dal confronto sugli accantonamenti
> del 24 e 25 dicembre 2026: prima l'elenco delle spese già decise e non ancora pagate, poi le evoluzioni di § 9.
>
> **Riferimento visivo** (WORKFLOW.md regola 8): https://claude.ai/artifact/SfKReZHRcRXFjcC6Ee16Bq, sezioni «1. La base»,
> «E se non so quando pagherò?» e «Nel piano dei budget». Dove il testo e uno schizzo dicono due cose diverse vale il testo, e la
> differenza si segnala al proprietario prima di implementarla.
>
> **Stato**: IM1 e IM2 (spese senza un giorno certo) approvate dal proprietario il 2026-12-25 (§ 8). **IM1: codice scritto**
> (`lib/utils/commitments.ts`, `ImpegniTile.tsx`). **IM2: casi di § 10.2 approvati e codice scritto** il 2026-12-26
> (`lib/utils/expectedPeriod.ts`, § 5.5 «Nel codice»), in attesa della review di Codex.
> IM3 (il piano dei budget) nasce da una sua richiesta delle 17:23: integrazione, regola e ordine sono decisi (17:32);
> regole e casi di § 10.3 approvati alle 18:47; **codice scritto** (§ 5.6 «Nel codice»). Critica di Codex del 25/12 su 830d80b: «approvabile con correzioni», recepite
> in §§ 5.6 e 10.3.
> Cifre inventate.

## 1. Obiettivo

Sapere quanto è già promesso e quando servirà, senza aprire i mesi futuri uno per uno. Oggi un regalo di Natale da pagare
ad aprile è una voce con la data di aprile: dicembre non la nomina, e nessuna pagina dice «hai 400 € da pagare».

## 2. Perimetro

**Incluso**: il riquadro «Impegni da pagare» in Cashflow › Tracciamento; una frase nel verdetto del mese in corso (IM1);
la possibilità di registrare una spesa sapendo solo il mese o il periodo (IM2); la previsione del piano dei budget che tiene
conto degli impegni (IM3).

**Escluso**: ricorrenze, rate, entrate, trasferimenti; il tetto, le spese e il risparmio del mese in cui si decide la spesa
(restano quelli di oggi); Panoramica, email, assistente, PDF; un importo incerto (si scrive una stima e si corregge al
pagamento); un pagamento in più volte (si riduce la voce e se ne registra un'altra); i passi di § 9.

## 3. Stato di partenza

Letto sul codice di `main` ae70d62 (2026-12-25).

- **Una voce ha una sola data**, obbligatoria (`Expense.date`, `types/expenses.ts`; `z.date()` in `ExpenseDialog.tsx`). Tutti i
  totali assegnano la voce al mese di quella data.
- **Il conto si muove da solo alla data** (`lib/utils/cashSettlement.ts`): una voce futura con un conto nasce
  `balancePending: true` e il server la regola quel giorno (`lib/server/cashSettlement.ts`). Una voce **senza conto** non muove
  niente. Il dialogo precompila il conto predefinito delle impostazioni.
- **La finestra che serve è già letta**: `reminderWindow(now)` (`lib/utils/expenseWindows.ts`) va da 12 mesi fa, mai prima del
  2026-12-16, alla fine del tredicesimo mese dopo oggi. La legge `useRecurringReminders` per «Da controllare», con la chiave
  delle spese, quindi si aggiorna a ogni scrittura.
- **«Da controllare» chiede solo delle serie** (`isSeriesRow`, D-PR8 di promemoria-ricorrenze). Non cambia qui.
- **In calendario**: nel mese della sua data la voce scende già dal tetto (`trackingBudget.ts`) e sta in «Da qui a fine mese»
  (`movementGroups.ts`).
- **Regole di Firestore**: `hasValidExpenseShape` controlla solo `amount`, `date` e `notes`; un campo nuovo passa.

## 4. Casi d'uso

Oggi è il 25 dicembre 2026.

1. **So il giorno.** Regalo per Anna, 100 €, 15 gennaio. Lo registro come sempre; compare nell'elenco.
2. **So solo il mese.** Weekend alle terme, 300 €, ad aprile. Tocco «Non so il giorno», Da aprile, Entro aprile.
3. **So solo il periodo.** Viaggio a Lisbona, 500 €, tra maggio e settembre. Da maggio, Entro settembre. «Nel 2027» è Da
   gennaio, Entro dicembre.
4. **Pago prima della fine del periodo.** A giugno tocco Lisbona nell'elenco, poi «So il giorno»: 12 giugno, 520 €, conto. La
   voce passa da settembre a giugno, il conto scende di 520 € ed esce dall'elenco.
5. **Il periodo passa.** Il 1° ottobre Lisbona è ancora senza giorno: resta in cima all'elenco, «doveva essere entro
   settembre». Scrivo il giorno, la sposto più avanti o la elimino.
6. **Cambio idea sulla data.** Una voce con il giorno può passare a «Non so il giorno», e viceversa.

## 5. Regole di calcolo

Giorni nel calendario italiano (`getItalyDateIso`). Le funzioni sono pure, in un modulo nuovo `lib/utils/commitments.ts`.

### 5.1 Quali voci entrano (IM1)

`selectCommitments(rows, todayIso)` tiene una voce se valgono **tutte**:

1. è una spesa: `amount < 0` e `type` diverso da `income` e `transfer`;
2. non è di una serie (`isSeriesRow` falso) e non è una commissione (`feeOfTransferId`, `feeOfTradeId` assenti): la
   commissione segue la sua voce e l'elenco mostra l'importo della voce;
3. il suo giorno è **dopo oggi**; oppure ha `expectedFrom` (§ 5.3), e allora resta anche a periodo passato.

«Fuori dal budget» non esclude: sono comunque soldi da pagare. Una voce oltre il tredicesimo mese entra quando la finestra
la raggiunge.

**Ordine**: prima le voci a periodo passato, dalla più vecchia; poi per primo mese utile (il mese del giorno; `expectedFrom`,
o il mese di oggi se il periodo è già cominciato). Nello stesso mese prima quelle con il giorno, per data; poi le altre per
fine del periodo, importo decrescente, `id`. L'ordine dice da quando i soldi devono essere disponibili.

### 5.2 Riquadro e frasi (IM1)

- **Quando c'è**: il periodo a schermo contiene oggi (`periodContainsToday`, come «Da controllare») e c'è almeno una voce.
  Con una lettura fallita o in corso non c'è.
- **Lettura**: totale delle voci non passate, poi le parti per mese o per periodo.
  - fino a tre parti: «Hai promesso 900 €: 100 € a gennaio, 300 € ad aprile e 500 € tra maggio e settembre.»;
  - una sola parte: «Hai promesso 300 € ad aprile.»;
  - più di tre: «Hai promesso 1.400 € in 5 spese: la prima è a gennaio, 100 €.», con l'importo della prima voce;
  - un periodo già cominciato: «500 € entro settembre». Il mese porta l'anno se dista 12 mesi o più da quello di oggi.
  - voci a periodo passato, **fuori dal totale** perché il mese le conta già: «Una spesa doveva essere entro settembre: scrivi
    quando l'hai pagata.»; con più voci «2 spese dovevano essere già pagate: scrivi quando.».
- **Riga**: icona della categoria, nome (`rowTitle`), importo con i centesimi piccoli. Seconda riga: quando · categoria ·
  conto (a 390 senza conto; la categoria manca se è già il nome). «Quando» è «15 gennaio 2027», «aprile 2027», «tra maggio e
  settembre 2027», «tra dicembre 2026 e febbraio 2027», «entro settembre 2027» a periodo cominciato, «entro questo mese»
  nell'ultimo mese, «doveva essere entro settembre» in `--warning-foreground`. L'anno manca se è quello di oggi.
- **Tocco**: apre la voce in `ExpenseDialog`. Nessun altro pulsante. Nella demo la riga non si apre.
- **Più di 5 voci**: le prime 5, poi «Mostra le altre N» («Mostra l'altra» con una).
- **Verdetto**: solo con il periodo «mese in corso», in coda alla frase, sia con il tetto sia senza: «Hai anche 400 € da
  pagare più avanti.» La cifra somma le voci con la data dopo la fine del mese in corso. Quelle di questo mese ne restano
  fuori perché il tetto le conta già. Con zero la frase non c'è. Sotto `desktop:` sta dietro «Il perché», come il resto.
- Le frasi usano euro interi; il totale si arrotonda dopo la somma.

### 5.3 Una spesa senza un giorno certo (IM2)

**Un campo nuovo**, `expectedFrom?: string` (`YYYY-MM`), il primo mese possibile. `date` resta obbligatoria e vale l'**ultimo
giorno dell'ultimo mese possibile**. Assente = la data è certa, quindi nessuna migrazione. Solo mese: `expectedFrom` è il mese
di `date`.

| Cosa so | `expectedFrom` | `date` | Dove conta |
| --- | --- | --- | --- |
| 15 gennaio 2027 | assente | 15/01/2027 | gennaio, come oggi |
| aprile 2027 | `2027-04` | 30/04/2027 | aprile |
| tra maggio e settembre 2027 | `2027-05` | 30/09/2027 | settembre |

- **Conta nell'ultimo mese possibile** (D-IM8): se fino ad allora non è stata pagata cade lì, quindi è l'unico mese di cui si
  è sicuri. Tetto, calendario e budget annuali la leggono con le regole di oggi, senza eccezioni.
- **Non ha un conto** (D-IM9): si salva senza `linkedCashAssetId` e senza commissione. Altrimenti il server toglierebbe i soldi
  l'ultimo giorno del periodo senza che la spesa sia avvenuta.
- **A periodo passato** la voce conta tra le spese del suo ultimo mese, come ogni voce con la data passata, e l'elenco la
  tiene in cima. L'app non la sposta da sola: riscriverebbe un mese chiuso.
- **Limiti**: Da ≥ mese in corso, Entro ≥ Da, Entro ≤ tredicesimo mese dopo oggi, così la voce è sempre nell'elenco. In
  modifica un valore salvato e ormai passato resta visibile, ma per salvare senza un giorno Entro deve essere valido.

### 5.4 La finestra della voce (IM2)

- Sotto «Data» un pulsante di testo «Non so il giorno». C'è per una **voce singola di spesa** (`fixed`, `variable`), in
  creazione e in modifica. Non c'è con ricorrenza o rate accese, per debiti, entrate e trasferimenti, per una riga di commissione e
  per una voce che ha già una commissione.
- Al tocco «Data» diventa due selettori di mese, «Da» ed «Entro», e il pulsante diventa «So il giorno». Valori iniziali: il
  mese della data scritta se è futuro, altrimenti il mese prossimo, uguali tra loro. Spostare «Da» oltre «Entro» porta avanti
  anche «Entro».
- Conto e commissione lasciano il posto a «Il conto lo scegli quando sai il giorno.». Ricorrenza e rate si nascondono.
- «So il giorno» rimette «Data» su oggi, e il conto torna, precompilato con quello predefinito come in una voce nuova.
- **Salvataggio**: con «Non so il giorno» scrive `expectedFrom`, `date` e nessun conto; senza, `expectedFrom` si cancella con
  `deleteField()`. Gli effetti sui conti restano quelli di `editedRowSettlement`: una voce già applicata che perde il conto lo
  restituisce, una che lo riceve con la data di oggi o passata lo muove subito, una futura aspetta il suo giorno.
- Cambiare tipo verso debito, entrata o trasferimento toglie `expectedFrom` e riporta il campo «Data».

### 5.5 Dove la data finta non deve comparire (IM2)

Una voce con `expectedFrom` non mostra mai «30 settembre» in: Movimenti (gruppo del giorno, dettaglio, tabella), CSV, giorni
«in calendario» del mosaico, eliminazione. Una sola funzione, `describeExpenseWhen(expense, now)`, scrive «aprile 2027» o «tra
maggio e settembre 2027»; nel mosaico «in calendario entro fine mese». Nel CSV la colonna Data tiene la data tecnica, che un
foglio di calcolo sa ordinare, e la nota aggiunge «(aprile 2027, giorno da definire)». Analisi e Centri di costo leggono la
data tecnica: un limite accettato, da rivedere se dà fastidio.

**Nel codice** (IM2). Quattro dettagli che il testo sopra non diceva: la finestra di una voce senza giorno ha una
propria frase in testa («…il conto non si muove finché non sai il giorno.»), perché quella di sempre dice che il conto
scende; anche le righe per categoria di «Da dove entrano e dove vanno» direbbero un giorno, quindi scrivono «entro fine
mese» o «entro apr»; una categoria spostata a debito o entrata lascia il campo sulla riga, che per `hasNoDay` torna ad
avere la sua data; l'elenco legge la finestra dei promemoria, quindi una voce a periodo passato ne esce dopo 12 mesi.
Fuori dal perimetro restano con la data tecnica Analisi, Centri di costo, email e PDF.

### 5.6 Nel piano dei budget (IM3)

**Prima di IM3** (`createPlanReader`, `lib/utils/budgetPlan.ts`; doc/pianificazione-budget § 5.3) la previsione di una voce è
`R + O × r + Σ C(m)`: speso nei mesi chiusi, spesa ordinaria dello storico, serie in calendario. Una voce singola futura è
esclusa di proposito, «è già nella spesa ordinaria». Non sempre è vero: con 900 € di Casa in calendario a marzo e nessuno
storico, la categoria **non compare** nel piano. Lo stesso vale per `F`, le spese «fuori dal budget».

**Definizioni**, per ogni voce, direttamente sulle sue righe che contano per il budget (`expenseMatchesItem`) e non sono di una serie:

- `I` = voci singole con la data nei mesi che restano dell'anno del piano, **già pagate o ancora da pagare**: il mese di oggi conta
  intero (D-IM16). A dicembre il mese di oggi è fuori, perché il piano è dell'anno dopo;
- `G` = la parte di `I` con la data dopo oggi (giorno italiano): il **già promesso**. Una voce di IM2 vale con la sua data tecnica;
- `M` = la **soglia**, quanto è già speso o in calendario nel periodo del budget: annuale `R + I + Σ C(m)`, mensile `(I + Σ C(m)) / r`
  (D-IM18; le serie contano come nella previsione, quelle aperte fino a dicembre).
- `⌈x⌉` = arrotondamento per eccesso a 10 €.

**Previsione**: `forecast = R + Σ C(m) + max(O × r, I)`. L'impegno è di solito una delle spese che la categoria fa ogni anno, quindi
sta dentro lo storico; quando lo supera, alza la previsione. Le righe sono già tutte in `planWindow`: nessuna lettura in più.
Durante l'anno cambia anche una cosa di oggi: quello che hai già speso nel mese in corso non può più mancare dalla previsione.

- **«Usa X»**: gli arrotondamenti di oggi sulla previsione nuova (all'anno a 50 €, al mese `round((forecast − R) / r / 10) × 10`);
  mai sotto `⌈M⌉`: un affitto di 804,50 € propone 810, non 800. Senza questo limite 1.000 € promessi darebbero 80 € al mese, cioè 960. Mese o anno proposto: regola di oggi
  (D-PB6). Vale anche per il suggerimento di un budget per tipo o sottocategoria (`suggestBudgetAmount`).
- **Nota sotto il nome**, con `G > 0`: «già promessi 500 €». Prende il posto di «meglio all'anno»; se c'è anche una serie, «in
  calendario 30 € al mese · già promessi 500 €».
- **«Aggiungili»**, nella nota, con `G > 0`: scrive nel campo `R + Σ C(m) + max(O × r, I − G) + G`, nel periodo della riga e con le regole
  di «Usa». Si vede solo se quella cifra, arrotondata, supera quella di «Usa» e il budget scritto. Cambia solo la bozza; non si salva
  nessuna scelta: resta il budget.
- **`E` di una categoria con budget** (§ 5.6 del piano; D-IM14): annuale `max(b, R + I + Σ C(m))`, mensile `R + max(b × r, I + Σ C(m))` (D-IM18). In
  `A` entrano solo le categorie, una volta, anche quando il budget è su una sottocategoria.
- **Nota ambra**, con il budget sotto `M`: «Già promessi 900 €: il budget è più basso.»; se una parte di `M` è già spesa, «Già spesi
  o promessi 800 €: …»; se è tutta spesa, «Già spesi 620 €: …»; con una serie, «In calendario 9.600 €: …» o «Già spesi o in calendario
  …». Al mese la cifra è `⌈M⌉` con «al mese»; con le sole serie è la loro quota mensile, per eccesso all'euro
  (in centesimi sul totale, prima di dividere: 960,04 € l'anno danno 81). In «vs previsione» uno scarto sotto l'euro si scrive coi centesimi.
- **«Adatta le variabili»** (§ 5.7 del piano; D-IM14): cambia solo il minimo, `min(b, max(10, ⌈M⌉))`. Pesi, proporzione e giri restano
  quelli di oggi.
- **`F`, «fuori dal budget»**: `R_F + max(media × r, I_F)`. `R_F` e la media sono quelli di oggi (la media comprende le serie); `I_F` sono le
  righe con `excludeFromBudget === true`, senza entrate, trasferimenti e serie, negli stessi mesi di `I`. Il massimo si fa una volta
  sull'insieme, non per categoria.

Previsione delle sottocategorie: ognuna fa il suo massimo, quindi la somma può superare quella della categoria.

**Nel codice** (`lib/utils/budgetPlan.ts`, `budgetPlanNarrative.ts`): `VoiceForecast.singlesAhead` è `I`, `promised` è `G`,
`committedTotal` è `M` sull'intero periodo (al mese `M × r`), `committedFloor` è `⌈M⌉`, `addPromisedAmount` è «Aggiungili». Tre dettagli che il testo sopra non diceva: la
parte «in calendario» della nota c'è alla condizione di sempre (la serie sposta la previsione di oltre 10 € al mese); con un
budget sotto `M` la nota ambra prende il posto di quella neutra e tiene «Aggiungili»; senza nessuno storico la previsione si
stampa lo stesso se ci sono voci singole, invece di «—». `⌈M⌉` e la nota si calcolano in centesimi sul totale, prima di dividere
per i mesi: 960,04 € su 12 mesi chiedono 90 € al mese, non 80 (review di Codex, giro 1).

**Con l'accantonamento** (§ 9, passo 4) una spesa pagata nel 2027 ma assegnata a dicembre 2026 non entra in `I`, `G` e nello
speso del 2027: i soldi sono già stati contati nel 2026. Da specificare lì.

## 6. Interfaccia

- **1440**: riga intera tra «Entrate, spese e risparmio» e «Movimenti» (`desktop:row-start-3`, Movimenti alla riga 4), nei due
  layout di `ExpenseTrackingTab`. Senza impegni le righe restano quelle di oggi.
- **390 e tablet**: una riga chiusa di «Il resto della pagina», `trk-impegni`, prima di Movimenti; risposta da chiusa = il
  totale («900 €»), o «da rivedere» se ci sono solo voci a periodo passato.
- Nessun colore nuovo: l'unico tono è `--warning-foreground` per il periodo passato. Righe alte almeno 44px.

## 7. Piano

Tre PR. **IM3 può andare per prima**: legge le voci future che l'app sa già registrare, non tocca `ExpenseTrackingTab.tsx` e
serve per il piano 2027, da fare entro il 31/12/2026. Poi IM1 e IM2, che toccano `ExpenseTrackingTab.tsx` come CF13
(«Scegli i mesi») e partono **dopo** il merge di CF13 (D-WF-12).

| Task | Contenuto | File principali |
| --- | --- | --- |
| **IM1** · L'elenco | §§ 5.1, 5.2, 6 per le voci con una data | nuovi `lib/utils/commitments.ts`, `components/cashflow/tiles/ImpegniTile.tsx`; `useRecurringReminders.ts` (espone le righe della finestra), `ExpenseTrackingTab.tsx`, `cashflowNarrative.ts`, `tracciamentoSummary.ts` |
| **IM2** · Senza un giorno certo | §§ 5.3–5.5 e le righe a periodo in elenco | `types/expenses.ts`, `ExpenseDialog.tsx`, `expenseService.ts`, `commitments.ts`, `TransactionFeed.tsx`, `ExpenseTable.tsx`, `SeriesDeleteDialog.tsx`, `budgetMosaic.ts`, `budgetMosaicNarrative.ts`, `ExpenseTrackingTab.tsx` (CSV) |
| **IM3** · Il piano dei budget | § 5.6 | `lib/utils/budgetPlan.ts`, `lib/utils/budgetPlanNarrative.ts`, `components/cashflow/budget/BudgetVoiceList.tsx`, `BudgetPlanDialog.tsx`; §§ 5.3, 5.6, 5.7 di doc/pianificazione-budget |

```
IM1
Categoria: Normale
Motivo: legge voci già caricate e aggiunge un riquadro e una frase; nessuna scrittura, nessuna cifra esistente cambia.
Specifica: Claude | Critica: nessuna | Codice: Claude | Review: Claude, sessione nuova
Verifica: § 10.1; e2e Tracciamento; sul Mac perf:budget, mobile:budget e sguardo a 1440/390

IM2
Categoria: Critico e diffuso (presentata al proprietario il 2026-12-25 con la specifica)
Motivo: cambia il salvataggio di una voce e quando si muove il saldo di un conto (ExpenseDialog → updateExpense →
  editedRowSettlement); la data tecnica è letta da tetto, mosaico, Movimenti e CSV.
Specifica: Claude | Critica: nessuna (nessun calcolo nuovo, migrazione o permesso) | Codice: Claude | Review: Codex
Verifica: § 10.2 (casi da approvare prima del codice); e2e sugli emulatori; sul Mac come IM1

IM3
Categoria: Critico (presentata al proprietario il 2026-12-25 con la specifica)
Motivo: cambia le cifre proposte per i budget e il conto «il piano torna» (createPlanReader, outsideBudget,
  expectedSpending, fitVariableBudgets), su cui si decide.
Specifica: Claude | Critica: Codex (fatta il 2026-12-25) | Codice: Claude | Review: Codex
Verifica: § 10.3 (casi approvati); e2e del piano; sul Mac sguardo a 1440/390
```

Il JS di `/dashboard/cashflow` è già sopra il tetto (`doc/STATUS.md` § 3): IM1 misura prima e dopo e riporta la differenza.

## 8. Decisioni

**Prese** dal proprietario il 2026-12-25, sulla pagina degli schizzi (§ «La base»):

| ID | Decisione | Alternative scartate e motivo |
| --- | --- | --- |
| D-IM1 | Si parte dal solo elenco; nessun totale cambia. | Accantonamento subito (voce che conta nel mese della decisione): è il lavoro più grosso e porta due risparmi diversi tra Cashflow e Storico. Arriva per ultimo (D-IM11). |
| D-IM2 | Entrano le spese singole future, fino a 13 mesi avanti. | Anche ricorrenze e rate: riempirebbero l'elenco di cose già note. |
| D-IM3 | Riquadro sopra Movimenti a 1440, riga chiusa sul telefono; solo se c'è almeno una voce. | Una scheda a parte: le voci sono poche. |
| D-IM4 | Una frase nel verdetto del mese in corso, senza cambiare «puoi spendere ancora». | Togliere gli impegni dal tetto di dicembre: è il passo 4. |
| D-IM5 | Si registra come una spesa normale con la data futura; il tocco apre la voce. | Una voce di tipo nuovo: due registrazioni per la stessa spesa. |

**Prese** dal proprietario il 2026-12-25 alle 17:02 (IM2); D-IM7 alle 23:51:

| ID | Decisione | Alternative e motivo |
| --- | --- | --- |
| D-IM6 | Le spese senza un giorno certo sono voci vere con un mese «Da» e uno «Entro»; il solo mese è «Da» = «Entro». | Una lista di promemoria separata, fuori dalle spese: non scenderebbe dal tetto del suo mese e andrebbe riscritta al pagamento. Preset come «primavera» o «estate»: confini ambigui. |
| D-IM7 | L'elenco si ordina per primo mese possibile. | Per ultimo mese: direbbe tardi da quando i soldi devono essere pronti. |
| D-IM8 | Un periodo conta nel suo ultimo mese possibile. | Nel primo: segnerebbe come spesi soldi forse non ancora usciti. Diviso tra i mesi: importi che non pagherai mai così. |
| D-IM9 | Senza un giorno il conto non si sceglie e non si muove. | Muoverlo l'ultimo giorno del periodo: saldo sbagliato se non hai pagato. |
| D-IM10 | A periodo passato la voce resta in cima all'elenco finché non le dai un giorno, la sposti o la elimini. | Spostarla da sola al mese dopo: riscrive un mese chiuso senza che tu lo sappia. |
| D-IM19 (presa il 2026-12-26) | Una spesa senza un giorno mai pagata esce dall'elenco 12 mesi dopo la fine del suo periodo; resta nei Movimenti del suo mese. | Tenerla nell'elenco senza limite: richiede di leggere oltre la finestra dei promemoria, per un caso raro. |
| D-IM20 (presa il 2026-12-26) | Per la PR di IM2, in deroga a D-WF-27, Codex fa un terzo controllo limitato alle correzioni del giro 2. | Una sessione nuova di Claude, o solo i test: sono percorsi che muovono soldi e due rilievi stavano nelle correzioni del giro 1. |
| D-IM21 (presa il 2026-12-26) | La correzione del giro 3 di IM2 (`0cd7094`) è controllata da una sessione nuova di Claude, poi si passa al giro sul Mac. | Passare subito al Mac coperti solo dai test, o un quarto controllo di Codex. |

**Integrazione e percorso** (2026-12-25, 17:23):

| ID | Decisione | Alternative e motivo |
| --- | --- | --- |
| D-IM11 (presa) | Si fanno tutte le evoluzioni di § 9, accantonamento compreso. | Fermarsi all'elenco e aspettare almeno tre casi nel 2027: superata, il proprietario le vuole tutte. |
| D-IM12 (presa) | Il piano dei budget tiene conto delle spese già in calendario o accantonate. | Lasciare fuori le voci singole future, come oggi: una spesa già decisa può mancare dal piano. |
| D-IM13 (presa, 17:32) | La previsione non scende mai sotto il già promesso, ma non lo somma allo storico; «Aggiungili» lo somma a richiesta. | Sommare sempre: un viaggio prenotato conterebbe due volte, nello storico e tra gli impegni. Precisa D-PB17. |
| D-IM14 (presa, 18:47) | «Adatta le variabili» e il conto del piano non scendono sotto il già promesso. | Solo la nota: il piano direbbe «torna» con soldi già impegnati oltre il budget. |
| D-IM15 (presa, 17:32) | IM3 va prima dell'elenco. | Dopo IM1 e IM2: arriverebbe a piano 2027 già fatto. |
| D-IM16 (presa, 18:47) | La previsione comprende le spese singole già pagate nel mese in corso. | Contare solo le future: con 300 € spesi il 3 marzo e nessuno storico, il piano direbbe ancora 0 €. |
| D-IM17 (presa, 23:31) | «vs previsione» confronta il budget come è scritto con la previsione: 600 € contro 900 € promessi dicono «−300 €», in ambra. Il conto del piano resta su `E`. | Confrontare `E`, come prima: diceva «= previsione» accanto alla nota «il budget è più basso». |
| D-IM18 (presa, 23:55) | Ricorrenze e rate in calendario contano nella soglia `M` come le spese singole: un budget di 700 € su un affitto di 800 € è in ambra, e il piano conta 800. Anche un budget annuale già superato dice perché, senza spese promesse. | Lasciarle fuori da `M`, com'era in IM3: 700 € su 800 si leggeva come un risparmio di 1.200 €. |

## 9. Evoluzioni e punti aperti

Decise come direzione (D-IM11), in quest'ordine; ognuna va ancora specificata. Gli schizzi sono nella stessa pagina.

- **«Hai pagato?» anche per le voci singole con un giorno** in «Da controllare» (cambierebbe D-PR8).
- **Mese giudicato senza le spese «Fuori dal budget»**: Andamento, freccia sulle spese, nota sul risparmio.
- **Accantonamento**, «È una spesa di dicembre» sulla stessa voce. Tocca tetto, risparmio, Andamento, email e il piano dei budget
  (§ 5.6); resta da scegliere quale dei due risparmi è la cifra grande.
- **P1 · Doppia registrazione.** Chi paga e registra una spesa nuova invece di aprire l'impegno la conta due volte. In IM2 lo
  dice solo l'elenco. Un avviso nella finestra («Hai un impegno in Viaggi: è questa spesa?») è un seguito da valutare dopo l'uso.

## 10. Criteri di accettazione

### 10.1 IM1 (oggi = 25/12/2026)

1. Voci singole −100 il 15/01/2027 e −300 il 15/04/2027 → due righe in quest'ordine; «Hai promesso 400 €: 100 € a gennaio e
   300 € ad aprile.»; verdetto «Hai anche 400 € da pagare più avanti.»; tetto, spese, risparmio e «puoi spendere ancora» uguali
   a prima.
2. Con in più −50 il 28/12/2026 → tre righe, «Hai promesso 450 €: 50 € a dicembre, 100 € a gennaio e 300 € ad aprile.»; il
   verdetto resta a 400 € perché i 50 € sono già nel tetto.
3. Fuori: una voce di oggi, una ricorrenza, una rata, un'entrata, un trasferimento, una commissione, una voce del 01/02/2028.
   Dentro: una del 31/01/2028 e una «fuori dal budget».
4. Quattro mesi diversi con 100, 300, 400 e 600 → «Hai promesso 1.400 € in 4 spese: la prima è a gennaio, 100 €.».
5. Mese passato o futuro a schermo: niente riquadro. Anno in corso: riquadro sì, frase nel verdetto no. Nessuna voce: pagina
   identica a oggi.
6. 6 voci → 5 righe e «Mostra l'altra»; 8 voci → 5 righe e «Mostra le altre 3».
7. Nessuna lettura Firestore in più rispetto a oggi. E2E a 1440 e 390: creo una spesa futura, compare; la elimino, sparisce.

### 10.2 IM2, casi da approvare prima del codice

Conto a 2.000 €, tetto 1.700 €.

1. **Solo il mese**: Weekend −300, Da ed Entro aprile 2027 → `expectedFrom` `2027-04`, `date` 30/04/2027, nessun conto. Ad aprile,
   con 1.200 € già spesi, il tetto lascia 1.700 − 1.200 − 300 = **200 €**. Il 30/04 il conto resta **2.000 €**.
2. **Periodo pagato prima**: Lisbona −500, maggio–settembre 2027. Il 12/06 «So il giorno», 520 €, conto → `expectedFrom`
   assente, `date` 12/06/2027; conto 2.000 − 520 = **1.480 €**; giugno +520 di spese, settembre 500 in meno; via dall'elenco.
3. **Periodo passato**: il 01/10/2027 Lisbona è ancora aperta → prima riga, «doveva essere entro settembre»; settembre conta 500 €;
   conto **2.000 €**. Spostata a Entro novembre → settembre torna senza i 500 €.
4. **Da certa a incerta**: voce −100 del 10/12/2026 già applicata (conto 1.900) → «Non so il giorno», gennaio → conto **2.000 €**,
   dicembre 100 in meno. Se era futura e in sospeso il conto non si muove.
5. Il cron del 30/09/2027 non muove nessun conto per una voce con `expectedFrom`.
6. Da settembre, Entro maggio: non salvabile. Tredicesimo mese sì, quattordicesimo no.
7. Attivare ricorrenza o rate, o passare a debito, entrata o trasferimento, toglie i mesi e `expectedFrom` non si scrive.
8. Movimenti, dettaglio, tabella e mosaico non mostrano mai «30 aprile» per il caso 1.
9. Elenco con i tre casi di § 4 → «Hai promesso 900 €: 100 € a gennaio, 300 € ad aprile e 500 € tra maggio e settembre.»; il
   01/06/2027, con la sola Lisbona, «Hai promesso 500 € entro settembre.».

### 10.3 IM3, casi approvati dal proprietario il 2026-12-25

Oggi = 25/12/2026, piano 2027 (`r` = 12, `R` = 0), storico da dicembre 2025 a novembre 2026, nessuna serie.

| Caso | Storico | In calendario nel 2027 | Oggi | Con IM3 |
| --- | --- | --- | --- | --- |
| 1. Viaggi | 800 + 400 = 1.200 | 500 | 1.200 | max(1.200, 500) = **1.200**; «già promessi 500 €»; «Aggiungili» scrive 1.700 |
| 2. Regali | 400 | 100 + 300 = 400 | 400 | max(400, 400) = **400**; «Aggiungili» scrive 800 |
| 3. Casa | 0 | 900 | la categoria non compare | max(0, 900) = **900**, all'anno (storico di 12 mesi; con meno di 6 mesi, al mese), «Usa 900 €», senza «Aggiungili» |
| 4. Ristoranti | 100 al mese = 1.200 | 1.800 | 1.200, «Usa 100 €» | **1.800**, al mese, «Usa 150 €» |
| 5. Fuori dal budget | 0 | 250 | F = 0 | F = **250** |

La colonna «Oggi» dei casi 1, 2, 3 e 5 è stata verificata eseguendo il codice di `main` con queste righe.

6. **Durante l'anno**: oggi 10/03/2027, `r` = 10; Viaggi ha speso 300 a gennaio, storico 1.500 (125 al mese), 100 il 3 marzo e 2.000 in
   calendario. `I` = 2.100, `G` = 2.000, `O × r` = 1.250 → 300 + 2.100 = **2.400** (oggi 1.550). «Aggiungili» all'anno
   scrive 300 + 1.250 + 2.000 = 3.550 → 3.550.
7. **Budget sotto il promesso**: Casa con 600 € all'anno e 900 in calendario → `E` = **900**, nota «Già promessi 900 €: il budget è più basso.».
8. **Adatta**: solo Viaggi, 1.200 all'anno, 500 promessi, 900 oltre → il minimo è 500, si riducono al massimo 700: «mancano 200 €».
   Con 400 oltre → Viaggi **800**.
9. Una voce del 28/12/2026 e una del 10/01/2028 non entrano nel piano 2027. Il contributo di serie e rate resta quello di oggi al
   centesimo.
10. (Superato da D-IM18 per i budget sotto le serie e per l'arrotondamento di «Usa».) Senza voci singole nei mesi che restano dell'anno del piano (`I` = 0 e `I_F` = 0) ogni cifra del piano resta quella di oggi.
11. **Mese in corso**: oggi 10/03/2027, `r` = 10, `R` = 0, storico 600 (50 al mese), 800 spesi il 3 marzo e 200 il 20 marzo. `I` = 1.000,
    `G` = 200 → previsione max(500, 1.000) = **1.000**, «Usa» 1.000 all'anno; «Aggiungili» darebbe max(500, 800) + 200 = 1.000, quindi non si
    vede. Senza la riga futura: previsione **800**, nessuna nota.
12. **Categoria mista**: piano 2027 da dicembre, storico ordinario 600, singola futura di 900 in una sottocategoria, una ricorrenza nuova da
    50 per i 12 mesi del 2027 e 4 rate da 50. `Σ C(m)` = 800 → 800 + max(600, 900) = **1.700**. Con il solo budget di sottocategoria,
    in `A` entrano 1.700 una volta.
13. **Minimo mensile**: oggi 10/03/2027, `r` = 10, `R` = 0, una sola variabile a 150 al mese, 300 spesi a marzo e 750 futuri. `I` = 1.050,
    `E` = 1.500, minimo ⌈105⌉ = 110, riducibile 400. Con 500 oltre: «mancano 100 €». Con 400 oltre: budget **110**, `E` = 1.100.
14. **Arrotondamento**: 1.000 promessi, nessuno storico, `r` = 12, budget al mese → «Usa» **90** (non 80); all'anno 1.000. Con 1.020
    all'anno → 1.020 (non 1.000).
