# Virgola negli importi

```
Categoria: Critico e diffuso
Motivo: un campo può salvare una cifra diversa da quella scritta (§ 2.1) in patrimonio, operazioni, spese,
        dividendi, allocazione e FIRE. 109 campi `type="number"` in 36 componenti e 9 letture diverse (§ 2.2).
Specifica: Claude | Critica: Codex, due giri | Codice: Claude | Review: Codex (sessione nuova); VI3a–VI3c: Claude, thread nuovo (D-VI10)
Verifica: casi a mano (§ 6), Vitest, e2e nelle due lingue del browser, prova su iPhone.
```

Scritta il 23/12/2026 su `1672f51c` (PR #350 unita). Card Todoist `6j9PRvJJFw4pQ8xJ`. Schizzo oggi/proposta con un
campo da provare: <https://claude.ai/artifact/K4HZMv9N5a4HPvrGRmvmhE>.

**Stato**: D-VI1–9 confermate da Giorgio il 23/12. Prima critica di Codex il 23/12 su `cd9d73d1`: approvabile con
correzioni, recepite qui (§ 11). Giorgio ha rinunciato alla seconda verifica di Codex (23/12): la
specifica vale dal merge della PR #359, e VI1 parte dopo. La review di Codex sul codice resta per
VI1 e VI2 (fatte); per VI3a–VI3c vale D-VI10.

## 1. Obiettivo e perimetro (AFU)

Sul telefono il tastierino offre la sola virgola e il campo accetta il solo punto. Chi scrive un numero deve poter usare
la virgola su ogni dispositivo, rileggere ciò che l'app ha capito e non salvare mai una cifra diversa.

**Casi d'uso**: scrivere «1234,50» dall'iPhone; incollare «1.234,50 €» dalla banca o «1,234.50» da un foglio in
inglese; correggere una cifra già salvata; scrivere un saldo negativo; svuotare un campo facoltativo.

**Incluso**: ogni campo in cui si scrivono importi, quantità, prezzi, coefficienti e percentuali (§ 2.3) e la data che
si sovrappone ad «Anno fiscale» nello screenshot della card (§ 4.8).

**Escluso**: i lettori di file (CSV delle spese, PDF dei cedolini, CSV del MEF e della BCE); anni, età, mesi, giorni e
conteggi, che restano `type="number"`; la ricerca in Movimenti; formule e valute; i dati già salvati, che non si
riscrivono; la UI desktop di Previdenza (dossier previdenza-desktop).

## 2. Che cosa succede oggi

### 2.1 Cifre lette male

`type="number"` lascia decidere al browser. Misura del 23/12 con Chromium 1243, `step="0.01"`, tasti veri e incolla
con lo stesso esito, emulazione mobile uguale al desktop:

| Testo | Browser in italiano | Browser in inglese |
| --- | --- | --- |
| `1,5` | 1,5 | **15** |
| `1234,50` | 1234,5 | **123450** |
| `1.234,50` | **1,2345** | **1,2345** |
| `1,234.50` | **1,2345** | 1234,5 |
| `1.234` | **1,234** | **1,234** |
| `1,234` | 1,234 | **1234** |

- `123450` rispetta `step="0.01"`: niente lo ferma. `1,2345` lo ferma solo la validazione nativa, quindi non dove
  `step="any"` (`trade-price`, `averageCost` del primo acquisto, `manualPrice`, TAN) né dove si salva da un `onClick`
  fuori da un form.
- **iPhone**: la card dice che la virgola è rifiutata; lo screenshot mostra il telefono in inglese («14 Dec 2026») con
  il tastierino a virgola. Il valore esatto che Safari passa **non è verificato**: le fonti trovate riportano
  comportamenti diversi fra versioni. Lo schizzo lo mostra sul telefono. Android reale non è verificato.
- **Testo rifiutato uguale a vuoto**: `valueAsNumber` dà `NaN` in entrambi i casi. Con `.optional().or(z.nan())` il
  salvataggio passa e perde commissioni e tasse (`TransactionDialog.tsx:115–122`), la commissione di una spesa
  (`ExpenseDialog.tsx:174`), TER, leva, aliquota, prezzo di carico e cedola (`AssetDialog.tsx:404–449`).
- **Testo rifiutato uguale a zero**: `parseFloat(…) || 0` in `CreateManualSnapshotModal.tsx:547,562`,
  `AllocationClassEditor.tsx:134–136`, `SubTargetEditor.tsx:76,162`, `InvestimentiTab.tsx:200`,
  `GoalFormDialog.tsx:120`, `AssetDialog.tsx:2639`; `Number('')` vale 0 in `QuestoMeseTile.tsx:210–211,267` e
  `AccumulationCalendarDialog.tsx:109`.

### 2.2 Nove letture diverse

Stesso testo, risultati letti dal codice (`—` = rifiutato):

| Funzione | `1.234` | `10.50` | `1.234,50` |
| --- | ---: | ---: | ---: |
| `budgetPlanDraft.parsePlanAmount` | 1234 | 10,5 | 1234,5 |
| `monteCarloSummary.parseItalianNumber` | 1234 | 10,5 | 1234,5 |
| `intake/review.parseAmountInput` | — | 10,5 | 1234,5 |
| `cuFigures.parseCuAmount` | 1234 | — | 1234,5 |
| `expectedLines` (importo atteso) | 1234 | **1050** | 1234,5 |
| `TaxLossesDialog.parseAmount` | **1,234** | 10,5 | — |
| `ModelEditDialog.parseWeight` | 1,234 | 10,5 | **0** |
| `parseFloat(replace(',', '.'))`: RAL, centri di costo, piano FIRE, ipotesi Monte Carlo, coefficiente | 1,234 | 10,5 | **1,234** |
| `manualSnapshotAmounts.parseAmount` e `coastFireView` (`parseFloat` diretto) | 1,234 | 10,5 | **1,234** |

Le ultime due righe stanno quasi sempre dietro `type="number"`: togliendolo senza cambiare la lettura il difetto si
sposta invece di sparire. In `TaxLossesDialog`, `ModelEditDialog`, `MonteCarloMarketTile` ed `expectedLines` il campo è
già di testo, quindi l'errore è raggiungibile oggi.

### 2.3 Censimento

Tipo: **E** euro, **P** preciso (quantità, prezzo, coefficiente), **%** percentuale, **N** intero con migliaia. **±** =
ammette il negativo. Anni, età, mesi e conteggi non sono elencati.

| Componente | Campi |
| --- | --- |
| `pension/PensionValueDialog`, `PensionContributionDialog` | valore E, importo E |
| `expenses/ExpenseDialog` | importo E, commissione E, totale a rate E (due viste), singole rate E |
| `assets/TransactionDialog` | quantità P, prezzo P, coefficiente P, commissioni E, tasse trattenute E |
| `assets/AssetDialog` | quantità P (saldo di un conto: E ±, valore di un immobile: E), prezzo di carico P, prezzo manuale P, aliquota %, TER %, TAN %, leva P, nominale E, coefficiente P, cedola %, tassi a gradini %, premio %, composizione %, quote degli intestatari P, media dei broker (quantità P, prezzo P) |
| `assets/TaxCalculatorModal` | quantità P, valore da ottenere E |
| `CreateManualSnapshotModal`, `CreateDummySnapshotModal` | totali e classi E, quantità P, prezzo P; patrimonio E, crescita % ±, entrate E, spese E |
| `dividends/DividendDialog`, `InflationRateDialog` | lordo P, ritenuta P, unità P; tasso FOI % ±, coefficiente P |
| `cashflow/CostCenterDialog`, `cashflow/budget/PlanAmountField` | tetto E; importi E e % (già di testo) |
| `goals/GoalFormDialog`, `AssetAssignmentDialog`, `GoalsDettaglio` | obiettivo E, versamento E, classi %; quota % o P; importo E |
| `allocation/*` | `TaxLossesDialog` E, `ModelEditDialog` %, `ReviewPanel` E, `SubTargetEditor` % (due), `AllocationClassEditor` E o %, `BandToggle` %, `RegolaTile` E, `PianoTile` E, `IdealCompositionDialog` E (due), `QuestoMeseTile` P ed E (tre), `AccumulationCalendarDialog` P ed E, `AccumulationPlanDialog` P (vendita parziale) e `DraftNumberInput` secondo l'uso |
| `settings/*` | RAL E, tasso privo di rischio %, bollo %, `IdealAllocationTile` % (tre), `TaxBracketsTile` E e %, `MonteCarloMarketTile` % ± (le correlazioni P ±) |
| `fire-simulations/*`, `monte-carlo/*`, `projection/*` | spese E, fondo di emergenza E, prelievo %, pensione lorda E, flussi datati E, spese di riferimento E, E se… (acquisto E, risparmi E ±, spese E ±, entrata E), patrimonio iniziale E, versamento e prelievo annui E, soglia E, pesi %, numero di simulazioni N |
| `payslips/*` | `PayslipFieldsPanel` E ±, `ManualPayslipFields` E ±, `EquityPlanPanel` E, `CuFiguresDialog` E, `ResidenceDialog` % ed E, importo atteso E |

**Precisazioni della critica** (verificate sul codice):

- `AssetDialog`, campo `quantity`: per conto, immobile, fondo pensione e debito è un importo (E; ± solo per il conto,
  `AssetDialog.tsx:473,1071`); per gli altri tipi è una quantità P.
- Quote degli intestatari (`AssetDialog.tsx:813–915`) e assegnazione agli obiettivi (`AssetAssignmentDialog`): % in modo
  percentuale; in modo quote P per uno strumento quotato, E per un conto o un immobile.
- Flussi datati FIRE: E ± per `expense`, positivo per gli altri tipi, mai zero (`datedFlowValidation.ts:17–18`).
- Monte Carlo (`monteCarloMarketValidation.ts:5–13`): CAGR, premio e inflazione % ±; volatilità, incertezza e spread %
  senza segno. `MonteCarloCorrelationsTile`: P ± da −1 a 1, senza unità.
- `DraftNumberInput` (`AccumulationPlanDialog`): riserva E, afflusso E, peso %; la durata in mesi è esclusa.
- `PayslipFieldsPanel`: esclusi periodo (`period`) e giorni di detrazione (`integer`).

**Conteggio**: `grep -rnE 'type="number"' components app` dà 113 righe in 38 file. Due sono commenti
(`TransactionDialog.tsx:113`, `PlanAmountField.tsx:35`), una è l'asse di `GoalProjectionChart.tsx:59`, una il totale
disabilitato di `CreateManualSnapshotModal.tsx:573`: restano 109 campi in 36 componenti. `EventoTile` e
`DraftNumberInput` ne servono più d'uno con una riga sola. A questi si aggiungono i campi già di testo. Il worker rifà il
conteggio prima di ogni task: un campo che manca si aggiunge alla tabella.

**Negativi**: voluti sono saldo del conto, crescita e tasso FOI, flussi `expense`, risparmi e spese di E se…, CAGR,
premio, inflazione, correlazioni, importi del cedolino (conguagli). **Ammessi solo perché nessuno li controlla**: rate
manuali e registrazioni a mano di Accumulo (D-VI8).

## 3. Regola di lettura

Una funzione sola, `readNumber(text, { kind, signed, units, decimals, pasted })` in `lib/utils/numberInput.ts`, pura e
senza dipendenze dal browser. Ritorna `empty`, un valore oppure un motivo: `unreadable`, `cells`, `unit`, `ambiguous`,
`decimals`, `precision`, `negative`. **Accetta solo i testi con una lettura sola.**

**Passo 1, contorno.** Tolto il terminatore finale di una cella, un'andata a capo o una tabulazione interna è `cells`.
Gli spazi non separabili, stretti e sottili valgono uno spazio; `−` e `–` valgono `-`. Restano al massimo **un segno**
(in testa o in coda, prima o dopo l'unità: `-€ 50`, `€ -50`, `50- €`) e al massimo **un'unità**. Due segni o due unità
sono `unreadable`.

**Passo 2, unità.** `units` dice quali simboli il campo accetta. Un'unità non prevista è `unit`: non si toglie mai in
silenzio. Il tipo non basta a deciderlo, perché P copre prezzi, quantità e coefficienti.

| Campo | `units` |
| --- | --- |
| Importi E; prezzi di strumenti in euro | `€`, `EUR` |
| Prezzi in altra valuta | nessuna (la valuta è nell'etichetta) |
| Percentuali; quotazione di un'obbligazione in % del nominale | `%` |
| Quantità, coefficienti, leva, correlazioni, numero di simulazioni | nessuna |
| Campo che cambia modo (quote, risparmio, liquidità fissa) | quella del modo attivo |

**Passo 3, forma.** Le cifre rimaste devono coincidere **per intero** con una sola di queste forme. `G` è il primo gruppo:
da una a tre cifre, la prima diversa da zero. L'ordine non conta, perché le forme non si sovrappongono.

| | Forma | Esempi | Lettura |
| --- | --- | --- | --- |
| F1 | sole cifre, anche con un separatore in coda | `1234` · `5,` · `5.` | intero |
| F2 | cifre (anche nessuna), una virgola, cifre | `1234,5` · `,5` · `1,234` | virgola decimale |
| F3 | `G`, un punto, tre cifre esatte | `1.234` | E e N: migliaia. P e %: `ambiguous` (D-VI3) |
| F4 | `G` e due o più gruppi `.ddd`, virgola decimale facoltativa; con un gruppo solo la virgola è obbligatoria | `1.234.567` · `1.234,5` | migliaia col punto |
| F5 | `G` e gruppi ` ddd`, virgola decimale facoltativa | `1 234,50` | migliaia con lo spazio |
| F6 | `G` e gruppi `,ddd`, poi punto e cifre | `1,234.50` · `1,234.567` | formato inglese |
| F7 | cifre (anche nessuna), un punto, cifre, esclusa F3 | `12.5` · `0.125` · `1234.567` | punto decimale |

Ogni altro testo è `unreadable`: `1.234.56`, `1,234,567`, `1 50`, esponenti, lettere, parentesi, `-` da solo.

**Passo 4, limiti.** Oltre 12 cifre intere: `unreadable`. Decimali oltre il massimo (E 2, % 4, P 8, N 0, o il `decimals`
del campo): `decimals`, mai un arrotondamento. Se il numero convertito, riscritto con gli stessi decimali, non rende le
cifre digitate (`100000000000,00000001`): `precision`. Un negativo senza ±: `negative`; `-0` è 0.

**D-VI6**: con `pasted` (tutto il testo del campo viene da un incolla) la forma `G,ddd` in P e % è `ambiguous`,
come F3, ma solo se **entrambe** le letture rispettano i limiti fissi del campo (`min` e `max` del § 4.7). `12,500` in
un'aliquota con massimo 100 vale 12,5 senza chiedere. Prezzo dello strumento, quantità posseduta, patrimonio e lingua del
browser non contano. Digitata a mano la forma resta decimale. D-VI3 per il punto non cambia e non ha questo filtro.

## 4. Comportamento del campo (ATE)

### 4.1 Componente e stato

`components/ui/number-field.tsx`, `NumberField`: `type="text"`, `autoComplete="off"`, `inputMode="decimal"` (`numeric`
per N). `MonteCarloMarketTile.tsx:79` esporta già un `NumberField`: diventa un suo uso, come `PlanAmountField`. Resta un
modulo leggero, senza librerie nuove.

Il genitore tiene **un solo oggetto**, creato e aggiornato da funzioni pure di `numberInput.ts`:

```ts
type NumberReading =
  | { status: 'empty' }
  | { status: 'value'; value: number }
  | { status: 'invalid'; reason: Reason };

interface NumberDraft {
  text: string;               // ciò che si vede mentre si scrive
  origin: number | null;      // valore letto o calcolato, a piena precisione
  originText: string;         // come l'app ha scritto origin nel campo
  reading: NumberReading;     // lettura di text, aggiornata a ogni tasto
  lastValid: number | null;   // ultima cifra letta, solo per le anteprime (§ 4.5)
  edited: boolean;            // tasto, incolla, ±, trascina: mai l'app, il fuoco o l'uscita
}
```

| Evento | Effetto |
| --- | --- |
| `seedDraft(value)`: apertura, reset | `origin = value`, `edited = false` |
| `writeDraft(draft, value)`: l'app scrive (Vendi tutto, tassa stimata, «Usa», cambio fondo) | come `seedDraft` |
| `typeDraft(draft, text, opts)`: l'utente scrive, incolla, tocca ± | rilegge; `edited = true` |
| entrata e uscita | cambia solo l'aspetto, nessun evento verso il genitore |
| `submitValue(draft)` | `origin` se `text` è uguale a `originText`; altrimenti la lettura |

- **Validità.** Lo stato sta nel genitore, non nel campo: vale anche se il campo è smontato (sezione chiusa, scheda
  nascosta) e **non aspetta l'uscita**, quindi Invio salva o blocca sulla cifra appena scritta. Il salvataggio chiede a
  ogni campo che finisce nel payload di non essere `invalid`. Se il campo è nascosto, il salvataggio apre la sezione e
  porta lì il fuoco. Un campo del modo non scelto non entra nel payload e non blocca.
- **Confine.** Solo `submitValue` e le anteprime danno un numero. `NumberDraft` e il motivo non arrivano mai a calcoli,
  servizi, API o Firestore; i tipi lo impediscono.
- **Fuori dal campo**: formato italiano con le migliaia (D-SM1). E senza decimali se intero, altrimenti due; P e % con i
  decimali che servono, fino al massimo. Mai notazione esponenziale (`String(1e-8)` la produce).
- **Nel campo**: solo cifre e virgola, tutto selezionato all'ingresso, come oggi nel Piano dei budget.
- **Mentre si scrive** nessun errore: il messaggio compare all'uscita o al salvataggio.
- La rotella e le frecce non cambiano più la cifra. `MonteCarloMarketTile` tiene le sue frecce.

**Incolla.** Misurato in Chromium 1243 con gli appunti veri: di due celle verticali `1` e `500`, il campo di oggi legge
**1500**; un campo di testo riceve **«1 500»**, che F5 leggerebbe 1500. Il lettore vede il testo troppo tardi. Quindi
l'evento `paste` legge `clipboardData` (`text/plain`), e `drop` legge `dataTransfer`:

- un solo terminatore finale (`\n`, `\r\n`) è una cella: si toglie;
- un altro a capo o una tabulazione, anche accanto a celle vuote: l'incolla si rifiuta, il testo non cambia e la lettura
  diventa `cells`. Il salvataggio resta bloccato finché l'utente non scrive o incolla altro;
- senza questi caratteri lavora il browser, così Annulla funziona. `pasted` resta vero finché il testo è quello incollato.

Safari e Android vanno provati sui telefoni: in Chromium il terminatore finale sparisce da solo, altrove non è misurato.

### 4.2 Il valore resta identico dalla lettura al salvataggio

Aprire, entrare, uscire e salvare **scrive il numero di partenza identico**, non quello mostrato. Un prezzo
97,3872612345 mostrato come 97,38726123 resta 97,3872612345. La regola vale per l'intero percorso, conversioni e grandezze
derivate comprese: **una cifra derivata si ricalcola solo se è cambiato un campo da cui dipende**.

| Dove | Oggi | Con VI1–VI3 |
| --- | --- | --- |
| `DividendDialog.tsx:117,188–191,234,304–312` | ritenuta per unità a 4 decimali, poi lordo, ritenuta e netto totali ricalcolati a ogni salvataggio: 10 € su 3000 unità tornano 9,90 € | `origin` = ritenuta totale / unità, non arrotondata. Senza modifiche alle tre cifre si inviano i totali salvati. La ritenuta totale si ricalcola solo se cambiano ritenuta o unità, il lordo solo se cambiano lordo o unità; il netto è la differenza |
| Obbligazioni: `TransactionDialog.tsx:318–327`, `AssetDialog.tsx:1240–1257,1571,1590` | euro → quotazione → euro anche senza modifiche: l'ultima cifra binaria cambia in 6.865 prezzi su 20.000 provati | si invia l'euro letto se quotazione, nominale e coefficiente non sono toccati |
| `PensionValueDialog.tsx:80,152` | valore arrotondato ai centesimi prima di riempire il campo | si mostra a centesimi e si riscrive l'originale; la data di aggiornamento cambia come oggi |
| `AssetDialog.tsx:849–855`, `AssetAssignmentDialog.tsx:131–140` | passare da % a quote e ritorno arrotonda due volte a 4 decimali | il ritorno senza modifiche rende la cifra di prima |
| `BudgetPlanDialog.tsx:190,201,227,234` | tetto e risparmio riletti dal testo a due decimali | `submitValue` |
| `resolveWithheldTaxToSend` | ritenuta ai centesimi | invariato: è un importo in euro |

Gli arrotondamenti voluti sono nel § 4.7. In `firePlan.ts` il fondo di emergenza usa i centesimi nell'anteprima
(`:276`) e l'euro intero nel salvataggio (`:335–341`), come scritto in RE5 e RE6
([fire-ipotesi](../fire-ipotesi/README.md) § 14). Con D-VI7 i centesimi si conservano in entrambi.

### 4.3 Vuoto, zero, illeggibile

Illeggibile **blocca il salvataggio** in ogni campo: bordo rosso, `aria-invalid`, messaggio sotto il campo legato con
`aria-describedby`, fuoco sul primo campo sbagliato. Zero è una cifra e segue i limiti del campo.

| Motivo | Messaggio |
| --- | --- |
| `unreadable` | Non riesco a leggere la cifra. Scrivila come 1234,50 |
| `cells` | Hai incollato più celle. Copiane una sola |
| `unit` | Qui serve un importo in euro (una percentuale; un numero senza unità) |
| `ambiguous` | La cifra ha due letture possibili. Scegli quella giusta (con i due pulsanti, sotto) |
| `decimals` | Al massimo due decimali (quattro, otto; «Scrivi un numero intero» per N) |
| `precision` | Troppe cifre: togli qualche decimale |
| `negative` | Non può essere negativo |

**Scelta della lettura.** Con `ambiguous` compaiono sotto il campo due pulsanti, alti 44 px sul telefono: «1,234 quote» e
«1.234 quote». Nelle operazioni, se il prezzo è valido, ciascuno porta il controvalore («98,72 €» e «98.720,00 €» a 80 €).
Il tocco vale come modifica dell'utente (`typeDraft` con `1,234` o `1234`, non più `pasted`). Finché manca la scelta il
salvataggio è bloccato, anche con Invio. Dopo un incolla i pulsanti compaiono subito; con «1.234» digitato all'uscita o al
salvataggio, perché può essere un passaggio.

**Che cosa vuol dire vuoto.** Salvo dove è scritto, resta il significato di oggi.

| Vuoto | Campi |
| --- | --- |
| **Obbligatorio**, blocca | importo di spesa, totale a rate, ogni rata; versamento e valore del fondo; quantità e prezzo dell'operazione; saldo o quantità dell'asset; lordo, ritenuta e unità del dividendo; tasso FOI e coefficiente; prelievo % del piano FIRE; importo del flusso datato; residuo dello zainetto; patrimonio, crescita e, se richieste, entrate e spese dello snapshot di prova; campi obbligatori del cedolino a mano |
| **Assente** | prezzo di carico, prezzo manuale, aliquota, TER, leva, TAN, nominale, cedola, premio; importo e versamento dell'obiettivo; tetto del centro di costo; tetto e budget del piano; min e max per strumento; spese e fondo di emergenza del piano FIRE; soglia della Proiezione; importo atteso della voce |
| **Azzera ciò che c'era** | commissione di una spesa (la riga si elimina); commissioni dell'operazione (**oggi non succede**, sotto); ritenuta già salvata (tabella sotto) |
| **Valore predefinito** | risk-free (stima BCE); ordine minimo (`normalizeRebalanceRule`); riserva e afflusso di Accumulo (0); classi dello snapshot manuale (0); calcolatori e anteprime (0 o nessun risultato) |

**Oggi vuoto diventa zero in silenzio**, da correggere: aliquota del bollo (`InvestimentiTab.tsx:200`), tetto % di gruppo
(`IdealAllocationTile.tsx:475`), quantità e prezzo dello snapshot (`CreateManualSnapshotModal.tsx:547,562`), pesi del
modello (`ModelEditDialog.tsx:49–52`), target di classe e sottocategoria, composizione. In questi campi il vuoto resta
vuoto mentre si scrive e vale 0 all'uscita, **mostrato come 0**. Le registrazioni a mano di Accumulo seguono D-VI8.

**Difetto trovato: in modifica la commissione di un'operazione non si toglie.** Campo vuoto o 0 diventano `undefined`
(`TransactionDialog.tsx`, `feeValue`), la chiave sparisce dal JSON e il server tiene la commissione vecchia
(`assetTransactionUseCase.ts:402`). VI2 invia 0 quando l'operazione ne aveva una, come già fa la ritenuta, con un test che
fallisce senza la correzione. Letto dal codice, non provato nell'app.

**Tasse trattenute** (`lib/utils/saleTax.ts:44–60`, invariato):

| Scenario | Payload di `withheldTaxEur` |
| --- | --- |
| Nuova vendita, stima 26 €, scritto `0` | 0 |
| Nuova vendita, campo svuotato | chiave assente |
| Modifica, nessuna tassa salvata, campo vuoto | chiave assente |
| Modifica, tassa salvata 26 €, campo svuotato | 0 |
| Testo illeggibile | nessuna scrittura |

### 4.4 Collegamento ai form

- **react-hook-form**: `Controller` al posto di `register(…, { valueAsNumber: true })`. Il form tiene `NumberDraft`;
  `numberFieldSchema({ required, min, max, … })` lo trasforma in `number | undefined` oppure in un errore, con i messaggi
  di oggi. I tipi in ingresso e in uscita di zod restano distinti. **`NaN` non rappresenta più nulla**: via i
  `.or(z.nan())` di questi campi.
- **Stato locale**: spariscono `parseFloat(…) || 0` e le copie di § 2.2 usate per ciò che si scrive.
  `parseItalianAmount` resta per i PDF, `expenseImport.parseItalianNumber` per i CSV.
- Esempi nei campi con la virgola: `es. 85,1234`, `0,20`, `333,41`, `26,00`.

**Cinque punti controllati nella critica:**

- `budgetPlanDraft.ts:44–57`, `BudgetPlanDialog.tsx:226–242,282`: il testo illeggibile oggi blocca già. `BudgetDraft`
  passa a `NumberDraft` in VI1, con le stesse regole: vuoto = nessun budget.
- `IncomeTargets.tsx:59–67`: `parsePlanAmount(text) ?? d.item.amount` tiene l'ultima cifra buona e il blocco arriva dal
  testo. Con `NumberDraft` il blocco viene dalla lettura.
- `ExpenseDialog.tsx:1285–1292`: «Genera campi rate» usa `|| 0`. Con il totale vuoto o illeggibile il pulsante non genera
  niente e mostra l'errore sul totale. Il totale delle rate (`:1331–1339`) mostra «—» se una rata non si legge.
- `PayslipFieldsPanel.tsx:61–69,100–108`: salva la lettura all'uscita e, se è illeggibile, il testo sparisce e torna la
  cifra vecchia: si può salvare senza accorgersene. La lettura passa a ogni tasto e il testo sbagliato resta visibile.
- `GoalFormDialog.tsx:140`: un importo negativo non salva e non dice perché. Diventa un errore del campo.

**«Vendi tutto»** tiene D3 di [fix-movimenti](../rendimenti-review/fix-movimenti.md): `sellAllQuantity` si azzera solo con
una modifica dell'utente, incolla e ± compresi, cioè con `edited`. Entrare, uscire e `writeDraft` non contano. Un testo
illeggibile blocca comunque. La **tassa stimata** usa la stessa distinzione al posto di `isTaxTyped`
(`TransactionDialog.tsx:423–426,813`): segue la stima finché `edited` è falso.

### 4.5 Anteprima, esecuzione, scrittura

Mentre si scrive `1` → `1.2` → `1.23` → `1.234` → `1.234,50` in un campo E, le letture sono 1 · 1,2 · 1,23 · 1234 ·
1234,5: tutte valide, ma la quarta è mille volte la terza. In P la quarta è `ambiguous`. Perciò:

- **Anteprima** (nessuna scrittura): segue la lettura valida; con testo illeggibile o ambiguo resta `lastValid`. Nei
  dialog che salvano, i riepiloghi mostrano «—» invece dell'ultima cifra, per non sembrare confermati.
- **Esecuzione** (simulazioni lunghe): solo dal pulsante, mai da un tasto premuto. Con un campo illeggibile il pulsante
  è spento e il campo dice perché.
- **Scrittura persistente**: solo dal pulsante di salvataggio. Non ho trovato campi numerici che salvano mentre si
  scrive; se il worker ne trova uno, scrive all'uscita e solo una lettura valida.

| Schermata | Comportamento di oggi, da conservare |
| --- | --- |
| Monte Carlo | prima esecuzione automatica una volta sola, poi solo da pulsante; i risultati restano quelli dell'ultima esecuzione, segnati come non aggiornati (`MonteCarloTab.tsx:420–450`) |
| Proiezione | come sopra; soglia e orizzonte rileggono subito l'ultima esecuzione (`ProjectionTab.tsx:332–345`) |
| Piano FIRE | le modifiche valide si vedono subito nelle schede (`buildPlanOverlay`); un campo non valido lascia il valore salvato; scrive solo «Salva» |
| Accumulo | il pannello del passo Target si ricalcola 300 ms dopo l'ultimo tasto (`AccumulationPlanDialog.tsx:767–773`) |
| E se…, Strategia, «Prossimo versamento» | ricalcolo a ogni lettura valida |

### 4.6 Segno

Il tastierino decimale dell'iPhone non ha il meno. Con `signed` e puntatore a tocco (`pointer: coarse`) compare a
sinistra un pulsante `±` di 44 px, nome accessibile «Cambia segno». A campo vuoto prepara il meno per la cifra che
segue. Con il mouse non compare: c'è la tastiera.

### 4.7 Limiti, precisione e arrotondamenti

Con `type="text"` il browser non applica più `min`, `max` e `step`. Quattro cose oggi confuse si separano: il **limite di
dominio** va nello schema o nel controllo di salvataggio; la **precisione** è quella del tipo, o `decimals`; gli
**incrementi delle frecce** (`step` 0,5 · 5 · 50 · 100 · 1000) spariscono; gli altri suggerimenti del browser non diventano
regole. «Oggi» dice chi ferma il valore: S schema o codice, B solo browser, C correzione silenziosa, — nessuno.

| Campo | Tipo | Limite di dominio | Oggi | Note |
| --- | --- | --- | --- | --- |
| Valore del fondo | E | ≥ 0 | S | |
| Versamento, importo di spesa, totale a rate | E | > 0 | S | |
| Commissione di spesa | E | ≥ 0 | S | 0 = nessuna |
| Rate manuali | E | > 0, somma uguale al totale (D-VI8) | — | |
| Operazione: quantità, prezzo, coefficiente | P | quelli dello schema di oggi | S | |
| Operazione: commissioni, tasse trattenute | E | ≥ 0 | S | |
| Asset: importo o quantità | E o P | ≥ 0; ± per il conto | S | |
| Asset: prezzi, nominale, coefficiente | P, E | > 0 | S | |
| Asset: aliquota, TER, cedola, premio, gradini | % | 0–100 | S | |
| Asset: TAN · leva | % · P | 0–30 · 1–10 | S | |
| Asset: composizione | % | ogni riga 0–100, somma 100 ± 0,01 | B riga, S somma | |
| Asset: quote intestatari · assegnazione obiettivi | %, P, E | ≥ 0, somma entro 100 o la quantità | S somma, B segno | |
| Calcolatore tasse: quantità, valore | P, E | ≥ 0, quantità entro la posseduta | C | l'avviso di oggi resta; `step` 0,0001 non è un limite |
| Snapshot manuale: totali, classi, quantità, prezzi | E, P | ≥ 0 | B | |
| Snapshot di prova: patrimonio · crescita | E · % ± | > 0 · ≥ −100 | S | |
| Dividendo: lordo, unità · ritenuta | P | > 0 · ≥ 0 | S | `step` 0,0001 cade: otto decimali |
| Tasso FOI · coefficiente | % ± · P | quelli di oggi | S | |
| Centro di costo · obiettivo · versamento | E | > 0 se scritto | S | |
| Obiettivo: classi % | % | 0–100, somma 100 ± 0,01 | B riga, S somma | |
| Target di classe | % | ≥ 0, **senza massimo** (leva); totale da 100 in su | B, S totale | quattro decimali (D-VI7) |
| Sottocategorie e strumenti specifici | % | 0–100, somma 100 ± 0,01 | B, S somma | quattro decimali (D-VI7) |
| Pesi del modello | % | ≥ 0, somma 100 ± 0,01 | C (illeggibile = 0) | quattro decimali; «Normalizza» calcola a due |
| Soglia personalizzata | % | 0–50 | C | oltre: errore, non correzione (D-VI7) |
| Ordine minimo | E | 0–100.000 | B | |
| Versa, Preleva, liquidità, riserva, afflusso | E | ≥ 0 | B o C | |
| Accumulo: vendita parziale | N | 0 fino a meno di tutte le quote | B, C verso il basso | quote intere (D9) |
| Accumulo: peso | % | ≥ 0, somma 100 ± 0,01 | B riga, S somma | |
| Accumulo e vendite a mano: quote, controvalore | P, E | > 0 (D-VI8) | — | |
| Zainetto fiscale | E | > 0 | S | |
| RAL · scaglioni | E · E e % | ≥ 0 · 0–100 | — · B | |
| Risk-free, bollo · min, max e tetto per strumento | % | 0–100 | B · — | min non oltre max |
| Monte Carlo: ipotesi | % | CAGR −50…100, premio −20…30, volatilità 0…200, incertezza 0…20, inflazione −5…20, spread 0…20 | S | `MONTE_CARLO_BOUNDS` |
| Correlazioni | P ± | −1…1 | S | mostrate a due decimali, salvate intere |
| Pesi Monte Carlo e Proiezione | % | ogni riga ≥ 0, somma 100–300 | B riga, S somma | `max` 300 per riga non è una regola |
| Numero di simulazioni | N | 1.000–50.000 | C | oltre: errore ed esecuzione spenta (D-VI7) |
| Capitale, prelievo e versamento annuo, soglia | E | capitale e prelievo > 0 per eseguire, versamento ≥ 0 | S, C | centesimi conservati (D-VI7) |
| Piano FIRE: spese · fondo · prelievo | E · E · % | > 0 · ≥ 0 · oltre 0 e fino a 100 | S | fondo a centesimi (D-VI7, cambia RE6) |
| Pensione lorda | E | ≥ 0 | B | |
| Flussi datati | E | ≠ 0, ± solo `expense` | S | |
| E se…: acquisto ed entrata · risparmi e spese | E · E ± | ≥ 0 · nessuno | B · — | |
| Cedolino: importi · Sell to Cover · residenza | E ± · E · % ed E | nessuno · ≥ 0 · quelli di oggi | S | |

«Quelli di oggi»: il worker copia il limite dallo schema o dal controllo esistente, senza cambiarlo. Un limite B diventa
un errore con messaggio.

**Arrotondamenti trovati e destino con D-VI7:**

| Dove | Oggi | Con D-VI7 |
| --- | --- | --- |
| Fondo di emergenza digitato (`firePlan.ts:341`) | euro intero al salvataggio | centesimi. `fireCapital.ts` non chiede interi |
| Fondo derivato dalla vecchia quota (RE5, `firePlan.ts:336–339`) | euro intero | invariato: lo calcola l'app e lo mostra già intero |
| Capitale, prelievo e versamento (`MonteCarloTab.tsx:369,375`, `ProjectionTab.tsx:269–270`) | euro intero prima del calcolo | centesimi. Le cifre proposte dall'app restano intere e visibili |
| Target (`SubTargetEditor.tsx:76,162`, `AllocationClassEditor.tsx:136`) | due decimali a ogni tasto | quattro. La tolleranza di 0,01 resta: 33,3333 × 3 passa, 33,33 × 3 oggi no (`allocationTargetValidation.ts:24,63`) |
| Prezzo medio di «Usa» (`AssetDialog.tsx:3219`), ritenuta proposta (`DividendDialog.tsx:211`) | quattro decimali | otto |
| Formula per età, «Normalizza» | due decimali | invariato: cifre dell'app, visibili |
| Vendita parziale in Accumulo (`AccumulationPlanDialog.tsx:522`) | per difetto alla quota | intero dichiarato (D9): i decimali sono un errore |

### 4.8 Data su «Anno fiscale»

Nello screenshot (3x) il campo data è largo circa 204 px in una colonna di circa 178 ed è alto 46 px invece di 36: la
differenza coincide con padding e bordo (24+2 e 8+2), cioè iOS non applica `box-sizing: border-box` all'aspetto nativo.
È una deduzione dalle misure, da confermare sul telefono. Correzione: `appearance-none` sul volto a tocco di
`components/ui/date-field.tsx`, con testo allineato a sinistra. Il selettore a rotella di iOS deve restare (D-CD1).

## 5. Decisioni

### 5.1 Confermate (Giorgio, 23/12/2026)

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-VI1 | Campo di testo con una lettura unica: virgola e punto accettati dovunque | Tenere `type="number"` e fissare la lingua: né Chromium né Safari la prendono dalla pagina. Convertire il tasto virgola in punto: non copre l'incolla | La cifra non dipende più dal browser |
| D-VI2 | Migliaia fuori dal campo, cifre semplici mentre si scrive | Migliaia mentre si scrive: il cursore salta. Mai migliaia: contro D-SM1 | Comportamento già provato nel Piano dei budget |
| D-VI3 | «1.234» vale 1234 negli importi; in quantità, prezzi e percentuali il campo chiede | Sempre migliaia o sempre decimale: un errore di mille volte in silenzio | In euro i decimali sono due, nelle quote no |
| D-VI4 | Pulsante ± sui dispositivi a tocco, nei soli campi che ammettono il negativo | Tastiera completa: ha il meno, ma perde i tasti grandi. Nessun pulsante: il negativo resta impossibile | Un tocco, solo dove serve |
| D-VI5 | Un testo illeggibile blocca il salvataggio, anche nei campi facoltativi | Trattarlo come vuoto o zero, come oggi | Una commissione non sparisce in silenzio |

### 5.2 Confermate dopo la prima critica (Giorgio, 23/12/2026)

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-VI6 | «1,234» **incollato** in una quantità, un prezzo o una percentuale chiede quale lettura vale, con due pulsanti sotto il campo, se entrambe rispettano i limiti del campo. **Digitato** resta 1,234 | (a) Sempre decimale: un foglio inglese può salvare 1,234 al posto di 1234 quote. (b) Chiedere anche quando si digita: un tocco in più a ogni quantità con tre decimali. (c) Rispondere riscrivendo la cifra, senza pulsanti: meno immediato, e senza controvalore | L'evento `paste` distingue i due casi in Chromium; iPhone e Android si provano sull'anteprima di VI1. **Se non è affidabile si torna da Giorgio**, senza ripieghi automatici |
| D-VI7 | Si conserva ciò che è scritto, entro il tipo: E 2 decimali, % 4, P 8, N interi. Nessun arrotondamento e nessuna correzione in silenzio: fuori dai limiti è un errore. **Cambia RE6**: il fondo di emergenza tiene i centesimi | Arrotondare mostrando la cifra nel campo (prima proposta di Claude): tiene RE6, ma aggiunge una regola speciale per pochi campi. Target a due decimali: tre sottocategorie da 33,33 fanno 99,99 e oggi il controllo le rifiuta; con 33,3333 passano | Una regola sola, e anteprima e salvataggio coincidono da soli. Nei calcoli letti non c'è un vincolo di interi |
| D-VI8 | Rate manuali: ogni rata **maggiore di zero** e **somma uguale al totale**; se non torna, il salvataggio si ferma e offre «Usa la somma come totale». «Genera campi rate» mette il resto sull'ultima rata. Accumulo a mano: quote e controvalore obbligatori e **maggiori di zero**, come il ricavo di una vendita; ciò che non è stato eseguito si segna «Salta» | Rate a zero, per un mese sospeso. Somma diversa dal totale senza avviso, com'è oggi. Accumulo com'è oggi: vuoto diventa 0 e la riga risulta eseguita per 0 € | Oggi le rate 50 e −20 mostrano 30 ma salvano 50 e 20 (`expenseService.ts:670–673`), e il totale dichiarato si ignora (`:666–667`). Bloccare senza correggere il pulsante rifiuterebbe le rate che genera l'app: 100 in 3 dà 33,33 × 3 = 99,99. Nessuna eccezione a zero trovata nei documenti; «Salta» esiste per acquisti e vendite |
| D-VI9 | Cinque PR in sequenza: **VI1 → VI2 → VI3a → VI3b → VI3c** (§ 8). PD1 dopo VI1 | VI3 unica: circa 20 componenti di quattro aree in una review sola | Ogni review resta in un'area; l'ultima PR toglie le letture vecchie quando nessuno le usa |
| D-VI10 | La review del codice di **VI3a, VI3b e VI3c** è di un thread Claude nuovo, una sola per le tre, al posto di Codex (27/12, Giorgio: «Ok Claude») | Codex in sessione nuova, una per PR | Il lettore delle cifre è quello già passato dalla review di Codex in VI1 e VI2; resta il rischio nei salvataggi, che una review a occhi nuovi copre senza usare la quota di Codex |

Le quattro righe uniscono la proposta di Claude e il consiglio di Codex che Giorgio ha inoltrato il 23/12.

## 6. Casi attesi

Calcolati a mano dalle regole del § 3, cifre inventate. I casi del § 6.3 li ha preparati Codex in modo indipendente.

### 6.1 Lettura

Digitati, con `€` ammesso in E e nessuna unità in P.

| Testo | E | P |
| --- | ---: | ---: |
| `1234,50` · `1.234,50` · `1,234.50` · `1234.50` · `1 234,50` | 1234,5 | 1234,5 |
| `1 234,50 €` · `€ 1.234,50` | 1234,5 | unit |
| `1.234` | 1234 | ambiguous |
| `1,234` | decimals | 1,234 |
| `1,234` incollato (D-VI6) | decimals | ambiguous |
| `12,500` incollato, campo % con massimo 100 | — | 12,5 (in %) |
| `0,125` · `1,2345` · `1234,567` incollati | decimals | 0,125 · 1,2345 · 1234,567 |
| `1.234.567` | 1234567 | 1234567 |
| `1.234.567,8` | 1234567,8 | 1234567,8 |
| `0.125` | decimals | 0,125 |
| `1234.567` · `1,234.567` | decimals | 1234,567 |
| `1.2345` | decimals | 1,2345 |
| `0,00000001` | decimals | 0,00000001 |
| `99999999,12345678` | decimals | 99999999,12345678 |
| `100000000000,00000001` | decimals | precision |
| `12,5` · `12.5` | 12,5 | 12,5 |
| `,5` · `5,` | 0,5 · 5 | 0,5 · 5 |
| `0` · `0,00` · `-0` | 0 | 0 |
| vuoto · soli spazi | empty | empty |
| `1.234.56` · `1.23.456` · `12,5,0` · `1,234,567` · `1 50` · `1e5` · `abc` · `(50,00)` | unreadable | unreadable |
| `12,50⇥30,00` · `1⏎50` · `1⏎500` | cells | cells |
| `1234,50⏎` (una cella) | 1234,5 | 1234,5 |

- **Segno**: `-50,00`, `50,00-`, `−50,00 €`, `-€ 50,00` e `€ -50,00` valgono −50 con ± e `negative` senza. `-` da solo e
  `-50-` sono `unreadable`.
- **Unità**: `26%` come commissione, `50 €` come aliquota, `10 €` come quote, `10%` come correlazione e `1.000 €` come
  numero di simulazioni sono `unit`. `85,1234 €` come prezzo in euro vale 85,1234. `€ 10 €` è `unreadable`.
- **N e %**: `10.000` in N vale 10000. `12,5 %` in % vale 12,5; `1.234` è `ambiguous`. `33,3333` in un target vale
  33,3333; `33,33333` è `decimals`.

### 6.2 Dal campo al dato

1. **Operazione.** Compra 12,5 quote a 80,40 € con commissione 1,50 €, tutto con la virgola. Salvati 12,5 · 80,4 ·
   1,5. Controvalore 12,5 × 80,40 = 12 × 80,40 + 0,5 × 80,40 = 964,80 + 40,20 = **1.005,00 €**; addebito
   complessivo con la commissione **1.006,50 €**. Oggi, browser in inglese: 125 × 8040 = 1.005.000 €, commissione 150 €.
2. **Valore del fondo.** Salvato 12.000 €. Incolla «12.345,60 €» in Aggiorna valore: salvato **12345,6**, il campo
   mostra «12.345,60», crescita 345,60 €. Oggi il
   campo legge 12,3456, che solo la validazione del browser ferma.
3. **Commissione illeggibile.** Compra 10 a 50 € con commissione «1,5,0»: nessuna scrittura, messaggio sotto
   Commissioni. Corretta in «1,50»: salvati 500 € e 1,50 €.
4. **Senza toccare.** Quantità 0,00000001 e prezzo di carico 97,3872612345: apri, attraversa i campi con Tab, cambia
   solo la nota, salva. I due numeri restano identici.
5. **Saldo negativo da telefono.** Saldo −250 €: apri, scrivi ± e 300,50. Salvato **−300,5**. Il patrimonio scende di
   50,50 €.
6. **Zero e vuoto.** I cinque scenari delle tasse trattenute del § 4.3, letti nel payload. Commissione salvata 2 €,
   svuotata o portata a 0: dopo il salvataggio l'operazione non ha commissione.
7. **Dividendo.** 3000 unità, ritenuta totale 10 €. Cambia solo la nota: salvati 10 €, non 0,0033 × 3000 = 9,90 €.
   Cambia solo il lordo per unità: la ritenuta resta 10 €. Porta le unità a 1500: ritenuta 10 / 3000 × 1500 = 5 €.
8. **Fondo di emergenza.** Scrivi 2500,50: il campo mostra 2.500,50, anteprima e salvataggio usano 2500,5 (D-VI7).
9. **Vendi tutto** (posseduti 15):
   - Vendi tutto, Tab, la disponibilità diventa 20: salvataggio bloccato con il messaggio di D3;
   - Vendi tutto, incolla `12,5`, disponibilità 20: resta 12,5 e si salva;
   - Vendi tutto, scrivi `1,5,0`: salvataggio bloccato;
   - Vendi tutto, disponibilità 20, di nuovo Vendi tutto: quantità 20.
10. **Invio senza uscire.** Commissione `1,5,0` e Invio dal campo: nessuna scrittura. Lo stesso con il campo in una
    sezione poi richiusa: la sezione si apre e il fuoco va sul campo.
11. **Rate** (D-VI8). Rate manuali 50 e −20: salvataggio bloccato sulla seconda. Totale 70, rate 50 e 20: due righe da
    −50 e −20 €. Totale 300, rate 100, 100 e 90: bloccato, somma 290; con «Usa la somma» si salvano 290 €. Totale 100,
    «Genera campi rate» per 3: 33,33 · 33,33 · 33,34.
12. **Scelta della lettura.** Prezzo 80 €, incolla `1,234` nella quantità: due pulsanti, 1,234 × 80 = 98,72 € e
    1234 × 80 = 98.720,00 €. Invio non salva. Toccato il primo, si salva 1,234. Digitato, `1,234` si salva senza domande.

### 6.3 Casi indipendenti di Codex

1. **Acquisto.** 2,5 quote a `40.20`, commissione `1,50 €`. Salvati 2,5 · 40,2 · 1,5. Controvalore 2 × 40,20 + 20,10 =
   **100,50 €**; addebito sul conto di regolamento 100,50 + 1,50 = **102,00 €**.
2. **Saldo bancario** `2 500,50- €` con lo spazio stretto non separabile. Salvato **−2500,5**.
3. **Due celle.** Commissione esistente 2 €. Incolla `1` e `50` in verticale: nessuna scrittura, commissione ancora 2 €.

## 7. Verifiche

- **Vitest** `__tests__/numberInput.test.ts`: tutto § 6.1, le funzioni di `NumberDraft` (ogni riga della tabella del
  § 4.1), il giro completo (mostrare e rileggere rende lo stesso numero) su E, P, % e N, la sequenza del § 4.5. I casi
  6.2.7 e 6.2.8 su funzioni pure estratte da `DividendDialog` e in `firePlan`.
- **Componente**: valore non toccato, scrittura dell'app, ±, incolla e trascina, messaggio all'uscita e non durante,
  `aria-*`.
- **E2e**, contesto Playwright `it-IT` **e** `en-US`, `--lang` compreso. Si legge il documento nell'emulatore, non la
  pagina. L'incolla usa gli appunti veri e Ctrl+V, non `fill`; con più celle si verifica che il documento non cambi. Prima
  della correzione il caso 6.2.1 in inglese deve fallire con 125 e 8040.
- 20 file e2e leggono `toHaveValue('…')` o il ruolo `spinbutton`: diventano testo italiano e `textbox`.
- **Regola lint** in VI3c, su `components/` e `app/`: vieta `type="number"` negli elementi `Input` e `input` (non negli
  assi di Recharts), salvo un elenco di anni, età, mesi e conteggi.
- **iPhone di Giorgio**, sull'anteprima della PR: virgola in Previdenza, Spese e Operazioni; incolla dalla banca e di due celle; ±;
  data accanto ad Anno fiscale. Android, se disponibile.
- **Mac**: `perf:build` + `perf:budget`, `mobile:budget`, sguardo a 1440 e 390.

## 8. Task

Una PR ciascuna, in quest'ordine, Codice Claude e Review Codex. La divisione di VI3 è D-VI9.

| Task | Contenuto | Dipende da | Casi ed e2e propri |
| --- | --- | --- | --- |
| **VI1** | `readNumber`, `NumberDraft`, `NumberField`, aiuto zod, data § 4.8. Previdenza, Spese, **Piano dei budget completo** (`budgetPlanDraft`, `BudgetPlanDialog`, `IncomeTargets`, `PlanAmountField`) | specifica approvata | § 6.1; 6.2.2, 6.2.10, 6.2.11; 6.3.3 sulla commissione di una spesa; un budget con testo illeggibile |
| **VI2** | Patrimonio, operazioni, calcolatore tasse, snapshot, dividendi | VI1 | 6.2.1, 6.2.3, **6.2.4**, 6.2.5, **6.2.6**, 6.2.7, 6.2.9, 6.2.12; 6.3.1–3 |
| **VI3a** | Allocazione, Accumulo, Obiettivi, centri di costo | VI2 | tre target da 33,3333 salvati interi; registrazione a mano vuota, zero e valida; quota % ↔ quote |
| **VI3b** | FIRE, Monte Carlo, Proiezione, Impostazioni | VI2 | 6.2.8; 60.000 simulazioni rifiutate; sequenza del § 4.5 senza esecuzioni né scritture; correlazione −0,25 |
| **VI3c** | Buste paga; via le letture duplicate; lint; guida `convenzioni.md` | VI3a, VI3b | importo illeggibile che resta visibile e blocca; nessun `type="number"` fuori elenco |

VI3a e VI3b non dipendono l'una dall'altra: l'ordine si può invertire, ma una alla volta.

**PD1** (previdenza-desktop) parte dopo VI1: entrambe toccano `PensionValueDialog`. VI1 cambia il campo e il salvataggio,
PD1 aggiunge solo le istruzioni (D-PD4). Il § 2 di quel dossier escludeva la finestra intera: la frase è precisata in
questa PR. VI2 e VI3 non bloccano PD1. VI2 tocca `TransactionDialog`, appena cambiato dalla #350: i suoi test restano verdi.

## 9. Punti aperti

- **P1** — Chiuso: D-VI6–9 confermate il 23/12 (§ 5.2).
- **P2** — Che cosa legge Safari sull'iPhone di Giorgio nel campo di oggi (primo campo dello schizzo). Non cambia la
  soluzione; serve a descrivere il difetto e il controllo di accettazione.
- **P3** — Cifre già salvate sbagliate: la specifica non le cerca. Se P2 mostra una cifra cento volte più grande, si
  propone un controllo a parte. Vale anche per rate negative e registrazioni a 0 € già salvate.
- **P4** — Chiuso: RE5 e RE6 di `doc/fire-ipotesi/README.md` sono aggiornate in questa PR. Il codice le segue con VI3b.
- **P5** — Eventi `paste` e `drop`, spazi e terminatore finale su Safari e Android: da provare sull'anteprima di VI1. I
  browser fuori da Chromium non sono stati provati. **Esito iPhone, 23/12/2026** (iOS 18.7, lingua en-GB, il campo vero in
  una pagina di prova aperta nell'app Claude, che usa lo stesso WebKit di Safari): virgola, importo della banca, due
  celle, una cella con l'a capo finale, «1,234» ambiguo e ± danno il risultato atteso, con `paste` seguito da
  `insertFromPaste`. La data resta nella sua colonna. D-VI6 resta com'è. Da provare: `drop`, Safari come app, Android.

## 10. Criteri di accettazione

1. Ogni caso del § 6 dà il risultato scritto, in un browser italiano e in uno inglese.
2. Nessun campo del § 2.3 usa `type="number"`; nessun testo illeggibile diventa vuoto, zero o `NaN`.
3. Aprire e salvare senza toccare una cifra non la cambia, comprese quelle derivate (§ 4.2).
4. Sull'iPhone la virgola e il negativo si scrivono dal tastierino e la data non esce dalla colonna.
5. Nessun incolla di più celle scrive qualcosa, e nessuna unità estranea si perde in silenzio.
6. L'app non arrotonda e non corregge in silenzio ciò che l'utente ha scritto.

## 11. Recepimento della prima critica

Critica di Codex del 23/12/2026 su `cd9d73d1`. Ogni rilievo è stato riverificato sul codice o in Chromium 1243.

| Rilievo | Esito | Dove | Nota |
| --- | --- | --- | --- |
| B1 incolla di più celle | recepito | § 4.1 | Precisazione: in Chromium il campo di testo riceve «1 50», non «150». Il rischio resta, perché `1` e `500` diventano «1 500» |
| B2 unità | recepito | § 3 | |
| B3 identità del valore | recepito | § 4.2 | Trovate altre quattro trasformazioni. Il fondo a euro interi è scritto in RE5 e RE6: tenere i centesimi cambia RE6: Giorgio ha confermato (D-VI7) |
| B4 stato del componente | recepito | §§ 4.1, 4.4 | In `BudgetPlanDialog` e `IncomeTargets` il blocco esiste già; in `PayslipFieldsPanel` manca |
| C1 grammatica | recepito | § 3 | |
| C2 precisione | recepito | § 3 | |
| C3 censimento | recepito | § 2.3 | 113 righe in 38 file, 109 campi in 36 componenti |
| C4 vuoto e zero | recepito | § 4.3 | Trovato in più: la commissione di un'operazione non si toglie in modifica |
| C5 limiti | recepito | § 4.7 | |
| C6 Vendi tutto | recepito | §§ 4.4, 6.2.9 | |
| C7 simulazioni | recepito | § 4.5 | |
| Casi indipendenti | recepiti | § 6.3 | |
| Organizzazione | recepita | § 8 | D-VI9 |
| D1 · D2 · D3 · D4 | decise da Giorgio | § 5.2 | D-VI6 · D-VI7 · D-VI8 · D-VI9 |

## 12. Review del codice di VI1 (Codex, giro 1, 23/12/2026)

Sette rilievi bloccanti sulla PR #367, tutti verificati e corretti, ognuno con un test che fallisce sul codice di prima.

| Rilievo | Correzione |
| --- | --- |
| 1 · € / % annullava il rifiuto di più celle | `rereadDraft` conserva il motivo `cells` |
| 2 · Annulla perdeva l'ambiguità di un incolla precedente | si ricordano tutti gli incolla (`restoresPaste`) |
| 3 · il riepilogo del piano usava una cifra illeggibile | stato `unread-budget`: verdetto neutro, scarto «—», niente barra né margine |
| 4 · numero di rate svuotato e poi disattivato | si controlla solo con le rate accese; lo stesso per giorno e volte di una ricorrenza |
| 5 · riaprire una spesa poteva cancellarne la commissione | la lettura della commissione vale solo per quell'apertura |
| 6 · scrivere l'ultima rata prima delle altre | le posizioni mai scritte sono vuote (`shownInstallments`) |
| 7 · 2,5 rate accettate | numero intero da 2 a 60 |

Non bloccanti: «12-50» con ± ora resta illeggibile. Mese / Anno: riscrivere la stessa cifra continua a valere come
«non modificata» (D-PB22, comportamento precedente a VI1): da decidere in quel dossier se si vuole altro.

Secondo giro (24/12, `fc525dd..7fce25b`): approvabile, sette su sette chiusi. Il suggerimento sulle 61 rate è recepito:
«Genera campi rate» rifiuta subito un numero fuori da 2–60 o non intero.

## 13. Esito di VI2 (25/12/2026)

Finestre passate a `NumberField`: operazione, strumento (composizione, PMC da più broker e quote degli intestatari
comprese), calcolatore tasse, snapshot a mano, dati di prova, pagamento, inflazione della cedola. Restano numerici solo
gli anni della cedola a scalini, l'anno dello snapshot e il numero di mesi dei dati di prova.

- Casi del § 8 in `e2e/importiStrumentiCases.ts`, eseguiti in un browser italiano e in uno inglese.
- «Vendi tutto» con la disponibilità che cambia (6.2.9, primo e quarto punto) resta in `e2e/assets.movements.spec.ts`.
- La ritenuta proposta su un pagamento nuovo ha otto decimali, quanti ne mostra il campo; prima ne aveva quattro.
- Trovato e non corretto, fuori da questa task: in modifica di un'operazione il conto di regolamento e la nota non si
  possono togliere, per lo stesso motivo della commissione (una chiave assente lascia il valore di prima). Letto nel
  codice (`lib/server/assetTransactionUseCase.ts`), non provato nell'app.
- Corretto lungo la strada, difetto precedente a VI2: in una finestra lunga (strumento) mettere il focus su un campo in
  basso faceva scorrere tutta la finestra, con l'intestazione fuori vista. Ora scorre solo il corpo
  (`components/ui/responsive-modal.tsx`); il caso della composizione lo verifica.

## 14. Review del codice di VI2 (Codex, giro 1, 26/12/2026)

Cinque rilievi bloccanti e due no sulla PR #390 (`59977caf`), tutti verificati e corretti. I test nuovi falliscono sul
codice di prima.

| Rilievo | Correzione | Test |
| --- | --- | --- |
| 1 · il nominale cambia sotto la modifica di un'operazione e 975 € diventano 97,50 € | prezzo e modo di leggerlo si fissano all'apertura (`priceConvention`); se cambiano nominale, ISIN, indicizzazione o valuta il salvataggio si ferma e la finestra chiede di riaprire, anche per un'operazione nuova | `bondPricing`, e2e `assets.movements` |
| 2 · «1,234» incollato in un saldo perde le due letture passando a ETF | la bozza ricorda l'incolla (`pasted`) qualunque sia stato il motivo del rifiuto | `numberInput`, e2e `importi.strumenti` |
| 3 · «50%» di un intestatario diventa 50 quote cambiando tipo | la forma delle quote si fissa alla prima cifra scritta: il 50% resta 50%, e su 200 quote ne vale 100 | `assetFigures`, e2e `importi.strumenti` |
| 4 · «1.000 €» accettato come nominale in USD | il nominale si rilegge al cambio di valuta | `assetFigures`, e2e `importi.strumenti` |
| 5 · il lordo unitario perde cifre salvando solo la nota | il lordo torna come è stato letto, senza arrotondarlo (`openDividend`) | `dividendFigures` |
| 6 · una composizione nascosta blocca il salvataggio | non si chiede e non si salva; resta quella già sul documento | e2e `importi.strumenti` |
| 7 · tre righe da 33,33% rifiutate | la somma si confronta in decimillesimi interi (`isWholeSum`) | `assetFigures` |

Per i rilievi 2, 3 e 4 c'è anche una regola sola a valle: `draftProblem` legge ciò che l'utente ha scritto con la regola
del momento del salvataggio, non con quella di quando è stato scritto. Il calcolatore del PMC da più broker aveva lo
stesso difetto del rilievo 4 sui prezzi: le sue righe si rileggono allo stesso modo.

Secondo giro (26/12, `8486b15`): quattro chiusi su cinque. Sul rilievo 1 restava scoperto un ISIN **sostituito** con un
altro: `priceConvention` ne guardava la presenza e non il valore. Ora l'ISIN fa parte della convenzione, per ogni tipo di
strumento, e il test copre la sostituzione. Per D-WF-27 non c'è un terzo giro: sul merge decide Giorgio.

Giro sul Mac (26/12, `a4e3740`): prima schermata identica a main e nessun difetto nuovo nell'aspetto; tre pagine oltre il
tetto di peso, riportate sotto rendendo pigre le finestre con un importo (`doc/guide/velocita.md`, nota del 26/12). Se il
codice di una finestra non arriva, un avviso lo dice e offre «Riprova» (`components/dialogs/WindowLoadNotice.tsx`, e2e
`assets.movements`). Queste modifiche sono successive alla review di Codex.

## 15. Esito di VI3a (27/12/2026)

Finestre passate a `NumberField`: in Allocazione i target (classi, sottocategorie, strumenti, liquidità fissa), la
regola (ordine minimo e soglia personalizzata), il piano e la revisione, lo zainetto, il modello, la composizione
ideale, la registrazione a mano di una riga del PAC (Questo mese e Calendario) e la procedura del PAC; in Traguardi il
traguardo, la quota di uno strumento e il Dettaglio; il tetto di un centro di costo. Resta numerico il numero di mesi
del PAC, fuori perimetro.

Cose che cambiano per chi usa l'app, oltre alla virgola:

- Tre righe da 33,33% ora si salvano anche nei target, nel modello e nel PAC: la somma si confronta in decimillesimi
  con lo scarto di 0,01 (`isWholeSum`, la stessa regola di VI2).
- La soglia personalizzata della regola si applica fra 0,5 e 50; fuori, il campo lo dice e la regola non cambia.
- Un importo di traguardo a zero o negativo è un errore sul campo; prima il bottone era spento o il dato cadeva.

Casi del § 8 in `e2e/importiAllocazioneCases.ts`, eseguiti in un browser italiano e in uno inglese.

Peso (build cloud contro main `93319f3`): `/dashboard/traguardi` 833,1 → 839,2 KB gz, tetto alzato a 840
(`doc/guide/velocita.md`, da confermare). `/dashboard/allocation` 718,5 → 725,3: già oltre il tetto di 688 su main,
tetto non toccato.

## 16. Esito di VI3b (27/12/2026)

Passati a `NumberField`: «Il mio piano» (spesa, SWR, fondo di emergenza, lordo delle pensioni), il flusso datato,
«E se…» (importi dell'evento e sensibilità), Dopo il FIRE e Proiezione (parametri e pesi), in Impostazioni la RAL dei
familiari, il tasso senza rischio, l'imposta di bollo, gli scaglioni, le ipotesi di mercato e le correlazioni, e i
limiti della composizione ideale (finestra Obiettivi). Restano numerici anni, età e mesi.

Cose che cambiano per chi usa l'app, oltre alla virgola:

- Il fondo di emergenza scritto a mano tiene i centesimi (D-VI7, al posto di RE6); quello ricavato dalla vecchia quota
  resta all'euro.
- Simulazioni fuori da 1.000–50.000: errore e «Prova» spento, niente più correzione silenziosa.
- In Impostazioni una cifra che non si legge ferma «Salva», apre la sua scheda e porta lì il cursore.
- In «E se…» «Aggiungi al piano» è spento se la cifra dell'evento non si legge.

Regole in `lib/utils/fireFigures.ts` e `lib/utils/settingsFigures.ts`. Casi in `e2e/importiFireCases.ts`, in un browser
italiano e in uno inglese. I limiti della composizione ideale non hanno un caso e2e.

Peso (build cloud contro main `4c66ce8`): tetti di FIRE, Impostazioni e Traguardi alzati a 881, 685 e 841
(`doc/guide/velocita.md`, confermati da Giorgio il 27/12).

### Correzioni dalla review di VI3a–VI3c (27/12/2026, D-VI10)

Verdetto: approvabile dopo R1; nessun salvataggio trovato che cambi una cifra non toccata.

| Rilievo | Correzione |
|---|---|
| R1: un testo illeggibile superato da un altro campo (l'inflazione sposta la stima delle obbligazioni) fermava «Salva» e segnava la scheda | Quando il mercato cambia, `settingsDraftReducer` scarta i testi il cui campo mostra ormai un'altra cifra |
| R2: «Prova» degli obiettivi calcolava con l'ultima cifra letta di un limite illeggibile o oltre 100 | «Prova» si spegne e il risultato sparisce (`findObjectivesLimitProblem`, la stessa regola di «Salva») |
| R3: «Salva il piano» poteva nominare un campo e mettere il cursore su un altro | `buildPlanPayload` dà messaggio e `fieldId` dallo stesso controllo |

## 17. Esito di VI3c (27/12/2026)

Passati a `NumberField`: revisione e dettaglio del cedolino, cedolino a mano, rimborso Sell to Cover, cifre della CU,
residenza con aliquote scritte, importo di una voce attesa. Tolti i lettori doppi (`parseAmountInput`,
`parseCuAmount`, `monteCarloSummary.parseItalianNumber` con `formatInputAmount`). Regola lint in `eslint.config.mjs`;
le eccezioni (anni, età, mesi, conteggi) si dichiarano riga per riga.

Cose che cambiano per chi usa l'app, oltre alla virgola:

- Nella revisione un importo illeggibile o svuotato resta nel campo e spegne «Salva»; prima tornava al valore di prima.
- Gli importi nei campi si leggono col punto delle migliaia (D-SM1): «2.500», non «2500,00».
- Nelle cifre della CU «44.98» ora vale 44,98; prima era rifiutato.

Casi in `e2e/importiBusteCases.ts`, in un browser italiano e in uno inglese: la revisione del cedolino. Il cedolino a
mano, la residenza e la voce attesa non hanno un caso e2e sull'illeggibile.

Trovato, non toccato: `e2e/buste-paga.anno-fiscale.spec.ts` è rosso anche su main (si aspetta le aliquote di Torino
del 09/12 «presunte»; il file dati è del 22/12). Senza quelle tre righe lo scenario passa intero.

Peso: tetto di `/dashboard/buste-paga` alzato a 701 (`doc/guide/velocita.md`, confermato dal proprietario il 27/12).
