# Pianificazione guidata dei budget dell'anno (dossier)

> Card Todoist «Pianificazione guidata dei budget» (p1, scadenza 31/12/2026). Schizzi e decisioni candidate nel thread
> «Guidare la pianificazione dei budget dell'anno» del 20 dicembre 2026; proposta **A** e decisioni D-PB1–D-PB12
> confermate dal proprietario lo stesso giorno alle 20:52 («Ok mi piace A»); D-PB13–D-PB16 sono scelte di dettaglio
> di questa specifica (§ 8).
>
> **Riferimento visivo vincolante** (WORKFLOW.md regola 8): https://claude.ai/artifact/CdN3oVhhfrVtmPzYoYNNvY,
> proposta A (§ «Proposta A» della pagina: la finestra a 1440, lo stato dopo «Adatta le variabili», le due schermate a
> 390). Le immagini sono nella cartella del progetto `pianificazione-budget/img/`, fuori dalla repo; le cifre sono
> inventate e tonde. Dove questo testo e uno schizzo sembrano dire due cose diverse vale il testo, e la differenza va
> segnalata al proprietario prima di implementarla.
>
> **Si appoggia a** doc/cashflow-revisione/README.md § 5.9 (la finestra «Tetto e budget», CF5) e a
> doc/guide/cashflow-budget.md (le regole che restano). Questo dossier cambia la finestra, non il mosaico né il
> verdetto di Tracciamento.

## 1. In breve

Oggi la finestra «Tetto e budget» è un modulo: un tetto scritto a caso, una riga per budget, un suggerimento solo nel
campo di una riga nuova. Diventa il **piano dell'anno**: il proprietario scrive il **risparmio che vuoi** dell'anno, le
**entrate** arrivano dallo storico (o le scrive lui), e la differenza è la **spesa possibile**, da cui viene il tetto
proposto. Sotto, **tutte** le categorie di spesa con la loro media degli ultimi 12 mesi accanto al campo del budget,
una barra che dice se il piano torna e un pulsante, «Adatta le variabili», che riduce in proporzione i budget variabili
finché torna.

```
Entrate dell'anno − Risparmio che vuoi = Spesa possibile
Spesa possibile − «fuori dal budget» (media) = Sotto il tetto  →  ÷ 12 = Tetto proposto
Budget del mese × 12 + Budget dell'anno + Senza budget (media) ≤ Sotto il tetto ?
```

## 2. Stato di partenza

Letto sul codice di `main` 67344bf (2026-12-20).

- **La finestra** `components/cashflow/budget/TettoEBudgetDialog.tsx` (CF5), larga `lg` (720 px), aperta solo da
  `ExpenseTrackingTab` (matita del mosaico e righe a 390), monta una bozza locale del documento intero: tetto,
  `items`, avvisi. Sezioni: Tetto del mese · Budget del mese · Budget dell'anno · Obiettivi di entrata · Avvisi soglia.
  «Salva» è spento senza modifiche, con un campo non valido o con i budget del mese di categoria oltre il tetto
  (`validateBudgetAllocation`). Il salvataggio è `saveBudgetConfig` (sostituzione intera del documento
  `budgets/{uid}`) in `ExpenseTrackingTab.saveBudgetWindow`.
- **Il suggerimento** (`getDefaultAmount`, `lib/utils/budgetUtils.ts`) esiste solo nella riga nuova: il primo anno
  solare **prima dell'anno di oggi** con spesa sulla voce, totale (budget annuale) o ÷ 12 (mensile), sulle righe di
  `budgetSuggestionWindow` (anni interi dal limite dello storico all'anno scorso). **Difetto**: a dicembre 2026,
  pianificando il 2027, legge il 2025.
- **La misura di una voce** (`getActualForItem`): somma di `Math.abs(amount)` delle righe che passano
  `countsTowardBudget` (niente giroconti, niente righe «fuori dal budget») e che corrispondono alla voce (per categoria:
  ogni riga della categoria, rimborsi compresi in valore assoluto; per tipo: solo righe negative di quel tipo).
- **Nessun legame** tra tetto, entrate e risparmio; gli «Obiettivi di entrata» (`kind: 'income'`) sono mensili per
  categoria e nessuna pagina li mostra. **Nessun anno**: i budget valgono da quando si salva.
- **I totali mensili** (`expense-totals`, doc/totali-mensili) non distinguono `excludeFromBudget`: una media per il
  budget non si può leggere da lì senza sbagliare (§ 5.2).
- **Il risparmio** di Tracciamento è `entrate − spese` (`buildTotals` in `tracciamentoSummary.ts`; spese = ogni tipo
  tranne entrata e giroconto, in valore assoluto). Un bonifico verso un investimento è un giroconto: resta risparmio.

## 3. Obiettivo e perimetro

**Obiettivo**: pianificare l'anno partendo dal risparmio voluto, con lo storico accanto a ogni cifra, in un posto solo
che serve anche per le correzioni durante l'anno.

**Incluso**

- La finestra rifatta (nome, larghezza, testa del piano, barra, tabella delle categorie, «Adatta le variabili»).
- Un campo salvato nuovo per anno: entrate, loro origine, risparmio voluto e suo modo (§ 5.1).
- Le medie degli ultimi 12 mesi chiusi per categoria e sottocategoria, e la correzione del suggerimento di dicembre.

**Escluso** (D-PB11, D-PB12)

- L'avanzamento del risparmio verso l'obiettivo in Tracciamento, nella vista dell'anno e nelle email: card a parte.
- Un piano programmato dal 1° gennaio (D-PB10): i budget valgono da quando si salva, come oggi.
- Togliere gli Obiettivi di entrata; partire dalle Buste paga per le entrate.
- Lo storico del piano (`budgetHistory` non lo copia: il piano è già per anno).

## 4. Casi d'uso

1. **Dicembre, il piano del prossimo anno.** Apre la matita del mosaico: la finestra dice «Piano dei budget · 2027».
   Le entrate sono già proposte dagli ultimi 12 mesi; scrive 9.000 € di risparmio; la barra dice 1.800 € oltre; preme
   «Adatta le variabili», ritocca a mano Viaggi, usa il tetto proposto, «Salva il piano».
2. **Marzo, una correzione.** Riapre la finestra («Piano dei budget · 2027»): trova le cifre salvate a dicembre, alza
   Ristoranti di 20 € al mese e vede subito che il margine scende di 240 €.
3. **Entrate diverse dallo storico.** Cambia lavoro a gennaio: sceglie «A mano» e scrive 42.000 €; la spesa possibile
   e il tetto proposto si aggiornano.
4. **Spese a picchi.** Abbigliamento ha spese in 6 mesi su 12: la riga senza budget propone «all'anno» e «Usa
   1.200 €».
5. **Storico corto.** Un account con 5 mesi di spese: le medie sono su 5 mesi e lo dicono («media su 5 mesi»); le
   entrate proposte sono la media × 12.
6. **Nessuno storico.** Medie vuote («—»), entrate «A mano» preselezionato e vuoto: la finestra funziona come un
   modulo.
7. **Piano che non torna e salvato lo stesso.** Un anno con spese grosse previste: la barra resta ambra, «Salva il
   piano» resta acceso (D-PB8).

## 5. Regole di calcolo

Tutto in un modulo puro nuovo, `lib/utils/budgetPlan.ts`, con i suoi test (`__tests__/budgetPlan.test.ts`). Le cifre
sono euro; nessun arrotondamento salvo dove scritto.

### 5.1 Il piano salvato (D-PB2, D-PB3, D-PB13)

In `types/budget.ts`, sul documento `budgets/{uid}`:

```ts
export interface BudgetYearPlan {
  /** Entrate dell'anno, in euro: la cifra fissata al salvataggio, proposta o scritta. */
  income: number;
  /** 'history' = proposta dallo storico al salvataggio; 'manual' = scritta a mano. */
  incomeSource: 'history' | 'manual';
  /** Il risparmio voluto come scritto: euro o percentuale delle entrate. */
  savingsMode: 'amount' | 'percent';
  savingsValue: number;
  savedAt: Date;
}
// BudgetConfig
yearPlans?: Record<string, BudgetYearPlan>; // chiave 'YYYY'
```

- `saveBudgetConfig` riceve `yearPlans` tra le impostazioni e lo **riscrive intero** (il documento è sostituito: un
  piano di un altro anno passa com'era). `getBudgetConfig` lo legge e converte `savedAt`. Nessuna regola Firestore
  nuova (`budgets/{uid}` controlla solo `userId`); nessuna voce nuova nel registro dei backup (il documento c'è già).
- Il risparmio in euro: `savingsMode === 'amount'` → `savingsValue`; `'percent'` → `income × savingsValue / 100`.
  Il campo percentuale accetta 0–100 con un decimale.
- Un piano salvato con `incomeSource: 'history'` mostra la cifra salvata, non ricalcolata (D-PB3); la cella dice
  «proposta il {data}» e «Ricalcola» la sostituisce con la proposta di oggi.

### 5.2 La finestra dello storico (D-PB4, D-PB14)

- **Anno del piano** `planYear(now)`: l'anno di oggi; a dicembre l'anno dopo (D-PB10).
- **Mesi dello storico** `planHistoryWindow(now)`: i 12 mesi **chiusi** prima del mese di oggi, calendario italiano
  (oggi 20/12/2026 → da dicembre 2025 a novembre 2026). Una funzione di `lib/utils/expenseWindows.ts`, letta dalla
  finestra con `useExpensesInRange` (le **righe vere**, perché i totali mensili non sanno `excludeFromBudget`). Con
  Tracciamento su un mese dell'anno in corso le righe sono già in memoria quasi tutte.
- **Mesi coperti** `n`: i mesi della finestra dal primo mese con una riga qualsiasi dell'account (il primo mese con
  dati, `historyStart`) in poi, al massimo 12. `n = 0` → nessuno storico.
- **Sostituisce `budgetSuggestionWindow`**: anche il suggerimento di un budget per tipo o per sottocategoria aggiunto a
  mano legge la stessa finestra (corregge il difetto di § 2). `getDefaultAmount` e `budgetSuggestionWindow` escono, con i
  loro test spostati.

### 5.3 Medie per voce

Per ogni voce (categoria di spesa, sottocategoria, tipo) `buildVoiceHistory(voce, righe, finestra)` restituisce:

- `total` = la misura di oggi sulla finestra (`getActualForItem` ristretta ai mesi della finestra: stesse righe, stesso
  valore assoluto, stesso `countsTowardBudget`);
- `monthly` = `total / n`; `annual` = `n === 12 ? total : monthly × 12` (con `n < 12` la cella dice «media su n
  mesi»);
- `monthsWithSpending` = mesi della finestra con `total` del mese > 0; `peakShare` = mese più alto ÷ `total`.

**Categorie mostrate** (D-PB5): ogni categoria di tipo `fixed`, `variable` o `debt` con `total > 0` nella finestra,
**più** ogni categoria con un budget salvato (anche senza spesa). Ordine: `total` decrescente, poi nome. Le righe senza
categoria sono una riga «Senza categoria» non modificabile (solo media), se `total > 0`.

### 5.4 Mese o anno proposto (D-PB6)

Solo per una voce **senza budget**: «all'anno» se `monthsWithSpending ≤ 6` oppure `peakShare > 0,4`; altrimenti «al
mese». Con `n < 6` sempre «al mese» (troppo poco per dire). Una voce con budget tiene il suo periodo.

**«Usa X»** riempie il campo con la media arrotondata: al mese `round(monthly / 10) × 10`, all'anno
`round(annual / 50) × 50`; mai sotto 10 €. Non c'è «Usa» con media 0.

### 5.5 Entrate proposte (D-PB3)

- `incomeFromHistory` = somma delle righe `type === 'income'` della finestra (segno come salvato, come
  `calculateTotalIncome`), annualizzata come in § 5.3 (`n < 12` → `÷ n × 12`).
- Accanto: la media mensile (`÷ n`) e il totale dell'**ultimo anno solare chiuso** (l'anno prima di quello di oggi, da
  `useExpensesInRange` sullo stesso anno se la finestra non lo copre tutto; senza righe quell'anno la frase lo tace).
- Risparmio degli ultimi 12 mesi, per la nota della cella: `entrate − spese` della finestra (spese come Tracciamento),
  in euro e in percentuale delle entrate.

### 5.6 Il conto del piano (D-PB7, D-PB8)

```
S  = risparmio voluto (euro, § 5.1)
P  = entrate − S                                   spesa possibile
F  = spese «fuori dal budget» della finestra, annualizzate come § 5.3
L  = P − F                                          sotto il tetto
T* = floor(L / 12 / 10) × 10                        tetto proposto (mai < 0)
A  = Σ budget mensili di CATEGORIA × 12
   + Σ budget annuali di CATEGORIA
   + Σ annual delle categorie di spesa SENZA budget (incluse «Senza categoria»)
over = A − L
```

- **Solo le categorie entrano in A** (D-PB15): un budget per tipo o per sottocategoria è un limite dentro una
  categoria, non spesa in più; non si somma (stesso principio di D-CF3: il tetto non è la somma dei budget). Una
  categoria con un budget di sottocategoria e senza budget suo entra con la sua media.
- **Il tetto scritto** resta il campo di oggi. Accanto: «proposto T* €» con «Usa». Se `12 × tetto > L + 10`: frase
  «Il tetto lascia spendere {12 × tetto − L} € più del piano» (neutra, non ambra).
- **Verdetto della barra**:
  - `over > 0`: riga ambra «Alle medie degli ultimi 12 mesi spenderesti {A} €: {over} € oltre la spesa possibile. Per
    risparmiare {S} € servono {ceil(over / 12)} € in meno al mese.» con «Adatta le variabili». «Alle medie…» solo se
    nessun budget è stato toccato nella bozza; altrimenti «Con questi budget e le altre categorie alla loro media
    spenderesti {A} €: …».
  - `over ≤ 0`: riga neutra «Il piano torna: con questi budget e le altre categorie alla loro media spendi {A} € sotto
    il tetto, {−over} € di margine.»
  - `P ≤ 0` (risparmio ≥ entrate): riga ambra «Il risparmio supera le entrate.» e niente barra.
  - Entrate vuote: niente barra, niente verdetto; la tabella resta.
- **Salvare non dipende dal piano** (D-PB8): «Salva il piano» si spegne solo come oggi (nulla cambiato, campo non
  valido, budget mensili di categoria oltre il tetto) e con il risparmio non valido (negativo, percentuale > 100).

### 5.7 «Adatta le variabili» (D-PB9, D-PB16)

Solo con `over > 0`. `V` = le categorie con budget e `category.type === 'variable'`; `a_i` il loro budget sull'anno
(mensile × 12, annuale com'è); `Σa`.

1. Se `Σa ≤ over`: non tocca nulla; frase «I budget variabili non bastano: togli {over − Σa} € anche altrove.»
2. Altrimenti `k = 1 − over / Σa`; ogni budget diventa `round(b_i × k / 10) × 10` (b_i nel suo periodo), mai sotto 10.
3. Se dopo l'arrotondamento `over > 0`: togli 10 € (nel suo periodo) al budget con `a_i` più grande, ricalcola, ripeti
   finché `over ≤ 0`.

Scrive solo la bozza; «Annulla» la butta. Annuncio a lettore di schermo «Ridotti N budget variabili.». Fissi, debiti,
budget per tipo e sottocategoria non si toccano.

## 6. Interfaccia

### 6.1 La finestra a 1440 (D-PB1)

`ResponsiveModal` `width="xl"` (960 px), stessa apertura e stesso `returnFocusTo`. Titolo «Piano dei budget · {anno}»,
eyebrow «Cashflow», lettura «Parti dal risparmio che vuoi: quello che resta delle entrate è la spesa possibile. I
budget valgono da quando salvi.» Nell'ordine:

1. **Il piano dell'anno** (a destra «medie: da {mese anno} a {mese anno}»): tre celle Entrate − Risparmio = Spesa
   possibile (schizzo A). Entrate: `SegmentedPill size="sm"` «Dallo storico · A mano»; con «Dallo storico» il campo è
   tratteggiato e scrivere lo passa ad «A mano». Risparmio: pillola «€ · %», cella con il fondo `--outline-surface` e
   il bordo verde dello schizzo. Spesa possibile: cifra grande e la frase di `F`, `L`, `T*`.
2. **Come si divide la spesa**: a destra il campo del tetto con «proposto T* € · Usa». La barra (budget del mese × 12
   in `--hero-series`, budget dell'anno la stessa tinta più chiara, senza budget a tratteggio neutro, oltre a
   tratteggio `--warning`), la linea di `L` con l'etichetta sotto, la legenda con le cifre, la riga del verdetto.
   In Graphite l'«oltre» è nel blu del tema (niente ambra, DESIGN.md).
3. **Categorie di spesa**: tabella Categoria (chip del tipo) · Media al mese · Ultimi 12 mesi · Mesi con spesa ·
   Budget · Periodo (`SegmentedPill size="sm"` Mese · Anno) · «Sull'anno, vs media» (verde se sotto la media, testo
   normale se sopra, «= media» se uguale, «—» senza budget). Senza budget: campo vuoto «nessuno» e «Usa X» a sinistra;
   la proposta «picchi in pochi mesi: meglio all'anno» sotto il nome. Un chevron sul nome apre le sottocategorie
   (stesse colonne, rientrate) dove si mette un budget di sottocategoria. «Riparti dalle medie» (testo, in testa a
   destra) mette ogni categoria con budget alla sua media nel suo periodo. In testa alla tabella, se esistono, le
   righe dei budget per tipo («Tutte le variabili»), con «+ Budget per tipo» come oggi.
4. **Obiettivi di entrata** e **Avvisi soglia**: righe chiuse con la risposta a destra («2 obiettivi», «attivi a 50 ·
   75 · 90 · 100%»), si aprono sul posto con il contenuto di oggi.

Piede: «Annulla» · «Salva il piano» (l'unico pulsante pieno). Svuotare un campo di budget lo toglie (con l'armamento
di oggi solo se il budget era salvato: il × resta nel campo come icona).

### 6.2 A 390

`ResponsiveModal` a tutto schermo. Testa come sopra con la lettura corta «Parti dal risparmio che vuoi. I budget valgono
da quando salvi.» Sotto, una **striscia** fissa in alto durante lo scorrimento: Entrate · Risparmio · Oltre (o
«Margine»), cifre intere. Le tre celle una sotto l'altra, il tetto, la riga del verdetto con «Adatta le variabili»,
poi le categorie come schede (nome e chip, pillola Mese · Anno a destra; «media X/mese · Y/anno · k/12 mesi» e il
campo; «Usa X al mese/all'anno» sotto). Niente barra a 390 (la striscia e la riga bastano). Piede fisso con «Salva il
piano»; «Annulla» è la chiusura della finestra. Bersagli 44 px.

### 6.3 Parole

«Piano dei budget», «Entrate del {anno}», «Dallo storico», «A mano», «Risparmio che vuoi», «Spesa possibile», «sotto
il tetto», «Tetto proposto», «Adatta le variabili», «Riparti dalle medie», «Usa», «nessuno», «media su n mesi»,
«Salva il piano». Le cifre con le migliaia sempre separate (D-SM1), euro interi in tutta la finestra.

## 7. Piano

Due PR, una per task, entro il 31/12/2026.

| Task | Cosa | File |
| --- | --- | --- |
| **PB1** · Calcoli e dato salvato | § 5 tutto: `BudgetYearPlan` e `yearPlans` (tipo, lettura, scrittura intera), `planYear`, `planHistoryWindow` (+ uscita di `budgetSuggestionWindow` e `getDefaultAmount`, il suggerimento sulla nuova finestra), `buildVoiceHistory`, la proposta mese/anno e «Usa», le entrate proposte, il conto del piano e le sue frasi, `fitVariableBudgets`. Nessuna UI salvo il suggerimento della riga nuova di oggi sulla nuova finestra. | nuovo `lib/utils/budgetPlan.ts` (+ frasi in `budgetNarrative.ts`), `types/budget.ts`, `lib/services/budgetService.ts`, `lib/utils/expenseWindows.ts`, `lib/utils/budgetUtils.ts`; test `__tests__/budgetPlan.test.ts`, `budgetService`, `expenseWindows` |
| **PB2** · La finestra | § 6: la finestra rifatta a 1440 e 390 su PB1, `saveBudgetWindow` con `yearPlans`, l'e2e `cashflow.budget{,.mobile}.spec.ts` aggiornata (piano che non torna → «Adatta le variabili» → salva → riapri e ritrova), render nel cloud prima della PR (1440, dopo «Adatta», 390 in alto e scorsa), `doc/guide/cashflow-budget.md` aggiornata. | `components/cashflow/budget/TettoEBudgetDialog.tsx` (rinominabile), `ExpenseTrackingTab.tsx`, `e2e/cashflow.budget*.spec.ts`, seed e2e se serve |

Per Claude le preferenze iniziali sono Sonnet 5.5 per PB1 e Opus 5.5 per PB2 (molta interfaccia).
Sono indicazioni operative (D-WF-09). L’assegnazione effettiva è sulla card Todoist. Il giro Mac (`perf:build` + `perf:budget` di
`/dashboard/cashflow`, l'aspetto a 1440 e 390 in Lime Frost e Graphite) dopo PB2.

## 8. Decisioni

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-PB1 | Proposta A: la finestra «Tetto e budget» diventa «Piano dei budget · {anno}», 960 px a 1440, a tutto schermo a 390, dalla stessa matita. | B, procedura a quattro passi; una pagina nuova di Cashflow. | Un posto solo per pianificare e correggere; la pagina riporterebbe la scheda Budget tolta da CF10 (D-CF1). |
| D-PB2 | Il risparmio annuo voluto è un campo salvato, scritto in euro o in percentuale delle entrate (si salvano il modo e la cifra). | Solo euro; solo percentuale. | Chiesto in euro annui; la percentuale regge se cambiano le entrate. |
| D-PB3 | Entrate: «Dallo storico» = ultimi 12 mesi chiusi, con la media mensile e l'ultimo anno solare accanto; «A mano» = cifra propria. Si salvano la cifra e l'origine. | Ricalcolare a ogni apertura; sommare gli Obiettivi di entrata; partire dalle Buste paga. | Il piano resta quello deciso; le buste paga coprono solo lo stipendio. |
| D-PB4 | Medie sugli ultimi 12 mesi chiusi; lo stesso periodo corregge il suggerimento di oggi (a dicembre leggeva l'anno prima dell'anno scorso). | Anno solare scorso; media di più anni; mediana. | A dicembre l'anno in corso non è chiuso e il precedente è vecchio; la media somma all'anno. |
| D-PB5 | Tutte le categorie di spesa con spesa nei 12 mesi (più quelle con budget), campo vuoto = nessun budget, «Usa X» con la media; tipi e sottocategorie restano. | Solo le righe con budget e «Aggiungi», come oggi. | Pianificare vuol dire vedere anche ciò che non ha budget: consuma il tetto lo stesso. |
| D-PB6 | Proposta «all'anno» con spesa in ≤ 6 mesi su 12 o un mese oltre il 40% dell'anno; si cambia con la pillola. | Sempre al mese; nessuna proposta. | Le spese a picchi sforano un budget mensile. |
| D-PB7 | Spesa possibile = entrate − risparmio; le «fuori dal budget» (media) si tolgono prima del tetto; tetto proposto = resto ÷ 12, scrivibile a mano, con lo scarto detto. | Ignorare le «fuori dal budget»; tetto sempre calcolato. | Tolgono risparmio senza contare nel tetto. |
| D-PB8 | Barra e riga del verdetto contro la spesa possibile; oltre in ambra; il salvataggio non si blocca per il piano. | Bloccare «Salva» se il piano non torna. | Un anno di spese grosse previste deve potersi salvare. |
| D-PB9 | «Adatta le variabili» riduce in proporzione i budget variabili, arrotondati a 10 €, solo nella bozza; fissi e debiti mai. | Solo la frase; creare budget nuovi per le categorie senza. | Guida senza decidere cosa limitare. |
| D-PB10 | Da dicembre si pianifica l'anno dopo; i budget valgono da quando si salva. | Piano programmato dal 1° gennaio. | Ogni lettore dovrebbe scegliere la configurazione per data: non sta nei tempi. |
| D-PB11 | Solo la finestra; l'avanzamento del risparmio altrove è una card a parte. | Mostrarlo subito nel verdetto dell'anno. | Chiudere entro il 31/12. |
| D-PB12 | Obiettivi di entrata e Avvisi restano, come righe chiuse in fondo. | Togliere gli Obiettivi di entrata. | Toccano email e dati salvati: decisione a parte. |
| D-PB13 | Il piano sta in `budgets/{uid}.yearPlans['YYYY']`, riscritto intero con il documento; nessuna regola né collezione nuova. | Una collezione `budgetPlans`. | Un documento solo, già letto dalla finestra. |
| D-PB14 | Le medie leggono le righe vere della finestra, non i totali mensili. | Totali mensili; una cella nuova nei totali per `excludeFromBudget`. | I totali non distinguono le «fuori dal budget»; le righe di 12 mesi Tracciamento le legge già. Sostituisce «dai totali mensili» della pagina di schizzi. |
| D-PB15 | Nella barra contano solo i budget di categoria e le medie delle categorie senza budget; i budget per tipo e sottocategoria sono limiti interni. | Sommare anche quelli. | Si conterebbe due volte la stessa spesa (come D-CF3). |
| D-PB16 | L'arrotondamento di «Adatta» è al più vicino 10 €, poi 10 € alla volta dal budget più grande finché il piano torna. | Arrotondare sempre per difetto. | Per difetto su un mensile costa fino a 120 € l'anno a voce: il margine diventa troppo largo (schizzo corretto: Regali 500 €, margine 30 €). |

## 9. Punti aperti

- Nessuno bloccante. Da rivedere al giro Mac: se la barra a 390 manca (§ 6.2) e se 960 px bastano alla tabella con
  nomi lunghi di categoria (taglio con `…` e nome intero al passaggio).

## 10. Criteri di accettazione

Valori a mano, cifre inventate e tonde (WORKFLOW.md regole 7 e 9). Oggi della fixture: **20/12/2026**, calendario
italiano.

### 10.1 Finestra e anno (PB1) — test di `budgetPlan` / `expenseWindows`

1. `planYear(20/12/2026) = 2027`; `planYear(15/03/2027) = 2027`; `planYear(30/11/2026) = 2026`.
2. `planHistoryWindow(20/12/2026)` = dal 01/12/2025 00:00 al 30/11/2026 23:59:59,999 (Italia); una riga del
   01/12/2026 resta fuori, una del 30/11/2026 23:30 italiane dentro.
3. Il suggerimento di una riga nuova (budget per tipo «Tutte le variabili», mensile) con 3.600 € di variabili da
   dicembre 2025 a novembre 2026 e 9.999 € nel 2025 prima di dicembre: **300 €** (non 9.999 ÷ 12).

### 10.2 Medie (PB1)

Fixture: 12 mesi pieni; Affitto (fisso) 800 € ogni mese; Viaggi (variabile) 600 € in quattro mesi; Abbigliamento
(variabile) 200 € in sei mesi; Salute (variabile) 240 € in un mese e 30 € in otto mesi; una riga Ristoranti da 100 €
«fuori dal budget».

4. Affitto: `total 9.600`, `monthly 800`, `annual 9.600`, 12 mesi su 12, proposta «al mese», «Usa 800 €».
5. Viaggi: `total 2.400`, `monthly 200`, 4 mesi su 12 → «all'anno», «Usa 2.400 €».
6. Abbigliamento: `total 1.200`, 6 mesi su 12 → «all'anno» (≤ 6), «Usa 1.200 €».
7. Salute: `total 480`, 9 mesi su 12, `peakShare 240/480 = 0,5 > 0,4` → «all'anno», «Usa 500 €» (480 arrotondato ai
   50).
8. Ristoranti: `total 0` (la riga «fuori dal budget» non conta) → la categoria non compare se non ha un budget; `F`
   = 100.
9. Storico corto: le stesse spese di Affitto solo negli ultimi 5 mesi (account nato a luglio 2026) → `n = 5`,
   `monthly 800`, `annual 9.600`, «media su 5 mesi»; proposta sempre «al mese» (`n < 6`).

### 10.3 Entrate e conto del piano (PB1)

Fixture dello schizzo: entrate 3.000 € al mese per 12 mesi (36.000); nel 2025 34.800; spese 28.200 di categorie
(Affitto 9.600, Spesa alimentare 4.200, Svago 3.000, Viaggi 2.400, Ristoranti 1.800, Casa 1.800, Trasporti 1.440,
Bollette 1.320, Abbigliamento 1.200, Regali 600, Salute 480, Abbonamenti 360) più 600 «fuori dal budget». Budget:
mensili Affitto 800, Spesa alimentare 350, Ristoranti 150, Trasporti 120, Bollette 110, Abbonamenti 30; annuali Viaggi
2.400, Regali 600. Risparmio voluto 9.000 €.

10. Entrate proposte **36.000**, media **3.000**, ultimo anno solare **34.800**; risparmio degli ultimi 12 mesi
    36.000 − 28.800 = **7.200**, **20%**.
11. `P = 27.000`; `F = 600`; `L = 26.400`; `T* = 2.200`.
12. `A = 1.560 × 12 + 3.000 + (3.000 + 1.800 + 1.200 + 480) = 18.720 + 3.000 + 6.480 = 28.200`; `over = 1.800`;
    frase con «150 € in meno al mese».
13. Risparmio in percentuale 25 → 9.000 €, stesse cifre di 11–12.
14. Un budget di sottocategoria Spesa alimentare › Extra da 50 € al mese non cambia `A` (D-PB15).
15. Tetto scritto 2.400: «Il tetto lascia spendere 2.400 € più del piano» (12 × 2.400 − 26.400).
16. Risparmio 40.000: `P ≤ 0` → «Il risparmio supera le entrate.», niente barra, «Salva il piano» acceso se il resto
    è valido.

### 10.4 «Adatta le variabili» (PB1)

17. Sulla fixture di 10.3: `V` = Spesa alimentare, Ristoranti, Trasporti, Viaggi, Regali; `Σa = 4.200 + 1.800 +
    1.440 + 2.400 + 600 = 10.440`; `k = 1 − 1.800 / 10.440 = 0,82759`. Al più vicino 10 €: Spesa alimentare 350 ×
    k = 289,66 → **290**; Ristoranti 124,14 → **120**; Trasporti 99,31 → **100**; Viaggi 1.986,21 → **1.990**;
    Regali 496,55 → **500**. Nuovo `A = (800 + 290 + 120 + 100 + 110 + 30) × 12 + 1.990 + 500 + 6.480 = 17.400 +
    2.490 + 6.480 = 26.370`; `over = −30` → nessun passo 3; frase «Il piano torna: … 26.370 € sotto il tetto, 30 € di
    margine.»
18. Affitto, Bollette, Abbonamenti invariati; i budget per tipo e sottocategoria invariati.
19. Risparmio 20.000 (`L = 15.400`, `over = 12.800 > Σa`): nulla cambia; «I budget variabili non bastano: togli
    2.360 € anche altrove.» (12.800 − 10.440).
20. Passo 3: con un solo budget variabile mensile 105 € e `over = 60` → `k` porta a 100 (round(100/10)×10 = 100,
    `over` = 60 − 60 = 0) → finito. Con `over = 70`: 105 × (1 − 70/1.260) = 99,17 → 100, `over = 10 > 0` → 90,
    `over = −110`.

### 10.5 Il dato salvato (PB1)

21. Salvare con `yearPlans['2027']` e un `yearPlans['2026']` già presente: il documento riscritto li ha entrambi,
    `2026` identico.
22. Un documento senza `yearPlans` si legge con `yearPlans` assente, e la finestra parte da «Dallo storico» e
    risparmio vuoto.

### 10.6 La finestra (PB2, e2e)

23. A 1440, fixture con il piano di 10.3: la finestra titola «Piano dei budget · 2027» (orologio della prova al
    20/12/2026), la riga ambra dice 1.800 €; «Adatta le variabili» porta Spesa alimentare a 290 e la riga a «30 € di
    margine»; «Salva il piano»; riaperta, ritrova 290, 9.000 € di risparmio e le entrate «Dallo storico» 36.000.
24. «A mano» con 42.000: spesa possibile 33.000, `L` 32.400, tetto proposto 2.700.
25. A 390: la striscia Entrate · Risparmio · Oltre resta visibile scorrendo le categorie; ogni bersaglio ≥ 44 px.
26. Demo: tutti i campi spenti, «Salva il piano» spento, come oggi.
