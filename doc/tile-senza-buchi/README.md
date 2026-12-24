# Tile senza buchi (dossier)

```
Categoria: diffuso (TB1–TB6, TB8); critico e diffuso solo TB7 — confermata dal proprietario il 22/12/2026
Motivo: cambia la disposizione, non i numeri, su 13 pagine; regole implicite in `TILE_CELL_CLASS`, nelle griglie di
        pagina e nelle prove che misurano le posizioni (`e2e/allocation.effetto.spec.ts`). TB7 tocca un riepilogo in
        cache e un residuo mostrato (`buildTopCategories`, `DASHBOARD_OVERVIEW_SOURCE_VERSION`, `CategoryTile`).
Specifica: Claude | Critica: nessuna; per TB7 Codex | Codice: Claude | Review: Codex, nella PR
Verifica: sonda «niente buchi» (§ 7.2) in e2e, più giudizio visivo e budget sul Mac
```

> Card Todoist «tile senza buchi» (`6jFGc33mphqVfg2J`, p1). Review di progettazione del 22 dicembre 2026 su una copia
> locale dei dati del proprietario; D-TL1–D-TL3 prese dal proprietario lo stesso giorno («ok si a tutte»);
> la categoria e D-TL4–D-TL8 confermate alle 14:53 dello stesso giorno («confermo»).
>
> **Riferimento visivo** (WORKFLOW.md regola 8): https://claude.ai/artifact/5u3wLbVi1oSUCwKfc7bRUQ, oggi e proposta
> per sei pagine con pochi, medi e molti dati. Per Tracciamento vale https://claude.ai/artifact/X9UEygWxUE8F8NDBmrwy2R (2A). Cifre e righe sono inventate; le altezze sono simulate. Dove schizzo e
> testo dicono due cose diverse vale il testo, e la differenza va segnalata prima di implementarla.

## 1. Obiettivo

A desktop una pagina finisce sempre con i bordi allineati e senza zone vuote, qualunque sia la quantità di dati.

Oggi due tile vicini hanno altezze diverse e nessuno assorbe la differenza. Il vuoto finisce **fra** i tile
(`desktop:self-start`) o **dentro** il tile più corto (stiramento della riga). Vuoto più alto per pagina a 1440:

| Pagina | Vuoto | Dove |
| --- | --- | --- |
| Allocazione › Bilanciamento | 711 px | sotto Ordini |
| FIRE › E se | 633 px | dentro Delta |
| Panoramica | 408 px | dentro Spese per categoria |
| Allocazione › Strategia | 370 px, più 220 | sotto i target; accanto a Modello |
| Allocazione › Accumulo | 293 px | sotto Classi del piano |
| Cashflow › Analisi | 246 px | dentro Fuori scala |
| Impostazioni | 156 px (Investimenti), 140 (Cashflow) | fuori; dentro |
| Rendimenti · Tracciamento · Centri · Previdenza · FIRE Approfondimenti | 142 · 119 · 114 · 80 · 74 px | dentro |

Con i dati inventati di `mobile:census` i vuoti cambiano pagina (Patrimonio 285, Approfondimenti 397): il difetto è
della regola, non della singola pagina. A 1920 il quadro è simile. A 390 non ce ne sono; a 768 solo in Strategia.

## 2. Perimetro

**Incluso**: le griglie di tile da `desktop:` in su nelle pagine della tabella; la riga di Strategia a 768; le regole
in `DESIGN.md` e `doc/guide/convenzioni.md`.

**Escluso**: composizione sotto `desktop:` (salvo Strategia a 768); ordine di lettura; formule e testi dei tile;
finestre e menu. **Non misurati**: Buste paga e Dividendi. Il mirror non copia i cedolini e la seconda era vuota: si
misurano in TB8.

## 3. Casi d'uso

1. Apro Strategia: le due colonne finiscono sulla stessa riga, con un modello di 4 strumenti come di 20.
2. Un mese ho 3 categorie di spesa, il mese dopo 12: la lista mostra più righe dove c'è posto.
3. In Bilanciamento non ho ordini, ne ho 5 o ne ho 12: nessun tile cambia posto e non ci sono vuoti.
4. Apro un dettaglio dentro un tile: la pagina si allunga, nessun tile cambia posto.
5. Da tastiera e con lo screen reader l'ordine è quello di oggi.

## 4. La regola

Si applica in quest'ordine, e ci si ferma al primo passo che basta.

1. **Colonne indipendenti.** I tile accanto stanno in colonne che partono e finiscono sulla stessa riga. Un tile non è
   legato all'altezza del vicino di riga.
2. **Contenuto vero.** Nella colonna più corta si mostrano altre righe delle liste che ne hanno, poi si alzano i
   grafici fino al massimo dichiarato. Mai righe finte, mai testo aggiunto per riempire.
3. **Respiro.** Il resto si distribuisce fra le righe: al massimo **8 px per riga e 48 px per tile**.
4. **Seconda disposizione.** Se il respiro non basta, la pagina usa l'altra disposizione prevista. Sono al massimo due
   per pagina, scritte prima. Si sceglie all'apertura, quando i dati sono arrivati, e non cambia durante l'uso.

**Che cosa è garantito.** Nessun vuoto fra i tile, sempre. Il bianco dentro un tile resta entro la soglia nei casi
dichiarati al § 6; con quantità estreme può superarla, e si corregge aggiungendo il caso, non un'eccezione.

## 5. Le pagine

| Pagina | Disposizione | Chi assorbe |
| --- | --- | --- |
| Strategia | Una sola: Target, Modello \| Regola, Effetto, Criteri | Modello: strumenti fuori dal modello e, se è lungo, altri pesi; poi le righe di Modello ed Effetto |
| Bilanciamento | Una sola: Bilanciamento 5 \| Per classe 7, poi Ordini a 12, Esposizione, Previdenza | Bilanciamento: legenda in righe, barre, anello; Per classe: respiro |
| Accumulo | A: Questo mese 7 \| Classi del piano 5, Conclusi 12. B: Conclusi sale sotto Classi del piano | Classi del piano: grafico, da 200 a 520 px; il più corto dei due: «Le prossime rate» |
| FIRE › E se | A: Evento 5 \| Prima e dopo 7, Delta 12. B: Delta sale sotto Prima e dopo. L'elenco delle entrate si ferma a 12 righe con «Mostra tutte»; le voci scelte restano visibili (D-TL8, D-TL14) | grafico, da 180 a 560 px |
| Analisi | Come oggi | Fuori scala: le categorie più vicine alla soglia, etichettate come riferimento; Spese ed Entrate per categoria: altre righe oltre le otto, poi respiro; Spese maggiori: respiro |
| Panoramica | Prima (poche categorie): Patrimonio 7 \| Cashflow · Entrate · Spese 5, poi Composizione 5 \| Asset 7. Seconda (molte categorie): le due colonne di D-RU5. In entrambe Sintesi e Costi in una fascia a 12 | Prima: grafico di Patrimonio; Seconda: grafico, poi respiro delle categorie. Asset principali e Costi: altre righe vere, poi respiro (altre categorie: TB7) |
| Approfondimenti | Un tile per riga in Coast, Dopo il FIRE e Proiezione (D-TL20); in Coast, Afflussi con una o due voci sta accanto a Scenari (D-TL30) | nessuno; i tre grafici sono alti almeno 340 px, e in Coast la curva sta accanto alle cifre |
| Impostazioni › Investimenti | Calcolo dei rendimenti e Costi, un tile per riga (D-TL19) | nessuno |
| Patrimonio, «Operazioni del mese» | Accanto al totale, come oggi (D-TL19) | le operazioni dei mesi prima, solo a desktop |
| Tracciamento | Mese: Andamento 6 \| Spese e budget 6, poi Entrate, spese e risparmio 12, Movimenti 12. Senza Andamento: Entrate, spese e risparmio 12, Spese e budget 12, Movimenti 12 (D-TL21) | il grafico di Andamento, fino a 640 px; il grafico dei mesi accanto a «Da dove entrano» |
| Patrimonio, terza riga | Classi · Guadagno · Intestatari 4 · 4 · 4, come oggi; senza Intestatari 6 · 6 (D-TL24) | Intestatari: gli asset più grandi di ognuno; Guadagno: altri «Migliori»; poi respiro, anche in Classi |
| Centri di costo, elenco | Come oggi fino a 8 centri attivi: Totale 5 \| Centri 7, Dormienti 7. Da 9: Totale 5, Dormienti 5 \| Centri 7 | Totale: grafico, fino a 520 px con meno di circa 15 centri attivi; Dormienti: meno righe; Centri: respiro |
| Centri di costo, dettaglio | Più categorie: Costo 7 (mesi accanto alle cifre), Per categoria 7 \| Ciclo di vita 5, Per sottocategoria 5. Una: Costo 5, Per sottocategoria 5 \| Ciclo di vita 7 (mesi sotto le date). Più categorie senza nessuna sottocategoria: come con una, con Per categoria 5 sotto Costo. Poi Movimenti 12 | Il grafico dei mesi; Per sottocategoria: righe fino a dove arriva la colonna, poi «Mostra tutte» |

**Bilanciamento** corregge il primo schizzo, che con pochi ordini (circa da 1 a 10) lasciava ancora un vuoto. Il prezzo:
Ordini scende sotto la prima schermata a 1440, a circa 920 px.

Com'è uscito da TB2: nello spazio accanto a un Per classe più alto, Bilanciamento mette la legenda delle classi in righe
(prima su due colonne, poi su una con gli euro di oggi e del target), alza le due barre e ingrandisce l'anello fino a
200 px. Da 5 classi in su i limiti del § 6 sono rispettati; con 1–4 classi Per classe finisce le righe vere (D-TL9).

**Accumulo**, com'è uscito da TB2. Classi del piano alza il grafico fino a 520 px. La **seconda disposizione** scatta
quando, con il grafico al massimo, restano più di 48 px (il limite di D-TL5) e c'è almeno un piano concluso da spostare.
Con i dati di prova succede da 11 acquisti nel mese a 1440 e da 12 a 1920. Si sceglie alla prima misura a desktop di ogni
piano, mai su quella di una pagina aperta più stretta, e resta quella finché la pagina è aperta. Lo spazio che avanza va
a «Le prossime rate» (mese, acquisti, importo): in Questo mese quando il mese ha pochi acquisti; in Classi del piano, in
entrambe le disposizioni, quando il grafico al massimo non basta. Lì la prima riga può non starci intera: entra lo stesso
e il grafico le cede il posto (`rowsBesideChart`).

**FIRE › E se**, com'è uscita da TB3. Lo schizzo aveva solo Delta sotto il grafico, e regge con un modulo lungo. Con un
modulo corto (un acquisto, o una o due entrate) il grafico al minimo e Delta superano Evento di circa 250 px: lì Delta sta a
tutta larghezza sotto i due, su tre colonne, e il grafico pareggia Evento. La seconda disposizione scatta quando, con il
grafico a 560 px, restano più di 24 px (8 per ciascuno dei tre spazi di Prima e dopo, che non ha righe). Con i dati di
prova succede da circa 6 righe di entrate. La scelta è per evento (D-TL13). Le righe dell'elenco si contano con quella
della categoria; quelle visibili si decidono quando l'elenco si chiude, mai a una spunta. Due stati lasciano più bianco
in Prima e dopo, con i bordi comunque allineati: l'elenco aperto con «Mostra tutte» (circa 390 px con 26 righe) e un
elenco lungo con un evento che non cambia niente (circa 200 px con 19 righe), perché Delta si riduce a una frase: nessuna
voce scelta, oppure zero mesi o il campo dei mesi vuoto (D-TL15).

**Analisi**, com'è uscita da TB4. `nearestToAnomaly` restituisce tutte le categorie non segnalate, dalla più vicina alla
soglia; Fuori scala ne mostra quante ne entrano sotto quelle fuori scala, con il titolo «Le più vicine alla soglia».
Senza categorie fuori scala la prima c'è sempre, a ogni larghezza, come prima (D-AS10); sotto `desktop:` non ce ne sono
altre. Spese ed Entrate per categoria mostrano otto righe; il tile più corto ne aggiunge quante ne entrano, e ciò che resta
fuori è nella riga «Altre N categorie» (dalla review; sotto `desktop:` restano otto). Il respiro di Fuori scala e delle tre liste accanto si ferma a 8 px per riga (`breathingShare`). Con i dati di prova
i limiti del § 6 sono rispettati da 0 a 8 categorie fuori scala a 1440 e da 0 a 5 a 1920. Restano due casi, al § 9.

**Patrimonio, terza riga**, com'è uscita da TB6. Il vuoto c'è solo con il tile Intestatari, cioè con almeno due persone in
Famiglia. Le righe libere si danno a turno, una per persona, così chi ha molti asset non toglie il posto a chi ne ha pochi;
senza posto resta «N asset». Le somme sotto un nome, con quelle non elencate, fanno la sua cifra: di un asset diviso conta la
sua quota. Chi ha un asset solo viene prima di ogni turno: il nome prende il posto di «1 asset» (dalla review).

**Panoramica**, com'è uscita da TB5. Lo schizzo aveva solo le due colonne di D-RU5, e con poche categorie lascia un
vuoto sotto Spese: a inizio mese la colonna del mese è molto più corta di Patrimonio, Composizione e Asset. Lì vale la
**prima disposizione**: Patrimonio pareggia la colonna del mese con il grafico, e Composizione e Asset scendono sotto. La
**seconda** scatta quando ciò che manca alla colonna del mese sta nel respiro delle righe di Spese (8 px per riga, 48 in
tutto). Senza le cifre del mese Patrimonio e Cashflow vanno a tutta larghezza. Si sceglie all'apertura; si sceglie di
nuovo solo se la pagina si era aperta su dati in memoria e arrivano quelli freschi, se cambia l'intestatario o se
compaiono le cifre del mese. Sintesi, Costi, Traguardi e «Verso il FIRE» si dividono la fascia sotto, e Costi non sparisce
più quando ci sono tutti e quattro. Asset principali mostra da 5 a 15 righe e Costi altri strumenti oltre i primi tre, solo a desktop.
Quando è largo, Costi mette le cifre accanto alla lista (D-TL18).

**TB6, prima parte.** Nessuna misura nel browser: la disposizione è fissa e «Operazioni del mese» conta le righe.

- **Approfondimenti**: Scenari, con tre righe sole accanto a un grafico, lasciava fino a 379 px. Ora i tre scenari stanno in tre
  colonne sotto il grafico. In Coast le tappe stanno una sotto l'altra, così con tre tappe cifre e curva finiscono quasi insieme (con meno, § 9).
- **Impostazioni › Investimenti**: sotto Costi restavano 330 px.
- **«Operazioni del mese»**: con poche operazioni elenca le più recenti dei undici mesi prima, con la loro etichetta: cinque righe in
  tutto, sei in un mese vuoto. Senza nessuna operazione restano 305 px (D-TL9).

**Tracciamento**, com'è uscito da TB6. Entrate per categoria ha quasi sempre una o due righe: accanto al grafico dei dodici mesi
lasciava fino a 119 px, e abbassando il grafico 219. Una riga intera tutta sua, la prima versione, è stata respinta dal
proprietario. Ora a desktop le entrate stanno **dentro** Entrate, spese e risparmio: a sinistra le tre cifre e «Da dove entrano», a
destra i mesi. Una riga filtra Movimenti come prima. Sotto `desktop:` Entrate per categoria resta la riga di sempre. Con dati di
prova, a 1440 e a 1920, sotto la lista restano al massimo 37 px (nessuna entrata), 30 con una e zero da tre in su.

**Centri di costo**, come sono usciti dal rifacimento di TB6. La prima versione dava una riga intera a ogni tile con pochi dati:
il proprietario l'ha bocciata il 24/12, perché toglieva il buco senza riempire lo spazio. I buchi erano piccoli (55 px in due
tile del dettaglio); il difetto più grande era il grafico, alto 760 px con 10 centri e 796 con 14 sottocategorie. Le
disposizioni si scelgono sui conteggi (`lib/utils/costCenterLayout.ts`), non su una misura: la pagina si disegna una volta
sola. Le altezze che il modulo usa sono stime, e la sonda fallisce se un tile cambia altezza. Nell'elenco la soglia è 9
centri attivi, non 8 come nello schizzo: con 8 Centri è ancora più corto di Totale con Dormienti sotto. Con due categorie e
poche sottocategorie le righe vere finiscono: restano fino a 84 px bianchi in Per sottocategoria (D-TL9), e circa 100 in un centro senza spese con un tetto. L'elenco
aperto con «Mostra tutte» allunga la pagina, e il grafico con lei. Con più categorie e nessuna sottocategoria la disposizione larga
lasciava 285–431 px bianchi in Ciclo di vita (trovato dalla review): Per categoria va sotto Costo e i mesi sotto le date. Oltre circa
15 centri attivi le righe di Centri decidono l'altezza e il grafico di Totale torna alto (circa 750 px con 22): nessun centro si
nasconde per accorciarlo.

**Strategia**, com'è uscita da TB1. Un modello corto lascia di solito molti strumenti fuori: i più grandi prendono una
riga ciascuno. Un modello oltre 12 righe mostra 8 pesi più quelli che ci stanno, con «Mostra
tutti i N pesi»; ciò che avanza va agli strumenti fuori dal modello. A lista chiusa un gruppo di
equivalenti è una riga sola, «con altri N equivalenti», e conta come un peso ovunque si trovi; i membri si vedono con
la lista aperta. Sotto `desktop:` si vedono sempre tutti i pesi. La seconda disposizione non c'è: con le altezze misurate nel browser le due candidate (Criteri a tutta
larghezza; Effetto a sinistra e Modello a destra) lasciano più bianco della prima anche con 4 strumenti. A 768 e 1024 la pagina è in una colonna.

## 6. Criteri di accettazione

1. A 1440 e 1920, nessun vuoto fra i tile oltre lo spazio della griglia: i fondi delle colonne coincidono entro 1 px.
2. Dentro un tile, il bianco sopra la norma è al massimo 48 px, e 8 px per riga, nei casi: Strategia con 4, 10, 16 e 20
   strumenti; Bilanciamento con 0, 1, 5, 10 e 12 ordini; Accumulo con 2, 8 e 14 acquisti; liste di categorie con 2, 5
   e 12 voci; FIRE › E se con 1, 8, 19 e 26 righe di entrate e con i quattro eventi; Analisi con 0, 1, 3 e 5 categorie fuori scala; Panoramica con 1, 2, 6 e 12 categorie e senza cifre del mese; Centri con 3, 5, 7, 10, 12, 18 e 22 centri e, nel dettaglio, da 0 a 6 categorie e da 0 a 14 sottocategorie, con e senza tetto. I due limiti valgono finché ci sono righe vere da aggiungere: finite quelle, il bianco che resta è un
   limite accettato (D-TL9), e i fondi delle colonne coincidono comunque.
3. Ordine nel DOM, ancore (`target`, `regola`, `portafoglio-modello`) e focus da tastiera invariati.
4. A 390 nessuna differenza; a 768 cambia solo Strategia.
5. Aprire un dettaglio o ridimensionare non cambia disposizione e non produce cicli di misura né salti visibili.
6. Le righe in più sono dati veri e i totali tornano a schermo: mostrate più «Altre» uguale totale.
7. `perf:budget` e `mobile:budget` entro i tetti, salvo le voci già rosse su `main`; per Strategia a 1024 vale D-TL10.

## 7. Specifica tecnica (ATE)

### 7.1 Tecnica, provata in Chromium con tile finti

- **Una griglia sola con `row-span`** per le due colonne, senza cambiare il DOM. Per Strategia A: Target righe 1–2,
  Regola 1, Effetto 2–3, Modello 3–4, Criteri 4. I fondi coincidono in tutte le quantità provate.
- **Respiro**: lista `flex flex-col` che cresce, righe `flex: 1 1 auto`.
- **Righe in più** (`useFillRows`): righe normali, con un ultimo elemento vuoto il cui margine negativo restituisce la
  loro altezza. Il tile chiede sempre l'altezza che avrebbe senza, quindi non c'è ciclo e lo spazio si segue nei due
  sensi. Sostituisce la zona `contain: size` della prova, che separava le righe in più dalla tabella.
- **Una sola riga `1fr`** nella griglia: con righe tutte `auto` il browser divideva lo spazio anche con Target.
- **Quante righe** è una funzione pura in `lib/utils/tileFill.ts` (con `chooseArrangement`, la scelta della disposizione), con
  `__tests__/tileFill.test.ts`. I componenti misurano e basta.
- **Un grafico che cresce** (TB2) prende lo spazio dopo le righe, a passi di 8 px (`growSteps`), e dichiara in
  `data-fill-grow` di quanto è cresciuto, così l'altezza propria del tile non cambia.
- Le righe nascoste non si montano: focus e screen reader vedono solo quelle mostrate.

### 7.2 La sonda «niente buchi»

Un helper e2e misura, a 1440 e 1920, i fondi delle colonne e il bianco sotto l'ultimo contenuto di ogni tile, e fallisce
oltre le soglie del § 6. Controlla anche che le colonne ci siano e che nessuna fascia bianca superi 56 px, chiunque
l'abbia chiesta. Quello che occupa posto senza vedersi (`visibility: hidden`, `opacity: 0`) conta come bianco. Deve fallire sulla disposizione di oggi prima di essere accettata. Dati inventati.

### 7.3 Regole da unificare

`DESIGN.md` («ragged row bottoms are worse than the stretch») e `doc/guide/convenzioni.md` («cured in the GRID, never
in the tile») oggi si contraddicono. TB1 le sostituisce con il § 4, inclusa l'eccezione di Per classe, e tiene
**The Empty-Tile-Has-A-Reference Rule**.

### 7.4 Task

Una PR per task, in quest'ordine. TB1 è il pilota: le altre partono dopo che il proprietario l'ha vista sul Mac.

| Task | Cosa | Categoria |
| --- | --- | --- |
| TB1 | Strategia, `tileFill`, sonda, regole del § 7.3, `e2e/allocation.effetto.spec.ts` | diffuso |
| TB2 | Bilanciamento e Accumulo | diffuso |
| TB3 | FIRE › E se | diffuso |
| TB4 | Analisi: Fuori scala con più riferimenti (`nearestToAnomaly` restituisce una lista) | diffuso |
| TB5 | Panoramica, solo disposizione e Asset principali | diffuso |
| TB6 | Prima parte: Approfondimenti, Impostazioni › Investimenti, «Operazioni del mese». Poi una pagina per PR: Tracciamento, il resto di Patrimonio, Centri. Previdenza è uscita: la fanno PD1 e PD3 ([previdenza-desktop](../previdenza-desktop/README.md) § 8) | diffuso |
| TB7 | Panoramica: più categorie dal server | critico e diffuso |
| TB8 | Rendimenti, dopo la review dei calcoli; misura di Buste paga e Dividendi | diffuso |

**TB7.** `buildTopCategories` taglia a 5 sul server e il risultato sta in un riepilogo salvato. Servono un limite più
alto, `DASHBOARD_OVERVIEW_SOURCE_VERSION` da 27 a 28 e «Altre categorie» calcolata sulle righe davvero mostrate. Se una
parte manca, la cifra è sbagliata o vecchia. I 2–3 casi con l'atteso li prepara Codex prima del codice (D-WF-21).

## 8. Decisioni

| ID | Stato | Decisione | Alternative scartate e motivo |
| --- | --- | --- | --- |
| D-TL1 | **Presa** (22/12) | La regola in quattro passi del § 4 vale per tutte le pagine. | Solo stirare i tile: sposta il vuoto dentro. Incastro automatico: l'ordine cambia con i dati. Altezze fisse con scorrimento interno: nasconde i dati. Colonna unica: pagina molto più lunga. |
| D-TL2 | **Presa** (22/12) | Le liste mostrano più righe quando c'è posto. Il numero di righe cambia da un mese all'altro. | Numero fisso: è la causa di parte dei vuoti. |
| D-TL3 | **Presa** (22/12) | Un tile cambia posto solo fra due disposizioni previste, scelte all'apertura. | Posto sempre fisso: con pochi o molti dati il vuoto torna. Posto libero: la pagina non si impara. |
| D-TL4 | **Presa** (22/12) | Bilanciamento ha una disposizione sola, con Ordini a tutta larghezza sotto. | Ordini a destra, come oggi: vuoto fino a circa 10 ordini. |
| D-TL5 | **Presa** (22/12) | Respiro massimo 8 px per riga e 48 px per tile. | Nessun limite: le righe si staccano e la lista non si legge più come una lista. |
| D-TL6 | **Presa** (22/12) | Pagina pilota: Strategia. | Bilanciamento: vuoto più alto, ma non prova le righe che riempiono lo spazio. |
| D-TL7 | **Presa** (22/12) | TB7 è separato e segue il flusso critico e diffuso. | Dentro TB5: porterebbe la critica di Codex su tutta la Panoramica. |
| D-TL8 | **Presa** (22/12) | In FIRE › E se l'elenco delle entrate mostra 12 righe e «Mostra tutte». | Elenco intero, come oggi: con molte entrate il modulo supera ogni vicino e il vuoto torna. |
| D-TL9 | **Presa** (22/12) | Con un portafoglio piccolo, mostrate tutte le righe vere, il bianco in Modello può superare i limiti di D-TL5. Nella prova con 4 strumenti nel modello e 2 fuori: 167 px a 1440, 113 a 1920. | Le due disposizioni alternative: più bianco. Righe finte o testo di riempimento: vietati dal § 4. |
| D-TL10 | **Presa** (22/12) | A 1024 Strategia passa da 3,28 a 3,43 schermate: accettato. Il tetto di `mobile:budget` resta 2,78, quindi la voce resta rossa come su `main`, finché la pagina non si alleggerisce. | Modello e Criteri affiancati a 1024: può tornare il bianco accanto a Criteri. Alzare il tetto: toglierebbe il promemoria. |
| D-TL11 | **Presa** (22/12, TB2) | In Accumulo il tile più corto elenca «Le prossime rate», solo a desktop e solo dove c'è posto. | Solo respiro: con 2 acquisti resterebbero circa 130 px bianchi in Questo mese; con 14 e nessun piano concluso, 228 in Classi del piano. |
| D-TL12 | **Presa** (22/12, TB2) | La seconda disposizione di Accumulo scatta quando, con il grafico a 520 px, restano più di 48 px. | Un numero fisso di acquisti: l'altezza dipende anche da avvisi, vendite e larghezza. |
| D-TL13 | **Presa** (23/12, TB3) | In FIRE › E se la disposizione si sceglie per evento: alla prima apertura di ognuno dei quattro, poi resta. Cambiare evento può spostare Delta; scrivere nel modulo no. | Una scelta sola all'apertura (D-TL3 alla lettera): passando da una perdita di lavoro con molte entrate a un acquisto resterebbero circa 250 px bianchi in Evento. |
| D-TL14 | **Presa** (23/12, TB3) | Se le voci scelte da sole superano le 12 righe, l'elenco resta a 12 e dice quante sono fuori: «altre 14 voci, tutte scelte». | Mostrarle tutte (D-TL8 alla lettera): senza categorie di lavoro in Impostazioni la pagina le sceglie tutte, quindi l'elenco non si fermerebbe mai. |
| D-TL15 | **Presa** (23/12, TB3) | In FIRE › E se, con un elenco lungo e una perdita di lavoro che non cambia niente (nessuna voce scelta, zero mesi o campo vuoto), il bianco in Prima e dopo può superare D-TL5: circa 200 px a 1440 e 1920, con i bordi allineati. | Grafico oltre 560 px: molto alto, con due linee sovrapposte. Riportare Delta a tutta larghezza: scrivere nel modulo sposterebbe un tile (D-TL13). |
| D-TL16 | **Presa** (23/12, TB5) | Panoramica ha due disposizioni: con poche categorie Patrimonio pareggia da solo la colonna del mese, e Composizione e Asset stanno sotto. | Solo le due colonne di D-RU5, come nello schizzo: a inizio mese restano fino a 544 px vuoti in Spese. |
| D-TL17 | **Presa** (23/12, TB5) | Panoramica pesa 2,3 KB in più (da 661,0 a 663,3): il tetto resta 644 e la voce resta rossa, come su `main`, finché la card dedicata non la alleggerisce. | Alzare il tetto: toglierebbe il promemoria. Intestatari in un chunk a parte: risparmia solo 0,6 KB. Aspettare l'alleggerimento: i vuoti restano. |
| D-TL18 | **Presa** (23/12, TB5) | Quando nella fascia ci sono solo Sintesi e Costi, Costi mette le cifre a sinistra e gli strumenti che pesano di più a destra, se sono più di tre. | Costi a 5 colonne: lo spazio va a Sintesi, che ha tre righe sole. Lasciarlo com'era: largo per quello che dice. Le cifre a sinistra anche con tre strumenti o meno: la lista finirebbe molto prima di Sintesi. |
| D-TL19 | **Presa** (24/12, TB6) | In Impostazioni › Investimenti ogni tile prende una riga; in Patrimonio «Operazioni del mese» mostra anche quelle dei mesi prima, solo a desktop. | Lasciare i due tile affiancati: 330 px bianchi sotto Costi. Lasciare la sola frase in un mese senza operazioni: 305 px. |
| D-TL20 | **Presa** (24/12, TB6) | In Approfondimenti ogni tile prende una riga, con gli scenari in tre colonne; i tre grafici sono alti almeno 340 px. Coast piace di base al proprietario, che ha chiesto il grafico più alto. | Alzare il grafico accanto: il vuoto è nel tile degli scenari, che ha tre righe e basta. I grafici a 240 px, prima versione: allargati a tutta la riga risultano schiacciati. |
| D-TL21 | **Presa** (24/12, TB6) | A desktop Entrate per categoria entra in Entrate, spese e risparmio come «Da dove entrano», e il tile prende 12 colonne, con e senza Andamento. Sostituisce l'8 + 4 di D-CF16 e D-CF35. | Un tile per riga, prima versione: respinto («una riga così grande per quasi sempre solo 2 righe non ha senso»). Due colonne indipendenti: funziona, il proprietario ha preferito questa. Due barre «da dove entrano, dove vanno»: ripete spese e risparmio. 8 + 4 col grafico più basso: 219 px bianchi. |
| D-TL22 | **Presa** (24/12, TB6) | Fino a due categorie le righe hanno icona e «N voci»; da tre in su sono di una riga, fino a cinque più «Altre categorie». L'altezza minima del grafico segue quante sono (110, 130, 150 px) ed è uguale nelle due viste: cambiare vista non sposta la pagina. Le frasi e le cifre delle due viste occupano lo stesso spazio (a 1280 una frase su due righe spostava la pagina di 19 px, trovato dalla review), e i mesi in deficit sono in tre lettere («mar, lug e ago»): sul Mac una nota su tre righe alzava il tile di 16 px. | Righe sempre complete: con sei entrate il tile cresce di circa 100 px. Altezza misurata nel browser: contare le righe basta. |
| D-TL23 | **Presa** (24/12, TB6) | Il grafico di Andamento cresce fino a 640 px (era 520), per pareggiare Spese e budget con i budget dell'anno. | 520 px: accanto ai budget dell'anno restavano 98 px bianchi. |
| D-TL24 | **Presa** (24/12, TB6) | In Patrimonio Intestatari resta dov'è e sotto ogni persona elenca gli asset più grandi che possiede, quanti ne entrano, solo a desktop; «e altri N» conta il resto. | Gli intestatari come barra dentro Classi, con due tile: la pagina si allunga da 42 a 102 px. Lasciare com'è: 97 px bianchi con dati medi, 137 con molti. Una riga intera a Intestatari, prima versione di TB6: larga per quello che dice. |
| D-TL27 | **Presa** (24/12, TB6) | Nell'elenco dei Centri Dormienti passa sotto Totale quando i centri sono molti (da 9), con i più fermi in alto e la riga «Altri N centri fermi, segnati in Centri». A desktop il grafico di Totale non ha la legenda: i colori sono in Centri. | Una riga intera per tile con pochi centri (prima versione): spazio non riempito. Grafico in un tile suo: schiacciato a 120 px con 5 centri. |
| D-TL28 | **Presa** (24/12, TB6) | Il dettaglio di un centro ha due disposizioni, scelte dal numero di categorie: i mesi accanto alle cifre di Costo, o in Ciclo di vita sotto le date. Una sola sottocategoria senza tetto usa la prima; più categorie senza nessuna sottocategoria usano la seconda, con Per categoria sotto Costo (aggiunto dopo la review). | Una riga intera per tile. La disposizione larga per tutti: con una categoria le tre cifre restano troppo distanziate. |
| D-TL29 | **Presa** (24/12, TB6) | A desktop Per sottocategoria non compare quando una sola voce fa il 100%, e con molte voci mostra quelle che stanno nella colonna, poi «Mostra tutte». | Tenerlo sempre: ripete la cifra di Costo. Elenco intero: il grafico accanto diventa una torre. |
| D-TL30 | **Presa** (24/12, dopo TB6) | In Coast FIRE «Afflussi» divide la riga con «Scenari» quando ha poche voci: 4 \| 8 con una, 6 \| 6 con due, e gli scenari tornano in righe. Da tre voci resta un tile per riga (D-TL20). | Sempre la riga intera: una voce sola ne riempie un terzo. Solo con una voce: con due la riga resta mezza vuota. |

Tracciamento, la terza riga di Patrimonio e Centri di costo: la prima versione di TB6 dava una riga intera a tile con poche righe e il
proprietario l'ha respinta il 24/12 («non riempiono bene lo spazio»). Si riprogettano una pagina per volta, con alternative: D-TL21–23
Tracciamento, D-TL24 Patrimonio (25 e 26 non usati), D-TL27–29 Centri: tutte prese, qui sopra.

## 9. Punti aperti

- Coast FIRE, limite accettato dal proprietario il 24/12/2026: senza pensioni le tappe sono due, o nessuna, e sotto le cifre di «Verso il
  FIRE» resta bianco. Sono 82 px con due tappe e 211 con l'età del traguardo già raggiunta; i bordi dei tile sono allineati.
- Coast FIRE, «Afflussi» accanto a «Scenari» (D-TL30): le voci sono finite (D-TL9), quindi sotto resta bianco: fino a 47 px con le
  pensioni, fino a 85 con due spese o entrate una tantum del piano, che hanno una riga in meno. I fondi coincidono.
- Patrimonio a 1920: l'ultima riga visibile di «Conti» è tagliata a metà apposta, per far capire che l'elenco scorre (proprietario,
  24/12/2026). Non va corretta.
- Impostazioni › Cashflow non è toccata: restano fino a 166 px bianchi in Reddito e storico, trovati in TB6.
- Patrimonio, terza riga: con cinque classi e un vicino più alto Classi ha finito le righe vere (D-TL9): 59 px bianchi a 1440 con i dati di prova. Con cinque persone più
  «In comune» e «Senza intestatario» la riga passa da 572 a 596 px e il bianco cresce di circa 3,5 px per gruppo (dalla review).
- «Operazioni del mese» con cinque operazioni esatte nel mese: 60 px in più del contenuto, una sesta riga con la sua etichetta non ci sta.
- Panoramica, trovati in TB5 con dati inventati; i bordi sono comunque allineati. (a) Con meno di due snapshot non c'è grafico:
  da 226 a 409 px in Patrimonio. (b) Un solo traguardo accanto a Costi: circa 80 px in Traguardo; tre traguardi:
  circa 80 px in Sintesi. (c) Con 3 asset in tutto, 57 px in Asset principali, 51 con uno solo
  (D-TL9). Senza prezzi di carico, 120 px in Sintesi accanto a Costi;
  con la sola imposta di bollo, senza TER, 120 px in Costi. (d) «Verso il FIRE» accanto a Costi
  non è misurato: attesi circa 100 px.

- Analisi, trovati in TB4 con dati inventati. (a) Con molte categorie fuori scala il tile corto diventa Spese maggiori, che
  si ferma a 5 righe: 53 px con 6 a 1920, 126 con 8. Mostrarne altre cambia anche la frase «Le cinque più grandi». (b) Con
  poche entrate accanto a molte spese, Entrate per categoria finisce le righe vere (D-TL9): 110 px con 6 righe.
- Sulla copia dei dati del proprietario, a 1440, restano 77 px in Modello, 8 per riga: rientra in D-TL9, perché le righe
  fuori dal modello sono già tutte mostrate. A 1920, 12 px.
- Effetto ripete quasi uguale l'avviso «Il portafoglio modello pesa…»: accorparlo ridurrebbe l'altezza, ma cambia un
  testo. In TB1 non è servito: resta com'è.
- I minimi e i massimi dei grafici, uno per grafico: `AndamentoTile` ha un tetto voluto di 640 px (D-TL23).
- Tracciamento, trovato in TB6: in un mese senza nessuna spesa né budget Spese e budget per categoria mostra un riquadro vuoto di
  circa 270 px. C'era già; il contenuto da mostrare lì è una scelta del proprietario.
- Tracciamento: da tre entrate in su la riga non dice più «in calendario il 27» a desktop. Lo dicono Movimenti e, sotto `desktop:`,
  Entrate per categoria.
