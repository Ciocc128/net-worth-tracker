# Virgola negli importi

```
Categoria: Critico e diffuso
Motivo: un campo può salvare una cifra diversa da quella scritta (§ 2.1) in patrimonio, operazioni, spese,
        dividendi, allocazione e FIRE. 113 `type="number"` in 36 componenti e 9 funzioni di lettura diverse (§ 2.2).
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex (sessione nuova)
Verifica: casi a mano (§ 6), Vitest, e2e nelle due lingue del browser, prova su iPhone.
```

Scritta il 23/12/2026 su `1672f51c` (PR #350 unita). Card Todoist `6j9PRvJJFw4pQ8xJ`. Giorgio ha confermato le decisioni
del § 5 il 23/12/2026; la critica di Codex è da fare. Schizzo oggi/proposta con un campo da provare:
<https://claude.ai/artifact/K4HZMv9N5a4HPvrGRmvmhE>.

## 1. Obiettivo e perimetro (AFU)

Sul telefono il tastierino offre la sola virgola e il campo accetta il solo punto. Chi scrive un numero deve poter usare
la virgola su ogni dispositivo, rileggere ciò che l'app ha capito e non salvare mai una cifra diversa.

**Casi d'uso**: scrivere «1234,50» dall'iPhone; incollare «1.234,50 €» dalla banca o «1,234.50» da un foglio in
inglese; correggere una cifra già salvata; scrivere un saldo negativo; svuotare un campo facoltativo.

**Incluso**: ogni campo in cui si scrivono importi, quantità, prezzi, coefficienti e percentuali (§ 2.3) e la data che
si sovrappone ad «Anno fiscale» nello screenshot della card (§ 4.6).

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

Il worker ripete il conteggio con `grep -rnE 'type="number"|inputMode' components app` prima di ogni task: un campo che
manca qui si aggiunge alla tabella, non si salta.

## 3. Regola di lettura

Una funzione sola, `readNumber(text, { kind, signed })` in `lib/utils/numberInput.ts`, pura e senza dipendenze
dal browser. Ritorna `empty`, un valore oppure il motivo del rifiuto (`unreadable`, `ambiguous`, `decimals`, `negative`).
**Accetta solo i testi con una lettura sola.** Nell'ordine:

1. Toglie gli spazi ai lati, un `€`, `EUR` o `%` in testa o in coda; `−` e `–` valgono `-`. Un'andata a capo o una
   tabulazione interna è `unreadable` (due celle incollate).
2. Il segno sta in testa o in coda («50,00-» delle banche), mai da entrambe le parti. `-0` è 0.
3. Virgola unica: decimale. «,5» è 0,5 e «5,» è 5.
4. Punti o spazi (anche non separabili) che dividono gruppi esatti di tre, primo gruppo da 1 a 3 cifre senza zero
   iniziale: migliaia. Punti e spazi non si mescolano.
5. Virgole a gruppi di tre seguite da un punto decimale («1,234.50»): formato inglese, accettato.
6. Punto unico che non forma un gruppo di tre («12.5», «0.125», «1234.50»): decimale.
7. **Un solo punto con esattamente tre cifre dopo** («1.234»): in E e N sono migliaia; in P e % è `ambiguous`.
8. Decimali oltre il massimo (E 2, % 4, P 8, N 0): `decimals`, mai un arrotondamento.
9. Un negativo in un campo senza ± è `negative`. Oltre 12 cifre intere, esponenti, lettere, parentesi e ogni altro
   testo sono `unreadable`.

## 4. Comportamento del campo (ATE)

### 4.1 Componente

`components/ui/number-field.tsx`, `NumberField`: `type="text"`, `autoComplete="off"`, `inputMode="decimal"` (`numeric`
per N). Riceve `value: number | null`, `kind`, `signed`, `unit`, `placeholder`, `disabled`, `id`, `aria-*` e la `ref`.
Nasce da `PlanAmountField`, che diventa un suo uso. Resta un modulo leggero, senza librerie nuove.

- **Fuori dal campo**: formato italiano con le migliaia (D-SM1). E senza decimali se intero, altrimenti due; P e % con i
  decimali che servono, fino al massimo. Mai notazione esponenziale (`String(1e-8)` la produce).
- **Nel campo**: solo cifre e virgola, tutto selezionato all'ingresso, come oggi nel Piano dei budget.
- **Mentre si scrive** nessun errore: «12,» e «1.23» sono passaggi. Il messaggio compare all'uscita o al salvataggio.
- La rotella e le frecce non cambiano più la cifra. `MonteCarloMarketTile` tiene le sue frecce.

### 4.2 Valore salvato e non toccato

Aprire, entrare, uscire e salvare **rende il numero di partenza identico**, anche se ha più decimali di quelli mostrati.
Il testo si rilegge solo se è diverso da quello che il campo ha messo all'ingresso. Un prezzo 97,3872612345 mostrato
come 97,38726123 resta 97,3872612345. Restano gli arrotondamenti che un dialog fa di proposito prima di riempire il
campo (`PensionValueDialog` ai centesimi).

### 4.3 Vuoto, zero, illeggibile

Tre stati distinti fino al salvataggio. Vuoto conserva il significato che ha oggi in ogni campo (assente, obbligatorio,
valore predefinito). Zero è una cifra e segue i limiti del campo. Illeggibile **blocca il salvataggio**: bordo rosso,
`aria-invalid`, messaggio sotto il campo legato con `aria-describedby`, focus sul primo campo sbagliato.

| Motivo | Messaggio |
| --- | --- |
| `unreadable` | Non riesco a leggere la cifra. Scrivila come 1234,50 |
| `ambiguous` | Scrivi 1234 oppure 1,234 (con le cifre digitate) |
| `decimals` | Al massimo due decimali (quattro, otto; «Scrivi un numero intero» per N) |
| `negative` | Non può essere negativo |

### 4.4 Collegamento ai form

- **react-hook-form**: `Controller` al posto di `register(…, { valueAsNumber: true })`. Il form tiene
  `number | null | { bad: motivo }`; un aiuto zod `numberFieldSchema({ required, min, max, … })` trasforma `bad` in un
  errore e lascia i messaggi e i limiti di oggi. **`NaN` non rappresenta più nulla**: via i `.or(z.nan())` di questi
  campi.
- **Stato locale**: il genitore riceve la lettura, non la stringa. Spariscono `parseFloat(…) || 0` e le copie di § 2.2
  usate per ciò che si scrive. `parseItalianAmount` resta per i PDF, `expenseImport.parseItalianNumber` per i CSV.
- **Simulazioni dal vivo** (E se…, Monte Carlo, Proiezione, piani): finché il testo non si legge vale l'ultima cifra
  buona. Dove una modifica si salva da sola, si scrive solo una lettura valida.
- `setValue` da codice («Vendi tutto», tassa stimata, «Usa» della media, scelta del fondo) aggiorna il testo mostrato.
  «Vendi tutto» tiene D3 di [fix-movimenti](../rendimenti-review/fix-movimenti.md): conta come cifra digitata solo un
  tasto vero, non l'uscita dal campo.
- Limiti `min` e `max` oggi solo nativi passano nello schema o nel controllo di salvataggio: con `type="text"` il
  browser non li applica più. Il worker li elenca nella PR, campo per campo.
- Esempi nei campi con la virgola: `es. 85,1234`, `0,20`, `333,41`, `26,00`.

### 4.5 Segno

Il tastierino decimale dell'iPhone non ha il meno. Con `signed` e puntatore a tocco (`pointer: coarse`) compare a
sinistra un pulsante `±` di 44 px, nome accessibile «Cambia segno». A campo vuoto prepara il meno per la cifra che
segue. Con il mouse non compare: c'è la tastiera.

### 4.6 Data su «Anno fiscale»

Nello screenshot (3x) il campo data è largo circa 204 px in una colonna di circa 178 ed è alto 46 px invece di 36: la
differenza coincide con padding e bordo (24+2 e 8+2), cioè iOS non applica `box-sizing: border-box` all'aspetto nativo.
È una deduzione dalle misure, da confermare sul telefono. Correzione: `appearance-none` sul volto a tocco di
`components/ui/date-field.tsx`, con testo allineato a sinistra. Il selettore a rotella di iOS deve restare (D-CD1).

## 5. Decisioni

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-VI1 | Campo di testo con una lettura unica: virgola e punto accettati dovunque | Tenere `type="number"` e fissare la lingua: né Chromium né Safari la prendono dalla pagina. Convertire il tasto virgola in punto: non copre l'incolla | La cifra non dipende più dal browser |
| D-VI2 | Migliaia fuori dal campo, cifre semplici mentre si scrive | Migliaia mentre si scrive: il cursore salta. Mai migliaia: contro D-SM1 | Comportamento già provato nel Piano dei budget |
| D-VI3 | «1.234» vale 1234 negli importi; in quantità, prezzi e percentuali il campo chiede | Sempre migliaia o sempre decimale: un errore di mille volte in silenzio | In euro i decimali sono due, nelle quote no |
| D-VI4 | Pulsante ± sui dispositivi a tocco, nei soli campi che ammettono il negativo | Tastiera completa: ha il meno, ma perde i tasti grandi. Nessun pulsante: il negativo resta impossibile | Un tocco, solo dove serve |
| D-VI5 | Un testo illeggibile blocca il salvataggio, anche nei campi facoltativi | Trattarlo come vuoto o zero, come oggi | Una commissione non sparisce in silenzio |

## 6. Casi attesi

Calcolati a mano dalle regole del § 3, cifre inventate. Chi critica prepara in modo indipendente i 2–3 casi di
accettazione previsti dal [flusso critico](../workflow-classificazione.md) e controlla questi.

### 6.1 Lettura

| Testo | E | P |
| --- | ---: | ---: |
| `1234,50` · `1.234,50` · `1,234.50` · `1234.50` · `1 234,50 €` · `€ 1.234,50` | 1234,5 | 1234,5 |
| `1.234` | 1234 | ambiguous |
| `1,234` | decimals | 1,234 |
| `1.234.567` | 1234567 | 1234567 |
| `1.234.567,8` | 1234567,8 | 1234567,8 |
| `0.125` | decimals | 0,125 |
| `1234.567` | decimals | 1234,567 |
| `1.2345` | decimals | 1,2345 |
| `0,00000001` | decimals | 0,00000001 |
| `12,5` · `12.5` | 12,5 | 12,5 |
| `,5` · `5,` | 0,5 · 5 | 0,5 · 5 |
| `0` · `0,00` · `-0` | 0 | 0 |
| vuoto · soli spazi | empty | empty |
| `1.23.456` · `12,5,0` · `1,234,567` · `1e5` · `abc` · `(50,00)` · `12,50⇥30,00` | unreadable | unreadable |

`-50,00`, `50,00-`, `−50,00 €` e `-€ 50,00` valgono −50 con ± e `negative` senza. `-` da solo è `unreadable`. `10.000`
in N vale 10000. `12,5 %` in % vale 12,5 e `1.234` è `ambiguous`.

### 6.2 Dal campo al dato

1. **Operazione.** Compra 12,5 quote a 80,40 € con commissione 1,50 €, tutto con la virgola. Salvati 12,5 · 80,4 ·
   1,5. Controvalore 12,5 × 80,40 = 12 × 80,40 + 0,5 × 80,40 = 964,80 + 40,20 = **1.005,00 €**; la commissione
   resta una riga a parte. Oggi, browser in inglese: 125 × 8040 = 1.005.000 €, commissione 150 €.
2. **Valore del fondo.** Salvato 12.000 €. Incolla «12.345,60 €» in Aggiorna valore: salvato **12345,6**, il campo
   mostra «12.345,60», crescita 345,60 €. Oggi il
   campo legge 12,3456, che solo la validazione del browser ferma.
3. **Commissione illeggibile.** Compra 10 a 50 € con commissione «1,5,0»: nessuna scrittura, messaggio sotto
   Commissioni. Corretta in «1,50»: salvati 500 € e 1,50 €.
4. **Senza toccare.** Quantità 0,00000001 e prezzo di carico 97,3872612345: apri, attraversa i campi con Tab, cambia
   solo la nota, salva. I due numeri restano identici.
5. **Saldo negativo da telefono.** Saldo −250 €: apri, scrivi ± e 300,50. Salvato **−300,5**. Il patrimonio scende di
   50,50 €.
6. **Zero e vuoto.** Tasse trattenute stimate 26 €: `0` salva 0; il campo svuotato segue la regola di oggi
   (`resolveWithheldTaxToSend`). I due esiti non si confondono.

## 7. Verifiche

- **Vitest** `__tests__/numberInput.test.ts`: tutto § 6.1, i testi fuori e dentro il campo, il giro completo (mostrare
  e rileggere rende lo stesso numero) su E, P, % e N.
- **Componente**: valore non toccato, `setValue` da codice, ±, messaggio all'uscita e non durante, `aria-*`.
- **E2e**: casi 1–3 e 5 con il contesto Playwright `it-IT` **e** `en-US`, `--lang` compreso; si legge il documento
  nell'emulatore, non la pagina. Prima della correzione il caso 1 in inglese deve fallire con 125 e 8040.
- 17 file e2e leggono `toHaveValue('…')` o il ruolo `spinbutton`: diventano testo italiano e `textbox`.
- **Regola lint** in VI3: `type="number"` vietato in `components/`, salvo un elenco di anni, età e conteggi.
- **iPhone di Giorgio**, sull'anteprima della PR: virgola in Previdenza, Spese e Operazioni; incolla dalla banca; ±;
  data accanto ad Anno fiscale. Android, se disponibile.
- **Mac**: `perf:build` + `perf:budget`, `mobile:budget`, sguardo a 1440 e 390.

## 8. Task

Una PR ciascuna, in quest'ordine, Codice Claude e Review Codex.

| Task | Contenuto | Dipendenze |
| --- | --- | --- |
| **VI1** | `readNumber`, `NumberField`, aiuto zod, data § 4.6. Campi: Previdenza e Spese; `PlanAmountField` sul nuovo campo | specifica approvata |
| **VI2** | Patrimonio, operazioni, calcolatore tasse, snapshot, dividendi | VI1 |
| **VI3** | Allocazione, Impostazioni, FIRE, Obiettivi, centri di costo, Buste paga; via le letture duplicate; regola lint; guida `convenzioni.md` | VI2 |

VI1 si unisce **prima di PD1** (previdenza-desktop): toccano entrambe «Aggiorna valore». VI2 e VI3 non bloccano PD1. VI2
tocca `TransactionDialog`, appena cambiato dalla #350: i suoi test restano verdi.

## 9. Punti aperti

- **P1** — Chiuso il 23/12: D-VI1…D-VI5 confermate da Giorgio.
- **P2** — Che cosa legge Safari sull'iPhone di Giorgio nel campo di oggi (primo campo dello schizzo). Non cambia la
  soluzione; serve a descrivere il difetto e il controllo di accettazione.
- **P3** — Cifre già salvate sbagliate: la specifica non le cerca. Se P2 mostra una cifra cento volte più grande, si
  propone un controllo a parte.

## 10. Criteri di accettazione

1. Ogni caso del § 6 dà il risultato scritto, in un browser italiano e in uno inglese.
2. Nessun campo del § 2.3 usa `type="number"`; nessun testo illeggibile diventa vuoto, zero o `NaN`.
3. Aprire e salvare senza toccare una cifra non la cambia.
4. Sull'iPhone la virgola e il negativo si scrivono dal tastierino e la data non esce dalla colonna.
