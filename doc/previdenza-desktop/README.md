# Previdenza su desktop (dossier)

```
Categoria: diffuso (PD1, PD3); critico PD2 — confermata dal proprietario il 23/12/2026
Motivo: PD1 e PD3 cambiano disposizione e testi su primitive condivise (`useFillRows`, `tileFill`, `PageVerdict`), non i
        numeri; PD2 mostra un numero nuovo su cui si giudica il fondo.
```

> Card Todoist «review anche alla UI desktop della pagina Previdenza» (`6j9j8X382R2HVv9J`). Review di design del
> 23 dicembre 2026. D-PD1–D-PD7 prese dal proprietario lo stesso giorno («Tutte e sette, con i miei consigli»).
> Specifica tecnica (§ 8) scritta il 23/12/2026, dopo l'unione della PR #355 (TB4). D-PD8–D-PD10 prese lo
> stesso giorno; D-PD11 riscritta e presa il 26/12, con la verifica di PD2 (§ 8.3).
>
> **Riferimento visivo** (WORKFLOW.md regola 8): https://claude.ai/artifact/9APieH3fXXN2vgwSqxDGyC, oggi e proposta. Le
> proposte sono montate sulla pagina vera con dati inventati; i testi nuovi sono una prima stesura. Dove schizzo e testo
> dicono due cose diverse vale il testo.

## 1. Obiettivo

La pagina risponde a «il fondo sta lavorando?» senza ripetere le cifre, senza buchi e senza una lista che ne occupa
quasi metà. Misure a 1440, dall'alto della pagina al fondo dell'ultimo tile:

| Caso | Oggi | Proposta |
| --- | --- | --- |
| Un fondo, 7 mesi, TFR e datore | 1.707 px | 1.067 px |
| Due fondi, 11 mesi, tre nature | 2.064 px | 1.079 px |

Problemi trovati: tabella Versamenti stretta e centrata, con circa 375 px vuoti per lato a 1440 e 615 a 1920; righe da
49 px per un cestino invisibile; «registrato il…» su ogni riga; Versato ripete il registro; le letture ripetono le cifre
sotto; note finali di 3–4 righe contro la regola di una; bianco in Anno fiscale di 52 px con un fondo e 164 con due.

## 2. Perimetro

**Incluso**: la griglia di Previdenza da `desktop:` in su; i tile Il fondo oggi, Rendimento, Anno fiscale, Versato e
Versamenti; Dettaglio; le loro frasi in `pensionNarrative.ts`.
**Escluso**: campi e salvataggio delle finestre «Registra versamento» e «Aggiorna valore» (nella seconda entrano solo le
istruzioni di D-PD4); il tastierino con la virgola (card madre); le formule
di rendimento e fisco; il verdetto.

**Effetti sotto `desktop:`**: la riga chiusa «Versato» si unisce a «Versamenti», che si apre con i totali per natura e poi
la lista di oggi; le celle della striscia che aprivano Versato aprono Versamenti; le frasi più corte valgono anche lì,
e così le note di una riga; Il fondo oggi non stampa più «versati in tutto» (lo dice la frase) e Rendimento perde la riga
«Contributo datoriale», che passa in «Come si calcola»; Dettaglio sparisce; il pulsante «Aggiorna valore» nel tile resta.

## 3. Casi d'uso

1. Apro la pagina e vedo se in un mese manca il TFR o la quota del datore.
2. Ho registrato un importo sbagliato: apro il mese ed elimino quel versamento.
3. A gennaio c'è un mese solo, a dicembre dodici: nessun tile cambia posto e non ci sono buchi. L'unica eccezione è un
   fondo senza ancora un grafico (D-PD10).
4. Voglio sapere da dove viene la crescita: apro «Come si calcola» in Rendimento.
5. Guardo il grafico e distinguo quello che ho versato da quello che ha fatto il mercato.
6. Due persone confrontano i loro fondi riga per riga.

## 4. Composizione

Il fondo oggi 5 (due righe) | Rendimento 3 · Anno fiscale 4, sotto Versamenti 7. Il grafico assorbe la differenza, da 180 px
in su. Senza grafico Il fondo oggi sta su una riga e Versamenti prende tutte le 12 colonne (D-PD10). Versamenti mostra i
7 mesi più recenti, 5 con due o più contribuenti, poi «Mostra tutti gli N mesi». Quando si apre un mese o l'elenco
intero la pagina si allunga e il grafico con lei.

## 5. Regole

- **Riga del mese**: raggruppa per mese della `date`, dentro l'anno d'imposta scelto. Una colonna per ogni natura presente
  nell'anno, più il totale. Due versamenti della stessa natura si sommano. Una natura assente nel mese stampa «–».
- **Mese aperto**: una riga per versamento con natura, data, data di registrazione se di un mese successivo, note, conto,
  fondo (se più di uno), importo ed eliminazione in due clic, come oggi.
- **Riga dei totali**: importo, quota e deducibilità per natura. Sempre visibile, anche con l'elenco ridotto, e calcolata
  su tutto l'anno.
- **Centesimi**: euro interi nelle cifre di sintesi; centesimi nel valore del fondo, nella tabella e nel conto della crescita.
- **Capitale entrato** (D-PD5): valore al primo mese della finestra misurata più i versamenti di ogni natura, nel mese in cui
  muovono il valore (`valueEffectMonth`). All'ultimo punto, valore meno capitale entrato è il «Guadagno di mercato».
  Se il rendimento non è misurabile la linea non si disegna.

## 6. Decisioni

| ID | Stato | Decisione | Alternative scartate e motivo |
| --- | --- | --- | --- |
| D-PD1 | **Presa** (23/12) | Versamenti diventa una tabella con una riga per mese e una colonna per natura, accanto al grafico. Supera D-UM13 (N6) per Versamenti. | La lista di oggi larga e più bassa (656 px): resta in fondo, con data e importo lontani, e in un anno pieno ha 24 righe. |
| D-PD2 | **Presa** (23/12) | Il tile Versato sparisce: i totali per natura sono l'ultima riga della tabella. | Tenerlo: stesse cifre due volte, e manca il posto accanto al grafico. |
| D-PD3 | **Presa** (23/12) | Letture brevi che non ripetono le cifre del tile; note di una riga con il metodo dietro «Come si calcola». Resta visibile «Stima, non consulenza fiscale». Le spiegazioni degli stati non misurabili restano intere. | Testi di oggi: ripetono e allungano i tile. |
| D-PD4 | **Presa** (23/12) | Dettaglio sparisce: il conto della crescita si apre da «Come si calcola» in Rendimento, le istruzioni stanno in «Aggiorna valore». Al primo uso, senza niente di misurato, le istruzioni restano in pagina. | Sezione in fondo, come oggi: in parte ripete Rendimento e lascia circa 100 px vuoti. |
| D-PD5 | **Presa** (23/12) | Il grafico mostra anche il capitale entrato; lo spazio fra le linee è il mercato. In una PR a parte. | Una curva sola: i versamenti sembrano rendimento. |
| D-PD6 | **Presa** (23/12) | Con due contribuenti, Rendimento e Anno fiscale hanno una colonna per persona, senza la barra del tetto. Da tre in su, blocchi. | Blocchi impilati: 164 px vuoti in Anno fiscale. |
| D-PD7 | **Presa** (23/12) | Su desktop «Aggiorna valore» sta solo nella fascia in alto, che non scorre. | Anche nel tile: doppione sempre visibile, che a 1440 va a capo. |
| D-PD8 | **Presa** (23/12) | La riga «Contributo datoriale» esce da Rendimento e resta in «Come si calcola». | Tenerla: conta la finestra misurata (900 €), mentre verdetto e tabella contano l'anno (1.050 €). Due cifre del datore diverse nella stessa pagina. |
| D-PD9 | **Presa** (23/12) | Rendimento e Anno fiscale aggiungono righe vere quando il vicino è più alto. Il numero di righe può cambiare con i dati (come D-TL2). | Righe fisse, come negli schizzi: fino a 89 px bianchi in Anno fiscale per chi non ha il plafond e 136–155 con un fondo non assegnato. |
| D-PD10 | **Presa** (23/12) | Senza grafico (primo mese, storico non letto) Il fondo oggi sta su una riga sola e Versamenti va a tutta larghezza. Le istruzioni del primo uso stanno in Rendimento. | Disposizione unica: circa 500 px bianchi nel tile principale per ogni fondo nuovo. |
| D-PD11 | **Presa** (26/12) | Con più contribuenti la linea parte dal mese in cui comincia l'ultima delle finestre e somma il capitale di ciascuno, contato dalla sua. Serve che siano tutti misurati e fino allo stesso mese. | **A.** Solo se le finestre partono dallo stesso mese (prima stesura): la linea manca quasi sempre, e il motivo scritto allora («lo spazio non è la somma dei guadagni») vale per B, non per questa. **B.** Una finestra comune, che riparte dal valore del mese più recente: lo spazio perde il guadagno precedente e non torna con i tile (§ 8.3, esempio). |

## 7. Criteri di accettazione

1. Sonda «niente buchi» (`e2e/noHoles.ts`) verde a 1280, 1440 e 1920 nelle situazioni del § 8.6 e, dopo PD3, con due
   fondi. Fino a PD3 la regola non vale con due fondi.
2. La somma dei mesi è uguale alla riga dei totali, anche con l'elenco ridotto.
3. Ogni versamento si raggiunge e si elimina da tastiera; la conferma dice la conseguenza come oggi.
4. A 390 e 768 cambia solo ciò che elenca il § 2.
5. **Caso di riferimento di D-PD5** (inventato): valore iniziale 3.018 €, sette mesi da 200 € di TFR e 150 € del datore,
   valore finale 5.575 €. Capitale entrato 3.018 + 7 × 350 = 5.468 €; mercato 5.575 − 5.468 = 107 €. Gli altri casi si
   preparano prima del codice (D-WF-21).
6. `perf:budget` e `mobile:budget` entro i tetti, sul Mac.

## 8. Specifica tecnica (ATE)

Scritta il 23/12/2026 sul codice di `main` dopo la PR #355. Le misure vengono da un prototipo usa e getta della pagina, non
committato, in 17 situazioni inventate a 1280, 1440 e 1920 (§ 8.5).

### 8.1 Ordine, ruoli e vincoli

| Task | Cosa | Decisioni | Categoria | Specifica → critica → codice → review |
| --- | --- | --- | --- | --- |
| PD1 | La pagina: tabella per mese, disposizione, testi, Dettaglio, pulsante | D-PD1–4, 7, 8–10 | diffuso | Claude → nessuna → Claude → Claude, sessione nuova |
| PD2 | Il grafico con il capitale entrato; euro interi nelle sintesi | D-PD5, D-PD11 | critico | Claude → nessuna, il proprietario approva i casi → Claude → Claude, sessione nuova (deroga del 26/12: niente Codex) |
| PD3 | Due contribuenti in colonne | D-PD6 | diffuso | Claude → nessuna → Claude → Claude, sessione nuova |

I ruoli seguono la PR #362, ancora in bozza. Finché non è unita vale `doc/workflow-classificazione.md` di `main`.

- **Gli euro interi passano da PD1 a PD2.** Un diffuso che tocca gli arrotondamenti si tratta come critico: così PD1 resta
  diffuso. In PD1 ogni cifra tiene i decimali di oggi.
- **PD1 parte dopo VI1** (virgola negli importi): tutte e due toccano `PensionValueDialog`.
- **PD1 e PD2 non vanno in parallelo con REN11 e REN7**, che cambiano `pensionReturn.ts`. PD2 si ricontrolla dopo REN7.
- **TB5** può ancora cambiare `useFillRows`, `tileFill` e `noHoles`: PD1 parte da `main` aggiornato e non li modifica.

### 8.2 PD1 · La pagina

**Dati, `lib/utils/pensionSummary.ts`**

- Nuova `groupLedgerByMonth(ledger: LedgerSummary): PensionMonthTable`, pura:
  - `natures`: le nature presenti nell'anno, nell'ordine volontario, TFR, datoriale;
  - `months`: `{ key: 'YYYY-MM', byNature, total, rows: LedgerRow[] }`, dal più recente. La chiave è il mese di `date`, non
    quello di `createdAt`;
  - `totals`: `{ byNature, total }`, sommati su tutte le righe dell'anno e mai sui mesi mostrati.
- Etichetta del mese: «novembre»; se l'anno di `date` non è l'anno d'imposta, «gennaio 2027».
- Percentuali e anno precedente vengono ancora da `summarizeVersato`: nessun secondo calcolo.
- `PENSION_SECTION_IDS.versato` e la sua riga spariscono. In `selectPensionStrip` la cella «Datore» apre `versamenti`.

**Disposizione, `PensionOverview.tsx`** (da `desktop:`)

- `data-testid="pension-grid"` sulla griglia, per la sonda.
- **Con il grafico** (`!snapshotsError && today.series.length >= 2`): Il fondo oggi 5 su due righe; Rendimento 3 e Anno
  fiscale 4; sotto, Versamenti 7.
- **Senza grafico** (D-PD10): Il fondo oggi 5, Rendimento 3 e Anno fiscale 4 su una riga; Versamenti 12 sotto.
- La scelta dipende solo dai dati, non da una misura: niente `chooseArrangement`. L'ordine nel DOM è uguale nei due casi.
- `SKELETON_CELLS`: 5 su due righe, 3, 4, 7.
- `PensionDettaglio.tsx` e `VersatoTile.tsx` si cancellano, con i testi che restano senza lettori.
- `onUpdateValue` resta sotto `desktop:`. In `FondoOggiTile` il pulsante prende `desktop:hidden`.

**Il fondo oggi, `FondoOggiTile.tsx`**

- Via la cifra «versati in tutto»: la dice la frase.
- Senza grafico, al suo posto il testo del § 8.4.

**Versamenti, `VersamentiTile.tsx`**

- Da `desktop:` una `<table>`: Mese, una colonna per natura, Totale, freccia. In fondo la riga dei totali con percentuale e
  deducibilità.
- La freccia è un `<button>` con `aria-expanded`, `aria-controls` e nome «Apri novembre 2026». Se ne può aprire più di uno.
- Il mese aperto ha una riga per versamento con ciò che elenca il § 5. Eliminazione, conferma e zona `aria-live` restano
  quelle di oggi (`useArmedDelete`, `ArmedConsequence`), con una sola zona `aria-live` per tile. Chiudere un mese annulla la
  conferma in corso. Eliminato l'ultimo versamento di un mese, il focus va alla freccia del mese seguente, o al titolo.
- Mesi mostrati: 7 con un blocco, 5 con due o più. Se ne resterebbe fuori uno solo, si mostrano tutti. Poi «Mostra tutti gli
  11 mesi» e «Mostra meno».
- Sotto `desktop:` resta la lista di oggi, preceduta dai totali per natura.

**Rendimento, `RendimentoTile.tsx`**

- Righe fisse: Guadagno di mercato; Ritorno sul tuo capitale, se il datore ha versato nella finestra. La riga «Contributo
  datoriale» passa in «Come si calcola» (D-PD8).
- Righe che entrano solo se c'è posto (D-PD9), con un blocco misurato, in quest'ordine: «Versamenti nel periodo»
  (`contributions.total`), «Crescita del valore» (`valueGrowth`), «Valore iniziale» (`startValue`). Si usano
  `useFillRows([[37, 37, 37]])` e `TILE_FILL_LIST_CLASS`.
- Senza misura: la spiegazione intera di oggi, le istruzioni brevi del § 8.4 e, se c'è posto, «Versati in tutto»
  (`contributionsAllTime`). Vale per ogni stato non misurabile e sostituisce il Dettaglio che si apriva da solo.
- Nota con `TileMethodNote`. Dentro: il conto valore iniziale + TFR + volontari + datore + mercato = valore finale, poi il
  testo di `RENDIMENTO_FOOTER`. Il conto c'è solo se il rendimento è misurato, a ogni larghezza.

**Anno fiscale, `AnnoFiscaleTile.tsx`**

- Contenuto di oggi con le frasi nuove. Con `flex-1` il bianco si divide fra cifra, barra e righe, al massimo 8 px per riga.
- Fondo non assegnato: sotto il collegamento, le righe «Deducibili», «TFR» e «Versamenti» dell'anno, sommate dal registro di
  quel fondo. Sono versamenti registrati, non una stima fiscale. Entrano se c'è posto.
- Nota con `TileMethodNote`: dentro, il testo di `ANNO_FISCALE_FOOTER`.

**«Aggiorna valore», `PensionValueDialog.tsx`**: contiene i due paragrafi di `COME_AGGIORNARE`. Quello che la finestra dice già
non si ripete.

### 8.3 PD2 e PD3

**PD2 · Capitale entrato.** Riverificata il 26/12/2026 su `main` 1bf3f0f, dopo PD1 e PD3. `computePensionReturn` e
`valueEffectMonth` sono quelle attese: REN11 è già dentro, REN7 non è iniziata.

*Un contribuente.* Nuova `buildPaidInCapitalSeries(result, contributions, months)` in `pensionPaidIn.ts`, pura: riceve la
finestra già misurata da `computePensionReturn` e i mesi della curva.

- La finestra e i versamenti contati sono gli stessi di `computePensionReturn`: mese di effetto dopo il primo punto e fino
  all'ultimo. Il filtro si estrae in una funzione usata da entrambe, non si copia.
- Primo punto della finestra: `startValue`. Ogni punto seguente: `startValue` più i versamenti con mese di effetto fino a quel
  mese. Un mese senza fotografia non ha punto, ma i suoi versamenti entrano nel punto successivo.
- Prima della finestra misurata la linea non c'è.
- **Identità**: all'ultimo punto, valore meno capitale = `marketGain`, al centesimo.

*Due o più contribuenti* (D-PD11). Per ogni mese della curva, da quello in cui comincia l'ultima finestra in poi:
capitale = somma, sui blocchi, di `startValue` più i versamenti del blocco dalla sua finestra fino a quel mese. Con le
stesse date è la somma semplice.

- **Identità**: all'ultimo punto, valore meno capitale = somma dei `marketGain` dei blocchi.
- La linea può partire staccata dalla curva: quello spazio è il guadagno già fatto da chi ha cominciato prima.
- **Le finestre devono anche finire nello stesso mese.** La prima stesura guardava solo l'inizio. Un fondo svuotato non ha il
  punto di oggi e la sua finestra si ferma prima: la curva scende del suo intero valore, i versamenti restano, e lo spazio
  non è più la somma dei guadagni. In quel caso la linea non si disegna. Se la fotografia del mese c'è già, la finestra
  arriva a oggi su un valore vecchio: perciò basta che il blocco oggi valga zero.
- Un blocco senza nemmeno un punto nella curva (fondo appena creato, valore zero) non conta e non la impedisce.

Esempio inventato. Marco: 5.000 € a gennaio, 200 € al mese da febbraio ad agosto, oggi 6.560 €, mercato 160 €. Anna: 3.000 € ad
aprile, 100 € al mese da maggio ad agosto, oggi 3.480 €, mercato 80 €. Ad aprile il fondo di Marco vale 5.630 €.

| | Aprile: valore | Aprile: capitale | Oggi: valore | Oggi: capitale | Spazio oggi |
| --- | --- | --- | --- | --- | --- |
| D-PD11 (C) | 8.630 | 5.000 + 600 + 3.000 = 8.600 | 10.040 | 5.000 + 1.400 + 3.000 + 400 = 9.800 | 240 = 160 + 80 |
| B | 8.630 | 8.630 | 10.040 | 8.630 + 800 + 400 = 9.830 | 210, non 240 |

Schizzo oggi, A, B e C (scelta): https://claude.ai/artifact/PdT1uwYC65HM3n2Fkz5msS

*Quando resta la curva di oggi*: un blocco con punti non misurato, finestre che finiscono in mesi diversi, versamenti o
storico non letti. Con i versamenti non letti la pagina riceve una lista vuota: decide `contributionsError`, come per la
frase e le cifre del tile, non lo stato dei blocchi.

*Il grafico.* `NetWorthSparkline` prende una seconda serie facoltativa, lunga quanto la prima, con `null` nei mesi senza linea.

- Scala verticale su entrambe, linea tratteggiata senza riempimento, valori nel passaggio del mouse. La riga del capitale
  manca nei mesi senza linea.
- La stessa curva morbida del valore: con mercato fermo le due linee devono coincidere anche fra un mese e l'altro.
- Lo spazio fra le linee è tinto, come nello schizzo di D-PD5; sotto il valore resta la sfumatura di oggi.
- Legenda come nello schizzo, al posto delle due cifre sotto la curva: tratto pieno e valore, tratteggio e capitale
  entrato, a destra il mercato con il segno. Così non aggiunge righe. Se a 390 non sta su una riga, il mercato non si
  stampa: lo dice già Rendimento. Senza la linea restano le due cifre di oggi.
- Panoramica e Patrimonio non la passano e devono restare identiche.
- La linea non dipende dall'anno fiscale: cambiare anno non la muove.

*Euro interi.* Le righe di Rendimento li stampano già (`formatSignedEuro` toglie i centesimi se non si chiede altro). Restano il
segno e il colore, da decidere sulla cifra stampata con `printedSign(valore, 0)`:

- `RendimentoTile`, `PensionPairTable` (nata con PD3) e la risposta della riga chiusa in `pensionNarrative.ts` usano due
  decimali: +0,30 € esce «0 €» in verde;
- il «questo mese, effetto mercato» di Il fondo oggi non controlla lo zero: 0 € esce «+0 €» in verde con la freccia.
- Le percentuali restano a due decimali. Restano i centesimi nel valore del fondo, nella tabella e nel conto di «Come si
  calcola».
- Ogni riga si arrotonda da sola: «Versamenti» più «Guadagno» può distare 1 € da «Crescita». Il conto al centesimo torna in
  «Come si calcola».

*Limite noto, non di PD2.* Se manca la fotografia del mese di un versamento, `computePensionReturn` lo toglie dal guadagno ma non
dal TWR: 1.000 €, 100 € in un mese senza fotografia, poi 100 € e 1.200 € danno guadagno 0 e TWR +10%. Le due linee si toccano, ed è
giusto. Il TWR lo corregge REN7.

*Casi di prova*, oltre a quello del § 7. Li ha calcolati a mano Claude, che scrive anche il codice: il proprietario ha
rinunciato a Codex per PD2 (26/12) e li approva lui prima del codice. Versamenti da 100 € al mese, salvo dove è scritto; il
versamento del primo mese è già dentro il valore iniziale. Ogni cella è valore / capitale.

| Caso | Aprile | Maggio | Giugno | Luglio (oggi) | Atteso |
| --- | --- | --- | --- | --- | --- |
| 1. Versamento di giugno registrato a luglio | 4.000 / 4.000 | 4.110 / 4.100 | 4.120 / 4.100 | 4.240 / 4.200 | +40 €. A giugno il capitale non sale: con la data di giugno sarebbe 4.200, una perdita finta di 80 € |
| 2. Manca la fotografia di maggio | 4.000 / 4.000 | nessun punto | 4.220 / 4.200 | 4.330 / 4.300 | +30 €. Giugno prende due versamenti |
| 3. Mercato negativo | 4.000 / 4.000 | 4.060 / 4.100 | 4.110 / 4.200 | 4.180 / 4.300 | −120 €, linea sopra la curva |
| 5. Due contribuenti, uno svuota il fondo a luglio | 7.000 | 7.170 | 7.290 | 5.340 | Nessuna linea: una finestra finisce a giugno, l'altra a luglio |
| 6. Pochi centesimi | 4.000 / 4.000 | 4.100 / 4.100 | 4.200 / 4.200 | 4.300,30 / 4.300 | +0,30 €: si stampa «0 €», senza segno né colore |

Il caso 4 è l'esempio di Marco e Anna qui sopra. Nel caso 5 il primo fondo vale 5.000, 5.110, 5.220 e 5.340 €; il secondo 2.000,
2.060, 2.070 e zero, con 50 € a maggio.

I valori e i versamenti passati alle funzioni di oggi danno gli stessi guadagni, tutti misurabili: annualizzato sotto l'8%.

*Come è stato scritto (PD2, 26/12).* La somma sui contribuenti e i casi senza linea stanno in `summarizePaidInCapital`
(`pensionPaidIn.ts`, un file a parte: serve solo a questa pagina). A 390 la legenda ha solo valore ed entrato: il mercato
compare da 768 in su. Previdenza pesa 652,7 KB su 663; FIRE passa a 874,2 e il suo tetto da 874 a 875. I casi sono in
`__tests__/pensionPaidIn.test.ts`; la sonda «niente buchi» ha un caso in più, due contribuenti con date diverse.

**PD3 · Due contribuenti.** Quando i blocchi sono esattamente due, Rendimento e Anno fiscale stampano una `<table>` con una
colonna per persona e `<th scope>` per righe e colonne. In Anno fiscale tutti e due devono avere un blocco fiscale;
altrimenti, e da tre in su, restano i blocchi.

- Rendimento: TWR, Annualizzato, Guadagno, Ritorno sul tuo capitale, Versamenti. Chi non è misurato ha «–», e la frase dice
  perché.
- Anno fiscale: Risparmio IRPEF stimato, Dedotto, Tetto, Ancora deducibili e Plafond residuo. Se nessuno dei due ha il plafond,
  al suo posto TFR. Senza RAL, «–» e il collegamento a Impostazioni sotto la tabella.
- Nomi lunghi: troncati, con il nome intero in `title`.
- Sotto `desktop:` restano i blocchi.

**Come è stato scritto (PD3, 26/12).**

- Con tutti e due i rendimenti non misurabili la tabella sarebbe di soli «–»: Rendimento resta com'è, con la spiegazione e le
  istruzioni. La tabella entra appena uno dei due è misurato.
- «Ritorno sul tuo capitale» non compare se nessuno dei due ha quota del datore nella finestra, come con un contribuente.
- Righe che entrano solo se c'è posto (D-PD9): in Rendimento «Crescita del valore» e «Valore iniziale»; in Anno fiscale
  «Versato deducibile», «TFR» (quando l'ultima riga è il plafond) e «Plafond creato quest'anno».
- Se almeno uno dei due è oltre il tetto, «Versato deducibile» è una riga fissa sotto il risparmio: «Dedotto» si ferma al
  tetto e la pagina non direbbe altrove quanto ha versato quella persona (review di PD3, giro 1).

**Misure (PD3).** La sonda passa a 1280, 1440 e 1920 con due fondi e 11 mesi, con e senza plafond. Il tile peggiore, a parte
quello col grafico, è Anno fiscale a 1280: 20 px in più, 4 per fascia; a 1440 e 1920 sono 0. Erano 164 con i due blocchi.

### 8.4 Testi definitivi

I dati nelle frasi sono inventati.

| Dove | Stato | Testo |
| --- | --- | --- |
| Il fondo oggi | versamenti registrati | «Da maggio 2026 sono entrati 2.450 € di versamenti.» |
| | nessun versamento | «Nessun versamento registrato.» |
| | senza grafico, meno di due mesi | «Il grafico parte dal secondo mese: a fine mese l'app salva il valore del fondo.» |
| | senza grafico, lettura fallita | «Lo storico mensile non si è caricato: il grafico torna quando ricarichi la pagina.» |
| Rendimento | TWR stampato sopra, sotto o uguale a zero | «Mercato in guadagno da maggio 2026.» · «Mercato in perdita da maggio 2026.» · «Mercato fermo da maggio 2026.» |
| | due, tutti misurati | «Mercato in guadagno per entrambi.» · «Mercato in perdita per entrambi.» · «Marco in guadagno, Anna in perdita.» |
| | non misurabile | la frase di oggi, intera, con il nome davanti se i blocchi sono più di uno |
| | istruzioni | «Ordine giusto ogni mese: prima registra i versamenti, poi scrivi il valore dell'estratto conto con «Aggiorna valore». L'estratto li contiene già.» |
| | nota | «Datore e TFR esclusi. Come si calcola» |
| Anno fiscale | sotto il tetto | «Puoi ancora dedurre 4.250 €; il TFR non conta.» La seconda parte solo se c'è TFR. |
| | tetto raggiunto | «Hai raggiunto il tetto deducibile.» |
| | oltre il tetto | «1.200 € oltre il tetto non si deducono.» |
| | niente di deducibile | «Il tetto di 5.300 € è tutto disponibile.» |
| | anno chiuso | «Nel 2025 restavano 4.250 € deducibili.» |
| | due persone | «Potete ancora dedurre entrambi.» · «Marco può ancora dedurre, Anna ha raggiunto il tetto.» · «Avete raggiunto entrambi il tetto.» |
| | senza RAL, non assegnato | le frasi di oggi |
| | nota | «Stima, non consulenza fiscale. Come si calcola» |
| Versamenti | più mesi | «Sette mesi versati, l'ultimo a novembre.» Da dieci in su in cifre: «11 mesi versati…» |
| | un mese | «Un mese versato: novembre.» |
| | nessuno | «Nessun versamento registrato con competenza 2026.» Senza tabella. |
| | a lato | «7 mesi · 14 versamenti» |
| | nota | «Nel 2025: 1.000 €. Per anno d'imposta, non per data. Che cosa succede se elimini». La prima parte solo se c'è un anno prima. |

- Il nome si usa solo con più contribuenti; con uno la frase dà del tu.
- Le frasi nuove valgono anche sotto `desktop:`.
- Con due persone la frase non somma i residui: il tetto è di ciascuno. Sostituisce la prima stesura dello schizzo («6.750 €
  in due»).
- «Mercato in guadagno» si decide su `printedSign` del TWR, come il colore della cifra.

### 8.5 Misure del prototipo

Limiti della sonda: 48 px di bianco in più per tile, 8 px per riga, 56 px per la fascia più alta. A 1440:

| Situazione | Griglia | Grafico | Bianco in più, tile peggiore |
| --- | --- | --- | --- |
| Primo mese, con grafico | 519 px | 195 px | 17 |
| 7 mesi, un fondo, senza plafond | 775 px | 450 px | 36, Anno fiscale |
| 7 mesi, un fondo, con plafond | 811 px | 487 px | 37, Rendimento |
| 11 mesi, tre nature | 811 px | 486 px | 36, Anno fiscale |
| Solo TFR | 757 px | 433 px | 35, Rendimento |
| Fondo non assegnato | 801 px | 477 px | 27, Rendimento |
| Senza grafico, un mese | 519 px | nessuno | 0 |
| Due fondi, 11 mesi | 808 px | 484 px | 18, Rendimento |

- Fra un tile e quello sotto non resta spazio in nessuna situazione, alle tre larghezze.
- **Da chiudere nel codice.** Tre situazioni nel prototipo superavano ancora un limite, e la soluzione scritta sopra non è
  stata rimisurata:
  1. rendimento non misurabile: «Versati in tutto» era fissa e lasciava 59 px in Anno fiscale a 1440 e 77 a 1280. Senza la riga
     erano 10 e 29. Perciò entra solo se c'è posto;
  2. due fondi con plafond: la riga TFR era fissa e lasciava 71 px in Rendimento. Senza erano 18. Perciò sostituisce il
     plafond e non si aggiunge;
  3. in Rendimento il bianco era diviso su due fasce da 18 px: va diviso su tutte le righe, entro 8 px ciascuna.
- Se una situazione resta oltre i limiti dopo tutte le righe vere, vale D-TL9: si scrive qui con la misura, non si riempie.

**Misure del codice (PD1, 24/12).** La sonda passa i limiti a 1280 (mouse), 1440 e 1920 con 1, 2, 7 e 11 mesi (con e
senza plafond), solo TFR, non misurabile e fondo non assegnato. Le tre situazioni qui sopra sono chiuse. Il grafico è più
alto del prototipo: a 7 mesi la griglia è di 833 px, a 11 di 870. Una situazione resta oltre il respiro di 8 px per riga e
vale D-TL9: **senza grafico, un mese**, a 1440 e 1920, dove non ci sono altre righe vere. «Il fondo oggi» ha 36 px in più
(fascia +18, la più alta 54) e a 1920 Rendimento ne ha 35 (fascia +20, la più alta 44). Restano entro 48 px per tile e 56
per fascia.

### 8.6 Prove

- **PD1, Vitest.** `pensionSummary`: raggruppamento per mese, gennaio con competenza dell'anno prima, due versamenti uguali
  nello stesso mese, totali uguali alla somma dei mesi, cella «Datore» che apre Versamenti. `pensionNarrative`: una prova per
  riga del § 8.4. `pensionRendimentoTile`: righe fisse e note.
- **PD1, e2e.** `pension.spec.ts`: disposizione, asse dell'anno su Versamenti, conto in «Come si calcola» al posto di
  Dettaglio, «Aggiorna valore» dalla fascia, eliminazione da tastiera dentro il mese. `pension.degraded.spec.ts`: istruzioni in
  Rendimento al posto di Dettaglio aperto. `pension.mobile.spec.ts`: tre righe, non quattro, e Versamenti con i totali.
- **PD1, sonda.** Nuovo `e2e/pension.senza-buchi.spec.ts` con account proprio: 1, 2, 7 e 11 mesi, senza grafico, senza plafond,
  non misurabile e fondo non assegnato, a 1280 (mouse), 1440 e 1920. Il tile con il grafico va in `stretchedChart`.
- **PD2.** Casi del § 8.3 in `pensionReturn.test.ts`, compresa l'identità con `marketGain`; una prova che `NetWorthSparkline`
  senza seconda serie disegna gli stessi tracciati di prima.
- **PD3.** Narrativa a due, e2e a 1440 della tabella, sonda con due fondi, con e senza plafond.
- **Sul Mac**, per ogni PR: `perf:build` e `perf:budget` (per PD2 il tetto di Previdenza è 663 KB), `mobile:budget` di
  `previdenza`, giudizio visivo a 1440 e 390.
- **Documenti, con PD1**: `doc/guide/previdenza.md`, `doc/indice.md`, `doc/cronologia.md`.

## 9. Punti aperti

- Altezza del grafico: il proprietario la riguarda con PD2 (scelta del 24/12).

Chiusi con questa stesura: etichetta di gennaio con competenza dell'anno prima (§ 8.2), testi stato per stato (§ 8.4), conto
della crescita sotto `desktop:` (§ 8.2: «Come si calcola», a ogni larghezza).
