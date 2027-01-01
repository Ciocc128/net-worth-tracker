# Piano di accumulo più semplice (dossier)

```
Categoria: critico e diffuso (SP1–SP4); critico (SP6); normale (SP5) — approvata dal proprietario il 28/12/2026
Motivo: SP1–SP4 cambiano le quote da comprare e ciò che il piano salva (`recalibrateInstallment`, `scheduleInstallments`,
        `setInstallmentLine`, `revisePlan`); le stesse cifre alimentano Bilanciamento, la catena e la revisione
        trimestrale (`reentries` in `app/dashboard/allocation/page.tsx`, letto da `rebalanceReview.ts`).
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex per SP1–SP4 e SP6; Claude, sessione nuova, per SP5
Verifica: casi di § 5.7 calcolati a mano e ricontrollati da Codex prima del codice; e2e sugli emulatori; giro sul Mac
```

> Card Todoist «Review UI/UX del piano di accumulo» (`6jCvgwCFxcp6WrwJ`, scadenza 15/01/2027). D-SP1–D-SP8 scelte dal
> proprietario il 28 dicembre 2026 («ok mi piacciono tutte») sugli schizzi oggi/proposta. **D-SP9–D-SP19**,
> nate scrivendo questa specifica e correggendola dopo la critica di Codex (giro 1, 28/12, su `43d8a08`: 8 bloccanti,
> 12 casi, «approvabile con correzioni»; esiti in § 13), confermate dal proprietario lo stesso giorno. Verifica di
> Codex fatta: gli ultimi due punti sono corretti in § 13.
>
> **Riferimento visivo** (WORKFLOW.md regola 8): https://claude.ai/artifact/34Bd7S6V2ZcrYmJTDrxe5G (privata del
> proprietario). Portafoglio e cifre sono inventati. Dove schizzo e testo divergono vale il testo; le differenze già
> note sono in § 7.

## 1. Obiettivo

Chi apre il piano capisce tre cose senza interpretare: **cosa compro questo mese**, **dove mi porta il piano**, **cosa
cambia se lo modifico**. Oggi i pesi si scrivono in quattro punti, la rata ha due avvisi, lo stesso piano finisce con
due cifre diverse e nella finestra di modifica la tabella è tagliata.

## 2. Perimetro

**Incluso**: Allocazione › Accumulo (Questo mese, Classi del piano, finestra del piano, Calendario), Strategia,
finestra «Ricalcola», testi di Bilanciamento e scheda iniziale di Ordini, catena a 390.

**Escluso**: Panoramica (oggi il piano non vi compare e la pagina supera già il suo tetto di peso); il solver
(`weightOptimizer.ts`); le regole di vendita della revisione; «Versa» consapevole del piano (alternativa scartata di
D-SP7); la card «Alleggerire Cashflow, Allocazione e Panoramica», che misura peso e prima schermata **dopo** questo lavoro.

## 3. Casi d'uso

1. Il 5 del mese apro Accumulo: vedo le quote ai prezzi di oggi e registro il primo acquisto. Da lì le altre non si muovono.
2. Compro dal broker e scrivo l'operazione in Movimenti prima di aprire Accumulo: la rata non cambia, mi chiede di confermare.
3. A novembre non ho comprato. A dicembre vedo la rata di novembre in ritardo e quella di dicembre, e posso farle entrambe.
4. Cambio il portafoglio modello: il piano aperto non si tocca, mi dice cosa otterrei e «Cambia il piano» me lo mostra.
5. Bilanciamento dice che Trend è sotto la banda: la stessa pagina mi dice se il piano basta a riportarcelo.

## 4. Come funziona oggi (riferimenti)

- Il calendario nasce all'attivazione (`scheduleInstallments`): quote intere, il non speso di una posizione passa alla
  sua rata dopo (`carry`). `Installment.carryInEur` lo salva come traccia.
- La rata aperta è confrontata con `recalibrateInstallment`, che riparte da portafoglio e cassa di oggi e **ignora il
  carry**. «Applica» scrive le quote nuove (`applyRecalibration`), «Lascia così» salva `recalibrationDismissed`.
- «Rivedi il piano» riscrive le rate dalla prima intatta (`buildRevisedPlan`), partendo da carry zero.
- La traiettoria delle classi (`projectClassTrajectory`) usa le rate salvate. La leggono Accumulo, il verdetto di
  Bilanciamento e la revisione trimestrale, che non vende una classe se il piano la riporta in banda.

## 5. Regole di calcolo

### 5.1 Il calendario vivo (D-SP1, D-SP9, D-SP19)

Nuova funzione pura `resolveLivePlan(plan, …)` in `lib/utils/accumulationLivePlan.ts`. Restituisce un piano con le
stesse forme di oggi, in cui le rate **riscrivibili** sono ricalcolate ai prezzi e con il portafoglio di oggi. È
l'unica fonte per: rata, catena, verdetti, prossime rate, Calendario, Classi del piano, colonna «Adesso» della
finestra, rientri di Bilanciamento e revisione. **Non scrive nulla**: aprire una pagina non salva.

- `k` = rata del mese corrente; prima dell'inizio vale 1. **Dopo l'ultimo mese non c'è rata viva**: il controllo viene
  prima di `findOpenInstallment`, che oggi riporterebbe all'ultima rata.
- Rata **intatta** = nessuna riga `executed`, `skipped` o con `transactionIds`.
- **Riscrivibili** = le rate intatte con indice ≥ `k`, anche non consecutive. `r` è la prima, `n` quante sono. Le rate
  passate e quelle già lavorate, anche future (dal Calendario si può), restano intere: righe, collegamenti, misure.
- `buildRevisedPlan` usa lo stesso criterio al posto di `findFirstIntactInstallment`, che oggi parte da una vecchia
  rata intatta e cancella quelle lavorate dopo. Accorciare il piano sotto una rata lavorata è rifiutato.
- **Matching o prezzi in caricamento, o in errore**: si mostrano le quote salvate, senza azioni che scrivono il piano.
- Prezzo d'acquisto mancante: la posizione tiene le righe salvate di tutte le riscrivibili e il loro importo salvato è
  impegnato una volta sola. Quando il prezzo torna, riparte dal suo riporto salvato.

### 5.2 Che cosa è già successo (D-SP10, D-SP18)

Ogni riga e ogni vendita sta in **uno** di questi stati, e tutte le funzioni (rata, proiezione, esito finale, vendite)
usano lo stesso:

| Stato | Effetto sul portafoglio e sulla cassa letti oggi |
| --- | --- |
| Eseguita, o con operazione proposta dal matching | Già dentro: non si aggiunge e non si toglie nulla, con le quantità **dell'operazione** |
| Da fare in una rata non riscrivibile | Contata come fatta: quote piene alla posizione, importo di oggi tolto alla cassa |
| Da fare in una rata riscrivibile | La decide il calcolo |
| Saltata | Non è successa e non succederà: i soldi tornano disponibili |

Per una vendita «già dentro» non si aggiunge il ricavo e non si tolgono altre quote. Il residuo di un acquisto o di una
vendita parziale confermati non resta dovuto: rientra nel calcolo (D-SP18).

**Rata `r` con un'operazione proposta.** Le sue quote si calcolano come se l'operazione non ci fosse (via le quote;
importo di nuovo in cassa solo se `linkedCashAssetId` è un conto sorgente, commissioni comprese se addebitate lì), così
la rata non cambia fra registrazione e conferma. Le rate successive partono invece dal portafoglio reale, con le righe
di `r` ancora da fare contate come fatte. Una proposta ignorata non conta come operazione della riga.

**Abbinamento.** Il matching lavora sulle righe vive, non solo su quelle salvate. «Registra» scrive sull'operazione
`planRef` (piano, rata, posizione): quel collegamento vince sul mese e recupera anche una rata di novembre comprata a
dicembre. Senza `planRef`, se i candidati sono più d'uno si conferma scegliendo quali.

**Arretrato scoperto.** Se le righe da fare e non riscrivibili costano più della cassa, la rata viva è zero e la scheda
dice quanto manca.

### 5.3 Disponibilità, budget e riporto (D-SP11, D-SP16)

**Disponibilità** al mese `m`, con `m = 1` per il mese corrente e `H` = ultimo mese del piano:

```
S(m) = conti sorgente − riserva                 (può essere negativo: la riserva è da ricostituire)
     + vendite da fare con mese previsto ≤ m    (una vendita in ritardo vale per il mese corrente)
     + entrata mensile × mesi dopo quello corrente, fino a m
     − righe da fare e non riscrivibili con mese ≤ m

D(m) = max(0, minimo di S(j) per j da m a H)
```

Lo zero si applica **alla fine**: sotto la riserva, entrate e vendite prima la ricostituiscono e solo il resto si investe
(casi 21 e 22). Il minimo sui mesi dopo protegge i soldi già impegnati in una rata futura lavorata (caso 23).
Quanto manca a un arretrato si calcola a parte: righe in ritardo − max(0, conti sorgente − riserva + vendite del mese).

L'entrata del mese corrente **non** si conta: se è arrivata è già nel saldo (D-SP16). La stessa regola vale per bozza,
attivazione, revisione e proiezione: `buildProjectedAssets` oggi somma `entrata × indice` anche per i mesi passati.

**Budget.** `L` = `D` dell'ultima rata riscrivibile, `B` = valore delle posizioni + `L`. Per ogni posizione:

```
deficit            d = max(0, peso × B − valore)
riporto            c = carryInEur di r, portato in [0, d]; assente = 0. Se Σc > L, tutti i c si riducono in proporzione
resto da dividere  F = L − Σc, diviso in proporzione a (d − c), come splitTowardTarget
quota mensile      q = parte di F / n
budget della rata  = riporto in entrata + q
quote              floor(budget / prezzo + 1e-9);  il non speso è il riporto della rata dopo
```

Il riporto si mette da parte **prima** di dividere il resto: è ciò che rende stabile il calendario anche con una
posizione sopra il suo peso. `carryInEur` si salva senza arrotondarlo.

**Tetto di cassa.** La spesa cumulata fino a ogni mese non supera `D(m)`, resto comune dell'ultima rata compreso. Se il
tetto taglia una rata, i budget si scalano in proporzione e la parte tagliata passa al riporto.

**Un solo motore**: attivazione, calendario vivo, anteprima e revisione passano da `scheduleInstallments` esteso.
`recalibrateInstallment` esce.

**Invariante**: a prezzi invariati, con entrate, vendite e acquisti fatti come previsto, la rata viva è uguale a quella
salvata, anche con posizioni sopra il peso. Se cambiano pesi, durata, cassa o prezzi, il budget totale resta `L`.

**Composizione cambiata.** «Sostituisci» tiene il riporto della posizione; unire somma i riporti; «Separa» lascia il
riporto alla posizione che contiene lo strumento che compra.

### 5.4 Le scritture (D-SP14)

La prima scrittura su una riga di `r` salva **nella stessa transazione** le rate vive riscrivibili, con `carryInEur`,
`residualEur` e prezzo usato, e poi la riga. Le quote sono quelle calcolate all'apertura della finestra. Il riporto
salvato è quello della rata **pianificata**, anche se poi salti o compri meno: ciò che non spendi rientra da `F`.

- **Registra è una scrittura sola.** `POST /api/asset-transactions` riceve in più `planLink` (piano, rata, posizione o
  vendita, versione attesa, rate da salvare). Il server verifica proprietario, versione e riga ancora da fare, poi
  scrive operazione, patrimonio e piano nella stessa transazione Admin (`commitTradeMutation`). Se un controllo
  fallisce **non registra nulla**. Così due schede aperte non possono comprare due volte.
- **Conferma passa dal server**, in una transazione Admin sola, perché `assetTransactions` non si scrive dal client. La
  richiesta porta, per ogni operazione scelta, l'ID e i valori mostrati. La transazione rilegge le operazioni e verifica
  che esistano, siano dello stesso proprietario, abbiano strumento, verso, data, quantità, prezzo, commissioni e conto
  uguali a quelli mostrati e non abbiano un `planRef` verso un'altra riga. Poi scrive la riga, con quantità e importo
  **riletti**, e il `planRef`. Un controllo fallito rifiuta tutto con «L'operazione è cambiata, ricarica la pagina».
  Scollega toglie il `planRef` per la stessa strada.
- **Versioni.** Piano e modello hanno un contatore `revision` (assente = 0), aumentato da **ogni** scrittura e
  verificato nella transazione: Registra, Conferma, Segna eseguita, Salta, Scollega, annulla, vendite, revisione,
  riattiva, chiudi. Versione diversa: rifiuto con «Il piano è cambiato, ricarica la pagina», nessuna scrittura.
  «Cambia il piano» verifica piano e modello; un modello creato nel frattempo conta come versione diversa.
- **Copertura.** Le scritture che salvano rate rileggono i conti sorgente: se la disponibilità è scesa sotto quella
  usata nel calcolo (tolleranza 0,01 €) si rifiuta e si ricalcola.
- **Scollega e annulla Salta**: se la rata torna intatta riprende a seguire i prezzi dal riporto **in entrata** salvato,
  e si azzerano `confirmedAt` e `measurement`, che oggi restano. L'operazione resta in Movimenti e torna candidata.
- La misura di chiusura si scrive dopo, a patrimonio aggiornato; se manca, il punto resta «previsto».
- `applyRecalibration`, `dismissRecalibration` e `shouldProposeRecalibration` escono. `recalibrationDismissed` resta
  leggibile e non si usa. Nessuna migrazione e nessuna modifica a `firestore.rules`.
- Sotto la riserva oggi non si compra, e resta l'avviso della riserva.

### 5.5 I pesi del piano (D-SP2, D-SP12, D-SP13)

- La finestra del piano non ha campi per i pesi. «Dal portafoglio modello» (predefinito) usa `applyModelToPositions`;
  «Quelli di adesso» lascia `positions` com'è. Entrambe non vendono le posizioni sopra il peso.
- Salvare il modello **non** tocca il piano aperto.
- Uno strumento posseduto e assente dal modello resta con peso 0: il piano non lo compra e non lo vende. «Vendi» è una
  scelta esplicita.
- «Sostituisci» e «Separa» scrivono piano **e** modello nella stessa transazione, e il piè di finestra lo dice. Con
  «Quelli di adesso» scrivono solo il piano.
- Senza modello il piano parte dai pesi di oggi e lo dice. Se non c'è nessuna posizione con un valore, i pesi di oggi non
  esistono: la finestra chiede prima di creare il modello. La scelta «Pesi di oggi», il secondo «Ricalcola» e «Aggiorna
  anche il portafoglio modello» escono.
- Le bozze e i piani esistenti con pesi propri si aprono su «Quelli di adesso» finché non scegli altro.

### 5.6 Oggi, fine piano e banda (D-SP4, D-SP15, D-SP17)

- **Oggi** = `compareAllocations` sul portafoglio di adesso, mai il punto del mese in corso della traiettoria.
- **A fine piano** = ultimo punto della traiettoria del calendario vivo. Una cifra sola in tutte le pagine.
- Confine della banda incluso, con tolleranza `1e-9`, in una funzione sola: oggi `classBandState` confronta senza.
- **Rientro** di una classe = primo mese, **quello corrente compreso**, da cui è in banda fino alla fine. Una classe in
  banda oggi e fuori alla fine è nominata.
- **Revisione trimestrale**: i rientri si calcolano con la banda **salvata** (`rebalanceRule.band`), mai con quella di
  prova scelta in Bilanciamento, che resta solo per la pagina. Per una classe sopra la banda oggi:

| Dove la porta il piano | Revisione |
| --- | --- |
| In banda fino alla fine | non vende: rientra con il piano (D-RB8) |
| Ancora sopra alla fine | valuta la vendita |
| Sotto la banda alla fine | non vende, e dice che il piano la porta sotto: «Cambia il piano» (D-SP17) |

- `N` = classi con target maggiore di zero oggi o a fine piano (R3, § 18), lo stesso insieme in tutti i confronti. `P` e `M` = classi in banda a fine
  piano con i pesi del piano e del modello. Riquadro solo se `comparePlanToModel(...).count > 0`:

| Caso | Testo |
| --- | --- |
| `M > P` | «Con i suoi pesi, a fine piano M classi su N sono in banda.» |
| `M = P` | «Con i suoi pesi le classi in banda a fine piano restano P su N.» |
| `M < P` | «Con i suoi pesi le classi in banda a fine piano scendono da P a M.» |

### 5.7 Casi di riferimento

Due strumenti senza leva: A 250 €, B 30 €. Pesi 60/40. Cassa 1.200 €, riserva 0, entrata 0, 4 rate. All'attivazione
`T` = 720 (A) e 480 (B); calendario: B 4 · A 1 + B 4 · A 1 + B 4 · B 4; riporti di A 0, 180, 110, 40; residuo 220 €.
Dopo la prima rata: B 4 quote, cassa 1.080 €. Siamo alla rata 2.

| # | Situazione | Conto per A | Rata attesa | Oggi (`recalibrateInstallment`) |
| --- | --- | --- | --- | --- |
| 1 | Nulla è cambiato | 180 + (720 − 180) / 3 = 360 | A 1 + B 4 = 370 € | A 0 + B 4 = 120 € |
| 2 | A scende a 200 € | 360 / 200 | A 1 + B 4 = 320 €, riporto A 160 | A 1 + B 4 = 320 € |
| 3 | Rata 1 mai fatta, cassa 1.200 € | come il caso 1 | A 1 + B 4 = 370 €, più B 4 in ritardo | A 0 + B 5 = 150 €, più B 4 in ritardo |
| 4 | A già comprata a 250 € dal conto sorgente, da confermare: cassa 830 € | si torna al caso 1 | invariata: A 1 «da confermare» + B 4 | A 0 + B 4 |
| 5 | Riga A della rata 2 saltata, B 4 fatta: cassa 960 € | riporto 110; (720 − 110) / 2 + 110 = 415 | rata 3 A 1 + B 4, rata 4 A 1 + B 4, residuo 220 €; A della rata 2 fuori dalla proiezione | A della rata 2 entra nella proiezione |

La colonna «Oggi» dei casi 1–4 è stata ottenuta eseguendo il codice attuale il 28/12/2026; quella del caso 5 leggendo
`buildProjectedAssets`.

Casi aggiunti con la critica di Codex. Calcolati a mano da Codex o da Claude e ricontrollati con uno script separato.

| # | Situazione | Atteso |
| --- | --- | --- |
| 8 | Pesi A 60, B 20, C 20; prezzi 100, 100, 5; A vale 800 €, cassa 200 €, 2 rate. Rata 1: C 10, B riporta 50 | rata 2 viva: d = 200 (B) e 150 (C), c = 50 (B), F = 100 diviso 150 : 150. **B 1 + C 10 = 150 €**, residuo 0, uguale alla salvata |
| 9 | Una posizione, prezzo 100; cassa 350, riserva 300, entrata 200, 2 rate, entrata del mese già sul conto | L = 250; rata 1: budget 125, tetto 50, 0 quote; rata 2: 2 quote; residuo 50 € |
| 10 | Caso 1 con la durata residua da 3 a 2 rate | A 1 + B 6, poi A 1 + B 6, residuo 220 € |
| 11 | Ultima rata: prezzo 100, cassa 150, riserva 100, entrata 100 | 0 quote, residuo 50 € |
| 12 | Cassa 0, vendita da 600 € prevista al terzo mese, 3 rate, prezzo 100 | 0, 0, poi 6 quote |
| 13 | 10 quote da 100 €, da venderne 3; vendita registrata e non confermata: 7 quote, cassa 300 € | disponibili 300 €, posizione 7 quote |
| 14 | Caso 4, proiezione a fine rata | A 1, B 8, cassa 710 € |
| 15 | Novembre intatto, dicembre con una riga registrata, poi «Cambia il piano» | dicembre invariato; si riscrive da gennaio |
| 16 | Due schede registrano la stessa riga da 250 € | una operazione, una quota, 250 € addebitati; la seconda scheda riceve il rifiuto |
| 17 | La scheda 1 ha il modello 60/40 aperto, la 2 salva 70/30, la 1 fa «Sostituisci» | rifiuto, il modello resta 70/30 |
| 18 | Target 70, banda salvata ±2, di prova ±5; oggi 76, fine 73 | la revisione valuta la vendita |
| 21 | Una posizione, prezzo 100; cassa 200, riserva 300, entrata 200, 2 rate | S = −100 e 100: 0 quote, poi 1; restano i 300 € di riserva |
| 22 | Come 21, senza entrata, con una vendita da 200 € al secondo mese | 0 quote, poi 1; restano i 300 € di riserva |
| 23 | Una posizione, prezzo 100; cassa 300; una rata riscrivibile oggi, 200 € da fare in una rata futura già lavorata | S = 300 e 100, D(1) = 100: 1 quota |
| 24 | Acquisto da 250 € da confermare; un'altra scheda lo elimina, poi Conferma | rifiuto; riga ancora da fare, piano invariato |
| 25 | Come 24, ma l'altra scheda cambia l'importo da 250 a 200 € | rifiuto; dopo il ricarico si conferma per 200 € |
| 26 | Due piani o due righe confermano la stessa operazione | la seconda conferma è rifiutata |

| # | Classe, target 70, banda 65–75 | Testo atteso |
| --- | --- | --- |
| 6 | oggi 72,0 · a metà 74,0 · fine 78,7 | «Azioni finisce sopra la banda» |
| 7 | oggi 64,0 · a metà 66,0 · fine 64,5 | fuori alla fine: nessun mese di rientro |
| 19 | oggi 78 · 74 · 76 · 73 · fine 72 | rientra dal terzo mese; la revisione non vende |
| 20 | oggi 78 · 74 · fine 64 | il piano la porta sotto: la revisione non vende e lo dice |

### 5.8 Gli strumenti che il piano non compra (SP7, D-SP29–D-SP33)

```
Categoria: critico (SP7)
Motivo: cambia quanto comprare di ogni strumento (`computeBudgets`), quindi rata, calendario, arrivo delle classi, Bilanciamento
        e revisione trimestrale, che leggono lo stesso piano vivo.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: casi 27–43 a mano e ricontrollati da Codex prima del codice; Vitest; e2e della finestra; giro sul Mac
```

**Regola.** Una posizione con peso 0 non entra nel totale su cui si misurano i pesi. In § 5.3 cambia solo `B`:

```
B = valore delle posizioni con peso > 0 + L
```

`L`, deficit, riporto, tetto di cassa e quote restano come sono. Un gruppo ha un peso solo: se è maggiore di zero contano
tutti i suoi strumenti, compresi quelli che non si comprano più. La regola sta in `computeBudgets` e vale quindi per bozza,
attivazione, calendario vivo, anteprima e revisione. `planCoveragePct` rifà lo stesso conto per conto suo: `B` diventa una
funzione sola, usata da entrambi.

**Che cosa continua a cambiare la rata.** I soldi: un acquisto fuori piano pagato da un conto sorgente abbassa la cassa, quindi `L`
(caso 30). Lo stesso acquisto pagato da un altro conto non cambia nulla (caso 27). Il solo valore di uno strumento a peso 0, il
suo prezzo e il suo ingresso nel piano all'apertura della finestra (D-SP22) non contano mai.

**Abbinamento.** Una posizione a peso 0 non è mai candidata nelle rate riscrivibili: `calculateLivePlan` la scarta prima di cercare le
operazioni, non dopo il primo calcolo. Altrimenti un acquisto di Z nel mese aperto torna per un giro in cassa, cambia il resto
comune e fa perdere l'abbinamento di un altro strumento (caso 38). Le sue righe passate o già lavorate si abbinano come oggi.

**Vendita parziale di uno strumento a peso 0** (D-SP32). Il ricavo entra in `L` dal suo mese, come oggi; le quote che restano non
contano (caso 29). Venduta in quantità diversa dal previsto, vale § 5.2: conta il ricavo vero, una volta sola (caso 41).

**Righe da fare di una posizione portata a peso 0.** Il loro importo resta impegnato e si toglie da `L`; il loro valore non entra in
`B` (caso 32). Se la posizione non c'è più perché sostituita o unita, l'arretrato va a quella che ora tiene lo strumento, con la
stessa ricerca della rata (`positionOfLine`), **anche** in `projectPlanOutcome`, che oggi lo perde dal valore finale (caso 42).

**Peso 0 senza prezzo.** La regola di § 5.1, che tiene le righe salvate quando manca il prezzo, vale solo con peso > 0. A peso 0 gli
acquisti riscrivibili e il riporto escono comunque; restano gli arretrati e le righe già lavorate (caso 43).

**Piani già attivi** (D-SP31). La regola vale da subito, senza migrazione e senza scritture: le rate riscrivibili si ricalcolano alla
prima lettura, quelle già lavorate restano. Il riporto salvato resta e si limita al nuovo deficit, come in § 5.3. Un piano senza
strumenti a peso 0 non cambia. Se il mese passa senza nessuna scrittura, la rata resta in ritardo con le quantità **salvate**,
quelle della regola di prima: è ciò che succede già oggi quando cambiano i prezzi (caso 3). Si registra, si salta o si segna a mano.

**Letture** (D-SP30). Due domande diverse, due totali:

| Lettura | Totale | Strumento a peso 0 |
| --- | --- | --- |
| Pesi «Oggi» e «A fine piano» degli strumenti nella finestra; scostamento massimo della rata; scostamento medio del piano concluso | solo le posizioni con peso > 0 | «—» nelle due colonne; fuori da massimo e media |
| Classi oggi e a fine piano, banda, rientri, leva, Bilanciamento, revisione, barre degli Obiettivi | tutto il portafoglio, come oggi | conta per quello che vale |

In `PositionOutcome` `finalWeightPct` e `driftPp` diventano `null` per il peso 0. `implicitClassPct` e `leverageRatio` non cambiano
formula. `ObiettiviTile` legge `finalWeightPct` come peso sul portafoglio: deve ricavarlo da `finalValueEur` diviso la somma di
**tutte** le posizioni, in una funzione pura con il suo test, altrimenti le sue barre perderebbero lo strumento a peso 0. La stessa
somma è la sua `baseEur`, oggi ricostruita a parte. «Tutto il portafoglio» comprende anche gli strumenti posseduti e non ancora
nel piano: si aggiungono a peso 0 con la regola della finestra (`withHeld`: ribilanciabili, non conti, con un valore), così le barre
non cambiano quando Z entra nel piano. Il ruolo è quello di oggi anche per ciò che è già nel piano (`portfolioPositions`): uno
strumento diventato escluso esce, da solo o da un gruppo, con i suoi acquisti; uno bloccato conta solo se il piano lo compra.

**Leva e classi a fine piano.** `projectPlanOutcome` calcola l'esposizione sulle quote **finali** di ogni strumento: quelle di oggi,
meno le vendite ancora da fare, più gli acquisti ancora da fare. Oggi le quote da vendere restano nel conto (caso 39). Il perimetro è
lo stesso degli Obiettivi: di una vendita totale fatta solo in parte conta ciò che resta, anche prima della conferma.

**Scostamento massimo con il suo segno.** Si sceglie la posizione con lo scostamento più grande in valore assoluto e si stampa il suo
`driftPp`. Oggi si stampa sempre «+», anche per chi resta sotto (caso 40).

**La frase nella finestra** (D-SP33). Sotto gli strumenti, dopo «Z: tieni quello che hai, il piano non ne compra.», e solo se ce n'è
almeno uno che il piano tiene senza comprarlo: «I pesi riguardano solo gli strumenti che il piano compra; gli altri contano nelle
classi.» Le classi a fine piano restano visibili in «Cosa cambia».

**Conseguenza da sapere.** Il piano porta ai pesi scelti gli strumenti che compra, non l'intero portafoglio. Se il peso di uno
strumento fuori piano sposta una classe fuori banda, lo dicono Classi del piano e Bilanciamento, e si rimedia vendendolo o
dandogli un peso nel modello. Anche la regola di oggi non lo compensava: alzava il deficit di tutti, senza guardare le classi.

**Casi.** Pesi A 60 e B 40, prezzi 10 €, A e B valgono 1.000 € ciascuno, una rata, Z a peso 0, salvo dove è scritto.

| # | Situazione | Conto | Atteso | Oggi |
| --- | --- | --- | --- | --- |
| 27 | L 1.000 €; Z assente, oppure 2.000 € | B = 3.000; mancano 800 e 200 | A 80 + B 20 in entrambi | con Z: A 67 + B 33 |
| 28 | Come 27 con Z, 2 rate; dopo la prima Z sale a 3.000 € | 400 e 100 al mese; poi A 1.400, B 1.100, L 500, mancano 400 e 100 | A 40 + B 10, due volte | A 33 + B 16; la seconda, dallo stesso punto, A 31 + B 19 |
| 29 | Z 2.000 €, se ne vendono 500 € in questa rata; cassa 1.000 € | L = 1.500, B = 3.500; mancano 1.100 e 400 | A 110 + B 40 | A 100 + B 50 |
| 30 | Z comprato per 500 € dal conto sorgente: cassa da 1.000 a 500 € | L = 500, B = 2.500; mancano 500 e 0 | A 50 | A 40 + B 10 |
| 31 | Letture del caso 27 con Z: A 1.800, B 1.200, Z 2.000 € | 1.800 / 3.000 e 1.200 / 3.000 | A 60%, B 40%, scostamento 0; Z «—»; nelle classi Z pesa 2.000 / 5.000 = 40% | dopo A 67 + B 33: A 33,4%, B 26,6%, Z 40%; scostamento massimo +40 pp su Z |
| 32 | Y portato a peso 0 con una riga in ritardo da 100 €; cassa 1.100 € | L = 1.000, come il 27 | A 80 + B 20, più la riga di Y in ritardo | A 78 + B 22, più la riga |
| 33 | Caso 8 con in più Z da 1.000 € | come il caso 8 | C 10, poi B 1 + C 10, residuo 0 | C 6, poi A 1 + C 8, residuo 30 € |
| 34 | A 3.000 € (sopra il peso), B 500 €, Z 2.000 €, L 1.000 € | B = 4.500; mancano 0 e 1.300 | B 100 | A 30 + B 70: compra anche A, già sopra il suo peso |
| 35 | Gruppo G al 60%: A vecchio 600 €, A nuovo 400 € (si compra solo lui); B 1.000 €; Z 2.000 €; L 1.000 € | B = 3.000; mancano 800 e 200 | A nuovo 80 + B 20; alla fine G 60%, B 40% | A nuovo 67 + B 33 |
| 36 | Caso 34 in 2 rate: cassa 300 €, riserva 200 €, entrata 900 € | D = 100 e 1.000; B 500 al mese, tetto 100 e riporto 400 | B 10, poi B 90; restano i 200 € di riserva | A 3 + B 7, poi A 27 + B 63 |
| 37 | Caso 30 con riporto salvato A 100, B 150, Z 50 | deficit 500 e 0: riporti 100 e 0; i 400 € che restano ad A | A 50; leggere non scrive | A 33 + B 17 |

Casi nati dalla critica di Codex sulla specifica (29/12), ricalcolati a mano da Claude.

| # | Situazione | Atteso |
| --- | --- | --- |
| 38 | Pesi A 50, B 30, C 20; prezzi 300, 150, 100; A 300 €, C 200 €, cassa 600 €, una rata. Nel mese aperto si comprano 1 C e 1 Z (50 €) dal conto sorgente, senza `planRef`; poi si apre la finestra | L = 550, budget 225 / 315 / 10. **B 3 + C 1**, con C da confermare, prima e dopo l'ingresso di Z. Con la sola nuova `B` diventa A 1 + B 1 |
| 39 | Caso 29 con Z a leva 2 | (3.500 + 2 × 1.500) / 5.000 = **1,30×**; oggi, con le stesse quote finali, 1,36× (il numeratore tiene i 500 € venduti) |
| 40 | Pesi A 50, B 30, C 20; valori 0, 500, 500 €; L 100 €, prezzo 10; Z a peso 0 | A 10; pesi finali 9,1 / 45,5 / 45,5: «scostamento massimo **−40,9 pp** su A»; oggi +40,9 |
| 41 | Caso 29, ma se ne vendono 300 € invece di 500, accreditati sul conto sorgente | L = 1.300, B = 3.300, mancano 980 e 320: **A 98 + B 32**, prima e dopo la conferma |
| 42 | Arretrato di X da 100 €, poi X sostituito da W: posizione nuova con entrambi | la rata impegna 100 € e il valore finale della posizione nuova li contiene |
| 43 | Posizione senza prezzo portata a peso 0, con righe future e riporto | nessuna riga futura e nessun riporto; un suo arretrato resta |

I casi si leggono anche dalla finestra: con Z fuori dal piano, all'apertura «Adesso» e «Dopo» sono uguali per ogni strumento e per la
rata.

**File**: `accumulationPlanUtils.ts` (`computeBudgets`, `projectPlanOutcome`), `accumulationLivePlan.ts` (abbinamento, posizioni
senza prezzo), `withHeld` e `heldTradables` (ora qui, li usano finestra e Obiettivi: `projectPortfolioWeights`), `planDialogView.ts` (`selectInstrumentRows`,
`planCoveragePct`), `QuestoMeseTile.tsx` (media del piano concluso), `ObiettiviTile.tsx`; poi la guida `doc/guide/accumulo.md` (D3 e
sezione SP3). Nessuna regola o indice Firestore. In `planDialogView.test.ts` i valori attesi del piano di due mesi cambiano: C, a
peso 0, oggi conta per 100 €.

## 6. Schermate

**Rata di {mese}** (D-SP1): titolo e lettura con lo stesso importo; righe con il nome a sinistra e, accanto a «Registra»,
«5 quote» sopra «erano 6 · 560 €», dove «erano» è la quantità salvata; se un prezzo non è di oggi c'è la sua data; niente «Da fare», ma restano «da confermare», «eseguita» e «collegamento perso»; una sola
azione piena. Con acquisti già fatti la lettura distingue il totale della rata da ciò che resta da spendere. In fondo «Cambia il piano», «Calendario», «Interrompi il piano». Vendite e acquisti in ritardo sopra la rata, sotto «Da vendere, in ritardo» e «Da comprare, in ritardo»; solo lì un menu «⋯» offre «Segna eseguita» e «Salta» (D-SP39). Un'operazione già in Movimenti sta sotto «Da confermare», anche di un mese passato.

**Dove porta il piano** (D-SP4): una riga per classe con oggi, fine piano, target, banda e stato finale; poi il riquadro
del modello; poi il grafico. L'ambra segna chi è fuori banda **a fine piano**.

**Cambia il piano** (D-SP3): una finestra, circa 1120 px; soldi e strumenti a sinistra, «Cosa cambia» a destra (rata,
classi in banda, classi, leva), piè fisso. A 390 «Cosa cambia» sta sopra. Nessuna colonna tagliata a 1440, 768 e 390.
Creare un piano usa la stessa finestra, con «Attiva il piano» e la bozza come oggi.

**Strategia** (D-SP5): tabella Classe · Target · Banda · Oggi · Modello; le classi a 0% in una riga; regola a parole. I
campi compaiono con «Modifica», insieme all'effetto dei target; lasciare la pagina con modifiche aperte chiede conferma
come oggi. **L'avviso di modello non coerente con i target (D-RB4) resta**: sparisce solo il paragrafo quando è coerente.

**Calcola dai criteri** (D-SP6): «Partire da zero» (`ideal`) e «Vendere poco» (`targeted`, con tetto di tasse, «Non
vendere» e tassa stimata come oggi); `reachable` esce dalla finestra e resta leggibile negli snapshot salvati. L'importo
da investire esce: il risultato deve essere identico a quello di oggi con il campo vuoto (stessa `baseEur`, stessi candidati). Gli avvisi e i conflitti del solver restano visibili nel risultato.

**Bilanciamento** (D-SP7): con un piano attivo il titolo dice se il piano basta («il piano le riporta in banda da
{mese}» o «il piano non basta»); Per classe scrive il peso a fine piano. Ordini si apre su Revisione, «Versa» si chiama
«Soldi in più» e dice che non conosce gli acquisti del piano. Senza piano attivo resta tutto com'è.

**Catena** (D-SP8): a 390 un'etichetta sopra ogni cifra (Target, Modello, Piano, Rata). Strumenti = righe del modello
con peso maggiore di zero, un gruppo conta uno, in tutte le pagine.

## 7. Differenze note fra schizzi e testo

- La rata di 3.403 € e gli arrivi a fine piano degli schizzi usano i motori di oggi. Con §§ 5.1–5.3 le cifre cambiano:
  la rata recupera il riporto, e la colonna «Adesso» viene dal calendario vivo.
- «Sostituisci» e «Separa» scrivono anche il modello: lo schizzo non lo dice.
- **Strategia (SP5)**. «Modifica i target» e «Modifica la regola» aprono insieme i campi dei due riquadri e «Effetto dei
  target»: scrivono la stessa bozza e hanno una sola barra di salvataggio. «Annulla», «Chiudi» e il salvataggio riuscito
  riportano alla lettura. Sulla pagina letta a `desktop:` il bianco in fondo a Regola e Criteri è quello dello schizzo: la
  regola «senza buchi» (D-TL1) lì chiede solo colonne e bordi allineati, in modifica resta com'era. Nel portafoglio
  modello i membri di un gruppo restano su una riga loro («non riceve acquisti»), dove lo schizzo li riassume, e «Fuori dal
  modello» dà un totale con le righe che ci stanno.
- **Calcola dai criteri (SP6)**. Una riga per criterio acceso: le quattro dello schizzo, più una per ogni classe con
  sottocategorie e una per ogni tetto di gruppo; un criterio spento non ha riga. Conflitti e avvisi del solver stanno sotto il
  risultato (sul telefono sotto i pesi), il vincolo di metà banda non rispettato e il totale delle vendite dentro. Le barre
  per criterio restano in «Criteri del modello». Sul telefono i pulsanti del piè sono in colonna, come in ogni finestra.
  «Crea un PAC con questi pesi» (D-SP26) sta nel piè solo se nessun piano è aperto.

## 8. Decisioni

| ID | Decisione | Alternative scartate e motivo | Stato |
| --- | --- | --- | --- |
| D-SP1 | La rata del mese segue i prezzi di oggi finché non registri il primo acquisto. Supera PO6 e RP3 per il mese aperto | Pulsante «Aggiorna la rata»: un avviso quasi ogni mese. Come oggi: due prezzi diversi nella stessa scheda | presa 28/12 |
| D-SP2 | Il piano usa i pesi del portafoglio modello, senza vendere. Supera la «tappa» con pesi propri di D-RB2 e D2 | Pesi del piano modificabili: piano e modello si allontanano di nuovo. «Raggiungibile»: nell'esempio sposta al massimo 2 punti | presa 28/12 |
| D-SP3 | Una finestra sola per cambiare il piano, con «Cosa cambia» accanto | Tre passi con la tabella sistemata: l'effetto si vede solo alla fine | presa 28/12 |
| D-SP4 | Prima le righe per classe con l'arrivo, poi il grafico | Solo il testo corretto: la risposta resta da leggere nelle linee | presa 28/12 |
| D-SP5 | Strategia si legge; i campi compaiono con «Modifica» | Solo compattare: resta un modulo sempre aperto | presa 28/12 |
| D-SP6 | Due modi di calcolo detti a parole, salvataggio sempre visibile | Solo il piè fisso: restano tre modi da capire | presa 28/12 |
| D-SP7 | Bilanciamento dice ciò che dice il piano; il calcolo di «Versa» non cambia | «Versa» consapevole del piano: cambia il motore, si valuta dopo | presa 28/12 |
| D-SP8 | Etichette nella catena anche a 390 | Come oggi: quattro cifre senza nome | presa 28/12 |
| D-SP9 | Segue i prezzi tutto il calendario futuro, non solo la rata | Solo la rata: restano due fini diverse per lo stesso piano | presa 28/12 |
| D-SP10 | Uno stato solo per riga e vendita (§ 5.2): ciò che è già in Movimenti conta una volta, un arretrato conta come fatto | Nessuna correzione: si spende o si conta due volte | presa 28/12 |
| D-SP11 | Il riporto salvato si mette da parte prima di dividere il resto | Ricalcolo senza riporto: uno strumento caro slitta (caso 1). Riporto solo sommato: con una posizione sopra il peso la rata cambia da sola (caso 8) | presa 28/12 |
| D-SP12 | «Sostituisci» e «Separa» scrivono piano e modello insieme | Solo il piano: i due divergono subito. Solo in Strategia: due finestre per un gesto | presa 28/12 |
| D-SP13 | Senza modello si parte dai pesi di oggi; con sola cassa si crea prima il modello | Modello sempre obbligatorio: blocca chi inizia | presa 28/12 |
| D-SP14 | Operazione e piano in una transazione sola sul server; contatore di versione su piano e modello | Due scritture con recupero: due schede possono comprare due volte. `updatedAt` del client: non è monotono | presa 28/12 |
| D-SP15 | Rientro = in banda fino alla fine, con la banda salvata. **Aggiorna D-RB8** | Primo passaggio in banda: la revisione rinuncia a vendere una classe che poi esce | presa 28/12 |
| D-SP16 | L'entrata mensile si conta dal mese dopo quello corrente | Anche nel mese corrente, come oggi: uno stipendio già sul conto si conta due volte. Costo: prima dell'accredito la rata è un po' più bassa | presa 28/12 |
| D-SP17 | Una classe sopra la banda che il piano porta sotto non si vende: si propone di cambiare il piano | Vendere: aggrava il sottopeso finale | presa 28/12 |
| D-SP18 | Se compri meno quote del previsto, il resto si ridistribuisce sulle rate dopo | Resta dovuto nella rata: serve un nuovo stato «parziale» | presa 28/12 |
| D-SP19 | Si riscrivono solo le rate intatte da questo mese in poi, anche in «Cambia il piano» | Dalla prima intatta, come oggi: cancella acquisti già collegati | presa 28/12 |
| D-SP20 | Il peso di uno strumento venduto tutto si divide fra gli altri in proporzione; «Tieni» lo ridà | Fermare il salvataggio: senza campi dei pesi non c'è modo di rimediare | presa 29/12 |
| D-SP21 | «Sostituisci» con uno strumento già nel piano li unisce e somma i pesi; «Raggruppa» esce | Tenere «Raggruppa»: due gesti per la stessa cosa | presa 29/12 |
| D-SP22 | Uno strumento posseduto e assente dal piano entra con peso 0 | Rifiutare la revisione: oggi non si può risolvere da qui | presa 29/12 |
| D-SP23 | «Mese per mese» resta nella finestra, chiuso | Solo in «Calendario»: prima di salvare non mostrerebbe il piano nuovo | presa 29/12 |
| D-SP24 | Con sola cassa il primo strumento aggiunto in Strategia diventa un modello al 100% | Rimando senza via d'uscita: il modello non si può creare a mano | presa 29/12 |
| D-SP25 | Un piano esistente si apre sul modello solo se i pesi coincidono già | Sempre sul modello: aprire la finestra cambierebbe il piano | presa 29/12 |
| D-SP26 | «Crea un PAC con questi pesi» offre solo i pesi appena calcolati | Anche il modello: annullerebbe la scelta appena fatta | presa 29/12 |
| D-SP27 | Uno strumento in un gruppo si vende dopo «Separa» | Vendita dal gruppo: il gruppo ha un peso solo | presa 29/12 |
| D-SP28 | Una revisione controlla sempre la versione del modello; una bozza salvata o attivata solo con i pesi dal modello | Mai con i pesi propri: la finestra confronta comunque con un modello vecchio | presa 29/12 |
| D-SP29 | Uno strumento posseduto che il piano non compra (peso 0) non conta nel totale su cui si dividono gli acquisti: aprire «Cambia il piano» non cambia la rata, la cambia solo una scelta | Contarlo, come oggi: comprare 500 € di altro sposta gli acquisti del piano. Contarlo e avvisare: spiega l'effetto ma non lo toglie | presa 29/12, § 5.8 |
| D-SP30 | I pesi degli strumenti si leggono sul totale di ciò che il piano compra; classi, leva e obiettivi su tutto il portafoglio | Tutto sul portafoglio, come oggi: nel caso 27 un piano arrivato a 60/40 si legge 36/24 e sembra fallito. Tutto sul piano: le classi non direbbero più dove sei davvero | presa 29/12, § 5.8 |
| D-SP31 | La regola vale da subito anche per i piani attivi: le rate non ancora lavorate si ricalcolano alla prima lettura | Solo per i piani nuovi: due regole nello stesso motore e un campo in più da salvare | presa 29/12, § 5.8 |
| D-SP32 | Vendendo una parte di uno strumento a peso 0 conta solo il ricavo, non ciò che resta | Contare ciò che resta: tornerebbe l'effetto che D-SP29 toglie | presa 29/12, § 5.8 |
| D-SP33 | Una frase nella finestra dice che i pesi riguardano solo gli strumenti comprati e che gli altri contano nelle classi | Nessuna spiegazione: un piano a 60/40 può portare le classi a 80/20 senza che si capisca perché. Un'opzione per scegliere la regola: complica un lavoro nato per semplificare | presa 29/12, § 5.8 |
| D-SP34 | Accumulo dice «Il portafoglio modello ha pesi diversi dal piano.»; se cambiano solo gruppi o strumento da comprare, dice che i pesi sono gli stessi | «È cambiato dopo il piano», come nella bozza: le date salvate non lo provano | presa 30/12 |
| D-SP35 | Una classe sotto la banda che il piano non riporta dentro ha la cura «con il piano: X% a {mese}»; il titolo di Bilanciamento dice «il piano non basta» e non annuncia vendite che non ci sono | Lasciare «la correggono i versamenti»: con un piano attivo non è vero | presa 30/12 |
| D-SP36 | Con un piano attivo, la revisione non ancora dovuta e senza vendite è una riga con la data, chi pensa agli acquisti e «Apri la rata»; restano lo zainetto fiscale e gli avvisi della revisione | Il pannello intero con campi e «Conferma» vuoti | presa 30/12 |
| D-SP37 | Con un piano attivo «N su M» conta le classi con un target oggi, a fine piano o a fine piano con i pesi del modello: un insieme solo per tutto ciò che si confronta; una classe posseduta senza target si nomina a parte, senza stato né vendita, in Accumulo e in Bilanciamento | Contarla: con target 0 sarebbe quasi sempre fuori banda | presa 30/12 |
| D-SP38 | Target, banda e stato di una riga sono quelli di fine piano; «oggi» è il portafoglio di adesso | Quelli di oggi: con un obiettivo di liquidità fisso in euro il target cambia durante il piano | presa 30/12 |
| D-SP39 | Quote e importo accanto a «Registra»; «Segna eseguita» e «Salta» in un menu «⋯», solo sulle righe in ritardo, che stanno in cima con il titolo che dice se vendere o comprare | Tre pulsanti in fila: la riga non si legge. Vendita in ritardo in fondo: la rata conta già quei soldi. Menu su tutte le righe: toglie spazio ai nomi sul telefono, e in «Calendario» c'è già | presa 30/12 |
| D-SP40 | «Calcola dai criteri» calcola all'apertura e a ogni modifica, solo su piano e profili letti fino in fondo; nessun pulsante «Calcola». Durante una nuova lettura o dopo un errore non ci sono pesi da salvare | Tenere «Calcola»: aprire la finestra è già la richiesta, e lo schizzo mostra subito il risultato. Costo: una lettura dei profili a ogni apertura, con la cache di un'ora | proposta 31/12 |
| D-SP41 | «Classi in banda» conta sulla banda intera e sul target effettivo (tolta la liquidità fissa); geografia e sottocategorie sono «come» il riferimento entro 1 punto, misurato **dentro la classe proposta**; oltre, si legge lo scarto massimo; senza esposizione o senza dati lo dice, e con dati parziali scrive su quale quota confronta | Metà banda nel conteggio: un «N su M» diverso da tutte le altre pagine. Uguaglianza esatta: i pesi si muovono a mezzi punti | proposta 31/12 |
| D-SP42 | «Partire da zero» ordina per acquisto più grande, chi esce dal modello in fondo; «Vendere poco» per peso di oggi | Un ordine solo per differenza: spuntando «Non vendere» le righe si sposterebbero sotto il dito | proposta 31/12 |
| D-SP43 | La tabella mostra i pesi del calcolo; quando salvarli li cambia (uno strumento bloccato, o mezzi punti che non sommano a 100) una frase dice che si salvano riportati a 100% | Mostrare i pesi salvati: la tabella non sarebbe più quella del calcolo di prima, che D-SP6 chiede identico | proposta 31/12 |

## 9. Difetti di oggi da chiudere qui

1. «−135 €» nell'avviso e +98 € nel titolo per la stessa azione. Chiuso da SP2.
2. Il ricalcolo perde il riporto: a prezzi fermi propone quote diverse dal calendario (caso 1). SP1.
3. `describeBandReentry` guarda solo le classi fuori banda oggi: può dire «tutto il piano è in banda» con una classe fuori. SP1.
4. `buildProjectedAssets` conta come fatte le righe e le vendite saltate. SP1.
5. `projectPlanOutcome`, chiamata da `QuestoMeseTile` con tutte le rate, somma gli acquisti eseguiti al valore di oggi,
   che li contiene già: nel caso 1 B vale 600 € invece di 480 €. SP1 (piè di scheda e piano concluso).
6. «Oggi» in Classi del piano è la stima a fine mese. Chiuso da SP4.
7. Lo stesso piano finisce con due cifre fra pagina e finestra. SP1.
8. Colonne tagliate nella finestra del piano e pillole tagliate a 390. SP3, SP5.
9. «Cambia il piano» con una vecchia rata intatta cancella le rate lavorate dopo, collegamenti compresi. SP1.
10. Una vendita parziale registrata e non confermata finanzia il piano due volte. SP1.
11. La proiezione somma l'entrata mensile anche per i mesi già passati; una vendita futura conta già nella prima rata. SP1.
12. La revisione trimestrale usa i rientri calcolati con la banda di prova. SP1.
13. Registra scrive prima l'operazione e poi il piano: due schede possono comprare due volte. SP2.
14. Riaprire una rata chiusa lascia `confirmedAt` e la misura. SP2.

## 10. Task

| Task | Contenuto | Categoria | Dipende da |
| --- | --- | --- | --- |
| SP1 | `resolveLivePlan`, §§ 5.1–5.3 e 5.6, revisione sullo stesso motore, lettori collegati | critico e diffuso | — |
| SP2 | Rata, § 5.4, `planLink` e `planRef`, versioni, uscita di Applica e Lascia così | critico e diffuso | SP1 |
| SP3 | Finestra unica e pesi dal modello, § 5.5 | critico e diffuso | SP2 |
| SP4 | Dove porta il piano, Bilanciamento, Ordini, catena | critico e diffuso | SP1 |
| SP5 | Strategia, senza toccare il salvataggio di target e regola | normale | — |
| SP6 | Calcola dai criteri | critico | SP3 |
| SP7 | Gli strumenti a peso 0 fuori dal totale (D-SP29–33), § 5.8 | critico | SP3 |

**Stato (2026-12-30)**: SP1 e SP2 su `main` (#418), SP3 (#422, conferma D-SP20–28), SP7 (#423, § 17). SP4 su `main` (#424):
D-SP34–39 prese (34–38 confermate unendo la PR #424), review, ricontrollo e letture mirate di Codex fatti (§ 18), nessun bloccante aperto; giro sul Mac fatto il 30/12 insieme a quello di SP7 (un tetto alzato, Allocazione a 768). SP5 su `main` (#428), review
saltata per scelta del proprietario, giro sul Mac da fare. SP6 in bozza (#430): review e ricontrollo di Codex fatti e corretti (31/12, § 19), resta il giro sul Mac;
D-SP40–43 da confermare. Il solver non cambia: con lo stesso portafoglio inventato la finestra nuova dà gli stessi pesi della vecchia
con l'importo vuoto, nei due modi e con tetto di tasse 0 e 500 €. Regole di
area in [guide/accumulo.md](../guide/accumulo.md).

## 11. Punti aperti

Nessuno sul calcolo. P1 (entrata) è D-SP16; P2 (data dei prezzi) è in § 6; P3 (coda del piano) è in § 5.1.

## 12. Criteri di accettazione

1. I casi 1–26 di § 5.7 sono test, e falliscono sul codice di oggi dove il risultato di oggi è diverso.
2. L'invariante di § 5.3 è una prova su piani casuali con seme fisso, con posizioni sopra il peso, entrate e riserva.
3. Aprire Accumulo, Bilanciamento e Strategia non scrive su Firestore.
4. Titolo, catena, verdetto di Bilanciamento e righe mostrano lo stesso totale della rata; tile, finestra e revisione lo
   stesso arrivo.
5. A ogni mese la spesa cumulata della rata viva non supera `D(m)`. Con un arretrato scoperto la rata è zero e la scheda
   dice quanto manca.
6. Dopo un conflitto fra due schede si verificano numero di movimenti, quote e saldo, oltre al messaggio.
7. Un piano già attivo si apre senza migrazione, anche con `recalibrationDismissed`, senza `revision` e senza `carryInEur`
   (zero per quella posizione).
8. L'esito di un piano concluso conta una volta gli acquisti eseguiti, anche parziali o a un prezzo diverso.
9. Nessuna colonna o pulsante tagliato a 1440, 768 e 390; la regola «Senza buchi» resta verde (`e2e/allocation*.spec.ts`).
10. SP7: i casi 27–43 di § 5.8 sono test, con il conto a mano; falliscono sul codice di oggi dove il risultato di oggi è diverso.
11. SP7: su piani casuali con seme fisso, aggiungere strumenti a peso 0 di qualunque valore non cambia nessuna rata, riporto o
    residuo, anche con acquisti nel mese aperto, di Z e degli altri, ancora da confermare. L'invariante di § 5.3 resta verde fra
    calendari fatti con la stessa regola: alla prima lettura di un vecchio piano la differenza è voluta (D-SP31).
12. SP7: un e2e possiede uno strumento assente dal piano, apre «Cambia il piano» e trova la stessa rata, anche con il caso 38; salvando, il calendario non cambia.
13. L'avviso di modello non coerente resta visibile; i conflitti del solver anche.

## 13. Critica di Codex, giro 1 (28/12/2026)

| Rilievo | Esito | Dove |
| --- | --- | --- |
| B1 invariante falso con una posizione sopra il peso | accolto, formula cambiata: ora regge | § 5.3, caso 8 |
| B2 tetto superato nell'ultima rata; vendite future contate subito | accolto | § 5.3, casi 11 e 12 |
| B3 acquisto da confermare contato due volte | accolto | § 5.2, caso 14 |
| B4 vendita parziale contata due volte | accolto | § 5.2, caso 13 |
| B5 rate lavorate cancellate | accolto | § 5.1, D-SP19, caso 15 |
| B6 due acquisti da due schede | accolto, transazione unica | § 5.4, caso 16 |
| B7 versione del modello e copertura | accolto | § 5.4, caso 17 |
| B8 banda di prova nella revisione | accolto | § 5.6, caso 18 |
| C1–C12 | accolti; C4 è D-SP18 | §§ 5.1–5.6 |
| Categoria di SP4 e SP6 | accolta | § 10 |

**Verifica delle correzioni** (28/12, su `2fc4029`): chiusi B1, B3, B4, B5, B6, B8; tornano i 14 casi; favorevole a
D-SP16–19. Restavano due punti, corretti dopo la verifica e **non riletti da Codex** (D-WF-27: decide il proprietario).

| Rilievo | Correzione | Dove |
| --- | --- | --- |
| B2 sotto la riserva le entrate si investivano tutte; impegni futuri | zero applicato alla fine, minimo sui mesi dopo | § 5.3, casi 21–23 |
| B7 Conferma su un'operazione eliminata o modificata | rilettura delle operazioni nella transazione, sul server | § 5.4, casi 24–26 |

## 14. Review del diff di SP1 + SP2 (Codex, 28/12/2026)

Su `59f3492`: «approvabile con correzioni». Tutti i rilievi sono accolti; ogni blocco ha una regressione che fallisce sul
codice di prima, con il conto a mano nel test («review D1», «review B2» e così via).

| Rilievo | Correzione |
| --- | --- |
| D1 vendita del giorno di attivazione contata due volte | stesso giorno: decide quando è stata registrata |
| D2 arretrati al prezzo salvato nelle proiezioni | quote × prezzo di oggi ovunque (`amountToday`) |
| D3 acquisto senza prezzo da confermare impegnava di nuovo la cassa | una riga già in Movimenti non deve più nulla |
| D4 «Cambia il piano» stampava una disponibilità diversa dal calendario | la stessa sequenza dei mesi (`summarizeAvailability`), con la riga «Acquisti in sospeso» |
| D5 residuo finto dopo l'ultima rata comprata in parte | residuo sempre dai soldi veri |
| D6 misura vecchia su una chiusura nuova | la misura porta il `confirmedAt` della sua chiusura |
| D7 bozza cancellata senza guardare la versione | versione controllata; tolta la cancellazione del modello, mai usata |
| D8 dopo l'ultimo mese un rientro nel passato | finiti i mesi: nessuna rata aperta, nessun rientro, verdetto proprio |
| B1 riporto negativo di un capello, «Registra» rifiutato | riporto mai sotto zero |
| B2 operazione collegata e poi modificata | «Collegamento perso»; «Da ricollegare» in tessera, «Scollega» nel Calendario |
| D9, D10, B3 | «Annulla salto»; niente scritture durante il caricamento; calendario con righe doppie rifiutato |

**Ricontrollo** (28/12, su `358715b`): chiusi D1, D2, D3, D5, D6, D7, D8 e B1. Due varianti di D4 e B2 restavano aperte; sono
corrette dopo il ricontrollo e **non rilette da Codex** (D-WF-27: decide il proprietario).

| Rilievo | Correzione |
| --- | --- |
| D4 anteprima della revisione ai valori salvati, righe saltate comprese; «Oggi» toglieva due volte una vendita da confermare | l'anteprima legge il piano come lo stampa il calendario; «Oggi» e la base dell'ottimizzatore vengono dallo stesso calcolo |
| B2 vendita cambiata da 1 × 100 € a 2 × 50 € ancora «Eseguita»; a piano finito nessun «Scollega» per una vendita | si salvano anche le quote vendute; «Da ricollegare» sta anche nella tessera del piano concluso |
| Note: tolleranza asimmetrica, riserva non detta nel pannello | 2% sull'importo salvato; riga «riserva da ricostituire» |

Limiti noti: i collegamenti fatti prima di `planRef` tollerano il 2% sull'importo (in valuta estera si salvava la stima del
modulo), quelli nuovi mezzo centesimo; una vendita collegata prima di questa versione non ha le quote salvate, quindi una
modifica che lascia uguale l'importo non si vede.

## 15. Review del diff di SP3 (Codex, 29/12/2026)

Su `453b30f6`: «da rifare», 8 blocchi (D-WF-28) e 2 difetti minori. Tutti i rilievi sono accolti; ognuno ha una regressione che
fallisce sul codice di prima.

| Rilievo | Correzione |
| --- | --- |
| D1 attivazione rifiutata, sostituzione rimasta nella bozza | «Attiva il piano» è una transazione sola: bozza, calendario e modello, o niente (`activateDraft`). Una bozza con i pesi del modello ne controlla sempre la versione |
| D2 gruppo A+B del piano comprava A con il peso di B del modello | con i pesi del modello il piano prende i suoi gruppi (`alignToModel`); si apre sui pesi propri se gli acquisti non coincidono |
| D3 pesi diversi di un centesimo cambiati all'apertura | il confronto tollera solo l'errore di calcolo (`1e-6`) |
| D4 vendita in Movimenti da confermare tolta o spostata | bloccata anche con i soli abbinamenti del calendario vivo, nella finestra e nel servizio |
| B1 «Separa» creava peso | le parti si arrotondano per difetto, il resto va a chi compra |
| B2 sostituzione che cancellava il peso di un gruppo candidato | il gruppo del modello mai comprato entra nel piano intero: il suo membro non si offre come sostituto. Una riga del modello perde solo lo strumento che se ne va, mai il peso |
| B3 bozza con tutto venduto senza pesi da ritrovare | «Salva bozza» fermo finché non tieni uno strumento; una già salvata così riparte dal modello o dai pesi di oggi |
| B4 piano accorciato con una vendita oltre la fine | rifiutato con il nome dello strumento; il selettore offre i mesi rimasti |
| B5 seconda vendita offerta e poi ignorata | un piano ha una vendita per strumento: se è chiusa, «Vendi» non c'è |
| B6 vendita saltata descritta «già in Movimenti» | le vendite saltate non entrano nella finestra |
| Note sui test | la passeggiata casuale salva e riapre; `toConfirm` vero; «Adesso» = «Dopo» con operazioni e classi; caso 17 con «Sostituisci» e all'attivazione |

**Ricontrollo** (29/12, su `ce981a07`): chiusi tutti i dieci rilievi. Emerso un bloccante nuovo, R1, corretto in
`8fe99dd8`. Il proprietario ha chiesto una rilettura solo di R1, in eccezione a D-WF-27: **chiuso, approvabile** (29/12).

| Rilievo | Correzione |
| --- | --- |
| R1 vendita già in Movimenti da confermare: 6 quote su 10 a 100 € mostrate come 400 €, revisione rifiutata da 5 quote in su, stima salvata a zero per la vendita totale | quote e importo sono quelli dell'operazione (`salesToConfirm`), nella finestra e nella tessera della rata; la validazione non la confronta più con le quote rimaste; la revisione lascia la stima com'era |
| Note sui test: servizio a patrimonio aggiornato, importo nell'e2e, «Salva bozza» e menu | `accumulationPlanActivation.test.ts` «re-check R1» e tre casi in `accumulo.finestra.spec.ts` |

## 16. Critica della specifica di SP7 (Codex, 29/12/2026)

Su `86f58b1`: «approvabile con correzioni». Tornano i casi 27–34; favorevole a D-SP30–32. Tutti i rilievi sono accolti.

| Rilievo | Correzione |
| --- | --- |
| B1 l'ingresso di Z cambia la rata attraverso l'abbinamento | il peso 0 non è mai candidato: caso 38 |
| B2 la leva finale conta le quote vendute | esposizione sulle quote finali: caso 39 |
| B3 scostamento massimo con il segno sbagliato | si stampa il `driftPp` della posizione: caso 40 |
| C1 arretrato di una posizione sostituita fuori dal valore finale | stessa ricerca della rata: caso 42 |
| C2 peso 0 e prezzo mancante | il peso 0 ha la precedenza: caso 43 |
| C3 vendita eseguita per una quantità diversa | caso 41 |
| C4 Obiettivi e strumenti non ancora nel piano | si aggiungono a peso 0 (`withHeld`) |
| C5 mese passato senza scritture dopo l'aggiornamento | restano le quantità salvate, detto in § 5.8 |
| Casi 35–37 e limiti del criterio 11 | aggiunti |
| Spiegazione nell'interfaccia | D-SP33 |

## 17. Review del codice di SP7 (Codex, 29/12/2026)

Su `eaacd1d4`: «approvabile con correzioni», 3 bloccanti, tutti riprodotti e accolti. B1–B3 e C1–C5 di § 16 risultano chiusi.

| Rilievo | Correzione |
| --- | --- |
| D1 a parità di resto l'ultima quota va a uno strumento diverso da `main`, anche senza peso 0 | `planBaseEur` somma `L` per ultima. Su 5.000 piani casuali senza peso 0 il calendario è identico a `main` |
| D2 leva 1,00× invece di 1,30× con una vendita totale fatta solo in parte e da confermare | l'esposizione finale si legge su `portfolioPositions`, come gli Obiettivi |
| B4 Obiettivi diversi se uno strumento diventa escluso dopo essere entrato nel piano | `portfolioPositions` guarda il ruolo di oggi di ogni strumento, anche nei gruppi |
| Test 36, 37, 40, 41 e i due e2e dimostravano meno di quanto dicono | riporti, valori finali, segno fino alla frase, calendario intero e operazione abbinata sono controllati |

**Verifica delle correzioni** (29/12, su `ab2cbc1`): D1, D2 e B4 chiusi. Restava un bloccante nel codice della correzione di B4,
corretto dopo la verifica e **non riletto da Codex** (D-WF-27: decide il proprietario).

| Rilievo | Correzione |
| --- | --- |
| B5 l'arretrato di uno strumento bloccato, uscito da un gruppo a peso 0, finiva al membro rimasto: Obiettivi 1,29× invece di 1,25× | `projectPortfolioWeights` tiene solo gli acquisti di ciò che è nel perimetro finale |
| Variante trovata da Claude: un gruppo che conserva l'ID senza lo strumento ne prendeva l'arretrato | `positionOfLine` guarda prima chi tiene lo strumento, poi l'ID |
| Tutta la famiglia | 300 piani casuali con gruppi, ruoli, arretrati e vendite: finestra e Obiettivi leggono la stessa leva |

## 18. Review del codice di SP4 (Codex, 30/12/2026)

Su `233bac24`: «approvabile con correzioni», 3 bloccanti (D1, D2, B1), tutti riprodotti e accolti con gli altri rilievi. I conti
a mano sono in `__tests__/allocazionePlanReview.test.ts`.

| Rilievo | Correzione |
| --- | --- |
| D1 una classe vuota oggi e fuori banda a fine piano spariva da Bilanciamento: «il piano la riporta in banda» | `selectCountedGaps`: con un piano contano le classi con un target oggi o a fine piano, per titolo, anello, striscia e Per classe |
| D2 una classe posseduta senza target annunciava una vendita di 1.500 € che la revisione non fa | esce da conteggi e cure, è nominata a parte («Liquidità non ha un target»), in Per classe è «senza target» |
| B1 la banda di prova annunciava o taceva la vendita della revisione | `buildPageBandRows`: la prova decide stati e rientro, la banda salvata decide che cosa si dice della vendita |
| D3 la revisione compatta perdeva «Il portafoglio modello non traduce i target» | stessi avvisi del pannello intero (`listReviewWarnings`) |
| D4 target assente dalla riga stretta | sotto il nome della classe |
| B2 esito del modello mostrato quando la finestra non può salvare | `projectModelEnd` passa dalla stessa validazione della finestra |
| B3 «pesi diversi» quando cambia solo lo strumento acquistato | `weightsDiffer` in `comparePlanToModel`, frase propria |
| B4 vendita già in Movimenti sotto «Da vendere, in ritardo» | gruppo «Da confermare» (`sectionOfLine`), anche per gli acquisti arretrati e per la barra dei mesi |
| Test che passavano senza la regola, guida del riquadro | corretti |

**Ricontrollo** (30/12, su `f6134685`): chiusi tutti gli otto rilievi. Due bloccanti nuovi, R1 e R2, e un caso limite, R3, corretti
dopo il ricontrollo e chiusi dalla lettura mirata, sotto.

| Rilievo | Correzione |
| --- | --- |
| R1 il testo annunciava 1.000 € di vendita che la revisione scarta: due quote da 400 € stanno sotto il minimo | con un piano attivo Bilanciamento legge gli ordini del motore (`buildPageBandRows` riceve `buildRebalanceReview`) e non li ricalcola: importo, minimo, strumenti e banda salvata sono i suoi; se non vende, dice perché (`noSaleWhy`) |
| R2 una classe con target 0 oggi e positivo a fine piano annunciava 2.775 € | conta a fine piano, ma «oggi il target è 0%, quindi alla revisione non si vende» |
| R3 3 classi in Bilanciamento e 1 in Accumulo quando il target sparisce durante il piano | `countInBand` riceve le classi con un target oggi: stessa unione ovunque (proposta, in D-SP37) |

**Lettura mirata** (30/12, su `74f2518d`, chiesta dal proprietario): chiusi R1–R3. Due bloccanti nuovi, N1 e N2, e un testo, N3,
corretti dopo e chiusi dall'ultima lettura, sotto.

| Rilievo | Correzione |
| --- | --- |
| N1 con una revisione confermata e ancora aperta il titolo diceva 7.150 € (proposta nuova), Ordini 5.000 € (ordine confermato) | `buildPageBandRows` riceve gli ordini aperti: «la revisione confermata vende 5.000 €, ancora da registrare» (cura `openSale`); eseguiti o saltati, non ne annuncia altre |
| N2 due colonne a confronto contavano classi diverse: 0 su 1 oggi, 1 su 3 a fine piano | `classesWithTarget` prende tutti i punti a confronto e `countInBand` conta su quell'insieme: oggi, fine piano e modello, in pagina e nella finestra |
| N3 «nessuna classe è sopra la banda» con Azioni al 33,33% e target 0 oggi, se il piano le riporta | la frase guarda le classi sopra la banda con target 0 (`hasAboveWithoutTarget`), non la cura |

**Ultima lettura** (30/12, su `2a55813b`): N1–N3 chiusi, nessun bloccante. Due testi, corretti dopo:

| Rilievo | Correzione |
| --- | --- |
| N4 «non vendere» accanto a una vendita confermata da registrare, su una banda di prova | con una vendita confermata aperta il testo consiglia solo di cambiare il piano |
| N5 «nessuna classe è sopra la banda» mentre la banda di prova ne mostra una sopra | durante una prova dice «la banda della tua regola» |

**Fuori da SP4** (chiuso poi da [vendite-bilanciamento](../specs/vendite-bilanciamento.md), D-BV1–3): senza un piano attivo Bilanciamento si comportava come prima, quindi una classe posseduta con target 0 può ancora
annunciare una vendita, la banda di prova decide ancora la frase sulla vendita e l'importo è quello teorico, non quello delle quote intere. La prima e l'ultima valgono anche per le email.

## 19. Review del codice di SP6 (Codex, 31/12/2026)

Su `25b91130`: «approvabile con correzioni», 4 bloccanti (D1, D2, D3, B1), tutti riprodotti e accolti con gli altri rilievi. Il solver
non cambia. I conti a mano sono in `__tests__/modelCalculation.test.ts`.

| Rilievo | Correzione |
| --- | --- |
| D1 dopo un errore, o mentre il piano si rilegge, si salvavano pesi calcolati senza i suoi strumenti | `calculationReadState`: si calcola solo su una lettura riuscita e conclusa; altrimenti niente pesi né salvataggio, e l'errore del piano ha il suo «Riprova» |
| B1 lo stesso con i profili in cache e in aggiornamento, o dopo un errore | stessa regola |
| D2 con 1.000 € di liquidità fissa su 10.000 € la finestra diceva «1 su 2» invece di «0 su 2» | il conteggio usa `resolveTargetPct`, la regola delle altre pagine |
| D3 scarti misurati sul target della classe: 8 pp invece di 40; «come Indice» senza dati | `maxGapInClassPp` riporta lo scarto alla classe proposta; «nessuna esposizione», «dati mancanti» o la quota con dati |
| D4 «gli altri pesi si salvano riportati a 100%» senza altri pesi | `savingRescales`: la frase c'è solo se salvare cambia i pesi; copre anche 49,5 + 50 salvati 49,75 + 50,25, che Codex aveva lasciato da decidere |
| B2 40% contro un tetto di 39,96% letto «come il tetto» | confronto prima dell'arrotondamento, con i decimali che servono |
| B3 «sono i pesi di «Partire da zero»» falso con un «Non vendere» | «il tetto di 1.000 € non limita le vendite» |
| B4 lo scarto di un punto esatto letto come oltre | tolleranza per il rumore numerico |
| Test che passavano senza la regola, commento del riquadro | corretti: righe uscenti, confine di un punto, casi con il solver vero, «Vendere poco», pesi salvati confrontati per strumento, scorrimento effettivo |

**Ricontrollo** (31/12, su `3294c299`): chiusi i quattro bloccanti e gli altri rilievi, tranne un caso di B2. Pesi proposti e snapshot
invariati. Due bloccanti nuovi, R1 e R2, e un avviso, R3, tutti nella presentazione, corretti dopo il ricontrollo e non riletti da Codex.

| Rilievo | Correzione |
| --- | --- |
| R1 un gruppo sul tetto di 40,15% letto «40,2%, oltre il tetto di 40,1%» | `readCap`: prima il confronto alla precisione del tetto, poi le cifre; il tetto si stampa com'è scritto |
| R2 copertura geografica dello 0,25% stampata «0%», 37,5% stampata «37%» | «(copertura dati 0,3%)», con un decimale e senza il rumore numerico; sotto 0,1% lo dice |
| R3 senza rete la finestra diceva «Carico i profili…» senza fine | stato `offline`: «Nessuna connessione: il calcolo riparte da solo quando torna.» |
