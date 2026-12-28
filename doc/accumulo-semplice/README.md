# Piano di accumulo più semplice (dossier)

```
Categoria: critico e diffuso (SP1–SP3); normale (SP5, SP6); diffuso (SP4) — proposta, da confermare dal proprietario
Motivo: SP1–SP3 cambiano le quote da comprare e ciò che il piano salva (`recalibrateInstallment`, `scheduleInstallments`,
        `setInstallmentLine`, `revisePlan`); le stesse cifre alimentano Bilanciamento, la catena e la revisione
        trimestrale (`reentries` in `app/dashboard/allocation/page.tsx`, letto da `rebalanceReview.ts`).
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex per SP1–SP3; Claude, sessione nuova, per SP4–SP6
Verifica: casi di § 5.7 calcolati a mano e ricontrollati da Codex prima del codice; e2e sugli emulatori; giro sul Mac
```

> Card Todoist «Review UI/UX del piano di accumulo» (`6jCvgwCFxcp6WrwJ`, scadenza 15/01/2027). D-SP1–D-SP8 scelte dal
> proprietario il 28 dicembre 2026 («ok mi piacciono tutte») sugli schizzi oggi/proposta. **D-SP9–D-SP15 sono proposte**
> nate scrivendo questa specifica: aspettano la critica di Codex e poi il proprietario.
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

### 5.1 Il calendario vivo (D-SP1, D-SP9)

Nuova funzione pura `resolveLivePlan(plan, …)` in `lib/utils/accumulationLivePlan.ts`. Restituisce un piano con le
stesse forme di oggi, in cui le rate **da `r` in poi** sono ricalcolate ai prezzi e con il portafoglio di oggi. È
l'unica fonte per: rata, catena, verdetti, prossime rate, Calendario, Classi del piano, colonna «Adesso» della
finestra, `reentries` di Bilanciamento e revisione. **Non scrive nulla**: aprire una pagina non salva.

- `k` = rata del mese corrente (`findOpenInstallment`), con il mese prima dell'inizio portato alla rata 1.
- Rata **intatta** = nessuna riga `executed`, `skipped` o con `transactionIds`.
- `r = k` se `k` è intatta, altrimenti `r = k + 1`. Se `r` supera i mesi del piano, o il piano non è `active`, il
  piano torna invariato.
- `n = mesi − r + 1`. Posizioni, vendite, riserva, conti ed entrata sono quelle salvate.
- Se un prezzo d'acquisto manca (`unpriced`), la posizione tiene le righe salvate e la rata lo dice; le altre si
  calcolano tenendo impegnato il suo importo salvato (stesso trattamento di § 5.2 punto 1).

### 5.2 Portafoglio e cassa di partenza (D-SP10)

Prima del calcolo si correggono due casi, su copie:

1. **Riga di una rata precedente a `r` ancora `planned`, senza operazione proposta dal matching**: conta come fatta.
   Quote piene alla posizione, importo (quote × prezzo di oggi) tolto alla cassa. Senza questo la rata del mese
   assorbirebbe anche i soldi della rata in ritardo, e facendole entrambe si spenderebbe due volte.
2. **Operazione proposta dal matching su una riga di `r`, non ancora confermata**: si torna a prima dell'operazione.
   Quote tolte; importo rimesso in cassa solo se `linkedCashAssetId` è uno dei conti sorgente (altrimenti la cassa
   dell'app non si era mossa). Così la rata non cambia fra la registrazione e la conferma.

Una riga precedente **con** operazione proposta non si corregge: quote e cassa la contano già. Una riga saltata non è
fatta e non si farà: i suoi soldi tornano in cassa e si ridistribuiscono.

### 5.3 Budget mensile e carry (D-SP11)

Per ogni posizione, `T` = acquisti totali residui (`computeTotalPurchases`) e `c` = `carryInEur` della rata `r` salvata,
portato in `[0, T]`:

```
quota mensile      q = (T − c) / n
budget della rata  m = q + riporto in entrata      (primo riporto = c)
quote              floor(budget / prezzo + 1e-9);  il resto è il riporto della rata dopo
```

L'ultima rata distribuisce il resto comune come oggi (`scheduleInstallments`). **Un solo motore**: `scheduleInstallments`
riceve il riporto iniziale come parametro facoltativo (assente = 0, comportamento di oggi per bozze e attivazione).

Limite di cassa della **prima** rata, come oggi: se gli acquisti di `r` superano `disponibile ora + vendite da fare`, i
budget di `r` si scalano in proporzione; la parte non spesa passa al riporto. Le rate dopo non hanno limite: contano le
entrate future.

**Invariante**: a prezzi, cassa e portafoglio invariati, e con gli acquisti fatti come previsto, la rata viva è uguale a
quella salvata. È esatta se nessuna posizione è sopra il suo peso; altrimenti è ammessa una quota di scarto per riga.
Oggi non vale: vedi caso 1.

### 5.4 Quando la rata si ferma (D-SP14)

La prima scrittura su una riga di `r` (Registra, Conferma, Segna eseguita, Salta) salva **nella stessa transazione**
tutte le rate vive da `r` in poi, con `carryInEur`, `residualEur` e il prezzo usato, e poi la riga.

- Le quote salvate sono quelle calcolate quando la finestra è stata aperta, non dopo che l'operazione ha mosso il portafoglio.
- La transazione rilegge il piano. Se `updatedAt` non è quello letto dalla pagina, non sovrascrive le rate: rifiuta con
  «Il piano è cambiato, ricarica la pagina». Un'operazione già registrata resta in Movimenti e il matching la ripropone.
- «Scollega» sull'unica riga chiusa riporta la rata intatta: riprende a seguire i prezzi.
- `applyRecalibration`, `dismissRecalibration` e `shouldProposeRecalibration` escono. `recalibrationDismissed` resta
  leggibile sui documenti vecchi e non si usa: nessuna migrazione, nessuna modifica a `firestore.rules`.
- Sotto la riserva la disponibilità è zero: resta l'avviso della riserva, unico rimasto nella scheda.

### 5.5 I pesi del piano (D-SP2, D-SP12, D-SP13)

- La finestra del piano non ha campi per i pesi. «Dal portafoglio modello» (predefinito) usa `applyModelToPositions`;
  «Quelli di adesso» lascia `positions` com'è. Entrambe non vendono le posizioni sopra il peso.
- Salvare il modello **non** tocca il piano aperto.
- Uno strumento posseduto e assente dal modello resta con peso 0: il piano non lo compra e non lo vende. «Vendi» è una
  scelta esplicita.
- «Sostituisci» e «Separa» cambiano la composizione, quindi scrivono piano **e** modello nella stessa transazione, e il
  piè di finestra lo dice. Con «Quelli di adesso» scrivono solo il piano.
- Senza modello il piano parte dai pesi di oggi, lo dice e porta a creare il modello. La scelta «Pesi di oggi», il
  secondo «Ricalcola» e «Aggiorna anche il portafoglio modello» escono.
- Le bozze e i piani esistenti con pesi propri si aprono su «Quelli di adesso» finché non scegli altro.

### 5.6 Oggi, fine piano e banda (D-SP4, D-SP15)

- **Oggi** = `compareAllocations` sul portafoglio di adesso, mai il punto del mese in corso della traiettoria.
- **A fine piano** = ultimo punto della traiettoria del calendario vivo. Una cifra sola in tutte le pagine.
- Banda = quella della regola in vigore nella pagina. Confine incluso, con tolleranza `1e-9`, uguale ovunque.
- Una riga o una vendita **saltata** non entra nella proiezione.
- Rientro di una classe = primo mese da cui è in banda **fino alla fine**, non il primo mese in cui ci passa. Una classe
  in banda oggi e fuori alla fine è nominata. La revisione trimestrale rinuncia a vendere solo con questo rientro.
- Riquadro del modello, solo se i pesi differiscono (`comparePlanToModel(...).count > 0`). `P` e `M` = classi in banda a
  fine piano con i pesi del piano e del modello:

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
| 1 | Nulla è cambiato | (720 − 180) / 3 + 180 = 360 | A 1 + B 4 = 370 € | A 0 + B 4 = 120 € |
| 2 | A scende a 200 € | 360 / 200 | A 1 + B 4 = 320 €, riporto A 160 | A 1 + B 4 = 320 € |
| 3 | Rata 1 mai fatta, cassa 1.200 € | come il caso 1 | A 1 + B 4 = 370 €, più B 4 in ritardo | A 0 + B 5 = 150 €, più B 4 in ritardo |
| 4 | A già comprata a 250 € dal conto sorgente, da confermare: cassa 830 € | si torna al caso 1 | invariata: A 1 «da confermare» + B 4 | A 0 + B 4 |
| 5 | Riga A della rata 2 saltata | le rate 3 e 4 ripartono da T = 720 | A non entra nella proiezione della rata 2 | A entra nella proiezione |

La colonna «Oggi» dei casi 1–4 è stata ottenuta eseguendo il codice attuale il 28/12/2026; quella del caso 5 leggendo
`buildProjectedAssets`.

| # | Classe, target 70, banda 65–75 | Testo atteso |
| --- | --- | --- |
| 6 | oggi 72,0 · a metà 74,0 · fine 78,7 | «Azioni finisce sopra la banda» |
| 7 | oggi 64,0 · a metà 66,0 · fine 64,5 | fuori alla fine: nessun mese di rientro |

## 6. Schermate

**Rata di {mese}** (D-SP1): titolo e lettura con lo stesso importo; righe «5 quote · erano 6 · 560 €», dove «erano» è la
quantità salvata; niente «Da fare», ma restano «da confermare», «in ritardo», «eseguita» e «collegamento perso»; una sola
azione piena. In fondo «Cambia il piano», «Calendario», «Interrompi il piano». Rate e vendite in ritardo sopra la rata.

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
da investire esce. Gli avvisi e i conflitti del solver restano visibili nel risultato.

**Bilanciamento** (D-SP7): con un piano attivo il titolo dice se il piano basta («il piano le riporta in banda da
{mese}» o «il piano non basta»); Per classe scrive il peso a fine piano. Ordini si apre su Revisione, «Versa» si chiama
«Soldi in più» e dice che non conosce gli acquisti del piano. Senza piano attivo resta tutto com'è.

**Catena** (D-SP8): a 390 un'etichetta sopra ogni cifra (Target, Modello, Piano, Rata). Strumenti = righe del modello
con peso maggiore di zero, un gruppo conta uno, in tutte le pagine.

## 7. Differenze note fra schizzi e testo

- La rata di 3.403 € e gli arrivi a fine piano degli schizzi usano i motori di oggi. Con §§ 5.1–5.3 le cifre cambiano:
  la rata recupera il riporto, e la colonna «Adesso» viene dal calendario vivo.
- «Sostituisci» e «Separa» scrivono anche il modello: lo schizzo non lo dice.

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
| D-SP9 | Segue i prezzi tutto il calendario futuro, non solo la rata | Solo la rata: restano due fini diverse per lo stesso piano | proposta |
| D-SP10 | Righe in ritardo contate come fatte; acquisti da confermare annullati nel calcolo | Nessuna correzione: si spende due volte, o la rata cambia dopo l'acquisto | proposta |
| D-SP11 | Il riporto salvato entra nel ricalcolo | Senza riporto: uno strumento caro slitta verso la fine del piano (caso 1) | proposta |
| D-SP12 | «Sostituisci» e «Separa» scrivono piano e modello insieme | Solo il piano: i due divergono subito. Solo in Strategia: due finestre per un gesto | proposta |
| D-SP13 | Senza modello si parte dai pesi di oggi | Modello obbligatorio: blocca chi inizia | proposta |
| D-SP14 | La prima scrittura salva tutto il calendario vivo, con controllo di `updatedAt` | Salvare solo la rata: il riporto del mese dopo sarebbe vecchio | proposta |
| D-SP15 | Rientro = in banda fino alla fine; vale anche per la revisione | Primo passaggio in banda: la revisione rinuncia a vendere una classe che poi esce | proposta |

## 9. Difetti di oggi da chiudere qui

1. «−135 €» nell'avviso e +98 € nel titolo per la stessa azione. Chiuso da SP2.
2. Il ricalcolo perde il riporto: a prezzi fermi propone quote diverse dal calendario (caso 1). SP1.
3. `describeBandReentry` guarda solo le classi fuori banda oggi: può dire «tutto il piano è in banda» con una classe fuori. SP1.
4. `buildProjectedAssets` conta come fatte le righe e le vendite saltate. SP1.
5. `projectPlanOutcome`, chiamata da `QuestoMeseTile` con tutte le rate, somma gli acquisti eseguiti al valore di oggi,
   che li contiene già: nel caso 1 B vale 600 € invece di 480 €. SP1 (piè di scheda e piano concluso).
6. «Oggi» in Classi del piano è la stima a fine mese. SP4.
7. Lo stesso piano finisce con due cifre fra pagina e finestra. SP1.
8. Colonne tagliate nella finestra del piano e pillole tagliate a 390. SP3, SP5.

## 10. Task

| Task | Contenuto | Dipende da |
| --- | --- | --- |
| SP1 | `resolveLivePlan`, riporto, § 5.6, difetti 2–5 e 7; lettori collegati | — |
| SP2 | Rata, blocco alla prima scrittura, uscita di Applica e Lascia così | SP1 |
| SP3 | Finestra unica e pesi dal modello | SP1 |
| SP4 | Dove porta il piano, Bilanciamento, Ordini, catena | SP1 |
| SP5 | Strategia | — |
| SP6 | Calcola dai criteri | SP3 |

SP1 e SP2 vanno su `main` insieme: con il solo SP1 l'avviso di oggi confronterebbe due calendari diversi.

## 11. Punti aperti

- **P1** La disponibilità conta l'entrata mensile per ogni mese da `r` in poi, compreso quello in corso: se lo stipendio
  è già sul conto si conta due volte, come oggi. Lo si lascia o si sposta dal mese dopo?
- **P2** Con prezzi molto mossi le quote cambiano ogni giorno. Basta «erano 6» o serve la data dell'ultimo prezzo?
- **P3** Un piano nella coda di fine calendario (mesi finiti, righe in ritardo) non ha rata viva: basta?

## 12. Criteri di accettazione

1. I casi 1–7 di § 5.7 sono test, e falliscono sul codice di oggi dove la colonna «Oggi» è diversa.
2. Aprire Accumulo, Bilanciamento e Strategia non scrive su Firestore.
3. Titolo, catena, verdetto di Bilanciamento e righe mostrano la stessa rata; tile, finestra e revisione lo stesso arrivo.
4. La spesa della rata più quella delle righe in ritardo non supera la cassa sopra la riserva più le vendite da fare.
5. Due schede aperte: la seconda che registra dopo una modifica riceve il rifiuto e non sovrascrive le rate.
6. Un piano già attivo prima della modifica si apre senza migrazione, anche con `recalibrationDismissed` e senza `carryInEur`.
7. Nessuna colonna o pulsante tagliato a 1440, 768 e 390; la regola «Senza buchi» resta verde (`e2e/allocation*.spec.ts`).
8. L'avviso di modello non coerente resta visibile; i conflitti del solver anche.
