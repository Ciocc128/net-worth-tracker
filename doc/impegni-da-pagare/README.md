# Impegni da pagare (dossier)

> Card Todoist «FEAT: Accantonamenti per le spese future» (`6jFqWQw2VpjVFv4J`). Nasce dal confronto sugli accantonamenti
> del 24 e 25 dicembre 2026: prima l'elenco delle spese già decise e non ancora pagate, poi le evoluzioni di § 9.
>
> **Riferimento visivo** (WORKFLOW.md regola 8): https://claude.ai/artifact/SfKReZHRcRXFjcC6Ee16Bq, sezioni «1. La base»,
> «E se non so quando pagherò?» e «Nel piano dei budget». Dove il testo e uno schizzo dicono due cose diverse vale il testo, e la
> differenza si segnala al proprietario prima di implementarla.
> Per i passi di § 9 (IM4–IM6): https://claude.ai/artifact/NcsQCTecaaatUzyGypQkSF, che supera gli schizzi precedenti degli stessi passi.
>
> **Stato al 2026-12-27**: IM1, IM2 e IM3 su `main` (PR #388, #391, #383, #389). IM4–IM6 (§ 9): decisioni, categorie e casi approvati. **IM4: codice scritto** (2026-12-27), in attesa della review di Codex; **IM5** su `main` (PR #408); **IM6 (a+b): codice scritto** (2026-12-27, § 9.4 «Nel codice»), in attesa della PR.
> Prima di allora: IM1 e IM2 (spese senza un giorno certo) approvate dal proprietario il 2026-12-25 (§ 8). **IM1: codice scritto**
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
pagamento); un pagamento in più volte (si riduce la voce e se ne registra un'altra); i passi di § 9, che hanno un perimetro loro.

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

**Con l'accantonamento** (§ 9.4) una spesa pagata nel 2027 ma assegnata a dicembre 2026 non entra in `I`, `G` e nello
speso del 2027: i soldi sono già stati contati nel 2026.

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
| D-IM21 (presa il 2026-12-26) | La review di IM2 si chiude: la correzione del giro 3 (`0cd7094`) resta coperta dai test e dalla CI, poi si passa al giro sul Mac. | Un quarto controllo di Codex, o una sessione nuova di Claude. |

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

## 9. Gli ultimi tre passi

> **Stato**: specifica del 2026-12-27, rivista con lui sugli schizzi. **Decisioni D-IM22–D-IM33 prese** il 2026-12-27 alle 15:23
> (§ 9.6). Critica di Codex su IM5 e IM6 (27/12, su a55a748): «approvabile con correzioni», nove bloccanti verificati sul codice e recepiti qui.
> **Categorie (§ 9.5) e casi di §§ 10.4–10.6 approvati** il 2026-12-27 alle 17:28: il codice può partire da IM4.
> Riferimento visivo: la pagina «Ultimi passi degli accantonamenti» (link in testa al dossier); vale il testo.

### 9.1 Il principio: soldi e giudizio

Ogni voce ha due letture, e ogni cifra dell'app dichiara quale usa.

- **Soldi**: il mese di `date`. Spese, entrate, risparmio, tasso, barre dei mesi, mesi in deficit, Movimenti, conti, Analisi, Panoramica,
  Storico, Rendimenti, FIRE, Centri di costo, Divisione, email periodiche. Non cambia niente.
- **Giudizio**: il mese a cui la spesa appartiene. Tetto, mosaico, budget mensili e annuali, piano dei budget, email del budget,
  Andamento del mese, variazione delle spese in Tracciamento.

Un solo modulo puro nuovo, `lib/utils/judgedMonth.ts`, decide per tutti. `isSetAside(row)` è vero per una voce **accantonata**: tipo `fixed` o
`variable`, non di una serie, senza `excludeFromBudget`, con `spendingMonth` ben scritto (`YYYY-MM`) e **prima** del mese di `date`. Un campo rimasto su una voce che non
rispetta queste condizioni (categoria spostata a debito o entrata, valore malformato) si ignora, come fa `hasNoDay`. `judgedMonthOf(row)`:

| Voce di spesa | Mese di giudizio |
| --- | --- |
| `excludeFromBudget` | nessuno |
| accantonata (§ 9.4) | `spendingMonth` |
| ogni altra | il mese italiano di `date` |

Entrate e trasferimenti non passano da qui: la variazione delle entrate resta sulle finestre reali. Una voce di IM2 vale con la sua data tecnica, mai con il primo
mese possibile.

**Le spese di un mese `m` si dividono in insiemi che non si toccano**, in quest'ordine:

| Insieme | Voci | Conta nel tetto di `m` | Conta nelle spese reali di `m` |
| --- | --- | --- | --- |
| `X` | `excludeFromBudget`, `date` in `m` | no | sì |
| `P` | accantonate con `spendingMonth = m`, pagate o no | sì | no |
| `A` | accantonate altrove, `date` in `m` | no | sì |
| `S` | le altre con `date` in `m`, fino a oggi | sì | sì |
| `C` | le altre con `date` in `m`, dopo oggi | sì | sì |

Verdetto, stima, giorno di superamento e mosaico leggono la **stessa** divisione, da una funzione sola (`splitMonthSpending`).

**Chi seleziona le righe prima del calcolo.** Oggi `ExpenseTrackingTab.tsx` filtra per `date` prima di chiamare le funzioni pure (variazione, mosaico, budget e quota
annuali, verdetto): una voce di aprile 2027 accantonata a dicembre 2026 sparirebbe lì. La pagina tiene due liste: le righe **reali** (quelle di oggi) e le righe **di
giudizio** (reali più la lettura di § 9.4, unite per `id`); ogni riquadro dichiara quale prende e la selezione per mese o anno di giudizio avviene in `judgedMonth.ts`.

**Lettori condivisi che non cambiano.** `budgetUtils.ts` serve anche l'email periodica (`evaluateBudgetAlerts`) e `budgetSummary.ts` i Centri di costo (`summarizeCeiling`);
`splitSpendingAtDate` serve la Panoramica. La lettura di giudizio è un'opzione esplicita di chi chiama, **mai il default**. `countsTowardBudget` non cambia significato.

### 9.2 IM4 · «Hai pagato?»

**Chi chiede** (`selectPaymentChecks(rows, todayIso)`), se valgono tutte:

1. `amount < 0`, tipo `fixed`, `variable` o `debt`; non di una serie (`isSeriesRow`); non una commissione;
2. ha un giorno (`hasNoDay` falso), e quel giorno è ≤ oggi e ≥ `PAYMENT_CHECK_FROM`, il giorno del merge;
3. il giorno di `createdAt` è **prima** del giorno della voce: una spesa scritta il giorno stesso o dopo non chiede (D-IM22);
4. `debitCheck` assente.

Una voce senza un giorno certo resta in «Impegni da pagare» (D-IM10) e non chiede qui.

**Dove**: «Da controllare», stesse condizioni di presenza (periodo che contiene oggi, lettura riuscita, demo con pulsanti spenti).
Ordine: spese singole, poi serie, poi «la rinnovi?»; tra le singole dal giorno più recente, poi importo decrescente, poi `id`. Il conteggio in testa
le comprende. «Sono tutti arrivati» conta e chiude solo le righe di serie.

**Parole**: «Hai pagato {nome}?»; seconda riga come oggi («previsto oggi, 15 apr · Conto Corrente», a 390 senza conto). Lettura, prima delle
altre frasi: «Una spesa prevista è arrivata al suo giorno: dimmi se l'hai pagata.», «Due spese previste sono arrivate al loro
giorno: dimmi se le hai pagate.» Pulsanti «Sì, pagato» · «Non ancora».

| Risposta | Effetto |
| --- | --- |
| «Sì, pagato» | `debitCheck: 'arrived'`, `debitCheckOn: oggi`. Il conto si muove alla data, come oggi (D-IM23). |
| Tocco sulla riga e salvataggio | Vale come risposta (`'edited'`) se il giorno salvato è ≤ oggi. |
| «Non ancora» | Apre «Quando la paghi?» (sotto). Chiudere la finestra non cambia niente. |
| Nessuna | La voce conta come pagata e la domanda resta; esce dopo 12 mesi con la finestra dei promemoria (D-PR15). |

**«Quando la paghi?»** (`ResponsiveModal` `sm`, D-IM24). Sotto il titolo nome, importo e, solo se la voce ha già mosso il conto, «Tornano su
{conto} fino al nuovo giorno.»

- **Data**, vuota: una data proposta e sbagliata sposterebbe soldi. Solo da domani in poi. «Sposta» è spento finché manca.
- **«Non so il giorno»**: Da ed Entro, con regole e limiti di § 5.3; la voce perde il conto (D-IM9). Non c'è per `debt` né per una voce con
  commissione, come in § 5.4.
- **«Non la pago più»**: elimina voce e commissione come «Non è arrivato» (`deleteExpenseWithFee`), con «Annulla» per 8 secondi.
- **«Sposta»** scrive la voce con le regole di ogni modifica: guardia sulla voce cambiata nel frattempo, `editedRowSettlement`, commissione
  spostata con la voce, debito di un prestito restituito. Messaggi: «Weekend alle terme spostato al 30 aprile.»; con il conto già mosso, «… al 30 aprile:
  300 € tornati su Conto Corrente.»; senza giorno, «Weekend alle terme: da pagare tra maggio e giugno.».

**`debitCheck` a ogni salvataggio di una voce singola**, da qualunque punto: se la voce **come sarà salvata** soddisferebbe le regole 1–3, scrive
`'edited'`; se il suo giorno è dopo oggi o manca, cancella `debitCheck` e `debitCheckOn`, così chiederà di nuovo. Si valuta la voce
nuova e non quella aperta: altrimenti dare il giorno di oggi a una voce di IM2 farebbe comparire subito «Hai pagato?».

Supera D-PR8 per le sole voci singole; il resto di quella decisione vale.

### 9.3 IM5 · Il mese giudicato senza «Fuori dal budget»

**Ogni confronto tra spese toglie le spese «fuori dal budget» da entrambi i lati** (D-IM25); nessun totale cambia. L'importo `X` nominato accanto a una cifra copre
sempre lo stesso periodo di quella cifra: fino a oggi nella frase di Andamento, la finestra confrontata nella didascalia della variazione, il periodo intero con il calendario
sotto Spese. Lo stesso vale per `A` in § 9.4. Se il periodo di confronto, tolte quelle spese, vale 0 la percentuale non c'è, come oggi; il mese resta un mese esistente.

- **Andamento, giorno per giorno**: area, calendario, tre confronti e zona «oltre il tetto» sul giudizio. Con `X > 0` una linea a puntini
  mostra il totale vero, voce di legenda «Con le spese fuori dal budget».
  Frase: «Al 25 aprile hai speso 1.800 €, di cui 300 € fuori dal budget. Senza, sei come un mese normale agli stessi giorni.»; con uno scarto,
  «Senza, sono 120 € in più di un mese normale agli stessi giorni.». La prima cifra resta quella di «Spese». Con `X = 0` la frase di oggi.
- **Mesi a confronto**: tutti i punti, la media, il minimo e il massimo sul giudizio. Frase con `X > 0`: «Al 25 aprile hai speso 1.500 € senza
  i 300 € fuori dal budget, come la media.», poi la posizione di oggi.
- **«Scegli i mesi»**: totali e «fuori scala» sul giudizio. Le scelte salvate restano: nominano un mese, non una cifra.
- **Variazione delle spese** (riquadro e frase in alto, ogni periodo con un confronto): giudizio contro giudizio. Con `X > 0` sotto Spese si legge
  «di cui 300 € fuori dal budget» e il confronto apre con «senza quelli, » solo se ha tolto proprio quell'importo; se ha tolto altro (spese ancora da fare, o solo il periodo di confronto), «senza le spese fuori dal budget, »; se non ha tolto niente, nessuna premessa (D-IM35).
- **Risparmio**: cifra, tasso e didascalia di oggi (D-IM35). **Mai** un secondo risparmio «senza»
  (D-IM26): se la spesa è un acquisto rimborsato, il rimborso è già tra le entrate e verrebbe contato due volte.
- **Restano reali**: titolo e tono del verdetto generico, mesi in deficit, migliore e peggiore, barre, «Fine mese» senza tetto. Un mese in cui esce più
  di quanto entra resta in rosso.
- La variazione in Analisi e in Panoramica resta sui soldi (D-IM32): può differire da quella di Tracciamento, che lo dichiara.

### 9.4 IM6 · L'accantonamento: «Su quale tetto pesa?»

**Campo**: `spendingMonth?: string` (`YYYY-MM`), il mese in cui la spesa è stata decisa. Assente = quello di `date`; nessuna migrazione. Una voce
sola: quando si paga non c'è niente da collegare.

**Nella finestra della spesa** (D-IM33), una scelta sola al posto dell'interruttore «Fuori dal budget»: «Su quale tetto pesa?», con tre pulsanti e una riga
sotto che spiega quello acceso.

| Pulsante | Scrive | Riga sotto |
| --- | --- | --- |
| **Aprile** (il mese della data; «Quando la paghi» se manca il giorno), già acceso | nessuno dei due campi | «È una spesa di aprile, già in programma.» |
| **Dicembre** (il mese in corso) | `spendingMonth` | «La accantoni adesso: pesa sul tetto e sui budget di dicembre, non su quelli di aprile. Il conto si muove il 15 aprile.» (senza un giorno la seconda frase manca) |
| **Nessuno** | `excludeFromBudget` | «Non pesa sul tetto né sui budget di nessun mese.» |

- C'è per una voce singola `fixed` o `variable` con la data, o l'ultimo mese possibile, **dopo** il mese in corso, e per ogni voce che ha già `spendingMonth`. In tutti gli
  altri casi (spesa di oggi o passata, ricorrenza, rate, `debt`) resta l'interruttore «Fuori dal budget» di oggi; una commissione segue la sua voce.
- I due campi non stanno mai insieme sulla stessa voce. Se cambiando la data la scelta sparisce, «Nessuno» diventa l'interruttore acceso e «Dicembre» si perde.
- Il mese offerto è sempre quello di oggi; non se ne sceglie un altro (D-IM28). In modifica, una voce che ha già un mese offre quello e non il mese in corso. Se tra
  apertura e salvataggio di una voce nuova cambia il mese, la finestra non salva: aggiorna il pulsante al mese nuovo e chiede di confermare.
- Al salvataggio il campo si cancella se il mese di `date` è ≤ `spendingMonth`, se la voce diventa di un altro tipo o entra in una serie.
- La commissione segue la voce in **tutti e due** i campi, anche quando cambia solo la scelta del tetto: oggi `prepareExpenseFee` nell'aggiornamento non
  scrive nemmeno l'esclusione. «Non ancora», «So il giorno» e una data più avanti lo conservano.

**Tetto**, con gli insiemi di § 9.1. `R = tetto − S − C − P`; «Al giorno» usa questo `R`.

- Frase: «Sul tetto di 1.700 € hai speso 1.100 € e ne hai accantonati 400: restano 200 € …». Con anche il calendario: «hai speso 1.100 €, ne hai 50
  in calendario e 400 accantonati».
- **Due stime di fine mese**, con `E` = `projectMonthEnd` su `S` e `C`: per il **tetto** `E + P`; per il **risparmio** `E + X + A`. Nessuno tra `P`, `X` e `A` si proietta al ritmo
  dei giorni. Così a dicembre il risparmio stimato non toglie `P` («… un risparmio di circa 2.400 €, di cui 400 € accantonati.») e ad aprile toglie i 300 € che escono davvero.
- Senza tetto, «Fine mese» di Tracciamento conta `A` una volta sola, come già fa con `X`. In Panoramica la stima resta quella di oggi (D-IM32): nel mese del pagamento può
  essere più alta, perché proietta anche quella spesa.
- `S > tetto`: «superato», come oggi. Il **giorno di superamento**, dal ritmo o dal calendario, si cerca su `tetto − P`, perché `P` non ha un giorno. Se `S` ha già passato
  `tetto − P`: «A dicembre il tetto è già tutto impegnato.», senza un giorno.
- Nel mese del pagamento la frase aggiunge «I 300 € accantonati a dicembre non contano.».
- **«Hai anche … da pagare più avanti»** somma solo gli impegni **senza** `spendingMonth` del mese in corso: gli altri sono già tolti dal tetto. Senza
  un tetto li somma tutti.

**Mosaico** (D-IM30): `P` è una cella propria «Accantonati 400 €», a puntini, dentro il tetto e fuori dai budget mensili per categoria. Non si apre; non c'è
senza tetto, nella vista per tipo, dentro una categoria e in un mese chiuso. Ha un tipo suo, quindi `mergeOthers` non la unisce mai ad «Altre N». Nel mese del pagamento la voce non ha cella, e sotto il mosaico: «Weekend alle terme 300 €:
accantonati a dicembre.».

**Budget annuali**: la voce pesa per intero sull'anno e sul mese di `spendingMonth`; accanto allo speso si legge quanto è accantonato e non ancora pagato.

**Piano dei budget** (§ 5.6). `R`, `I`, `G`, `O` e `spentToDate` leggono il mese di giudizio. **`F` no**: le spese «fuori dal budget» non hanno un mese di giudizio e restano su
`date`, con le regole di § 5.6. I due campi si escludono, quindi un accantonamento non entra mai in `F`.

- Una voce il cui mese di giudizio è chiuso sta in `R`, anche se si paga più avanti; nel mese in corso sta in `I` e, finché non è pagata, in `G`. In `spentToDate`, il peso di
  «Adatta le variabili», entra dal mese di giudizio: sono soldi non più riducibili. Dove la nota dice «Già spesi» e una parte non è pagata: «Già spesi o accantonati».
- **Quanti mesi di storico**: il primo mese coperto è il più vecchio tra la prima `date` e il primo `spendingMonth` valido. Solo per le spese: la proposta delle entrate
  (`proposeIncome`) conta i mesi come oggi.
- **A cavallo d'anno**, 300 € di dicembre 2026 da pagare ad aprile 2027, piano 2027:

| Quando leggi | Effetto |
| --- | --- |
| Dicembre 2026 | nessuno: dicembre è ancora aperto e fuori dallo storico |
| Da gennaio 2027 | non sta in `R`, `I`, `G`; dicembre è nello storico, quindi alza `O` (di 25 € al mese con 12 mesi) |
| Aprile 2027, pagata | nessun altro contributo |

**Email del budget** (`weeklyBudgetEmailService.ts`). Oggi legge da gennaio a **adesso**: non vede le spese del resto del mese e la sua cifra non può coincidere con quella di
Tracciamento. Legge fino alla fine del mese italiano, più gli accantonamenti con `spendingMonth` da gennaio al mese in corso, e unisce per `doc.id` (oggi non lo conserva).

- Tetto: «Spesi 1.100 €, 100 € in calendario e 300 € accantonati su 1.700 €: restano 200 €.». «Oltre» se `S` o la stima `E + P` passano il tetto; «vicino» dal 90% di `S + C + P`.
- Budget mensili: solo lo speso fino a oggi, come ora; le righe lette in più non diventano spese fatte. La proiezione conta il calendario come Tracciamento.
- Budget annuali: speso più accantonato, detti separati. Nel dettaglio di uno sforamento una voce accantonata porta «accantonata». Il testo per l'AI distingue le stesse tre cifre.

**Andamento** (D-IM31): nel mese di giudizio la voce entra l'**ultimo giorno**, come «già in calendario» finché il mese è in corso. A mese chiuso conta nel
totale e nelle medie: «A dicembre hai speso 1.100 € e ne hai accantonati 400: 380 € in più di un mese normale sull'intero mese.». Nel mese del pagamento si comporta come `X`
di § 9.3, con «accantonati a dicembre» al posto di «fuori dal budget». Con entrambe: «di cui 500 € fuori dal budget o accantonati in altri mesi».

**Quando `P` entra nei confronti.** Solo a mese chiuso. Finché il mese a schermo è in corso, l'ultimo giorno compreso, `P` resta «in calendario» e il confronto «agli stessi
giorni» lo lascia fuori da **entrambi** i lati: altrimenti dal 28 marzo in poi l'accantonato di febbraio, che finisce il 28, peserebbe solo su un lato. Nelle curve `P` sta
sull'ultimo giorno dell'asse, qualunque sia la lunghezza del mese. Vale per Andamento, Mesi a confronto e variazione. Il tetto invece conta `P` sempre.

**Risparmio** (D-IM27, variante A): la cifra resta entrate − spese; la nota la spiega con la stessa parola di Spese (D-IM34).

| Mese | Sotto Spese | Sotto Risparmio |
| --- | --- | --- |
| Dicembre, in corso | «più 400 € accantonati» | «di cui 400 € accantonati»; se il risparmio è minore di `P`, «400 € accantonati» |
| Dicembre, pagati in parte | «più 400 € accantonati» | «di cui 400 € accantonati, 100 già spesi» |
| Dicembre, quando li hai pagati tutti | «più 400 € accantonati» | «di cui 400 € accantonati, poi spesi» |
| Aprile | «di cui 300 € accantonati a dicembre» | «300 € erano già accantonati» |

**Differenza tra promesso e pagato** (D-IM29): la voce ha un solo importo, tutto del mese di giudizio. Pagare 330 € invece di 300 porta dicembre a 430 di `P`
e lascia aprile com'è. Eliminare la voce la toglie da dicembre.

**Elenco, Movimenti, «Hai pagato?»**: la seconda riga aggiunge «accantonata a dicembre» (con l'anno se non è quello di oggi); in Movimenti è una targhetta da 1440 in su e una
riga sotto il nome sul telefono, dove la targhetta schiacciava il nome («We e…», giro Mac del 28/12/2026).

**Letture.** Un mese passato ha bisogno di voci datate dopo la finestra di Tracciamento: serve una lettura in più, `userId == …` e `spendingMonth in […]` sui mesi della finestra.
Lo stesso per il piano (al massimo 25 mesi) e per l'email. `in` accetta 30 valori: un intervallo libero più lungo si divide in più letture. Gli indici a campo singolo dovrebbero
bastare; se in implementazione ne serve uno composto, si pubblica a mano e lo si dice. Le regole Firestore non cambiano.

**Una lettura incompleta non dà mai una cifra di giudizio.** Le due letture formano un solo stato, che la pagina passa a tutti:

| Se la lettura in più è in corso o fallita | Cosa si vede |
| --- | --- |
| Totali, Movimenti, conti, barre | come sempre |
| Verdetto | quello generico |
| Mosaico | dove sono andati i soldi, senza tetto né budget; budget e quota annuali assenti |
| Andamento, variazione | la spesa reale, senza confronti |
| Piano dei budget | lo stato di lettura fallita che ha già |
| Email | non parte per quell'utente, e l'errore è nel log |

La chiave della lettura sta sotto `queryKeys.expenses.all`, che ogni scrittura di una spesa invalida già (creazione, modifica, eliminazione, «Annulla», «Non ancora»): così si
aggiornano insieme il mese vecchio e quello nuovo. Un test lo fissa. Le due risposte arrivano una alla volta: finché non ci sono tutte e due resta a schermo l'ultima coppia
coerente (`judgedPair.ts`), altrimenti una voce riportata a dicembre sparirebbe per un istante da entrambe. Aprendo la pagina
dai dati salvati sul dispositivo non c'è ancora una coppia certa: i totali si vedono subito, tetto e confronti quando hanno risposto tutte e due.

**Nel codice** (IM6). La regola sta in `judgedMonth.ts` (`isSetAside`, `splitMonthSpending`, `spendingMonthToStore`), la scelta in `ceilingChoice.ts`. Dettagli che il testo
sopra non diceva:

- «Il conto si muove il …» c'è solo se la voce ha un conto collegato. Una commissione aperta da sola non ha né la scelta né l'interruttore: una riga
  dice che segue la sua voce. La commissione di un **trasferimento** o di un'**entrata** tiene il suo «Fuori dal budget», perché quelle voci non pesano su nessun tetto; se una spesa
  accantonata diventa un trasferimento, la commissione perde l'accantonamento.
- Il mese premuto resta nel modulo finché la finestra è aperta: «So il giorno» riparte da oggi e non deve perderlo. Il salvataggio lo scrive solo se vale ancora.
- La variazione di un mese chiuso apre con «contando gli accantonati»; se ha tolto altro, «senza le spese già accantonate». La linea tratteggiata di Andamento si chiama
  «Con le spese già accantonate», o «Con tutte le spese» se i motivi sono due. Confermate dal proprietario il 2026-12-28 (D-IM37).
- La linea tratteggiata è la spesa vera: non comprende `P`. In un mese chiuso l'ultimo giorno dice «Speso» e, a parte, «Con gli accantonati».
- Una voce accantonata in precedenza si apre con «L'hai già accantonata», non «La accantoni adesso».
- I periodi personalizzati non hanno le note sugli accantonati.
- Email: il tetto diventa ambra dal 90% impegnato (speso + calendario + accantonati).

### 9.5 Piano

In quest'ordine, una PR ciascuna.

| Task | Contenuto | File principali |
| --- | --- | --- |
| **IM4** | § 9.2 | `recurringReminders.ts`, `useRecurringReminders.ts`, `recurringReminderService.ts`, `DaControllareTile.tsx`, `ExpenseDialog.tsx`, finestra nuova |
| **IM5** | §§ 9.1, 9.3 | nuovo `judgedMonth.ts`; `spendingTrend.ts`, `tracciamentoSummary.ts`, `cashflowNarrative.ts`, `AndamentoTile.tsx`, `CashflowKpiTrio.tsx`, `ExpenseTrackingTab.tsx` |
| **IM6a** | § 9.4: campo, scelta del tetto, lettura, tetto, mosaico, budget annuali, piano, email del budget | `types/expenses.ts`, `ExpenseDialog.tsx`, `expenseService.ts`, `trackingBudget.ts`, `budgetMosaic.ts`, `budgetUtils.ts`, `annualQuota.ts`, `budgetPlan.ts`, `weeklyBudgetEmailService.ts`, `expenseWindows.ts`, `useExpenses.ts`, `ExpenseTrackingTab.tsx`, `app/dashboard/cashflow/page.tsx`, `BudgetPlanDialog.tsx` |
| **IM6b** | § 9.4: Andamento, variazione, note, elenco, Movimenti | i file di IM5, `commitments.ts`, `TransactionFeed.tsx` |

IM6a e IM6b escono insieme: con la sola prima, Andamento conterebbe ad aprile quello che il tetto conta a dicembre.

```
IM4
Categoria: Critico
Motivo: «Non ancora» restituisce soldi a un conto e sposta una voce (editedRowSettlement, applyBalanceEffects, applyDebtRepaymentEdit).
Specifica: Claude | Critica: nessuna (nessun calcolo nuovo) | Codice: Claude | Review: Codex
Verifica: § 10.4; e2e sugli emulatori; sul Mac perf:budget, mobile:budget, sguardo a 1440/390

IM5
Categoria: Critico
Motivo: cambia media, scarto e variazione delle spese già a schermo (buildSpendingTrend, computePeriodDelta).
Specifica: Claude | Critica: Codex (fatta il 27/12) | Codice: Claude | Review: Codex
Verifica: § 10.5; e2e Tracciamento; sul Mac come IM4

IM6a, IM6b
Categoria: Critico e diffuso
Motivo: cambia «puoi spendere ancora», budget, piano ed email; ogni lettore del giudizio deve usare lo stesso mese.
Specifica: Claude | Critica: Codex (fatta il 27/12) | Codice: Claude | Review: Codex
Verifica: § 10.6; e2e di Tracciamento e del piano; sul Mac come IM4
```

### 9.6 Decisioni prese

Dal proprietario il 2026-12-27 alle 15:23, sulla pagina degli schizzi; D-IM34 da un suo commento sulla stessa pagina.

| ID | Decisione | Alternativa scartata e motivo |
| --- | --- | --- |
| D-IM22 | «Hai pagato?» solo per le spese registrate prima del loro giorno. | Per tutte: una domanda per ogni spesa segnata oggi. |
| D-IM23 | Il conto si muove il giorno previsto; «Non ancora» lo riporta com'era. | Fermo fino alla risposta: chi se ne dimentica ha un saldo sbagliato. |
| D-IM24 | «Non ancora» apre una finestra piccola: data, «Non so il giorno», «Non la pago più». | Tutta la finestra della spesa: più campi per cambiare una data. |
| D-IM25 | I confronti tra spese tolgono «Fuori dal budget» da ogni mese. | Solo dal mese a schermo, come nel primo schizzo: sembrerebbe sempre migliore del vero. |
| D-IM26 | Il risparmio non si ricalcola: lo spiega una nota. | «500 € senza il weekend», come nel primo schizzo: con un rimborso conta due volte gli stessi soldi. |
| D-IM27 | **A**: la cifra grande del risparmio è quella dei soldi usciti. | **B**: la spesa già contata a dicembre. Entrate − spese non darebbe più il risparmio accanto, e Storico direbbe un'altra cifra. |
| D-IM28 | Il mese è sempre quello in cui registri la spesa. | Assegnare a dicembre una spesa scritta a gennaio: cambia un mese chiuso. |
| D-IM29 | La differenza tra promesso e pagato resta nel mese di giudizio. | Nel mese del pagamento: due importi sulla stessa voce e, pagando meno, una spesa negativa. |
| D-IM30 | Cella propria nel mosaico; nel budget annuale dell'anno in cui è decisa. | Dentro la categoria: il rosso passerebbe da aprile a Regali di dicembre. |
| D-IM31 | In Andamento entra l'ultimo giorno del mese di giudizio. | Fuori da entrambi i mesi: sparirebbe da ogni media. |
| D-IM32 | Cambiano solo Tracciamento, piano dei budget ed email del budget. | Anche Analisi e Panoramica: non tornerebbero con Storico. |
| D-IM33 | Sulle spese future una scelta sola, «Su quale tetto pesa? Aprile · Dicembre · Nessuno». | Due interruttori, «Fuori dal budget» e «È una spesa di dicembre»: si escludono a vicenda e sembrano due modi di fare la stessa cosa. |
| D-IM34 | I soldi messi da parte per una spesa assegnata a un altro mese si chiamano «accantonati». Le frasi sotto Spese e Risparmio sono quelle di § 9.4 (approvate alle 17:28). | «Già promessi»: vale per ogni impegno della lista, anche per quelli che non pesano su dicembre. |
| D-IM35 | Scritte di IM5 (2026-12-27, sugli schizzi): sotto Spese «di cui 300 € fuori dal budget», poi «senza quelli, ↓ x% vs …»; il Risparmio non ha nota; la frase in alto dice «spese 1.800 € (di cui 300 € fuori dal budget); senza quelli, …». Sostituisce le didascalie di § 9.3; resta la regola di D-IM26 (mai un secondo risparmio). Le frasi di IM6 (D-IM34) si ricontrollano con IM6. | «senza 300 € fuori dal budget» dopo la percentuale: letta come 2.000 € più 300. «confronto su 1.700 €»: scartata. |
| D-IM36 | La review di IM6 si chiude (2026-12-28): le correzioni degli ultimi due rilievi di Codex (`2087838`: apertura dai dati salvati, commissione riaperta) restano coperte dai test e dalla CI, poi si passa al giro sul Mac (D-WF-27). | Un altro controllo di Codex sui due rilievi. |
| D-IM37 | Le scritte aggiunte oltre la specifica restano come sono (2026-12-28): «contando gli accantonati», «senza le spese già accantonate», «Con le spese già accantonate» o «Con tutte le spese», «Con gli accantonati», «L'hai già accantonata», la riga della commissione che segue la sua voce. | Cambiarne qualcuna prima del merge. |

**P1 · Doppia registrazione** (aperto). Chi registra una spesa nuova invece di aprire l'impegno la conta due volte. IM4 lo fa emergere il giorno previsto («Non la pago più» toglie
il doppione); l'avviso nella finestra della spesa resta da valutare dopo l'uso.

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

### 10.4 IM4, casi approvati il 2026-12-27

Conto a 2.000 €; Weekend −300 € registrato il 25/12/2026 per il 15/04/2027.

1. 14/04: sta in «Impegni da pagare», nessuna domanda. 15/04: esce dall'elenco e «Da controllare» chiede. Dopo la regolazione il conto è a **1.700 €**.
2. «Sì, pagato» → domanda chiusa, conto **1.700 €**. Se la risposta arriva prima della regolazione, il conto scende comunque quel giorno.
3. «Non ancora», 30/04, dopo la regolazione → conto **2.000 €**, voce di nuovo nell'elenco; il 30/04 richiede e il conto torna a **1.700 €**. Prima della
   regolazione: il conto non si muove mai due volte.
4. «Non ancora», «Non so il giorno», maggio–giugno → conto **2.000 €**, nessun conto sulla voce, aprile senza i 300 €.
5. «Non la pago più» → conto **2.000 €**; «Annulla» → **1.700 €** e la domanda c'è ancora.
6. Tocco, 320 €, salva → conto **1.680 €**, nessuna domanda.
7. Non chiedono: una spesa di oggi scritta oggi; una del 10 scritta il 12; un'entrata; un trasferimento; una commissione; una voce senza giorno.
8. Lisbona, senza giorno: il 12/06 «So il giorno», 12 giugno → nessuna domanda. Una voce già pagata e riportata nel futuro chiederà di nuovo.

### 10.5 IM5, casi approvati il 2026-12-27

Marzo: spese 1.500 €. Aprile: entrate 2.000 €, spese 1.800 € di cui 300 € fuori dal budget. Mesi chiusi: undici da 1.500 € e uno da 2.700 € di cui 1.200 € fuori dal budget.

1. Media: oggi il mese da 2.700 € è fuori scala e la media è 1.500 €. Con IM5 vale 1.500 € e rientra: media di 12 mesi, **1.500 €**.
2. Aprile chiuso: scarto 1.500 − 1.500 = **0**, «come un mese normale». Oggi +300 €.
3. Variazione su marzo: (1.500 − 1.500) / 1.500 = **0%**. Oggi +20%.
4. Maggio con 1.500 €, su aprile: **0%**. Oggi (1.500 − 1.800) / 1.800 = −16,7%.
5. Risparmio di aprile **200 €**, 10,0%; sotto Spese «di cui 300 € fuori dal budget» (D-IM35). Con in più un rimborso di 300 €: **500 €**, 21,7%.
6. Spese complessive 2.300 €, di cui 800 € fuori dal budget: risparmio **−300 €**, titolo e tono in rosso come oggi.
7. Senza voci fuori dal budget nella finestra ogni cifra e frase resta identica a oggi.
8. Marzo con 300 € tutti fuori dal budget, aprile con 1.500 € ordinari: marzo giudicato 0 €, nessuna percentuale (né infinito né +100%); marzo conserva i suoi 300 € e
   resta un mese esistente per Andamento.

### 10.6 IM6, casi approvati il 2026-12-27

Tetto 1.700 €. Dicembre 2026: entrate 3.500 €, spese 1.100 €. Regalo −100 € al 15/01/2027 e Weekend −300 € al 15/04/2027, entrambi categoria Regali e accantonati a dicembre. Aprile 2027: entrate 2.000 €, spese 1.800 € con il Weekend.

1. Dicembre: 1.700 − 1.100 − 400 = **200 €**. Spese 1.100 €, risparmio **2.400 €**, «di cui 400 € accantonati». La frase «Hai anche … da pagare» non c'è.
2. Aprile: 1.700 − 1.500 = **200 €**. Spese 1.800 €, risparmio **200 €**, «300 € erano già accantonati».
3. Con tetto a 1.450 €: 1.450 − 1.100 − 400 = −50 → «A dicembre il tetto è già tutto impegnato.», 50 € oltre.
4. Budget Regali di 100 € al mese, niente speso: a dicembre la sua cella non è in rosso; i 400 € stanno in «Accantonati». In alternativa, Regali da 400 € all'anno: usati **400** nel 2026, **0** nel 2027.
5. Piano 2027 da dicembre: le due voci non sono in `I` né in `G`; nessuna nota «già promessi». Da gennaio 2027, con 12 mesi di storico, i 400 € alzano `O` di 33,33 € al mese.
6. Andamento, un mese normale a 1.120 €: dicembre chiuso 1.100 + 400 = 1.500 → **+380 €**. Aprile: giudizio 1.500 €.
7. Il Weekend costa 330 €: `P` di dicembre **430 €**, resta **170 €**; aprile: spese **1.830 €**, risparmio **170 €**, «puoi spendere ancora» sempre **200 €**.
8. Weekend anticipato al 30/12/2026 → `spendingMonth` assente; dicembre: spese 1.400 €, `P` 100, resta **200 €**.
9. «Fuori dal budget» acceso sul Weekend → `spendingMonth` assente; dicembre 1.700 − 1.100 − 100 = **500 €**; aprile invariato.
10. Conti, Storico, Analisi e Panoramica identici con qualunque scelta del tetto.
11. «Aprile» → nessun campo; «Dicembre» → solo `spendingMonth`; «Nessuno» → solo `excludeFromBudget`. Passare da una all'altra cancella il campo di prima.
12. **Pagato, poi «Non ancora», senza giorno**: Weekend pagato il 15/04, poi «maggio–settembre». Conto **+300 €**. Dicembre: `P` 400, resta 200 €. Aprile: spese 1.500 €, risparmio
    **500 €**, resta 200 €. Settembre: 300 € di spese reali il 30/09, **0** sul suo tetto.
13. **Verso l'anno dopo**: novembre 2027, 600 € accantonati e previsti a febbraio 2028, senza storico né serie. Piano 2027: `R` = 0, `I` = `G` = **600**, previsione **600**, al mese **300**.
    A dicembre il piano 2028 ha `I` = `G` = 0. Pagata in anticipo a ottobre 2027 → `spendingMonth` assente, 600 € in `R` se letta a novembre.
14. **Niente doppio conteggio**: 15/12, tetto 1.700 €, `S` 1.100, `C` 100, `P` 300 → **200 €** in Tracciamento, nel mosaico e nell'email.
15. **Stima ad aprile**, a fine mese: tetto **1.500 €**, risparmio 2.000 − 1.800 = **200 €** (non 500).
16. **31 dicembre**: speso 1.100 €, `P` 400, novembre 1.500 € → confronto **−400 €**. Dal 1° gennaio dicembre vale 1.500 € → **0**.
17. **Storico cortissimo**: gennaio 2027, unica voce 300 € accantonata a dicembre e pagabile ad aprile → un mese di storico, `O` = **300 €** (non 0).
18. **`F` invariato**: piano 2027, nessuno storico, 900 € fuori dal budget a marzo → `F` = **900 €**.
19. **Fuori perimetro**: aprile con tetto 1.700 € e spese 1.800 € di cui 300 accantonati → l'email periodica dice ancora «oltre di 100 €»; i Centri di costo non cambiano.
20. **Lettura in più fallita** → verdetto generico, mosaico senza tetto, nessun confronto; totali e risparmio invariati.
