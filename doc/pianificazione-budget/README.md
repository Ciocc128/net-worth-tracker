# Pianificazione guidata dei budget dell'anno (dossier)

> Card Todoist «Pianificazione guidata dei budget» (p1, scadenza 31/12/2026). Schizzi e decisioni candidate nel thread
> «Guidare la pianificazione dei budget dell'anno» del 20 dicembre 2026; proposta **A** e decisioni D-PB1–D-PB12
> confermate dal proprietario lo stesso giorno alle 20:52 («Ok mi piace A»); D-PB13–D-PB16 sono scelte di dettaglio
> di questa specifica (§ 8). **Revisione del 21 dicembre 2026** (thread «Revisionare schizzo e specifiche dei budget»):
> D-PB17–D-PB19 prese dal proprietario alle 23:47 («vai, aggiorna anche gli schizzi con le 3 proposte»); D-PB20–D-PB24,
> che chiudono i buchi trovati dalla review, confermate dal proprietario alle 23:54 sugli schizzi aggiornati.
>
> **Correzione del 28 dicembre 2026**: § 11 (D-PB25–D-PB34). PB3 e PB4 implementate.
>
> **Riferimento visivo vincolante** (WORKFLOW.md regola 8): https://claude.ai/artifact/CdN3oVhhfrVtmPzYoYNNvY,
> proposta A aggiornata il 21/12 (la finestra a 1440, lo stato dopo «Adatta le variabili», la prima apertura, marzo, il
> tablet e le due schermate a 390). Le immagini sono nella cartella del progetto `pianificazione-budget/v2/`, fuori dalla repo; le cifre sono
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
proposto. Sotto, **tutte** le categorie di spesa con la media degli ultimi 12 mesi e la **previsione dell'anno** accanto
al campo del budget, una barra che dice se il piano torna e un pulsante, «Adatta le variabili», che riduce in
proporzione i budget variabili finché torna.

```
Entrate dell'anno − Risparmio che vuoi = Spesa possibile
Spesa possibile − «fuori dal budget» = Sotto il tetto
Speso finora + budget e previsioni dei mesi che restano ≤ Sotto il tetto ?
(Sotto il tetto − Speso finora) ÷ mesi che restano = Tetto proposto
```

A dicembre, pianificando l'anno dopo, «speso finora» è zero e i mesi che restano sono 12.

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
- **Il controllo di oggi** (`validateBudgetAllocation`) somma i budget mensili di categoria **e per tipo**, e blocca
  «Salva» oltre il tetto. «Nulla è cambiato» confronta solo gli importi, non il periodo. La finestra si chiude prima di
  sapere se la scrittura è riuscita, e la matita è accesa anche se la configurazione non è ancora letta.
- **Le serie ricorrenti** sono righe vere con date future (`recurrenceDates.ts`): una serie iniziata a settembre ha già
  in calendario le sue righe dell'anno dopo.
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
- Le medie degli ultimi 12 mesi chiusi e la previsione dell'anno per categoria e sottocategoria, con le serie ricorrenti
  lette dal calendario, e la correzione del suggerimento di dicembre.
- Il conto durante l'anno: speso finora più i mesi che restano.

**Escluso** (D-PB11, D-PB12)

- L'avanzamento del risparmio verso l'obiettivo in Tracciamento, nella vista dell'anno e nelle email: card a parte.
- Un piano programmato dal 1° gennaio (D-PB10): i budget valgono da quando si salva, come oggi.
- Togliere gli Obiettivi di entrata; partire dalle Buste paga per le entrate.
- Lo storico del piano (`budgetHistory` non lo copia: il piano è già per anno).

## 4. Casi d'uso

1. **Dicembre, il piano del prossimo anno.** Apre la matita del mosaico: la finestra dice «Piano dei budget · 2027».
   Le entrate sono già proposte dagli ultimi 12 mesi; scrive 9.000 € di risparmio; la barra dice 2.700 € oltre; preme
   «Adatta le variabili», ritocca a mano Viaggi, usa il tetto proposto, «Salva il piano».
2. **Marzo, una correzione.** Riapre la finestra («Piano dei budget · 2027»): trova le cifre salvate a dicembre e lo speso
   di gennaio e febbraio; alza Ristoranti di 20 € al mese e vede che il piano costa 200 € in più (dieci mesi, non dodici).
3. **Entrate diverse dallo storico.** Cambia lavoro a gennaio: sceglie «A mano» e scrive 42.000 €; la spesa possibile
   e il tetto proposto si aggiornano.
4. **Spese a picchi.** Abbigliamento ha spese in 6 mesi su 12: la riga senza budget propone «all'anno» e «Usa 900 €».
5. **Storico corto.** Un account con 5 mesi di spese: le medie sono su 5 mesi e lo dicono («media su 5 mesi»); le
   entrate proposte sono la media × 12.
6. **Nessuno storico.** Medie vuote («—»), entrate «A mano» preselezionato e vuoto: la finestra funziona come un
   modulo.
7. **Piano che non torna e salvato lo stesso.** Un anno con spese grosse previste: la barra resta ambra, «Salva il
   piano» resta acceso (D-PB8), anche con i budget del mese oltre il tetto (D-PB21).
8. **Spesa iniziata da poco.** Un corso da 100 € al mese partito a settembre: la media dice 25 €, la previsione 1.200 €
   («in calendario 100 € al mese») e «Usa 100 €» (D-PB17).
9. **Prima apertura.** Risparmio vuoto: la finestra chiede il risparmio e mostra le categorie; si può salvare un budget
   senza creare un piano (D-PB20).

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
  /** Quando la cifra delle entrate è stata proposta dallo storico; assente con 'manual'. */
  incomeProposedAt?: Date;
  savedAt: Date;
}
// BudgetConfig
yearPlans?: Record<string, BudgetYearPlan>; // chiave 'YYYY'
```

- `saveBudgetConfig` riceve `yearPlans` tra le impostazioni e lo **riscrive intero** (il documento è sostituito: un
  piano di un altro anno passa com'era). `getBudgetConfig` lo legge e converte le date. Nessuna regola Firestore
  nuova (`budgets/{uid}` controlla solo `userId`); nessuna voce nuova nel registro dei backup (il documento c'è già).
- Il risparmio in euro: `savingsMode === 'amount'` → `savingsValue`; `'percent'` → `income × savingsValue / 100`.
  Il campo percentuale accetta 0–100 con un decimale.
- Un piano salvato con `incomeSource: 'history'` mostra la cifra salvata, non ricalcolata (D-PB3); la cella dice
  «proposta il {incomeProposedAt}» e «Ricalcola» la sostituisce con la proposta di oggi e la sua data. Salvare una
  modifica a un budget non tocca `incomeProposedAt`.
- **Senza risparmio non c'è piano** (D-PB20): con il campo vuoto «Salva» scrive tetto, budget e avvisi e **non** scrive
  `yearPlans[anno]` (se c'era, lo toglie; gli altri anni restano). Lo stesso con le entrate vuote. **0 è una risposta**, il
  vuoto no.

### 5.2 Anno, mesi e righe lette (D-PB4, D-PB14, D-PB17, D-PB18)

- **Anno del piano** `planYear(now)` = `Y`: l'anno di oggi; a dicembre l'anno dopo (D-PB10).
- **Mesi dello storico**: i 12 mesi **chiusi** prima del mese di oggi, calendario italiano (oggi 20/12/2026 → da
  dicembre 2025 a novembre 2026).
- **Mesi che restano** `r`: a dicembre 12; durante l'anno `13 − mese di oggi` (il mese di oggi conta intero). **Mesi
  chiusi di `Y`**: gli altri `12 − r`.
- **Righe lette** `planWindow(now)`: dal primo giorno dello storico al 31 dicembre di `Y`, una funzione di
  `lib/utils/expenseWindows.ts` letta con `useExpensesInRange` (le **righe vere**: i totali mensili non sanno
  `excludeFromBudget` né le serie). È una chiave di cache sua: si legge all'apertura della finestra, non con la pagina.
- **Mesi coperti** `n`: i mesi dello storico dal primo mese con una riga qualsiasi dell'account in poi, al massimo 12.
  `n = 0` → nessuno storico.
- **Sostituisce `budgetSuggestionWindow`**: anche il suggerimento di un budget per tipo o per sottocategoria aggiunto a
  mano usa la previsione di § 5.3 (corregge il difetto di § 2). `getDefaultAmount` e `budgetSuggestionWindow` escono, con i
  loro test spostati.

### 5.3 Media e previsione per voce (D-PB17, D-PB18)

Per ogni voce (categoria di spesa, sottocategoria, tipo) `buildVoiceForecast(voce, righe, now)`. Contano le righe di
oggi (`expenseMatchesItem`: stesso valore assoluto, stesso `countsTowardBudget`).

**La media** (quello che è successo): `total` = somma sui mesi dello storico; `monthly = total / n`;
`monthsWithSpending`; `peakShare` = mese più alto ÷ `total`. Con `n < 12` la cella dice «media su n mesi».

**La previsione** (quello che ci si aspetta in `Y`), in tre parti:

- `R` = **speso** nei mesi chiusi di `Y` (a dicembre 0).
- `O` = **spesa ordinaria al mese**: `total` senza le righe di una serie, ÷ `n`.
- `I` = **voci singole** (non di una serie) con la data nei mesi che restano di `Y`, già pagate o ancora da pagare: il mese di
  oggi conta intero. `G` = la parte di `I` con la data dopo oggi, il **già promesso** (IM3, doc/impegni-da-pagare § 5.6).
- `C(m)` = **serie** nel mese `m` che resta: la somma delle loro righe in calendario.
  - *Riga di una serie*: `isRecurring` con `recurringParentId`, oppure `isInstallment` con `installmentParentId` (la regola 1 di
    doc/promemoria-ricorrenze § 5.2).
  - *Serie che finisce prima di dicembre*: una ricorrenza **aperta** continua con l'importo e la cadenza dell'ultima riga. È
    aperta se l'ultima riga non ha `seriesEndConfirmedOn` («Lascia finire») e non è più vecchia del mese scorso (mensile) o di
    12 mesi (annuale): chi rinnova a gennaio non deve vedere sparire l'affitto. Le rate non continuano mai.
  - *Serie finita*: zero nei mesi che restano. Le sue righe restano nella media, non nella previsione.

`forecast = R + Σ C(m) + max(O × r, I)`. Una riga futura singola non si somma allo storico: di solito è una delle spese che la
categoria fa ogni anno. Quando le voci singole lo superano, alzano la previsione (D-IM13). «Aggiungili», nella nota della riga,
le somma a richiesta: `R + Σ C(m) + max(O × r, I − G) + G`.

> **Corretta dal § 11** (28/12/2026, D-PB25): le voci a mano sostituite da una serie escono da `O`, e `O × r` diventa `OA`.

**Limite dichiarato**: una spesa nuova inserita a mano ogni mese, senza serie, resta alla sua media sui 12 mesi. Il
proprietario la corregge scrivendo il budget.

**Categorie mostrate** (D-PB5): ogni categoria di tipo `fixed`, `variable` o `debt` con `total > 0` o `forecast > 0`, **più**
ogni categoria con un budget salvato. Ordine: `total` decrescente, poi nome. Le righe `uncategorized` sono una riga
«Senza categoria» non modificabile, se `forecast > 0`.

### 5.4 Mese o anno proposto (D-PB6) e cambio di periodo (D-PB22)

Solo per una voce **senza budget**: «all'anno» se `monthsWithSpending ≤ 6` oppure `peakShare > 0,4`; altrimenti «al
mese». Con `n < 6`, e per una voce con una serie **mensile** aperta, sempre «al mese». Una voce con budget tiene il suo
periodo.

**«Usa X»** riempie il campo con la previsione arrotondata: al mese `round((O + Σ C(m) / r) / 10) × 10`, all'anno
`round(forecast / 50) × 50`; mai sotto 10 €. Con voci singole nei mesi che restano (`I > 0`) la parte ordinaria al mese è
`max(O, I / r)`. La cifra non scende mai sotto `⌈M⌉`, lo speso o in calendario nel periodo arrotondato per eccesso a 10 €: all'anno
`M = R + I + Σ C(m)`, al mese `M = (I + Σ C(m)) / r` (IM3, D-IM18). Non c'è «Usa» con previsione 0.

**Cambiare la pillola** di una riga con una cifra la converte: Mese → Anno `× 12`; Anno → Mese `round(b / 12 / 10) × 10`, mai
sotto 10. Tornare al periodo di prima senza aver scritto rimette la cifra di prima. Cambiare solo il periodo conta come
modifica («Salva» si accende) e la voce prende `order` in coda alla sezione nuova.

### 5.5 Entrate proposte (D-PB3)

- `incomeFromHistory` = somma delle righe `type === 'income'` dello storico (segno come salvato, come
  `calculateTotalIncome`), `÷ n × 12`.
- Accanto: la media mensile (`÷ n`) e il totale dell'**ultimo anno solare chiuso** (l'anno prima di quello di oggi), letto dai
  **totali mensili** (per le entrate bastano: nessuna riga in più); senza quell'anno la frase lo tace.
- Risparmio degli ultimi 12 mesi, per la nota della cella: `entrate − spese` dello storico (spese come Tracciamento), in
  euro e in percentuale delle entrate.
- Con «A mano» e `F > 0`, sotto il campo: «Conta anche i rimborsi delle spese «fuori dal budget»: ne prevedo {F} €.» Il
  conto toglie `F` in ogni caso (D-PB7): senza i rimborsi nelle entrate la spesa possibile sarebbe troppo bassa.

### 5.6 Il conto del piano (D-PB7, D-PB8, D-PB18)

```
S  = risparmio voluto (euro, § 5.1)
P  = entrate − S                                   spesa possibile
F  = «fuori dal budget»: speso nei mesi chiusi di Y + max(media al mese × r, voci singole nei mesi che restano)
L  = P − F                                          sotto il tetto
E  di una categoria con budget mensile b = R + max(b × r, I + Σ C(m))
E  di una categoria con budget annuale b = max(b, R + I + Σ C(m))
E  di una categoria senza budget         = forecast
A  = Σ E di tutte le categorie («Senza categoria» compresa)
over = A − L
T* = floor((L − Σ R) / r / 10) × 10                 tetto proposto (mai < 0)
```

- **Solo le categorie entrano in A** (D-PB15): un budget per tipo o per sottocategoria è un limite dentro una
  categoria, non spesa in più; non si somma (stesso principio di D-CF3). Una categoria con un budget di sottocategoria e
  senza budget suo entra con la sua previsione.
- **Il tetto scritto** resta il campo di oggi. Accanto: «proposto T* €» con «Usa». Se `Σ R + r × tetto > L + 10`: frase
  «Il tetto lascia spendere {Σ R + r × tetto − L} € più del piano» (neutra, non ambra).
- **I mesi di picco** (D-PB19): con almeno un budget annuale di categoria, sotto il tetto la frase neutra «Il tetto ha
  dentro {Σ annuali ÷ 12} € al mese per le spese annuali ({le prime due per budget}): in un mese di picco puoi superarlo
  anche se l'anno torna.» Il verdetto di Tracciamento non cambia (D-CF31 resta rimandata).
- **La riga del verdetto**:
  - `over > 0`: ambra «Con questi budget e le previsioni per il resto spenderesti {A} €: {over} € oltre i {L} € sotto il
    tetto. Per risparmiare {S} € servono {ceil(over / r)} € in meno al mese.» con «Adatta le variabili». La cifra
    accanto a `over` è sempre `L`, mai la spesa possibile `P`: `A − P` è un altro numero.
  - `over ≤ 0`: neutra «Il piano torna: con questi budget e le previsioni per il resto spendi {A} € sotto il tetto,
    {−over} € di margine.» Con `over = 0`: «…, senza margine.»
  - Durante l'anno (`r < 12`) le due frasi iniziano da «Speso finora {Σ R} €.»
  - **Risparmio o entrate vuoti** (D-PB20): niente barra, niente tetto proposto, Spesa possibile «—» e la riga neutra
    «Scrivi il risparmio che vuoi: il piano ti dice quanto puoi spendere.» (o «Scrivi le entrate dell'anno.»).
  - `P ≤ 0`: ambra «Il risparmio supera le entrate.»; `P > 0` e `L ≤ 0`: ambra «Le spese «fuori dal budget» superano la
    spesa possibile.» In entrambi i casi niente barra e niente «Adatta».
- **Salvare non dipende dal piano né dal tetto** (D-PB8, D-PB21). «Salva il piano» si spegne solo con nulla cambiato
  (importi, **periodi**, tetto, avvisi, entrate, risparmio), un campo non valido o il risparmio non valido (negativo,
  percentuale > 100). Con `Σ budget mensili di CATEGORIA > tetto` c'è una riga ambra sotto il tetto, «I budget del mese
  sommano {Σ} €: {Σ − tetto} € oltre il tetto.», e si salva. `validateBudgetAllocation` smette di sommare i budget per tipo.

### 5.7 «Adatta le variabili» (D-PB9, D-PB16, D-PB23)

Solo con `over > 0`. `V` = le categorie con budget e `category.type === 'variable'`. Per ognuna:

- **peso** `a_i` = quanto resta da spendere: mensile `b × r`; annuale `max(0, b − speso in Y)`;
- **minimo** `f_i`: il più alto tra 10 € e `⌈M⌉` (§ 5.4: lo speso o in calendario nel periodo, per eccesso a 10 €; D-IM14, D-IM18); mai
  sopra `b`;
- **riducibile** = peso con `b` meno peso con `f_i`.

1. Se `Σ riducibile < over`: non tocca nulla; frase «Anche al minimo i budget variabili non bastano: mancano {over −
   Σ riducibile} €.»
2. Altrimenti `k = 1 − over / Σ a_i`; ogni budget diventa la parte già spesa più il resto `× k`, arrotondato al più vicino
   10 €, poi portato tra `f_i` e `b`: **mai sotto il minimo, mai sopra la cifra di partenza**.
3. Finché `over > 0`: al budget con il peso più grande **tra quelli sopra il minimo** togli 10 € (nel suo periodo).
   Termina sempre: ogni passo riduce, e al minimo di tutti la riduzione copre `over` (passo 1).

Scrive solo la bozza. Dopo il tocco il pulsante diventa «Annulla la riduzione» finché non si scrive altro; lo stesso vale
per «Riparti dalle previsioni». Annuncio a lettore di schermo «Ridotti N budget variabili.». Fissi, debiti, budget per tipo
e sottocategoria non si toccano.

## 6. Interfaccia

### 6.1 La finestra a 1440 (D-PB1)

`ResponsiveModal` `width="xl"` (960 px), stessa apertura e stesso `returnFocusTo`; il contenuto è un chunk lazy
(`/dashboard/cashflow` è già sopra il suo tetto in `perf:budget`). Titolo «Piano dei budget · {anno}», eyebrow «Cashflow»,
lettura «Parti dal risparmio che vuoi: quello che resta delle entrate è la spesa possibile.» più, a dicembre, «Se salvi ora i
budget valgono già da dicembre {anno di oggi}, anche per l'email di fine mese.» (D-PB24), altrimenti «Valgono da {mese} in poi.» Nell'ordine:

1. **Il piano dell'anno** (a destra «medie: da {mese anno} a {mese anno}»): tre celle Entrate − Risparmio = Spesa
   possibile. Entrate: `SegmentedPill size="sm"` «Dallo storico · A mano»; con «Dallo storico» il campo è tratteggiato e
   scrivere lo passa ad «A mano»; con un piano già salvato la nota comincia da «Proposta il {data}» e ha il testo
   «Ricalcola». Risparmio: pillola «€ · %», cella con il fondo `--outline-surface` e il bordo verde. Spesa possibile:
   cifra grande e la frase di `F` e `L`.
2. **Come si divide la spesa**: a destra il campo del tetto con «proposto T* € · Usa». La barra: speso finora (solo con
   `r < 12`, in `--chart-5`), budget del mese (`× r`, in `--hero-series`), budget dell'anno (la stessa tinta più chiara), senza
   budget (tratteggio neutro); la scala è `max(A, L)` e quello che passa la linea di `L` è a tratteggio `--warning-border` su
   `--warning`, **anche in Graphite**: i token dell'avviso ci sono, e il blu si confonderebbe con i budget del mese.
   Sotto: l'etichetta di `L`, la legenda con le cifre, la riga del verdetto, la frase dei mesi di picco.
3. **Categorie di spesa**: tabella Categoria (chip del tipo) · Media al mese · Ultimi 12 mesi · Previsione {anno} ·
   Budget · Periodo (`SegmentedPill size="sm"` Mese · Anno) · «vs previsione» sull'anno (dal 28/12/2026 sostituita dalla frase di § 11.5, D-PB33) (budget scritto − previsione: `b` se annuale, `R + b × r` se mensile, D-IM17; ambra se è sotto lo speso o in calendario, altrimenti verde se sotto,
   testo normale se sopra, «= previsione» entro l'arrotondamento di «Usa»: 60 € sull'anno per i mensili, 25 € per gli annuali; «—» senza
   budget). Durante l'anno «Ultimi 12 mesi» diventa «Speso nel {anno}». Senza budget: campo vuoto «nessuno» e «Usa X» a
   sinistra. Sotto il nome, una sola nota: «in calendario {X} € al mese» se una serie sposta la previsione dalla media
   (oltre 10 € al mese) e «già promessi {G} €» con «Aggiungili» se ci sono voci singole future (IM3), altrimenti «{k} mesi su 12:
   meglio all'anno». In ambra, al loro posto, «Già promessi {M} €: il budget è più basso.» Un chevron sul nome apre le sottocategorie (stesse
   colonne, rientrate) dove si mette un budget di sottocategoria. «Riparti dalle previsioni» (testo, in testa a destra)
   mette ogni categoria con budget alla cifra di «Usa» nel suo periodo. In testa alla tabella, se esistono, le righe dei
   budget per tipo («Tutte le variabili»), con «+ Budget per tipo» come oggi.
4. **Obiettivi di entrata** e **Avvisi soglia**: righe chiuse con la risposta a destra («2 obiettivi», «attivi a 50 ·
   75 · 90 · 100%»), si aprono sul posto con il contenuto di oggi.

Piede: «Annulla» · «Salva il piano» (l'unico pulsante pieno; «Salva» finché il risparmio è vuoto). Svuotare un campo di
budget lo toglie (con l'armamento di oggi solo se il budget era salvato: il × resta nel campo come icona).

**Il salvataggio** (D-PB24): «Salva» aspetta la scrittura; la finestra si chiude solo se riesce, altrimenti resta aperta con
la bozza e l'errore. La matita è spenta finché la configurazione non è letta: una bozza nata vuota cancellerebbe il documento.

### 6.2 Sotto i 960 px

**Tablet (finestra larga tra 640 e 879 px)**: le tre celle in fila, barra e verdetto come a 1440, le categorie come schede
(sotto) con pillola e campo a destra, sulla stessa riga del nome. Dalla larghezza di 880 px della finestra la tabella.

**A 390**: `ResponsiveModal` a tutto schermo. Testa con la lettura corta «Parti dal risparmio che vuoi.» più la frase di
quando valgono. Sotto, una **striscia** fissa in alto durante lo scorrimento: Entrate · Risparmio · Oltre (o «Margine»,
«—» senza risparmio), cifre intere. Le tre celle una sotto l'altra, il tetto con la frase dei mesi di picco, la riga del
verdetto con «Adatta le variabili» **sotto** il testo a tutta larghezza, poi le categorie come schede. Niente barra a 390.
Piede fisso con «Salva il piano»; «Annulla» è la chiusura della finestra.

**La scheda di una categoria**: nome, chip e «Usa X» sulla prima riga; «media X/mese · previsione Y» sulla seconda; la nota,
se c'è; poi pillola Mese · Anno e campo affiancati, **alti 44 px** (con il tocco `SegmentedPill sm` è già `h-11`).

### 6.3 Parole

«Piano dei budget», «Entrate {anno}», «Dallo storico», «A mano», «Risparmio che vuoi», «Spesa possibile», «sotto
il tetto», «Tetto proposto», «Adatta le variabili», «Annulla la riduzione», «Riparti dalle previsioni», «Previsione {anno}», «in calendario», «Speso finora», «Ricalcola», «Usa», «nessuno», «media su n mesi»,
«Salva il piano». Le cifre con le migliaia sempre separate (D-SM1), euro interi in tutta la finestra.

## 7. Piano

Due PR, una per task, entro il 31/12/2026.

| Task | Cosa | File |
| --- | --- | --- |
| **PB1** · Calcoli e dato salvato | § 5 tutto: `BudgetYearPlan` e `yearPlans` (tipo, lettura, scrittura intera), `planYear`, `planWindow` (+ uscita di `budgetSuggestionWindow` e `getDefaultAmount`, il suggerimento sulla nuova finestra), `buildVoiceForecast` (media, serie, previsione), la proposta mese/anno, il cambio di periodo e «Usa», le entrate proposte, il conto del piano e le sue frasi, `fitVariableBudgets`. Nessuna UI salvo il suggerimento della riga nuova di oggi sulla nuova finestra. | nuovo `lib/utils/budgetPlan.ts` (+ frasi in `budgetNarrative.ts`), `types/budget.ts`, `lib/services/budgetService.ts`, `lib/utils/expenseWindows.ts`, `lib/utils/budgetUtils.ts` (anche `validateBudgetAllocation` senza i tipi), `components/cashflow/budget/TettoEBudgetDialog.tsx` (solo il suggerimento: importa le due funzioni che escono); test `__tests__/budgetPlan.test.ts`, `budgetService`, `expenseWindows` |
| **PB2** · La finestra | § 6: la finestra rifatta a 1440 e 390 su PB1, `saveBudgetWindow` con `yearPlans` e l'attesa della scrittura, la matita spenta finché la configurazione non è letta, l'e2e `cashflow.budget{,.mobile}.spec.ts` aggiornata (piano che non torna → «Adatta le variabili» → salva → riapri e ritrova), render nel cloud prima della PR (1440, dopo «Adatta», prima apertura, marzo, tablet, 390 in alto e scorsa), `doc/guide/cashflow-budget.md` aggiornata. | `components/cashflow/budget/TettoEBudgetDialog.tsx` (rinominabile), `ExpenseTrackingTab.tsx`, `e2e/cashflow.budget*.spec.ts`, seed e2e se serve |

Per Claude le preferenze iniziali sono Sonnet 5.5 per PB1 e Opus 5.5 per PB2 (molta interfaccia).
Sono indicazioni operative (D-WF-09). L’assegnazione effettiva è sulla card Todoist. Il giro Mac (`perf:build` + `perf:budget` di
`/dashboard/cashflow`, l'aspetto a 1440 e 390 in Lime Frost e Graphite) dopo PB2.

## 8. Decisioni

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-PB1 | Proposta A: la finestra «Tetto e budget» diventa «Piano dei budget · {anno}», 960 px a 1440, a tutto schermo a 390, dalla stessa matita. | B, procedura a quattro passi; una pagina nuova di Cashflow. | Un posto solo per pianificare e correggere; la pagina riporterebbe la scheda Budget tolta da CF10 (D-CF1). |
| D-PB2 | Il risparmio annuo voluto è un campo salvato, scritto in euro o in percentuale delle entrate (si salvano il modo e la cifra). | Solo euro; solo percentuale. | Chiesto in euro annui; la percentuale regge se cambiano le entrate. |
| D-PB3 | Entrate: «Dallo storico» = ultimi 12 mesi chiusi, con la media mensile e l'ultimo anno solare accanto; «A mano» = cifra propria. Si salvano la cifra e l'origine. | Ricalcolare a ogni apertura; sommare gli Obiettivi di entrata; partire dalle Buste paga. | Il piano resta quello deciso; le buste paga coprono solo lo stipendio. |
| D-PB4 | *(precisata da D-PB17)* Medie sugli ultimi 12 mesi chiusi; lo stesso periodo corregge il suggerimento di oggi (a dicembre leggeva l'anno prima dell'anno scorso). | Anno solare scorso; media di più anni; mediana. | A dicembre l'anno in corso non è chiuso e il precedente è vecchio; la media somma all'anno. |
| D-PB5 | Tutte le categorie di spesa con spesa nei 12 mesi (più quelle con budget), campo vuoto = nessun budget, «Usa X» con la media; tipi e sottocategorie restano. | Solo le righe con budget e «Aggiungi», come oggi. | Pianificare vuol dire vedere anche ciò che non ha budget: consuma il tetto lo stesso. |
| D-PB6 | Proposta «all'anno» con spesa in ≤ 6 mesi su 12 o un mese oltre il 40% dell'anno; si cambia con la pillola. | Sempre al mese; nessuna proposta. | Le spese a picchi sforano un budget mensile. |
| D-PB7 | Spesa possibile = entrate − risparmio; le «fuori dal budget» (media) si tolgono prima del tetto; tetto proposto = resto ÷ 12, scrivibile a mano, con lo scarto detto. | Ignorare le «fuori dal budget»; tetto sempre calcolato. | Tolgono risparmio senza contare nel tetto. |
| D-PB8 | *(estesa da D-PB21)* Barra e riga del verdetto contro la spesa possibile; oltre in ambra; il salvataggio non si blocca per il piano. | Bloccare «Salva» se il piano non torna. | Un anno di spese grosse previste deve potersi salvare. |
| D-PB9 | «Adatta le variabili» riduce in proporzione i budget variabili, arrotondati a 10 €, solo nella bozza; fissi e debiti mai. | Solo la frase; creare budget nuovi per le categorie senza. | Guida senza decidere cosa limitare. |
| D-PB10 | Da dicembre si pianifica l'anno dopo; i budget valgono da quando si salva. | Piano programmato dal 1° gennaio. | Ogni lettore dovrebbe scegliere la configurazione per data: non sta nei tempi. |
| D-PB11 | Solo la finestra; l'avanzamento del risparmio altrove è una card a parte. | Mostrarlo subito nel verdetto dell'anno. | Chiudere entro il 31/12. |
| D-PB12 | Obiettivi di entrata e Avvisi restano, come righe chiuse in fondo. | Togliere gli Obiettivi di entrata. | Toccano email e dati salvati: decisione a parte. |
| D-PB13 | Il piano sta in `budgets/{uid}.yearPlans['YYYY']`, riscritto intero con il documento; nessuna regola né collezione nuova. | Una collezione `budgetPlans`. | Un documento solo, già letto dalla finestra. |
| D-PB14 | Le medie leggono le righe vere della finestra, non i totali mensili. | Totali mensili; una cella nuova nei totali per `excludeFromBudget`. | I totali non distinguono le «fuori dal budget»; le righe di 12 mesi Tracciamento le legge già. Sostituisce «dai totali mensili» della pagina di schizzi. |
| D-PB15 | Nella barra contano solo i budget di categoria e le medie delle categorie senza budget; i budget per tipo e sottocategoria sono limiti interni. | Sommare anche quelli. | Si conterebbe due volte la stessa spesa (come D-CF3). |
| D-PB16 | *(limiti in D-PB23)* L'arrotondamento di «Adatta» è al più vicino 10 €, poi 10 € alla volta dal budget più grande finché il piano torna. | Arrotondare sempre per difetto. | Per difetto su un mensile costa fino a 120 € l'anno a voce: il margine diventa troppo largo (schizzo corretto: Regali 500 €, margine 30 €). |
| D-PB17 | Accanto alla media c'è la previsione dell'anno: le serie ricorrenti e le rate contano per le righe in calendario (una ricorrenza aperta continua oltre l'ultima riga), il resto alla sua media. La previsione guida «Usa», barra e «vs previsione». | Solo la media; dividere per i mesi dalla prima spesa di ogni categoria. | Un affitto da 800 € partito a settembre pesava 2.400 € l'anno invece di 9.600. Dividere per i mesi dalla prima spesa gonfierebbe le spese occasionali. |
| D-PB18 | Durante l'anno il conto è speso finora + mesi che restano; il mese di oggi conta intero. | Budget × 12 in ogni mese. | A marzo +20 € al mese costano 200 €, non 240, e il piano deve tener conto di quello che è già successo. |
| D-PB19 | Una frase neutra sotto il tetto dice quanto dei budget annuali c'è dentro e che un mese di picco può superarlo. Tetto e verdetto di Tracciamento non cambiano. | Tetto diverso mese per mese; togliere gli annuali dal tetto. | Le alternative cambiano D-CF3 e il verdetto (D-CF31, rimandata). |
| D-PB20 | Risparmio vuoto = nessun piano: la finestra lo chiede, niente barra, si salvano i budget senza `yearPlans`. 0 è una risposta. | Vuoto = 0; obbligare a scriverlo. | Alla prima apertura il campo è vuoto e la finestra deve restare utile per cambiare un budget. |
| D-PB21 | I budget del mese oltre il tetto sono una riga ambra, non bloccano più «Salva»; nella somma entrano solo le categorie, non i tipi. | Il blocco di oggi. | Con risparmio 20.000 € il tetto proposto (1.280 €) spegnerebbe «Salva» (budget del mese 1.560 €), contro D-PB8. |
| D-PB22 | Cambiare Mese · Anno converte la cifra (× 12 o ÷ 12 a 10 €) e conta come modifica. | Tenere la cifra; svuotare il campo. | 800 € al mese che diventano 800 € all'anno sono un errore silenzioso. |
| D-PB23 | «Adatta» ha un minimo (10 €, o lo già speso) e non alza mai un budget; se al minimo non basta non tocca nulla e lo dice. | Il solo passo «togli 10 € al più grande». | Con 20 e 30 € al mese e 500 € da togliere non finiva mai; 96 € diventavano 100. |
| D-PB24 | A dicembre la finestra dice che i budget valgono subito, email di fine mese compresa; la finestra si chiude solo a scrittura riuscita e si apre solo a configurazione letta. | Il solo «valgono da quando salvi»; la chiusura immediata di oggi. | Il titolo dice 2027 ma cambia dicembre 2026; una scrittura fallita perderebbe il piano intero. |
| D-PB25 | Una spesa a mano diventata serie si conta una volta: una regola automatica toglie dalla parte ordinaria della previsione le righe sostituite (§ 11.2). Le medie restano lo speso vero; le rate non sostituiscono nulla. | Collegare le voci a mano; chiederlo quando si crea la serie. | Corregge anche le serie già create, senza passaggi né dati nuovi. Il collegamento a mano lascia la cifra sbagliata finché non lo si fa. |
| D-PB26 | «Simile» = stessa categoria e sottocategoria, importo entro il 20% della serie o entro 1 €. | Importo identico; qualsiasi importo. | Copre gli aumenti di prezzo normali senza togliere spese diverse della stessa sottocategoria. |
| D-PB27 | La finestra lo dice con una nota che si apre sulle voci tolte; nessun interruttore. | Correggere senza dirlo; un interruttore «Conta anche queste». | Un errore della regola si deve vedere; per correggerlo basta scrivere il budget. |
| D-PB28 | Il piano conviene a gennaio: a dicembre la finestra lo consiglia, a gennaio con un piano salvato prima invita a ricontrollare. | Contare dicembre a metà o con una stima di fine mese; budget programmati dal 1° gennaio (D-PB10). | Un mese a metà abbassa le medie; la stima è sostituita dal dato vero dopo pochi giorni. |
| D-PB29 | Entrate proposte senza un dicembre nello storico: la cifra non cambia, la nota dice di aggiungere la tredicesima. | Stimarla; leggere le Buste paga (D-PB3). | L'app non sa se c'è una tredicesima. |
| D-PB30 | A gennaio, senza piano dell'anno, una riga in «Da controllare» apre la finestra. | Nessun promemoria; un'email. | Il piano si apre solo dalla matita del mosaico, e nulla lo ricorda. |
| D-PB31 | Se dopo l'inizio della serie non c'è ancora un mese chiuso, le voci simili a mano nel mese di inizio dicono **quante** se ne continuano a scrivere (`k`): altrettante restano in ogni mese precedente, e quella in più esce. *(Testo precisato il 28/12/2026 dopo il giro 2 di Codex, B3: prima diceva «non si toglie nulla».)* | Togliere comunque le voci precedenti; non togliere nulla. | Togliendole tutte sparisce un secondo abbonamento ancora attivo; non togliendo nulla si conta due volte quello passato in serie. Costi: un doppione scritto per errore resta fino alla chiusura del mese dopo, una spesa occasionale simile esce. |
| D-PB32 | Un solo ordine per serie mensili e annuali, dall'inizio più recente; una voce a mano è sostituita al massimo da una serie. | Un ordine per ogni frequenza. | Con due ordini la stessa voce dà due previsioni diverse. |
| D-PB33 | La colonna «vs previsione» esce: la differenza si legge a parole sotto il budget, al mese o all'anno come il budget, solo quando c'è, in tono neutro. Presa dal proprietario il 28/12/2026. Il confronto resta sul budget come è scritto (D-IM17). | Togliere la colonna senza sostituirla; lasciarla. | Una cifra annua con un segno accanto a un budget mensile non si capiva, e il verde faceva sembrare un successo un taglio ancora da fare. |
| D-PB34 | La review di PB3 si chiude dopo il giro 2 di Codex: la correzione di B2 (soglia del 40% in centesimi, `ab5bf9a6`) resta coperta dai test e dalla CI, poi si passa al giro sul Mac (D-WF-27). Presa dal proprietario il 28/12/2026. | Un terzo controllo di Codex limitato a B2. | È un solo confronto, e torna su 30.000 casi casuali ricalcolati a parte in centesimi interi. |

## 9. Punti aperti

- Nessuno bloccante. Da rivedere al giro Mac: se la barra a 390 manca (§ 6.2) e se 960 px bastano alla tabella con
  nomi lunghi di categoria (taglio con `…` e nome intero al passaggio).

## 10. Criteri di accettazione

Valori a mano, cifre inventate e tonde (WORKFLOW.md regole 7 e 9). Oggi della fixture: **20/12/2026**, calendario
italiano.

### 10.1 Finestra e anno (PB1) — test di `budgetPlan` / `expenseWindows`

1. `planYear(20/12/2026) = 2027`, `r = 12`; `planYear(15/03/2027) = 2027`, `r = 10`; `planYear(30/11/2026) = 2026`, `r = 2`;
   `planYear(10/01/2027) = 2027`, `r = 12`.
2. `planWindow(20/12/2026)` = dal 01/12/2025 al 31/12/2027 (Italia); nella media una riga del 01/12/2026 resta fuori, una del
   30/11/2026 23:30 italiane dentro.
3. Il suggerimento di una riga nuova (budget per tipo «Tutte le variabili», mensile) con 3.600 € di variabili da
   dicembre 2025 a novembre 2026 e 9.999 € nel 2025 prima di dicembre: **300 €** (non 9.999 ÷ 12).

### 10.2 Medie e previsioni (PB1)

Fixture: 12 mesi pieni, oggi 20/12/2026; Affitto (fisso) 800 € ogni mese; Viaggi (variabile) 600 € in quattro mesi;
Abbigliamento (variabile) 150 € in sei mesi; Salute (variabile) 240 € in un mese e 30 € in otto mesi; una riga
Ristoranti da 100 € «fuori dal budget».

4. Affitto a mano, senza serie: `total 9.600`, `monthly 800`, `forecast 9.600`, «al mese», «Usa 800 €».
5. Viaggi: `total 2.400`, 4 mesi su 12 → «all'anno», «Usa 2.400 €».
6. Abbigliamento: `total 900`, 6 mesi su 12 → «all'anno» (≤ 6), «Usa 900 €».
7. Salute: `total 480`, 9 mesi su 12, `peakShare 0,5 > 0,4` → «all'anno», «Usa 500 €» (480 ai 50).
8. Ristoranti: `total 0` → la categoria non compare se non ha un budget; `F = 100`.
9. Storico corto: Affitto solo negli ultimi 5 mesi (account nato a luglio 2026) → `n = 5`, `monthly 800`, `forecast 9.600`,
   «media su 5 mesi», «al mese».
9a. **Serie nuova**: Corso (fisso) 100 € al mese da settembre 2026, righe fino ad agosto 2027, aperta → `total 300`, `monthly
    25`, `forecast 1.200` (8 righe in calendario + 4 mesi che continuano), «al mese» anche con 3 mesi su 12, «Usa 100 €».
9b. La stessa con «Lascia finire» sull'ultima riga → `forecast 800`.
9c. **Rate**: 50 € al mese, ultima ad aprile 2027 → `forecast 200`, non continua.
9d. **Serie finita**: Palestra 40 € al mese fino a giugno 2026 → resta nella media, `forecast 0`.
9e. **Serie da rinnovare**: Affitto 800 € in serie con l'ultima riga a dicembre 2026, senza «Lascia finire» → `forecast 9.600`.

### 10.3 Entrate e conto del piano (PB1)

Fixture dello schizzo: entrate 3.000 € al mese per 12 mesi (36.000); nel 2025 34.800; spese 28.200 di categorie
(Affitto 9.600, Spesa alimentare 4.200, Svago 3.000, Viaggi 2.400, Ristoranti 1.800, Casa 1.800, Trasporti 1.440,
Bollette 1.320, Abbigliamento 900, Regali 600, Salute 480, Abbonamenti 360, Corso di inglese 300) più 600 «fuori dal
budget». Il Corso è la serie di 9a (previsione 1.200); per le altre la previsione è la media. Budget: mensili Affitto 800,
Spesa alimentare 350, Ristoranti 150, Trasporti 120, Bollette 110, Abbonamenti 30; annuali Viaggi 2.400, Regali 600.
Risparmio voluto 9.000 €.

10. Entrate proposte **36.000**, media **3.000**, ultimo anno solare **34.800**; risparmio degli ultimi 12 mesi
    36.000 − 28.800 = **7.200**, **20%**.
11. `P = 27.000`; `F = 600`; `L = 26.400`; `T* = 2.200`; frase dei picchi con 3.000 ÷ 12 = **250 €** (Viaggi, Regali).
12. `A = 1.560 × 12 + 3.000 + (3.000 + 1.800 + 900 + 480 + 1.200) = 18.720 + 3.000 + 7.380 = 29.100`; `over = 2.700`; frase
    «2.700 € oltre i 26.400 € sotto il tetto», «225 € in meno al mese».
13. Risparmio in percentuale 25 → 9.000 €, stesse cifre di 11–12.
14. Un budget di sottocategoria Spesa alimentare › Extra da 50 € al mese non cambia `A` (D-PB15); neppure un budget per
    tipo «Tutte le variabili» da 1.400 €, che non accende la riga «oltre il tetto» (D-PB21).
15. Tetto scritto 2.400: «Il tetto lascia spendere 2.400 € più del piano» (12 × 2.400 − 26.400).
16. Risparmio 40.000: `P ≤ 0` → «Il risparmio supera le entrate.», niente barra, «Salva il piano» acceso.
16a. Risparmio vuoto: niente barra, frase «Scrivi il risparmio che vuoi…»; risparmio 0: `P = 36.000`, il piano torna.
16b. Risparmio 20.000 e tetto proposto 1.280 usato: «I budget del mese sommano 1.560 €: 280 € oltre il tetto.», «Salva il
     piano» acceso.
16c. **Marzo** (oggi 15/03/2027, `r = 10`): budget di 17, medie ordinarie invariate, nessuna spesa a marzo. Speso a gennaio
     e febbraio: Affitto 1.600, Spesa alimentare 560, Svago 500, Casa 300, Ristoranti 260, Bollette 220, Corso 200, Trasporti
     180, Abbigliamento 100, Salute 80, Abbonamenti 60 = **4.060**; «fuori dal budget» 0. `F = 500`, `L = 26.500`, `A = 4.060 +
     14.000 + 2.220 + 6.150 = 26.430`, margine **70**; `T* = 2.240`. Ristoranti da 110 a 130: `A = 26.630` (**+200**), `over
     = 130`, «13 € in meno al mese».
16d. Un budget annuale di 500 € con 620 € già spesi entra con 620.
16e. Pillola: 800 Mese → Anno 9.600; 2.500 Anno → Mese 210; ritorno senza scrivere → 2.500.

### 10.4 «Adatta le variabili» (PB1)

17. Sulla fixture di 10.3: `Σa = 4.200 + 1.800 + 1.440 + 2.400 + 600 = 10.440`; `k = 1 − 2.700 / 10.440 = 0,74138`. Spesa
    alimentare 259,48 → **260**; Ristoranti 111,21 → **110**; Trasporti 88,97 → **90**; Viaggi 1.779,31 → **1.780**; Regali
    444,83 → **440**. `A = 1.400 × 12 + 2.220 + 7.380 = 26.400`; `over = 0` → «Il piano torna: … senza margine.»
18. Affitto, Bollette, Abbonamenti invariati; i budget per tipo e sottocategoria invariati.
19. Risparmio 20.000 (`L = 15.400`, `over = 13.700`): riducibile 10.440 − 360 − 20 = 10.060 → nulla cambia; «mancano
    3.640 €».
20. Un solo budget variabile mensile di 105 €, `r = 12`: `over = 60` → 100, `over = 0`; `over = 70` → 100 poi 90, `over = −110`.
20a. **Non gira a vuoto**: 20 e 30 € al mese, `over = 500` → riducibile 360, nulla cambia, «mancano 140 €».
20b. **Mai in su**: 500, 96 e 75 € al mese, `over = 60` → 500, **96**, 70; un budget di 5 € resta 5.
20c. **Già speso**: `r = 10`, Viaggi 2.000 all'anno con 1.500 spesi e 200 € al mese altrove, `over = 300` → 1.940 e 170.
20d. Prova su molte combinazioni casuali: termina, `over ≤ 0`, nessun budget sopra la partenza né sotto il minimo.

### 10.5 Il dato salvato (PB1)

21. Salvare con `yearPlans['2027']` e un `yearPlans['2026']` già presente: il documento riscritto li ha entrambi,
    `2026` identico.
22. Un documento senza `yearPlans` si legge con `yearPlans` assente, e la finestra parte da «Dallo storico» e
    risparmio vuoto.
22a. Salvare un budget con il risparmio vuoto non scrive `yearPlans['2027']` e lascia `2026`.
22b. A marzo, salvare solo un budget lascia `incomeProposedAt` com'era e aggiorna `savedAt`.

### 10.6 La finestra (PB2, e2e)

23. A 1440, fixture con il piano di 10.3: la finestra titola «Piano dei budget · 2027» (orologio della prova al
    20/12/2026), la riga ambra dice 2.700 €; «Adatta le variabili» porta Spesa alimentare a 260 e la riga a «senza
    margine»; «Salva il piano»; riaperta, ritrova 260, 9.000 € di risparmio e le entrate «Dallo storico» 36.000.
24. «A mano» con 42.000: spesa possibile 33.000, `L` 32.400, tetto proposto 2.700.
25. A 390: la striscia Entrate · Risparmio · Oltre resta visibile scorrendo le categorie; ogni bersaglio ≥ 44 px.
26. Demo: tutti i campi spenti, «Salva il piano» spento, come oggi.
27. Cambiare solo Mese · Anno accende «Salva»; una scrittura rifiutata lascia la finestra aperta con la bozza.
28. A dicembre la lettura dice «già da dicembre 2026»; a marzo «Valgono da marzo in poi».
29. A 820 le categorie sono schede e nulla esce di lato.

## 11. Correzione delle previsioni (28/12/2026): PB3 e PB4

```
Categoria: PB3 Critico · PB4 Normale
Motivo: PB3 cambia la previsione da cui escono «Usa», «Riparti dalle previsioni», verdetto e «Adatta le variabili»
        (createPlanReader, forecastAmount, addPromisedAmount in lib/utils/budgetPlan.ts, lette da BudgetPlanDialog e
        budgetPlanDraft). PB4 aggiunge frasi e una riga in «Da controllare»; nessuna cifra cambia.
Specifica: Claude | Critica: Codex (solo PB3) | Codice: Claude | Review: Codex (PB3), Claude in sessione nuova (PB4)
Verifica: casi di § 11.6; e2e cashflow.budget*; giro Mac di § 11.5
```

Schizzi, casi e decisioni D-PB25–D-PB32 approvati dal proprietario il 28/12/2026. **Riferimento visivo vincolante**:
https://claude.ai/artifact/1TenBoWmpPoqyfrDu7FH51. Dove questa sezione e i §§ 5–6 dicono cose diverse vale questa.
Letto sul codice di `main` 612c6b8; integrata dopo la critica di Codex (giro 1, 28/12/2026: ordine unico delle serie, mese di
passaggio, criteri 42–47) sul codice di `main` faf58f1.

### 11.1 Il difetto

`O` (§ 5.3) toglie dallo storico solo le righe **di una serie**. Se una spesa scritta a mano diventa una serie, le vecchie
righe restano in `O` e la serie si somma in `Σ C(m)`: 500 € a mano da dicembre ad agosto e in serie da settembre danno
375 × 12 + 6.000 = **10.500 €**, non 6.000. Senza budget sulla categoria la cifra gonfia anche `A`, e «Adatta le variabili»
taglia budget che non vanno tagliati.

### 11.2 Le righe sostituite da una serie (PB3; D-PB25, D-PB26, D-PB31, D-PB32)

Funzione pura `replacedBySeries(rows, now)`, calcolata **una volta** sulle righe di `createPlanReader` e valida per ogni voce
(categoria, sottocategoria, tipo). Restituisce le righe sostituite, ognuna con la sua serie. Definizioni:

- **Serie**: solo le ricorrenze (`isRecurring` con `recurringParentId`). Le rate non sostituiscono nulla.
- **Inizio** = mese della **prima riga** della serie nella finestra letta (a pari data, `id` crescente). Quella riga decide anche
  l'importo `s` (valore assoluto), la categoria, la sottocategoria e se la serie conta per il budget, anche quando le righe
  successive sono state cambiate. **Fine** = mese dell'ultima. **Aperta** come in § 5.3.
- **Mese di una riga**: il mese su cui pesa (`judgedIndexOf`, IM6), non la data; per una riga di serie coincidono.
- **Riga simile**: a mano (`isSeriesRow` falso), `amount < 0`, non una commissione (`feeOfTransferId`, `feeOfTradeId`), stessa
  categoria e stessa sottocategoria (assente = assente), con `| |amount| − s | ≤ max(0,20 × s, 1 €)`, confronto in centesimi.
  Serie e riga devono contare entrambe per il budget (`countsTowardBudget`).

**Ordine unico.** Tutte le ricorrenze, mensili e annuali, si esaminano in una sola sequenza: dall'inizio più **recente** al più vecchio; a
pari inizio prima le annuali, poi l'importo più alto, poi `recurringParentId` crescente. Una riga appartiene **al massimo a una serie**: una volta
sostituita non è più disponibile per le successive, nemmeno nei conteggi dei passi 1 e 2.

**Serie mensile.**

1. Se la serie non è aperta, la fine è prima del mese di oggi e c'è una riga simile in un mese dopo la fine, non
   sostituisce nulla: la spesa è tornata a mano.
2. `k` = quante righe simili al mese si continuano a scrivere a mano:
   - il **minimo** sui mesi chiusi **dopo** quello di inizio, se ce n'è almeno uno;
   - altrimenti, se la serie è già cominciata (inizio ≤ mese di oggi, anche il mese di oggi stesso), le righe simili **nel mese di
     inizio**: serie e voce a mano insieme sono la prova che la spesa a mano continua;
   - altrimenti 0 (serie che comincia più avanti).
3. Si va indietro, mese per mese, dal più recente tra i mesi chiusi che precedono l'inizio, fino all'inizio dello storico. In un mese
   con più di `k` righe simili se ne sostituisce **una**: l'importo più vicino a `s`; a pari distanza la data più recente, poi `id`
   crescente. Un mese senza sostituzione si salta; al secondo di fila ci si ferma. Il mese di inizio non si tocca.

**Serie annuale**: si sostituisce una sola riga simile dello storico, tra quelle da **11 a 13 mesi** prima dell'inizio: l'importo più vicino a `s`, poi
la più vicina ai 12 mesi, poi la data più recente, poi `id` crescente.

**Compromesso sul mese di passaggio**: se nel mese di inizio la stessa spesa è scritta due volte per errore, a mano e in serie, fino alla chiusura
del mese dopo la voce a mano conta come una che continua (`k` = 1) e il doppio conteggio resta. Si corregge da solo quando si chiude un mese senza la voce a mano, o subito eliminando il
doppione. L'alternativa toglierebbe una spesa ancora attiva: un errore più grave, perché fa sembrare che il piano torni.

**Limiti accettati**: oltre la soglia il doppio conteggio resta; con sottocategorie diverse resta; se un abbonamento a mano
cessa e nello stesso periodo ne parte in serie un altro simile, il primo esce. In questi casi si scrive il budget a mano.

### 11.3 La previsione corretta (PB3)

Con `Q` = le righe sostituite della voce che cadono nello storico:

- `O = (total − righe di serie − Q) / n`. Con `n = 0`, `O = B = OA = 0`, come oggi.
- `B`, i mesi prima di una serie **mensile** che comincia più avanti: per ogni riga di `Q`, `importo / n × (mesi che restano prima
  dell'inizio della sua serie)`; 0 se è già cominciata o se è annuale.
- `OA = O × r + B`, la **spesa ordinaria nei mesi che restano**. Prende il posto di `O × r` ovunque:

```
forecast    = R + Σ C(m) + max(OA, I)
«Usa»         ordinaria all'anno max(OA, I) · al mese max(OA, I) / r
«Aggiungili»  max(OA, I − G) + G
```

Le somme di ogni voce perdono il residuo dei decimali binari (al milionesimo di euro, non al centesimo: le quote di `OA` restano precise), e così la cifra di
«Usa» prima dell'arrotondamento: a mezzo passo l'ordine delle righe spostava «Usa» di 10 € (review di Codex, B1).
La soglia del 40% di § 5.4 si confronta in centesimi interi: 40,84 su 102,10 è il 40% esatto, quindi «al mese» (B2).

`VoiceForecast` espone `OA` e le righe sostituite. **Non cambiano**: `total`, `monthly`, `monthsWithSpending`, `peakShare` e la proposta
mese/anno (sono lo speso vero), `R`, `I`, `G`, `C(m)`, il minimo `⌈M⌉`, `F` (non somma le serie a parte) e le entrate.

### 11.4 La nota delle voci sostituite (PB3; D-PB27)

- Sotto il nome della voce con `Q` non vuoto, **su una riga sua**, dopo l'eventuale nota di § 6.1 (anche quella ambra):
  «{k} voci a mano ora sono in serie: contate una volta», con k = 1 «1 voce a mano ora è in serie: contata una volta». Se nessuna di
  quelle serie mette qualcosa nei mesi che restano: «{k} voci a mano di una serie finita: fuori dalla previsione» («1 voce …»).
- La riga è un pulsante con chevron e `aria-expanded`, tono `calendar`, bersaglio di 44 px al tocco. Aperta, una frase per serie: «Da
  {mese anno} a {mese anno}, {importo} € al mese.» («ad» davanti ad aprile e agosto; una sola voce: «{giorno mese anno},
  {importo} €.»; importi diversi: «tra {min} e {max} € al mese»). Se tra il primo e l'ultimo mese ce n'è uno saltato, la frase dice quante
  sono: «{k} voci da {mese anno} a {mese anno}, {importo} € ciascuna.» Con più serie la frase comincia dal nome (`reminderName`) e «: ».
- In fondo «Restano nella media, non nella previsione.»; se una serie mensile comincia più avanti (`B > 0`), dopo la sua frase «Nella previsione
  contano fino a {mese prima dell'inizio}.» e la chiusura è «Restano nella media.»
- **Precisazioni di PB3**: con una voce sola i verbi vanno al singolare («conta fino a…», «Resta nella media…»). Una voce accantonata o senza un
  giorno certo si dice con il mese su cui pesa («Febbraio 2027, 240 €.»), non con la data tecnica.
- La nota «in calendario {X} € al mese» (`describeVoiceNote`) confronta `OA / r + Σ C(m) / r` con la media: oggi legge `O`, che con `B > 0`
  la farebbe comparire a torto.
- Vale per categorie, sottocategorie e tipi. Nessun interruttore e nulla di salvato.

### 11.5 Quando fare il piano (PB4; D-PB28–D-PB30)

- **Dicembre, senza un piano salvato per `Y`**: in `describePlanOpening`, tra le due frasi di oggi, anche nella forma corta: «Conviene farlo a
  gennaio, quando le medie comprenderanno anche dicembre.» Con il piano di `Y` già salvato la frase non c'è.
- **Gennaio, con un piano salvato prima del 1° gennaio di `Y`** (`savedAt`, giorno italiano): in testa al corpo della finestra, riquadro
  neutro «Hai salvato il piano il {data}. Ora le medie comprendono tutto il {Y−1}: ricontrolla entrate e previsioni.» Con `n < 12`:
  «comprendono anche dicembre {Y−1}». Sparisce al primo salvataggio o a febbraio.
- **Entrate «Dallo storico» senza dicembre** (nessuno degli `n` mesi è un dicembre, `n > 0`): in coda alla nota «Dicembre non c'è: se
  ricevi la tredicesima, aggiungila a mano.» Non compare con la cifra già salvata («Proposta il …»). La cifra proposta non cambia.
- **Promemoria in «Da controllare»**, ultima riga del riquadro: titolo «Piano dei budget {Y}», sotto «Le medie comprendono tutto il {Y−1}.» (o
  «anche dicembre {Y−1}»), un pulsante «Apri il piano» che apre la finestra e riprende il fuoco alla chiusura.
  - Compare dal 1° al 31 gennaio (calendario italiano) se la configurazione è letta, ha un tetto o almeno un budget di spesa e
    **non** ha `yearPlans[Y]`. Sparisce al salvataggio del piano. Un piano salvato a dicembre non la fa comparire.
  - Conta come una voce in «{n} voci» e mostra il riquadro anche da sola; non entra in «Sono tutti arrivati». Lettura: «Il piano dei budget
    {Y} è da fare.», dopo le altre frasi. Nella demo il pulsante è spento come gli altri.

**La differenza dalla previsione, a parole (PB4; D-PB33).** Riferimento visivo vincolante: https://claude.ai/artifact/YNixUcv5wqSbuLdTeuHcVk,
proposta A. Sostituisce la colonna «vs previsione» di § 6.1.

- La colonna esce dalla tabella. Sotto campo e pillola del budget, allineata a destra, una frase in tono neutro (`text-muted-foreground`): «{X} € al mese in meno
  della previsione» o «in più», con un budget annuale «{X} € all'anno in …». Vale per categorie, sottocategorie e tipi, e compare anche nelle schede (tablet e
  telefono), sotto il campo.
- Lo scarto resta quello di oggi (`writtenSpending − forecast`, D-IM17). `X` è lo scarto intero con un budget annuale, lo scarto `÷ r` con uno mensile; euro interi.
- Nessuna frase: senza budget; con una cifra che non si legge; entro la tolleranza di oggi (60 € sull'anno i mensili, 25 € gli annuali); con il budget
  sotto lo speso o in calendario, perché lo dice già la nota ambra sotto il nome. Neppure per una voce senza storico
  né previsione (precisazione di PB4).

**Task.** Una PR ciascuna, in ordine. PB3 parte da `main` con la PR 410 (unita il 28/12/2026), che ha cambiato gli stessi file.

| Task | Cosa | File |
| --- | --- | --- |
| **PB3** · Una spesa, una volta | §§ 11.2–11.4 | `lib/utils/budgetPlan.ts`, `budgetPlanNarrative.ts`, `components/cashflow/budget/BudgetPlanDialog.tsx`, `BudgetVoiceList.tsx`; test `budgetPlan`, `budgetPlanDraft`; `doc/guide/cashflow-budget.md` |
| **PB4** · Quando fare il piano, e la differenza a parole | § 11.5 | `budgetPlanNarrative.ts`, `BudgetPlanDialog.tsx`, `BudgetVoiceList.tsx`, `PlanLedger.tsx`, `recurringReminders.ts` (lettura), `DaControllareTile.tsx`, `ExpenseTrackingTab.tsx`; guide cashflow-budget e cashflow-tracciamento |

**Giro Mac** dopo PB4, salvo rinuncia: `perf:build` + `perf:budget` (Cashflow è già oltre il tetto: niente moduli del piano nel
chunk della pagina), `mobile:budget`, aspetto a 1440 e 390 della nota aperta e della riga di gennaio.

### 11.6 Criteri di accettazione

Oggi 20/12/2026, `Y` = 2027, `n` = 12 salvo dove scritto; una riga a mano al mese. Conti a mano.

30. Tabella approvata (previsione, tra parentesi quella di oggi):

| Caso | Previsione | Conto |
| --- | --- | --- |
| a. 500 a mano dic–ago, serie da settembre | **6.000** (10.500); «Usa» 500 al mese | 500 × 12 |
| b. Come a, `n` = 10, a mano da marzo | **6.000** (9.600) | 500 × 12 |
| c. 500 a mano, serie a 550 | **6.600** (11.100) | 550 × 12 |
| d. 500 a mano, serie a 700 | **12.900** (12.900) | 200 > 140: 4.500 + 8.400 |
| e. Come a, più 80 al mese a mano nella stessa sottocategoria | **6.960** (11.460) | 6.000 + 960 |
| f. 60 a mano il 3/10/2026, serie annuale dal 3/10/2027 | **60** (120) | 60 × 1 |
| g. 12 a mano poi in serie da settembre, 10 a mano dic–nov | **264** (372) | `k` = 1: 144 + 120 |
| h. 12 in serie da settembre, 10 a mano dic–nov | **264** (264) | `k` = 1, una al mese: nulla da togliere |
| i. 13 in serie da settembre e 11 in serie da novembre, prima a mano | **288** (526) | 156 + 132 |
| l. 40 a mano dic–giu, serie lug–nov con «Lascia finire» | **0** (280) | spesa conclusa |
| m. 500 a mano dic–nov, serie da marzo 2027 | **6.000** (11.000) | `B` = 1.000, più 500 × 10 |
| n. Oggi 15/03/2027: a mano mar–ago 2026, serie da settembre | **6.000** (8.500) | `R` 1.000 + 500 × 10 |
| o. 500 sempre in serie | **6.000** (6.000) | nulla da togliere |

31. In a–c `total` e `monthly` restano quelli di oggi (a: 6.000 e 500), e così il periodo proposto.
32. Soglia: serie a 100, a mano 80 e 120 dentro, 79,99 e 120,01 fuori; serie a 2, a mano 3 dentro, 3,01 fuori.
33. Interruzioni: serie da settembre, a mano dic–mag e luglio (giugno e agosto saltati, mai due di fila) → tutte sostituite; dic–mag soltanto
    (giugno, luglio e agosto vuoti) → nessuna.
34. Serie settembre–ottobre finita e di nuovo a mano a novembre → nulla da togliere.
35. Non sostituiscono: rate; una riga di sottocategoria diversa; una riga «fuori dal budget»; una commissione; una riga nel mese di inizio.
36. Il risultato non dipende dall'ordine delle righe in ingresso (prova con ordini casuali).
37. **Conto del piano**: entrate 30.000, risparmio 9.000, `F` 0; Affitto come a, senza budget; Spesa alimentare 600 e Ristoranti 300 al
    mese, Viaggi 3.000 all'anno, spesi uguali nello storico. `A` = 7.200 + 3.600 + 3.000 + 6.000 = **19.800**, margine **1.200** (oggi 24.300, oltre di
    3.300, con «Adatta» a 450, 230 e 2.280).
38. Nota di a: «9 voci a mano ora sono in serie: contate una volta»; aperta «Da dicembre 2025 ad agosto 2026, 500 € al mese. Restano nella media,
    non nella previsione.» Con f «1 voce…» e «3 ottobre 2026, 60 €.»; con l la frase della serie finita. Con un budget sotto l'impegnato
    si vedono la nota ambra e questa.
39. Entrate 2.000 al mese da gennaio 2026 e 4.000 a dicembre: il 20/12/2026 propone **24.000** con la frase sulla tredicesima; l'8/01/2027 **26.000** senza.
40. Frasi: il 20/12 il consiglio di gennaio c'è senza piano e non c'è con il piano 2027 salvato; l'8/01/2027 con piano salvato il 20/12 c'è il
    riquadro, con piano salvato il 3/01 no, il 1° febbraio no.
41. Promemoria: c'è l'1 e il 31 gennaio 2027 con un tetto e senza piano 2027; non c'è il 31/12, il 1° febbraio, con il piano 2027, senza tetto né
    budget, a configurazione non letta. «Apri il piano» apre la finestra; salvato il piano, la riga sparisce (e2e).

**Dalla critica di Codex** (giro 1, 28/12/2026; conti a mano del revisore, categoria senza budget):

42. **Due abbonamenti insieme** (B1): 120 a mano da dicembre a novembre, un altro da 120 in serie da novembre 2026, aperta. `k` = 1 dal mese di inizio, nulla
    sostituito: previsione **2.880** (1.440 + 1.440), «Usa» **240** al mese. Lo stesso con la serie da dicembre 2026 e la voce a mano anche a dicembre.
43. **Doppione nel mese di passaggio**: 120 a mano da gennaio a novembre 2026, serie da novembre. Il 20/12/2026 (`n` = 11, primo mese gennaio) nulla è
    sostituito; l'8/01/2027, con dicembre chiuso senza voci a mano, `k` = 0 e ne escono dieci: 1.440 + 120 = **1.560** (resta il doppione di novembre).
44. **Una riga contesa** (B2): 120 a mano da aprile a novembre 2026, serie mensile da marzo 2027 e annuale da aprile 2027, tutte da 120. L'annuale viene prima e
    prende aprile 2026, la mensile le altre sette: `B` = 7 × 120 ÷ 12 × 2 = 140, serie 1.200 + 120, previsione **1.460**.
45. **Con una spesa accantonata** (IM6): oggi 15/03/2027, `n` = 12, `r` = 10. 240 a mano accantonati a febbraio 2027 e da pagare a giugno, serie mensile da agosto 2027 a
    240, una voce singola da 50 a maggio. `total` 240, `monthly` 20, `R` 240, `O` 0, `B` = 20 × 5 = 100, `I` = `G` = 50, serie 1.200: previsione **1.540**, «Usa»
    all'anno **1.550**, «Aggiungili» **1.600** (1.590 ai 50 €). La riga accantonata non è contata di nuovo a giugno.
46. Spareggi: a pari importo e data vince l'`id` più basso; il criterio 36 vale anche con serie annuali e mensili insieme.
47. Nota di 30m: «12 voci a mano…», aperta «Da dicembre 2025 a novembre 2026, 500 € al mese. Nella previsione contano fino a febbraio 2027. Restano nella
    media.», senza «in calendario». Con il mese saltato di 33: «7 voci da dicembre 2025 a luglio 2026, 500 € ciascuna.»

**Giro 2 di Codex** (B3, regola scelta dal proprietario il 28/12/2026: si contano le voci):

48. **Una spesa occasionale simile**: 120 a mano ogni mese da dicembre 2025 a novembre 2026, più una seconda da 120 a ottobre; serie da 120 da novembre 2026. `k` = 1, ne esce
    una, a ottobre: 1.440 + 1.440 = **2.880**, «Usa» **240** al mese.
49. **Due abbonamenti uguali, uno passa in serie**: 120 a mano da dicembre a novembre e altri 120 a mano da dicembre a ottobre; serie da 120 da novembre. `k` = 1, ne
    escono undici: **2.880** (senza togliere nulla sarebbero 2.760 + 1.440 = 4.200).

**La differenza a parole** (PB4, D-PB33; previsione 7.200 € salvo dove scritto, `r` = 12):

50. 510 al mese: 6.120 − 7.200 = −1.080, ÷ 12: «90 € al mese in meno della previsione». 3.500 all'anno su 3.000: «500 € all'anno in più della previsione». Durante l'anno, con
    `r` = 10, 1.200 già spesi e 510 al mese: 1.200 + 5.100 − 7.200 = −900, «90 € al mese in meno della previsione».
51. Nessuna frase con 600 e con 605 al mese (60 € sull'anno), con 3.025 all'anno su 3.000, senza budget, con una cifra illeggibile, e con 90 al mese su 100 in calendario, dove
    resta la nota ambra. La tabella non ha più la colonna; a 390 la frase è nella scheda.
