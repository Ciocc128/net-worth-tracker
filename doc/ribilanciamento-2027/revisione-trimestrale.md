# Ribilanciamento 2027 — area C: la revisione trimestrale, con il minimo di D ed E (dossier)

> Seguito di `doc/ribilanciamento-2027/README.md` (aree A+B, D-RB1–D-RB14, su main con RB1 #330 e RB2 #331). Questo
> dossier copre l'area **C** (la revisione trimestrale guidata) con il **minimo** delle aree **D** (da esposizione a euro
> di capitale) ed **E** (vendite attente alle imposte: tipo fiscale, zainetto, stima). Le regole fiscali vengono dalla
> ricerca RB-E0 del 20/12/2026 (Library `ribilanciamento-2027/ricerca-fiscale.md`, qui riassunta in § 5.1 con i gradi
> [C] confermata · [P] probabile · [V] da verificare).
>
> **Stato: AFU scritta il 2026-12-20 su main `aaaf876`. Decisioni D-RC1–D-RC14 PRESE da Giorgio il 2026-12-20 (D-RC14 con la cadenza parametrizzabile)** (§ 6); schizzi
> approvati lo stesso giorno; **ATE nel § 9 (RC1 → RC2 → RC3)**. **RC1, RC2 e RC3 implementati il 2026-12-20** (RC3: `doc/guide/allocazione.md` § RC3; giro sul Mac e regola `rebalanceReviews` da pubblicare a mano). Scadenza: la prima revisione a **fine marzo 2027**.
> Il repo è pubblico: cifre inventate e tonde (WORKFLOW.md regola 7).

## 1. In breve

La regola salvata (RB1) sa già dire, per classe, «in banda», «sotto: la correggono i versamenti», «sopra: vendita alla
prossima revisione» e quanto vale l'eccedenza fino a metà banda in euro di esposizione. Manca **la revisione stessa**: il
momento, una volta a trimestre, in cui l'app trasforma quegli stati in **ordini da dare al broker** — quali strumenti,
quante quote, in che ordine, quante imposte — e li registra nel ledger.

Oggi il Piano › Ribilancia vende e compra fino al target qualunque sia la regola (D-RB11), divide dentro la classe per
sotto-target e non per i pesi del modello (P3 di A+B), e stima le imposte come guadagno × aliquota, senza zainetto e senza
sapere che un ETF e un ETC sono tassati in modo diverso.

Proposta in una riga: **Ribilancia diventa «Revisione»: con la liquidità e la data in ingresso propone prima le vendite
(solo le classi sopra la banda, fino a dove dice la regola, dallo strumento che costa meno in imposte, in ordine fiscale) e
poi gli acquisti a cascata sugli 1–2 strumenti più sotto i pesi del modello, in quote intere; ogni strumento ha un tipo
fiscale confermabile a mano, l'account ha uno zainetto inserito a mano dal broker, e una sola funzione stima le imposte di
ogni vendita; «Conferma» fissa gli ordini e «Registra» li porta nel ledger come fa il PAC.**

## 2. Stato di partenza (main `aaaf876`)

| # | Cosa serve a C | Nel codice | Esito |
|---|---|---|---|
| 1 | Stato per classe ed eccedenza a metà banda | `classBandState`, `excessToHalfBand`, `buildClassBandRows` (cure `sellToHalfBand`, `belowMinimum`, `reenter`), `allocazioneSummary.ts` | **C'è** (RB1). Euro di esposizione, base costante (D-RB9) |
| 2 | Pesi finali per strumento, coerenti con il target | `modelPortfolios/{uid}`, `modelClassMix`, `assessModelCoherence`, `modelRole` (`modelPortfolio.ts`) | **C'è** (RB2). Gruppi: `memberAssetIds` + compratore |
| 3 | Da esposizione a capitale per strumento | `exposurePerEuro(asset)` (`lib/utils/exposurePerEuro.ts`): composizione × leva per classe | **C'è** la matrice; nessuno la usa per dimensionare una vendita |
| 4 | Un motore di ordini | `buildRebalancePlan` (vende e compra fino al target, cap sul negoziabile), `splitTowardTarget`/`splitFromSurplus` (sotto-categorie → strumenti per sotto-target) | **Non adatto**: ignora la regola (D-RB11), il modello (P3), le quote intere, le imposte |
| 5 | Quote intere e «Registra» | PAC: `scheduleInstallments` (quote intere per difetto, D9), `TransactionDialog` con `prefill`/`onCreated`, `buildRegisteredLinePatch` (A3 RP5) | **C'è** il modello da copiare |
| 6 | Liquidità da investire | PAC: `computeUsableLiquidity` (conti sorgente − riserva) | **C'è** il modello da copiare |
| 7 | Stima d'imposta | `estimateSaleTax(taxableGain, taxRate)` (`saleTax.ts`), `taxableGainEur` senza commissioni (`assetTransactionUtils.ts`), `costBasisPerUnitEur` con commissioni (`weightOptimizer.ts`), `taxPerEuroSoldOf` | **Parziale**: regola ETF applicata a tutto, nessuno zainetto |
| 8 | Tipo fiscale | `Asset.type` (`etf`, `commodity`, `stock`, `bond`…), `Asset.taxRate` | **Manca**: un ETC si salva come `etf` o `commodity`, il tipo non basta |
| 9 | Zainetto | — | **Manca** |
| 10 | Rapporto (broker) | `AssetTransaction.linkedCashAssetId` (conto di regolamento); nessun campo «broker» sull'asset | **Manca** il concetto: lo zainetto per rapporto non ha una chiave naturale |
| 11 | Un testo sbagliato | `TaxCalculatorModal.tsx:326`: la perdita «utilizzabile per compensare plusvalenze future» | **Impreciso**: non compensa i guadagni di un ETF |
| 12 | La cadenza | nessuna; il verdetto dice «vendita alla prossima revisione» senza dire quando | **Manca** |

## 3. Obiettivo e perimetro

**Obiettivo.** Alla fine di ogni trimestre, in un solo posto, rispondere a «cosa compro e cosa vendo oggi, in che
ordine, e quanto pago di imposte?» seguendo la regola salvata, e portare la risposta nel ledger senza ricopiare cifre.

**Incluso**
- C: la revisione (ingresso liquidità e data, vendite, acquisti a cascata, quote intere, ordine di esecuzione, conferma,
  registrazione), la cadenza trimestrale nel verdetto, il rapporto con il PAC.
- D minimo: il capitale da vendere per strumento dall'eccedenza in esposizione (`exposurePerEuro`), l'ordine minimo sul
  capitale (chiude P2 di A+B).
- E minimo: tipo fiscale per strumento (proposto, confermabile), zainetto con scadenze inserito a mano, UNA funzione di
  stima per vendita, scelta dello strumento da vendere e ordine fiscale delle vendite, avviso di scadenza, i testi.

**Escluso**
- Il resto di D+E (card RB-D+E): `taxPerEuroSoldOf` e «Con vendite mirate» dell'ottimizzatore con lo zainetto; lo zainetto
  aggiornato da solo dal ledger; la quota titoli di Stato di un ETF calcolata dai dati dell'emittente.
- F commissioni (nella revisione: 0 €, detto), G registro e confronto con la simulazione (qui solo la revisione salvata
  che G leggerà), H simulatore.
- Più rapporti (broker) con zainetti separati, più intestatari sullo stesso rapporto, regime dichiarativo, dividendi e
  cedole, exit tax.
- Preleva e Versa del Piano: invariati.

## 4. Casi d'uso

| # | Chi, quando | Oggi | Dopo |
|---|---|---|---|
| U1 | 31 marzo, tutte le classi in banda, 1.500 € sul conto | Ribilancia propone di vendere e comprare fino al target | «Revisione del 31 marzo: nessuna vendita.» Un acquisto: 15 quote di X (1.500 €), lo strumento più sotto il suo peso |
| U2 | Materie prime sopra la banda (13% su 10%) | «VENDI» fino al 10%, pro quota sugli strumenti della classe | «Vendi 42 quote di G (2.100 €)»: fino a metà banda, dallo strumento che costa meno; poi il ricavato va alla cascata |
| U3 | Il sovrappeso è sotto l'ordine minimo | una vendita di 600 € | nessuna vendita; «sotto l'ordine minimo di 1.000 €: la diluiscono i versamenti» |
| U4 | La classe sopra è tenuta da un ETC in guadagno e da un ETF in guadagno, zainetto 300 € | imposte stimate su entrambi a 26% | sceglie l'ETC (lo zainetto ne copre la plusvalenza) e lo dice: «imposte 31 € (zainetto usato 300 €)» |
| U5 | Una vendita in perdita e una in guadagno nella stessa revisione | nessun ordine | «Esegui in quest'ordine: 1. vendi Y (perdita) 2. vendi G 3. compra X» e le imposte calcolate in quella sequenza |
| U6 | Lo zainetto ha una riga che scade a fine anno | — | in revisione: «200 € dello zainetto scadono il 31/12: una vendita in guadagno di un ETC li userebbe» (mai una vendita proposta da sola) |
| U7 | Ho un PAC attivo a marzo | Ribilancia ignora il PAC (riga AL17) | vedi D-RC12 |
| U8 | Dopo «Conferma» registro le vendite una alla volta | — | ogni riga «Registra» apre `TransactionDialog` compilato (quote, prezzo, tasse stimate); salvata, la riga è «eseguita»; gli ordini non si ricalcolano sotto le mani |
| U9 | Un ETC salvato come `etf` | tassato come un ETF | il tipo fiscale proposto è «ETF/fondo»; lo correggo in «ETC/azione» nel dialog dello strumento, e da lì la stima cambia |
| U10 | Leggo Bilanciamento a metà trimestre con una classe sopra | «vendita alla prossima revisione» | «… alla revisione di fine giugno» |

## 5. Regole di calcolo

### 5.1 Le regole fiscali usate (dalla ricerca RB-E0)

| Regola | Grado |
|---|---|
| Guadagno su ETF/fondo UCITS = reddito di capitale, 26% (12,5% sulla quota titoli di Stato), base = prezzo − costo medio **senza commissioni**; **non** usa mai lo zainetto | C |
| Perdita su ETF/fondo = reddito diverso → entra nello zainetto | C |
| ETC/ETN, azioni, obbligazioni non statali: guadagni e perdite = redditi diversi, 26%, base con gli oneri d'acquisto; il guadagno **consuma** lo zainetto | C (P sulla base con oneri) |
| Titoli di Stato e white list: guadagno al 12,5% effettivo; una perdita entra nello zainetto al **48,08%** | C |
| Zainetto: perdita usabile nell'anno e nei 4 successivi (scade il 31/12 di anno + 4) | C |
| Solo contro guadagni **successivi**, sullo stesso rapporto: l'ordine delle vendite conta | C |
| Uso dalla riga più vecchia | P → **P-F1** |
| Commissioni di vendita di un ETF trattate come minusvalenza (piccola riga di zainetto) | P → **P-F2** (ignorate nella stima, § 5.4) |
| ETF a leva e a strategia UCITS = OICR armonizzati, stesso regime | V → **P-F3** |
| Il 26% non cambia nel 2027; il nuovo TUIR rinumera (67/68 → 76/77) senza cambiare le regole | P → **P-F5** |

### 5.2 Il tipo fiscale per strumento (E minimo; D-RC2)

```ts
export type TaxTreatment = 'fund' | 'other' | 'govBond' | 'unsupported';
// Asset.taxTreatment?: TaxTreatment — assente = proposto da resolveTaxTreatment(asset)
```

- `fund` «ETF o fondo UCITS» · `other` «ETC, ETN, azione, obbligazione» · `govBond` «Titolo di Stato» · `unsupported`
  «Non gestito» (ETF non armonizzati, cripto: nessuna stima, «stima non disponibile»).
- **Proposta** (`resolveTaxTreatment`, una sola funzione): `etf` → `fund`; `stock`, `commodity` → `other`; `bond` con
  `taxRate` 12,5 → `govBond`, altrimenti `other`; `crypto` → `unsupported`; ogni altro tipo → nessuna (fuori revisione).
- Nel dialog dello strumento, accanto ad «Aliquota fiscale», un `SegmentedPill size="sm"` «Tassazione» con le quattro voci;
  sotto, «proposto dal tipo» finché l'utente non sceglie (stima e valore scelto distinti, preferenza di Giorgio). Un ETC
  salvato come `etf` è il caso tipico: la revisione segnala in testa gli strumenti con tipo **proposto e non confermato**
  che entrano in una vendita.
- `taxRate` resta l'aliquota (P-F4: per un ETF misto la si scrive a mano, come oggi).

### 5.3 Lo zainetto (E minimo; D-RC3, D-RC4)

```ts
interface TaxLossRow { id: string; year: number; amountEur: number; } // scade il 31/12 di year + 4
// assetAllocationTargets/{uid}.taxLosses?: { rows: TaxLossRow[]; asOf: string /* ISO */ }
```

- **Uno per account**, inserito **a mano** dalla posizione fiscale del broker (la fonte vera: l'app non vede le vendite
  fatte fuori dal registro né le perdite pregresse). Righe con anno di realizzo e importo residuo; la scadenza si calcola.
  `asOf` = la data della posizione fiscale letta.
- Si modifica dove si guarda: una riga «Zainetto fiscale» nella revisione (importo totale, «aggiornato al {asOf}», la riga
  più vicina alla scadenza), con «Modifica» che apre un dialog a righe. Una riga scaduta (year + 4 < anno della data di
  revisione) non conta e si legge «scaduta».
- **L'app non lo scrive da sola**: la revisione calcola il consumo e le perdite nuove **in sequenza** per stimare, e dopo la
  registrazione propone «Aggiorna lo zainetto: dopo queste vendite dovrebbe essere 80 €» (un bottone che scrive la cifra
  stimata, oppure «Lo copio dal broker»).
- Nessuna regola Firestore nuova se vive nel documento dei target (`assetAllocationTargets/{uid}`, già dell'utente); le
  cinque sedi delle impostazioni (`doc/guide/impostazioni.md`) vanno aggiornate come per `rebalanceRule`.

### 5.4 La stima d'imposta di una vendita (E minimo; D-RC5)

Una funzione pura, `estimateSaleTaxWithLosses`, che sostituisce la logica di `estimateSaleTax` per la revisione e per il
prefill di `TransactionDialog` aperto dalla revisione:

```
input:  treatment, quantity, priceEur, avgCostEurNoFees (PMC senza oneri), costBasisPerUnitEur (con oneri),
        taxRate, losses (righe vive, ordinate per anno), saleYear
output: { taxEur, gainEur, lossesUsed: {rowId, eur}[], newLossEur, newLossYear }

fund:     gain = q × (price − PMC senza oneri)
          gain > 0 → tax = gain × rate; zainetto intatto
          gain < 0 → newLoss = −gain
other:    gain = q × (price − costo con oneri)
          gain > 0 → usa lo zainetto dalla riga più vecchia fino a coprire gain; tax = (gain − usato) × rate
          gain < 0 → newLoss = −gain
govBond:  come other per il consumo; tax = gain × 12,5% (o taxRate); newLoss = −gain × 48,08%
unsupported: tax = null («stima non disponibile»)
```

- Le commissioni di vendita non entrano (F: 0 €; P-F2).
- Una perdita nuova entra nello zainetto **della sequenza** con l'anno della revisione, e le vendite successive della
  stessa revisione la possono usare (dalla riga più vecchia).
- Il campo «Tasse trattenute» del ledger resta il valore vero; la stima è un prefill (comportamento di `saleTax.ts`).

### 5.5 Le vendite (C + D + E minimi; D-RC6–D-RC9)

Per ogni classe con target e stato **sopra la banda** (`classBandState`), con il modo salvato:

- `excessOnly`: eccedenza da togliere `E_c = (x − (T + b/2))/100 × M` (esposizione, base costante, D-RB9);
- `trade`: fino al target, `E_c = (x − T)/100 × M`;
- `contributionsOnly`: nessuna vendita;
- con un PAC attivo e la classe che rientra con il piano (D-RB8, `reenter`): nessuna vendita.

**Quale strumento** (D-RC7). Candidati: gli strumenti `tradable` con quote che espongono la classe
(`exposurePerEuro[c] > 0`). Ordine di preferenza:
1. fuori dal modello (D-RB10), poi gli altri;
2. dentro ogni gruppo: in perdita; poi `other`/`govBond` con guadagno coperto dallo zainetto residuo; poi per **imposte
   per euro di esposizione tolta** crescenti (`taxPerEuro(asset, zainetto) / exposurePerEuro[c]`);
3. a parità, il più sopra il suo peso del modello.

Si vende dal primo candidato fino a coprire `E_c`; il secondo entra solo se il primo non basta (non ha abbastanza quote):
**al massimo 2 strumenti per classe**.

**Da esposizione a capitale** (D minimo): `capitale = E_c / exposurePerEuro[c][i]`; quote = `floor(capitale / prezzo)`
(per difetto: la classe resta appena sopra metà banda, mai sotto il bordo). Il calo che la vendita produce sulle altre
classi esposte dallo stesso strumento (un composito) è letto, non corretto: lo riequilibra la cascata.

**Ordine minimo** (D-RC8, chiude P2): sul **capitale dell'ordine** (quote × prezzo), perché è un costo per ordine. Un ordine
sotto il minimo non si fa; se era il primo strumento, la classe si legge «sotto l'ordine minimo» come oggi. Lo stato per
classe di RB1 continua a confrontare il minimo con l'eccedenza in esposizione (nessun cambiamento alla pagina).

### 5.6 Gli acquisti a cascata (C; D-RC10)

- **Cassa della revisione** `K` = liquidità in ingresso (D-RC11) + Σ ricavi delle vendite − Σ imposte stimate.
- **Scarto per strumento** rispetto ai pesi del modello (pesi di mercato, Σ 100): `s_i = w_i × B' − V_i`, con
  `B' = Σ valore negoziabile dopo le vendite + K` (gli strumenti fuori modello stanno nella base con peso 0: non ricevono mai
  nulla, D-RB10). Un gruppo compra solo il suo compratore e il suo `V` è la somma dei membri.
- **Cascata**: si ordinano gli strumenti per `s_i` decrescente; si riempie il primo fino al suo scarto, poi il secondo;
  **al massimo 2 strumenti**. Quote per difetto; ogni ordine sotto il minimo non si fa. Ciò che avanza (oltre i due
  scarti, o il resto delle quote intere) **resta sul conto** e la revisione lo dice («restano 210 € sul conto: vanno alla
  prossima revisione»).
- Un modello «tappa» o «da rivedere» (RB2) non blocca la revisione: la revisione mostra l'avviso di RB2 in testa.
- Senza portafoglio modello: la revisione non propone acquisti e dice «Salva un portafoglio modello in Strategia per gli
  acquisti a cascata».

### 5.7 L'ordine di esecuzione (E minimo; D-RC9)

Le righe della revisione sono **nell'ordine in cui eseguirle**: 1) vendite in perdita (alimentano lo zainetto); 2) vendite
in guadagno `other`/`govBond` (lo consumano); 3) vendite in guadagno `fund`; 4) acquisti. Le imposte stimate seguono la
stessa sequenza (§ 5.4). La testa della lista dice «Esegui in quest'ordine: lo zainetto vale solo per le vendite
successive.» quando c'è almeno una vendita in perdita o una che usa lo zainetto.

### 5.8 La revisione salvata e la registrazione (C; D-RC13)

- «Conferma la revisione» scrive un documento `rebalanceReviews/{id}` (owner, data, regola usata, liquidità, righe con
  strumento, verso, quote, prezzo, imposte stimate, zainetto usato, stato `todo | executed | skipped`, `transactionId`).
  Dopo la conferma le righe **non si ricalcolano**: sono gli ordini dati.
- «Registra» su una riga apre `TransactionDialog` con `prefill` (quote, prezzo di oggi, conto di regolamento, «Tasse
  trattenute» = stima della riga, nota «Revisione del 31/03/2027, 2 di 4»); salvata, la riga diventa `executed` con l'id
  (lo schema di A3 RP5). «Salta» la segna `skipped`. Una revisione si chiude quando nessuna riga è `todo`.
- Al massimo una revisione aperta per account; «Annulla la revisione» la toglie se nessuna riga è eseguita.
- Regola Firestore nuova (da pubblicare a mano) e una voce del registro dei backup. G costruirà lo storico su questo
  documento.

### 5.9 La cadenza (C; D-RC14)

- **La cadenza è una scelta della regola salvata**: `RebalanceRule.reviewEvery?: 'month' | 'quarter' | 'semester' |
  'year'`, assente = `quarter`. Si sceglie nel tile Regola di Strategia, sotto «Come ribilanci», con un
  `SegmentedPill size="sm"` «Revisione» (Mensile · Trimestrale · Semestrale · Annuale); entra nella bozza dei target come
  `band` e `method` (dot, «Annulla», «Salva i target»), letta solo da `resolveRebalanceRule`. Con «Solo versamenti» la
  revisione resta (gli acquisti a cascata), senza vendite.
- Periodi di calendario: la revisione è **dovuta** dall'ultimo giorno lavorativo del periodo (dicembre per l'anno; giugno e
  dicembre per il semestre; ogni fine mese per il mese; data italiana), finché non se ne conferma una con data in quel
  periodo o nei primi 15 giorni del successivo (7 per la cadenza mensile).
- Il verdetto di Bilanciamento: con una classe sopra la banda «… vendita alla revisione di fine giugno» (il mese della
  prossima scadenza); da dovuta, «Revisione di marzo da fare» con il link alla revisione. Nessuna notifica nuova; l'email
  mensile del mese di scadenza dice una riga «Revisione di marzo: da fare» (stessa regola).
- Cambiare cadenza non tocca una revisione aperta; la prossima scadenza si ricalcola dalla data di oggi.

## 6. Decisioni

Prese da Giorgio il 2026-12-20 («Ok»), D-RC14 cambiata su sua richiesta: la cadenza si sceglie.

| ID | Proposta | Alternative scartate e motivo |
|---|---|---|
| D-RC1 | **La revisione prende il posto di «Ribilancia» nel Piano di Bilanciamento**: Ribilancia · Versa · Preleva diventa Revisione · Versa · Preleva; il campo cifra diventa «Liquidità da investire» + data. | Una scheda nuova «Revisione»: un quarto posto per la stessa domanda «cosa faccio con i soldi?». Un'evoluzione di Ricalcola del modello: Ricalcola risponde «quali pesi?», non «quali ordini oggi?». Un dialog aperto dal verdetto: nasconde lo stato fra un trimestre e l'altro. |
| D-RC2 | **Tipo fiscale per strumento, proposto dal tipo e confermabile a mano** (`taxTreatment`, quattro voci, § 5.2). | Dedurlo solo dal tipo: un ETC salvato come `etf` è il caso reale. Un elenco ISIN di ETC curato: da mantenere, e il broker resta la fonte. |
| D-RC3 | **Zainetto per account inserito a mano** con righe anno + importo, scadenza calcolata (§ 5.3). | Zainetto per rapporto/broker: l'asset non sa il broker, servirebbe un campo nuovo ovunque; un solo broker per ora (seguito). Un totale senza scadenze: perde l'avviso di scadenza e l'ordine d'uso. |
| D-RC4 | **L'app non aggiorna lo zainetto da sola**: stima il consumo in sequenza e, dopo la registrazione, propone la cifra; il broker resta la fonte. | Aggiornarlo dal ledger: le vendite fuori registro e le commissioni ETF (P-F2) lo farebbero divergere in silenzio. |
| D-RC5 | **Una funzione di stima con zainetto** usata dalla revisione e dal prefill del ledger aperto dalla revisione (§ 5.4); l'ottimizzatore resta com'è fino a RB-D+E. | Rifare subito anche `taxPerEuroSoldOf`: tocca il solutore, fuori dal minimo e dalla scadenza di marzo. |
| D-RC6 | **Le vendite seguono il modo salvato**: «Taglia il sovrappeso» fino a metà banda, «Riporta al target» fino al target, «Solo versamenti» nessuna; mai una vendita per una classe sotto o in banda; nessuna vendita per chi rientra con il PAC (§ 5.5). | Vendere per finanziare i sottopeso anche con `trade`: è il Ribilancia di oggi, la regola decisa non lo vuole. |
| D-RC7 | **Scelta dello strumento da vendere**: prima i fuori modello, poi perdita → coperto dallo zainetto → meno imposte per euro di esposizione tolta; al massimo 2 strumenti per classe (§ 5.5). | Pro quota sugli strumenti della classe (lo script): più ordini e più imposte. Solo per imposte senza guardare il modello: venderebbe uno strumento del modello tenendo un fuori modello. |
| D-RC8 | **Ordine minimo sul capitale dell'ordine** (chiude P2); lo stato di RB1 resta sull'esposizione. | Sull'esposizione anche l'ordine: con uno strumento 2× si darebbero ordini da 500 €, contro lo scopo del minimo (le commissioni). |
| D-RC9 | **Ordine di esecuzione fiscale**: perdite → guadagni `other` → guadagni `fund` → acquisti, imposte calcolate in quella sequenza (§ 5.7). | Ordine per importo: una perdita eseguita dopo il guadagno non restituisce l'imposta già trattenuta. |
| D-RC10 | **Acquisti a cascata sugli strumenti più sotto i pesi del modello, al massimo 2**, quote per difetto, ordini sotto il minimo non fatti, l'avanzo resta sul conto (§ 5.6). | Cascata per classe e poi strumento: due livelli, e con il modello coerente (D-RB4, D-RB13) porta allo stesso posto. Avanzo pro quota su tutti (lo script): nove ordini piccoli. Avanzo al terzo strumento: ordini sotto il minimo. |
| D-RC11 | **Liquidità in ingresso proposta, mai riempita da sola**: «Usa» propone il saldo dei conti scelti meno una riserva (come il PAC, `computeUsableLiquidity`); la data è oggi, modificabile. | Leggere da sola il saldo dei conti: un conto con le spese del mese verrebbe investito. |
| D-RC12 | **Con un PAC attivo la revisione non compra**: propone solo le vendite (escluse le classi che rientrano con il piano) e dice che gli acquisti li fa la rata del PAC; a fine piano la revisione è completa. | Revisione bloccata con il PAC: una classe che non rientra resterebbe sopra senza un ordine. Revisione che compra anche: due motori di acquisto nello stesso mese. |
| D-RC13 | **«Conferma» salva la revisione** in `rebalanceReviews/{id}` e gli ordini non si ricalcolano; «Registra» come il PAC (§ 5.8). | Nessun documento, lista ricalcolata a ogni apertura: dopo la prima vendita registrata la lista cambia sotto le mani. Un campo nel documento dei target: niente regola nuova, ma G vuole lo storico. |
| D-RC14 | **Cadenza parametrizzabile nella regola salvata** (mensile · trimestrale · semestrale · annuale, default trimestrale), periodi di calendario, detta dal verdetto e da una riga dell'email; nessuna notifica (§ 5.9). Giorgio, 2026-12-20. | Solo trimestrale: Giorgio vuole poter passare a mese o anno senza una nuova spec. Ogni N giorni dall'ultima revisione: la scadenza scivolerebbe a ogni ritardo e non coinciderebbe con le fine mese delle simulazioni. Notifica push: l'app non ne ha. |

## 7. Punti aperti

- **P-F1** Ordine d'uso dello zainetto «dalla più vecchia» (Circ. 165/E 1998 § 3.3.5 non letta): conferma alla fonte o dal
  broker. Se cambia, cambia solo il consumo in § 5.4.
- **P-F2** Commissioni ETF come minusvalenza: confermare sulla posizione fiscale del broker; per ora ignorate.
- **P-F3** Come il broker classifica l'ETC sull'oro e gli ETF a leva/strategia: conferma di D-RC2 sui casi reali, fuori dal
  repo (Library).
- **P-F4** `taxRate` dell'ETF misto: a mano, come oggi (consiglio della ricerca).
- **P-F6** (RC1) Guadagno su `govBond` e zainetto: l'impl. lo consuma 1:1 come un `other` (§ 5.4 dice solo «come other per il consumo»); confermare dal broker.
- **P-F5** Rilettura a gennaio 2027: legge di bilancio in GU, correttivo dei testi unici, numerazione definitiva.
- **P-C1 Schizzi** della revisione (Piano a 1440 e 390, dialog zainetto, campo Tassazione, verdetto con la cadenza),
  oggi / proposta, prima dell'ATE. Fatti il 2026-12-20 sul render vero (portafoglio inventato sugli emulatori, ritoccato
  nel DOM), sorgente in Library `ribilanciamento-2027/schizzi-c/`; approvati da Giorgio lo stesso giorno («Ok»).
- **P-C2 Più broker**: se un giorno servono, lo zainetto diventa per conto di regolamento (seguito).
- I punti P-F1–P-F3 si possono chiudere con il browser del Mac (fonti primarie) o con la posizione fiscale del broker.

## 8. Criteri di accettazione (cifre inventate, calcolate a mano)

1. **Vendita a metà banda.** Materie prime target 10%, banda 5/25 → ±2,5; x = 13% su M = 120.000 €; modo «Taglia il
   sovrappeso». E = (13 − 11,25)/100 × 120.000 = **2.100 €**. Strumento G (ETC 1×, 50 €): 2.100/50 = **42 quote**, 2.100 €.
2. **Da esposizione a capitale.** Stessa eccedenza su uno strumento 2× a 50 €: capitale 2.100/2 = 1.050 € → 21 quote,
   **1.050 €** (sopra il minimo di 1.000 €). Con eccedenza 1.900 €: 950 € → 19 quote, **sotto il minimo: nessun ordine**.
3. **ETC con zainetto.** G (`other`), costo con oneri 40 €, 42 quote a 50 €: guadagno 420 €; zainetto una riga 2023 da
   300 € (scade 31/12/2027) → coperti 300, imponibile 120, **imposte 31,20 €**, zainetto residuo 0.
4. **ETF con lo stesso zainetto.** Stesso guadagno 420 € su un `fund`: **imposte 109,20 €**, zainetto intatto (300 €).
5. **Ordine fiscale.** Revisione con una vendita `fund` in perdita di 200 € e la vendita di G del punto 3: prima la perdita
   (nuova riga 2027 da 200 €, scade 31/12/2031), poi G usa 300 € (2023) e 120 € (2027): **imposte 0 €**, zainetto residuo
   **80 €** (riga 2027). Invertito l'ordine, G pagherebbe 31,20 € e la perdita resterebbe intera: la lista mette la perdita
   per prima.
6. **Titolo di Stato in perdita.** Perdita 1.000 € su un `govBond` → riga di zainetto **480,80 €**.
7. **Scelta dello strumento.** Classe sopra con due candidati: ETF in guadagno (25% del prezzo, aliquota 26% → 0,065 € per
   euro) e ETC in guadagno coperto dallo zainetto (0 €): si vende l'**ETC**. Con un fuori modello nella classe, il **fuori
   modello** prima di entrambi.
8. **Cascata.** K = 3.000 €; scarti: X 1.800 € (100 €/quota), Y 1.500 € (70 €), Z 400 €. X: 18 quote, 1.800 €; Y:
   1.200 € → 17 quote, **1.190 €**; Z niente (massimo 2). Sul conto **restano 10 €**. Con minimo 1.000 €: Y è sopra, ok.
9. **Nessuna vendita con «Solo versamenti»**, anche con una classe sopra la banda; nessuna vendita per una classe che
   rientra con il PAC (D-RB8).
10. **Righe fisse dopo la conferma.** Registrata la vendita di G, le quote degli acquisti non cambiano anche se i prezzi
    cambiano; la riga di G è `executed` con il suo `transactionId`.
11. **Zainetto scaduto.** Una riga 2022 non conta in una revisione con data 2027 (2022 + 4 = 2026 < 2027) e si legge
    «scaduta».
12. **Cadenza.** Trimestrale: il 10 maggio con Obbligazioni sopra la banda: «vendita alla revisione di fine giugno». Il 31 marzo senza
    revisione confermata: «Revisione di marzo da fare»; il 16 aprile, senza, la dovuta passa a giugno. Annuale: il 10 maggio «vendita alla revisione di fine dicembre». Mensile: il 31 gennaio dovuta; l'8 febbraio, senza, passa a fine febbraio.

## 9. Piano di implementazione (ATE)

Scritta il 2026-12-20 su main `aaaf876`, dopo le decisioni e gli schizzi (P-C1). Tre task in fila: **RC1** fisco →
**RC2** motore → **RC3** interfaccia. Le cifre dei test sono quelle del § 8, inventate e tonde. Il portafoglio degli schizzi
(seed di prova `rc@example.com`, fuori dal repo) è il punto di partenza dei test d'insieme di RC2 e della fixture e2e di RC3:
sei strumenti per 120.000 €, target 70 · 20 · 20 · 10 · 10, «Taglia il sovrappeso», minimo 1.000 €, 3.000 € sul conto,
zainetto 300 € del 2023.

### 9.1 RC1 — tipo fiscale, zainetto, stima (E minimo; D-RC2–D-RC5)

**Tipo fiscale** (`types/assets.ts`, `lib/utils/taxTreatment.ts` nuovo)
- `TaxTreatment = 'fund' | 'other' | 'govBond' | 'unsupported'`; `Asset.taxTreatment?: TaxTreatment` (assente = proposto).
- `proposeTaxTreatment(asset)` (§ 5.2) e `resolveTaxTreatment(asset)` → `{ treatment, confirmed }` (`confirmed = false`
  quando viene dalla proposta). Solo i tipi del registro (`LEDGER_ASSET_TYPES`, `types/assetTransactions.ts`) ne hanno uno; gli altri `null`.
- Scrittura come `currencyHedge` (AL6): `assetService` (create/update, `removeUndefinedDeep`), lo schema zod e il form di
  `AssetDialog.tsx`: sotto «Aliquota fiscale» un `SegmentedPill size="sm"` «Tassazione» con le quattro voci e la riga
  «Proposto dal tipo «ETF»» finché il campo è assente, «Scelta da te · il tipo proponeva …» quando è salvato (schizzo).
  Nessuna regola Firestore (l'asset è dell'utente).

**Zainetto** (`types/assets.ts` `AssetAllocationSettings`, `lib/utils/taxLosses.ts` nuovo)
- `taxLosses?: { rows: { id: string; year: number; amountEur: number }[]; asOf: string }` nel documento
  `assetAllocationTargets/{uid}` (§ 5.3). `parseTaxLosses` (righe con anno 2000–2100 e importo > 0; il resto scartato),
  `liveTaxLosses(losses, onDate)` (toglie le scadute, ordina per anno), `taxLossExpiry(year)` = 31/12 di year + 4,
  `expiringThisYear`.
- Le cinque sedi (`doc/guide/impostazioni.md` § the FIVE places), come `rebalanceRule`: tipo, `getSettings`, i due rami di
  `setSettings` (il ramo replace tiene il valore salvato quando la chiave manca), `STORED_SETTINGS` e `WRITTEN_KEYS`;
  «Salva» di Impostazioni lo porta da un documento riletto e non lo tocca. Lo scrive solo il dialog dello zainetto, con
  un `setSettings` a chiave sola.
- `components/allocation/TaxLossesDialog.tsx` (`ResponsiveModal`, schizzo): «Posizione fiscale al» (`DateField`), righe anno ·
  residuo · scadenza calcolata · «Togli», «Aggiungi una riga», totale, «Salva lo zainetto». Demo: in sola lettura.

**Stima** (`lib/utils/saleTax.ts`)
- `estimateSaleTaxWithLosses(input)` (§ 5.4) → `{ taxEur: number | null, gainEur, lossesUsed, newLoss }`, pura, senza
  arrotondare il consumo (i centesimi solo nell'uscita `taxEur`). `estimateSaleTax` resta per i lettori di oggi (email,
  `periodSales`, Piano) e diventa il caso `fund` senza zainetto.
- `applySaleToLosses(losses, result, saleYear)` → lo zainetto della sequenza dopo la vendita (riga nuova con l'anno della
  vendita, residui scalati dalla più vecchia).
- `TransactionDialog`: `prefill.withheldTaxEur?` (quando c'è, il campo «Tasse trattenute» parte da quella cifra invece della
  stima semplice; il resto della logica di `prefillWithheldTax` non cambia).

**Testi** (M7): `TaxCalculatorModal.tsx:326` diventa «Questa vendita ne genererebbe una di X €: compensa plusvalenze di ETC,
azioni e obbligazioni nei quattro anni successivi, non i guadagni degli ETF.»

**Test** — Vitest: `taxTreatment.test.ts` (proposte per tipo, `taxRate` 12,5 → `govBond`, conferma), `taxLosses.test.ts`
(scadenze, criterio 11, parse), `saleTax.test.ts` (criteri 3, 4, 6, uso dalla più vecchia, `unsupported` → `null`),
`settingsRoundTrip` / `STORED_SETTINGS` con `taxLosses`. E2E nel cloud: il dialog dello strumento salva e rilegge
«Tassazione»; lo zainetto si salva e si rilegge.

### 9.2 RC2 — il motore della revisione (C + D + E minimi; D-RC6–D-RC12, D-RC14)

Un modulo puro `lib/utils/rebalanceReview.ts`, senza Firebase, con le dipendenze iniettate come `PlanDeps` del PAC
(`valueOf`, `priceOf`).

```ts
interface ReviewInput {
  date: string;                    // ISO, data italiana
  cashInEur: number;               // liquidità in ingresso (D-RC11)
  rule: RebalanceRule;             // salvata (mai la prova di sessione)
  targets: AssetAllocationTargets; // effettivi
  assets: Asset[];                 // tradable, partizionati come Bilanciamento
  model: ModelPortfolio | null;
  losses: TaxLossRow[];            // vivi alla data
  activePlan: { reentries: BandReentry[] } | null;  // D-RB8, D-RC12
  deps: PlanDeps;
}
interface ReviewOrder {
  seq: number; side: 'sell' | 'buy'; assetId: string; quantity: number; priceEur: number; amountEur: number;
  treatment?: TaxTreatment; treatmentConfirmed?: boolean;
  tax?: { taxEur: number | null; gainEur: number; lossesUsedEur: number; newLossEur: number };
  reason: { kind: 'sellToHalfBand' | 'sellToTarget' | 'cascade'; assetClass?: AssetClass; fromPct: number; toPct: number; modelPct?: number };
}
interface ReviewResult {
  orders: ReviewOrder[];           // nell'ordine di esecuzione (§ 5.7)
  skipped: { assetClass: AssetClass; why: 'belowMinimum' | 'reenter' | 'contributionsOnly' | 'noCandidate' }[];
  cashLeftEur: number; taxEur: number; lossesAfter: TaxLossRow[];
  warnings: ('unconfirmedTreatment' | 'modelStage' | 'modelIncoherent' | 'noModel' | 'expiringLosses')[];
}
export function buildRebalanceReview(input: ReviewInput): ReviewResult;
```

- **Vendite** (§ 5.5): `classBandState` e `buildClassBandRows` di RB1 per gli stati; l'eccedenza per modo; i candidati e
  il loro ordine (`rankSaleCandidates`: fuori modello → perdita → coperto dallo zainetto residuo → imposte per euro di
  esposizione tolta → più sopra il peso del modello); `exposurePerEuro` per il capitale; quote per difetto; il minimo sul
  capitale (D-RC8); al più 2 strumenti per classe. Le imposte si stimano con lo zainetto **della sequenza**, dopo aver
  messo le vendite nell'ordine fiscale (§ 5.7): perdite, `other`/`govBond` in guadagno, `fund` in guadagno.
- **Cascata** (§ 5.6, D-RC10): `K` = ingresso + ricavi − imposte; scarti per posizione del modello (gruppo = membri sommati,
  compra il compratore, come `resolvePositionStates`) sulla base dopo le vendite + `K`; i due più grandi; quote per
  difetto; ordini sotto il minimo saltati. Senza modello nessun acquisto (`noModel`). Con un PAC attivo nessun acquisto
  (D-RC12): `K` resta come `cashLeftEur` e la frase lo dice.
- **Cadenza** (§ 5.9, D-RC14): `RebalanceRule.reviewEvery?` in `parseRebalanceRule` (assente o non valido = `quarter`,
  `normalizeRebalanceRule`, `rebalanceRulesEqual`, la bozza dei target) e in `lib/utils/reviewCalendar.ts` nuovo:
  `reviewPeriodOf(date, every)`, `reviewDueDate(period)` (ultimo giorno lavorativo italiano: sabato e domenica e le feste
  nazionali, con `dateHelpers`), `reviewStatus(today, every, lastConfirmedDate)` → `{ state: 'notDue' | 'due',
  period, dueDate, nextDueDate }` (15 giorni di grazia, 7 per la cadenza mensile).
- **Parole** (`lib/utils/reviewNarrative.ts` nuovo): la lettura in testa (schizzo), la riga di ogni ordine, «Esegui in
  quest'ordine», «Restano X € sul conto», gli avvisi; il verdetto di Bilanciamento cambia in `stateHeadline` (RB1):
  «… vendita alla revisione di fine {mese}» e «Revisione di {mese} da fare: …» quando `reviewStatus` è `due`.

**Fatto il 2026-12-20** (RC2, `doc/guide/allocazione.md` § RC2). Scostamenti dall'interfaccia scritta sopra, tutti
compatibili con le decisioni: l'ingresso porta `allocation` (il `compareAllocations` della pagina, la base `M` del
verdetto) al posto di `targets`; `deps.costOf` dà il costo per unità (assente = PMC in euro); `skipped` ha anche
`coveredByOtherSale` (un composito già venduto per un'altra classe) e il risultato dice `noBuys` (`noModel` ·
`activePlan`), le cifre della cassa e lo zainetto usato; gli avvisi anche `unknownTax`. `reviewStatus` restituisce
`{ state, period, dueDate }`; una revisione confermata nei giorni di grazia vale per il periodo passato, e chiude il suo
periodo e quelli prima. `reviewEvery` si scrive solo quando non è il trimestre.

**Test** — Vitest `rebalanceReview.test.ts`: criteri 1, 2, 5, 7, 8, 9 a mano; il portafoglio degli schizzi per intero
(una vendita di 42 ORO, 31,20 €, CRY 155 quote e TRD 29 quote, restano 33,80 €: i conti nel commento); `trade` fino al
target; `contributionsOnly` solo acquisti; con PAC solo vendite; un composito venduto che abbassa due classi; nessun
modello; un gruppo; invarianza rispetto all'ordine degli asset in ingresso. `reviewCalendar.test.ts`: criterio 12 con le
quattro cadenze, Pasquetta e un 31 che cade di domenica.

### 9.3 RC3 — la revisione nella pagina, salvata e registrata (C; D-RC1, D-RC11, D-RC13, D-RC14)

**Dato** (`types/rebalanceReview.ts`, `lib/services/rebalanceReviewService.ts` nuovi)
- `rebalanceReviews/{id}`: `userId` (owner), `date`, `createdAt`, `rule` (copia), `cashInEur`, `cashAssetId`, `losses`
  (copia di quelle usate), `orders[]` (come `ReviewOrder` + `status: 'todo' | 'executed' | 'skipped'`, `transactionId?`,
  `executedAt?`), `status: 'open' | 'closed'`, `closedAt?`. Al più una `open` per account (controllo prima della
  creazione, come `createDraftPlan`).
- Servizio: `getOpenReview`, `getLastConfirmedReviewDate`, `confirmReview` (crea), `setReviewOrder` (in `runTransaction`:
  rilegge, cambia una riga, chiude quando nessuna è `todo`), `skipRemaining`, `deleteReview` (solo senza righe
  `executed`).
- `firestore.rules`: blocco `rebalanceReviews/{id}` con la forma di `accumulationPlans` (`canAccess`, `userId`
  immutabile). **Da pubblicare a mano.** Suite `npm run test:rules`: proprietario sì, altro account no, `userId` immutabile.
- Registro dei backup (`scripts/lib/backup/registry.ts`): `rebalanceReviews`, `userField`. `backupRegistry.test.ts` lo
  richiede da solo.
- `scripts/mirrorProdAccount.mts` (`mirror:seed`/`mirror:remove`) e le liste `USER_COLLECTIONS` dei seed: la collezione
  nelle loro liste.

**Superfici**
- `PianoTile.tsx`: la prima voce si chiama «Revisione» (`PlanMode` resta `'rebalance'` come identificatore); con una
  revisione aperta mostra quella (righe fisse, «Registra», «Salta», «Salta gli ordini rimasti»); senza, la proposta di
  `buildRebalanceReview` con «Liquidità da investire» (campo cifra di oggi, la pagina lo tiene), «Data» (`DateField`,
  default oggi), la riga del conto (`select` dei conti `cash`, default il conto di regolamento più usato dagli strumenti
  del modello, `pickDefaultCashAccount`) con «Usa», la riga dello zainetto con «Modifica» (`TaxLossesDialog`), gli
  ordini numerati e «Conferma la revisione» (l'unico bottone pieno di Bilanciamento). Il Piano si apre su Revisione quando
  `reviewStatus` è `due` o c'è una revisione aperta, altrimenti come oggi (D-RB11).
- «Registra»: `TransactionDialog` con `prefill` (verso, quote, conto, nota «Revisione del 31/03/2027, 2 di 3»,
  `withheldTaxEur` della riga per le vendite); `onCreated` scrive la riga `executed` (schema di `buildRegisteredLinePatch`).
  Dopo l'ultima vendita registrata, la riga dello zainetto propone «Aggiorna» con la cifra stimata.
- Verdetto (`allocazioneNarrative.ts`) e striscia del telefono: la scadenza e lo stato `due` (RC2).
- `RegolaTile.tsx`: la riga «Ogni quanto rivedi» (schizzo), nella bozza dei target.
- Email mensile (`monthlyEmailService`): nel mese di scadenza, senza revisione confermata, la riga «Revisione di {mese}: da
  fare» (blocco dati e prompt).
- Ribilancia di oggi (`buildRebalancePlan` nel Piano) esce dal Piano; il motore resta per Effetto dei target (AR6).

**Test** — Vitest: `rebalanceReviewService` sulle funzioni pure di patch, `allocazioneNarrative` (verdetto con scadenza e
dovuta), `rebalanceRule` (`reviewEvery`), email. Rules: `test:rules`. E2E nel cloud (`e2e/allocation.revisione.spec.ts`,
fixture dal seed degli schizzi in `scripts/seedRevisioneE2E.mts`): la proposta mostra 42 ORO, 155 CRY, 29 TRD; «Conferma»;
«Registra» la vendita compila quote e tasse 31,20; la riga diventa eseguita; ricaricata la pagina gli acquisti non
cambiano; «Ogni quanto rivedi» si salva e il verdetto dice la scadenza nuova. `allocation.mobile.spec.ts`: la riga
«Ordini» aperta mostra la revisione.

### 9.4 Interfaccia, accessibilità e misure

- Gli ordini sono una lista numerata (`<ol>`), con il numero letto; «Registra» e «Salta» hanno il nome dello strumento
  nell'etichetta accessibile. Nessun movimento nuovo oltre a `useAddedRows`/`useArmedDelete` dove già ci sono.
- **Sul Mac** (non nel cloud): `perf:build` + `perf:budget` per `/dashboard/allocation` e `/dashboard/assets` (dialog);
  `mobile:census` + `mobile:budget` per `allocazione`; giudizio visivo 1440/390 in Lime Frost e Graphite; la prima
  revisione vera a fine marzo con il broker davanti (P-F1–P-F3).

### 9.5 Piano

| Task | Cosa | Decisioni | Dipende da | Modello |
|---|---|---|---|---|
| **RC1** fisco | tipo fiscale, zainetto e dialog, stima con zainetto, testi (§ 9.1) | D-RC2–D-RC5 | — | Sonnet 5.5 |
| **RC2** motore | `buildRebalanceReview`, cadenza e calendario, parole (§ 9.2) | D-RC6–D-RC12, D-RC14 | RC1 (stima, tipo) | Opus 5.5 |
| **RC3** interfaccia | Revisione nel Piano, conferma, registrazione, regola, verdetto, email, regole Firestore (§ 9.3) | D-RC1, D-RC11, D-RC13, D-RC14 | RC2 | Opus 5.5 |

Ordine RC1 → RC2 → RC3 nello stesso mese di gennaio, poi un solo giro sul Mac e la pubblicazione della regola
`rebalanceReviews` prima di fine marzo. Nessun altro thread su Allocazione o Patrimonio › dialog dello strumento in
parallelo.
