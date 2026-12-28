# Promemoria delle spese ricorrenti (dossier)

> Card Todoist «Cashflow · Promemoria delle spese ricorrenti» (Backlog → Spec pronta). Ricerca e schizzi nel thread
> «Progettare i promemoria delle spese ricorrenti» del 15 dicembre 2026; decisioni D-PR1–D-PR8 confermate dal
> proprietario il 2026-12-15 alle 23:05; D-PR9–D-PR17 confermate nel thread di specifica lo stesso giorno alle 23:21 (§ 8).
>
> **Riferimento visivo vincolante** (WORKFLOW.md regola 8): https://claude.ai/artifact/NynbrUFMG9hSnGzDRHjhSK, forma
> **B** (§ 3 della pagina), le righe di § 2 e i messaggi di § 4. Il generatore degli schizzi (`build.py`, `body.html`,
> dati inventati al 15 dicembre 2026) è nella cartella del progetto `promemoria-ricorrenze/lavoro/`, fuori dalla repo.
> Dove questo testo e uno schizzo sembrano dire due cose diverse vale il testo, e la differenza va segnalata al
> proprietario prima di implementarla.
>
> **Posizione nella roadmap**: dopo CF10 della revisione di Cashflow (doc/cashflow-revisione/README.md § 7) e
> **prima del giro Mac** di quella revisione, che misura una volta sola la pagina finale (D-PR9).

## 1. In breve

Una ricorrenza (Netflix, 6,99 € il 15 di ogni mese) è scritta oggi come dodici voci vere con la loro data; il giorno
dell'addebito la voce passa da sola tra le spese avvenute e il server muove il conto collegato. Nessuno chiede se
l'addebito sia arrivato davvero, e alla fine della serie l'app tace: a febbraio la voce semplicemente non c'è più.

Questa funzione aggiunge a Cashflow › Tracciamento un riquadro **«Da controllare»** sotto il verdetto, presente solo
quando c'è qualcosa a cui rispondere, con due tipi di riga:

- **«È arrivato l'addebito di Netflix?»** dal giorno della voce: «È arrivato» la segna come controllata, «Non è
  arrivato» elimina solo quella voce (con «Annulla»), il tocco sulla riga apre la voce per correggerne l'importo.
- **«Palestra finisce a gennaio: la rinnovi?»** dal giorno del penultimo addebito: «Rinnova per 12 mesi» allunga la
  stessa serie della sua durata, «Lascia finire» la lascia chiudere; il tocco apre la ricorrenza precompilata per un
  rinnovo con modifiche.

Niente cambia nei conti finché non si risponde (D-PR2): il riquadro chiede, non sospende.

## 2. Stato di partenza

Letto sul codice di `main` 5098fa5 (2026-12-15, dopo CF5).

- **Creazione di una serie** (`lib/services/expenseService.ts`): `writeExpenseRows` sceglie tra rate
  (`createInstallmentExpenses`), ricorrenza (`createRecurringExpenses`) e voce singola. Una ricorrenza è
  **materializzata**: una voce per occorrenza con `isRecurring: true`, `recurringFrequency` (`monthly` | `yearly`,
  assente = mensile, letta con `resolveRecurrenceFrequency`), `recurringDay` e un `recurringParentId` sintetico
  (`recurring-<ms>-<rand>`); **nessun documento padre**. Le date vengono da `buildRecurrenceDates`
  (`lib/utils/recurrenceDates.ts`, giorno tagliato all'ultimo del mese corto). Tetto `MAX_RECURRENCE_OCCURRENCES`
  (360 mesi, 40 anni); scrittura in `commitInBatches` sotto i 500. Una rata ha `isInstallment`,
  `installmentParentId` (`installment-…`), `installmentNumber`, `installmentTotal` e note
  «… (Installment i/n)» in inglese; può essere anche un'entrata (`type: 'income'`).
- **La serie non conosce la sua durata**: nessun campo dice «12 mesi». Il numero scelto nel dialogo
  (`recurringCount`) serve solo a generare le date; la lunghezza di una serie salvata non si modifica da una voce
  (`ExpenseDialog`, `recurringCount: 1` in modifica, interruttore «Ricorrenza» solo in creazione).
- **Il conto si muove alla data della voce** (`lib/utils/cashSettlement.ts`): con il percorso del dialogo
  (`createExpenseSettledOnDate`) ogni voce di una serie porta `linkedCashAssetId`; una voce futura è scritta
  `balancePending: true` e il server la regola il suo giorno (`settleDueBalances` in `lib/server/cashSettlement.ts`,
  chiamato in testa alla route dello snapshot: il cron delle 18 UTC e «Crea snapshot»). Una voce di `debt` legata a
  un prestito riduce il debito del capitale della rata (`debtPrincipalRepaid`). **Il giorno dell'addebito, fino alle
  19 italiane, la voce è quindi di solito ancora in sospeso**: un «Non è arrivato» prima della regolazione non ha
  niente da restituire, dopo sì.
- **Commissione**: ogni voce può avere la sua riga di commissione (`transferFeeExpenseId` ↔ `feeOfTransferId`,
  `lib/utils/expenseFee.ts`), che non è ricorrente e va via con la sua voce (`rowsDeletedWith`).
- **Eliminare una voce** (`ExpenseTrackingTab.deleteSingleExpense`): `deleteExpenseWithFee` (dal 27/12/2026)
  restituisce ciò che la voce e la sua commissione hanno applicato (conto e debito) e le elimina in una sola
  transazione sulle righe salvate, con `markExpenseMonthsChanged` (totali mensili). Una voce di una serie passa prima da `SeriesDeleteDialog`
  («solo questa o tutte?»). Nessun «Annulla» dopo un'eliminazione; il modello di «Annulla» nel messaggio è quello di
  `CostCenterDetail.applyPlan` (sonner, `action: { label: 'Annulla' }`).
- **Le regole di Firestore** (`firestore.rules`, `hasValidExpenseShape`): solo `amount` numero, `date` timestamp,
  `notes` stringa ≤ 5000. Campi nuovi passano senza toccare le regole.
- **Totali mensili** (`__tests__/expenseTotalsWriters.test.ts`): ogni file che scrive in `expenses` dichiara se chiama
  `markExpenseMonthsChanged`; chi scrive solo campi che non sono una dimensione della cella dichiara «no-call».
- **La finestra di Tracciamento** (`trackingWindow`, `lib/utils/expenseWindows.ts`): periodo + 12 mesi prima; un mese
  dell'anno in corso arriva al 31 dicembre (CF4). Non basta per sapere se una voce di dicembre è la penultima di una
  serie che finisce a gennaio dell'anno dopo: serve una finestra propria (§ 5.6).

## 3. Obiettivo e perimetro

**Obiettivo**: che nessun addebito previsto passi senza che l'utente l'abbia visto arrivare, e che nessuna ricorrenza
finisca senza che l'utente l'abbia deciso; ogni domanda si chiude con un tocco.

**Incluso**: il riquadro «Da controllare» in Cashflow › Tracciamento (1440, 768, tablet, 390); le risposte e i loro
effetti (voce segnata, voce eliminata con «Annulla», serie allungata, fine confermata); l'interruttore «Chiedimi se è
arrivato» nella finestra della voce (creazione di una ricorrenza o di un piano a rate, modifica di una loro voce); il
campo `recurringTerm` scritto da ogni nuova ricorrenza; il rinnovo con modifiche dalla finestra della voce.

**Escluso** (D-PR8): Panoramica, email (settimanale del budget, periodiche), assistente, PDF; le voci singole e quelle
importate da CSV; le entrate a rate (D-PR14); le righe di commissione; la fine di un piano a rate (D-PR4); le regole di
Firestore (nessun campo è vincolato); una collezione nuova; la modifica della durata di una serie esistente fuori dal
rinnovo.

## 4. Casi d'uso

Dati inventati, oggi = martedì 15 dicembre 2026 (i dati degli schizzi).

1. **Il giorno dell'addebito** — apro Cashflow: sotto il verdetto «Da controllare · 1 voce», «È arrivato l'addebito di
   Netflix? previsto oggi, 15 dic · Conto Fineco −6,99 €». Controllo la banca, tocco «È arrivato»: il riquadro sparisce.
2. **Un addebito di due giorni fa** — Spotify del 13 non ha avuto risposta: resta, «previsto il 13 dic», sotto Netflix.
3. **L'addebito non c'è** — tocco «Non è arrivato» su Netflix: la voce sparisce, il conto torna com'era se si era già
   mosso, il verdetto sale di 6,99 €; il messaggio «Netflix del 15 dicembre rimossa: puoi spendere 7 € in più.» offre
   «Annulla», che rimette la voce com'era.
4. **Importo diverso** — Netflix ora costa 7,99 €: tocco la riga, si apre la voce, correggo e salvo; la riga sparisce
   (salvare vale come risposta, D-PR13).
5. **Tre addebiti insieme** — al rientro da un viaggio ho Netflix, Spotify e Internet senza risposta: compare
   «Sono tutti arrivati», un tocco li segna tutti e tre.
6. **Il mutuo** — non voglio la domanda ogni mese per la rata del mutuo: apro una sua voce, spengo «Chiedimi se è
   arrivato», salvo: la serie intera non chiede più.
7. **Fine di una ricorrenza mensile** — dal 10 dicembre (penultimo addebito della Palestra) «Palestra finisce a
   gennaio: la rinnovi? ultimo addebito il 10 gennaio · 12 mesi, da febbraio 2026». «Rinnova per 12 mesi» aggiunge
   12 voci dal 10 febbraio 2027 al 10 gennaio 2028 nella stessa serie: «Palestra rinnovata: 12 addebiti da febbraio
   2027 a gennaio 2028.».
8. **Lascio finire** — tocco «Lascia finire»: la riga sparisce e non torna.
9. **Rinnovo con modifiche** — la palestra aumenta a 45 €: tocco la riga, si apre la finestra della voce in creazione
   con la ricorrenza precompilata dal 10 febbraio 2027, 12 mesi, 39 €; scrivo 45 e salvo: le voci nuove entrano nella
   stessa serie.
10. **Fine di una ricorrenza annuale** — l'assicurazione del 20 gennaio, quattro anni dal 2024: la domanda compare il
    21 dicembre 2026 (30 giorni prima dell'ultima), «Rinnova per 4 anni».
11. **Un account condiviso** — chi condivide l'account risponde come il proprietario; nella demo i pulsanti sono
    spenti.

## 5. Regole di calcolo

Giorni nel calendario italiano (`getItalyDateIso`); «oggi» = il giorno italiano di `now`; il giorno di una voce è
`getItalyDateIso(expense.date)`. Tutte le funzioni pure stanno in un modulo nuovo, `lib/utils/recurringReminders.ts`,
senza letture.

### 5.1 Campi nuovi su una voce (`types/expenses.ts`)

| Campo | Dove | Chi lo scrive | Significato |
|---|---|---|---|
| `debitCheck?: 'arrived' \| 'all' \| 'edited'` | voce di una serie | le risposte (§ 5.4) | come è stata data la risposta: «È arrivato», «Sono tutti arrivati», salvataggio dalla finestra |
| `debitCheckOn?: string` | idem | idem | il giorno italiano della risposta, `YYYY-MM-DD` |
| `debitCheckOff?: true` | **ogni** voce della serie | l'interruttore (§ 5.7), il rinnovo che lo copia | la serie non chiede «è arrivato?»; assente = chiede |
| `seriesEndConfirmedOn?: string` | l'ultima voce di una ricorrenza | «Lascia finire» | il giorno italiano della conferma |
| `recurringTerm?: number` | ogni voce di una ricorrenza scritta dopo il rilascio | `createRecurringExpenses`, il rinnovo | la durata della serie come l'ha scelta l'utente, in mesi (mensile) o anni (annuale) |

Stringhe e booleani, mai `Timestamp`: la cache persistita e i lettori che convertono solo `date`, `createdAt`,
`updatedAt` non vanno toccati. Nessun campo entra nei totali mensili (non è una dimensione della cella).

### 5.2 Quali voci chiedono «è arrivato?» (D-PR1, D-PR6, D-PR10, D-PR14)

`selectDebitChecks(rows, todayIso, fromIso)` restituisce le voci che soddisfano **tutte** le condizioni:

1. fa parte di una serie: `isRecurring && recurringParentId`, oppure `isInstallment && installmentParentId`;
2. è un addebito: `amount < 0` (le entrate a rate e i trasferimenti restano fuori; una riga di commissione non ha
   campi di serie ed è fuori per la regola 1);
3. il suo giorno è **≤ oggi** (D-PR1: mai prima);
4. il suo giorno è **≥ `fromIso`** = `DEBIT_CHECK_FROM` (`lib/constants/recurringReminders.ts`, il giorno del merge
   di PR3, D-PR10);
5. il suo giorno è **≥ il giorno italiano di `createdAt`**: una voce scritta quando la sua data era già passata
   (una serie inserita a posteriori) l'utente l'ha appena vista e non va chiesta;
6. `debitCheck` assente e `debitCheckOff` assente.

Ordine: dal giorno più recente al più vecchio; a pari giorno, per importo assoluto decrescente, poi per `id`.

Il passato è limitato dalla finestra (§ 5.6): una voce senza risposta da più di 12 mesi esce dal riquadro (D-PR15).

### 5.3 Quali ricorrenze chiedono «la rinnovi?» (D-PR4, D-PR11)

Si raggruppano per `recurringParentId` le voci di ricorrenza (`isRecurring`, solo addebiti) della finestra. Per ogni
serie, con `L` = la voce col giorno più tardo e `P` = quella subito prima (se c'è):

- **inizio**: serie mensile = il giorno di `P` (il penultimo addebito), senza `P` (serie di una voce) `giorno(L) − 30
  giorni`; serie annuale = `giorno(L) − 30 giorni`. (La prima stesura diceva «il più tardo tra `P` e `L − 30`», che per
  una serie mensile con un mese di 31 giorni dà il giorno dopo `P` e contraddice § 10.2: corretta in PR1.)
- la serie chiede se **inizio ≤ oggi ≤ giorno(L)**, `L.seriesEndConfirmedOn` è assente e la serie non ha voci dopo
  `L` (garantito dalla finestra, § 5.6).
- **durata** (`seriesTerm`) = `L.recurringTerm` se c'è; altrimenti la distanza dal primo all'ultimo addebito della
  serie **intera**, contata in mesi (mensile: `mesi tra primo e L + 1`) o anni (annuale: `anni tra primo e L + 1`).
  La serie intera si legge solo per le serie candidate senza `recurringTerm` (`getExpensesByRecurringParentId`, già
  usata dalle eliminazioni; di solito 0–2 letture). La cadenza è quella di `L` (`resolveRecurrenceFrequency`).

Il campo `recurringTerm` esiste perché la durata dopo un rinnovo non è più «dal primo all'ultimo»: la Palestra
rinnovata un anno va da febbraio 2026 a gennaio 2028, e senza il campo il secondo rinnovo direbbe «24 mesi».

Ordine: dopo tutte le righe «è arrivato?», per giorno di `L` crescente.

### 5.4 Le risposte (D-PR2, D-PR3, D-PR4, D-PR7, D-PR13)

| Risposta | Scrittura | Conti |
|---|---|---|
| «È arrivato» | `debitCheck: 'arrived'`, `debitCheckOn: oggi` sulla voce | niente |
| «Sono tutti arrivati» (con **3 o più** righe «è arrivato?», D-PR6) | `debitCheck: 'all'`, `debitCheckOn: oggi` su ogni voce mostrata, un batch | niente |
| Salvataggio della voce dalla finestra, **da qualunque punto aperta**, quando il giorno della voce è ≤ oggi e la voce chiederebbe (§ 5.2) | `debitCheck: 'edited'`, `debitCheckOn: oggi` nello stesso `updateDoc` del salvataggio | quelli della modifica, come oggi |
| «Non è arrivato» | elimina la voce e la sua commissione (`rowsDeletedWith`) come `deleteSingleExpense`, **senza** passare da `SeriesDeleteDialog` | `reverseAppliedBalances`: se la voce era già regolata il conto (e il debito di una rata di mutuo) tornano com'erano; se era ancora `balancePending` niente da restituire |
| «Annulla» dopo «Non è arrivato» (D-PR16) | riscrive gli **stessi documenti** con lo stesso `id` e gli stessi campi letti prima dell'eliminazione, tolti `balancePending`, `debtPrincipalRepaid`, `debtInterestPaid` e ricalcolato lo stato di regolazione come per una voce nuova con quella data (`settlementFieldsOf`): con la data ≤ oggi la voce è applicata subito e il client applica i suoi effetti come fa il dialogo (`applyBalanceEffects`, `applyDebtRepayments`); `markExpenseMonthsChanged` | il conto torna dov'era prima di «Non è arrivato»; il capitale di una rata di mutuo è ricalcolato sul debito di adesso (al centesimo uguale, salvo un'altra rata regolata nel frattempo) |
| «Rinnova per N mesi/anni» | `renewRecurringSeries` (§ 5.5) | nessuno oggi: le voci nuove sono tutte future e `balancePending` |
| «Lascia finire» | `seriesEndConfirmedOn: oggi` su `L` | niente |
| Rinnovo con modifiche | la finestra della voce in creazione, precompilata (§ 5.5), che scrive nella stessa serie | come ogni serie nuova |

Il messaggio dopo «Non è arrivato» dice la voce, il giorno e, nel mese in corso con un tetto, di quanto sale il «puoi
spendere ancora» arrotondato all'euro: «Netflix del 15 dicembre rimossa: puoi spendere 7 € in più.»; senza tetto o
con la voce «fuori dal budget», «Netflix del 15 dicembre rimossa.». Resta 8 secondi; «Annulla» vale finché il
messaggio è visibile.

Le scritture di risposta (le prime tre righe, «Lascia finire», l'interruttore) non chiamano
`markExpenseMonthsChanged` e non invalidano la Panoramica: non cambiano una cifra. Invalidano la chiave delle spese
dell'account (`queryKeys.expenses.all`), così finestra e riquadro si rileggono.

### 5.5 Il rinnovo (D-PR4, D-PR11, D-PR12)

`buildRenewal(series, term)` (pura) da `L`:

- date: `buildRecurrenceDates({ start: L + un periodo, frequency, count: term, dayOfMonth: L.recurringDay ?? giorno(L) })`,
  dove «L + un periodo» è il primo giorno del mese dopo `L` (mensile) o dello stesso mese l'anno dopo (annuale);
- ogni voce copia da **`L`**: `type`, `categoryId`/`categoryName`, `subCategoryId`/`subCategoryName`, importo,
  `currency`, `notes`, `link`, `linkedCashAssetId`, `debtAssetId`, `costCenterId`/`costCenterName`,
  `personalMemberId`, `excludeFromBudget`, `debitCheckOff`, la commissione (l'importo della riga di commissione di
  `L`, se c'è, con la sua categoria e nota); `isRecurring: true`, `recurringFrequency`, `recurringDay`,
  **`recurringParentId` della serie**, `recurringTerm: term`;
- non copia: `isDebtPayoff`, `debitCheck*`, `seriesEndConfirmedOn`, `importBatchId`, campi di regolazione.

Scrittura: `renewRecurringSeries(userId, series, now)` in `expenseService.ts` riusa `createRecurringExpenses` con un
parametro `parentId` (oggi sintetico, qui quello della serie) e `settleNow`, quindi i batch sotto i 500 e
`markExpenseMonthsChanged` sui mesi nuovi. `term` non supera `MAX_RECURRENCE_OCCURRENCES[frequency]`; se la serie
salvata dicesse di più (impossibile dal dialogo), il rinnovo si ferma al tetto.

**Rinnovo con modifiche**: il tocco sulla riga apre `ExpenseDialog` in creazione con una prop nuova
`renewalOf: { seriesId, values }`: tipo, categoria, importo, conto, note, commissione di `L`; `date` = la prima data
del rinnovo; `isRecurring: true`, `recurringFrequency`, `recurringDay`, `recurringCount: term`. Il titolo della
finestra è «Rinnova la ricorrenza»; al salvataggio `createExpenseSettledOnDate` riceve `parentId: seriesId` e scrive
`recurringTerm` = il numero scelto. Le rate e la voce singola non sono offerte (interruttore «Rate» spento).

**Messaggio** dopo «Rinnova»: «Palestra rinnovata: 12 addebiti da febbraio 2027 a gennaio 2028.»; annuale «Assicurazione
rinnovata: 4 addebiti da gennaio 2028 a gennaio 2031.». Nessun «Annulla» (si elimina dalla voce: «Elimina tutta la
serie» prende anche le voci nuove).

### 5.6 La finestra dei promemoria

`reminderWindow(now)` in `lib/utils/expenseWindows.ts` (la sola fonte delle finestre):

- **da** = il più tardo tra `DEBIT_CHECK_FROM` e il primo giorno del mese di 12 mesi fa;
- **a** = l'ultimo istante del mese di oggi + 13 mesi.

Copre: le voci da controllare degli ultimi 12 mesi; per una serie mensile, la penultima (oggi) e l'ultima (fra un mese);
per una annuale, l'ultima (fra al più 30 giorni) e l'eventuale voce successiva (fra al più 13 mesi), così l'assenza di
voci dopo `L` nella finestra prova che `L` è l'ultima. Letta con `useExpensesInRange(ownerId, reminderWindow(now))`
nella pagina Cashflow; nei primi mesi si sovrappone quasi tutta alla finestra di Tracciamento (stessa collezione,
chiave diversa). Costo in letture: le voci future delle serie fino a 13 mesi; da misurare al giro Mac (§ 7).

### 5.7 L'interruttore «Chiedimi se è arrivato» (D-PR6)

- **Creazione**: dentro il blocco «Ricorrenza» e dentro il blocco «Rate» di `ExpenseDialog`, sotto i loro campi, un
  `Switch` «Chiedimi se è arrivato» con la riga «Il giorno di ogni addebito Cashflow ti chiede di controllarlo.»;
  acceso di serie. Spento, ogni voce nasce con `debitCheckOff: true`.
- **Modifica di una voce di una serie** (ricorrenza o rata, addebito): lo stesso interruttore nel corpo, con la riga
  «Vale per tutta la serie.»; il valore iniziale è `!expense.debitCheckOff`. Se cambia, al salvataggio un batch scrive
  (o toglie) `debitCheckOff` su **ogni** voce della serie (`getSeriesOf`), oltre alla modifica della voce. Spegnerlo
  non conta come risposta (§ 5.4).
- Lo schizzo della riga nel dialogo si mostra al proprietario all'inizio di PR2 (punto aperto P1).

### 5.8 Il riquadro: righe, lettura e cifre

`buildReminderTile(checks, ends, accounts, todayIso)` (pura) restituisce le righe e la lettura; nessuna cifra nuova.

- **Riga «è arrivato?»**: icona della categoria su quadratino neutro (come il feed di CF8), titolo, seconda riga,
  importo con i centesimi piccoli a destra, due pulsanti contornati.
  - titolo: «È arrivato l'addebito di {nome}?»; per una rata «È arrivata la rata di {nome}?»;
  - nome: `rowTitle(expense)` (le note o la categoria); per una rata le note senza il suffisso « (Installment i/n)» e,
    se restano vuote, la categoria;
  - seconda riga a 1440: «previsto oggi, 15 dic · Conto Fineco», «previsto ieri, 14 dic», «previsto il 13 dic»; con
    un anno diverso da oggi «previsto il 13 dic 2025»; per una rata «rata 3 di 6 · previsto il 13 dic»; il conto solo
    se la voce ne ha uno; a 390 senza il conto.
  - pulsanti «È arrivato» · «Non è arrivato».
- **Riga «la rinnovi?»**: titolo «{nome} finisce a {mese di L}: la rinnovi?» (con l'anno se diverso da quello di oggi
  e non il gennaio successivo: «finisce a marzo 2028»); seconda riga «ultimo addebito il 10 gennaio · 12 mesi, da
  febbraio 2026» (la durata `term`, «da» il mese della prima voce della serie quando è nota; con `recurringTerm` e
  senza lettura della serie intera, solo «12 mesi»); a 390 solo «ultimo addebito il 10 gennaio»; pulsanti «Rinnova per
  12 mesi» (annuale «Rinnova per 4 anni», singolare «per 1 mese»/«per 1 anno») · «Lascia finire».
- **Testa**: occhiello «Da controllare» con l'icona campanella, a destra «N voci» (N = tutte le righe).
- **Lettura** (una frase per tipo, unite): «L'addebito previsto di oggi è passato: controlla che sia arrivato.» /
  «Due addebiti previsti sono passati: controlla che siano arrivati.» (numero in lettere fino a dieci, poi in cifre);
  «Una ricorrenza finisce il mese prossimo.» / «Due ricorrenze finiscono entro il mese prossimo.» (mese prossimo =
  mese di `L` successivo a quello di oggi; nello stesso mese «finisce questo mese»).
- **«Sono tutti arrivati»**: con 3 o più righe «è arrivato?», un pulsante contornato in fondo alle righe «è
  arrivato?», a sinistra.
- **Tocco sulla riga** (fuori dai pulsanti): «è arrivato?» apre `ExpenseDialog` sulla voce; «la rinnovi?» apre il
  rinnovo con modifiche (§ 5.5). La riga è un `button` con nome accessibile = titolo + seconda riga; i pulsanti hanno
  nomi completi («È arrivato l'addebito di Netflix del 15 dicembre», «Non è arrivato: elimina Netflix del 15
  dicembre»).
- **Dopo una risposta** la riga si chiude come una riga eliminata (`useArmedDelete`/`data-row`, AN3); l'ultima risposta
  toglie il riquadro.
- **Quando c'è**: solo se il periodo di Tracciamento contiene oggi (D-PR12: il mese in corso, «Da inizio anno», l'anno
  in corso, un intervallo che arriva a oggi) e c'è almeno una riga; mai nello stato di caricamento, mai con la
  lettura della finestra fallita (in quel caso nessun riquadro e un `console.error`, la pagina resta quella di
  Tracciamento). Mai nella demo come pulsanti attivi: i pulsanti sono `disabled` con il titolo «Non disponibile nella
  demo» (`useDemoMode`).

## 6. Interfaccia

### 6.1 Dove sta (D-PR5)

Nel DOM subito dopo `PageVerdict` e prima del riquadro principale, in Cashflow › Tracciamento.

- **1440**: a tutta larghezza dentro il box del verdetto, sotto di esso e prima della griglia di CF10 (implementato così in PR3: un figlio del box del verdetto, non una riga della griglia, così a ogni larghezza e nello stage orizzontale segue il verdetto). Righe a una linea: icona, titolo e seconda riga, importo, pulsanti a destra (`h-8`, 12px).
- **390**: tra il verdetto (con la striscia) e l'Andamento aperto; **non** è una riga chiusa di «Il resto della
  pagina» e non ha `collapse`. Righe a due linee con i pulsanti sotto, a tutta larghezza, in due colonne, alti 44px.
- **768 e tablet orizzontale**: a tutta larghezza sopra le due colonne; nello stage orizzontale, nella colonna di
  sinistra tra il verdetto e il riquadro principale (`tabletComposition.ts`).
- È un'eccezione dichiarata alla First-Screen Rule: un secondo riquadro aperto prima di THE tile, presente solo con
  qualcosa a cui rispondere. DESIGN.md → Small-Screen Composition riceve una riga che la nomina (PR3); la fixture di
  `mobile:census`/`mobile:budget` non ha voci da controllare, così la misura resta quella di CF10.

### 6.2 Colori e pulsanti (D-PR7)

Tono neutro: sfondo e bordo del riquadro come ogni `Tile`, campanella e testi `muted-foreground`, nessun ambra, nessun
rosso. Due pulsanti contornati per riga (`rounded-full border bg-card`; il secondo col testo `muted-foreground`),
nessun pulsante pieno (il solo pulsante pieno della pagina resta dov'è). Importi col segno «−» e i centesimi piccoli
come il feed di CF8.

### 6.3 Parole

Tutte le frasi di § 5.4, § 5.5 e § 5.8 sono le sole del riquadro; le liste di prova sono nei criteri (§ 10). La
finestra della voce aggiunge solo l'interruttore e le sue due righe (§ 5.7) e il titolo «Rinnova la ricorrenza».

## 7. Piano

Tre task in quest'ordine, **una PR per task**, impl su Sonnet 5.5 salvo diversa indicazione sulla card, **dopo CF10 e
prima del giro Mac della revisione di Cashflow** (D-PR9), che misura anche queste. Ogni PR elenca nella descrizione
cosa lascia a quel giro.

| Task | Contenuto | Decisioni | File principali |
|---|---|---|---|
| **PR1** · Regole e campi | § 5.1–5.3, § 5.5 (la parte pura), § 5.6: i campi in `types/expenses.ts`; `lib/utils/recurringReminders.ts` (`selectDebitChecks`, `selectSeriesEnds`, `seriesTerm`, `buildRenewal`, `describeReminder*` per le frasi di § 5.8); `lib/constants/recurringReminders.ts` (`DEBIT_CHECK_FROM`, valore provvisorio da fissare in PR3); `reminderWindow`; `createRecurringExpenses` scrive `recurringTerm`. Nessun cambio visivo. | D-PR1, D-PR4, D-PR6, D-PR10, D-PR11, D-PR14, D-PR15 | `types/expenses.ts`, nuovi `lib/utils/recurringReminders.ts` e `lib/constants/recurringReminders.ts`, `expenseWindows.ts`, `expenseService.ts` |
| **PR2** · Scritture e finestra della voce | § 5.4, § 5.5, § 5.7: nuovo `lib/services/recurringReminderService.ts` (`markDebitChecked`, `confirmSeriesEnd`, `setSeriesDebitCheck`: solo campi di risposta, «no-call» in `expenseTotalsWriters.test.ts`); in `expenseService.ts` `renewRecurringSeries`, il `parentId` di `createRecurringExpenses`, `restoreExpenseRows` per «Annulla»; `ExpenseDialog`: l'interruttore in creazione e in modifica, `renewalOf`, il salvataggio che risponde (`debitCheck: 'edited'`). Schizzo della riga dell'interruttore al proprietario prima di scriverla (P1). | D-PR2, D-PR3, D-PR4, D-PR6, D-PR7, D-PR11, D-PR13, D-PR16, D-PR17 | `recurringReminderService.ts`, `expenseService.ts`, `ExpenseDialog.tsx`, `__tests__/expenseTotalsWriters.test.ts` |
| **PR3** · Il riquadro «Da controllare» | § 5.8, § 6: `components/cashflow/tiles/DaControllareTile.tsx`, `useRecurringReminders` (finestra, serie candidate, demo), la posizione a 1440/390/768/tablet, i messaggi con «Annulla», la riga in DESIGN.md, la guida `doc/guide/cashflow-tracciamento.md` (§ Da controllare) e una riga in CLAUDE.md; `DEBIT_CHECK_FROM` fissato al giorno della PR; spec e2e sugli emulatori (§ 10.5); render a 1440 e 390 nel cloud prima di chiedere il via. | D-PR5, D-PR7, D-PR8, D-PR12 | `ExpenseTrackingTab.tsx`, `tabletComposition.ts`, `app/dashboard/cashflow/page.tsx`, `e2e/cashflow.promemoria.spec.ts` (+ `.mobile.spec.ts`), seed |

PR1 va per prima perché tutte le regole sono pure e si provano con i valori di § 10 senza la pagina; PR2 dà al riquadro
le sue scritture già provate; PR3 è la sola che cambia l'aspetto e arriva quando la pagina di CF10 esiste.

## 8. Decisioni

D-PR1–D-PR8 confermate dal proprietario il 2026-12-15 alle 23:05 sugli schizzi NynbrUFMG9hSnGzDRHjhSK (risposte
«1 B · 2 A · 3 A · 4 neutro · 5 il tocco · 6 solo cashflow · 7 dal giorno del rilascio in poi»). D-PR9–D-PR17 proposte
dal thread di specifica e confermate dal proprietario il 2026-12-15 alle 23:21 («ok»).

| ID | Decisione | Alternative scartate · motivo |
|---|---|---|
| D-PR1 | Il promemoria «È arrivato l'addebito?» compare dal giorno della voce, mai prima. Fino ad allora la voce resta in «Da qui a fine mese» (D-CF13). | Qualche giorno prima: l'addebito non può ancora esserci. |
| D-PR2 | Una voce senza risposta conta già come spesa e muove il conto collegato nel suo giorno, come oggi (la R = tetto − speso − calendario non cambia). | Tenerla «in sospeso» fino alla conferma: R resta uguale, ma bisognerebbe fermare anche il movimento del conto. |
| D-PR3 | «Non è arrivato» elimina solo quella voce (il conto torna com'era) e mostra un messaggio con «Annulla». La serie continua. «È arrivato» segna sulla voce che è stata controllata. | Eliminare tutta la serie: saltare un addebito non vuol dire che l'abbonamento è chiuso. |
| D-PR4 | Il promemoria di fine compare il giorno del penultimo addebito (per le serie annuali, 30 giorni prima dell'ultimo). «Rinnova per N mesi» aggiunge la stessa durata nella STESSA serie (`recurringParentId`), con stesso giorno, importo, categoria, conto e commissione. «Lascia finire» segna l'ultima voce. Senza risposta il promemoria sparisce dopo l'ultimo addebito. Le rate non hanno il promemoria di fine. | Creare una serie nuova: «Elimina tutta la serie» non cancellerebbe le voci del rinnovo. |
| D-PR5 | Forma B: un riquadro «Da controllare» sotto il verdetto di Cashflow › Tracciamento, a 1440 e a 390, presente solo quando c'è qualcosa da controllare. | A, gruppo in cima a Movimenti: a 1440 sotto la piega, a 390 in una riga chiusa. C, finestra all'apertura: interrompe. |
| D-PR6 | Il controllo vale per ogni ricorrenza e per le rate, con un interruttore «Chiedimi se è arrivato» nella finestra della voce per spegnerlo su una serie. Il promemoria resta finché non rispondi; con più di due voci compare «Sono tutti arrivati». Chiede solo delle voci dal giorno del rilascio in poi. | Solo le serie accese a mano; senza le rate; sparire dopo 7 giorni o a fine mese; chiedere anche delle voci passate. |
| D-PR7 | Tono neutro, due pulsanti contornati per riga (nessun pulsante pieno). Il tocco sulla riga apre la voce per correggere l'importo, che vale come risposta, oppure per rinnovare con modifiche (ricorrenza precompilata dal mese dopo l'ultimo addebito). | Ambra, che resta per «rischi di sforare»; un terzo pulsante esplicito. |
| D-PR8 | Solo in Cashflow: niente email e niente Panoramica, per ora. | Una riga nell'email settimanale del budget, un segno nella Panoramica: si aggiungono più avanti se servono. |
| D-PR9 | Si sviluppa dopo CF10 e prima del giro Mac della revisione di Cashflow, con un dossier a sé; il giro Mac unico misura anche il riquadro. | Dentro CF8: mescola una rifinitura con un comportamento nuovo. Dopo il giro Mac: un secondo giro di misure solo per questo. Subito, in parallelo a CF6–CF10: stessa area di codice (`ExpenseTrackingTab`, `ExpenseDialog`) di due thread insieme. |
| D-PR10 | «Dal giorno del rilascio» = una costante `DEBIT_CHECK_FROM`, il giorno del merge di PR3; in più, una voce scritta quando la sua data era già passata non chiede mai. | Un campo per account scritto alla prima apertura: una scrittura a ogni prima lettura e un caso in più. Solo la regola di `createdAt`: chiederebbe dei mesi di Netflix passati di una serie creata a marzo. |
| D-PR11 | La durata del rinnovo è un campo `recurringTerm` scritto da ogni nuova ricorrenza e dal rinnovo; per le serie di prima, dal primo all'ultimo addebito. | Sempre dal primo all'ultimo: dopo un rinnovo la durata raddoppia («Rinnova per 24 mesi»). Il numero di voci: «Non è arrivato» lo accorcia. |
| D-PR12 | Il riquadro c'è quando il periodo scelto contiene oggi (mese in corso, da inizio anno, anno in corso, un intervallo fino a oggi). | In ogni periodo: guardando novembre 2025 chiederebbe di oggi. Solo nel mese in corso: sparirebbe passando a «Da inizio anno». |
| D-PR13 | Salvare la voce dalla sua finestra, da qualunque punto la si apra, dopo il suo giorno, vale come risposta. | Solo dalla riga del riquadro: chi corregge Netflix dal feed si ritrova la domanda su una voce appena guardata. |
| D-PR14 | Si chiede solo degli addebiti: le entrate a rate e le righe di commissione no; la commissione va e torna con la sua voce. | Chiedere anche delle entrate («è arrivato l'accredito?»): nessuna ricorrenza è un'entrata, e le entrate a rate sono rarissime. |
| D-PR15 | Il promemoria resta finché non rispondi, al massimo 12 mesi: la finestra dei promemoria guarda 12 mesi indietro. | Senza limite: la finestra crescerebbe senza fine dal giorno del rilascio. |
| D-PR16 | «Annulla» rimette gli stessi documenti con lo stesso id, come una voce passata salvata ora: conto e debito riapplicati dal client. | Ritardare l'eliminazione finché il messaggio è visibile: chiudendo la scheda la voce non si eliminerebbe mai. Riscriverla `balancePending` e lasciarla al server: il conto resterebbe sbagliato fino alle 19. |
| D-PR17 | Il rinnovo copia i campi dell'ultima voce (importo, conto, commissione, note, centro di costo, intestatario, «fuori dal budget», interruttore). | La prima voce: un aumento già corretto sull'ultima si perderebbe. |

## 9. Punti aperti

- **P1 · La riga dell'interruttore nel dialogo**: posizione e parole di § 5.7 senza schizzo; a inizio PR2 uno schizzo
  «oggi / proposta» del dialogo in creazione (Ricorrenza, Rate) e in modifica, al proprietario prima di scriverla.
- **P2 · Il riquadro sulla fixture del census**: verificare in PR3 che `scripts/seedCensusE2E.mts` non generi righe da
  controllare (le sue serie sono scritte con `createdAt` di oggi? se sì la regola 5 di § 5.2 le esclude); altrimenti
  la fixture le segna risposte.
- **P3 · Letture**: la finestra dei promemoria aggiunge le voci future fino a 13 mesi; misurare al giro Mac le letture a
  freddo di Cashflow e, se pesa, restringere la parte futura alle sole voci di serie (`isRecurring == true`, indice
  composto da pubblicare a mano).

## 10. Criteri di accettazione

Cifre inventate e tonde (WORKFLOW.md regola 7). Oggi = 2026-12-15 (italiano), `fromIso` = 2026-12-01 nei test di
`selectDebitChecks` (il valore vero di `DEBIT_CHECK_FROM` non entra nei test). Le serie mensili sono create il
2026-03-01 salvo indicazione.

### 10.1 Chi chiede «è arrivato?» (PR1) — test di `recurringReminders`

| Voce | Atteso | Perché |
|---|---|---|
| Netflix, ricorrenza, 15/12, −6,99 | **chiede** | regole 1–6 |
| Spotify, ricorrenza, 13/12, −11,99 | **chiede** | idem |
| Internet, ricorrenza, 20/12, −29,90 | no | giorno > oggi (regola 3) |
| Palestra, ricorrenza, 10/12, `debitCheck: 'arrived'` | no | già risposta |
| Mutuo, ricorrenza `debt`, 05/12, `debitCheckOff: true` | no | serie spenta |
| Luce, voce singola, 01/12 | no | non è una serie |
| Netflix, ricorrenza, 15/11 | no | prima di `fromIso` |
| Abbonamento creato il 14/12 con prima voce il 01/12 | no | giorno < giorno di `createdAt` (regola 5) |
| Klarna rata 2 di 3, 12/12, −50,00, note «Divano (Installment 2/3)» | **chiede**, titolo «È arrivata la rata di Divano?», seconda riga «rata 2 di 3 · previsto il 12 dic» | rata |
| Rimborso a rate, `income`, 10/12, +100,00 | no | non è un addebito |
| Commissione di Netflix, 15/12, −1,00 | no | nessun campo di serie |

Ordine atteso: Netflix (15), Spotify (13), Klarna (12). «Sono tutti arrivati» presente (3 righe); con le sole Netflix e
Spotify assente.

### 10.2 Chi chiede «la rinnovi?» (PR1) — test di `recurringReminders`

- **Palestra mensile**, 12 voci dal 10/02/2026 al 10/01/2027, senza `recurringTerm`: inizio = 10/12/2026 (penultima);
  chiede il 10/12/2026, il 15/12/2026 e il 10/01/2027; non il 09/12/2026 né l'11/01/2027. `seriesTerm` = 12 (da
  febbraio 2026 a gennaio 2027: 11 mesi di distanza + 1). Titolo «Palestra finisce a gennaio: la rinnovi?», seconda
  riga «ultimo addebito il 10 gennaio · 12 mesi, da febbraio 2026», pulsante «Rinnova per 12 mesi».
- **Con «Lascia finire»** (`seriesEndConfirmedOn: '2026-12-15'` sull'ultima): non chiede più.
- **Assicurazione annuale**, voci il 20/01 del 2024, 2025, 2026, 2027: inizio = max(20/01/2026, 20/01/2027 − 30 giorni)
  = **21/12/2026** (gennaio dà 20 giorni, i 10 restanti portano al 21 dicembre); chiede il 21/12/2026, non il
  20/12/2026. `seriesTerm` = 4 anni, pulsante «Rinnova per 4 anni».
- **Serie con voce mancante**: Palestra senza la voce del 10/06/2026 (eliminata con «Non è arrivato») → `seriesTerm`
  resta 12 (distanza, non conteggio).
- **Dopo un rinnovo**: voci dal 10/02/2026 al 10/01/2028, quelle dal 10/02/2027 con `recurringTerm: 12` → il
  10/12/2027 chiede «Rinnova per 12 mesi», **non** 24.
- **Serie di una voce mensile** il 10/01/2027: inizio = 11/12/2026 (10/01 − 30 giorni).
- **Serie con voci dopo la finestra**: se una voce esiste dopo `L`, la serie non chiede (test con due voci a 13 mesi di
  distanza per una serie annuale).

### 10.3 Il rinnovo (PR1, PR2)

- Palestra, `L` = 10/01/2027, −39,00, `recurringDay` 10, `term` 12 → 12 date: 10/02/2027, 10/03/2027 … 10/01/2028;
  ogni voce −39,00, stesso `recurringParentId`, `recurringTerm: 12`, `balancePending: true` se ha un conto.
- Giorno 31, `L` = 31/03/2027, `term` 3 → 30/04/2027, 31/05/2027, 30/06/2027.
- Annuale, `L` = 20/01/2027, `term` 4 → 20/01/2028, 20/01/2029, 20/01/2030, 20/01/2031.
- `L` con importo corretto a −45,00 e la prima voce a −39,00 → le voci nuove a −45,00 (D-PR17).
- `L` con commissione −1,00 → ogni voce nuova con la sua commissione −1,00.
- Messaggio: «Palestra rinnovata: 12 addebiti da febbraio 2027 a gennaio 2028.»; annuale «Assicurazione rinnovata: 4
  addebiti da gennaio 2028 a gennaio 2031.».
- Dopo il rinnovo «Elimina tutta la serie» su una voce qualunque elimina 24 voci (emulatore, PR2).

### 10.4 Le risposte e i conti (PR2, emulatore)

Conto Fineco 2.000,00 €, tetto 1.900 €, speso 1.200,00 €, in calendario 100,00 € → «puoi spendere ancora» 600,00 €.

- Netflix −6,99 il 15/12 **già regolata** (conto 2.000,00 dopo l'addebito): «Non è arrivato» → voce e commissione
  eliminate, conto **2.006,99**, R **606,99** (messaggio «… puoi spendere 7 € in più.»). «Annulla» → voce con lo stesso
  id, conto **2.000,00**, R 600,00.
- Netflix **ancora in sospeso** (`balancePending: true`, conto 2.006,99 prima dell'addebito): «Non è arrivato» → conto
  2.006,99 invariato; «Annulla» → voce col suo id, applicata (data ≤ oggi), conto 2.000,00.
- Rata di mutuo −1.000,00 regolata con `debtPrincipalRepaid` 700,00 su un prestito con 100.000,00 di debito residuo
  (99.300,00 dopo la rata): «Non è arrivato» → debito 100.000,00; «Annulla» → debito 99.300,00 (stesso debito di
  partenza, stesso capitale).
- «È arrivato» → `debitCheck: 'arrived'`, `debitCheckOn: '2026-12-15'`; nessun movimento di conto; nessuna chiamata a
  `markExpenseMonthsChanged` (spia nel test).
- Salvataggio di Netflix a −7,99 dalla finestra il 15/12 → `debitCheck: 'edited'`, conto mosso di −1,00 come oggi.
- Spegnere l'interruttore su una voce della serie Mutuo (360 voci) → `debitCheckOff: true` su tutte le 360, in batch
  sotto i 500; riaccenderlo lo toglie da tutte.
- Un membro dell'account condiviso risponde e la scrittura passa le regole (`npm run test:rules`, un caso nuovo:
  update con i soli campi di risposta).

### 10.5 Il riquadro (PR3)

- **Vitest** su `buildReminderTile`: le frasi di § 5.8 per 1, 2, 11 righe «è arrivato?» e 0, 1, 2 «la rinnovi?»;
  «previsto oggi, 15 dic», «previsto ieri, 14 dic», «previsto il 13 dic», «previsto il 13 dic 2025».
- **E2E sugli emulatori** (`e2e/cashflow.promemoria.spec.ts`, seed relativo a oggi con `createdAt` nel passato): il
  riquadro c'è col mese in corso e non con il mese scorso; «È arrivato» toglie la riga e scrive il campo (lettura dal
  database, non dall'aspetto); «Non è arrivato» elimina la voce e «Annulla» la rimette con lo stesso id; «Rinnova»
  scrive N voci nella stessa serie; nessun riquadro con zero righe; nella demo i pulsanti sono spenti.
- **390** (`.mobile.spec.ts`): il riquadro sta tra la striscia e l'Andamento, non è tra le righe chiuse, i pulsanti
  sono alti ≥ 44px.
- **Render** nel cloud a 1440 e 390 nella cartella del progetto `promemoria-ricorrenze/pr3/`, confrontati con lo schizzo
  B prima di chiedere il via.
- **Giro Mac** (con quello della revisione di Cashflow): `perf:build` + `perf:budget` della pagina Cashflow,
  `mobile:census` + `mobile:budget` invariati, letture a freddo (P3), giudizio visivo nei due temi.
