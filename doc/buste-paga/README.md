# Buste paga: caricare il cedolino, verificarlo e prevedere il conguaglio

> **Per chi implementa (agente).** Questo dossier è la specifica tecnica vincolante (ATE) della feature «Buste paga».
> Le decisioni (§ 3) sono **prese**: non riaprirle, non aggiungere funzionalità non scritte qui. Dove il dossier e il
> codice sembrano in contrasto, fermati e chiedi al proprietario. Ogni step del § 13 è una sessione di Claude Code (Sonnet
> 5.5), un branch, una PR in bozza.
>
> Base di codice letta: `main` `e6466c0` (08/12/2026). Se `main` è avanzato, verifica che i simboli citati esistano ancora.
> Lingua: conversazione in italiano; codice, identificatori e commenti in inglese; testo UI in italiano (doc/guide/convenzioni.md).
>
> **Fonti di questo dossier.** L'AFU di Giorgio (`AFU-buste-paga.md`, v1.0, 08/12/2026) e le fixture reali anonimizzate
> sono nella Library del progetto, `buste-paga/fixture-reali-NON-COMMITTARE/feature_buste_paga.zip`. **Il repository è
> pubblico**: qui l'AFU è riassunta con le cifre reali sostituite da cifre inventate (D-BP15), e le fixture reali non
> entrano mai nel repository (D-BP0, WORKFLOW.md regola 7).
>
> **Stato delle decisioni**: D-BP0…D-BP7 prese da Giorgio l'08/12/2026 («confermo tutte le scelte»); D-BP29…D-BP39 (§ 16)
> il 09/12/2026; D-BU1…D-BU12 (§ 17, revisione UX/UI) il 10/12/2026; D-PA1…D-PA6 (§ 18, piano azionario) il 10/12/2026; D-BP44…D-BP51 (§ 20, «Chiudi anno») il 13/12/2026; D-BP57…D-BP61 (§ 20, punti della CU) il 13/12/2026; D-BP62…D-BP75 (§ 21, cedolino di dicembre ed entrata in Cashflow) il 18/12/2026. D-BP8…D-BP16 sono
> scelte di dettaglio scritte in questa ATE: valgono salvo obiezione di Giorgio sulla PR della specifica.

---

## 0. Letture obbligatorie prima di scrivere codice

1. `WORKFLOW.md` § 1 (regole di sessione; per i thread cloud la regola 6) e la regola 7 (cifre inventate e tonde).
2. `doc/guide/convenzioni.md`, stub di: *Dialog*, *Settings — the FIVE places* (qui **non** si toccano le impostazioni: vedi D-BP7),
   *Server Layer*.
3. `doc/guide/shell.md` (navigazione, `navGroups`, la vista Essenziale), `doc/guide/stati.md`, `doc/guide/dialog.md`.
4. `doc/sicurezza/S3-regole.md` (suite `npm run test:rules`) e `doc/backup/README.md` § 4 (il registro delle collezioni).
5. `doc/guide/velocita.md` (budget per pagina: la pagina nuova ha la sua voce).
6. `DESIGN.md`: The Tile Rule, The Absence-Has-Three-Names Rule, The Modal-Is-A-Tile Rule, The Comma Rule, The
   Adjust-Where-You-Look Rule.

---

## 1. AFU in sintesi

### 1.1 Obiettivo

Oggi i cedolini sono PDF scaricati ogni mese. Leggerli richiede competenza fiscale e il confronto fra mesi è manuale.
L'analisi fatta a mano nel 2026 ha mostrato tre cose: il netto cambia per cause poco visibili (detrazioni calcolate su una
stima del reddito annuo, eventi una tantum come un piano azionario, contributi che partono a metà anno); il conguaglio di
dicembre si prevede con buona precisione; l'aliquota marginale effettiva tra 32.000 e 40.000 € è molto più alta di quella
percepita.

La feature:

1. carica il PDF del cedolino ed estrae tutti i dati, voce per voce, **senza servizi esterni**;
2. verifica i dati con le quadrature prima del salvataggio;
3. mostra lo storico (contributi, IRPEF, addizionali, netto, straordinari, benefit fuori busta, cumulati dell'anno);
4. prevede la chiusura dell'anno fiscale: reddito reale, reddito «visto» dal sistema paghe, conguaglio di dicembre,
   addizionali dell'anno dopo, aliquota marginale effettiva.

### 1.2 Perimetro

**In v1**: caricamento PDF; riconoscimento del template del datore ed estrazione deterministica (solo template Intesa
Sanpaolo); inserimento manuale come riserva, con lo stesso modello; revisione, quadrature, salvataggio di dati e PDF;
normalizzazione delle voci (codice → categoria); dashboard storica; motore fiscale per anno e previsioni; rielaborazione
quando il parser cambia versione.

**Fuori v1** (roadmap, § 14): netto → Cashflow; contributi e TFR → Previdenza; RAL → `FamilyMember.grossAnnualIncome`;
simulatore «e se»; piano azionario → registro operazioni; Sell to Cover e 730 → entrate; Certificazione Unica e 730;
template di altri datori; estrazione via LLM (**esclusa per scelta**, AFU D1).

### 1.3 Decisioni dell'AFU (chiuse)

| ID | Decisione |
| --- | --- |
| D1 | Estrazione **solo con parser a template**, uno per datore/layout. Nessuna chiamata a LLM o servizi esterni. |
| D2 | Il **PDF originale si conserva**, collegato ai dati estratti. |
| D3 | Si salvano **tutte le voci**, con codice originale e categoria normalizzata. |
| D4 | Scope v1 = storico/dashboard + motore fiscale/previsioni. Le integrazioni vengono dopo. |
| D5 | Un datore non supportato si gestisce con l'**inserimento manuale guidato**. Nessun parser euristico generico. |

### 1.4 Glossario

| Termine | Significato |
| --- | --- |
| Competenze | Importi a favore del dipendente (stipendio, ulteriore detrazione pagata, straordinari pagati…) |
| Trattenute | Importi sottratti (contributi, imposte su piani azionari, fondi…) |
| Figurativo | Importo solo informativo, né pagato né trattenuto (progressivi esenti, premi polizza, straordinari in banca ore, valore imponibile di azioni) |
| M / A / C | Righe del cedolino: Mensile, Annuale (progressivo da inizio anno), Conguaglio |
| Imponibile IRPEF | Base imponibile del mese: competenze imponibili − contributi deducibili + figurativi imponibili |
| Ulteriore detrazione | L. 207/2024 art. 1 c. 6 (reddito 20.000–40.000 €). Nel cedolino Intesa è pagata come **competenza** (codice `/4W7`), non sottratta in «Tot. Detr.» |
| Incapienza | Trattenute > competenze: netto a pagare 0 e la differenza in `NETTO INC. MC`, addebitata sul conto |
| Reddito implicito | Reddito annuo che il sistema paghe sta usando per le detrazioni, ricavato invertendo le formule (§ 9.3) |
| Conguaglio | Ricalcolo annuale di imposta e detrazioni, di solito a dicembre |

### 1.5 Casi d'uso

| # | Chi | Fa | Ottiene |
| --- | --- | --- | --- |
| CU1 | Dipendente Intesa | Carica il PDF del mese | Dati estratti, quadrature verdi, revisione, salvataggio |
| CU2 | Dipendente Intesa | Carica nove PDF insieme | Una revisione per file, in ordine di periodo; duplicati fermati |
| CU3 | Dipendente di un altro datore | Carica il PDF | «Template non supportato», inserimento manuale dei campi minimi, PDF salvato |
| CU4 | Chiunque | Corregge un campo in revisione | Il campo resta «corretto a mano» e una rielaborazione non lo sovrascrive senza conferma |
| CU5 | Chiunque | Apre «Anno fiscale» a novembre | Reddito proiettato, reddito implicito, saldo atteso a dicembre e sue cause, addizionali dell'anno dopo |
| CU6 | Chiunque | Il parser passa a una versione nuova | «Rielabora»: differenze vecchio/nuovo prima di sovrascrivere |
| CU7 | Chiunque | Cancella un cedolino | Spariscono PDF, dati e voci; i derivati si ricalcolano |

### 1.6 Flusso utente

1. **Caricamento**: pagina «Buste paga» → «Carica cedolino» → uno o più PDF.
2. **Riconoscimento** per file: template, periodo, duplicati (stesso datore e periodo, oppure stesso hash).
3. **Estrazione** secondo il template (§ 6).
4. **Revisione**: PDF affiancato, campi modificabili, esito delle quadrature (OK / avviso / errore).
5. **Conferma**: salvataggio di dati, PDF, versione del parser, esito dei controlli; i derivati si ricalcolano.
6. **Template non riconosciuto**: messaggio, inserimento manuale (campi minimi § 6.6), PDF comunque salvato.

### 1.7 Requisiti

Gli ID RF/RNF sono quelli dell'AFU; dove questa ATE li precisa, vale la precisazione indicata.

| ID | Requisito | Dove |
| --- | --- | --- |
| RF-01 | PDF testuali; colonne figurativo/trattenute/competenze distinte **solo** dalla posizione orizzontale | § 6.3, D-BP3 |
| RF-02 | Numeri italiani (`2.500,00`, `-100,00`) | § 6.2 |
| RF-03 | Ogni campo conserva la sorgente (sezione/riga/colonna e riquadro) | § 5, § 6 |
| RF-04 | Riconoscimento del template per impronta | § 6.4 |
| RF-05 | Mappatura codici per datore, modificabile; codici nuovi in «Da classificare» | § 8 |
| RF-06 | Categorie normalizzate | § 8.1 |
| RF-07 | Flag una tantum per voce, default dalla categoria | § 8.1 |
| RF-08 | Parametri fiscali per anno, correggibili senza toccare il codice | § 9.1, D-BP7 |
| RF-09 | Residenza al 1° gennaio di ogni anno con aliquote delle addizionali | § 9.7, D-BP7 |
| RF-10 | Reddito annuo stimato = progressivo + mesi restanti × ordinario + tredicesima | § 9.4, D-BP4 |
| RF-11 | Proiezione aggiornata a ogni cedolino, con storico | § 9.4, D-BP9 |
| RF-12 | Reddito implicito dalle detrazioni | § 9.3 |
| RF-13 | Grafico reddito implicito contro proiezione, soglie 28/32/35/40k, messaggio sovra/sottostima | § 11.4 |
| RF-14 | Stima del conguaglio di dicembre e del netto di dicembre | § 9.5 |
| RF-15 | Scomposizione del conguaglio per causa | § 9.6 |
| RF-16 | A dicembre: stima contro reale | § 9.5 |
| RF-17 | Addizionali dell'anno dopo e piano delle rate | § 9.7 |
| RF-18 | «Su 100 € lordi in più te ne restano X» | § 9.8 |
| RF-19 | Grafico dell'aliquota marginale effettiva 20–50k | § 11.4 |
| RF-20…27 | Dashboard storica: esploso, cascata, cumulati, cuneo, benefit, straordinari, andamento, avvisi | § 11.3 |
| RNF-01 | Accesso solo al proprietario | § 10.3, D-BP6 |
| RNF-02 | Nessun dato verso servizi esterni | D-BP1 |
| RNF-03 | IBAN mascherato | D-BP6: si salvano solo le ultime 4 cifre |
| RNF-04 | Cancellazione completa | § 10.4 |
| RNF-05 | Audit: versione parser, hash, quadrature, campi corretti a mano | § 5 |

---

## 2. Che cosa c'è già nel fork (letto il 08/12/2026)

- **Nessun Firebase Storage**: solo Firestore. Regole per utente con `isAllowedUser()`, `isOwner(uid)`, `canAccess(ownerUid)`
  (`firestore.rules`); ogni collezione nuova passa da lì. Suite `npm run test:rules` (`vitest.rules.config.ts`).
- **Backup F03**: `scripts/lib/backup/registry.ts` elenca ogni collezione; `__tests__/backupRegistry.test.ts` fallisce se
  una collezione nominata nelle regole o nel codice manca. Il serializzatore conserva i `Bytes`.
- **`pdfjs-dist` 6** è in devDependencies (`scripts/exposureRefresh.mts` lo usa in Node con la build `legacy`). Prova del
  08/12 sulle fixture reali: ogni parola esce come item con `transform[4]` (x), `transform[5]` (y), `width`; gli importi
  sono **allineati a destra** sul bordo destro dell'intestazione della loro colonna (scarto 0–5 pt), e il carattere è a
  passo fisso (4,8 pt per carattere: Courier 8 pt).
- **`FamilyMember`** (`types/assets.ts`): `id`, `name`, `grossAnnualIncome` (RAL), dati di adesione al fondo. Nessun
  campo di residenza.
- **Previdenza**: `pensionContributions` con `source: 'tfr' | 'voluntary' | 'employer'`, `amount`, `date`, `taxYear`
  (`types/pension.ts`). Il fondo è un `Asset` di tipo `pensionFund` con `pensionFundDetails.familyMemberId`.
- **Cashflow**: `laborIncomeCategoryIds` (categorie di reddito da lavoro), `Expense.personalMemberId` (Divisione).
- **Navigazione**: `lib/constants/navigation.ts` (`navGroups`, gruppo «Entrate e spese»); aree della vista
  `lib/constants/viewAreas.ts` (`VIEW_AREA_IDS`, Essenziale/Completa).
- **Modelli di formato**: `doc/pac-ate.md`, `doc/weight-optimizer-ate.md`, `doc/cancellazione-strumenti/README.md`.

---

## 3. Decisioni

### 3.1 Prese da Giorgio l'08/12/2026 (punti aperti dell'AFU § 12)

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP0 | **Fixture sintetiche nel repository, reali solo fuori.** Nel repo: uno scheletro del layout Intesa (etichette e posizioni, **nessun importo né dato della testata**), scenari con cifre inventate e tonde, i PDF sintetici generati da quegli scenari (pdf-lib, Courier 8 pt, stesse coordinate) e i JSON attesi. I PDF reali anonimizzati stanno nella Library e, sul Mac, in `.private/fixture_buste_paga/` (ignorata da git); una suite Vitest li legge solo se la cartella esiste. | Committare le fixture anonimizzate con una deroga alla regola 7; rendere privato il repository | Il fork è **pubblico** (`gh api repos/Ciocc128/net-worth-tracker` → `visibility: public`) e un fork di un repo pubblico non si rende privato. Le fixture anonime conservano stipendio mese per mese, datore, qualifica e data di assunzione: insieme identificano la persona. Escludere un percorso dal deploy Vercel non serve: il problema è la visibilità su GitHub. |
| D-BP1 | **Parsing nel browser con `pdfjs-dist`** (build `legacy` in Node per i test). Il PDF non lascia il dispositivo finché non si conferma. | Route server su Vercel; altre librerie (pdf2json, unpdf) | Nessun costo di funzione, nessun transito di dati sensibili dal server, stesso codice nei test. La libreria è già nel progetto. |
| D-BP2 | **Due strati e un registro statico.** `extractPdfText(bytes)` è l'unico modulo che importa pdfjs; ogni template è un modulo puro con `detect` (0..1) e `parse` (cedolino + sorgenti + problemi). Il registro è un array in codice; sul cedolino si salva `parser: '<id>@<versione>'`. | Template dichiarativi in JSON; caricamento dinamico di plugin | Un datore nuovo è un file nuovo e un test; un linguaggio di template non vale per un solo datore. |
| D-BP3 | **Colonne dalle intestazioni trovate nel testo, per bordo destro**, con tolleranza: fuori tolleranza il campo va in revisione con un avviso. | Soglie fisse per template; centro più vicino (prototipo) | Regge a piccoli spostamenti; il bordo destro di un numero allineato a destra non dipende dalla sua lunghezza, il centro sì. |
| D-BP4 | **Imponibile ordinario = media delle ultime 3 mensilità ordinarie**, con la finestra che riparte quando cambia la retribuzione mensile in testata. «Ordinario» = imponibile IRPEF M meno le voci imponibili una tantum. | Ultimo mese ordinario; media semplice degli ultimi 3 mesi | Smussa ticket, straordinari, ferie; un aumento entra dal mese stesso. |
| D-BP5 | **Ulteriore detrazione rapportata al periodo di lavoro**, come parametro dell'anno (`further.prorated: true`), non esposto in UI. | Interruttore dell'utente | La norma è esplicita (§ 4): «rapportata al periodo di lavoro». |
| D-BP6 | **PDF in Firestore come `Bytes`**, un documento per PDF nella collezione `payslipFiles`, letto solo quando si apre il PDF. Nessuna cifratura applicativa. **Vede i cedolini solo chi li ha caricati** (`isOwner`, non `canAccess`). **IBAN: solo le ultime 4 cifre.** | Cloud Storage for Firebase; IndexedDB sul dispositivo; cifratura applicativa; `canAccess` come il resto dell'app; IBAN completo | Storage richiede il piano Blaze dal 3/2/2026 (§ 4); Firestore ha già regole per utente e backup F03. Con l'accesso Google non c'è un segreto da cui ricavare una chiave. Il cedolino è un dato della persona, non dell'account condiviso. Il PDF resta la fonte completa dell'IBAN. |
| D-BP7 | **Parametri fiscali: default nel codice per anno, con la fonte di ogni valore; correzioni per anno salvate solo se l'utente le scrive.** Le formule restano in codice. Un anno senza file usa l'ultimo disponibile con un avviso. Ogni gennaio un thread «ricerca» scrive il file dell'anno nuovo. Residenza, aliquote delle addizionali e mappatura dei codici in un documento della feature (`payslipSettings/{uid}`), modificato dalla pagina Buste paga, **non** in Impostazioni. | Solo codice; solo documento modificabile; residenza in Impostazioni | RF-08 chiede correzioni senza deploy; i default hanno test con valori fatti a mano. Il documento delle impostazioni ha cinque posti da tenere allineati; si regola dove si guarda. |

### 3.2 Scelte di dettaglio di questa ATE

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP8 | Le voci stanno **dentro** il documento del cedolino (array `lines`, ≤ 80). | Sottocollezione `lines` | Un cedolino si legge sempre intero; una lettura invece di 30; la cancellazione è un documento. |
| D-BP9 | Proiezioni, reddito implicito, conguaglio e cumulati **si ricalcolano in lettura** dai cedolini salvati, con i parametri di oggi. Lo «storico della proiezione» (RF-11) è la proiezione ricalcolata con i soli cedolini fino a ciascun mese. Nessun documento `TaxProjection`. | Salvare una fotografia per cedolino | ≤ 13 cedolini l'anno: il calcolo costa microsecondi; nessun derivato da tenere allineato a cancellazioni e correzioni (RNF-04). Con un parametro corretto, tutta la storia si rilegge coerente. |
| D-BP10 | Importi salvati in euro con due decimali (`number`), **confronti e somme in centesimi interi** (`toCents`). | Centesimi interi nel documento | Come il resto dell'app; le quadrature non soffrono di errori di virgola mobile. |
| D-BP11 | Pagina `/dashboard/buste-paga` nel gruppo «Entrate e spese», area della vista **`bustePaga`** («Buste paga»): fuori dalla vista Essenziale, dentro la Completa. | Una scheda di Cashflow; una voce sempre visibile | È una pagina con due schede proprie; chi non ha un cedolino da dipendente non la vede nella vista Essenziale. |
| D-BP12 | La proiezione dell'anno (§ 9.4–9.8) gira solo quando i cedolini dell'anno sono di **un solo datore**; con due datori la pagina mostra lo storico e dice che la proiezione non copre il cambio di lavoro. | Sommare più datori | Due sostituti d'imposta fanno due conguagli separati; la stima di dicembre di uno non dipende dall'altro. Da riprendere con il 730 (roadmap). |
| D-BP13 | Fuori v1 il trattamento integrativo e la somma esente di L. 207/2024 c. 4 (redditi ≤ 20.000 €), le detrazioni per familiari e gli oneri. Sotto 20.000 € di reddito proiettato la pagina avvisa che la stima non li considera. | Implementarli ora | Non servono al caso d'uso; ogni regola in più è un parametro annuale da verificare. |
| D-BP14 | Un secondo cedolino dello stesso datore e periodo si accetta solo come **aggiuntivo**, dopo una conferma esplicita (`sequence: 2`); stesso hash = sempre rifiutato. | Rifiutare sempre; sovrascrivere | Alcuni datori emettono un cedolino aggiuntivo (arretrati, tredicesima separata). Lo storico somma per periodo. |
| D-BP15 | Le cifre reali dell'AFU e delle fixture **non entrano nel dossier**: esempi e criteri di accettazione usano cifre inventate. | Copiare l'AFU così com'è | Repository pubblico; WORKFLOW.md regola 7. |
| D-BP16 | ~~Superata da D-BP36 (09/12/2026).~~ Residenza e addizionali di un anno sono **dati dell'utente**: l'app non ha tabelle di regioni e comuni. Un anno senza residenza dà la proiezione senza addizionali, con l'avviso «Indica la residenza al 1° gennaio». | Tabelle MEF delle aliquote | Le aliquote cambiano per comune ogni anno; un'aliquota sbagliata nascosta è peggio di un campo vuoto. |

### 3.3 Lo schizzo della pagina (BP5, 08/12/2026)

Pagina degli schizzi: <https://claude.ai/artifact/PjQsQij2pH1dfSKKm8so3Z> (due temi, 1440 e 390, cifre del motore sui 9 scenari
sintetici). Giorgio ha scelto l'08/12/2026 tutte le opzioni consigliate (D-BP17…D-BP21), ha chiesto il Sankey (D-BP22) e le
metriche in più, tranne quelle legate al resto dell'app (D-BP23…D-BP26). Confermate da Giorgio l'08/12/2026, con l'HICP della BCE al posto del FOI per D-BP27.

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP17 | **Cedolini: «il registro».** Verdetto · striscia di 4 celle · Esploso a tutta larghezza · Dove va il lordo (D-BP22) · Cascata del mese (5 col.) · Cumulati (4) · Aliquote (3) · Netto mese per mese (6) · Benefit (3) · Straordinari (3) · La RAL negli anni (12, D-BP26). Sotto `desktop:` l'Esploso è LA tile aperta, il resto righe chiuse con la risposta. | B «il mese in primo piano» (la cascata come protagonista) | La pagina serve a confrontare i mesi; il mese singolo è un tocco sulla riga. |
| D-BP18 | **Esploso: un mese per riga** (E1), colonne Lordo · Ult. detraz. · INPS · Cassa e altre · IRPEF lorda · Detrazioni · IRPEF netta · **Addizionali** · Una tantum · Netto · Incassato; riga Totale; riga «dicembre (stima)» in corsivo. A 390 tre colonne (Lordo con l'ulteriore, Trattenute, Netto incassato). La colonna Addizionali si aggiunge all'elenco del § 11.3: senza, il netto della riga non torna. | E2 una voce per riga (mesi in colonna) | Sta in un telefono senza scorrere di lato. |
| D-BP19 | **Anno fiscale: prima il conguaglio.** Verdetto · striscia (Saldo di dicembre, Netto di dicembre, Reddito proiettato, Su 100 € in più) · Conguaglio (8 col.) + Reddito (4) · Implicito contro proiezione (8) + Marginale (4) · Addizionali (12, una cella per mese dell'anno dopo) · riga chiusa Parametri. Sotto `desktop:` il Conguaglio è LA tile aperta. | B prima il reddito (grafico come protagonista) | Il verdetto parla del conguaglio; la tile sotto lo dimostra. |
| D-BP20 | **Revisione: PDF accanto ai campi** (largo 1180 a 1440): a sinistra la pagina del PDF con il riquadro del campo selezionato (`fieldSources`), a destra le quadrature come chip Q1…Q9 in cima e i campi per sezione; un campo corretto a mano dice «corretto a mano · letto X». Testata con «‹ 2 di 9 ›». Piede: «Salta questo file» · «Annulla» · «Salva» (pieno). A 390 una pillola centrata «Campi · PDF». | B prima le quadrature (finestra stretta, PDF su richiesta) | Il riquadro sul PDF è ciò che rende verificabile l'estrazione (RF-03). |
| D-BP21 | **Parole e segni.** (a) Nel conguaglio i segni sono dal punto di vista dell'utente: «a tuo favore» in `--positive` con «+», «da pagare» nell'inchiostro con «−», mai il rosso; il motore resta «+ = trattenuta» (§ 9.6, Esito BP4), la UI inverte. (b) Ogni cifra stimata ha il bordo tratteggiato o l'etichetta «stima»; le cifre lette dal cedolino sono piene. (c) I verdetti: «A novembre ti sono arrivati X; da marzo Y netti su Z lordi (W%).» e «A dicembre il conguaglio ti rimborserà / tratterrà circa X, soprattutto per {causa principale}.» (d) Incapienza: un avviso (ambra in Lime Frost, neutro in Graphite) con l'importo addebitato, non un errore. (e) Il solo bottone pieno della pagina è «Carica cedolino», nella fascia. | Segni del motore a schermo | «−1.216,57» per un rimborso si legge al contrario. |
| D-BP22 | **«Dove va il lordo»**, Sankey nella scheda Cedolini sotto l'Esploso (12 col.). A sinistra «Lordo in busta» (retribuzione + ulteriore detrazione) e, come fonte separata, «Benefit dell'azienda» (fondo pensione e cassa sanitaria dell'azienda, buoni pasto); a destra Netto incassato · IRPEF · Imposte del piano azionario · Addizionali · Contributi INPS · Cassa sanitaria (tua quota) · i tre benefit, ognuno con la quota sul lordo in busta. Colori per significato: `--flow-in` ciò che arriva, inchiostro le imposte, un blu i contributi, grigio i benefit. Pillola centrata «Da inizio anno · Con dicembre (stima)»; con dicembre si aggiungono tredicesima, conguaglio e IRPEF di dicembre dal motore (§ 9.5). Sotto 640 px una barra a quote con le righe, come il Flusso di Analisi. La somma dei rami di destra = lordo in busta al centesimo (test). | Sankey nell'Anno fiscale; un solo nodo di sinistra con i benefit dentro | È la storia dei soldi dell'anno già pagati; i benefit non passano dalla busta. |
| D-BP23 | **«Da sempre»**: la tile Cumulati prende una pillola «Quest'anno · Da sempre». Da sempre, su tutti i cedolini caricati e tutti i datori: contributi INPS versati dal lavoratore (Σ `inps.M.contributions`), TFR maturato (Σ `tfr.month`) diviso fra fondo (Σ `tfr.monthToFund`) e azienda o Tesoreria (Σ `tfr.monthToTreasury`), IRPEF pagata (IRPEF netta + imposte una tantum + conguagli), addizionali pagate. Il TFR è quello stampato, senza rivalutazione. | Una scheda «Negli anni» | Una pillola non aggiunge una scheda; RF-22 chiede già il confronto fra anni. |
| D-BP24 | **Contributi dell'azienda e costo azienda fuori dalla v1** (Giorgio, 08/12/2026: «costo azienda non mi interessa ai fini dell'app»). Il cedolino Intesa non li stampa comunque; nessuna riga li nomina. | Stimarli con un'aliquota scritta dall'utente; una riga «non sono sul cedolino» | Fuori dallo scopo dell'app. |
| D-BP25 | **«Aliquote»** sostituisce la tile Cuneo: aliquota media effettiva = (INPS + IRPEF dovuta + addizionali dell'anno) / lordo dell'anno (Σ `inps.M.taxable` + tredicesima stimata), contro la marginale effettiva (100 − `keptPer100`), sulla stessa barra «su 100 € di lordo»; più il netto su lordo da inizio anno. **Netto mese per mese** prende la pillola «Incassato · Ordinario»: ordinario = netto senza tredicesima, voci `oneOff`, imposte del piano azionario, righe C e conguaglio (il netto che il mese avrebbe avuto). | Due tile separate per media e marginale | Media e marginale si capiscono solo l'una accanto all'altra. |
| D-BP26 | **«La RAL negli anni»** (nuova, dal secondo anno con cedolini): RAL dell'anno = `monthlySalary` dell'ultimo cedolino dell'anno × mensilità (parametro del contratto, default 13, in `payslipSettings.employers[].monthlyPayments`); barre per anno, crescita nominale e reale anno su anno. Con un anno solo la tile non compare. | RAL = Σ lordo pagato | Il lordo pagato dipende dai mesi lavorati e dagli arretrati; la RAL di contratto no. |
| D-BP27 | **Inflazione per la crescita reale: HICP Italia dall'ECB Data Portal** (dataset **`HICP`**, serie **`A.IT.N.000000.4D0.AVR`**, variazione media annua; il dataset `ICP` è stato chiuso dalla BCE il 4/2/2026 e sostituito da `HICP`), letta dal cron serale come le ancore di mercato (`lib/server/hicpItalyService.ts`, CSV senza chiave) e salvata in `ecb-rate-cache/hicp-italy` (anno → %, data di lettura; solo osservazioni con `OBS_STATUS`); la pagina legge solo Firestore (RNF-02). Il dato dell'anno appena chiuso arriva verso il 19 gennaio (definitivo di dicembre). Un anno senza valore: la crescita reale dice «inflazione {anno} non ancora pubblicata». | FOI senza tabacchi (ISTAT) scritto nel codice ogni gennaio | Scelta di Giorgio l'08/12/2026: automatica, senza un aggiornamento a mano; il cron legge già la BCE. |
| D-BP28 | **Un solo «netto su lordo»** per tutta la pagina: numeratore = netto incassato con l'ulteriore detrazione e senza conguagli e una tantum (riga C, imposta del piano azionario, tredicesima e competenze una tantum), cioè il «netto ordinario» di «Netto mese per mese»; denominatore = lordo della busta con l'ulteriore detrazione (è lo stesso denaro) e senza le competenze una tantum, mai i benefit dell'azienda. `lib/payslips/summary/netShare.ts`: verdetto (la striscia), «Aliquote» e «Dove va il lordo» citano la stessa cifra. | Tenere due formule: incassato su lordo senza l'ulteriore detrazione (61,5%, gonfia il rapporto perché il netto la contiene) e incassato su lordo con (60,5%, scende nel mese del piano azionario); includere i benefit al denominatore | Giorgio, 08/12/2026, sul parere del thread: l'indice dice «di 100 € di lordo, quanti ne incasso in un mese normale». Sui nove scenari: 16.333,51 / 22.860,00 = 71,45%. La frase del verdetto non cita più la percentuale (la sua base è il Lordo della tabella). Il ramo «Netto incassato» del Sankey resta la quota dell'incassato (somma a 100 per costruzione) e coincide col dato dove il periodo non ha una tantum; il Sankey dice il dato unico sotto il grafico |

---

## 4. Fonti normative e parametri 2026

Testi letti su Normattiva l'08/12/2026, versione vigente nel 2026 (parametro `!vig=2026-06-30`). Le fonti vanno citate nel
file dei parametri accanto a ogni valore.

| Parametro (2026) | Valore | Fonte |
| --- | --- | --- |
| Scaglioni IRPEF | 23% fino a 28.000 €; **33%** oltre 28.000 e fino a 50.000 €; 43% oltre | TUIR (D.P.R. 917/1986) art. 11 c. 1, testo in vigore dall'1/1/2026 al 31/12/2026 — `urn:nir:presidente.repubblica:decreto:1986-12-22;917~art11` |
| Detrazione lavoro dipendente | Rapportata al periodo di lavoro: ≤ 15.000 € → 1.955 € (minimo 690 €; 1.380 € se tempo determinato); 15.000–28.000 € → 1.910 + 1.190 × (28.000 − R) / 13.000; 28.000–50.000 € → 1.910 × (50.000 − R) / 22.000; oltre → 0 | TUIR art. 13 c. 1 — `…;917~art13` |
| Maggiorazione | +65 € se 25.000 < R ≤ 35.000 € | TUIR art. 13 c. 1.1 |
| Arrotondamento dei rapporti | I rapporti dei commi 1, 3, 4 e 5 «si assumono nelle prime quattro cifre decimali» (troncamento) | TUIR art. 13 c. 6 |
| Ulteriore detrazione | Dall'imposta lorda, **rapportata al periodo di lavoro**: 20.000–32.000 € → 1.000 €; 32.000–40.000 € → 1.000 × (40.000 − R) / 8.000; oltre → 0 | L. 207/2024 art. 1 c. 6 (vigente nel 2026) — `urn:nir:stato:legge:2024-12-30;207~art1` |
| Somma esente ≤ 20.000 € | 7,1% / 5,3% / 4,8% del reddito di lavoro dipendente | L. 207/2024 art. 1 c. 4–5 — **fuori v1** (D-BP13) |
| Buoni pasto elettronici | Esenti fino a 10 € al giorno (4 € cartacei) | TUIR art. 51 c. 2 lett. c) |
| Cassa sanitaria | Contributi esenti fino a 3.615,20 € l'anno | TUIR art. 51 c. 2 lett. a) |
| Addizionale comunale | Base = reddito complessivo al netto degli oneri deducibili; dovuta solo se è dovuta l'IRPEF netta; comune del domicilio fiscale al 1° gennaio; **acconto 30%** dell'addizionale calcolata sul reddito dell'anno precedente con aliquota e soglia di quell'anno; acconto trattenuto in **massimo 9 rate da marzo**; saldo in **massimo 11 rate** dal periodo di paga dopo il conguaglio; la soglia di esenzione è un limite sotto cui non si paga, sopra si paga sull'intero reddito | D.Lgs. 360/1998 art. 1 c. 3-bis, 4, 5 — `urn:nir:stato:decreto.legislativo:1998-09-28;360~art1`; D.L. 138/2011 art. 1 c. 11 (soglia) |
| Addizionale regionale | Aliquote (anche per scaglioni) inserite dall'utente | **Da verificare** nella ricerca di gennaio: base, residenza di riferimento e rate (D.Lgs. 446/1997 art. 50). Fino ad allora vale l'ipotesi dell'AFU: domicilio al 1° gennaio, saldo in 11 rate, nessun acconto |
| Cloud Storage for Firebase | Piano Blaze obbligatorio anche per il bucket predefinito dal 3/2/2026 | FAQ Firebase, <https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024> |

**Attenzione per il 2027.** Su Normattiva, L. 207/2024 art. 1 c. 6 risulta **abrogato dal D.Lgs. 19 giugno 2026, n. 117**
(nuovo «Testo unico delle disposizioni legislative in materia di imposte sui redditi», GU n. 152 del 03/07/2026), con il testo
in vigore dall'1/1/2027. Il file dei parametri 2027 va scritto leggendo il nuovo testo unico: numeri di articolo e forse
formule cambiano. Per questo le **formule** hanno una versione (`formulaSet`) e il file di un anno dice quale usa (§ 9.1).

---

## 5. Tipi — `types/payslip.ts`

```ts
export type PayslipColumn = 'figurative' | 'deduction' | 'earning'; // FIGURATIVO, TRATTENUTE, COMPETENZE
export type PayslipRowKind = 'M' | 'A' | 'C';

/** Where a value came from on the page (RF-03). Absent for manual entries. */
export interface FieldSource {
  page: number;              // 1-based
  x: number; y: number;      // PDF user space, bottom-left origin, right edge for amounts
  width: number; height: number;
  section: string;           // e.g. 'voci', 'inps', 'fiscale', 'detrazioni', 'totali'
  row?: string;              // e.g. 'M', 'A', a voce code
  column?: string;           // the header the value was matched to
}

export interface PayslipLine {
  code: string;              // '0RLM', '/4W7', …
  description: string;
  referenceMonth?: string;   // 'MM/AA' as printed
  flags?: string[];          // 'P', 'F' as printed
  quantity?: number;
  unitAmount?: number;
  amount?: number;           // signed as printed; absent for quantity-only lines (tickets)
  column?: PayslipColumn;    // absent when amount is absent
  category: PayslipCategoryId;   // § 8.1, 'unclassified' until mapped
  oneOff: boolean;           // RF-07, default from the category
  source?: FieldSource;
}

export interface MacRow<T> { M?: T; A?: T; C?: T }

export interface PayslipData {
  // header (§ 6.5)
  period: string;            // 'YYYY-MM'
  issueDate?: string;        // ISO date
  valueDate?: string;        // ISO date («Data valuta»)
  hireDate?: string;
  contractEndDate?: string;
  qualification?: string;    // QUAL CONTR / QUAL ECO as printed
  ccnl?: string;
  contractType?: string;
  partTime?: boolean;
  monthlySalary?: number;    // «RETRIBUZIONE MENSILE»
  ibanLast4?: string;        // D-BP6: never the whole IBAN
  // sections (§ 6.6)
  lines: PayslipLine[];
  linesTotals: { deductions: number; earnings: number };
  inps: MacRow<{ taxable: number; contributions: number; ivs1pct?: number }>;
  pensionFund?: { taxable?: number; employer?: number; employee?: number; extra?: number;
                  exemptTotal?: number; subjectTotal?: number };
  healthFund?: { taxable?: number; employer?: number; employee?: number; percent?: number };
  fiscal: MacRow<{ taxable: number; deductionsTaxable?: number; separateTaxable?: number;
                   grossTax: number; totalDeductions: number; netTax: number }>;
  surtaxes: MacRow<{ regionalPrev?: number; regionalCurr?: number; municipalPrev?: number;
                     municipalCurr?: number; municipalAdvance?: number }>;
  deductions: MacRow<{ days: number; employment: number; spouse?: number; children?: number;
                       charges?: number; notEnjoyed?: number }>;
  tfr?: { taxable?: number; month?: number; monthToFund?: number; monthToTreasury?: number;
          yearToFund?: number; yearToTreasury?: number; rate?: number; gross?: number; net?: number };
  totals: { socialSecurity: number; fundsAndHealth: number; fiscal: number;
            deductions: number; earnings: number; netPay: number; netIncapacity: number };
}

export type CheckId = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9';
export interface CheckResult { id: CheckId; severity: 'error' | 'warning'; ok: boolean;
  expected?: number; actual?: number; message: string }   // message in Italian, from payslipNarrative

export interface Payslip extends PayslipData {
  id: string;
  userId: string;            // the uploader's uid (D-BP6) — NOT the account ownerId
  accountId: string;         // ownerId of the account, for the future integrations
  familyMemberId?: string;   // FamilyMember this payslip belongs to (optional in v1)
  employerId: string;        // key in payslipSettings.employers
  sequence: number;          // 1, or 2+ for a supplementary payslip of the same period (D-BP14)
  parser: string;            // 'intesa-sanpaolo@1' | 'manual'
  fileId?: string;           // payslipFiles doc id
  fileHash?: string;         // sha-256 hex of the PDF bytes
  fieldSources: Record<string, FieldSource>;   // key = dotted path, e.g. 'fiscal.M.grossTax'
  manualEdits: Record<string, { extracted: number | string | null; value: number | string | null; at: Date }>;
  checks: CheckResult[];
  createdAt: Date;
  updatedAt: Date;
  // Reserved for the integrations of § 14, never written in v1:
  // linkedExpenseId?: string; linkedPensionContributionIds?: string[];
}
```

`PayslipFile`: `{ id, userId, payslipId, bytes: Bytes, size, hash, contentType: 'application/pdf', createdAt }`.

`PayslipSettings` (`payslipSettings/{uid}`):

```ts
interface PayslipSettings {
  userId: string;
  employers: { id: string; name: string; taxCode?: string; templateId?: string }[];
  codeMappings: Record<string /* employerId */, Record<string /* code */, { category: PayslipCategoryId; oneOff?: boolean }>>;
  residenceByYear: Record<string /* 'YYYY' */, ResidenceYear>;
  taxOverrides?: Record<string /* 'YYYY' */, Partial<TaxYearNumbers>>;   // D-BP7: only what the user typed
  expectedLines?: Record<string /* employerId */, { code: string; months?: number[] }[]>; // RF-27
}
interface ResidenceYear {
  region: string; municipality: string;                 // free text, D-BP16
  regionalBrackets: { upTo: number | null; rate: number }[];   // progressive, rate in %
  municipalRate: number;                                 // %
  municipalExemptionThreshold?: number;                  // € — below it nothing is due
}
```

---

## 6. Estrazione

### 6.1 Strato PDF — `lib/payslips/pdfText.ts`

Unico modulo che importa `pdfjs-dist`. Nel browser: `import('pdfjs-dist')` **dinamico**, worker da
`pdfjs-dist/build/pdf.worker.min.mjs` con `new URL(..., import.meta.url)`; in Node (test, script) la build `legacy`. Stesse
opzioni in entrambi: `isEvalSupported: false`, `disableFontFace: true`, `useSystemFonts: false`; niente rete
(`standardFontDataUrl` non serve per estrarre testo: l'avviso in console è atteso e va silenziato con `verbosity: 0`).

```ts
export interface PdfTextItem { str: string; x: number; y: number; width: number; height: number; right: number }
export interface PdfPage { number: number; width: number; height: number; items: PdfTextItem[] }
export async function extractPdfText(bytes: Uint8Array): Promise<PdfPage[]>;
```

Gli item vuoti si scartano; `right = x + width`; coordinate arrotondate al decimo di punto. Un PDF senza testo (scansione)
dà pagine senza item: il chiamante lo tratta come «template non supportato» con il motivo «il PDF non contiene testo».

### 6.2 Numeri — `lib/payslips/italianNumber.ts`

`parseItalianAmount('2.500,00') → 2500`, `('-100,00') → -100`, `('83,3333') → 83.3333`; regex `^-?\d{1,3}(\.\d{3})*,\d+$`
oppure `^-?\d+,\d+$`. `toCents(n) = Math.round(n * 100)`. Una stringa che non combacia ritorna `null`, mai `NaN`.

### 6.3 Colonne (D-BP3) — `lib/payslips/columns.ts`

```ts
export interface ColumnAnchor { key: string; right: number }
export function anchorsFromHeaders(items: PdfTextItem[], headers: Record<string, string>, y: number, tolY = 2): ColumnAnchor[];
export function assignColumn(item: PdfTextItem, anchors: ColumnAnchor[], tolerance = 20):
  { key: string; distance: number } | null;
```

`assignColumn` sceglie l'ancora con `|item.right − anchor.right|` minimo; se il minimo supera `tolerance` ritorna `null`
(il chiamante registra un problema «importo fuori colonna» e mette il campo in revisione). Con le fixture il margine è
ampio: le colonne distano 67 pt e lo scarto osservato è ≤ 5 pt.

### 6.4 Contratto e registro (D-BP2) — `lib/payslips/templates/`

```ts
export interface ParseIssue { severity: 'error' | 'warning'; field?: string; message: string }
export interface ParseResult { data: PayslipData; sources: Record<string, FieldSource>; issues: ParseIssue[];
                               employer: { name: string; taxCode?: string } }
export interface PayslipTemplate {
  id: string;          // 'intesa-sanpaolo'
  version: number;     // bump on any change that can alter an extracted value
  label: string;       // 'Intesa Sanpaolo'
  detect(pages: PdfPage[]): number;    // 0..1
  parse(pages: PdfPage[]): ParseResult;
}
export const PAYSLIP_TEMPLATES: readonly PayslipTemplate[] = [intesaSanpaolo];
export const DETECT_THRESHOLD = 0.8;
export function pickTemplate(pages: PdfPage[]):
  { template: PayslipTemplate; score: number } | { template: null; reason: 'none' | 'tie' | 'no-text' };
export const parserTag = (t: PayslipTemplate) => `${t.id}@${t.version}`;
```

Nessun template importa pdfjs, Firebase o React: sono funzioni pure su `PdfPage[]`.

### 6.5 Template Intesa Sanpaolo — `lib/payslips/templates/intesaSanpaolo.ts`

**Impronta (`detect`)**, un quinto di punteggio ciascuno: testo `INTESA SANPAOLO SpA`; codice fiscale aziendale
`00799960158` (pubblico); `COD.` + `VOCI RETRIBUTIVE`; `Contributi INPS`; `FONDI DI PREVIDENZA COMPLEMENTARE`; `TFR` +
`Imp.TFR`. Servono ≥ 4 su 5 (0,8).

**Righe.** Gli item si raggruppano per riga con `|y − y₀| ≤ 2` pt. Le sezioni si trovano dalle etichette, mai da numeri di
riga.

| Sezione | Ancora | Contenuto | Colonne |
| --- | --- | --- | --- |
| Testata | riga dopo `CODICE FISCALE … PERIODO` | periodo `MM/AAAA`, date `gg.mm.aaaa`, qualifiche | per intestazione, come § 6.3 ma per bordo sinistro (testo allineato a sinistra) |
| Retribuzione | `RETRIBUZIONE MENSILE` | `monthlySalary` | primo importo della riga |
| Voci | righe fra l'intestazione `COD. VOCI RETRIBUTIVE … COMPETENZE` e la riga `TOTALI` | una `PayslipLine` per riga: primo item = codice; `MM/AA` = mese di riferimento; `X` = flag; importi per colonna | `Q.TA'`, `IMP.UNIT.`, `FIGURATIVO`, `TRATTENUTE`, `COMPETENZE` (§ 6.3) |
| Totali voci | riga `TOTALI` | `linesTotals`; una colonna vuota vale 0 (primo mese: solo competenze) | `TRATTENUTE`, `COMPETENZE` |
| INPS | righe `V M`, `I A`, `D C` sotto `Contributi INPS` | imponibile, contributi, `Ctr IVS 1%` | intestazioni `Imponibile`, `Contributi`, `Ctr IVS 1%` della stessa sezione |
| Fondo pensione | riga `P M` sotto `Imp. Fdo 1` | imponibile, c/azienda, c/dipendente, aggiuntivi; riga `M` sotto `Imp. Fdo 2` per `Tot ctr es.`/`Tot ctr sog.` | intestazioni della sezione |
| Cassa sanitaria | riga `SAN M` e riga `%` | imponibile, c/az., c/dip., percentuale | intestazioni `Imponibile`, `Contr.Az.`, `Contr.Dip.` |
| Fiscale | righe `M`, `F A`, `I C` sotto `Imp. IRPEF` | imponibile, imp. detrazioni, tass. separata, IRPEF lorda, tot. detrazioni, IRPEF netta | intestazioni `Imp. IRPEF`, `Imp.Det.`, `Imp.Tas.Sep`, `Irpef Lorda`, `Tot. Detr.`, `IRPEF Netta` |
| Addizionali | riga `A M` (e A/C se presenti) sotto `Add.Reg.AP` | regionale AP/AC, comunale AP/AC, acconto | intestazioni della sezione |
| Detrazioni | righe `M`, `A`, `C` sotto `Giorni … Lav. Dip.` | giorni, lavoro dipendente, coniuge, figli, oneri, non godute | intestazioni della sezione |
| TFR | riga sotto `TFR Imp.TFR` | i dieci campi del TFR | intestazioni della riga `TFR …` (bordo destro) |
| Colonna destra | etichette `TOT. TRATT. PREVIDENZIALI`, `TOT. TRATT. FPC/ASS.SAN.`, `TOT. TRATT. FISCALI`, `TOT. TRATT.`/`TOT. COMP.`, `NETTO INC. MC`, `NETTO A PAGARE`, `IBAN`, `Data valuta` | `totals`, `ibanLast4`, `valueDate` | primo valore sotto l'etichetta, nella stessa fascia orizzontale |

Regole:

- Una sezione assente (primo mese: fondo e cassa non attivi) lascia il campo `undefined`, non zero, e non è un problema.
- Riga A assente: `A` resta `undefined`; Q6 tratta il mese come primo del datore.
- Un importo non assegnabile a una colonna (§ 6.3) è un problema `warning` sul campo; un campo obbligatorio mancante
  (periodo, totali, netto, fiscale M) è un `error`.
- L'IBAN letto si riduce subito alle ultime 4 cifre; la stringa intera non esce dal modulo.
- Il cedolino di **dicembre** (tredicesima, righe C) non è ancora osservato: le righe C si leggono con le stesse regole
  delle M; la versione del template sale quando arriva il primo esempio (§ 13, BP9).

### 6.6 Inserimento manuale (D5) — `lib/payslips/manualEntry.ts`

Campi minimi: periodo, datore, totale competenze, contributi INPS M, imponibile IRPEF M, IRPEF lorda M, detrazione lavoro
dipendente M, ulteriore detrazione del mese, IRPEF netta M, addizionali trattenute M, netto (e incapienza). Le voci sono
facoltative. `buildManualPayslip(form) → PayslipData` con `parser: 'manual'`, `fieldSources` vuoto. Le quadrature che
richiedono dati assenti risultano «non verificabile» (ok: true, messaggio che lo dice), mai rosse.

---

## 7. Quadrature — `lib/payslips/checks.ts`

Tolleranza ±0,02 € (2 centesimi) salvo dove indicato; tutto in centesimi (D-BP10). `runChecks(current, previous?) → CheckResult[]`,
dove `previous` è l'ultimo cedolino salvato dello stesso datore prima del periodo.

| ID | Controllo | Gravità |
| --- | --- | --- |
| Q1 | Σ voci in colonna competenze = `linesTotals.earnings` = `totals.earnings` | Errore |
| Q2 | Σ voci in colonna trattenute + `totals.socialSecurity` + `totals.fundsAndHealth` + `totals.fiscal` = `totals.deductions`. `totals.fiscal` = IRPEF netta M + addizionali M | Errore |
| Q3 | `totals.earnings − totals.deductions = netPay − netIncapacity` | Errore |
| Q4 | `fiscal.M.grossTax − fiscal.M.totalDeductions = fiscal.M.netTax` | Errore |
| Q5 | `fiscal.M.totalDeductions` = Σ detrazioni M (lavoro dipendente + coniuge + figli + oneri) | Errore |
| Q6 | Per imponibile IRPEF, IRPEF lorda, detrazioni, contributi INPS, giorni: A(mese) = A(precedente) + M(mese). Per l'IRPEF lorda si aggiungono le voci di categoria `equityPlanTax` del mese; per l'imponibile IRPEF le voci figurative di categoria `equityPlanTaxable`. Primo mese del datore: A = M | Avviso (mesi mancanti o voci extra) |
| Q7 | `inps.M.contributions / inps.M.taxable` fra 9,0% e 9,5% (parametro `checks.inpsRateRange`) | Avviso |
| Q8 | Periodo = periodo precedente + 1 mese; un buco elenca i mesi mancanti | Avviso |
| Q9 | `fiscal.M.taxable` ≈ Σ competenze imponibili − `inps.M.contributions` − `healthFund.employee` + Σ figurative imponibili del mese (categorie con `taxable: true`, § 8.1), tolleranza ±1 € | Avviso |

Un cedolino con un errore si può salvare solo dopo una conferma esplicita («Salva comunque»); l'esito resta in `checks`.

---

## 8. Normalizzazione delle voci — `lib/payslips/categories.ts`

### 8.1 Categorie

```ts
export const PAYSLIP_CATEGORIES = {
  baseSalary:        { label: 'Stipendio base',               taxable: true,  oneOff: false },
  thirteenth:        { label: 'Tredicesima',                  taxable: true,  oneOff: false },
  overtimePaid:      { label: 'Straordinari pagati',          taxable: true,  oneOff: false },
  overtimeBank:      { label: 'Straordinari in banca ore',    taxable: false, oneOff: false },
  leave:             { label: 'Ferie, permessi, festività',   taxable: true,  oneOff: false },
  bonus:             { label: 'Premi e una tantum',           taxable: true,  oneOff: true  },
  equityPlanTaxable: { label: 'Piano azionario: imponibile',  taxable: true,  oneOff: true  },
  equityPlanExempt:  { label: 'Piano azionario: esente',      taxable: false, oneOff: true  },
  equityPlanTax:     { label: 'Piano azionario: imposte',     taxable: false, oneOff: true  },
  furtherDeduction:  { label: 'Ulteriore detrazione',         taxable: false, oneOff: false },
  socialSecurity:    { label: 'Contributi INPS',              taxable: false, oneOff: false },
  pensionFund:       { label: 'Fondo pensione',               taxable: false, oneOff: false },
  healthFund:        { label: 'Cassa sanitaria',              taxable: false, oneOff: false },
  mealVouchers:      { label: 'Buoni pasto',                  taxable: false, oneOff: false },
  taxableBenefit:    { label: 'Benefit imponibili',           taxable: true,  oneOff: false },
  reimbursement:     { label: 'Rimborsi',                     taxable: false, oneOff: false },
  arrears:           { label: 'Arretrati',                    taxable: true,  oneOff: true  },
  form730:           { label: 'Rimborsi o trattenute 730',    taxable: false, oneOff: true  },
  otherDeduction:    { label: 'Altre trattenute',             taxable: false, oneOff: false },
  informative:       { label: 'Informativo',                  taxable: false, oneOff: false },
  unclassified:      { label: 'Da classificare',              taxable: false, oneOff: false },
} as const;
```

`taxable` vale per competenze e figurativi ai fini di Q9 e dell'imponibile ordinario (D-BP4). L'elenco si estende con
un nuovo id, mai rinominando quelli esistenti (sono salvati).

### 8.2 Mappa iniziale Intesa — `lib/payslips/templates/intesaSanpaoloCodes.ts`

| Codice | Descrizione | Colonna | Categoria |
| --- | --- | --- | --- |
| 0RLM | Retribuzione Effettiva | competenze | `baseSalary` |
| /4W7 | Ult.detraz | competenze | `furtherDeduction` |
| 2500, 2501 | Tickets Consegnati | (solo quantità) | `mealVouchers` |
| 4PA0 | Premio pol.inf.extra prof | figurativo | `taxableBenefit` |
| 4CLT | Long Term Care | figurativo | `healthFund` |
| 4CD6 | Fondo Protez. c/dipend. | trattenute | `otherDeduction` |
| 4110 | Straord Vers In Banca Ore | figurativo | `overtimeBank` |
| 91D4 | Progr. Ctr. FPC esenti | figurativo | `informative` |
| 91D6 | Progr.Ctr.Cas.San.esenti | figurativo | `informative` |
| 9PA2 | % FPC Az su Imp TFR | (percentuale) | `informative` |
| 9260 | Tratt. Imposte Lecoip MP | trattenute | `equityPlanTax` |
| 923D | Assog. Lecoip MP | figurativo | `equityPlanTaxable` |
| 9252 | Quota Free Share Esente | figurativo | `equityPlanExempt` |
| 9564 | Rett. incap. mese prec. | figurativo | `informative` |

`resolveCategory(employerId, code, settings)`: prima `settings.codeMappings[employerId][code]`, poi la mappa del template,
poi `unclassified`. `oneOff` della voce: quello della mappatura se scritto, altrimenti quello della categoria.

---

## 9. Motore fiscale — `lib/payslips/tax/`

Tutto puro e testato; nessun import di Firebase o React. Importi in euro, arrotondati al centesimo **solo** alla fine di
ciascuna grandezza mostrata.

### 9.1 Parametri per anno (D-BP7)

`lib/payslips/tax/years/2026.ts` esporta un `TaxYearParams`:

```ts
interface TaxYearNumbers {
  irpefBrackets: { upTo: number | null; rate: number }[];          // 2026: 28000/23, 50000/33, null/43
  employment: { base15k: number; floor: number; floorFixedTerm: number;   // 1955, 690, 1380
                mid: { base: number; extra: number; top: number; span: number };   // 1910, 1190, 28000, 13000
                high: { base: number; top: number; span: number };                 // 1910, 50000, 22000
                bonus: { amount: number; from: number; to: number } };              // 65, 25000, 35000
  further: { full: number; from: number; fullUpTo: number; zeroAt: number; prorated: boolean }; // 1000, 20000, 32000, 40000, true
  mealVoucherExempt: { electronic: number; paper: number };       // 10, 4
  municipalAdvanceRate: number;                                   // 0.30
  installments: { balanceMax: number; advanceMax: number; advanceFromMonth: number }; // 11, 9, 3
  checks: { inpsRateRange: [number, number] };                    // [0.090, 0.095]
}
interface TaxYearParams extends TaxYearNumbers {
  year: number;
  formulaSet: 'tuir-2025';          // the formulas of § 9.2; a new law = a new set, never an edited one
  verifiedOn: string;               // '2026-12-08'
  sources: Record<string, string>;  // field path → Normattiva URN with !vig
}
```

`resolveTaxYear(year, overrides?) → { params, fallbackFrom?: number }`: l'anno chiesto, oppure l'ultimo anno disponibile
con `fallbackFrom` valorizzato (la UI dice «Parametri {anno} non ancora verificati: uso quelli del {fallbackFrom}»); poi le
correzioni dell'utente fuse campo per campo. Un test fallisce se un campo numerico non ha la sua voce in `sources`.

### 9.2 Formule (`formulaSet: 'tuir-2025'`) — `formulas.ts`

- `grossTax(R)`: somma per scaglioni.
- `employmentDeductionAnnual(R)`: art. 13 c. 1 con i rapporti **troncati a quattro decimali** (`trunc4`, c. 6) e il +65 €
  del c. 1.1; il minimo di 690 € (1.380 € a tempo determinato) solo nella fascia ≤ 15.000 €.
- `furtherDeductionAnnual(R)`: L. 207/2024 c. 6; il rapporto **non** si tronca (la regola del c. 6 dell'art. 13 vale per
  i commi di quell'articolo).
- `prorate(x, days, daysInYear)`: `x × days / daysInYear` (365 o 366).
- `netTaxDue(R, days) = max(0, grossTax(R) − prorate(employment) − prorate(further))`.

### 9.3 Reddito implicito (RF-12) — `impliedIncome.ts`

Per ogni cedolino con giorni M > 0:

- `annualEmployment = deductions.M.employment × daysInYear / deductions.M.days`;
- `annualFurther = Σ voci furtherDeduction del mese × daysInYear / deductions.M.days`.

`invertEmployment(a)` prova le tre fasce e le due varianti (con e senza +65 €) e tiene le soluzioni che cadono **dentro**
la fascia (e dentro 25.000–35.000 € se usa il +65): fascia 28–50k `R = 50.000 − 22.000 × (a − b)/1.910`; fascia 15–28k
`R = 28.000 − 13.000 × (a − b − 1.910)/1.190`, con `b ∈ {0, 65}`. Ignora il troncamento (errore ≤ 2,20 €).
`invertFurther(u)`: `u ≥ 1.000 − 0,5` → intervallo `(20.000, 32.000]`; `0 < u < 1.000` → `R = 40.000 − 8.000 × u/1.000`;
`u = 0` → «≥ 40.000 o ≤ 20.000».

`impliedIncome(payslip) → { fromEmployment: number[]; fromFurther: number | [number, number] | null; value: number | null;
consistent: boolean }`: `value` = la soluzione dell'art. 13 compatibile con l'ulteriore detrazione (scarto ≤ 50 €, o dentro
l'intervallo); `consistent = false` se nessuna lo è. Sulle fixture reali lo scarto fra le due stime è sotto 20 €.

### 9.4 Proiezione del reddito annuo (RF-10, D-BP4) — `projection.ts`

Input: i cedolini dell'anno di un datore, in ordine, fino al mese `k` (per lo storico, RF-11, si chiama con ogni `k`).

1. `progressive` = `fiscal.A.taxable` dell'ultimo cedolino; se manca, Σ `fiscal.M.taxable` + Σ figurative
   `equityPlanTaxable` dei mesi.
2. `ordinaryMonth(p) = fiscal.M.taxable − Σ voci del mese con `oneOff` e `taxable`` (le figurative una tantum che non
   stanno nella M non si tolgono: Q6 lo sa già).
3. Finestra: gli ultimi 3 cedolini **dopo** l'ultimo cambio di `monthlySalary` (incluso il mese del cambio); se la finestra
   ha meno di 3 mesi si usa quel che c'è. `ordinary` = media della finestra. La UI elenca i mesi usati.
4. `remaining` = mesi di calendario dopo l'ultimo cedolino fino a dicembre incluso.
5. `monthsWorked` = mesi dell'anno dalla data di assunzione (o da gennaio) a dicembre, contando un mese se i giorni lavorati
   sono ≥ 15 (parametro `thirteenthMinDays: 15`, convenzione di CCNL: **da confermare col cedolino di dicembre**).
6. `inpsRate` = `inps.M.contributions / inps.M.taxable` dell'ultimo cedolino della finestra.
7. `thirteenthNet = monthlySalary × monthsWorked / 12 × (1 − inpsRate)`.
8. `R = progressive + remaining × ordinary + thirteenthNet`.
9. `daysWorked = deductions.A.days` (o Σ giorni M) + giorni di calendario dei mesi restanti.

Esito: `{ R, progressive, ordinary, window: string[], remaining, thirteenthNet, daysWorked }`.

### 9.5 Conguaglio di dicembre (RF-14, RF-16) — `settlement.ts`

Con `R` e `daysWorked` della § 9.4, sull'ultimo cedolino `k`:

- `due = netTaxDue(R, daysWorked)`;
- `borne` = `fiscal.A.netTax` di `k` − Σ voci `furtherDeduction` dell'anno fino a `k` (l'ulteriore detrazione è pagata come
  competenza: riduce l'imposta effettivamente sostenuta);
- `december = due − borne` (positivo = trattenuta a dicembre, negativo = rimborso; dal 23/12/2026 si divide in `decemberTax` e `conguaglio`, D-BP82 in § 20). Comprende l'IRPEF ordinaria di
  dicembre e il conguaglio; `ordinaryDecemberTax` = IRPEF netta M dell'ultimo mese ordinario, `pureSettlement = december − ordinaryDecemberTax`;
- `decemberNet = monthlySalary + thirteenthGross − INPS(stipendio + tredicesima) − fondi e cassa dell'ultimo mese − december − addizionali rata di dicembre`,
  con le rate di dicembre lette dall'ultimo cedolino (stessi importi).

A dicembre (RF-16): se esiste il cedolino 12 dell'anno, la stima mostrata è quella calcolata con i cedolini fino a
novembre (D-BP9) e il reale è `fiscal.M.netTax + fiscal.C.netTax − ulteriore pagata a dicembre`; la differenza si
evidenzia.

### 9.6 Scomposizione del conguaglio (RF-15) — `settlementBreakdown.ts`

Tre cause più un residuo, che **sommano al centesimo** a `pureSettlement`:

1. **Imposte una tantum**: Σ voci `equityPlanTax` dell'anno − (`grossTax(R) − grossTax(R − Σ equityPlanTaxable)`).
   Negativo = il datore ha trattenuto più del costo marginale reale → rimborso.
2. **Detrazioni**: (detrazioni ricevute proiettate) − (detrazioni dovute), dove ricevute proiettate = `deductions.A.employment`
   + Σ ulteriore pagata + (detrazione M + ulteriore M dell'ultimo mese) × giorni restanti / giorni dell'ultimo mese;
   dovute = `prorate(employment(R)) + prorate(further(R))`. Positivo = il sistema paghe ha dato troppo (reddito
   sottostimato).
3. **Anno incompleto e scaglioni**: `grossTax(R − Σ equityPlanTaxable)` − (IRPEF lorda A senza le imposte una tantum + IRPEF
   lorda M dell'ultimo mese ordinario × mesi restanti).
4. **Residuo** = `pureSettlement − (1 + 2 + 3)`, mostrato come «Arrotondamenti e altro». Se supera 50 € la UI lo dice
   («la stima non spiega X €»).

Il test vincola la somma (proprietà), e un caso fatto a mano vincola la causa 1 (§ 12, E6).

### 9.7 Addizionali dell'anno dopo (RF-17) — `surtaxes.ts`

Con `res = residenceByYear[anno]` (D-BP16; assente → nessuna stima e avviso):

- `regional = Σ scaglioni progressivi su R` se `due > 0`, altrimenti 0;
- `municipal = R × municipalRate` se `due > 0` e `R > municipalExemptionThreshold` (sopra la soglia si paga
  sull'intero reddito), altrimenti 0;
- `municipalAdvancePaid` = Σ `surtaxes.M.municipalAdvance` dei cedolini dell'anno;
- `municipalBalance = municipal − municipalAdvancePaid`;
- `nextAdvance = municipal × municipalAdvanceRate` (aliquota e soglia dell'anno in corso, D.Lgs. 360/1998 c. 4);
- **rate dell'anno dopo**: saldo regionale + saldo comunale in `balanceMax` rate da gennaio a novembre; acconto in
  `advanceMax` rate da marzo a novembre. Le rate sono importi al centesimo, l'ultima assorbe il resto
  (`splitInstallments(total, n)`).
- **Primo anno di lavoro**: nessuna addizionale trattenuta nell'anno, `municipalAdvancePaid = 0`; lo dice il testo.

### 9.8 Aliquota marginale effettiva (RF-18, RF-19) — `marginalRate.ts`

`keptPer100(R, ctx)` con `Δ = 1.000 €` lordi e risultato diviso per 10 (un Δ di 100 € risente troppo del troncamento a
quattro decimali):

- `ΔINPS = Δ × inpsRate`; `ΔR = Δ − ΔINPS`;
- `ΔIRPEF = netTaxDue(R + ΔR, d) − netTaxDue(R, d)` con `d = daysInYear` (curva annuale piena);
- `Δadd = surtaxTotal(R + ΔR) − surtaxTotal(R)` (0 senza residenza);
- `kept = (Δ − ΔINPS − ΔIRPEF − Δadd) / 10`.

La scomposizione mostrata: contributi, IRPEF marginale (`grossTax`), detrazione art. 13 persa, ulteriore persa,
addizionali. `marginalCurve(from = 20000, to = 50000, step = 250)` per il grafico.

Dal BP13 (§ 16.4 R5, D-BP34): i contributi comprendono la quota del lavoratore alla cassa sanitaria in percentuale
(`ΔR = Δ × (1 − inps − cassa)`); dalla differenza si tolgono i salti le cui soglie cadono nella finestra, che diventano
`marginalJumps` (punti a parte con l'importo); le addizionali senza residenza sono `null`, non 0.

---

## 10. Persistenza

### 10.1 Collezioni

| Collezione | Documento | Proprietà |
| --- | --- | --- |
| `payslips` | un cedolino (§ 5), id automatico | `userId` = uid di chi carica |
| `payslipFiles` | il PDF come `Bytes` (D-BP6), id automatico | `userId`; dimensione massima **900.000 byte** (il limite del documento è 1 MiB) |
| `payslipSettings` | `{uid}` (§ 5) | id = uid |

### 10.2 Service — `lib/services/payslipService.ts`

Client SDK, come `accumulationPlanService`:

- `listPayslips(uid, year?)`, `getPayslip(id)`, `getPayslipFile(fileId)` (solo all'apertura del PDF);
- `findDuplicates(uid, employerId, period, hash)` → `{ sameHash?: Payslip; samePeriod: Payslip[] }`;
- `savePayslip(draft, file)` in **un batch**: `payslipFiles` + `payslips` (+ `payslipSettings` se il datore è nuovo);
- `updatePayslip(id, patch)` (rielaborazione e correzioni; `manualEdits` aggiornato);
- `deletePayslip(id)` in un batch: cedolino + file (RNF-04);
- `getPayslipSettings(uid)`, `updatePayslipSettings(uid, patch)` (merge dei soli campi cambiati).

Hash: `crypto.subtle.digest('SHA-256', bytes)` → esadecimale. Query key React Query `['payslips', uid, year]`,
`['payslipSettings', uid]`; invalidazione su ogni scrittura. **Mai** nella cache persistita (`doc/guide/cache-persistita.md`):
le chiavi `payslips*` vanno nella lista di esclusione, perché IndexedDB conterrebbe i dati del cedolino in chiaro anche dopo
l'uscita.

### 10.3 Regole Firestore (D-BP6) — da pubblicare a mano

```
// Buste paga (doc/buste-paga/README.md D-BP6): SOLO chi ha caricato, mai il co-titolare (niente canAccess).
match /payslips/{id} {
  allow read: if isOwner(resource.data.userId);
  allow create: if isOwner(request.resource.data.userId);
  allow update: if isOwner(resource.data.userId) && request.resource.data.userId == resource.data.userId;
  allow delete: if isOwner(resource.data.userId);
}
match /payslipFiles/{id} {
  allow read, delete: if isOwner(resource.data.userId);
  allow create: if isOwner(request.resource.data.userId)
                && request.resource.data.bytes is bytes
                && request.resource.data.bytes.size() <= 900000;
  allow update: if false;   // a file never changes: a new upload is a new document
}
match /payslipSettings/{uid} {
  allow read, delete: if isOwner(uid);
  allow create, update: if isOwner(uid) && request.resource.data.userId == uid;
}
```

### 10.4 Cancellazione e backup

- Cancellare un cedolino toglie anche il suo file; i derivati non sono salvati (D-BP9), quindi nulla da ricalcolare.
- `scripts/lib/backup/registry.ts`: `payslips` e `payslipFiles` (`userField`), `payslipSettings` (`docId`).
- `account:remove` (se esiste lo script) deve cancellare le tre collezioni.

---

## 11. Interfaccia

### 11.1 Dove vive (D-BP11)

`app/dashboard/buste-paga/page.tsx`, voce «Buste paga» (icona `Receipt` di lucide) nel gruppo «Entrate e spese» di
`navGroups`, dopo «Analisi spese»; area della vista `bustePaga` in `VIEW_AREA_IDS` (`label: 'Buste paga'`,
`help: 'Aggiunge Buste paga al menu: cedolini e anno fiscale'`), fuori dalla vista Essenziale. Due schede (`PageTabBar`,
`?tab=`): **Cedolini** (default) e **Anno fiscale**. Un verdetto di pagina (`PageVerdict`) generato da regole.

**Prima di scrivere la UI** (step BP5) serve uno schizzo della pagina a 1440 e a 390 (WORKFLOW.md regola 8, pagina
pubblicata), approvato da Giorgio: questa sezione dice **che cosa** mostra ogni tile, lo schizzo decide **come**.

### 11.2 Caricamento e revisione

- «Carica cedolino» (il solo bottone pieno della pagina) apre un file picker multiplo (`accept="application/pdf"`).
- Per ogni file, in ordine di periodo: estrazione → `pickTemplate` → duplicati → dialog **Revisione** (`ResponsiveModal`,
  largo): a sinistra il PDF (pdfjs render della pagina 1 in un `<canvas>`, con il riquadro del campo selezionato
  evidenziato da `fieldSources`); a destra i campi raggruppati per sezione, modificabili, con l'esito delle quadrature in
  cima (verde / ambra / rosso secondo il tema; Graphite senza ambra, DESIGN). Un campo modificato porta un segno «corretto a
  mano». «Salva» / «Salva comunque» (con errori) / «Salta questo file».
- Template non riconosciuto → la stessa finestra in modalità manuale (§ 6.6) con il motivo in testa.
- Duplicato per hash → rifiutato con il link al cedolino esistente; stesso periodo → scelta «Sostituisci» (cancella il
  vecchio e salva il nuovo) o «Aggiungi come cedolino aggiuntivo» (D-BP14).
- Voci nuove `unclassified` → in revisione un selettore di categoria per codice; la scelta scrive `codeMappings`.

### 11.3 Scheda Cedolini (RF-20…RF-27)

| Tile | Contenuto |
| --- | --- |
| Verdetto | «A novembre ti sono arrivati X €; da gennaio Y € netti su Z € lordi (W%).» + avvisi (RF-27) |
| Esploso (RF-20) | Una riga per mese + totale + riga «Dicembre (stima)»: lordo, ulteriore detrazione, INPS, cassa e altre, IRPEF lorda, detrazioni, IRPEF netta, addizionali (D-BP18), imposte una tantum, netto, entrate fuori busta (v1: nessuna, colonna vuota con «—»), incassato. Click sulla riga → il cedolino (revisione in sola lettura, «Modifica», «Elimina», «Apri PDF») |
| Cascata (RF-21) | Mese scelto: lordo → contributi → IRPEF netta → addizionali → altre trattenute → netto |
| Dove va il lordo (D-BP22) | Sankey del lordo in busta e dei benefit dell'azienda verso netto, imposte, contributi e benefit; pillola «Da inizio anno · Con dicembre (stima)»; sotto 640 px barra a quote |
| Cumulati (RF-22, D-BP23) | INPS, IRPEF, addizionali, netto, straordinari da inizio anno; con più anni, confronto alla stessa data; pillola «Quest'anno · Da sempre» |
| Aliquote (RF-23, D-BP25) | Aliquota media effettiva contro marginale effettiva (§ 9.8) su una barra «su 100 € di lordo», % netto/lordo |
| Benefit (RF-24) | Fondo pensione azienda, cassa sanitaria azienda, buoni pasto (quantità × valore), premi polizza; «retribuzione totale» = netto + benefit |
| Straordinari (RF-25) | Ore e importi per mese, pagati e in banca ore |
| Netto mese per mese (RF-26, D-BP25) | Netto mensile con la pillola «Incassato · Ordinario», detrazioni mensili |
| La RAL negli anni (D-BP26, D-BP27) | Dal secondo anno: RAL per anno, crescita nominale e reale |

Avvisi (RF-27): mese mancante (Q8), quadratura fallita, voce `unclassified`, voce attesa assente (`expectedLines`).

### 11.4 Scheda Anno fiscale (RF-10…RF-19)

| Tile | Contenuto |
| --- | --- |
| Verdetto | «A dicembre il conguaglio ti tratterrà circa X €» o «ti rimborserà circa X €», con la causa principale |
| Reddito | Reddito proiettato (con i mesi usati per l'ordinario), reddito implicito, il messaggio di RF-13 («Il sistema paghe sta **sovrastimando** il tuo reddito di X €: ricevi meno detrazioni, le recuperi a dicembre» o il contrario) |
| Reddito implicito contro proiezione (RF-13) | Grafico per mese, soglie 28/32/35/40k come linee tratteggiate |
| Conguaglio (RF-14, RF-15) | Dovuto, già sostenuto, saldo; scomposizione in cause che somma al centesimo; netto di dicembre stimato; a dicembre «stima contro reale» (RF-16) |
| Addizionali (RF-17) | Regionale e comunale dell'anno, piano delle rate dell'anno dopo; senza residenza: «Indica la residenza al 1° gennaio» con il bottone che apre «Parametri» |
| Marginale (RF-18, RF-19) | «Su 100 € lordi in più te ne restano X €» con la scomposizione; curva 20–50k con il punto di oggi |
| Parametri | Riga chiusa: parametri dell'anno con le fonti (link Normattiva), correzioni dell'utente distinte dai default (DESIGN: stimato contro corretto), residenza e addizionali per anno, mappatura dei codici |

---

## 12. Criteri di accettazione (cifre inventate e tonde)

Valori calcolati a mano dai parametri 2026 del § 4. Ogni test riporta i passaggi nel commento sopra l'asserzione
(WORKFLOW.md regola 9).

**E1 — imposta 2026, R = 30.000 €, 306 giorni (1 marzo – 31 dicembre).**
IRPEF lorda = 28.000 × 23% + 2.000 × 33% = 6.440 + 660 = **7.100,00**. Art. 13: (50.000 − 30.000)/22.000 = 0,909090… →
troncato 0,9090 → 1.910 × 0,9090 = 1.736,19; +65 (25–35k) = 1.801,19 annui → × 306/365 = **1.510,04**. Ulteriore: 1.000
(20–32k) × 306/365 = **838,36**. IRPEF netta dovuta = 7.100,00 − 1.510,04 − 838,36 = **4.751,60**.

**E2 — R = 36.000 €, anno intero.** Lorda = 6.440 + 8.000 × 33% = **9.080,00**. Art. 13: 14.000/22.000 = 0,636363… →
0,6363 → **1.215,33** (niente +65: R > 35.000). Ulteriore: 1.000 × 4.000/8.000 = **500,00**. Netta = **7.364,67**.

**E3 — reddito implicito.** Cedolino di 30 giorni con detrazione lavoro dipendente 99,89 € e ulteriore 41,10 €.
99,89 × 365/30 = 1.215,33 → fascia 28–50k senza +65: R = 50.000 − 22.000 × 1.215,33/1.910 = **36.001,45** (la fascia con
+65 dà 36.750 > 35.000: scartata). 41,10 × 365/30 = 500,05 → R = 40.000 − 8.000 × 0,50005 = **35.999,60**. Scarto 1,85 € ≤
50 €: `consistent = true`, `value` = 36.001,45.

**E4 — proiezione.** Ultimo cedolino settembre: `fiscal.A.taxable` = 16.000,00; finestra luglio–settembre con imponibile
ordinario 2.250,00 ciascuno; mesi restanti 3 (ott–dic); `monthlySalary` 2.500,00; assunzione 1 marzo → 10 mesi lavorati;
INPS 9,19%. Tredicesima netta = 2.500 × 10/12 × (1 − 0,0919) = 2.083,333… × 0,9081 = **1.891,88**. R = 16.000 + 3 × 2.250 +
1.891,88 = **24.641,88**.

**E5 — saldo di dicembre.** Con E1 (dovuta 4.751,60): `fiscal.A.netTax` a novembre 4.600,00 e ulteriore pagata
nell'anno 760,00 → sostenuta 3.840,00 → dicembre **+911,60** (trattenuta).

**E6 — causa «imposte una tantum».** R = 30.000 di cui 2.000 di piano azionario imponibile; imposte del piano trattenute
1.000,00. Costo marginale: grossTax(30.000) − grossTax(28.000) = 7.100 − 6.440 = 660,00. Causa 1 = 1.000 − 660 = **+340,00**
trattenuti in eccesso (tornano col conguaglio).

**E7 — addizionali.** R = 30.000, IRPEF netta dovuta > 0, regione inventata con aliquota unica 1,50%, comune 0,80% con
soglia 10.000 €, primo anno (acconto pagato 0). Regionale = **450,00**; comunale = **240,00**; saldo comunale = 240,00;
acconto dell'anno dopo = 240 × 30% = **72,00** in 9 rate marzo–novembre di **8,00**; saldo dell'anno dopo
450 + 240 = 690,00 in 11 rate gennaio–novembre: 10 × **62,73** + **62,70**.

**E8 — marginale.** R = 36.000, INPS 9,19%, addizionali di E7 (2,30% complessivo), Δ = 1.000: contributi 9,19; IRPEF
lorda 29,97; detrazione art. 13 persa 7,89; ulteriore persa 11,35; addizionali 2,09 (per 100 €). **Restano 39,51 €**
(tolleranza ±0,01).

**Parser.** Sui 9 scenari sintetici (§ 13, BP1) l'estrazione coincide **campo per campo** con i JSON attesi; Q1–Q5 verdi
ovunque, Q6 verde dal secondo mese, Q9 verde. Sui PDF reali (suite privata, Mac) l'estrazione coincide con
`expected/*.json` della Library e tutte le quadrature passano.

**Privacy.** Nessun file sotto `__tests__/`, `e2e/`, `scripts/` contiene il codice fiscale delle fixture, l'IBAN, la
matricola o un importo dei JSON reali: un test (`payslipFixturesPrivacy.test.ts`) cerca un elenco di stringhe proibite
letto da `.private/forbidden.txt` quando la cartella esiste, e in ogni caso le cifre di `RETRIBUZIONE MENSILE` dei PDF reali
non devono comparire nel repository.

---

## 13. Step di implementazione (Sonnet 5.5, un thread e una PR in bozza ciascuno)

Ogni step: branch dal `main` del fork, `npx tsc --noEmit`, lint mirato, Vitest dei file toccati; la CI esegue il resto.
Gli step con UI chiudono con `perf:build` + `perf:budget` sul Mac (WORKFLOW.md regola 10). In ordine:

### BP1 · Fondamenta: tipi, strato PDF, fixture sintetiche

- `types/payslip.ts` (§ 5); `lib/payslips/pdfText.ts`, `italianNumber.ts`, `columns.ts` (§ 6.1–6.3).
- `scripts/payslips/extractLayout.mts` (gira **una volta**, sul Mac o nel cloud con lo zip della Library in una cartella
  temporanea): dal PDF reale anonimizzato di novembre produce `__tests__/fixtures/payslips/intesa-layout.json` con le sole
  etichette (posizione, testo) e le «caselle» degli importi (bordo destro, y, sezione, riga, colonna). **Esclusi**: ogni
  valore di testata (CF, nomi, date, IBAN, matricola, posizioni INPS/INAIL, C.I.D., codice a barre) e ogni importo.
- `scripts/payslips/generateFixtures.mts` + `__tests__/fixtures/payslips/scenarios.ts`: 9 scenari sintetici (marzo–
  novembre di un anno), cifre inventate e tonde (stipendio 2.500,00, INPS 9,19%, cassa 25,00…), coerenti con Q1–Q9 per
  costruzione, che riproducono le particolarità della tabella sotto. Escono `cedolino_YYYY-MM.pdf` (pdf-lib,
  devDependency nuova, `StandardFonts.Courier` 8 pt, importi allineati a destra sulla casella) e `cedolino_YYYY-MM.json`
  atteso. Testata con dati inventati (`RSSMRA80A01H501U`, «MARIO ROSSI», IBAN `IT00X…`).
- `.gitignore`: `/.private/`. Suite privata `__tests__/payslipsPrivate.test.ts` con `describe.skipIf(!existsSync('.private/fixture_buste_paga'))`.

| Scenario | Deve riprodurre |
| --- | --- |
| 03 | primo mese: niente fondo né cassa, riga A = M, figurativo negativo (`4CLT`), TFR a Tesoreria con lordo/netto |
| 04 | cassa sanitaria doppia (due mesi), `4CD6` in trattenute, ticket riferiti a due mesi prima |
| 05 | mese di 31 giorni |
| 07 | incapienza (netto 0, `NETTO INC. MC` > 0), piano azionario: `9260` trattenuta, `923D` e `9252` figurativi; IRPEF lorda A cresce di M + `9260` |
| 08 | `9564` rettifica incapienza (figurativo) |
| 10 | `4110` straordinario in banca ore (quantità × unitario, figurativo) |
| tutti | ticket `2500`/`2501` solo quantità, `9PA2` solo unitario, `91D4`/`91D6` progressivi |

**Accettazione**: `extractPdfText` sui 9 PDF sintetici restituisce gli importi nelle caselle con bordo destro entro 0,5 pt;
`assignColumn` su tutti gli importi delle voci dà la colonna dello scenario; `parseItalianAmount` (tabella di 12 casi,
negativi e quattro decimali); il generatore è deterministico (due esecuzioni, byte uguali); test privacy (§ 12).

**Esito BP1 (08/12/2026, per chi implementa BP2).**

- Layout: `intesa-layout.json` ha etichette, ancore delle colonne delle voci e 79 `fields` (`inps.M.taxable`, `fiscal.A.grossTax`,
  `totals.netPay`, …) con bordo destro e y; 41 sono `derived: true` (nessun importo osservato nei 9 PDF reali: bordo destro
  preso dall'intestazione, da confermare con il primo cedolino che li valorizza). Nei PDF reali gli importi stanno 0–5 pt a
  sinistra del bordo destro dell'intestazione; `scripts/payslips/extractLayout.mts` rifiuta un importo reale che non cade su
  nessun campo.
- `pdfjs-dist` 6 non ha più `isEvalSupported`: non c'è un percorso eval da spegnere, l'opzione non esiste.
- `PayslipData.tfr` ha un campo in più, `year` («TFR A.C.», maturato nell'anno): le colonne della riga TFR sono dieci, § 5 ne elencava nove.
- La riga `A` delle addizionali non esiste nel layout osservato: `surtaxes` ha solo la riga `M`.
- **Q9 e `equityPlanTaxable`**: nei PDF reali l'imponibile della riga M **non** include l'assegnazione del piano azionario (923D), la riga A sì
  (A = precedente + M + 923D). Q9, come scritta in § 7, somma le figurative con `taxable: true` e `equityPlanTaxable` lo è: BP2 deve
  escluderla da Q9 (e dall'imponibile ordinario, D-BP4), altrimenti Q9 è rossa a luglio. Gli scenari sintetici sono costruiti così.
- Le fixture generate (`__tests__/fixtures/payslips/generated/`) sono nel repository, e un test fallisce se non coincidono con quanto
  scrive `npx tsx scripts/payslips/generateFixtures.mts`.

### BP2 · Template Intesa, registro, quadrature, categorie

- `lib/payslips/templates/{index,intesaSanpaolo,intesaSanpaoloCodes}.ts`, `checks.ts`, `categories.ts`, `manualEntry.ts`,
  `lib/payslips/payslipNarrative.ts` (tutte le parole: messaggi delle quadrature, motivi dei problemi).
- **Accettazione**: i 9 scenari → `PayslipData` uguale al JSON atteso (deep equal, importi al centesimo); `detect` ≥ 0,8 su
  tutti e < 0,3 su un PDF sintetico di un altro «datore» inventato; `pickTemplate` con due template finti a pari punteggio →
  `tie`; Q1–Q9 sugli scenari come § 12; per ogni Q un caso rosso costruito alterando di 1,00 € un campo dello scenario;
  importo spostato di 30 pt → `warning` «importo fuori colonna»; sezione fondo assente a marzo → `undefined`, nessun
  problema; IBAN ridotto alle ultime 4 cifre (nessuna stringa IBAN intera nell'output); suite privata verde sul Mac.

**Esito BP2 (08/12/2026, per chi implementa BP3 e oltre).**

- Il template legge i campi dal layout in `lib/payslips/templates/intesaSanpaoloLayout.ts` (copia del `fields` di `intesa-layout.json`, tenuta uguale da un test): righe per linea di base, importo assegnato alla colonna dal bordo destro più vicino (tolleranza 20 pt, D-BP3), fuori tolleranza `warning` «importo fuori colonna». Un foglio traslato in verticale si riallinea sull'etichetta `RETRIBUZIONE MENSILE`.
- `detect` ha **sei** impronte (il § 6.5 ne elencava sei ma parlava di «un quinto»): 5 su 6 = 0,83 passa, 4 su 6 no. Il PDF sintetico non ha il codice fiscale aziendale, quindi sta a 5/6.
- Le voci non mappate danno un `warning` «voce non classificata»; `resolveCategory(employerId, code, settings, mappa)` è pronta per la mappatura dell'utente (BP3/BP6). Il template, puro, usa solo la mappa di Intesa.
- **Q9 e le trattenute di fondo**: sul cedolino reale di aprile `4CD6` (10 € in colonna trattenute) abbassa l'imponibile del mese. Q9 sottrae quindi le voci in colonna trattenute di categoria `pensionFund` o `healthFund`, e `4CD6` passa da `otherDeduction` (§ 8.2) a `pensionFund`; lo scenario sintetico di aprile è stato corretto di conseguenza. `4CLT` è `healthFund` come nel § 8.2 (lo scenario di marzo lo aveva `informative`).
- `manualEntry`: `buildManualPayslip` deriva `totals.deductions`; con `runChecks(…, { manual: true })` Q1, Q2, Q3 e Q9 sono «non verificabili», mai rosse. L'ulteriore detrazione del mese è una voce `ULTD` in colonna competenze.
- Le quadrature leggono `inpsRateRange` da `DEFAULT_INPS_RATE_RANGE` (9,0–9,5%): diventa un parametro d'anno con il motore (BP4).
- Suite privata: i 9 cedolini reali coincidono con `expected/*.json` campo per campo e Q1–Q9 passano concatenate. A luglio (netto 0) il PDF reale non ha l'IBAN: `ibanLast4` resta `undefined`.

### BP3 · Persistenza, regole, backup

- `lib/services/payslipService.ts`, query key e hook (`lib/hooks/usePayslips.ts`), esclusione dalla cache persistita,
  regole § 10.3, `scripts/lib/backup/registry.ts`, test delle regole in `__tests__/rules/payslips.rules.test.ts`.
- **Accettazione** (`npm run test:rules`): il proprietario legge/scrive i suoi; un membro dell'account condiviso (`canAccess`
  vero) **non** legge i cedolini del proprietario; un utente non ammesso è rifiutato; `payslipFiles` oltre 900.000 byte
  rifiutato; `update` di un file rifiutato; `userId` immutabile. Vitest: `savePayslip` scrive file e cedolino nello stesso
  batch (fake), `deletePayslip` li toglie entrambi; `findDuplicates` per hash e per periodo; `backupRegistry.test.ts`
  verde. **Pubblicare le regole a mano** dopo il merge (nota nella PR).

**Esito BP3 (08/12/2026, per chi implementa BP4 e oltre).**

- `lib/services/payslipService.ts` (client SDK, solo filtri di uguaglianza: nessun indice; ordine e filtro per anno in memoria) e `lib/hooks/usePayslips.ts`. `uid` è quello di chi è collegato (`useAuth().user.uid`), mai l'`ownerId` dell'account.
- `savePayslip(uid, draft, upload?, employer?)`: file + cedolino (+ datore nuovo in `payslipSettings`) in **un batch**; senza `upload` (inserimento manuale) scrive solo il cedolino. Un PDF sopra 900.000 byte è rifiutato prima di scrivere, con un messaggio per l'utente («salva senza il PDF»). `findDuplicates` fa due query (hash; datore + periodo) e restituisce i duplicati per periodo ordinati per `sequence`. `updatePayslipSettings` scrive solo i campi passati (`mergeFields`).
- **Esclusione dalla cache persistita**: le chiavi `payslips`/`payslipSettings` (`queryKeys.payslips`, `queryKeys.payslipSettings`) **non sono** in `PERSISTED_QUERY_PREFIXES`, quindi non raggiungono mai IndexedDB (allowlist); lo tiene `persistCache.test.ts`. Chi aggiunge una chiave nuova non deve metterla sotto un prefisso persistito.
- Regole in `firestore.rules` come § 10.3; suite `__tests__/rules/payslips.rules.ts` (il pattern di `vitest.rules.config.ts` è `*.rules.ts`, non `*.rules.test.ts`): proprietario sì, membro delegato (`canAccess` vero) no, estraneo no, utente non ammesso no, file > 900.000 byte no, `update` di un file no, `userId` immutabile, `payslipSettings` non occupabile da un altro uid.
- Registro del backup: `payslips` e `payslipFiles` (`userField`), `payslipSettings` (`docId`); il serializzatore tipato già conserva i `Bytes`. Non esiste uno script `account:remove` di questo ramo da aggiornare: se arriva, deve cancellare le tre collezioni.
- **Da pubblicare a mano** le regole (nota nella PR).

### BP4 · Motore fiscale

- `lib/payslips/tax/{years/2026,params,formulas,impliedIncome,projection,settlement,settlementBreakdown,surtaxes,marginalRate}.ts`.
- **Accettazione**: E1–E8 al centesimo; ogni campo numerico di `2026.ts` ha la sua fonte; `resolveTaxYear(2027)` →
  parametri 2026 con `fallbackFrom: 2026`; una correzione utente (es. secondo scaglione 35%) cambia E2 in 9.240,00 di
  lorda; scomposizione: proprietà «le quattro voci sommano a `pureSettlement` al centesimo» su 50 casi generati con seme
  fisso; proiezione con aumento a metà finestra usa solo i mesi dal cambio; due datori nell'anno → la proiezione risponde
  `multipleEmployers` (D-BP12); R < 20.000 → avviso (D-BP13).

**Esito BP4 (08/12/2026, per chi implementa BP5 e oltre).**

- Moduli in `lib/payslips/tax/`: `years/2026.ts`, `params.ts` (`resolveTaxYear`, `daysInYear`), `formulas.ts`, `impliedIncome.ts`,
  `projection.ts` (`projectAnnualIncome`, tipo `TaxPayslip` = `PayslipData` + `employerId` + `sequence`), `settlement.ts`
  (`estimateSettlement`, `decemberComparison`), `settlementBreakdown.ts`, `surtaxes.ts`, `marginalRate.ts`. Test in
  `__tests__/payslipTax.test.ts` (E1–E8 e le accettazioni di BP4). `TaxYearNumbers`, `TaxYearParams` e `TaxYearOverrides` (parziale
  profondo: una correzione annidata si fonde campo per campo, un array si sostituisce intero) stanno in `types/payslip.ts`.
- **Arrotondamento**: `netTaxDue` arrotonda al centesimo l'IRPEF lorda e ciascuna detrazione rapportata, poi sottrae le cifre
  arrotondate (E1 dà 4.751,60 solo così: senza arrotondare i pezzi verrebbe 4.751,61). Le funzioni `…Raw` non arrotondano e servono
  alla curva marginale (E8).
- **Segno della scomposizione (§ 9.6)**: ogni voce è il suo **contributo** a `pureSettlement` (positivo = trattenuta a dicembre),
  altrimenti le quattro non sommano. La causa 1 di E6 vale quindi **−340,00** (340 trattenuti in eccesso, tornano col conguaglio): il
  § 9.6 scriveva la formula col segno opposto, il suo «Negativo = rimborso» e la somma vincolano questo.
- **Mesi restanti nel conguaglio (§ 9.5)**: i mesi fra l'ultimo cedolino e dicembre si trattengono come l'ultimo mese ordinario:
  IRPEF lorda M per mese, detrazioni (art. 13 + ulteriore, che è una competenza) **per giorno** × giorni di calendario restanti, la
  stessa proiezione della causa 2. `pureSettlement = dovuta − sostenuta − trattenute ordinarie dei mesi restanti`,
  `december = pureSettlement + IRPEF ordinaria di dicembre`; con l'ultimo cedolino a novembre `december = dovuta − sostenuta` (E5).
  Così il residuo «Arrotondamenti e altro» è solo arrotondamento su cedolini coerenti (test: < 1 € su 50 casi generati).
- `THIRTEENTH_MIN_DAYS = 15` è una costante di `projection.ts` (opzione `thirteenthMinDays`), non un campo dell'anno: è una
  convenzione di CCNL da confermare con BP9, non una norma. Una tredicesima già pagata nell'anno (voce `thirteenth`) non si somma di
  nuovo. A dicembre (`remaining = 0`) `estimateSettlement` risponde `null`: vale `decemberComparison`.
- `invertEmployment` scarta anche la soluzione **senza** +65 € che cade fra 25.000 e 35.000 € (lì il +65 è dovuto).
- Q7 legge l'intervallo dall'anno del cedolino (`inpsRateRangeFor`, `checks.inpsRateRange`); `DEFAULT_INPS_RATE_RANGE` non c'è più.
  La sua «fonte» in `2026.ts` dice che è una convenzione dell'app, non una norma.

### BP5 · Schizzo della pagina (Opus, breve)

Pagina pubblicata con le due schede a 1440 e a 390, temi Lime Frost e Graphite, sui 9 scenari sintetici; mostra anche la
finestra di revisione. Giorgio sceglie; le scelte entrano qui come D-BP17+ e nel § 11.

**Esito BP5 (08/12/2026).** Pagina degli schizzi <https://claude.ai/artifact/PjQsQij2pH1dfSKKm8so3Z>; scelte e proposte
nel § 3.3 (D-BP17…D-BP27). BP6 e BP7 seguono quel disegno: ordine delle tile, parole e segni di D-BP21. I calcoli nuovi di
D-BP22…D-BP26 (rami del Sankey, «Da sempre», aliquota media, netto ordinario, RAL e crescita reale) sono funzioni pure in
`lib/payslips/summary/` con test Vitest a cifre fatte a mano, in BP7.

### BP6 · Pagina, caricamento, revisione, inserimento manuale

- Rotta, voce di menu, area della vista, scheda Cedolini con il solo Esploso e il verdetto; dialog di caricamento e
  revisione (§ 11.2), manuale, duplicati, classificazione dei codici, rielaborazione **non** ancora.
- **Accettazione**: Playwright sugli emulatori (`e2e/buste-paga.spec.ts`): caricare i PDF sintetici 03 e 04 → due righe
  nell'Esploso con i netti degli scenari; ricaricare 04 → «già caricato»; correggere un campo → segno «corretto a mano»;
  un PDF di un altro datore inventato → modalità manuale; nessuna richiesta di rete oltre Firebase durante l'estrazione
  (`page.on('request')`). `perf:budget` con la voce nuova della pagina (Mac).

**Esito BP6 (08/12/2026).** Guida: `doc/guide/buste-paga.md`. Fatto: rotta, menu, area `bustePaga`, Cedolini (verdetto, celle, avvisi, Esploso), caricamento a coda, revisione con PDF accanto, manuale, duplicati (Sostituisci / aggiuntivo), classificazione dei codici, dettaglio; e2e `e2e/buste-paga.spec.ts` verde nel cloud. Per BP7: `buildExplodedYear`, `buildCedoliniVerdict` e `buildPayslipNotices` sono in `lib/payslips/summary/`; «Lordo» del verdetto è la sola retribuzione; il caricamento di più file ordina per periodo. Resta alla Mac: `perf:build`/`perf:budget` con la voce della pagina (manca in `perf/budget.json`), `mobile:budget`, giudizio visivo.

### BP7 · Dashboard storica e Anno fiscale

- Le tile del § 11.3 e del § 11.4, la riga Parametri con residenza, correzioni e mappatura.
- **Accettazione**: Vitest sulle funzioni di riepilogo che alimentano le tile (cascata, cumulati e «Da sempre», aliquote, netto ordinario, benefit, rami del Sankey che sommano al lordo in busta al centesimo, RAL e crescita reale) con gli
  scenari; Playwright: con i 9 scenari caricati la scheda Anno fiscale mostra il saldo di dicembre calcolato da `settlement`
  sugli stessi dati; senza residenza compare l'avviso; scrivere una residenza fa comparire le rate. `perf:budget`,
  `mobile:census`/`mobile:budget` per la pagina (Mac), giudizio visivo a 1440 e 390.

**Esito BP7 (08/12/2026).** Guida: `doc/guide/buste-paga.md` § BP7. Fatto: scheda Anno fiscale (verdetto, striscia, Conguaglio con le cause che sommano al saldo, Reddito, Implicito contro proiezione, Marginale, Addizionali con le rate, riga Parametri con residenza, fonti, correzioni da ripristinare e mappatura dei codici), «Dove va il lordo» (Sankey e barra a quote), Cascata, Cumulati con «Da sempre», Aliquote, Netto «Incassato · Ordinario», Benefit, Straordinari, La RAL negli anni; funzioni pure con 27 Vitest a cifre fatte a mano; e2e `e2e/buste-paga.anno-fiscale.spec.ts` verde nel cloud. **Non fatto**: la scrittura di `hicp-italy` nel cron serale (PA6: la chiave non è verificata, la RAL legge il documento e dice «non ancora pubblicata» se manca); l'editor delle correzioni numeriche di `taxOverrides`. Resta alla Mac: `perf:build`/`perf:budget` con la voce della pagina (`perf/budget.json`), `mobile:census`/`mobile:budget` (voce in `perf/mobile-budget.json`: `mobileSurfaces.test.ts` è rosso finché manca), giudizio visivo a 1440 e 390 nei due temi, e la composizione tablet (la pagina usa la griglia semplice, non lo «stage» in orizzontale).

### BP8 · Rielaborazione

- «Rielabora» quando `parser` salvato ≠ `parserTag` corrente: rilegge il PDF, mostra le differenze campo per campo,
  esclude i campi in `manualEdits` salvo conferma per campo.
- **Accettazione**: un cedolino salvato con `intesa-sanpaolo@0` e un campo corretto a mano → la rielaborazione propone le
  differenze tranne quel campo; confermando, `parser` diventa `@1` e `manualEdits` resta.

**Esito BP8 (08/12/2026).** Guida: `doc/guide/buste-paga.md` § BP8. Fatto: «Rielabora» nel dettaglio del cedolino (visibile quando il `parser` salvato non è il tag di oggi dello stesso modello e il PDF c'è): rilegge il PDF conservato con il modello che lo aveva scritto (per id), mostra le differenze campo per campo e voce per voce (`lib/payslips/intake/reprocess.ts`, `reread.ts`, `PayslipReprocessPanel`); ogni differenza ha una spunta (accettata di default), un campo in `manualEdits` parte NON spuntato e resta com'è salvo conferma; `parser` passa al tag nuovo, `manualEdits` resta (con il nuovo «letto X»; la spunta cade solo se il lettore ora concorda col valore), il periodo non si sposta mai, le quadrature si ricalcolano. Nulla è scritto prima di «Applica la rielaborazione». Fuori dal piano, su richiesta di Giorgio: il cron serale legge l'HICP Italia dalla BCE e scrive `ecb-rate-cache/hicp-italy` (D-BP27 corretta, PA6 chiuso). Test: 6 Vitest di rielaborazione, 3 del servizio HICP, e2e `e2e/buste-paga.rielabora.spec.ts` (verde nel cloud).

### BP9 · Dicembre (quando c'è il primo cedolino di dicembre)

- Aggiungere il cedolino di dicembre alle fixture private e uno scenario sintetico 12 con tredicesima e righe C; adeguare il
  template (versione +1), il confronto stima contro reale (RF-16), verificare `thirteenthMinDays`.

---

## 14. Roadmap dopo la v1 (il modello non le preclude)

1. **Cashflow** (specificata nel § 21.6, DB3: il netto a pagare aggiorna l'entrata del mese nella categoria collegata): il netto (o il netto + entrate fuori busta) diventa un'entrata di una categoria di `laborIncomeCategoryIds`
   sul conto di accredito, collegata con `linkedExpenseId`; la data è `valueDate`.
2. **Previdenza**: contributo azienda → `PensionContribution.source = 'employer'`, TFR al fondo → `'tfr'`, contributo del
   dipendente → da decidere nella sua spec; `taxYear` = anno del periodo; il fondo si trova da
   `pensionFundDetails.familyMemberId = payslip.familyMemberId`; rispetta `includePensionContributionsInCashflow`.
3. **RAL**: proposta di aggiornare `FamilyMember.grossAnnualIncome` dal reddito proiettato.
4. Piano azionario → registro operazioni; Sell to Cover e 730 → entrate; arretrati con tassazione separata.
5. Simulatore «e se»; Certificazione Unica e 730; altri template (nuovo file in `templates/`, stesso contratto).

---

## 15. Punti aperti

| # | Punto | Quando si chiude |
| --- | --- | --- |
| PA1 | Addizionale regionale: base, residenza di riferimento e rate da verificare su D.Lgs. 446/1997 art. 50 | Ricerca di gennaio 2027 (card ricorrente) |
| PA2 | Parametri 2027 sul nuovo testo unico (D.Lgs. 117/2026): articoli e formule; `formulaSet` nuovo se cambiano | Ricerca di gennaio 2027 |
| PA3 | ~~Cedolino di dicembre: tredicesima, righe C, conteggio dei mesi per la tredicesima~~ chiuso il 18/12/2026 (§ 21.8) | BP9 |
| PA4 | ~~Layout e parole della pagina~~ chiuso da D-BP17…D-BP21 | BP5 (08/12/2026) |
| PA6 | ~~Chiave della serie HICP Italia~~ chiuso in BP8: `HICP/A.IT.N.000000.4D0.AVR` (ricerca dell'08/12/2026, `/mnt/project-files/buste-paga/inflazione-hicp.md`); il cron serale la scrive (fase `hicp-italy`). Il dato 2026 compare dal ~19/01/2027 | BP8 (08/12/2026) |
| PA5 | Contributo del dipendente al fondo: `voluntary` o una natura nuova in Previdenza | Spec dell'integrazione Previdenza |
| PA7 | **Chiuso il 23/12/2026** (D-BP82, § 20: scaglioni del mese insieme allo stipendio). Ritenuta della tredicesima nel cedolino di dicembre (DPR 600/1973 art. 23 c. 2): con gli scaglioni del mese insieme allo stipendio o a parte. Serve solo alla riga facoltativa «con il calcolo mensile» di D-BP31 | BP10, sulla norma (Normattiva dal Mac) e con BP9 |
| PA8 | **Chiuso con BP14** (09/12/2026, art. 1 c. 4 riletto su Normattiva): l'acconto del N+1 usa aliquota e soglia «vigenti nell'anno precedente», cioè di N, per il comune del domicilio al 1° gennaio N+1 (la clausola sulle delibere pubblicate in tempo non è più nel testo vigente) | BP14 |
| PA9 | Segno e natura della voce `4CLT Long Term Care` (figurativa negativa nel primo mese): finché non è chiarita non entra nei benefit | Giorgio, dall'ufficio del personale |
| PA10 | Le azioni vendute con il Sell to Cover sono comprese nel valore assegnato (`923D`)? D-BP32 assume di sì (è il meccanismo del Sell to Cover); un interruttore sull'evento copre il caso opposto | Giorgio, sul deposito titoli |

---

## 16. Revisione sui dati reali (09/12/2026): BP10–BP16

> Giorgio ha rivisto la feature sui suoi cedolini reali. L'estrazione è corretta al centesimo e la stima di dicembre torna
> con un calcolo indipendente; i problemi sono di **convenzioni, etichette e completezza** (A1–A7), più un requisito nuovo
> (B, addizionali di default per 5 città) e un sistema da progettare (C, aggiornamento delle aliquote). Le cifre reali della
> revisione stanno nel thread e nella suite privata (`.private/`, D-BP0); qui solo cifre inventate o aliquote pubbliche.
>
> **Stato**: D-BP29…D-BP39 **prese da Giorgio il 09/12/2026** («ok con tutte le proposte, anche la consigliata di C»).
> Gli step BP10–BP16 partono uno alla volta, in ordine.

### 16.1 Obiettivo

Una sola convenzione per l'IRPEF in tutta la pagina, il piano azionario come evento intero (non solo come costo), i benefit
completi, un'aliquota marginale che si legge e non mostra salti finti, le addizionali calcolate senza che l'utente debba
copiare le aliquote, e un modo di sapere quando un'aliquota cambia.

### 16.2 Perimetro

**Incluso**: A1–A7 della revisione; addizionali di default per Bari, Milano, Padova, Torino, Roma e le loro regioni; la
scelta della residenza da elenco; la progettazione (non l'implementazione) dell'aggiornamento delle aliquote.

**Escluso**: le detrazioni regionali per carichi di famiglia e l'aliquota agevolata per disabili (Piemonte, Veneto); i comuni
oltre i 5 (restano «altro comune», a mano) finché D-BP39 non decide; il registro operazioni per le azioni del piano (roadmap
§ 14.4).

### 16.3 Casi d'uso

| # | Chi | Fa | Ottiene |
| --- | --- | --- | --- |
| CU8 | Dipendente con ulteriore detrazione pagata come competenza | Apre Cedolini | Lordo = sola retribuzione; IRPEF = IRPEF netta − ulteriore, uguale in Esploso, Sankey, Cumulati e Anno fiscale |
| CU9 | Dipendente con un piano azionario | Indica il rimborso del Sell to Cover sul cedolino del mese | Incassato del mese comprensivo del rimborso; nel Sankey il piano è una fonte a sé (imposte, contanti, azioni tenute) |
| CU10 | Chiunque | Sceglie una delle 5 città come residenza al 1° gennaio | Regionale e comunale calcolate con le aliquote del dataset, con la fonte, la data e lo stato («verificato» / «presunto») |
| CU11 | Primo anno di lavoro | Guarda le addizionali dell'anno | «Nessuna trattenuta: primo anno di lavoro», non uno zero senza spiegazione |
| CU12 | Chiunque | Legge la marginale | «Su 100 € in più ne restano X» con contributi, cassa sanitaria e addizionali; curva con l'asse e i salti segnati come punti |

### 16.4 Regole di calcolo

**R1 — Lordo e IRPEF (A1).** Lordo = sola retribuzione (competenze meno l'ulteriore detrazione). IRPEF effettiva del mese =
IRPEF netta M − ulteriore detrazione del mese. L'incassato non cambia. Vale per Esploso, «Dove va il lordo» (le due viste),
Cascata, Cumulati, Aliquote e Anno fiscale. Sostituisce la parte di D-BP22 e D-BP28 che metteva l'ulteriore nel lordo.

**R2 — Il piano azionario come fonte (A2, D-BP32).** Il cedolino del mese del piano porta: valore imponibile assegnato
(`equityPlanTaxable`), quota esente (`9252`, figurativa), imposte trattenute (`equityPlanTax`); l'utente aggiunge il rimborso
del Sell to Cover (importo e data). Allora:
- *netto dello stipendio* = incassato + imposte del piano (le imposte del piano le paga il piano, non lo stipendio);
- *piano* = assegnato (imponibile + esente) → imposte del piano + contanti (rimborso) + azioni tenute (il resto);
- *incassato del mese* = netto dello stipendio − imposte del piano + rimborso (colonna «Entrate fuori busta» dell'Esploso,
  RF-20).
Con l'interruttore «le azioni vendute non sono nel valore assegnato» (PA10) il rimborso diventa una fonte a sé e le azioni
tenute = assegnato − imposte.

**R3 — Costo fiscale del piano (A2, A4, D-BP31).** Costo del piano = `netTaxDue(R) − netTaxDue(R − imponibile del piano)`:
l'IRPEF in più per scaglioni **e** le detrazioni perse perché il piano alza il reddito. È la stessa logica della marginale
(R5), che conta le detrazioni perse. La scomposizione del conguaglio diventa:
1. *Piano azionario* = imposte trattenute − costo del piano;
2. *Detrazioni recuperate* = detrazioni ricevute proiettate − detrazioni dovute sul reddito **senza** il piano;
3. *IRPEF di dicembre e tredicesima* = (cause 3 + IRPEF ordinaria di dicembre del § 9.6), una riga sola;
4. *Arrotondamenti e altro*.
La somma resta `estimate.december` al centesimo (la dimostrazione: i termini delle detrazioni senza il piano si elidono).
«Anno incompleto e scaglioni» sparisce come riga: mescolava un effetto a favore (anno incompleto) e uno contro (tredicesima).

**R4 — Benefit (A3).** Benefit = contributo azienda al fondo pensione, quota azienda del fondo sanitario integrativo, buoni
pasto, premi polizza figurativi imponibili (`4PA0`), **TFR maturato** (come riga a sé, «stipendio differito»), **valore
netto del piano** (assegnato − imposte). Nella stima di dicembre il contributo azienda e il TFR crescono anche sulla
tredicesima, con l'aliquota osservata (`pensionFund.employer / pensionFund.taxable` dell'ultimo cedolino). «Retribuzione
totale» = netto dello stipendio + benefit.

**R5 — Marginale (A5).** Contributi = INPS + la quota del lavoratore al fondo sanitario se è in percentuale della
retribuzione (`healthFund.percent`), entrambi deducibili: `ΔR = Δ × (1 − inps − salute)`. Addizionali solo con la
residenza; senza, la voce dice «non calcolate: indica la residenza», mai 0,00. La curva:
- parte da 20.000 € (sotto, la somma esente del c. 4 è fuori v1, D-BP13);
- è una **pendenza** calcolata su una finestra che non scavalca alcuna soglia nota;
- i **salti** sono punti a parte, con l'importo: le soglie dell'art. 13 c. 1.1 (+65 € oltre 25.000, −65 € oltre 35.000),
  l'ingresso dell'ulteriore detrazione a 20.000 (+1.000 €, sul bordo della curva), la soglia di esenzione comunale, le regole
  speciali regionali (Lazio a 28.000). A 32.000 e 40.000 l'ulteriore cambia pendenza ma non salta. Il «picco a 20.000» di oggi è il salto di 1.000 € dell'ulteriore detrazione spalmato su una
  finestra di 1.000 €: non è un errore del calcolo, è un errore della rappresentazione.

**R6 — Aliquota media e netto su lordo (A6).** Media = (INPS + IRPEF dovuta + addizionali) / (lordo della retribuzione +
imponibile del piano), con dicembre stimato; la quota esente del piano resta fuori dal denominatore (non è reddito
imponibile). Netto su lordo = netto dello stipendio / lordo della retribuzione (D-BP28 con R1 e R2): con il piano fuori
dallo stipendio coincide con il «netto ordinario» nei mesi senza una tantum, e l'etichetta dice «dello stipendio».

**R7 — Addizionali di default (B).** Dataset per anno d'imposta: regioni (scaglioni, regole speciali tipizzate, detrazioni a
fascia) e comuni (aliquota unica o scaglioni, soglia di esenzione), ognuno con fonte, data di raccolta, delibera, stato
`verified | presumed | toVerify`. Regole: anno di competenza e domicilio al 1° gennaio N; saldo in 11 rate gennaio–novembre
N+1; acconto comunale 30% in 9 rate marzo–novembre (aliquota: PA8); primo anno di lavoro = nessuna trattenuta nell'anno N,
mostrata come tale; soglia di esenzione = soglia, non franchigia (sopra si paga su tutto, anche con gli scaglioni);
scaglioni progressivi salvo regola speciale. Regole speciali in v1, solo quelle che servono:
`flatBelow { upTo, rate }` (Lazio: fino a 28.000 € l'1,73% su tutto il reddito) e `deduction { from, to, amount }` (Lazio:
60 € fra 28.001 e 30.000 €).

### 16.5 Fonti verificate il 09/12/2026 (browser del Mac; il cloud non raggiunge i siti)

| Voce | Esito | Fonte |
| --- | --- | --- |
| Piemonte 2026–2027 | **Confermato**: 1,62% fino a 15.000; 2,68% 15–28.000; 3,31% 28–50.000; 3,33% oltre. Il conflitto sulla fascia 15–28k si chiude sul 2,68% | regione.piemonte.it, scheda «Addizionale regionale all'IRPEF», anni d'imposta 2026 e 2027 |
| Lazio 2026 | **Confermato**: tabella generale 1,73 / 3,33 / 3,33 / 3,33; reddito fino a 28.000 € → 1,73% su tutto; fra 28.001 e 30.000 € detrazione di **60 €** (l'anno, non al mese come in un comunicato del Consiglio) | regione.lazio.it, «Addizionale-regionale-2026.pdf» (L.R. 20/2025 art. 2 c. 2–3) |
| Roma 2026 | **Presunto**: il MEF non ha dati 2026; vale l'ultima delibera, 0,9% con esenzione fino a 14.000 € (delibera 186 del 19/12/2024). Il taglio annunciato non è deliberato e, se arriva ora, riguarda con ogni probabilità il 2027 (quindi al più l'acconto, PA8) | finanze.gov.it, ricerca per comune H501 |
| Veneto 2026 | **Confermato**: 1,23% su tutti gli scaglioni (0,90% agevolato per disabili, fuori v1) | regione.veneto.it, «Determinazione dell'addizionale», aggiornata il 12/08/2026 |
| Bari, Milano, Torino, Padova | Coincidono con l'elenco MEF 2025; per il 2026 solo Padova ha una delibera pubblicata, le altre sono «0*» | finanze.gov.it, elenco generale CSV 2025 e 2026 |

Un fatto utile per C: il MEF pubblica **un CSV per anno con tutti i comuni** (≈7.900 righe, aggiornato ogni giorno). Prima del
20 dicembre un comune senza delibera ha `0*`; dopo il 20 dicembre il MEF riporta d'ufficio l'aliquota dell'anno precedente
(per Bari e Roma la conferma 2025 è datata 20/12/2025). Le fasce sono testo libero («Applicabile a scaglione di reddito fino a
euro 28.000,00») e `FLAG_NUOVA = 0` segna i «casi specifici», come Torino e Padova 2025. Per le regioni non c'è un elenco
nazionale leggibile da una macchina: 21 siti e PDF diversi.

### 16.6 Decisioni (prese da Giorgio il 09/12/2026)

| ID | Proposta | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP29 | **R1**: lordo = sola retribuzione, IRPEF = netta − ulteriore, ovunque. Supera D-BP22 (il «lordo in busta» con l'ulteriore) e il denominatore di D-BP28 | Tenere l'ulteriore nel lordo (la convenzione del cedolino Intesa) | Fiscalmente l'ulteriore è una detrazione dall'imposta lorda (L. 207/2024 c. 6); oggi la pagina la tratta in tre modi |
| D-BP30 | **Il piano azionario è una fonte a sé** (R2; le imposte nel grafico e «azioni tenute» superate da D-PA1, D-PA2, § 18): le sue imposte escono dallo stipendio; il rimborso del Sell to Cover si scrive a mano sul cedolino del mese (`Payslip.offPayslip[]`, mai toccato da Rielabora) | Un nodo «Piano azionario» che somma azioni e rimborso dentro il lordo; il rimborso come entrata di Cashflow | Così il netto su lordo dello stipendio è uno solo (A6 si risolve da sé) e il piano non sembra una perdita |
| D-BP31 | **Costo del piano con le detrazioni perse** (R3) e scomposizione in quattro righe (la ripartizione delle prime due superata da D-PA4, § 18; il costo resta nel blocco del cedolino) | Costo = solo IRPEF lorda in più (la proposta della revisione, A4: il piano «costa» meno e le detrazioni recuperano di più) | È la stessa definizione della marginale (A5). Le due versioni danno lo stesso saldo e la stessa riga «dicembre e tredicesima»: cambia solo quanto del conguaglio si attribuisce al piano |
| D-BP32 | Le azioni vendute con il Sell to Cover sono comprese nel valore assegnato; un interruttore sull'evento per il caso opposto (PA10) | Sommare sempre azioni e rimborso | È il meccanismo del Sell to Cover; sommarli conterebbe due volte le azioni vendute |
| D-BP33 | **Benefit completi** (R4); «Fondo sanitario integrativo – quota azienda» con il cedolino da cui viene e la quota del lavoratore letta da `healthFund.percent`; `4CLT` fuori finché PA9 non è chiuso | Mostrare `4CLT` con il segno stampato | Un benefit con il segno sbagliato è peggio di uno assente |
| D-BP34 | **Marginale come pendenza + salti** (R5), da 20.000 €, con l'asse verticale | Tenere Δ = 1.000 € e solo smussare | Il Δ fisso trasforma ogni salto in un falso picco di 1.000 € di larghezza |
| D-BP35 | **Media con il piano al numeratore e al denominatore** (R6); «Netto su lordo dello stipendio» | Mostrare due netti su lordo | Con D-BP30 i due coincidono; una base unica per media e netto |
| D-BP36 | **Addizionali di default nel codice** (`lib/payslips/tax/surtaxes/2026.ts`, come i parametri IRPEF di D-BP7), la residenza salvata come **riferimento** (`{ preset: 'A662' }`) o come aliquote a mano (`{ manual: {...} }`). Supera D-BP16 | Copiare le aliquote del preset nel documento dell'utente | Un riferimento segue gli aggiornamenti del dataset (C); una copia li perde senza dirlo |
| D-BP37 | **Primo anno di lavoro** come dato della residenza dell'anno (`firstYearOfWork`), proposto dall'app quando l'anno N non ha addizionali trattenute e non c'è un cedolino dell'anno N−1 | Dedurlo dall'acconto comunale a 0 (oggi) | L'acconto a 0 ha altre cause (comune senza addizionale, reddito sotto soglia) |
| D-BP38 | **Completezza AFU (A7)**: riga «dicembre (stima)» e totale anno nell'Esploso; un segno di stato delle quadrature sulla riga dell'Esploso (nel dettaglio le chip ci sono già); `expectedLines` con codice **o descrizione** e mesi, avviso «voce attesa assente»; valori sulle barre della Cascata | Solo l'avviso generico di mese mancante | Il caso reale (festività non pagata) non lascia una voce da confrontare: serve dire che cosa ci si aspetta |

### 16.7 C — Aggiornamento delle aliquote: alternative

Requisiti di Giorgio: dataset versionato con fonte e stato; controllo periodico; modifica **proposta, non applicata**;
ricalcolo e avviso quando cambia un'aliquota già usata; «aliquote aggiornate al gg/mm/aaaa» e badge «presunto».

**Dove vive il dataset**

| | C1 · file nel repository (consigliata) | C2 · documento Firestore modificabile dall'interfaccia | C3 · file + correzioni in Firestore |
| --- | --- | --- | --- |
| Come | `surtaxes/{anno}.ts` come i parametri IRPEF; un aggiornamento è una PR | `surtax-rates/{anno}`, scritto da un amministratore | Il file è la base, Firestore tiene le correzioni approvate |
| Pro | Storia, revisione e test gratis (git); un test vincola i valori; pubblico non è un problema (dati pubblici) | Nessun deploy; il job può scrivere le proposte nello stesso posto | Aggiornamento senza deploy, base versionata |
| Contro | Un aggiornamento richiede un merge e un deploy (minuti, da main) | Un ruolo «amministratore» che l'app non ha; regole, backup e versioni da costruire | Due fonti da tenere allineate; il caso raro (una delibera in corsa) non vale la complessità |

**Come gira il controllo**

| | K1 · GitHub Action mensile che apre una PR (consigliata) | K2 · cron serale di Vercel | K3 · controllo assistito (card Todoist ricorrente + thread) |
| --- | --- | --- | --- |
| Come | Il 1° del mese (e il 21 dicembre) scarica il CSV MEF degli anni N e N+1, confronta i comuni del dataset e apre una PR con le differenze e lo stato; per le regioni confronta l'impronta delle 5 pagine ufficiali e apre una **issue** «la pagina della Regione X è cambiata: rileggi» | Una fase del cron serale scrive le proposte in Firestore | Come per l'Esposizione (D-RA8): un promemoria e un thread che legge le fonti |
| Pro | Deterministico, gratis su un repository pubblico; l'approvazione è il merge che Giorgio fa già; un cambio di formato del CSV (intestazioni diverse) apre una issue invece di una PR sbagliata | Il cron esiste già (HICP, ancore BCE) | Zero codice; un umano legge anche le regole speciali |
| Contro | Le regioni restano un controllo umano (solo il «qualcosa è cambiato»); va abilitato «Allow GitHub Actions to create pull requests» nelle impostazioni del repository | Serve C2 o C3 per scrivere; un'approvazione dall'interfaccia da costruire; il server legge un sito esterno ogni sera per un dato che cambia una volta l'anno | Dipende dalla memoria; le delibere di fine anno (20 dicembre) cadono nelle feste |

**Copertura**

| | V1 · le 5 città + «altro comune» a mano (consigliata ora) | V2 · i comuni di residenza degli utenti | V3 · tutti i comuni |
| --- | --- | --- | --- |
| Pro | Il dataset resta piccolo e ogni riga è verificata | Copre chi usa l'app | L'utente sceglie il suo comune da un elenco; il CSV MEF li ha già tutti |
| Contro | Un amico fuori dalle 5 città scrive le aliquote | L'Action non vede Firestore (servirebbe la chiave Admin nella CI): la lista va tenuta a mano, e dice dove vivono gli utenti in un repository pubblico | 7.900 comuni: i «casi specifici» (`FLAG_NUOVA = 0`) e le fasce in testo libero vanno lette a mano o restano «da verificare»; un file di ≈300 KB da caricare solo in Parametri |

**Ricalcolo e avviso (con qualunque scelta)**: per D-BP9 tutto si ricalcola già in lettura. Per dire «le addizionali passano da
X a Y» la pagina ricorda la versione del dataset e il totale che ha mostrato (`payslipSettings.surtaxSeen[anno] = { version,
total }`); con una versione nuova e un totale diverso mostra l'avviso una volta, e «Ho visto» aggiorna il ricordo. Il badge
«presunto» e la data vengono dal dataset.

**D-BP39 (presa da Giorgio il 09/12/2026)**: **C1 + K1 + V1** — dataset nel repository, GitHub Action mensile (e il 21
dicembre) che apre una PR per i comuni e una issue per le regioni, copertura delle 5 città più «altro comune» a mano. V3 (tutti
i comuni, dallo stesso CSV, con i casi specifici marcati «da verificare») è il passo successivo quando entrano gli amici.
Scartate: C2/C3 (un ruolo amministratore e una seconda fonte da tenere allineata), K2 (il cron serale per un dato annuale,
e un'approvazione dall'interfaccia da costruire), K3 (dipende dalla memoria, le delibere cadono nelle feste), V2 (l'Action
non vede Firestore, e la lista direbbe dove vivono gli utenti in un repository pubblico).

### 16.8 Criteri di accettazione (cifre inventate o aliquote pubbliche)

**E9 — lordo e IRPEF (R1).** Un mese: competenze 2.580,00 di cui ulteriore detrazione 80,00; IRPEF netta M 450,00. Lordo
**2.500,00**; IRPEF effettiva **370,00**; l'incassato non cambia. Sankey: la somma dei rami = 2.500,00 al centesimo.

**E10 — costo del piano (R3).** Anno intero, R = 30.000 € di cui 2.000 di piano imponibile, imposte del piano trattenute
1.000,00. `netTaxDue(30.000)` = 7.100,00 − 1.801,19 − 1.000,00 = 4.298,81; `netTaxDue(28.000)` = 6.440,00 − 1.975,00 (1.910
+ 65) − 1.000,00 = 3.465,00. Costo del piano **833,81** (contro 660,00 della sola IRPEF lorda di E6); riga «Piano azionario»
= 1.000,00 − 833,81 = **+166,19 a tuo favore**. Le quattro righe sommano al saldo al centesimo (test di proprietà sui 50 casi
generati di BP4).

**E11 — marginale con la cassa sanitaria (R5).** R = 36.000, INPS 9,19%, cassa 1,10%, addizionali di E7: contributi
**10,29**; IRPEF lorda 29,60; art. 13 persa 7,79; ulteriore persa 11,21; addizionali 2,06. **Restano 39,04 €** (±0,01).

**E12 — salti (R5).** Con i parametri 2026 la curva elenca un salto di **−65 €** a 35.000 € e di **+65 €** a 25.000 €, e
nessun punto della curva supera 100 € né scende sotto 0.

**E13 — addizionali a scaglioni (R7, aliquote pubbliche).** R = 40.000 €, Torino-Piemonte 2026: regionale 15.000 × 1,62% +
13.000 × 2,68% + 12.000 × 3,31% = 243,00 + 348,40 + 397,20 = **988,60**; comunale (soglia 11.790 superata, progressiva)
28.000 × 0,8% + 12.000 × 1,1% = **356,00**; acconto 30% = **106,80** in 9 rate: 8 × 11,87 + **11,84**; saldo 1.344,60 in 11
rate: 10 × 122,24 + **122,20**.

**E14 — Lazio (R7).** R = 27.000: **467,10** (1,73% su tutto). R = 29.000: 15.000 × 1,73% + 14.000 × 3,33% − 60 = 259,50 +
466,20 − 60,00 = **665,70**. R = 31.000: 259,50 + 532,80 = **792,30** (nessuna detrazione).

**E15 — primo anno.** Residenza 2026 con `firstYearOfWork: true`: nell'Esploso la colonna Addizionali dice «primo anno»;
le rate del 2027 si calcolano lo stesso.

**Suite privata (Mac).** Sui cedolini reali di Giorgio: i valori attesi della revisione (lordo, IRPEF pagata, incassato,
Sankey con e senza dicembre, addizionali con la sua residenza) in `__tests__/payslipsPrivate.test.ts`, letti da
`.private/fixture_buste_paga/review-2026-12.json` (fuori da git).

### 16.9 Step (uno alla volta: toccano gli stessi file)

| Step | Contenuto | Dipende da |
| --- | --- | --- |
| BP10 | R1 + R3 + R6: convenzione del lordo, scomposizione in quattro righe, media e netto su lordo; tutte le tile che li citano | D-BP29, D-BP31, D-BP35 |
| BP11 | R2: il piano come fonte; `offPayslip[]` nel dettaglio del cedolino; colonna «Entrate fuori busta»; Sankey con tre fonti | BP10, D-BP30, D-BP32 |
| BP12 | R4: benefit completi, nomi, tredicesima nella stima | BP11, D-BP33 |
| BP13 | R5: marginale con cassa sanitaria, pendenza e salti, asse, «non calcolate» | D-BP34 |
| BP14 | R7: dataset 2026 delle 5 città, regole speciali, residenza da elenco, primo anno, «aggiornate al» e «presunto» | D-BP36, D-BP37 |
| BP15 | A7: dicembre nell'Esploso, stato quadrature, voci attese, valori sulla cascata | D-BP38 |
| BP16 | C secondo D-BP39 | BP14, D-BP39 |

**Esito BP10 (09/12/2026).** Guida: `doc/guide/buste-paga.md` § «Un lordo e una IRPEF», § Netto su lordo dello stipendio,
§ Aliquota media. Fatto: R1 in `explodePayslip` (Lordo = sola retribuzione, `deductions` con l'ulteriore, `netTax` =
IRPEF netta − ulteriore; addizionali dall'IRPEF netta stampata), che è la fonte di Esploso (colonna «Ult. detraz.» tolta,
«IRPEF netta» → «IRPEF»), Sankey (nodo «Lordo · la retribuzione»), Cascata, Cumulati e Aliquote; R3 in
`breakdownSettlement` (`equityPlan`, `deductions`, `decemberAndThirteenth`, `residual`, più `planCost` e `planTax` per la
nota della riga) con le quattro righe che sommano a `estimate.december`; la riga del piano sparisce senza piano; il
verdetto nomina la più pesante delle prime tre; R6 in `buildRates` (piano al denominatore, `planTaxable`) e `netShareOf`
(denominatore senza ulteriore), etichetta «Netto su lordo dello stipendio». Sui nove scenari sintetici: Lordo 22.500,00,
IRPEF 3.368,74, netto su lordo 72,59%, righe −892,63 / −1.299,54 / +806,85 / 0,00 (in segno motore) = −1.385,32, media
23,835% su 32.083,33. Test: E9 (`payslipExploded.test.ts`), E10 (`payslipTax.test.ts`), proprietà sui 50 casi generati
contro `estimate.december`, e2e `e2e/buste-paga*.spec.ts` verdi nel cloud. Suite privata: i valori della revisione su
lordo, IRPEF e conguaglio vanno ricontrollati sul Mac (`.private/`). Resta alla Mac: giudizio visivo a 1440 e 390
dell'Esploso e del Conguaglio, `perf:build`/`perf:budget`.

**Esito BP11 (09/12/2026).** Guida: `doc/guide/buste-paga.md` § «BP11 — Il piano azionario come fonte». Fatto: R2 con
`Payslip.offPayslip[]` (tipo `sellToCoverRefund`: importo, data, `soldSharesOutsideAssigned` per PA10), scritto dal blocco
«Piano azionario e fuori busta» del dettaglio con il suo «Salva il rimborso» e mai da «Rielabora»; `equityPlanOf`
(`lib/payslips/summary/equityPlan.ts`) per assegnato, imposte, rimborso e azioni tenute; colonna «Fuori busta» nell'Esploso
(Incassato la comprende), passo «+ Fuori busta» nella Cascata, Cumulati e «Incassato» del netto mese per mese con il rimborso,
netto ordinario e netto su lordo senza; «Dove va il lordo» con le fonti retribuzione · piano · (rimborso a sé) · benefit, il
ramo «Netto dello stipendio» = incassato in busta + imposte del piano. Una scelta di dettaglio: un rimborso che supera
assegnato − imposte non rende negative le azioni tenute, l'eccesso è una fonte «Rimborso» e il dettaglio lo segnala. Sui nove
scenari senza rimborso: piano 5.500,00 → imposte 2.500,00 + azioni tenute 3.000,00; netto dello stipendio 16.333,51 (72,59%
del lordo, la cifra del netto su lordo). Con un rimborso inventato di 2.400,00 a luglio: azioni tenute 600,00, incassato di
luglio 1.717,17. Test: `__tests__/payslipEquityPlan.test.ts`, e2e `e2e/buste-paga*.spec.ts` verdi nel cloud. «Retribuzione
totale» dei Benefit conta l'incassato con il rimborso: la ridefinisce BP12 (R4: netto dello stipendio + benefit, con il
valore netto del piano). Resta al Mac: suite privata con il rimborso reale, giudizio visivo a 1440 e 390 del Sankey a tre
fonti e del blocco nel dettaglio, `perf:build`/`perf:budget`.

**Esito BP12 (09/12/2026).** Guida: `doc/guide/buste-paga.md` § «BP12 — Benefit completi». Fatto: R4 con i benefit come rami
di «Dove va il lordo» (`grossFlow.ts`: `policyPremiums` dalle voci `taxableBenefit` figurative, `tfr` da `tfr.month`), la
tile «Benefit dell'azienda» (`buildBenefits` legge gli stessi rami e aggiunge il valore netto del piano, che nel Sankey resta
fonte a sé), «Retribuzione totale» = netto dello stipendio + benefit, la quota azienda del fondo sanitario con i cedolini da cui
viene e la quota del lavoratore da `healthFund.percent`, nel Sankey «Fondo sanitario integrativo – tua quota / quota azienda»;
nella stima di dicembre contributo azienda e TFR all'aliquota osservata sull'ultimo cedolino × (stipendio + tredicesima), nella
tile una riga «Con dicembre (stima)». `4CLT` resta fuori (PA9). Sui nove scenari: benefit 7.646,71 (TFR 1.666,71, piano
3.000,00), retribuzione totale 23.980,22, con dicembre benefit 8.435,39 (fondo +229,17, TFR +339,51). Test: Vitest in
`payslipSummaries.test.ts` (anche un `4PA0` inventato da 120,00 aggiunto nel test, fixture e PDF invariati) e
`payslipEquityPlan.test.ts`; e2e `e2e/buste-paga*.spec.ts` verdi nel cloud. Resta al Mac: suite privata con TFR, fondo
sanitario e benefit reali, giudizio visivo della tile e del Sankey a 1440 e 390, `perf:build`/`perf:budget`, `mobile:budget`
(la riga chiusa ha il nome nuovo).

**Esito BP13 (09/12/2026).** Guida: `doc/guide/buste-paga.md` § «BP13 — La marginale come pendenza e salti». Fatto: R5 in
`marginalRate.ts` (contributi = INPS + cassa sanitaria in percentuale da `healthFund.percent`, `healthRateOf`; la pendenza su
Δ = 1.000 € con i salti tolti dalla finestra; `marginalJumps` per l'ulteriore detrazione a 20.000, la maggiorazione dell'art. 13
a 25.000 e 35.000 e la soglia comunale; addizionali `null` senza residenza) e la tile «Marginale» con l'asse verticale, i salti
come punti etichettati e in parole, «non calcolate: indica la residenza» che apre Parametri. La regola del Lazio a 28.000
aspetta il dataset di BP14. Sui nove scenari senza residenza: 50,87 € su 100, salti +1.000 / +65 / −65. Test: E11 (39,04 €)
ed E12 in `payslipTax.test.ts`, la pendenza a cavallo di 20.000, 25.000 e 35.000 uguale a quella senza soglia, il salto
comunale; e2e `e2e/buste-paga*.spec.ts` verdi nel cloud. Resta al Mac: suite privata (la marginale con la cassa e la residenza
reali), giudizio visivo della tile a 1440 e 390, `perf:build`/`perf:budget`.

**Esito BP14 (09/12/2026).** Guida: `doc/guide/buste-paga.md` § «BP14 — Addizionali di default e residenza da elenco».
Fatto: R7 con il dataset 2026 in `lib/payslips/tax/surtaxes/2026.ts` (il JSON di Giorgio corretto con il § 16.5: Piemonte e
Veneto verificati sulle pagine delle Regioni, Lazio con `flatBelow` e `deduction`, Roma con la fonte MEF H501; Puglia e
Lombardia riletti il 09/12 sulle pagine ufficiali e confermati; Bari, Milano, Torino, Roma «presunti», Padova verificato);
il motore (`surtaxes/index.ts`) con la comunale a scaglioni, la soglia che resta soglia, le regole regionali e l'acconto
secondo l'art. 1 c. 4 (PA8 chiuso: aliquota e soglia di N, comune al 1° gennaio N+1); la residenza come riferimento o a mano
(D-BP36, la forma salvata prima si legge come manuale), l'elenco in Parametri con aliquote in parole, fonti, «Aliquote
aggiornate al» e il badge «presunto», ripetuti nella tile Addizionali; il primo anno di lavoro come dato della residenza,
proposto da `suggestFirstYearOfWork`, «primo anno» nell'Esploso (D-BP37); i salti regionali nella marginale (Lazio −148,19 a
28.000, che comprende 0,19 € dell'art. 13 troncato, e −60 a 30.000). Test: `__tests__/payslipSurtaxes.test.ts` (E13, E14,
E15 e i casi del § 16.5), `payslipTax.test.ts` adattato, suite Vitest completa verde (8.716 test), e2e `e2e/buste-paga*.spec.ts`
verdi nel cloud. Suite privata: un blocco `surtaxes` in `.private/fixture_buste_paga/review-2026-12.json` (residenza, reddito,
attesi) letto da `payslipsPrivate.test.ts`. Resta al Mac: compilare quel blocco e far girare la suite privata, giudizio visivo
di Parametri e della tile Addizionali a 1440 e 390, `perf:build`/`perf:budget`.

**Esito BP15 (10/12/2026).** Guida: `doc/guide/buste-paga.md` § «BP15 — Completezza dell'AFU». Fatto: D-BP38 per intero. L'Esploso
ha la riga «Dicembre (stima)» e «Totale anno (con dicembre stimato)» (stesse cifre di «Con dicembre (stima)» di Dove va il
lordo, la riga quadra al centesimo; IRPEF lorda e Detrazioni di dicembre «—» perché non stimate a parte); un segno di stato
delle quadrature su ogni riga; `expectedLines` con codice **o** descrizione e mesi, l'avviso «Voce attesa assente» e il form
«Voci attese» in Anno fiscale › Parametri; gli importi in euro interi sopra le barre della Cascata. Riferimenti fatti a mano
sui nove scenari: lordo di dicembre 2.500,00 + 2.500,00 × 10/12 = 4.583,33, totale anno 22.500,00 + 4.583,33 = 27.083,33; `4CD6`
stampata solo in aprile manca in 3, 5–11. Test: `__tests__/payslipCompleteness.test.ts` (15), e2e `e2e/buste-paga.spec.ts`
(segno sulle righe) verde nel cloud. Resta alla Mac: giudizio visivo a 1440 e 390 (riga stimata, segno, numeri sulle barre,
form), `perf:build`/`perf:budget` con la voce della pagina, suite privata sui cedolini reali (la riga di dicembre e il caso
reale della festività non pagata come voce attesa).

**Giro Mac di BP10–BP15 (10/12/2026, main c890d748).** Suite privata sui cedolini reali verde (20 test), compreso il blocco
`surtaxes` di BP14 (attesi fatti a mano dalle aliquote pubbliche; residenza, reddito e cifre restano in `.private/`); un test
temporaneo, non committato, ha verificato sui cedolini reali le quattro righe del conguaglio contro `estimate.december`, la
riga di dicembre e il totale anno, il piano di luglio e una voce attesa assente. Il rimborso reale del Sell to Cover non è
nelle fixture: resta da inserire nell'app. Corretti: l'Esploso a 390 scorreva in orizzontale (mese in tre lettere,
«Incassato», margini stretti, la tabella scorre dentro la tessera come riserva), le etichette dei salti della Marginale
sovrapposte a 28.000/30.000 (`placeJumpLabels` con un livello in più e «oggi» riservato), Parametri che non mostrava il comune
salvato se si apriva prima delle impostazioni (rimontato quando arrivano). `perf:budget`: buste-paga 670 → 673 (672,7);
`mobile:budget`: le voci di buste-paga allargate alle due righe nuove dell'Esploso (`doc/guide/prima-schermata-misure.md`
§ Registro). Notato, non corretto: il testo della regionale ripete aliquote uguali su scaglioni contigui (Lazio).

## 17. Revisione UX/UI della pagina (10/12/2026): BU1–BU3

> Giorgio ha chiesto una revisione dell'interfaccia dopo il giro Mac di BP10–BP15. La review (thread «Rivedere la UX/UI
> della scheda Buste paga», solo analisi) è nella Library, `review-buste-paga/README.md` con gli schizzi «oggi / proposta»
> in `review-buste-paga/img/` (WORKFLOW.md regola 8), e nella pagina pubblicata del progetto (sezione «Anno fiscale, tile per
> tile»). Gli schizzi sono il DOM vero dell'app sui **nove cedolini sintetici** (`__tests__/fixtures/payslips/generated/`),
> residenza di prova **Bari** (un comune del dataset, non quello di Giorgio). Ogni cifra di questa sezione viene da lì.
>
> **Stato**: D-BU1…D-BU7 **prese da Giorgio il 10/12/2026** («Ok bene tutto»), D-BU8…D-BU12 lo stesso giorno («Ok approvo
> tutto»), tutte nella versione consigliata. D-BU13…D-BU18 sono scelte di dettaglio di questa specifica: valgono salvo
> obiezione di Giorgio sulla PR. Codice letto: `main` `fe3c6e3` (dopo la PR #287, giro Mac di BP10–BP15).

### 17.1 Obiettivo

La pagina è corretta nei conti; i problemi sono di **posto** e di **nomi**. Dopo BU1–BU3:
- ogni cosa si regola dove la si guarda (la residenza sulla tile che la usa, il resto dietro un ingranaggio della pagina), e
  la riga «Parametri» non esiste più;
- la fonte di un numero sta sotto quel numero, in parole, con il link nominato dalla norma;
- ogni netto ha il suo nome e ogni cifra compare una volta sola nel primo schermo a 1440;
- Anno fiscale mette prima i soldi (dicembre e il 2027) e dopo il perché, e dice «stima» una volta per tile.

### 17.2 Perimetro

**Incluso**: i difetti puri del § 17.4; le proposte R1, R2, R4–R10 e AF1–AF7 della review; la griglia di Anno fiscale
(D-BU9) e quella di Cedolini (D-BU6, D-BU7); le prove (Vitest ed e2e) che ne seguono.

**Escluso**:
- **R3**, gli scaglioni IRPEF del FIRE che leggono `lib/payslips/tax/years/` (D-BU3): task a parte nell'area FIRE
  (`components/settings/TaxBracketsTile.tsx`, `lib/utils/coastFireView.ts`), dopo BU3. Non tocca questa pagina.
- Un editor delle correzioni numeriche dei parametri (`taxOverrides`): non esiste e non nasce qui. Il motore continua a
  leggerle; «Ripristina i valori di default» sparisce con Parametri (R1).
- Nessun dato nuovo, nessun cambio al motore fiscale, alle regole Firestore o al backup: `payslipSettings/{uid}` resta il
  documento delle impostazioni (D-BP6, D-BP7) e i campi sono quelli di oggi (`employers[].monthlyPayments` esiste già,
  D-BP26, e oggi non ha interfaccia).
- La composizione del tablet in orizzontale (già fuori in BP7).

### 17.3 Casi d'uso

| # | Chi | Fa | Ottiene |
| --- | --- | --- | --- |
| CU13 | Chiunque, su Cedolini | Legge il verdetto | Due netti con il loro nome: quanto ha incassato e quanto ha reso lo stipendio, con il netto su lordo |
| CU14 | Chiunque, su Anno fiscale | Vuole cambiare la residenza | Matita sulla tile Addizionali → dialogo «Residenza al 1° gennaio {anno}» con il suo «Salva»; lo stesso dialogo dal link «indica la residenza» della Marginale |
| CU15 | Chiunque | Vuole cambiare mensilità, codici delle voci, voci attese | Ingranaggio nell'intestazione → «Impostazioni delle buste paga», un solo «Salva» |
| CU16 | Chiunque | Si chiede da dove viene il saldo, il reddito, la marginale o un'addizionale | «Fonti e calcolo» in fondo a quella tile: le regole che usa, in parole, con il link alla norma |
| CU17 | Chiunque, a 390 | Scorre le righe chiuse | Ogni riga dice la sua risposta («il 72,6% ti arriva», «824,58 € nel 2027»), non un'etichetta |
| CU18 | Chiunque, nel dettaglio di un cedolino | Legge come è stato letto | «Letto con il modello Intesa Sanpaolo», il periodo come mese, «9 controlli su 9 tornano» |

### 17.4 Difetti puri (BU1, ognuno con il suo test che fallisce senza la correzione, WORKFLOW.md regola 9)

| # | Difetto | Dove | Correzione |
| --- | --- | --- | --- |
| DF1 | La fonte «Controlli» (`checks.inpsRateRange`) è una frase usata come `href`, sotto la parola «Normattiva»: porta a un indirizzo che non esiste | `lib/payslips/tax/years/2026.ts`, `PayslipParameters.tsx` (elenco delle fonti) | La convenzione Q7 non è una fonte normativa: esce da ciò che si mostra (D-BU14); un test vincola che ogni link mostrato sia un `https://` |
| DF2 | «circa 36100 €» senza il punto delle migliaia: il numero è scritto senza formattatore | `PayslipsFiscalYear.tsx` `RedditoBody`; lo stesso `wholeEuro` di `fiscalYear.ts` (verdetto e `describeIncomeGap`) | Un solo formattatore degli euro interi con `useGrouping: 'always'` (D-BU13): «circa 36.100 €», «circa 6.800 €», «circa 1.385 €» |
| DF3 | La striscia di Anno fiscale tocca il bordo del Conguaglio, a 1440 e a 390 | `PayslipsFiscalYear.tsx` (striscia bordata propria) | Sparisce con R5: la `VerdictStrip` dell'app vive nel verdetto (`PageVerdict strip=`) e porta i suoi margini |
| DF4 | «Su 100 € lordi in più» è una stima e non lo dice | `buildFiscalStrip` (`estimated: false`) | La cella dice «stima» come le altre stimate (D-BU17) |
| DF5 | «Salvato con il modello intesa-sanpaolo@1»: un identificatore a schermo | `PayslipDetailDialog.tsx` (riga 195) | BU3, R9: «Letto con il modello Intesa Sanpaolo» (il nome del registro, `templateLabel`) |

DF5 si corregge in BU3 perché tocca il dialogo di R9; gli altri in BU1.

### 17.5 Regole

**U1 — I netti (R4, D-BU4).** Tre cifre, tre nomi, mai una senza il suo:
- **incassato** = la colonna «Incassato» dell'Esploso (sul conto, il rimborso fuori busta compreso): `totals.collected`;
- **netto dello stipendio** = il ramo `salaryNet` di «Dove va il lordo» (incassato in busta + imposte del piano, D-BP30);
- **netto in busta** = la colonna stampata dal cedolino (`r.net`): l'intestazione dell'Esploso passa da «Netto» a «Netto in
  busta».
Il verdetto di Cedolini tiene il titolo di oggi («A novembre ti sono arrivati X.») e la frase diventa: «Da marzo hai incassato
**13.833,51 €**; lo stipendio ha reso **16.333,51 €** netti su **22.500,00 €** lordi, il **72,6%**.» (nove scenari). In
Cumulati «IRPEF pagata» diventa «IRPEF pagata, piano compreso» (5.868,74 = IRPEF dell'Esploso 3.368,74 + imposte del piano
2.500,00).

**U2 — La striscia (R5, D-BU5).** Le due schede usano la `VerdictStrip` dell'app nel `PageVerdict` (`strip=`), con
`select…Strip` puri che leggono le cifre delle tile (The Lifted-Figure Rule, `lib/utils/verdictStrip.ts`): quattro celle,
2 × 2 sotto `tablet:` e in fila da 768, ogni cella apre la sua riga; da `desktop:` non c'è. Le strisce bordate di oggi spariscono.
- Cedolini: Incassato da {mese} → THE tile (Esploso) · Netto dello stipendio → `bustepaga-lordo` · Netto su lordo →
  `bustepaga-aliquote` · Benefit → `bustepaga-benefit`. Sui nove scenari: 13.833,51 · 16.333,51 · 72,6% · 7.646,71.
- Anno fiscale: Saldo di dicembre → THE tile (Conguaglio) · Netto di dicembre → Conguaglio · Reddito proiettato →
  `bustepaga-reddito` · Su 100 € in più → `bustepaga-marginale`. Le tre stimate (saldo, netto di dicembre, reddito) e quella
  della marginale dicono «stima» (D-BU17).

**U3 — Le fonti sul numero (R2, D-BU2).** Ogni tile che calcola con la legge (Conguaglio, Reddito, Marginale, Addizionali)
chiude con `TileMethodNote`: la riga dice che cosa sono le cifre («Stima con i parametri IRPEF 2026, verificati
l'08/12/2026.»), l'azione si chiama «Fonti e calcolo», il popover dice in parole le 3–4 regole che **quella** tile usa,
ognuna con il link nominato dalla norma («TUIR art. 11», «TUIR art. 13», «L. 207/2024, art. 1 c. 6», «D.Lgs. 360/1998,
art. 1»). Nessun identificatore di codice a schermo (`employment.mid.extra` & co.). L'elenco «Le fonti, voce per voce» sparisce.
Il test di oggi «ogni campo numerico ha la sua fonte» resta: cambia la forma delle fonti (D-BU14), non il vincolo.
- Conguaglio: scaglioni (art. 11), detrazione per lavoro dipendente con la maggiorazione di 65 € (art. 13 c. 1 e 1.1),
  ulteriore detrazione (L. 207/2024 c. 6), come si forma il saldo (IRPEF dovuta − già trattenuta, più l'IRPEF ordinaria di
  dicembre; il conto con le parentesi di oggi, `grossTax − employment − further`, sta qui).
- Reddito: la formula del proiettato (imponibile fino all'ultimo mese + mesi restanti × media + tredicesima netta) e come si
  legge il reddito implicito nelle detrazioni (§ 9.3, § 9.4).
- Marginale: le regole del Conguaglio più i contributi deducibili e le addizionali; i salti in parole (`describeJump`), che
  oggi stanno sotto il grafico.
- Addizionali: la delibera della regione e del comune, le aliquote in parole (`describeRegionalRates`,
  `describeMunicipalRates`), «aggiornate al» e la spiegazione di «presunto», le rate (D.Lgs. 360/1998 art. 1 c. 4–5).

**U4 — Le impostazioni sciolte (R1, D-BU1).** La riga chiusa Parametri sparisce (anche da `SECTIONS`/`ROWS_AT_DESKTOP`).
- **Residenza**: la tile Addizionali porta nell'aside «{Comune} · residenza {anno}» e la matita di `PerClasseTile` (32 px con
  il mouse, 44 sul tocco, `aria-label` «Cambia la residenza al 1° gennaio {anno}»); senza residenza il bottone «Indica la
  residenza» di oggi. Matita, bottone e il link «non calcolate: indica la residenza» della Marginale aprono **un** dialogo
  `ResponsiveModal` `width="md"` (560): eyebrow «Addizionali · {anno}», titolo «Residenza al 1° gennaio {anno}», il comune
  con la combobox (R10), il riquadro del comune scelto (aliquote in parole, fonti, «presunto»), «Altro comune» con il modulo a
  mano di oggi, la casella del primo anno di lavoro (D-BP37, con la proposta di `suggestFirstYearOfWork`), «Annulla · Salva».
  Salva scrive solo `residenceByYear[anno]`, come oggi.
- **Il resto**: un ingranaggio nell'intestazione, **prima** di «Inserisci a mano» (icona lucide `Settings2`, outline, a 390
  un'icona come le altre azioni; `aria-label` «Impostazioni delle buste paga»), apre «Impostazioni delle buste paga»
  (`width="lg"`, 720) con quattro sezioni: *Contratto* (mensilità, D-BU16), *Residenze per anno* (sola lettura, una riga per
  anno salvato, «si cambia dalla tile Addizionali di Anno fiscale»), *Codici delle voci* (le mappature di oggi), *Voci
  attese* (il modulo di oggi). Una bozza sola e **un** «Salva» che scrive i campi cambiati con un solo `update`; «Annulla»
  butta la bozza. Le azioni immediate di oggi (cambio categoria che scrive subito, «Aggiungi voce attesa» che scrive subito)
  diventano modifiche della bozza.
- Il dialogo vale per il datore dell'ultimo cedolino; con più datori (raro, D-BP12) una select del datore in testa.
- In demo si apre e si legge, i controlli sono spenti (`useDemoMode`), come oggi.

**U5 — Anno fiscale, tile per tile (AF1–AF7, D-BU8–D-BU12).**
- **Verdetto (AF1)**: il titolo resta. Il sottotitolo dice la causa e basta: quando la causa principale è `deductions` e lo
  scarto del reddito è noto, «Soprattutto per le detrazioni: il sistema paghe ti ha considerato più ricco di circa 6.800 € e
  te ne ha date meno.» (o «meno ricco … te ne ha date di più» con il segno opposto); altrimenti la frase di oggi. Poi «Stima
  sui cedolini fino a novembre 2026.» La data dei parametri passa nella riga di Fonti e calcolo del Conguaglio.
- **Conguaglio (AF2, D-BU10)**: la riga «Arrotondamenti e altro» si mostra solo se non stampa zero (con la stima che non
  spiega una parte resta, con il suo avviso); via il secondo chip «stima» sul saldo (D-BU12) e la didascalia «+ a tuo favore,
  − da pagare…» (le intestazioni delle colonne la dicono). Le tre righe di conto diventano due frasi: «Il conto: IRPEF dovuta
  sull'anno 4.483,42 € − già trattenuta 5.868,74 € = +1.385,32 € a tuo favore.» e «A dicembre ti arriveranno circa
  5.467,45 €: stipendio e tredicesima, meno le trattenute, più il saldo.» (con un saldo da pagare: «… = −X € da pagare.» e
  «… meno il saldo.»). In fondo `TileMethodNote` (U3).
- **Reddito (AF3, D-BU8)**: Reddito e «Reddito implicito contro proiezione» diventano **una** tile da 8 colonne, «Reddito:
  come ti vede il sistema paghe», id `bustepaga-reddito` (l'id `bustepaga-implicito` sparisce). Due cifre formattate,
  «Proiettato 29.334 €» e «Visto dal sistema paghe 36.100 €»; una barra dello scarto «+6.800 € di troppo»; una frase che lega
  lo scarto alla riga del conguaglio («Per questo ricevi meno detrazioni: le recuperi a dicembre, +1.299,54 € nella riga
  Detrazioni recuperate.»); il grafico di oggi con l'area fra le due linee in grigio, le etichette in fondo alle linee al
  posto della legenda staccata, le soglie con il nome (20.000 «entra l'ulteriore», 28.000 «l'art. 13 cala più in fretta»,
  32.000 «l'ulteriore cala», 35.000 «esce il +65 €», 40.000 «ulteriore a zero»); la formula del proiettato in Fonti e calcolo.
- **Marginale (AF4, D-BU11)**: dopo le voci, una riga totale «Vanno via 50,71» (somma delle righe, al centesimo: 9,19 +
  29,97 + 7,89 + 0,00 + 3,66 con la residenza Bari); la cifra grande resta «49,29 €» con «ti restano su 100 € in più».
  L'elenco dei salti in parole passa nel popover (U3); i punti sul grafico restano. In Cedolini › Aliquote «Marginale
  effettiva 50,7%» diventa «Su 100 € in più ti restano 49,29 €» (la stessa cifra, `kept.kept`; il tratteggio della barra
  resta alla posizione di ciò che va via).
- **Addizionali (AF5)**: 4 colonne accanto al Conguaglio (D-BU9). Una frase: «Nel 2027 ti tratterranno 824,58 €: le
  addizionali del 2026 in 11 rate da gennaio e l'acconto comunale in 9 rate da marzo.»; le dodici celle bordate diventano una
  griglia piatta 4 × 3 (mese e cifra, i mesi a zero attenuati); matita e «Bari · residenza 2026» nell'aside (U4); aliquote,
  «aggiornate al» e «presunto» nella riga di Fonti e calcolo (il badge «presunto» resta visibile nella riga, ambra).
- **Righe a 390 (AF6)**: le risposte di U6.
- **Stima (AF7, D-BU12)**: ogni cifra stimata ha il bordo inferiore tratteggiato; il chip «stima» compare **una volta** per
  tile, nell'aside; nessun chip dentro il corpo della tile.

**U6 — Le risposte delle righe chiuse (R7, AF6).** `asideWhenClosed` dice la risposta della tile, non un'etichetta:

| Riga | Oggi | Dopo (nove scenari) |
| --- | --- | --- |
| Dove va il lordo | «22.500,00 € in busta» | «il 72,6% ti arriva» (netto su lordo dello stipendio) |
| Cascata del mese | «novembre 2026» | «1.814 € su 2.500 a novembre» (incassato e lordo del mese, euro interi) |
| Cumulati | «da marzo» | «13.834 € incassati» |
| Netto mese per mese | «ordinario» | «luglio −683 €, gli altri ~1.815 €» (vedi sotto) |
| Reddito | «sovrastimato» | «il sistema paghe ti vede a 36.100 €» (senza reddito implicito: «proiettato 29.334 €») |
| Marginale | «49,29 su 100» | «49,29 € su 100» |
| Addizionali | «rate stimate» | «824,58 € nel 2027» (senza residenza: «serve la residenza») |

Netto mese per mese, sulla vista Incassato: con un mese che si scosta dalla mediana più del 20% «{mese} {cifra}, gli altri
~{mediana}»; con più mesi fuori, «~{mediana} al mese, {n} mesi diversi»; senza, «~{mediana} al mese». Aliquote, Benefit e la
RAL tengono le risposte di oggi.

**U7 — Dicembre stimato nell'Esploso (R8).** Sulla riga «Dicembre (stima)» la cella IRPEF che oggi stampa «−1.385,32» (la
convenzione del motore, + = trattenuta) dice il punto di vista dell'utente (D-BP21 a): «+1.385,32 · conguaglio a tuo favore»
in `text-positive` (con un saldo da pagare «−X · conguaglio da pagare» nell'inchiostro). A 390 la cella «Trattenute −884,11»
della stessa riga diventa «rimborso 884,11» quando le trattenute stimate sono negative. La nota di cinque frasi sotto la
tabella diventa una riga («Un tocco sulla riga apre il cedolino.») più `TileMethodNote` con l'azione «Come si legge» e le
frasi di oggi dentro.

**U8 — La griglia di Cedolini (R6, D-BU6, D-BU7).** Straordinari non è più una tile (`bustepaga-straordinari` sparisce): la
riga «Straordinari» di Cumulati porta un bottone «per mese» che apre un popover con l'elenco di oggi (`buildOvertime`); senza
straordinari la riga dice «nessuno». Terza fila a 1440: Netto mese per mese 8 colonne, Benefit 4. Netto mese per mese parte
su **Incassato** (il luglio con le imposte del piano si vede). Le altre file non cambiano.

**U9 — I dialoghi del cedolino (R9).** Nel dettaglio, «Letto con il modello Intesa Sanpaolo» (il `label` del registro dei
modelli per `parser.split('@')[0]`; «inserito a mano» per `manual`), mai il tag. Il campo Periodo è un `DateField` in
`mode="month"` («luglio 2026»), non un testo `AAAA-MM`. Con tutte le quadrature a posto, una riga «9 controlli su 9 tornano»
con il dettaglio a richiesta (un `<details>` o il popover del metodo); le chip restano solo per i controlli che non tornano.
La sezione fiscale si intitola «Fiscale, riga M (come stampata)» con una riga sotto: «Il cedolino stampa l'ulteriore
detrazione fra le competenze: nell'Esploso è fra le detrazioni e abbassa l'IRPEF.» (D-BP29: sui nove scenari, luglio:
detrazioni 103,33 / IRPEF netta 413,08 stampate, 143,33 / 373,08 nell'Esploso).

**U10 — I controlli dell'app (R10).** Il comune con `searchable-combobox` (oggi 5 comuni più «Altro comune»; pronta per i
comuni di V3, D-BP39); i segnaposto con «es.» («es. 0RLM», «es. festività», «es. 3, 7»); il rimborso del Sell to Cover con
il segnaposto «es. 1.250,00» al posto di «0,00», che sembra un valore.

### 17.6 Decisioni

D-BU1…D-BU12 prese da Giorgio il 10/12/2026, nella versione consigliata (Library `review-buste-paga/README.md` § Decisioni).

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BU1 | **Impostazioni sciolte sulla pagina** (U4): matita sulla tile Addizionali per la residenza; ingranaggio nell'intestazione per mensilità, codici e voci attese | B: una scheda «Buste paga» in Impostazioni; C: tenere la riga Parametri e ripulirla | B rompe The Adjust-Where-You-Look Rule e mette dati privati di chi carica (`payslipSettings/{uid}`, D-BP6) in una pagina dell'account condiviso con il co-titolare; C lascia quattro modi di salvare e una riga legata a un anno per cose che non dipendono dall'anno |
| D-BU2 | **«Fonti e calcolo» su ogni tile che usa la legge** (U3), in parole, link nominati dalla norma; l'elenco completo sparisce | B: come A più l'elenco completo in sola lettura nel dialogo dell'ingranaggio; C: in Impostazioni › Avanzate con gli scaglioni del FIRE | La fonte risponde dove nasce la domanda; un elenco di 26 righe non lo legge nessuno per intero; C allontana la fonte dal numero |
| D-BU3 | **Gli scaglioni IRPEF del FIRE leggono il file della legge, in una task a parte** dopo BU3 (R3) | Lasciare due fonti; togliere la tile dal FIRE | Una legge, una casa (The Home-Page Rule); la correzione a mano resta per chi simula una riforma |
| D-BU4 | **Due netti con il loro nome** nel verdetto, «Netto in busta» per la colonna stampata (U1) | Un solo netto ovunque; togliere la percentuale dalla striscia | Le tre cifre misurano cose diverse e servono tutte; il difetto è che non stanno accanto ai loro nomi |
| D-BU5 | **`VerdictStrip` dell'app, solo sotto `desktop:`** (U2) | Tenere la striscia bordata a ogni larghezza | Coerenza con le altre pagine e nessuna cifra ripetuta a 1440 |
| D-BU6 | **Straordinari è una riga di Cumulati** con il dettaglio per mese (U8) | Tile propria sempre; tile solo con straordinari in ≥ 3 mesi | Oggi la tile è una riga; una regola «solo se» farebbe saltare la griglia da un mese all'altro |
| D-BU7 | **Netto mese per mese parte da Incassato** | Ordinario (oggi) | Ordinario è piatto per costruzione: la tile parte vuota di informazione |
| D-BU8 | **Reddito e Implicito in una tile** da 8, legata alla riga del conguaglio (U5) | Due tile riempiendo il vuoto; togliere il grafico | Dicono una cosa sola; il grafico serve a vedere quando lo scarto è nato |
| D-BU9 | **Prima i soldi**: Conguaglio 8 + Addizionali 4, poi Reddito 8 + Marginale 4 | L'ordine di oggi, Addizionali larga in fondo | Dicembre e il 2027 sono le domande di cassa; il perché viene dopo |
| D-BU10 | **Il conto in due frasi** con le cifre; le parentesi in Fonti e calcolo | Le tre righe di oggi; una tabella a quattro righe | Il conto si legge, non si ricostruisce |
| D-BU11 | **«Su 100 € in più ti restano 49,29 €»** in tutte e due le schede, «Vanno via 50,71» come totale | «Marginale 50,7%» ovunque; lasciare le due forme | Il resto è la cifra che serve per decidere uno straordinario; una forma sola |
| D-BU12 | **Tratteggio per cifra stimata, chip una volta per tile** | Un chip su ogni cifra (oggi); solo il tratteggio | Sette chip non distinguono più; senza chip il tratteggio non ha legenda |

**Scelte di dettaglio di questa specifica** (valgono salvo obiezione sulla PR):

| ID | Scelta | Alternativa scartata | Motivo |
| --- | --- | --- | --- |
| D-BU13 | Un solo formattatore degli euro interi in `lib/payslips/payslipNarrative.ts` (`wholeEuro`, `useGrouping: 'always'`), usato da verdetto, Reddito, risposte delle righe e salti | Correggere solo «circa 36100 €» | `fiscalYear.ts` ha già tre modi di scrivere euro interi; il raggruppamento di default di `it-IT` non mette il punto sotto le 5 cifre e cambia da un ICU all'altro |
| D-BU14 | Le `sources` dei parametri diventano strutturate, `{ law: 'TUIR art. 13, c. 1.1', url, note }` (`TaxSource` in `types/payslip.ts`); la convenzione Q7 diventa `{ convention: '…' }`, letta dai test e mai mostrata | Tenere la stringa «url — nota» e spezzarla a schermo | Il difetto DF1 nasce proprio dallo split della stringa; il nome della norma serve al link (U3) |
| D-BU15 | Le frasi di Fonti e calcolo stanno in un modulo puro, `lib/payslips/summary/fiscalSources.ts` (`describeTileSources(tile, params, residence)`), che cita le chiavi di `sources` di ogni tile | Testo scritto nei componenti | Un test vincola che ogni chiave citata esista e che il testo non contenga identificatori di codice |
| D-BU16 | La mensilità è una `SegmentedPill size="sm"` 12 · 13 · 14 (The Selector-By-Role Rule), salvata in `employers[].monthlyPayments` del datore; assente = 13 (D-BP26) | Un campo numerico libero | Tre valori possibili nei contratti italiani; il campo esiste già e oggi non ha interfaccia |
| D-BU17 | Nella `VerdictStrip` una cifra stimata ha l'etichetta «… · stima» (es. «Saldo di dicembre · stima»); il primitivo condiviso non cambia | Aggiungere un `estimated` a `StripFigure` | Il primitivo serve dieci pagine; due celle di una pagina non valgono un'opzione nuova |
| D-BU18 | La riga «Arrotondamenti e altro» si nasconde solo quando stampa zero; con un residuo non spiegato resta, con il suo avviso | Toglierla sempre | Un residuo vero è un'informazione; uno zero è rumore |

### 17.7 Criteri di accettazione (nove scenari sintetici; residenza di prova Bari dove serve)

Le cifre vengono dal motore già vincolato da BP4–BP15 (E1–E15); qui si prova che la pagina le **dice** come scritto. Ogni
nuova funzione pura ha il suo Vitest con il riferimento fatto a mano nel commento (WORKFLOW.md regola 9); i testi si provano
negli e2e `e2e/buste-paga*.spec.ts`.

**BU1**
- K1 (DF1) In nessuna tile un link mostrato ha un `href` che non inizi con `https://`; il test passa sulle `sources` del 2026.
- K2 (DF2, D-BU13) `wholeEuro(36100)` = «36.100 €», `wholeEuro(6766)` arrotondato a 100 = «6.800 €», `wholeEuro(1385)` =
  «1.385 €» (con lo spazio non separabile prima di €).
- K3 (U1) Verdetto di Cedolini: «Da marzo hai incassato 13.833,51 €; lo stipendio ha reso 16.333,51 € netti su 22.500,00 €
  lordi, il 72,6%.» (13.833,51 + 2.500,00 di imposte del piano = 16.333,51; 16.333,51 / 22.500,00 = 72,59%). Intestazione
  dell'Esploso «Netto in busta»; Cumulati «IRPEF pagata, piano compreso 5.868,74».
- K4 (U2, DF3, DF4) A 390 le due schede hanno una sola `ul[aria-label="Le cifre del verdetto"]`, dentro il verdetto, con 4
  celle (13.833,51 · 16.333,51 · 72,6% · 7.646,71 su Cedolini; +1.385,32 · 5.467,45 · 29.334,38 · 49,29 su Anno fiscale con
  Bari) e ogni cella apre la sua riga; a 1440 nessuna striscia è visibile. Le celle stimate di Anno fiscale dicono «stima».
- K5 (U6) Le risposte a 390 della tabella del § U6, testo esatto.
- K6 (U7) Riga «Dicembre (stima)» dell'Esploso: «+1.385,32 · conguaglio a tuo favore»; a 390 «rimborso 884,11».
- K7 (U5 AF1) Sottotitolo del verdetto di Anno fiscale: «Soprattutto per le detrazioni: il sistema paghe ti ha considerato più
  ricco di circa 6.800 € e te ne ha date meno. Stima sui cedolini fino a novembre 2026.» (36.100 − 29.334 ≈ 6.766 → 6.800).
- K8 (U5 AF2) Conguaglio: nessuna riga «Arrotondamenti e altro» (residuo 0,00), un solo «stima» nella tile, le due frasi con
  4.483,42 − 5.868,74 = +1.385,32 e 5.467,45; la riga di Fonti e calcolo con «verificati l'08/12/2026».
- K9 (U5 AF4, D-BU11) Marginale con Bari: «Vanno via 50,71» = 9,19 + 29,97 + 7,89 + 0,00 + 3,66; cifra grande 49,29 €; in
  Aliquote «Su 100 € in più ti restano 49,29 €» e nessun «Marginale effettiva».
- K10 (U10) Il comune si sceglie con la combobox (la ricerca «bar» trova Bari); i segnaposto «es. …»; il rimborso con «es.
  1.250,00».

**BU2**
- K11 (U4) Nessun elemento «Parametri» nella pagina; la matita della tile Addizionali e il link della Marginale aprono lo
  stesso dialogo da 560; Salva scrive solo `residenceByYear[2026]` (letto dalla porta REST dell'emulatore) e le rate
  compaiono: con il comune di prova dell'e2e di oggi (regionale 1,50%, comunale 0,80% oltre 10.000 €) 440,02 + 234,68, come
  in BP14.
- K12 (U4) L'ingranaggio apre «Impostazioni delle buste paga»; cambiare mensilità a 14, una categoria e aggiungere una voce
  attesa, poi Salva → un solo `update` con i tre campi; Annulla → nessuna scrittura. La RAL negli anni usa 14.
- K13 (U3, D-BU15) Le quattro tile hanno «Fonti e calcolo»; nessun testo a schermo contiene un identificatore di parametro
  (regex sui nomi di `sources`); ogni chiave citata da `describeTileSources` esiste nei parametri dell'anno.
- K14 (U5 AF3, D-BU8) Una tile «Reddito: come ti vede il sistema paghe» con 29.334 € e 36.100 €, «+6.800 € di troppo», il
  rimando «+1.299,54 €» alla riga Detrazioni recuperate, cinque soglie con il nome; nessuna tile «Reddito implicito contro
  proiezione».
- K15 (U5 AF5, D-BU9) Addizionali con Bari: «Nel 2027 ti tratterranno 824,58 €: …»; a 1440 il Conguaglio e le Addizionali
  sulla stessa fila (8 + 4), poi Reddito e Marginale (8 + 4); a 390 l'ordine delle righe è Addizionali · Reddito · Marginale.

**BU3**
- K16 (U8, D-BU6, D-BU7) Nessuna tile Straordinari; in Cumulati «per mese» apre l'elenco; a 1440 Netto mese per mese 8 e
  Benefit 4; Netto mese per mese parte su Incassato (luglio −682,83).
- K17 (U9, DF5) Il dettaglio dice «Letto con il modello Intesa Sanpaolo» e nessun testo contiene `@1`; il periodo «luglio
  2026»; con tutte le quadrature a posto «9 controlli su 9 tornano» e nessuna chip; la sezione «Fiscale, riga M (come
  stampata)» con la riga sull'ulteriore detrazione.

**Ogni task** chiude con il giro Mac (WORKFLOW.md § 3): `perf:build`/`perf:budget` (voce `/dashboard/buste-paga`),
`mobile:census`/`mobile:budget` (le righe chiuse cambiano: via Implicito, Parametri, Straordinari; nuove risposte; la
striscia nel verdetto), il giudizio visivo a 1440 e 390 contro gli schizzi della review. La suite privata (`.private/`) non
cambia valori: si fa girare per vedere che resta verde.

### 17.8 Step (in fila: toccano gli stessi file)

| Step | Contenuto | File principali | Dipende da |
| --- | --- | --- | --- |
| **BU1** | DF1–DF4; U1 (R4), U2 (R5), U6 (R7), U7 (R8), U10 (R10); U5: AF1, AF2, AF4, AF6, AF7. La `TileMethodNote` arriva su Conguaglio e Marginale con l'azione «Come si calcola» (il conto con le parentesi, i salti in parole): BU2 la rinomina e aggiunge le fonti | `cedoliniNarrative.ts`, `fiscalYear.ts`, `payslipNarrative.ts`, `history.ts` (risposte), `PayslipsCedolini.tsx`, `PayslipsFiscalYear.tsx`, `ExplodedTable.tsx`, `decemberRow.ts`, `HistoryTiles.tsx`, `PayslipParameters.tsx` (combobox, segnaposto), `EquityPlanPanel.tsx` | D-BU4, D-BU5, D-BU10–D-BU13, D-BU17, D-BU18 |
| **BU2** | U4 (R1), U3 (R2); U5: AF3, AF5 e la griglia di D-BU9 (togliere Parametri e spostare Addizionali sono la stessa modifica). `PayslipParameters.tsx` si divide in `ResidenceDialog.tsx` e `PayslipSettingsDialog.tsx`; l'e2e `buste-paga.anno-fiscale.spec.ts` passa dalla riga Parametri alla matita | `lib/payslips/tax/years/2026.ts` e `types/payslip.ts` (D-BU14), `fiscalSources.ts` (nuovo), `PayslipsFiscalYear.tsx`, `PayslipHeaderActions.tsx`, i due dialoghi nuovi | BU1, D-BU1, D-BU2, D-BU8, D-BU9, D-BU14–D-BU16 |
| **BU3** | U8 (R6), U9 (R9), DF5 | `PayslipsCedolini.tsx`, `HistoryTiles.tsx`, `PayslipDetailDialog.tsx`, `PayslipFieldsPanel.tsx`, `PayslipReviewDialog.tsx` | BU2, D-BU6, D-BU7 |
| R3 | Gli scaglioni IRPEF del FIRE dal file della legge: **task a parte, area FIRE** | `TaxBracketsTile.tsx`, `coastFireView.ts` | BU3, D-BU3 |

Ognuna: un thread, un branch dal `main` del fork, una PR in bozza; la guida `doc/guide/buste-paga.md` aggiornata nella
stessa PR (le sezioni Parametri, Netto su lordo, BP13 e BP14 citano cose che cambiano), e un «Esito BU#» qui sotto.

**Esito BU1 (10/12/2026).** Guida: `doc/guide/buste-paga.md` § «BU1 — Difetti, netti, striscia, risposte». Fatto: DF1 (`linkableSources`),
DF2 (`wholeEuro`, D-BU13), DF3 e DF4 (la `VerdictStrip` nel verdetto, celle stimate «· stima»), U1, U2, U6, U7, U10, AF1, AF2, AF4,
AF6, AF7; DF5 resta a BU3. Criteri K1–K10 provati (Vitest `payslipBu1`, `payslipSummaries`, `payslipCedoliniNarrative`; e2e
`buste-paga.anno-fiscale` verde nel cloud, Chromium senza il punto dei migliaia a 4 cifre). Scostamenti dalla specifica, per
l'obiezione di Giorgio sulla PR:
- **Netto di dicembre non apre lo stesso id del saldo** (§ U2): due celle con lo stesso `opens` sono vietate da `validateStrip` e
  duplicano la chiave React; apre la frase «A dicembre ti arriveranno…» dentro lo stesso Conguaglio.
- **Le celle della striscia non mostrano i centesimi quando superano nove caratteri** (K4 li dava): è la regola del primitivo
  condiviso (D-BU17: il primitivo non cambia); la tile li tiene.
- **«Netto mese per mese»: la cifra tipica è la media degli altri mesi**, non la mediana di § U6 (K5 chiede «~1.815 €»: media
  1.814,54, mediana 1.814); la mediana serve a decidere chi è «diverso».
- **K4/K5/K9 con Bari** (comune del dataset) non sono nei test: i Vitest usano la residenza di prova a mano (1,50% + 0,80%), i
  cui riferimenti sono nel commento di ogni asserzione (rate 745,10 = 440,02 + 234,68 + 70,40; Su 100 € in più 50,87).
- La combobox del comune cambia l'e2e di Anno fiscale (selezione per ricerca); BU2 lo cambia ancora con il dialogo della residenza.
Da fare sul Mac in un giro unico con BU2 e BU3 (WORKFLOW.md § 3): `perf:build`/`perf:budget` (`/dashboard/buste-paga`),
`mobile:census`/`mobile:budget` (nuove risposte, striscia nel verdetto), giudizio visivo a 1440 e 390 contro gli schizzi, suite privata
`.private/`.

**Esito BU2 (10/12/2026).** Guida: `doc/guide/buste-paga.md` § «BU2». Fatto: U4 (`ResidenceDialog`, `PayslipSettingsDialog`, l'ingranaggio, la riga Parametri via; `lib/payslips/settingsDraft.ts` pura), U3 (`TaxSource` strutturata D-BU14, `fiscalSources.ts` D-BU15, «Fonti e calcolo» sulle quattro tile), AF3 (Reddito e implicito in una tile), AF5 (Addizionali), griglia D-BU9. Criteri K11–K15 provati: Vitest `payslipBu2` (15 casi, riferimenti a mano) e `payslipBu1` aggiornato; e2e `buste-paga.anno-fiscale` (residenza dal dialogo con il preset di Torino e a mano, ingranaggio: Annulla non scrive, Salva scrive mensilità e voce attesa, l'allineamento delle file a 1440), `buste-paga` e `buste-paga.rielabora` verdi nel cloud. Scostamenti dalla specifica, per l'obiezione di Giorgio sulla PR:
- **Le Addizionali tengono una riga con regionale, comunale e acconto** sotto la frase (§ U5 AF5 chiede una frase sola): sono le tre cifre che i test e la lettura dell'estratto usano, e senza la riga si perdono.
- **Senza residenza le Addizionali non hanno «Fonti e calcolo»** (a 1440 i pulsanti sono tre, con la residenza quattro): il riquadro dice già che serve la residenza e le regole dipendono da essa.
- **Il test della cifra «+1.299,54 €» tollera il punto**: `eur` (centesimi) scrive 1299,54 o 1.299,54 secondo l'ICU, come per il resto della pagina; solo `wholeEuro` raggruppa sempre.
- Il titolo lungo «Reddito: come ti vede il sistema paghe» va a capo su tre righe nella riga chiusa a 390: da giudicare nel giro Mac.
Da fare sul Mac in un giro unico dopo BU3: `perf:build`/`perf:budget` (`/dashboard/buste-paga`), `mobile:census`/`mobile:budget` (le righe chiuse di Anno fiscale cambiano: via Implicito e Parametri, nuove risposte), il giudizio visivo a 1440 e 390 (grafico del Reddito con le etichette delle soglie, aside di Addizionali con la matita a 4 colonne, i due dialoghi), suite privata `.private/`.

**Esito BU3 (10/12/2026).** Guida: `doc/guide/buste-paga.md` § «BU3». Fatto: U8 (Straordinari come riga di Cumulati con «per mese», Netto mese per mese 8 + Benefit 4, Netto mese per mese su Incassato), U9 e DF5 (`templateLabel`, il Periodo come `DateField` mensile, «9 controlli su 9 tornano», «Fiscale, riga M (come stampata)» con la sua riga). Criteri K16–K17 provati: Vitest `payslipBu3` (riferimenti a mano), e2e `buste-paga.anno-fiscale` (esteso), `buste-paga` e `buste-paga.rielabora` verdi nel cloud. Scostamenti dalla specifica, per l'obiezione di Giorgio sulla PR:
- **Il campo Periodo modificabile mostra `07/2026`, non «luglio 2026»**: è la forma del `DateField` mensile dell'app (D-CD1); «luglio 2026» è il titolo del dialogo e la lettura del campo quando non si modifica.
- **Le chip dei controlli sono nel DOM anche quando tornano tutti** (dentro un `<details>` chiuso, «Quali controlli»): l'e2e di caricamento le conta, e il dettaglio «a richiesta» di § U9 è proprio quello.
- **K16 «luglio −682,83»**: la fixture ha 2 ore di straordinari in banca, quindi la riga di Cumulati dice «2 ore in banca» + «per mese»; «nessuno» è coperto dal testo, non dall'e2e.
Giro Mac unico per BU1–BU3 (WORKFLOW.md § 3): `perf:build`/`perf:budget` (`/dashboard/buste-paga`: la rotta cambia, via la tile Straordinari e il popover), `mobile:census`/`mobile:budget` (via la riga Straordinari a 390, nuove risposte di BU1/BU2, striscia nel verdetto), giudizio visivo a 1440 e 390 contro gli schizzi (verdetto a due netti, ingranaggio e dialogo delle impostazioni, matita delle Addizionali e dialogo della residenza, Fonti e calcolo sulle quattro tile, tile Reddito con le soglie, titolo lungo di Reddito a 390, griglia 8 + 4 di Cedolini, dettaglio del cedolino), suite privata `.private/`.

**Esito R3 (10/12/2026).** Gli scaglioni IRPEF del FIRE leggono il file della legge (D-BU3, piano A scelto da Giorgio il 10/12). Fatto: `getDefaultCoastFireTaxBrackets(year)` legge `resolveTaxYear(anno)` (ripiego sull'ultimo file), niente più copia in `fireService.ts`; `coastFireTaxBrackets` salvato è una **correzione** solo se diverso da ogni legge con un file (e dai vecchi default 2022): una copia della legge, con qualunque id, si legge come «nessuna correzione» (`isCoastFireTaxBracketsOverride`), così un file 2027 non trova il FIRE congelato su una copia del 2026; niente migrazione scritta in produzione. La tile Scaglioni IRPEF mostra la legge in sola lettura con la fonte e «Fonti e calcolo»; «Simula una riforma» la rende modificabile, «Torna alla legge» scrive `coastFireTaxBrackets: null` (`deleteField()` nel ramo merge, chiave tolta nel ramo replace); un elenco digitato uguale alla legge si salva come «la legge». `PensionOverview` ora legge la stessa lista del FIRE (prima ignorava la correzione e usava sempre i default). Prove: Vitest `fireTaxBracketsLaw` (riferimenti a mano: IRPEF su 40.000 € = 10.400, su 60.000 € = 18.000, con il secondo scaglione al 35% su 60.000 € = 18.440), `fireService` e `settingsDraft` invariati e verdi; suite completa sotto `TZ=Europe/Rome` verde. Nessun valore cambia oggi (stessi scaglioni). Giro Mac: `perf:build`/`perf:budget` (Impostazioni › Avanzate e Previdenza: `fireService` ora importa `lib/payslips/tax/params`), `mobile:budget` di Impostazioni › Avanzate, giudizio visivo della tile a 1440 e 390 con e senza correzione.

**Giro Mac di BU1–BU3 e R3 (10/12/2026, main fa71f32a, fixture `census@example.com`).** Suite privata `.private/` verde (20). Corretto: a 390 la cella di dicembre «rimborso 884,11» su una riga allargava Trattenute e la tabella compatta dell'Esploso (342 px in 316) tagliava Incassato; «rimborso» va a capo come «(stima)» sotto Dicembre (`phoneWithheldText`). `perf:budget`: buste-paga 673 → 688 (687,9; il popover di Radix entra nel JS iniziale con «Fonti e calcolo» e «per mese», circa 9,5 KB gz), traguardi 826, pension 702, settings 676 (R3: `fireService` importa `lib/payslips/tax/params`), `/login` 493 (deriva). `mobile:budget`: buste-paga 11 cifre sopra la piega e 6 fuori dal verdetto ai tre viewport (la striscia nel verdetto), schermi in calo; Impostazioni verde. Tetti confermati da Giorgio («ok vai»), registri in `doc/guide/velocita.md` e `doc/guide/prima-schermata-misure.md`. Giudizio visivo a 1440 e 390: conforme agli schizzi. Note lasciate aperte: il dettaglio del fixture del censimento dice «0 controlli su 0 tornano» (il seed salva `checks: []`); «Simula una riforma» dice «3 scaglioni corretti da te» prima di ogni modifica; la striscia scrive «+1385 €» e «13.834 €» (l'ICU italiano non raggruppa le 4 cifre).

## 18. Piano azionario: il blocco del cedolino e il grafico dei flussi (10/12/2026): PA1

> Giorgio ha letto la documentazione ufficiale del suo piano (nota informativa, scheda di sintesi, KID, ordine di vendita
> Sell to Cover) e ha chiesto di correggere il blocco «Piano azionario e fuori busta» e di uniformare «Dove va il lordo» al
> grafico dei flussi di Analisi spese. La verifica sul codice e sul suo cedolino di luglio 2026 è stata fatta nel thread
> «Correggere il blocco del piano azionario e uniformare il Sankey» (cifre reali nella suite privata `.private/`, mai qui: D-BP0, D-BP15).
> Ogni cifra di questa sezione viene dai **nove cedolini sintetici** (`__tests__/fixtures/payslips/generated/`), con un
> rimborso del Sell to Cover **inventato** di 2.400,00 € a luglio (lo stesso dei test di BP11) e, dove serve, la residenza
> di prova di E7 (regionale 1,50%, comunale 0,80% oltre 10.000 €).
>
> **Stato**: D-PA1…D-PA6 **prese da Giorgio il 10/12/2026** (due card e il messaggio «Ok sul modello con tre correzioni»).
> D-PA7…D-PA10 sono scelte di dettaglio di questa specifica: valgono salvo obiezione sulla PR. Codice letto: `main`
> `558a44f` (dopo la PR #293, giro Mac di BU1–BU3 e R3).

### 18.1 Obiettivo

Il blocco del cedolino dice solo ciò che il cedolino (e il rimborso scritto a mano) permette di sapere: quanto il piano ha
assegnato, quanto la busta ha trattenuto, quanto è tornato in contanti e quanto il piano costa davvero in imposte. «Azioni
tenute» sparisce: chi aderisce a un piano come questo **non tiene azioni**. Le Free, Matching e Scontate sono vendute a
termine e messe in pegno, e il dipendente tiene dei **certificati in lock-up** fino alla scadenza. Il loro valore non si
ricava dal cedolino. Il grafico dei flussi mette le imposte del piano dove il cedolino le trattiene, nella busta, e si
disegna come il Flusso di Analisi spese: stesso componente, stessi font, stesse dimensioni (i colori restano quelli delle
buste paga).

### 18.2 Perimetro

**Incluso**: il blocco «Piano azionario e fuori busta» del dettaglio (`EquityPlanPanel.tsx`); i rami del piano in «Dove va il
lordo» (`grossFlow.ts`); le prime due righe della scomposizione del conguaglio (`settlementBreakdown.ts`), che cambiano
ripartizione con lo stesso totale; il disegno di «Dove va il lordo» a ogni larghezza (`GrossFlowTile.tsx`); la guida e i test.

**Escluso**:
- il **certificato come strumento in Patrimonio** (tipo «certificato in lock-up», ruolo «Non negoziabile», le tre
  valutazioni): Giorgio non lo modella finché non incassa (D-PA6), card in Parcheggio;
- campi per quantità e prezzo delle azioni: il cedolino non li porta e il blocco non li chiede;
- i colori del grafico (Giorgio: «non intendo a livello di colori»);
- Esploso, Cascata, Cumulati, Netto mese per mese: l'incassato con il rimborso non cambia (BP11);
- la tile «Benefit dell'azienda»: il valore netto del piano resta assegnato − imposte (R4, D-BP33), cifre del cedolino.

### 18.3 Come funziona un piano con Sell to Cover (dalla documentazione letta da Giorgio)

1. Le **Free Share** valgono l'anticipo del premio di risultato, esenti (voce figurativa `9252` su Intesa, `equityPlanExempt`).
2. Le **Matching Share** si aggiungono in base al ruolo, imponibili.
3. Le **Azioni Scontate** (fino a 5 volte Free + Matching) si sottoscrivono con uno sconto: lo sconto è un fringe benefit
   imponibile.
4. Le **Azioni Sell to Cover** sono assegnate gratis e vendute subito per pagare le imposte su Matching e sconto: il ricavato
   arriva fuori busta (il rimborso, `Payslip.offPayslip`, BP11).
5. Free + Matching + Scontate sono vendute a termine e date in pegno; con il ricavato la fiduciaria paga le Scontate e
   sottoscrive i certificati (uno per Free + Matching). A scadenza: nozionale × (100% + max(10%, 6 × apprezzamento)),
   il minimo del 10% condizionato a un obiettivo ESG, le Matching ridotte se scatta un trigger di capitale, **tutto perso**
   con dimissioni o licenziamento prima della scadenza.

Il valore imponibile assegnato (`923D`, `equityPlanTaxable`) è Matching + sconto + Sell to Cover; con l'esente fa
l'**assegnato**. Assegnato − rimborso ≈ il valore dei certificati all'emissione: la differenza è solo fra il prezzo di
riferimento delle azioni Sell to Cover e quello a cui sono state vendute. Le imposte (`9260`, `equityPlanTax`) le trattiene
**la busta** e le copre il rimborso: si contano una volta sola, nel netto in busta.

### 18.4 Regole di calcolo

**P1 — Il blocco (D-PA2).** Il blocco «Piano azionario e fuori busta» mostra, nell'ordine:

| Riga | Formula | Luglio sintetico |
| --- | --- | --- |
| Valore assegnato | `equityPlanTaxable + equityPlanExempt`, con «esente X · imponibile Y» sotto | 5.500,00 (esente 500,00 · imponibile 5.000,00) |
| Imposte trattenute in busta | `equityPlanTax` | 2.500,00 |
| Rimborso Sell to Cover | il campo da compilare con la data (BP11, invariato) | 2.400,00 |
| Saldo di cassa del mese | rimborso − imposte trattenute | −100,00 |
| Costo fiscale reale del piano · stima | `netTaxDue(R) − netTaxDue(R − T)` (D-BP31), con «IRPEF A + detrazioni perse B» | 1.607,37 (IRPEF 1.283,43 + detrazioni perse 323,94) |
| Coperto dal rimborso · stima | rimborso − costo: «a tuo carico X» se negativo, «ti restano X» se positivo; poi le addizionali del piano | ti restano 792,63 |
| Imposte del piano restituite a dicembre · stima | imposte trattenute − IRPEF in più per scaglioni (P3) | +1.216,57 |

dove `R` è il reddito dell'anno proiettato (§ 9.4), `T` l'imponibile del piano dell'anno, A = `grossTax(R) − grossTax(R − T)`
e B = costo − A. Le **addizionali del piano** sono la differenza dei saldi a `R` e a `R − T` (regionale + comunale, senza
acconto), scritte «+ circa X di addizionali {anno+1}»; senza residenza «addizionali non calcolate: indica la residenza», mai
0,00. Con la residenza di prova: + circa 115,00 (1,50% + 0,80% di 5.000,00). Le tre righe di stima portano **un solo** chip
«stima» (D-BU12) e cambiano con i cedolini caricati dopo. Il blocco non mostra mai «Azioni tenute», né un valore dei
certificati. L'interruttore «le azioni vendute non sono nel valore assegnato» resta, spento di default (D-PA3).

Spiegazione dell'IRPEF in più (da scrivere così nel commento del test): con `R` = 29.334,38 e `R − T` = 24.334,38 il piano non
sta tutto in uno scaglione: 28.000,00 − 24.334,38 = 3.665,62 € al 23% (843,09) e 29.334,38 − 28.000,00 = 1.334,38 € al 33%
(440,34), totale **1.283,43**. Non è il 33% di 5.000,00. Le detrazioni perse sono 1.607,37 − 1.283,43 = 323,94: sono perse
davvero, nessuna riga del conguaglio le restituisce.

**P2 — Il grafico dei flussi: le imposte del piano le paga la busta (D-PA1).** Le fonti restano quattro (§ 11.3, D-BP30),
cambiano i rami:
- *Lordo* → **Netto in busta** (`collected − offPayslip`, l'incassato senza il rimborso) + **Imposte del piano** (`oneOff`,
  tipo `tax`) + IRPEF + Addizionali + INPS + Fondo sanitario (tua quota) + Altre trattenute. Il totale e il netto su lordo
  dello stipendio non cambiano: netto dello stipendio = netto in busta + imposte del piano (D-BP35, R6);
- *Piano azionario* (assegnato) → **Contanti dal Sell to Cover** (il rimborso dentro l'assegnato) + **Resta nel piano**
  (assegnato − rimborso, tipo `shares`, nota «valore all'assegnazione»). Niente imposte in questa fonte;
- *Rimborso* come fonte a sé solo con l'interruttore acceso (allora *Piano azionario* → Resta nel piano = assegnato) o per
  la parte di un rimborso che supera l'assegnato (un errore di battitura, che il blocco segnala: P4);
- *Benefit dell'azienda*: invariato.

Nei nove scenari senza rimborso: Netto in busta 13.833,51 + Imposte del piano 2.500,00 = 16.333,51 (72,59% del lordo,
invariato); Piano 5.500,00 → Resta nel piano 5.500,00. Con il rimborso di luglio: Contanti 2.400,00 + Resta nel piano 3.100,00.
Il ramo `planShares` («Azioni tenute») e la nota «Le imposte del piano le paga il piano» spariscono; la nota diventa «Le
imposte del piano le trattiene la busta: il netto su lordo dello stipendio le conta come netto.»

**P3 — Le prime due righe del conguaglio (D-PA4).** La scomposizione di `breakdownSettlement` (§ 16.4 R3) cambia ripartizione,
non totale:
1. *Piano azionario* = `grossTax(R − T) − grossTax(R) + imposte trattenute` in segno motore, cioè le imposte del piano
   restituite: **solo l'IRPEF in più per scaglioni** contro la trattenuta;
2. *Detrazioni recuperate* = detrazioni ricevute proiettate − detrazioni dovute sul reddito **con** il piano
   (`estimate.due`);
3. e 4. invariate.

Prova che il totale resta `estimate.december`: con N = G − D, il costo di D-BP31 era (G(R) − G(R−T)) − (D(R) − D(R−T)); le
nuove righe 1 + 2 = G(R) − G(R−T) − trattenuta + ricevute − D(R), le vecchie = costo − trattenuta + ricevute − D(R−T): sono
uguali. Nei nove scenari: Piano +1.216,57 a tuo favore (2.500,00 − 1.283,43), Detrazioni recuperate +975,60, Dicembre e
tredicesima −806,85, saldo +1.385,32 (prima: +892,63, +1.299,54, −806,85). L'indizio della riga del piano diventa
«trattenuti 2.500,00 € sul piano, l'IRPEF in più è 1.283,43 €»; quello delle detrazioni «le detrazioni ricevute contro quelle
dovute sul tuo reddito». Le detrazioni perse non stanno in nessuna riga del conguaglio: le dice il blocco (P1). **Effetto sul
verdetto**: il sottotitolo di Anno fiscale nomina la più pesante delle prime tre (`fiscalYear.ts`), che nei nove scenari
diventa il piano (1.216,57 contro 975,60): il criterio K7 del § 17.7 cambia di conseguenza. La marginale (R5, D-BP34) conta
ancora le detrazioni perse: è una domanda diversa (quanto resta di 100 € in più).

**P4 — Un rimborso troppo grande.** Con l'interruttore spento un rimborso oltre l'assegnato non può venire dal piano:
l'eccesso è la fonte «Rimborso» del grafico e il blocco dice «Il rimborso supera di X il valore assegnato: controlla
l'importo, o accendi l'interruttore se le azioni vendute sono fuori dal valore assegnato.» Prima la soglia era assegnato −
imposte; ora è l'assegnato. `EquityPlanCents` perde `kept` e guadagna `remaining` (assegnato − rimborso dentro, mai sotto
zero) e `cashBalance` (rimborso − imposte).

**P5 — Il disegno del grafico come il Flusso di Analisi spese (D-PA5, D-PA7, D-PA8).** Oggi «Dove va il lordo» è un SVG fatto
a mano (`GrossFlowTile.tsx`: nodi da 12 px, etichette 13–14 px su una riga, viewBox 1000 scalato), mentre il Flusso di Analisi
è la variante `thin` di `CashflowSankeyChart` (nivo). Dopo PA1 il grafico delle buste paga **usa lo stesso disegno**:
- un primitivo condiviso `components/ui/charts/thin-sankey.tsx` (D-PA7) con quello che oggi la variante `thin` fissa in
  `CashflowSankeyChart.tsx`: `ResponsiveSankey` con `align="start"`, nodi da 4 px, spaziatura 34, bordo 0, raggio 2, nastri
  a gradiente (`enableLinkGradient`), opacità 0,22 chiaro / 0,5 scuro (0,4 / 0,72 al passaggio), `multiply` in chiaro e
  `normal` in scuro, `linkContract` 0, margini 24 · 170 · 24 · 170, altezza `resolveThinSankeyHeight` (almeno 520, 44 px per
  nodo della colonna più affollata + 48), ingresso `chartReveal` (o `fadeVariants` con il movimento ridotto) e lo strato di
  etichette su due righe: il nome a 12 px nell'inchiostro, poi «importo · quota» a 11 px `font-mono tabular-nums` nel
  muted, con l'alone del colore della card. Il primitivo prende nodi, archi, il colore per nodo, la base della quota per nodo
  e il peso del nome (600 sulle fonti delle buste paga, come lo strato 2 di Analisi). Analisi passa al primitivo **senza
  cambiare un pixel** (la variante `classic` resta in `CashflowSankeyChart`);
- importi **in euro interi** nel grafico (`cachedFormatCurrencyEUR(v, true)`, come Analisi) e la quota **intera**; i
  **centesimi** nelle righe (telefono) e nel tooltip (D-PA5);
- la quota di un ramo è sulla sua fonte: sul lordo per lo stipendio, sull'assegnato per il piano, sul totale per i benefit;
- il componente si carica pigro come in Analisi (`lazyComponent` + `preload`), con uno `Skeleton` alto quanto il grafico;
- legenda dei tipi e colori invariati (`COLOR`, `SOURCE_COLOR`: «ti arriva», «resta nel piano», «imposte», «contributi e
  cassa», «benefit fuori busta»);
- **sotto la larghezza** il grafico lascia il posto a barra e righe come in Analisi (D-PA8): la soglia è la larghezza della
  cella, 608 px (`FLUSSO_SANKEY_MIN_CELL`, da esportare e riusare, letta con `useElementWidth`), non più `sm:`. La barra è
  `CompositionBar` sui rami della busta, le righe sono `RankedRows` per fonte con la frase di oggi sopra (`PHONE_INTRO`), i
  centesimi nelle cifre. Se `RankedRows` non scrive i centesimi, prende un formattatore come prop opzionale (default
  invariato).

### 18.5 Decisioni

D-PA1…D-PA6 prese da Giorgio il 10/12/2026.

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-PA1 | **Nel grafico le imposte del piano le paga la busta** (P2): Lordo → Netto in busta + Imposte del piano + …; Piano → Contanti dal Sell to Cover + Resta nel piano (assegnato − rimborso). Supera la parte di D-BP30 e R2 che metteva le imposte nella fonte del piano | Lasciarle nel piano e rinominare il residuo «Azioni tenute» (assegnato − imposte − rimborso) | Il residuo era giusto nei conti ma non è un valore che esiste; così il piano mostra ciò che resta vincolato al valore su cui si sono pagate le imposte, e le imposte stanno una volta dove il cedolino le trattiene |
| D-PA2 | **Il blocco mostra solo dati del cedolino e il costo fiscale** (P1): assegnato (esente · imponibile), imposte trattenute, rimborso, saldo di cassa, costo reale con IRPEF e detrazioni perse, a tuo carico (con le addizionali dell'anno dopo), imposte restituite a dicembre; via «Azioni tenute» | Tenere «Azioni tenute»; mostrare l'effetto sul conguaglio come costo − trattenuta (−892,63 nei nove scenari) | Il dipendente tiene certificati, non azioni, e il cedolino non ne dà il valore; costo − trattenuta non è un movimento di cassa di dicembre |
| D-PA3 | **Interruttore spento di default**, resta per i piani in cui le azioni vendute stanno fuori dall'assegnato (PA10) | Toglierlo | Nel piano di Giorgio le Sell to Cover sono nell'assegnato; un altro piano può non averle |
| D-PA4 | **Conguaglio: piano = trattenuta − IRPEF in più per scaglioni, detrazioni recuperate sul reddito con il piano** (P3). Supera la ripartizione di D-BP31 (non il totale, né il costo del piano, che resta nel blocco) | Tenere D-BP31 (piano = costo con le detrazioni perse − trattenuta) | La riga del piano dice le imposte che tornano davvero; le detrazioni perse sono perse e non devono sembrare «recuperate»; blocco e Anno fiscale dicono la stessa cifra |
| D-PA5 | **Il grafico come il Flusso di Analisi** (P5): stesso componente, font, dimensioni, euro interi nel grafico e centesimi nelle righe; colori delle buste paga | Copiare le misure nello SVG fatto a mano; riusare `CashflowSankeyChart` com'è | Due disegni copiati divergono; il componente di Analisi conosce il budget, il deficit e la Scheda, che qui non esistono |
| D-PA6 | **Il certificato in lock-up non si modella** finché Giorgio non incassa: fuori dal § 18, card in Parcheggio | Uno strumento «certificato in lock-up» in Patrimonio (ruolo «Non negoziabile», valore al nozionale, +10% o all'emissione) | Scelta di Giorgio: la valutazione è incerta fino alla scadenza |
| D-PA7 | Il disegno `thin` diventa un primitivo `components/ui/charts/thin-sankey.tsx`; Analisi lo usa senza cambiare aspetto | Esportare solo le costanti | Le etichette, l'altezza e i nastri sono codice, non costanti |
| D-PA8 | Sotto 608 px di cella barra e righe (`CompositionBar` + `RankedRows`), come Analisi | Tenere `sm:` e le righe fatte a mano | Stessa soglia e stessi primitivi: la tile si comporta come quella di Analisi in una griglia a 4 colonne |
| D-PA9 | Il ramo del piano si chiama «Resta nel piano» con la nota «valore all'assegnazione» | «Certificati», «Azioni tenute» | Il blocco vale per ogni piano con Sell to Cover, che può lasciare certificati o azioni; il nome non promette un valore di oggi |
| D-PA10 | Le addizionali del piano sono la differenza dei saldi a `R` e `R − T` senza acconto, scritte «circa» | Contare anche l'acconto comunale | L'acconto dipende dal reddito dell'anno dopo; è un anticipo, non un costo del piano |

### 18.6 Criteri di accettazione (nove scenari sintetici, rimborso inventato 2.400,00 a luglio)

- PA-K1 (P1) Il blocco di luglio: «Valore assegnato 5.500,00» con «esente 500,00 · imponibile 5.000,00»; «Imposte trattenute
  in busta 2.500,00»; «Saldo di cassa del mese −100,00»; «Costo fiscale reale del piano 1.607,37» con «IRPEF 1.283,43 +
  detrazioni perse 323,94»; «ti restano 792,63»; «Imposte del piano restituite a dicembre +1.216,57»; un solo «stima»; nessun
  testo «Azioni tenute». Con rimborso 1.500,00: saldo −1.000,00, «a tuo carico 107,37».
- PA-K2 (P1, D-PA10) Con la residenza di prova «+ circa 115,00 di addizionali 2027»; senza residenza «addizionali non
  calcolate: indica la residenza».
- PA-K3 (P2) «Dove va il lordo» dell'anno senza rimborso: Netto in busta 13.833,51, Imposte del piano 2.500,00 nella fonte
  Lordo, Piano 5.500,00 → Resta nel piano 5.500,00; il netto su lordo dello stipendio 72,6% (invariato); ogni fonte somma al
  centesimo (il test di oggi). Con il rimborso: Contanti dal Sell to Cover 2.400,00 + Resta nel piano 3.100,00.
- PA-K4 (P4) Interruttore acceso: fonte Rimborso 2.400,00 e Resta nel piano 5.500,00. Spento con rimborso 5.700,00: avviso
  «supera di 200,00 il valore assegnato» e fonte Rimborso 200,00.
- PA-K5 (P3) Conguaglio: Piano +1.216,57, Detrazioni recuperate +975,60, Dicembre e tredicesima −806,85, somma +1.385,32 al
  centesimo; la proprietà sui 50 casi generati contro `estimate.december` resta verde; E10 (§ 12) si riscrive con la nuova
  riga del piano e il riferimento a mano nel commento; il sottotitolo del verdetto nomina il piano (K7 aggiornato).
- PA-K6 (P5) A 1440 il grafico è un `svg` di nivo con nodi alti 4 px di spessore; i nomi a 12 px e le cifre a 11 px
  `font-mono`, «importo · quota» in euro interi con la quota intera (es. «13.834 € · 61%»); stessa altezza minima e stessi
  margini del Flusso di Analisi; il Flusso di Analisi resta identico (gli e2e di Analisi verdi senza modifiche).
- PA-K7 (P5, D-PA8) In una cella sotto 608 px: barra e righe, cifre con i centesimi; a 390 nessun `svg` del grafico.
- PA-K8 Suite privata (`.private/`, solo Mac): i valori reali di luglio di Giorgio nel blocco e nel conguaglio (le cifre
  stanno lì, mai nel repository).

Giro Mac (WORKFLOW.md § 3): `perf:build`/`perf:budget` di `/dashboard/buste-paga` (nivo entra pigro nella pagina: il
chunk iniziale non deve crescere) e di `/dashboard/cashflow` (Analisi sul primitivo), `mobile:budget` delle buste paga, il
giudizio visivo a 1440 e 390 del grafico accanto al Flusso di Analisi e del blocco nel dettaglio, la suite privata.

### 18.7 Step

| Step | Contenuto | File principali | Dipende da |
| --- | --- | --- | --- |
| **PA1** | P1–P5: il blocco, i rami del piano, le prime due righe del conguaglio, il primitivo `thin-sankey` con Analisi sopra, il grafico delle buste paga nel disegno di Analisi, barra e righe sotto 608 px | `equityPlan.ts`, `EquityPlanPanel.tsx` (riceve il costo del piano dal modello dell'anno), `grossFlow.ts`, `settlementBreakdown.ts`, `fiscalYear.ts` (indizi), `GrossFlowTile.tsx`, `components/ui/charts/thin-sankey.tsx` (nuovo), `CashflowSankeyChart.tsx`, `AnalisiTab.tsx` (soglia esportata), `payslipEquityPlan.test.ts`, `payslipTax.test.ts` (E10), `payslipSummaries.test.ts`, `e2e/buste-paga.anno-fiscale.spec.ts` | D-PA1…D-PA10 |

Un thread, un branch dal `main` del fork, una PR in bozza; la guida `doc/guide/buste-paga.md` aggiornata nella stessa PR
(§ Segni, § BP11, § Aliquota media citano le cose che cambiano) e `doc/guide/cashflow-analisi.md` per il primitivo; un
«Esito PA1» qui sotto.

**Esito PA1 (10/12/2026).** Guida: `doc/guide/buste-paga.md` § BP7 (Segni), § BP11 e `doc/guide/cashflow-analisi.md` (il primitivo). Fatto: P1 il blocco del cedolino (`EquityPlanPanel` riceve `planCost` da `buildPlanCost`, `lib/payslips/summary/planCost.ts`; via «Azioni tenute»), P2 i rami (`grossFlow.ts`: Netto in busta + Imposte del piano nella fonte Lordo, Contanti dal Sell to Cover + Resta nel piano nel piano, `GrossFlow.salaryNet` per il netto dello stipendio che resta 16.333,51), P3 `breakdownSettlement` (`planBracketTax`; piano = IRPEF in più − trattenuta, detrazioni sul reddito con il piano), P4 `EquityPlanCents` (`cashBalance`, `remaining`, soglia dell'eccesso = l'assegnato), P5 il primitivo `components/ui/charts/thin-sankey.tsx` con Analisi sopra (`CashflowSankeyChart` thin lo chiama; la variante classic è intatta) e `GrossFlowTile` (grafico pigro da 608 px, barra e righe con i centesimi sotto, nomi dei fondi accorciati nel grafico). Criteri provati: PA-K1, K2, K3, K4, K5, K7 in Vitest (`payslipEquityPlan`, `payslipSummaries`, `payslipTax` E10 riscritto con il riferimento a mano 660,00 − 1.000,00 = −340,00, `payslipGrossFlowTile`), K5/K6 e il Flusso di Analisi in e2e nel cloud (`buste-paga*`, `analisi`, `bundle.lazy` verdi; il Chromium del cloud non raggruppa le migliaia, i regex lo tollerano). Scostamenti dalla specifica, per l'obiezione di Giorgio sulla PR: (1) le tre righe di stima del blocco leggono l'anno intero (R, T e le imposte di tutti i cedolini del piano dell'anno), il rimborso è quello dell'anno (questo cedolino come digitato + gli altri); (2) «Coperto dal rimborso» compare solo con un rimborso digitato; (3) il «valore netto del piano» fra i Benefit resta assegnato − imposte (cifre invariate: 3.000,00); (4) il colore dei nastri dei benefit non ha più l'opacità 0,6 propria (un solo valore per tutti i nastri, come in Analisi); (5) la quota dei rami di Rimborso e Benefit è ora sul totale della loro fonte (prima null). **Giro Mac**: `perf:build`/`perf:budget` di `/dashboard/buste-paga` (nivo pigro: il chunk iniziale non deve crescere) e `/dashboard/cashflow`; `mobile:budget` delle buste paga; giudizio visivo a 1440 e 390 del grafico accanto al Flusso di Analisi (etichette, ordine dei rami, colori, il piano sulla stessa altezza) e del blocco nel dettaglio; K8 (cifre reali di luglio nella suite privata `.private/`); i regex dell'e2e con le migliaia sul Mac.

## 19. Aggiornamento automatico delle addizionali comunali (11/12/2026): BP16

> **Stato**: D-BP39 (C1 + K1 + V1) è del 09/12/2026; D-BP40 sotto è la scelta dei mesi, presa su richiesta di Giorgio
> («una o due volte l'anno, non ogni mese») con i dati del MEF letti il 10/12/2026 dal browser del Mac.

### 19.1 Che cosa fa

Una GitHub Action (`.github/workflows/surtaxes-update.yml`) lancia `npm run surtaxes:update`
(`scripts/surtaxes/updateFromMef.mts`): scarica gli elenchi del MEF dell'anno di ogni file del dataset e dell'anno prima
(`…/nuova_addcomirpef/download/download.php?anno=N`, il file «Elenco del N» della pagina «Elenchi generali»), confronta i
**cinque comuni già nel file** e, se un'aliquota, una soglia, l'anno dell'atto o lo stato cambia, riscrive solo quei blocchi
di `lib/payslips/tax/surtaxes/{anno}.ts` e apre una **PR** (mai un commit su `main`). Le regioni non si toccano (D-BP39: 21
siti diversi, nessun elenco leggibile da una macchina) e le note scritte a mano restano.

Il formato: `;` come separatore, Windows-1252, virgola decimale (`,8` = 0,8), fino a 12 coppie `ALIQUOTA_k`/`FASCIA_k`, le
fasce in testo libero. `lib/payslips/tax/surtaxes/mefCsv.ts` le legge con una grammatica chiusa (aliquota unica, esenzione
«fino a euro X», scaglione «fino a», «da … fino a», «oltre») e **solleva un errore su una frase che non conosce**; unisce le
fasce adiacenti alla stessa aliquota. `mefUpdate.ts` (puro) decide: riga con aliquote nell'elenco dell'anno Y → `verified`,
`dataYear` Y; riga a `0*` con aliquote nell'anno Y−1 → `presumed`, `dataYear` Y−1; nessuna delle due → la riga resta e un
avviso lo dice. Una riga uguale a quella nel file non produce nessuna riga di diff (un test lo prova byte per byte con il
disegno del file).

### 19.2 Decisioni

| ID | Proposta | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP40 | **Due giri l'anno: il 22 dicembre e il 10 aprile**, più il lancio a mano (`workflow_dispatch`) | Mensile (D-BP39 come scritta); uno solo a gennaio; uno a novembre | Il MEF dice che dopo il 20 dicembre le delibere mancanti sono riempite d'ufficio con l'aliquota dell'anno prima: il 22 dicembre l'elenco dell'anno che chiude è definitivo (nell'elenco 2025, 2.773 righe su 6.989 portano la pubblicazione del 20/12/2025). Gennaio–marzo porta più della metà delle delibere pubblicate dell'anno (nell'elenco 2026: 2.223 su 4.161 entro marzo, 1.321 solo a gennaio), ottobre il secondo picco (622): il 10 aprile cattura i comuni che cambiano all'inizio dell'anno, e un cambio di ottobre arriva al 22 dicembre. Un giro in più non cattura nulla di nuovo |
| D-BP41 | **Una riga con aliquote nell'elenco dell'anno è `verified`, anche se è la conferma d'ufficio del MEF** | `presumed` finché il comune non ha una delibera dell'anno | Dopo il 20 dicembre l'aliquota riportata dal MEF è quella applicabile per legge: dirla «presunta» sarebbe sbagliato. Resta `presumed` solo la riga che prende l'aliquota dell'anno prima perché l'anno è ancora a `0*` |
| D-BP42 | **Un anno nuovo del MEF con aliquote e nessun file qui apre una issue**, non un file nuovo | Generare `{anno+1}.ts` copiando le regioni | Le regioni del nuovo anno si verificano a mano; copiarle direbbe «verificato» di un dato non riletto. L'app intanto usa il file precedente e lo dice (`surtaxDatasetFor`) |
| D-BP43 | **La PR si apre col `GITHUB_TOKEN` e i controlli girano nel job** (tipi e le suite delle addizionali); il loro esito va nel corpo della PR | Un token personale per far partire la CI da sola | GitHub non avvia la CI sulle PR aperte dal `GITHUB_TOKEN`; un token personale in un repository pubblico è un segreto in più da custodire. La CI completa parte chiudendo e riaprendo la PR |

### 19.3 Criteri di accettazione

- **K1** (§ 19.1): sulle righe vere del MEF del 10/12/2026 (Bari, Milano, Roma, Torino a `0*` nel 2026 con le aliquote 2025;
  Padova con la delibera 91 del 20/10/2025) il job non propone nessuna modifica, esce 0 e non apre una PR.
- **K2**: se l'elenco 2026 dà a Bari la riga della conferma d'ufficio (delibera n. 42 del 31/07/2012, 0,8% con esenzione fino
  a 15.000, pubblicata il 20/12/2026), la proposta cambia in Bari solo `dataYear` 2025 → 2026, `status` `presumed` →
  `verified`, `collectedOn` e `updatedOn` del file; le altre righe e le note restano com'erano.
- **K3**: una frase di fascia che la grammatica non conosce lascia la riga com'è, scrive un avviso e fa uscire il job con 2
  (una issue, una sola aperta alla volta). Un'intestazione diversa o meno di 5.000 righe è un errore (uscita 1, il job
  fallisce e GitHub lo scrive a Giorgio).
- **K4**: l'elenco dell'anno dopo, quando c'è solo l'intestazione (come oggi per il 2027), non è un avviso.

### 19.4 Una volta sola, da Giorgio

In GitHub, Settings › Actions › General › Workflow permissions: «Read and write permissions» e **«Allow GitHub Actions to
create and approve pull requests»** (`https://github.com/Ciocc128/net-worth-tracker/settings/actions`). Poi, per provare
che il MEF risponde ai server di GitHub (il cloud di Claude non lo raggiunge, i server di GitHub non sono stati provati):
Actions › «Addizionali, aggiorna dal MEF» › Run workflow. Oggi deve finire verde, senza PR e con «Nessuna aliquota … è cambiata».

### 19.5 Step

| Step | Contenuto | File principali | Dipende da |
| --- | --- | --- | --- |
| **BP16** | Il lettore, il piano, lo script, il workflow, i test K1–K4, la guida | `lib/payslips/tax/surtaxes/{mefCsv,mefUpdate}.ts`, `scripts/surtaxes/updateFromMef.mts`, `.github/workflows/surtaxes-update.yml`, `__tests__/payslipSurtaxesMef.test.ts` | BP14, D-BP39 |

## 20. Chiudere un anno fiscale e il conguaglio di gennaio (13/12/2026): CH1–CH3

> **Stato**: D-BP44…D-BP51 sono state **prese da Giorgio il 13/12/2026** nel thread «Definire “Chiudi anno” delle buste paga»
> (proposte nel thread, schizzi approvati con «Ok bene»). Gli schizzi, fatti sulla pagina vera con i nove scenari sintetici e
> le cifre inventate, sono in <https://claude.ai/artifact/MnCV7wjk9zv88BRSWrzxB5>. D-BP52…D-BP56 sono scelte di dettaglio di
> questa specifica e valgono salvo obiezione sulla PR. Il codice letto è `main` `49d7c30` (dopo BP16, #296). Card Todoist:
> «Buste paga: «Chiudi anno» e conguaglio nel cedolino di gennaio».
>
> **Quando implementare.** Due punti si chiudono solo con dei cedolini veri: com'è stampato dicembre (PA3, BP9) e com'è
> stampato un conguaglio di gennaio (PA11). Per questo CH1 parte dopo BP9, cioè dopo il primo cedolino di dicembre, e il suo
> PA11 si verifica sul primo cedolino di gennaio 2027 che ha la riga C.

### 20.1 Obiettivo

Un anno passato deve dire per sempre quello che diceva quando si è chiuso. Oggi la scheda Anno fiscale ricalcola ogni anno
a ogni apertura con quello che c'è in quel momento (D-BP9): il file dei parametri e le correzioni dell'utente
(`taxOverrides`), la residenza, la riga del comune nel dataset (che la Action di BP16 riscrive due volte l'anno) e il codice
del motore. Basta una sola correzione per cambiare, senza avviso, la lettura del 2026. **Chiudi anno** fissa invece una
fotografia, la mette a confronto con la CU vera e con le addizionali che il 2027 trattiene davvero, e conta nel 2026 il
conguaglio del 2026 anche quando arriva nel cedolino di gennaio o febbraio 2027.

**Che cosa non va fissato.** Le categorie delle voci. `codeMappings` si applica una volta sola, quando il cedolino si salva
(`applyUserMappings`, `intake/review.ts`), e la categoria resta scritta su ogni voce. Cambia soltanto con «Rielabora».

### 20.2 Perimetro

**Incluso**:
- il campo `settlementYear` sul cedolino: proposto, confermato, letto dal motore (CH1);
- il conguaglio reale dell'anno: dicembre più l'eventuale riga C di gennaio o febbraio (CH1);
- il riepilogo dell'anno, la fotografia in `payslipSettings.closedYears`, la proposta di chiusura, il dialogo, «Riapri», la
  scheda di un anno chiuso a ogni larghezza, l'avviso per un cedolino cambiato dopo la chiusura (CH2);
- la tile «Rate delle addizionali nel {N+1}» (previste e trattenute) e le cifre della CU scritte a mano (CH3);
- la guida `doc/guide/buste-paga.md`, i test e gli e2e.

**Escluso**:
- leggere il PDF della CU (roadmap § 14.5) e il 730;
- chiudere un anno senza il cedolino di dicembre, o un anno con due datori (D-BP12: per due datori non esiste un modello da
  fissare);
- toccare la scheda Cedolini: Esploso, Cascata, Cumulati, «Da sempre» e Netto mese per mese restano per mese di pagamento,
  e il conguaglio di gennaio resta nel gennaio dei soldi (D-BP48);
- la striscia del verdetto che sotto `desktop:` colora di rosso il saldo «da pagare» (contro D-BP21 a). È un difetto di
  `VerdictStrip` emerso negli schizzi, da correggere in un compito a parte.

### 20.3 Casi d'uso

| # | Chi | Fa | Ottiene |
| --- | --- | --- | --- |
| CH-U1 | Dipendente | Carica il cedolino di dicembre, che ha la riga C | Il verdetto dice il conguaglio reale e lo scarto dalla stima di novembre; sotto il verdetto c'è la proposta «Chiudi il {N}» |
| CH-U2 | Dipendente | Carica un cedolino di gennaio N+1 con la riga C, e il dicembre di N non ha un conguaglio | La revisione chiede «Di che anno è?» con «Del {N}» già scelto; confermato, il conguaglio entra nell'Anno fiscale di N e i soldi restano nel gennaio di N+1 |
| CH-U3 | Dipendente | «Chiudi il {N}», poi conferma | La scheda di N si disegna dalla fotografia, con il chip «Chiuso il …» e «Riapri» |
| CH-U4 | Dipendente | Ad aprile riceve la CU e ne scrive le cifre | Il riepilogo mette a confronto cedolini e CU, con lo scarto al centesimo; il verdetto dice se combaciano |
| CH-U5 | Dipendente | Carica i cedolini di N+1 | Nella tile delle rate di N+1, nell'Anno fiscale di N, si riempie mese per mese il trattenuto accanto al previsto |
| CH-U6 | Dipendente | Corregge un cedolino di N dopo la chiusura | Un avviso dice che le cifre sono quelle della chiusura; «Riapri» le rilegge |
| CH-U7 | Dipendente | «Riapri» | La fotografia si cancella e la scheda torna a ricalcolare con le regole di oggi |

### 20.4 Regole di calcolo

**R1 · L'anno di un conguaglio (D-BP48).** `Payslip.settlementYear?: number`. Se manca, il conguaglio appartiene all'anno di
`period`; da solo può valere soltanto `year(period) − 1`. La revisione e il dettaglio propongono `settlementYear = N` quando
valgono tutte queste condizioni:
1. il cedolino è di gennaio o febbraio di N+1 (`period` `N+1-01` oppure `N+1-02`);
2. `fiscal.C.netTax` è diverso da 0 di almeno un centesimo;
3. fra i cedolini salvati ce n'è almeno uno di N dello stesso datore;
4. nessun cedolino di dicembre N dello stesso datore ha `fiscal.C.netTax` diverso da 0.

La proposta compare come una pillola centrata «Del {N} · Del {N+1}», con «Del {N}» già scelto (`proposeSettlementYear`, una
funzione pura). Si salva solo il valore confermato. Se la persona sceglie «Del {N+1}», il campo non si scrive.
`settlementYear` è un campo di contabilità: «Rielabora» non lo tocca (lo si aggiunge a `BOOKKEEPING` in `reprocess.ts`).

**R2 · Che cosa legge chi.**
- *Anno fiscale di N* (`buildFiscalYear`): i cedolini con `period` in N, più la sola riga C dei cedolini con
  `settlementYear = N`. Quella riga C non entra nella proiezione, perché il ricalcolo dell'anno è già avvenuto. Entra nel
  conguaglio reale (R3) e nel riepilogo (R4).
- *Anno fiscale di N+1*: un cedolino con `settlementYear = N` vale per N+1 senza la sua riga C. **PA11**: se il
  progressivo A di gennaio contiene già la riga C, `borne` di N+1 la sottrae (`settlement.ts`). Va verificato sul primo
  cedolino vero di gennaio con il conguaglio.
- *Cedolini* (Esploso, Cascata, Cumulati, «Da sempre», Netto mese per mese, `netShare`): non cambia niente. Leggono il mese
  in cui i soldi sono arrivati.

**R3 · Conguaglio reale.** `actualSettlement(payslips, N)` (in `settlement.ts`) è la somma, al centesimo, di:
- `actualDecemberSettlement(p)` per i cedolini di dicembre N, cioè `M.netTax + C.netTax − ulteriore pagata a dicembre`;
- `fiscal.C.netTax` di ogni cedolino con `settlementYear = N`.

`decemberComparison` usa questa cifra come `actual`, e la stima resta quella calcolata sui cedolini fino a novembre (RF-16).
Il segno è quello del motore: + vuol dire trattenuta. La UI lo inverte (D-BP21 a).

**R4 · Riepilogo dell'anno (D-BP45).** `buildYearSummary(payslips, N) → YearSummary | null` (nuovo,
`lib/payslips/summary/yearSummary.ts`). Restituisce null senza un cedolino di dicembre N. In centesimi:

| Riga (`YearSummaryField`) | Fonte |
| --- | --- |
| `taxable` Reddito di lavoro dipendente | `fiscal.A.taxable` del cedolino principale di dicembre (**PA3**: se il dicembre vero mette i valori ricalcolati nella riga C, la fonte diventa C) |
| `grossTax` IRPEF lorda | `fiscal.A.grossTax`, stessa fonte |
| `deductions` Detrazioni | `fiscal.A.totalDeductions` + Σ voci `furtherDeduction` dell'anno (D-BP29: l'ulteriore detrazione è una detrazione) |
| `withheld` Trattenuta nei mesi | Σ dell'IRPEF dell'Esploso (`explodePayslip(p).netTax`, cioè la riga M meno l'ulteriore detrazione) di tutti i cedolini di N, compresa l'IRPEF ordinaria di dicembre, senza nessuna riga C |
| `settlement` Conguaglio | Σ `fiscal.C.netTax` di dicembre N e dei cedolini con `settlementYear = N` (negativo = a tuo favore) |
| `netTax` IRPEF netta | `withheld + settlement` (sempre ricavata, perché regge qualunque sia il mese del conguaglio) |
| `regionalWithheld` Addizionale regionale trattenuta | Σ `surtaxes.M.regionalPrev` dei cedolini di N (il saldo di N−1) |
| `municipalWithheld` Addizionale comunale trattenuta | Σ `surtaxes.M.municipalPrev` dei cedolini di N |
| `municipalAdvance` Acconto comunale {N} | Σ `surtaxes.M.municipalAdvance` dei cedolini di N |

`settlementMonth` dice da quale cedolino arriva il conguaglio («nel cedolino di dicembre» oppure «nel cedolino di gennaio
2027»). `regionalCurr` e `municipalCurr` restano fuori: servono a chi lascia il lavoro, e la v1 non li tratta.

**R5 · La fotografia (D-BP44, D-BP47, D-BP52).** `closeYear` scrive `payslipSettings/{uid}.closedYears.{N}`:

```ts
/** payslipSettings.closedYears['YYYY'] (doc/buste-paga/README.md § 20, D-BP44, D-BP52). */
export interface ClosedTaxYear {
  schemaVersion: 1;
  closedAt: string;              // ISO date and time
  engineVersion: string;         // PAYSLIP_ENGINE_VERSION at closing time (D-BP53)
  formulaSet: TaxFormulaSet;
  paramsVerifiedOn: string;      // params.verifiedOn
  userCorrected: boolean;        // taxOverrides present for the year
  residenceLabel?: string;       // «Bari · Puglia», «Comune X (scritto a mano)»
  surtaxDataUpdatedOn?: string;  // dataset.updatedOn of the preset, if any
  /** D-BP54: the payslips the snapshot was made of. */
  payslips: { id: string; period: string; updatedAt: number }[];
  /** D-BP52: JSON.stringify of the 'ok' FiscalYearModel the tab drew. */
  model: string;
  summary: YearSummary;
  /** D-BP50, D-BP57: what the person typed from the CU (CH3); absent fields were not typed. */
  cu?: CuFigures; // lib/payslips/summary/cuFigures.ts
  cuTypedAt?: string;
}
```

- Si può chiudere solo un anno con il modello `status: 'ok'`, con il cedolino di dicembre e con un solo datore.
- La scrittura è `updateDoc(ref, { ['closedYears.' + N]: removeUndefinedDeep(snapshot) })`, mai un `closedYears` intero:
  le altre annate restano come sono. Se il documento non c'è ancora, `setDoc` con `merge: true` e `userId`. Le regole di
  `payslipSettings` (§ 10.3) restano le stesse: chiedono solo `userId == uid`. Il backup copre già il documento.
- `reopenYear` scrive `{ ['closedYears.' + N]: deleteField() }`.
- Lettura (`resolveFiscalYearView`): se esiste `closedYears[N]` con `schemaVersion` 1 e `model` si legge, la scheda disegna
  quel modello. Altrimenti disegna il modello vivo e aggiunge un avviso, «La chiusura del {N} non si legge: riaprila per
  ricalcolare».
- `settingsDraft` (l'ingranaggio delle impostazioni) non vede `closedYears` e non lo scrive mai (test).

**R6 · Cedolino cambiato dopo la chiusura (D-BP51, D-BP54).** `changedSinceClosing(snapshot, payslips, N)` confronta la
lista della fotografia con quella di oggi (i cedolini di N più quelli con `settlementYear = N`) e restituisce:
- `changed`: i mesi dei cedolini con `updatedAt` più recente di quello salvato;
- `added`: i mesi dei cedolini che non erano nella fotografia;
- `removed`: i mesi dei cedolini che c'erano e ora mancano.

Un elenco non vuoto mostra l'avviso sotto il verdetto (ambra in Lime Frost, neutro in Graphite), con la data della chiusura:
«Il cedolino di luglio è cambiato dopo la chiusura. Le cifre qui sotto sono quelle del 18/01/2027: riapri l'anno per
rileggerle». Con più mesi li nomina tutti, separati da virgola, e dice «sono cambiati».

**R7 · Proposta di chiusura (D-BP46).** `closeProposal(payslips, N, settings) → 'none' | 'ready' | 'waitingSettlement'`:
- `none`: l'anno è già chiuso, non ha dicembre, non è `ok`, oppure ci sono due datori;
- `ready`: c'è dicembre e c'è un conguaglio (una riga C diversa da 0 a dicembre, oppure un cedolino con
  `settlementYear = N`). Testo: «Il {N} ha tutti i cedolini. Chiudilo per fissare queste cifre: non cambieranno più se
  cambiano i parametri, le aliquote del comune o i calcoli dell'app.» Il bottone outline è «Chiudi il {N}»;
- `waitingSettlement`: c'è dicembre ma nessun conguaglio. Testo: «Il cedolino di dicembre non ha il conguaglio: se arriva a
  gennaio o febbraio, chiudi il {N} dopo averlo caricato.» Il bottone c'è lo stesso (si può chiudere).

**R8 · Rate delle addizionali dell'anno dopo (D-BP49).** `compareSurtaxInstallments(plan: SurtaxResult, payslips, N)` dà
una cella per ogni mese da gennaio a novembre di N+1:
- `planned` = rata del saldo + rata dell'acconto di quel mese, dalla fotografia se N è chiuso, altrimenti da
  `model.surtaxes`;
- `withheld` = Σ `surtaxes.M.regionalPrev + municipalPrev + municipalAdvance` dei cedolini di quel mese di N+1 (principale
  e aggiuntivi), oppure `null` se il mese non ha cedolini.

Il totale previsto, il trattenuto finora e il previsto negli stessi mesi danno la frase. Con uno scarto sotto 1 € in valore
assoluto: «Previste {tot} nel {N+1}. Finora trattenuti {x} in {k} mesi su {y} previsti: in linea.» Oltre: «… {x} in {k}
mesi, {d} più (o meno) del previsto.» La tile compare nell'Anno fiscale di N, aperto o chiuso, appena esiste un cedolino di
N+1. Prima di allora c'è la tile Addizionali di oggi. Se il piano non c'è (`noResidence`), la tile mostra solo le celle del
trattenuto e la frase «Indica la residenza al 1° gennaio {N} per la previsione».

**R9 · Cifre della CU (D-BP50).** In un anno chiuso, «Scrivi le cifre della CU» apre un dialogo con un campo facoltativo per
ogni riga di R4 (input decimale all'italiana, `italianNumber.ts`). «Salva» scrive solo
`closedYears.{N}.cu` e `cuTypedAt`; un campo vuoto toglie la cifra. Lo scarto è `cu − cedolini`, in centesimi, ed è
mostrato solo per le righe scritte. Se tutte le righe scritte hanno scarto 0, il verdetto dice «La CU combacia con i
cedolini». Se una riga ha scarto, dice la più grande: «La CU combacia, salvo {x} su {riga}». PA12 è chiuso: i campi sono
i punti della CU sintetica (D-BP57, D-BP58, D-BP59), nella tabella `CU_FIELDS` di `lib/payslips/summary/cuFigures.ts`:

| Campo | Punto CU 2026 | Etichetta | Si confronta con |
| --- | --- | --- | --- |
| `taxable` | 1 e 2 | Redditi di lavoro dipendente e assimilati | Reddito del riepilogo |
| `grossTax` | 361 | Imposta lorda | IRPEF lorda |
| `deductions` | 374 | Totale detrazioni | Detrazioni |
| `netTax` | 21 | Ritenute Irpef | IRPEF netta |
| `municipalAdvance` | 26 | Addizionale comunale all'Irpef · acconto {N} | Acconto comunale {N} |
| `regionalDue` | 22 | Addizionale regionale all'Irpef | regionale prevista nel piano delle rate (R8) |
| `municipalBalanceDue` | 27 | Addizionale comunale all'Irpef · saldo {N} | saldo comunale previsto nel piano |
| `nextAdvanceDue` | 29 | Addizionale comunale all'Irpef · acconto {N+1} | acconto {N+1} previsto nel piano |

Le prime cinque stanno nel Riepilogo (colonne «Dai cedolini · CU · Scarto»); le ultime tre nella tile delle rate, una riga
ciascuna sotto la frase. Trattenuta nei mesi, conguaglio e le addizionali dell'anno prima trattenute in N non hanno un
punto sulla sintetica: restano senza confronto.

**R10 · Verdetto e striscia di un anno chiuso.**
- Titolo: «Il {N} è chiuso: il conguaglio ti ha rimborsato {x}.», oppure «… ti ha trattenuto {x}.», con `summary.settlement`
  in euro e centesimi.
- Frase: «Cifre fissate il {data} con i parametri IRPEF {N} e le aliquote di {comune}.», più la frase della CU (R9) quando
  ci sono cifre della CU.
- Sotto il verdetto: il chip «Chiuso il {data}» e un bottone link «Riapri», che chiede conferma nella riga (`useArmedDelete`:
  «Riapri il {N}?» · «Riapri»).
- Striscia sotto `desktop:`: Conguaglio (`summary.settlement` dal lato della persona) · IRPEF netta · Reddito · Rate {N+1}
  (il totale previsto). Ogni cella apre la sua tile.
- Nelle tile fissate il chip «stima» diventa «fissato il {data}».

**R11 · Composizione.**
- **1440, anno chiuso**: verdetto · Riepilogo dell'anno (8 colonne, LA tile) + «Conguaglio: stima e reale» (4) · «Rate
  delle addizionali nel {N+1}» (12) · Reddito (8) + Marginale (4), queste due disegnate dalla fotografia.
- **Anno aperto con dicembre**: la tile Conguaglio diventa «Conguaglio: stima e reale» (stima di novembre, reale, scarto e
  le cause come erano a novembre); la riga della proposta sta sotto il verdetto.
- **Sotto `desktop:`**: il Riepilogo è LA tile aperta, con le colonne «Dai cedolini · CU» (lo scarto va nella riga della
  CU quando c'è); il resto sono righe chiuse con la loro risposta: Conguaglio «{scarto} sulla stima» · Rate «{k} di 11 ·
  in linea» · Reddito · Marginale (`useMobileSections`, route `buste-paga`, tab `anno`, chiavi nuove `riepilogo` e `rate`).

### 20.5 Decisioni

Le decisioni D-BP44…D-BP51 sono state prese da Giorgio il 13/12/2026. D-BP52…D-BP56 sono scelte di dettaglio. D-BP57…D-BP61 (i punti della CU, dopo la ricerca PA12–PA13) le ha prese Giorgio il 13/12/2026.

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP44 | **Si fissa il modello che la scheda disegna** (conguaglio, cause, reddito implicito, addizionali, marginale), **insieme agli ingressi** (parametri verificati il, comune e data delle aliquote, residenza, versione del motore). Un anno chiuso si disegna da lì, con gli stessi componenti | Fissare solo gli ingressi e ricalcolare (la proposta della card); fissare solo i risultati | Fissare gli ingressi non protegge da una correzione del codice del motore. Senza gli ingressi non si capirebbe perché oggi il calcolo dà un'altra cifra |
| D-BP45 | **Il riepilogo come la CU si legge dai cedolini** (le righe A e C di dicembre, più la riga C di gennaio con R1). Restano stime solo le cause e le rate dell'anno dopo | Stimare il riepilogo con il motore | Dopo dicembre le cifre sono stampate: ricalcolarle aggiungerebbe un errore |
| D-BP46 | **Si chiude a mano.** La pagina propone la chiusura quando c'è dicembre (R7); «Riapri» cancella la fotografia | Chiudere da sola quando si salva dicembre; non chiudere mai | Il conguaglio può arrivare a gennaio, e una chiusura automatica fisserebbe l'anno senza |
| D-BP47 | **La fotografia sta in `payslipSettings/{uid}.closedYears`** | Una collezione nuova `payslipYearClosures` | Le regole restano quelle (niente da pubblicare a mano), il backup e la cancellazione dell'account la coprono già, e il documento è già privato di chi carica |
| D-BP48 | **`settlementYear` sul cedolino, proposto e confermato** (R1). Conta nell'Anno fiscale di N; Cedolini resta per mese di pagamento | Tenere il conguaglio nel mese in cui è pagato (come oggi); assegnarlo in automatico senza chiedere | Il conguaglio di N è un'imposta di N. Come Intesa stampa un conguaglio di gennaio non si sa (PA11), e la conferma evita una lettura sbagliata in silenzio |
| D-BP49 | **Rate dell'anno dopo, previste e trattenute, mese per mese** nell'Anno fiscale di N (R8) | Nessun confronto; un confronto solo a fine anno | La previsione delle rate è la cifra più verificabile della pagina, e si verifica nel corso del N+1 |
| D-BP50 | **Le cifre della CU si scrivono a mano**, sono facoltative e si confrontano al centesimo (R9) | Leggere il PDF della CU; nessun confronto | Bastano poche cifre; leggere il PDF è un altro template (roadmap § 14.5) |
| D-BP51 | **Un cedolino cambiato dopo la chiusura si può modificare**: la fotografia resta, l'avviso lo dice (R6) | Bloccare la modifica; ricalcolare da soli | Una correzione è legittima, ma l'anno chiuso deve restare come era finché la persona non decide di riaprirlo |
| D-BP52 | La fotografia del modello è una **stringa JSON** (`model`) con `schemaVersion`; il riepilogo e le cifre della CU sono campi Firestore | Il modello come mappa Firestore | Firestore non accetta array dentro array né `undefined`, e il modello ha tipi annidati che cambieranno. Una stringa si legge sempre come è stata scritta, e la versione dice come leggerla |
| D-BP53 | **`PAYSLIP_ENGINE_VERSION`**, una costante in `lib/payslips/tax/version.ts` (`'2026.12-1'`). Si cambia a mano nella stessa PR di ogni modifica che sposta una cifra dell'Anno fiscale; si mostra nelle «Fonti e calcolo» di un anno chiuso | Il commit di Vercel; nessuna versione | Il commit cambia anche quando non cambia una cifra. La costante dice proprio «calcoli dell'app versione X» |
| D-BP54 | L'impronta della fotografia è la lista `{ id, period, updatedAt }` dei cedolini (R6) | Un hash dei dati | Con la lista si può dire QUALE mese è cambiato; un hash dice solo che qualcosa è cambiato |
| D-BP55 | «Riapri» chiede conferma nella riga (`useArmedDelete`), non in un dialogo | Un dialogo; nessuna conferma | Riaprire cancella la fotografia e le cifre della CU, e non si può annullare; la conferma nella riga è il modo dell'app per le cancellazioni |
| D-BP56 | Il dialogo «Chiudi il {N}» è un `ResponsiveModal` (560 px) con l'elenco di quello che si fissa e le regole usate; il bottone pieno è «Chiudi il {N}» | Chiudere senza dialogo | La chiusura cambia come si legge l'anno: va detto prima, una volta |
| D-BP57 | Il dialogo della CU chiede **solo i punti della CU sintetica**: 1 e 2 (una cifra), 361, 374, 21, 26, 22, 27, 29, con il numero del punto sotto il nome stampato sul modello | Un campo per ogni riga del riepilogo; i punti 23 e 25 | Il dipendente riceve la sintetica: un campo senza punto non si può riempire |
| D-BP58 | L'IRPEF netta si confronta con il **punto 21** «Ritenute Irpef» | Il punto 375 «Imposta netta» | Il 21 è quello che il riepilogo somma (trattenuta nei mesi + conguaglio), e coincide con il 375 salvo crediti per imposte estere |
| D-BP59 | I punti 22, 27 e 29 si confrontano con il **piano delle rate della fotografia** (R8) e lo scarto sta nella tile delle rate e nella frase del verdetto; il piano non si sostituisce con le cifre della CU | Sostituire il piano con la CU; non chiederli | Sono le rate che il datore tratterrà nel N+1: il confronto più utile; il piano resta quello calcolato alla chiusura |
| D-BP60 | R1 resta **gennaio e febbraio** | Allargare ad altri mesi | La norma fissa il conguaglio entro il 28 febbraio, prima e dopo il 1/1/2027 (PA13) |
| D-BP61 | La tabella dei punti è **una sola nel codice**, legata al modello CU 2026 (`CU_MODEL_YEAR`), da rileggere quando l'Agenzia approva la CU 2027 (gennaio 2027) | Una tabella per anno da subito | La CU 2027 non è ancora approvata: non si scrivono punti a memoria |

### 20.6 Punti aperti

| # | Punto | Quando si chiude |
| --- | --- | --- |
| PA11 | Come Intesa stampa il conguaglio di N in un cedolino di gennaio o febbraio N+1: solo la riga C? Il progressivo A di gennaio lo contiene (R2)? Può una riga C di gennaio essere qualcos'altro? | Il primo cedolino vero di gennaio con il conguaglio; prima di chiudere CH1 |
| PA12 | **Chiuso il 13/12/2026** (D-BP57…D-BP59, D-BP61). La copia del dipendente è la CU sintetica (solo i punti tratteggiati): punti 1 e 2, 361, 374, 21, 26, 22, 27, 29; i punti 23 e 25 sono solo sull'ordinaria. Il punto 21 è dopo il conguaglio, anche se fatto a gennaio o febbraio. Fonte: istruzioni CU 2026 (agg. 24/02/2026) e modello sintetico, Agenzia delle Entrate; ricerca in Library `buste-paga/ricerca-pa12-pa13-cu-conguaglio.md` | Da rileggere sulla CU 2027 (D-BP61) |
| PA13 | **Chiuso il 13/12/2026** (D-BP60). Conguaglio entro il 28 febbraio dell'anno dopo: DPR 600/1973 art. 23 c. 3 fino al 31/12/2026, poi D.Lgs. 33/2025, Allegato «Testo unico versamenti e riscossione», art. 33 c. 4, stessa regola. Con retribuzione incapiente il resto si preleva dopo il secondo periodo di paga (fuori perimetro) | — |
| PA3 | **Chiuso il 18/12/2026** (§ 21.8): i valori ricalcolati stanno nella riga C; la riga A non li contiene | — |

### 20.7 Criteri di accettazione (cifre inventate e tonde; i nove scenari dove indicato)

**Anno minimo** (fixture nuova `__tests__/fixtures/payslips/closingYear.ts`, cedolini inseriti a mano, un datore): dodici
cedolini 2026 con riga M uguale tutti i mesi: `taxable` 2.500,00, `grossTax` 600,00, `totalDeductions` 150,00, `netTax`
450,00, nessuna ulteriore detrazione. Le addizionali stampate ogni mese sono `regionalPrev` 30,00, `municipalPrev` 10,00 e,
da marzo a novembre, `municipalAdvance` 5,00.
- **Variante D** (conguaglio a dicembre): dicembre con C `netTax` −100,00 e A `taxable` 30.000,00, `grossTax` 7.200,00,
  `totalDeductions` 1.900,00, `netTax` 5.300,00.
- **Variante G** (conguaglio a gennaio): dicembre senza riga C, con A 30.000,00 / 7.200,00 / 1.800,00 / 5.400,00; più un
  gennaio 2027 con M uguale agli altri mesi, A = M e C `netTax` −100,00.

- **CH-K1 (R1)** Variante G: `proposeSettlementYear(gennaio 2027)` restituisce 2026. Restituisce null se: il cedolino è di
  marzo 2027; la riga C è 0; non c'è un cedolino del 2026; dicembre 2026 ha una riga C diversa da 0 (variante D più un
  gennaio con C). «Rielabora» lascia `settlementYear` com'era (test su `diffReprocess`).
- **CH-K2 (R3)** Variante D: conguaglio reale = 450,00 − 100,00 = 350,00 (+ = trattenuta). Variante G con `settlementYear`
  2026: 450,00 + (−100,00) = 350,00. Variante G senza il campo: 450,00, e il 2027 ha la riga C nel suo gennaio come oggi.
- **CH-K3 (R4)** Variante D: Reddito 30.000,00 · IRPEF lorda 7.200,00 · Detrazioni 1.900,00 · Trattenuta nei mesi 5.400,00
  (12 × 450,00) · Conguaglio −100,00 (a tuo favore, «nel cedolino di dicembre») · IRPEF netta 5.300,00 · regionale 360,00
  · comunale 120,00 · acconto 45,00. Variante G: stesso conguaglio «nel cedolino di gennaio 2027» e IRPEF netta 5.300,00; la
  riga C di gennaio non cambia il Netto mese per mese, l'Esploso o i Cumulati del 2027 (snapshot prima e dopo uguali).
- **CH-K4 (R5, D-BP44)** Sui nove scenari con un dicembre sintetico aggiunto: chiudi il 2026, poi scrivi una correzione
  `taxOverrides['2026']` che sposta un'aliquota. La scheda chiusa dice ancora il saldo e le cause di prima, al centesimo.
  «Riapri» le ricalcola con la correzione. `JSON.parse(model)` ridisegna le stesse cifre del modello vivo al momento della
  chiusura (test di andata e ritorno su tutto il modello). La fotografia pesa meno di 60 KB.
- **CH-K5 (R5)** `closeYear` scrive soltanto `closedYears.2026`: un `closedYears.2025` già presente resta identico; il
  «Salva» delle impostazioni delle buste paga non tocca `closedYears` (test su `settingsDraft`). La suite delle regole
  (`npm run test:rules`) passa senza cambiare le regole.
- **CH-K6 (R6)** Dopo la chiusura, `updatePayslip` su luglio produce `changed: ['2026-07']` e l'avviso con «luglio». Un
  cedolino di giugno cancellato dà `removed`; un cedolino con `settlementYear` 2026 aggiunto dopo dà `added`.
- **CH-K7 (R7)** Variante D: `ready`. Variante G senza il gennaio: `waitingSettlement`; con il gennaio confermato: `ready`.
  Anno chiuso, anno senza dicembre, anno con due datori: `none`.
- **CH-K8 (R8)** Sui nove scenari con la residenza di prova di E7 (regionale 1,50%, comunale 0,80% oltre 10.000 €):
  saldo 674,70 in 11 rate (61,34 × 10, poi 61,30), acconto 70,40 in 9 rate da marzo (7,82 × 8, poi 7,84). Previste:
  gennaio e febbraio 61,34, da marzo a ottobre 69,16, novembre 69,14, totale 745,10. Con due cedolini sintetici del 2027
  (gennaio `regionalPrev` 40,00 + `municipalPrev` 21,34; febbraio 40,00 + 21,36) la frase dice «Finora trattenuti 122,70 €
  in 2 mesi su 122,68 € previsti: in linea». Con febbraio a 41,36 + 21,36: «… 124,06 € in 2 mesi, 1,38 € più del
  previsto».
- **CH-K9 (R9, R10)** Variante D chiusa, con le cifre della CU uguali al riepilogo e l'acconto 44,98: il verdetto dice «La
  CU combacia, salvo 0,02 € sull'acconto comunale 2026»; la riga ha scarto −0,02. Un campo svuotato toglie la riga dal
  confronto. Riaprire e richiudere perde le cifre della CU (conferma di D-BP55 nel testo della riga armata: «Riapri il
  2026? Le cifre fissate e le cifre della CU scritte si perdono»).
- **CH-K10 (e2e, `e2e/buste-paga.chiudi-anno.spec.ts`)** Nove scenari + dicembre sintetico (inserito a mano): la proposta
  compare → dialogo → «Chiudi il 2026» → chip «Chiuso il …» → modifica il cedolino di luglio dal dettaglio → avviso con
  «luglio» → «Riapri» armato → la scheda torna a «stima». A 390: il Riepilogo è aperto, e le righe chiuse sono Conguaglio,
  Rate, Reddito e Marginale.

Giro Mac (WORKFLOW.md § 3): `perf:build`/`perf:budget` di `/dashboard/buste-paga`, `mobile:budget` della scheda Anno
fiscale (le chiavi nuove `riepilogo` e `rate`), il giudizio visivo a 1440 e 390 di un anno chiuso e del dialogo; la suite
privata con il dicembre e il gennaio veri, quando ci sono (PA3, PA11).

### 20.8 Step (in fila: toccano gli stessi file)

| Step | Contenuto | File principali | Dipende da |
| --- | --- | --- | --- |
| **CH1** | R1–R4: `settlementYear` (tipo, proposta in revisione e nel dettaglio, `BOOKKEEPING`), conguaglio reale, `buildFiscalYear` con le righe C di N+1, `decemberComparison` con R3, `buildYearSummary`; la tile «Conguaglio: stima e reale» per un anno aperto con dicembre | `types/payslip.ts`, `lib/payslips/tax/settlement.ts`, `lib/payslips/summary/{fiscalYear,yearSummary}.ts`, `lib/payslips/intake/{review,reprocess}.ts`, `PayslipReviewDialog.tsx`, `PayslipDetailDialog.tsx`, `PayslipsFiscalYear.tsx`, fixture `closingYear.ts`, `__tests__/payslipClosing.test.ts` | BP9 (dicembre vero, PA3); PA11 prima del merge se il gennaio vero c'è |
| **CH2** | R5–R7, R10, R11: fotografia, `closeYear`/`reopenYear`, dialogo, proposta, scheda di un anno chiuso a ogni larghezza, avviso, `PAYSLIP_ENGINE_VERSION` | `types/payslip.ts`, `lib/payslips/tax/version.ts` (nuovo), `lib/payslips/summary/closedYear.ts` (nuovo), `lib/services/payslipService.ts`, `PayslipsAnnoFiscale.tsx`, `PayslipsFiscalYear.tsx`, `CloseYearDialog.tsx` (nuovo), `e2e/buste-paga.chiudi-anno.spec.ts` | CH1 |
| **CH3** | R8, R9: tile delle rate di N+1, dialogo delle cifre della CU, frase della CU nel verdetto | `lib/payslips/summary/{surtaxInstallments,yearSummary}.ts`, `SurtaxInstallmentsTile.tsx` (nuovo), `CuFiguresDialog.tsx` (nuovo), `PayslipsFiscalYear.tsx` | CH2; PA12 e PA13 (ricerca) |

Ogni step è un thread, un branch dal `main` del fork e una PR in bozza. La guida `doc/guide/buste-paga.md` si aggiorna nella
stessa PR (una sezione «CH — Chiudere un anno»), e qui sotto si aggiunge un «Esito CHn».

**Esito CH1 (13/12/2026).** Guida: `doc/guide/buste-paga.md` § CH. Scritto prima del cedolino di dicembre vero: il vincolo
«CH1 dopo BP9» del § 20 riguarda la verifica sui dati reali (PA3, PA11), non il codice, che si prova sugli scenari sintetici.
Fatto: R1 (`settlementYear` sul tipo, `proposeSettlementYear`, `settlementYearOf`, `BOOKKEEPING`; la pillola in
`SettlementYearChoice.tsx`, nella revisione con «Del N» già scelto e nel dettaglio sul valore salvato, scritta da
`setPayslipSettlementYear`), R2 (`laterSettlements`, `withoutPriorSettlement` in `buildFiscalYear`), R3 (`actualSettlement`,
`decemberComparison` con `laterPeriods`; verdetto, striscia e tile «Conguaglio: stima e reale» di un anno aperto con dicembre),
R4 (`buildYearSummary`, senza tile fino a CH2). Criteri provati: CH-K1, CH-K2, CH-K3 in Vitest (`__tests__/payslipClosing.test.ts`
sulla fixture `__tests__/fixtures/payslips/closingYear.ts`; `payslipService` per la scrittura del campo), e in e2e nel cloud
`e2e/buste-paga.conguaglio-gennaio.spec.ts` (variante G scritta nell'emulatore: proposta nel dettaglio, «Del 2026» → 350,00 €
trattenuti fra dicembre e gennaio, «Del 2027» → 450,00 €), con le altre tre specifiche `buste-paga*` verdi. Scelte di dettaglio,
per l'obiezione di Giorgio sulla PR: (1) con dicembre la striscia toglie «Netto di dicembre · stima» (è stampato nel cedolino) e
mette «Scarto sulla stima»; (2) il verdetto di un anno aperto con dicembre confronta il **saldo di dicembre** (IRPEF ordinaria
del mese + conguaglio), la stessa grandezza della stima, non il solo conguaglio della riga C; (3) `buildYearSummary` restituisce
null anche con due datori (D-BP12). Aperti: PA3 e PA11 sui cedolini veri di dicembre 2026 e gennaio 2027 (la suite privata);
la striscia rossa sotto `desktop:` (difetto di `VerdictStrip`, § 20.2, compito a parte). **Giro Mac**: `perf:build`/`perf:budget`
di `/dashboard/buste-paga`, `mobile:budget` della scheda Anno fiscale, giudizio visivo a 1440 e 390 della tile «Conguaglio: stima
e reale» e della pillola nella revisione e nel dettaglio.

**Esito CH2 (13/12/2026).** Guida: `doc/guide/buste-paga.md` § CH. Fatto: R5 (`ClosedTaxYear`, `PAYSLIP_ENGINE_VERSION` =
`'2026.12-1'`, `closePayslipYear`/`reopenPayslipYear` con la sola chiave `closedYears.N`, `resolveFiscalYearView` con l'avviso per
una fotografia illeggibile), R6 (`changedSinceClosing`, avviso con i mesi cambiati, aggiunti o tolti), R7 (la proposta e il dialogo
`CloseYearDialog`), R10 (verdetto, chip, «Riapri» armato nella riga, striscia), R11 (Riepilogo 8 + Conguaglio 4 · Addizionali 12 ·
Reddito 8 + Marginale 4; sotto `desktop:` il Riepilogo aperto e quattro righe chiuse). Criteri provati: CH-K4…CH-K7 in Vitest
(`__tests__/payslipClosedYear.test.ts`: correzione delle aliquote dopo la chiusura, andata e ritorno del modello sui nove scenari con
un dicembre sintetico, fotografia sotto i 60 KB, `settingsPatch` senza `closedYears`; `payslipService.test.ts` per le scritture) e
CH-K10 in e2e nel cloud (`e2e/buste-paga.chiudi-anno.spec.ts`, sulla variante D: proposta → dialogo → chiuso → luglio salvato di nuovo
dal dettaglio → avviso → 390 → «Riapri»). Scelte di dettaglio, per l'obiezione di Giorgio sulla PR: (1) senza CH3 la fila intera
dell'anno chiuso è la tile «Addizionali dell’anno dopo» di oggi, disegnata dalla fotografia, e la cella «Rate N+1» della striscia è il
totale previsto; (2) la tile del conguaglio a 4 colonne segue lo schizzo (Stima, Reale, Scarto, frase, cause senza barre), quella
dell'anno aperto resta di CH1; (3) la frase dello scarto non attribuisce lo scarto a una causa; (4) il Riepilogo segue l'ordine di
`YEAR_SUMMARY_ROWS` (l'IRPEF netta dopo trattenuta e conguaglio, di cui è la somma), non quello dello schizzo; (5) senza le cifre della
CU (CH3) la colonna è una sola, «Dai cedolini». **Giro Mac**: `perf:build`/`perf:budget` di `/dashboard/buste-paga`, `mobile:budget`
della scheda Anno fiscale con un anno chiuso, giudizio visivo a 1440 e 390 dell'anno chiuso, della proposta e del dialogo.

**Esito CH3 (13/12/2026).** Guida: `doc/guide/buste-paga.md` § CH. Ricerca PA12–PA13 in Library
(`buste-paga/ricerca-pa12-pa13-cu-conguaglio.md`), decisioni D-BP57…D-BP61. Fatto: R8 (`compareSurtaxInstallments`,
`describeInstallments`, `answerInstallments` in `lib/payslips/summary/surtaxInstallments.ts`; `SurtaxInstallmentsTile.tsx`) e R9
(`lib/payslips/summary/cuFigures.ts`, `CuFiguresDialog.tsx`, `writePayslipCuFigures`, colonne CU del Riepilogo, frase del
verdetto). Criteri provati: CH-K8 e CH-K9 in Vitest (`__tests__/payslipCuInstallments.test.ts`, `payslipService.test.ts`) ed e2e nel
cloud (`e2e/buste-paga.cu-rate.spec.ts`: due cedolini sintetici del 2027, anno chiuso, rate, dialogo CU, scarto −0,02, campo svuotato,
«Riapri» armato). Scelte di dettaglio: (1) la tile delle rate tiene l'id `bustepaga-addizionali` (la memoria delle righe chiuse non
cambia); (2) nell'anno aperto la fila Addizionali diventa le rate appena c'è un cedolino del N+1, con «Indica la residenza» se manca il
piano; (3) il bottone è «Scrivi le cifre della CU» la prima volta e «Correggi le cifre della CU» dopo; (4) sotto `sm:` la colonna CU è
una riga sotto la cifra; (5) `ClosedTaxYear.cu` è il tipo `CuFigures`, non più le chiavi del riepilogo. **Giro Mac**: come CH2, più
`mobile:budget` della scheda con la riga «Rate delle addizionali» e il giudizio visivo a 1440 e 390 della tile delle rate e del dialogo
della CU.

**Giro Mac di CH1–CH3 e PA1 (23/12/2026, main b97f6768).** `perf:budget`: `/dashboard/buste-paga` 693,4 KB (tetto 695) e 693,5
dopo le correzioni. PA1 non ha appesantito Cashflow: 803,5 KB sul genitore del merge #295 e 803,7 dopo, tetto 804.
`mobile:budget`: Cedolini verde; la scheda Anno fiscale non ha una voce (a 390: 11 cifre fuori dal verdetto con l'anno aperto,
8 con l'anno chiuso). e2e `buste-paga*` 8/8 verdi sul Mac. Suite privata sui dieci cedolini anonimizzati: 21 verdi, 1 saltato
(manca il blocco `surtaxes` di `review-2026-12.json`). Giudizio visivo a 1440 e 390, sintetici e anonimizzati. **Corretti**, ognuno
con il suo test: (1) un dicembre senza riga C non chiama più «conguaglio» l'IRPEF del mese («A dicembre ti hanno trattenuto
450,00 € di IRPEF, senza conguaglio.», `ActualYear.hasConguaglio`); (2) sotto il Reddito la frase sulle detrazioni non esce se la riga
«Detrazioni recuperate» è 0,00; (3) le caselle delle rate non toccano l'intestazione. **Trovato e deciso lo stesso giorno (D-BP80)**: il verdetto
dell'anno aperto chiama «conguaglio» il saldo di dicembre (scelta CH1 (2)), quello dell'anno chiuso la sola riga C, e l'Esploso
la riga C più il conguaglio dell'ulteriore detrazione: tre importi diversi con lo stesso nome (sulla variante D: 350,00 trattenuti
da aperto, 100,00 rimborsati da chiuso). PA11 resta aperto fino al cedolino di gennaio 2027.

**Il reddito reale a 1440 e un solo «conguaglio» (23/12/2026).** Card Todoist «FIX: nelle buste paghe a 1440 non si vede il
reddito dell'anno reale». Con dicembre caricato il reddito reale stava solo nella striscia del verdetto, che da `desktop:` non
c'è (D-BU5, invariata), e il riquadro «Reddito» mostrava ancora la stima di novembre come «Proiettato» (variante D: 32.270
invece di 30.000). Decisioni di Giorgio sullo schizzo mostrato nel thread:

| # | Decisione | Scartata | Perché |
|---|---|---|---|
| D-BP80 | **«Conguaglio» è la riga C meno il conguaglio dell'ulteriore detrazione** nel verdetto dell'anno aperto, in quello dell'anno chiuso (e nella sua striscia) e nell'Esploso. Il saldo di dicembre (conguaglio e IRPEF del mese) sta nella frase sotto il titolo («Saldo di dicembre: 350,00 € trattenuti, cioè 450,00 € di IRPEF del mese meno i 100,00 € di conguaglio.») e nella striscia | Tenere nel titolo il saldo, chiamandolo «saldo di dicembre» | Una parola, un importo: chiudendo l'anno il titolo non cambia più cifra |
| D-BP81 | Con dicembre caricato il riquadro «Reddito» mostra **«Reddito dell'anno · reale»** (riga A + riga C) e la riga «A novembre ne stimavamo X»; il confronto con il sistema paghe e la frase sulle detrazioni (al passato) partono dal reale | Mostrare la striscia anche a 1440 | D-BU5 evita cifre ripetute; il reddito va nel riquadro che lo racconta |

La riga del Riepilogo si chiama «Conguaglio (riga C)», perché lì «IRPEF netta = trattenuta nei mesi + riga C».

**Conguaglio e IRPEF di dicembre separati anche nella stima (23/12/2026).** Richiesta di Giorgio: vedere sempre quanto è stato
trattenuto in più o in meno durante l'anno, distinto dalla trattenuta del mese. Schizzo approvato nel thread.

| # | Decisione | Scartata | Perché |
|---|---|---|---|
| D-BP82 | **La stima separa il saldo in due.** IRPEF di dicembre = IRPEF lorda agli scaglioni mensili (un dodicesimo di quelli annui) su imponibile del mese ordinario + tredicesima al netto di INPS e cassa, meno le detrazioni di 31 giorni; **conguaglio = saldo − IRPEF di dicembre**. Il titolo, la striscia, la tabella («Piano», «Detrazioni», «Scaglioni sull'anno intero» → «Conguaglio», poi «IRPEF di dicembre e tredicesima» → «Saldo di dicembre»), l'Esploso e il confronto con novembre usano il conguaglio. Il saldo non cambia | Rinominare il titolo in «saldo di dicembre»; usare `pureSettlement` come conguaglio | Il cedolino di dicembre calcola la riga M sugli scaglioni mensili di stipendio e tredicesima insieme (al centesimo sui cedolini anonimizzati, un solo dicembre); `pureSettlement` contiene l'IRPEF della tredicesima e si scosta di centinaia di euro |

**Due incertezze, accettate da Giorgio (23/12/2026, dopo la review).** La review legge nel DPR 600/1973 art. 23 c. 2 che le
mensilità aggiuntive si tassano a parte, con scaglioni propri: la norma **non è stata riletta alla fonte** da chi ha scritto il
codice, e il comportamento del cedolino è osservato su **un solo dicembre**. La stima imita il cedolino; il conguaglio annuale
sistema comunque il totale. Da ricontrollare al prossimo dicembre reale.

Chiude **PA7** (la tredicesima è tassata con gli scaglioni del mese insieme allo stipendio, su un dicembre osservato). Uno scatto
chiuso prima di D-BP82 non ha `decemberTax` e mostra la vecchia riga unica. Un dicembre senza riga C non ha cause del conguaglio.

---

## 21. Il cedolino di dicembre e l'entrata dello stipendio in Cashflow (18/12/2026): DB1–DB3

> **Stato**: D-BP62…D-BP68 sono state **prese da Giorgio il 18/12/2026** nella conversazione del progetto («Ok a tutto»),
> dopo il piano del coordinatore. Questa sezione le riscrive dopo averle confrontate con il codice (§ 21.2), che in tre punti
> semplifica il piano. D-BP69 (fixture) e D-BP70…D-BP75 (l'entrata in Cashflow, C1–C6) le ha prese Giorgio il 18/12/2026 nel
> thread «Specificare il cedolino di dicembre». D-BP76…D-BP79 sono scelte di dettaglio di questa specifica e valgono salvo
> obiezione sulla PR. Schizzi «oggi / proposta» (app vera, nove scenari sintetici, cifre di dicembre inventate):
> <https://claude.ai/artifact/Kgi7Y5ou7mS5mtDHAo4w7v>. Codice letto: `main` `38852bb` (dopo CF11, #323).
>
> **Le cifre reali di dicembre non entrano qui** (D-BP0, D-BP15). Il cedolino anonimizzato, i suoi attesi e le quadrature di
> Giorgio (Q10, imponibile del mese, detrazioni annue, saldo del piano, rate 2027) stanno nella Library
> (`buste-paga/fixture-reali-NON-COMMITTARE/`, da aggiornare con lo zip di dicembre) e, sul Mac, in `.private/`.

### 21.1 Obiettivo

Il cedolino di dicembre è l'unico formato che mancava. Porta la tredicesima e il conguaglio di fine anno con tre novità di
stampa: le righe C, il segno meno in coda (`1.000,00-`) e cinque voci nuove. Quando c'è dicembre, l'Anno fiscale smette di
stimare e dice il consuntivo; la stima di novembre resta come riga di controllo sulla bontà del modello. Le regole che il
cedolino vero ha mostrato entrano nel motore per la stima di dicembre del 2027.

Insieme, la prima integrazione della roadmap (§ 14.1): il netto del cedolino aggiorna in Cashflow l'entrata dello stipendio del
mese, quella che oggi Giorgio scrive a mano a inizio mese con la stima.

### 21.2 Il piano confrontato con il codice

| Piano | Nel codice | Che cosa cambia |
| --- | --- | --- |
| D-BP63: un campo `settlement` nuovo sul cedolino di dicembre | `PayslipData` ha già `MacRow` con la riga C per `fiscal`, `deductions` e `inps`; il layout (`intesaSanpaoloLayout.ts`) ha già le 15 posizioni della riga C (`derived: true`), e sul PDF vero cadono esattamente lì (y 134,3 · 71,9 · 259,1). `actualDecemberSettlement` (CH1) legge già M + C | **Nessun campo nuovo e nessuna migrazione**: il conguaglio è la riga C che c'è già |
| D-BP62: il parser legge le righe C | Il parser attuale, sul PDF vero, **scarta** `fiscal.C` (il meno in coda non è un numero per `parseItalianAmount`) e `deductions.C` (manca `days`, che è obbligatorio), e non vede `inps.C` | Due correzioni puntuali (R1, R2) |
| D-BP64: stima e consuntivo | Con dicembre, CH1 mostra già «Conguaglio: stima e reale»: le cause e il saldo **stimati a novembre**, poi il saldo reale e lo scarto (`decemberComparison`) | Il consuntivo diventa la lettura principale, cause comprese; la stima scende a una riga; si aggiunge il confronto del netto |
| D-BP65 regola 1: coefficiente troncato | `trunc4` c'è già (art. 13 c. 6) | — |
| D-BP65 regola 1: 65 € non riproporzionati | `employmentDeductionAnnualRaw` somma i 65 € e poi `employmentDeductionRaw` riproporziona tutto | Va corretto (R6) |
| D-BP65 regola 3: tredicesima senza rimborsi | La base è `monthlySalary` («RETRIBUZIONE MENSILE»), che comprende il concorso spese tram | Il parser legge le righe della testata (R3) |
| D-BP65 regola 4: cassa sanitaria sulla tredicesima | `thirteenthNet` toglie solo l'INPS | Va aggiunta (R7) |
| `9R62` «riduce l'imponibile» | Q9 toglie dall'imponibile solo le trattenute di categoria `pensionFund`/`healthFund` | Una proprietà nuova della categoria (R4) |
| — | **Difetto**: i messaggi di Q1–Q5 e Q9 ricevono centesimi e li stampano come euro («228.611,00 €» invece di 2.286,11) | Si corregge in DB1 (R5) |

### 21.3 Perimetro

**Incluso**: parser (righe C, segno in coda, righe della testata), voci nuove e categorie, Q9 e la nuova Q10, i messaggi delle
quadrature; il consuntivo di dicembre nell'Esploso, nell'Anno fiscale e nel blocco del piano azionario; le regole del motore
per la stima del 2027; l'entrata dello stipendio in Cashflow; un dicembre sintetico fra gli scenari; la suite privata con il
dicembre vero.

**Escluso**: il cedolino di gennaio con il conguaglio (PA11, resta di CH1); la formula del ricalcolo Sell to Cover finché PA14
è aperto (R9); le altre integrazioni della roadmap (Previdenza, RAL, registro operazioni); scrivere in Cashflow le entrate fuori
busta (il rimborso Sell to Cover resta una riga a mano); ristimare i mesi futuri della serie dello stipendio (D-BP74); i
cedolini integrativi (`sequence` ≥ 2) in Cashflow.

### 21.4 Casi d'uso

| # | Chi | Fa | Ottiene |
| --- | --- | --- | --- |
| DB-U1 | Dipendente | Carica il cedolino di dicembre | Tutte le quadrature tornano, Q10 compresa; le voci nuove sono classificate; il dettaglio mostra le righe C |
| DB-U2 | Dipendente | Apre l'Anno fiscale | Il verdetto dice il conguaglio a consuntivo; la tile dice le cause reali, il saldo reale, la stima di novembre in una riga e il netto stimato contro il reale con lo scarto per voce |
| DB-U3 | Dipendente | Apre l'Esploso | Dicembre è una riga come le altre, con sotto «di cui conguaglio …»; il totale è l'anno |
| DB-U4 | Dipendente con un piano azionario | Apre il blocco del piano | Rimborso lordo, ricalcolo di dicembre, rimborso netto, costo fiscale reale, saldo e quota a carico; «stima» solo sulle addizionali del N+1 |
| DB-U5 | Dipendente che ha collegato la categoria dello stipendio | Salva un cedolino | Nel riesame la casella «Aggiorna l'entrata di {mese} in Cashflow» è già spuntata; salvato, l'entrata ha il netto a pagare e la data valuta |
| DB-U6 | Come DB-U5, senza un'entrata nel mese | Salva | La casella dice «Crea l'entrata di {mese} in Cashflow» |
| DB-U7 | Dipendente | Apre un cedolino già salvato | Il riquadro «Cashflow» dice se l'entrata coincide e, se no, offre «Aggiorna l'entrata» |

### 21.5 Regole di calcolo e di lettura

**R1 — Segno in coda.** `parseItalianAmount` accetta un meno in coda (`'1.000,00-'` → −1000), oltre a quello in testa; mai
entrambi. Il bordo destro dell'importo si sposta di un carattere (circa 5 pt): resta dentro `COLUMN_TOL` (20 pt), quindi
`assignColumn` non cambia. Nessun altro mese stampa un meno in coda: gli scenari esistenti e la suite privata degli altri
nove mesi fanno da non regressione.

**R2 — La riga C esiste quando stampa qualcosa.** Per la sola riga C di `fiscal`, `deductions` e `inps`, una cella vuota è
zero, come nei totali (`t()` del template): la riga c'è appena ha un importo. Per M e A restano i campi obbligatori di oggi. Il
layout delle posizioni C passa da `derived: true` a `false` per i campi visti sul cedolino vero (aggiorna lo scheletro
`intesa-layout.json` con lo script di BP1: solo posizioni, nessun importo). Il valore annuale definitivo è A + C e si calcola
(`yearFinal(row)`), non si salva. Il dettaglio del cedolino mostra le sezioni «Fiscale, riga C», «Detrazioni, riga C» e «INPS,
riga C» quando ci sono, con la frase «C = conguaglio: si somma alla riga A».

**R3 — Le righe della testata.** Sopra «RETRIBUZIONE MENSILE» il cedolino stampa le sue componenti (etichetta e importo, una
per riga: stipendio, ad personam, concorso spese tram). Il template le legge in `PayslipData.salaryComponents?: { label:
string; amount: number }[]`, come stampate. Q11 (avviso): la loro somma è `monthlySalary` (±0,02). La **base della
tredicesima** è la somma delle componenti meno quelle il cui nome è in `INTESA_NOT_IN_THIRTEENTH` (oggi solo `CONCORSO SPESE`,
per prefisso); senza componenti (i cedolini già salvati, l'inserimento a mano) la base resta `monthlySalary`, come oggi.
«Rielabora» le aggiunge ai cedolini già salvati.

**R4 — Voci nuove.** In `INTESA_CODES`:

| Codice | Categoria | Note |
| --- | --- | --- |
| `5WTD` | `thirteenth` (c'è) | quantità = mesi in dodicesimi |
| `/4Y8` | `furtherDeduction` (c'è) | conguaglio dell'ulteriore detrazione, pagato fra le competenze come `/4W7` |
| `1137` | `otherDeduction` (c'è) | contributo di solidarietà del CCNL |
| `9R62` | **`equityPlanRecalc`** (nuova) | «Piano azionario: ricalcolo», trattenuta che riduce l'imponibile |
| `6CA6` | **`healthFundEmployer`** (nuova) con `invertSign` | «Cassa sanitaria: quota azienda», figurativa, stampata col segno sbagliato |

`CategoryDef` prende una proprietà `reducesTaxable: boolean`, vera per `pensionFund`, `healthFund` ed `equityPlanRecalc`: Q9
toglie dall'imponibile ogni trattenuta con quella proprietà (il caso speciale di oggi diventa la regola). `CodeMapping` prende
`invertSign?: true` (D-BP67): il template lo copia sulla voce (`PayslipLine.invertSign`), perché la mappatura si applica una
volta sola al salvataggio (§ 20.1) e chi legge non la rilegge; l'importo resta quello stampato (§ 5) e ogni lettore passa per
`lineAmount(line)` = importo × (−1 se `invertSign`). I benefit (`buildBenefits`, `grossFlow`) sommano `healthFundEmployer` alla
quota azienda della cassa. `4CLT` resta fuori (PA9).

**R5 — Quadrature.** (a) **Q10** (errore, come Q4): `totals.fiscal` = `fiscal.M.netTax` + `fiscal.C.netTax` + le addizionali
della riga M, ±0,02; un mese senza C ha C = 0, quindi vale in tutti i mesi. (b) Q9 usa `reducesTaxable` (R4). (c) Q6 non
cambia: la riga A non contiene la C. (d) I messaggi di Q1–Q5 e Q9 ricevono i centesimi divisi per 100 (`eur(f.actual / 100)`),
con un test che fallisce senza la correzione (WORKFLOW.md regola 9).

**R6 — Detrazione per lavoro dipendente.** Art. 13 c. 1 riproporzionato ai giorni, poi + 65 € **interi** quando R è nella
fascia del c. 1.1 (oggi 25.000–35.000 €): `employmentDeductionRaw = prorate(base(R)) + bonus(R)`. La soglia minima della
prima fascia resta com'è. Il coefficiente resta troncato a 4 decimali (`trunc4`). L'ulteriore detrazione resta riproporzionata
(D-BP5, confermato dal cedolino).

**R7 — La tredicesima nella stima.** Lorda = base di R3 × mesi lavorati / 12; netta per l'imponibile = lorda × (1 − aliquota
INPS − aliquota della cassa sanitaria, `healthRateOf`). Il fondo pensione dell'azienda (6% osservato) cresce già sulla
tredicesima (`onDecemberBase`). Nel netto stimato di dicembre (`decemberNet`, `estimatedDecemberFlow`) entra anche la cassa
sulla tredicesima.

**R8 — Voci attese con un importo** (D-BP65, Prosolidar). `ExpectedLine` prende `amount?: number` e `column?: 'deduction' |
'earning'`: una voce attesa con importo entra nella stima del netto del suo mese (una trattenuta lo abbassa) e, se ha una
categoria imponibile, nella proiezione. Si scrive in «Impostazioni delle buste paga» › Voci attese (il campo «Importo» accanto
ai mesi). Nessuna voce precaricata: la scrive chi la conosce.

**R9 — Ricalcolo Sell to Cover nella stima** (D-BP66). La riga «Ricalcolo del piano» della stima di dicembre compare solo se
l'anno ha un piano (`equityPlanTaxable` in un cedolino dell'anno). **La sua formula non si ricava da un solo cedolino** (PA14):
finché PA14 è aperto la riga dice «non stimato» e non entra nel netto stimato, e la frase della stima lo nomina. Chiuso PA14, la
formula va in `lib/payslips/tax/equityRecalc.ts` con il suo test.

**R10 — Il consuntivo dell'anno.** Con il dicembre principale dell'anno (sequence 1):
- `actualYear(payslips, year)`: R = `fiscal.A.taxable` + `fiscal.C.taxable`, giorni = `deductions.A.days`, IRPEF lorda,
  detrazioni e IRPEF netta = A + C (più la riga C di un gennaio confermato, R1 di § 20.4);
- le cause del conguaglio si calcolano con `breakdownSettlement` su questi valori (non sulla proiezione): stesse righe, stesso
  segno, sommano al saldo reale al centesimo (il residuo di arrotondamento, se c'è, va nell'ultima riga e il test lo limita a
  ±0,05);
- `decemberComparison` resta il calcolo della stima, fatto con i cedolini fino a novembre e con il motore **di oggi** (D-BP76).

**R11 — Netto di dicembre: stimato e reale** (D-BP64). `decemberNetComparison` = { stimato (`estimate.decemberNet` della stima
di novembre), reale (`totals.netPay` di dicembre), scarto, voci }. Le voci sono lo scarto per colonna dell'Esploso: lordo
(stipendio e tredicesima, ciascuno a sé), INPS, cassa e altre, IRPEF (M + C − ulteriore detrazione di dicembre), addizionali e,
per nome, ogni trattenuta o competenza di dicembre che la stima non conteneva (`9R62`, `1137` senza R8). Le voci sommano allo
scarto al centesimo; per costruzione non c'è un resto.

**R12 — Il blocco del piano a consuntivo** (D-BP68). Con dicembre, `buildPlanCost` legge R10:
- **rimborso lordo** = i rimborsi Sell to Cover scritti sui cedolini dell'anno (`offPayslip`);
- **ricalcolo di dicembre** = Σ `equityPlanRecalc` dell'anno, col segno di una trattenuta;
- **rimborso netto** = lordo − ricalcolo;
- **IRPEF in più** = IRPEF lorda(R) − IRPEF lorda(R₀) e **detrazioni perse** = detrazioni(R₀) − detrazioni(R), con
  R₀ = R − imponibile del piano (`923D`) + ricalcolo e le regole di R6 sui giorni di A;
- **saldo** = rimborso netto − IRPEF in più − detrazioni perse;
- **quota a carico** = saldo − addizionali del N+1 sul reddito del piano (regionale e comunale a R e a R₀, senza acconto),
  l'unica riga con «stima»; senza residenza la quota a carico non si dice.
Senza dicembre il blocco resta quello di PA1.

**R13 — Che cosa mostra la pagina** (schizzi § 21, sezioni 1–2):
- **Esploso**: dicembre è una riga piena (niente corsivo né «(stima)»); sotto, una riga sottile «di cui conguaglio +X € a tuo
  favore (riga C del cedolino) · stimato a novembre +Y €» (segni di D-BP21 a); sparisce «Totale anno (con dicembre stimato)».
  A 390 la riga sottile va sotto la cella IRPEF della tabella compatta.
- **Anno fiscale**: il verdetto al passato («A dicembre il conguaglio ti ha rimborsato X €.» / «… ti ha trattenuto X €.»), la
  frase sotto cita la stima di novembre. La tile «Conguaglio di dicembre» porta l'etichetta «consuntivo» al posto di «stima»:
  cause reali (R10), «Saldo di dicembre» reale, il conto al centesimo, una riga «Stimato a novembre · scarto», poi «Netto di
  dicembre: stimato · reale · scarto» con le voci di R11 su una riga di testo. La striscia sotto il verdetto (CH1) tiene
  «Scarto sulla stima».
- Un anno chiuso (CH2) disegna quello che la fotografia contiene: un anno chiuso prima di DB2 resta com'era.

### 21.6 L'entrata dello stipendio in Cashflow (DB3)

**C-R1 — Il collegamento** (D-BP70). In «Impostazioni delle buste paga», per ogni datore:
`employers[i].cashflowIncome?: { categoryId: string; subCategoryId?: string; cashAssetId?: string }`. Il selettore propone le
categorie di tipo entrata dell'account (prima quelle di `laborIncomeCategoryIds`) e i conti di liquidità. Senza collegamento non
compare niente in nessun punto.

**C-R2 — Quale riga.** Le entrate dell'account (`ownerId` = `payslip.accountId`) di quella categoria (e sottocategoria, se
scritta) con la data nel mese del periodo del cedolino (giorni italiani), escluse quelle già collegate a un altro cedolino. Una →
è quella. Nessuna → si propone di crearla (D-BP75). Due o più → la casella chiede quale, con data e importo di ciascuna. La riga
può venire da una serie o essere scritta a mano: non importa.

> **Correzione del 30/12/2026** (card «Non proporre una seconda entrata se la valuta del cedolino cade nel mese dopo», rilievo
> S2 della PR #409). Categoria: **Critico** (un salvataggio che muove il saldo). Specifica: Claude · Codice: Claude · Review:
> da decidere. La riga si scrive alla data valuta (C-R3), che può cadere in un altro mese: cercarla solo nel mese del periodo
> faceva proporre «Crea», con un secondo accredito. Oltre alle righe del mese del periodo contano quindi: la riga a cui il
> cedolino punta, quella che il cedolino (o quello sostituito) ha scritto, e una riga **non collegata datata esattamente alla
> data valuta** (dopo «Elimina», o scritta a mano il giorno dell'accredito). La lettura copre dal mese del periodo al mese
> della data valuta (`payslipRowsWindow`). **Dopo la review di Codex** (PR #425, R1 e R2): la riga del cedolino sostituito è
> ammessa ma non preferita (con un'altra accanto si chiede quale), resta candidata anche dopo essere stata scollegata, e la
> lettura copre un mese prima e uno dopo il periodo, così la si vede quando il nuovo cedolino non ha la data valuta. **Dopo la verifica di Codex**: le righe che i cedolini nominano (quella puntata, quella sostituita) si leggono anche per id
> quando la finestra non le contiene, ovunque siano; una riga cancellata vale nessuna riga, una lettura fallita non propone
> niente. La riga liberata da «Sostituisci» vale solo per lo stesso datore e periodo. Un altro giorno del mese dopo resta fuori: è lo stipendio successivo. Se c'è una
> riga nel mese e una alla data valuta, si chiede quale.
> Casi a mano: periodo 2026-11, valuta 10/12, netto 1.800 € → riga scritta il 10/12, riaprendo il dettaglio «coincide» (una
> entrata, non due); dopo «Elimina» e nuovo caricamento «Aggiorna» quella riga; una stima di dicembre del 27/12 non si tocca.

**C-R3 — Che cosa si scrive** (D-BP72, D-BP73). Importo = `totals.netPay`; data = `valueDate` (senza data valuta, la data della
riga resta); conto = quello della riga, o `cashAssetId` del collegamento per una riga nuova. Il netto a 0 (incapienza) non scrive
niente: al posto della casella la frase «Netto 0,00 €: l'entrata di {mese} resta com'è». Il rimborso Sell to Cover e le altre
entrate fuori busta non entrano (sono righe a sé, a mano).

**C-R4 — Quando** (D-BP71). Nel riesame, il riquadro «Cashflow» sta sopra le quadrature con la casella **già spuntata**; il
salvataggio del cedolino e quello dell'entrata sono due scritture in fila (prima il cedolino): se la seconda fallisce, il
cedolino resta salvato e un avviso lo dice, con «Riprova». Nel dettaglio di un cedolino già salvato lo stesso riquadro dice
«L'entrata di {mese} coincide» oppure «L'entrata dice X, il cedolino Y» con il pulsante «Aggiorna l'entrata». Bloccato in
modalità demo.

**C-R5 — Come si scrive.** Una funzione di servizio `applyPayslipToIncome` (in `lib/services/`) che fa **la stessa modifica del
dialogo delle spese**: `updateExpense` (che segna i mesi dei totali, `markExpenseMonthsChanged`) e gli effetti sul saldo del conto
con `editBalanceEffects` + `applyBalanceEffects` (una riga futura resta in attesa del suo giorno, una passata sposta il conto della
differenza). La creazione usa `createExpenseSettledOnDate`. Il calcolo degli effetti si estrae dal dialogo in una funzione pura
condivisa, senza cambiare il comportamento del dialogo (test di non regressione sul dialogo e sulla funzione).

**C-R6 — Il legame.** `Payslip.linkedExpenseId` (il campo riservato del § 5) e `Expense.linkedPayslipId`. Il dialogo della
spesa, su una riga collegata, dice «Aggiornata dal cedolino di {mese}». Cancellare il cedolino lascia l'entrata e toglie i due
campi; cancellare l'entrata toglie `linkedExpenseId`. «Rielabora» che cambia il netto non riscrive l'entrata: il dettaglio
mostra la differenza (C-R4). Le regole di `expenses` (R5 della forma minima) e di `payslips` vanno provate con
`npm run test:rules` con i campi nuovi.

**C-R7 — I mesi dopo.** Solo la riga del mese del cedolino (D-BP74). La serie dello stipendio, se c'è, resta com'è.

### 21.7 Decisioni

| ID | Decisione | Alternative scartate | Motivo |
| --- | --- | --- | --- |
| D-BP62 | **Il parser legge la riga C e il meno in coda in tutte le sezioni** (R1, R2) | Un ramo dedicato a dicembre | Gennaio e febbraio con il conguaglio hanno le stesse righe; gli altri mesi non stampano né C né meno in coda e restano uguali |
| D-BP63 | **Il conguaglio è la riga C che il modello ha già**; il valore annuale è A + C, calcolato | Un campo `settlement` nuovo; una riga separata come un tredicesimo cedolino | Il codice ha già `MacRow` con C e CH1 la legge (§ 21.2); una riga separata raddoppierebbe i casi in ogni somma |
| D-BP64 | **Con dicembre il consuntivo sostituisce la stima ovunque**; la stima resta in una riga «stimato · reale · scarto», per il saldo e per il netto, con le voci dello scarto (R10, R11, R13) | Sostituirla e basta; stima e reale sempre affiancati | Si vede quanto è buono il modello senza raddoppiare la pagina |
| D-BP65 | **Regole del motore dal cedolino vero**: 65 € interi, tredicesima senza rimborsi, cassa sanitaria sulla tredicesima, fondo pensione anche sulla tredicesima; il contributo di solidarietà come **voce attesa con importo** (R6–R8) | Il contributo fisso nel motore | Vale anche per chi non ha quel CCNL |
| D-BP66 | **Il ricalcolo Sell to Cover si stima solo con un piano nell'anno** (R9); la formula aspetta PA14 | Non stimarlo mai | Con un piano la riga c'è; senza formula verificata si dice «non stimato» invece di inventarla |
| D-BP67 | **`invertSign` sulla mappatura del codice**, copiato sulla voce (R4) | Una regola speciale per `6CA6` | Lo stesso difetto di stampa può tornare su un altro codice; la mappatura è il posto dove si corregge una voce |
| D-BP68 | **Il blocco del piano a consuntivo** (R12): rimborso lordo, ricalcolo, rimborso netto, costo fiscale reale, saldo, quota a carico; «stima» solo sulle addizionali del N+1 | Tenere le cifre stimate di PA1 | Dopo dicembre le cifre sono stampate |
| D-BP69 | **Nel repository un dicembre sintetico** con cifre inventate; il dicembre anonimizzato e le cifre di Giorgio solo in `.private/` e nella Library | Committare il dicembre anonimizzato con una deroga a D-BP0 | D-BP0: il fork è pubblico e stipendio, tredicesima, piano e data di assunzione insieme identificano la persona |
| D-BP70 | **Si collega una categoria, non una serie** (C-R1, C-R2): l'app cerca l'entrata del mese in quella categoria | Collegare una serie; cercare da sola un'entrata da lavoro | Giorgio scrive la stima a mano a inizio mese: il collegamento per categoria vale con o senza una serie, ed è deterministico |
| D-BP71 | **Una casella già spuntata nel riesame**, un pulsante nel dettaglio (C-R4) | Aggiornare senza chiedere | Si vede prima che cosa cambia in Cashflow |
| D-BP72 | **Si scrive il netto a pagare**; le entrate fuori busta restano righe a sé; con l'incapienza non si scrive (C-R3) | Netto + fuori busta | Il rimborso del piano non passa dalla busta né dallo stesso accredito |
| D-BP73 | **La data diventa la data valuta** (C-R3) | Tenere la data della serie | Il conto si muove il giorno in cui lo stipendio arriva |
| D-BP74 | **Solo il mese del cedolino** (C-R7) | Ristimare i mesi seguenti | Dicembre e luglio non sono mesi tipici: una nuova stima sui mesi dopo sarebbe sbagliata |
| D-BP75 | **Senza riga nel mese, si propone di crearla** (C-R2) | Non fare niente | Il cedolino basta a scrivere l'entrata |
| D-BP76 | La stima di confronto si **ricalcola con il motore di oggi** sui cedolini fino a novembre; non si salva | Salvare la stima al momento del primo dicembre | Nessun dato nuovo da salvare; un anno chiuso (CH2) ha già la sua fotografia. Effetto: dopo DB2 la stima 2026 cambia (meglio), e lo scarto mostrato è quello del modello nuovo |
| D-BP77 | `equityPlanRecalc` e `healthFundEmployer` sono **categorie nuove** (la lista cresce, § 5) | Riusare `equityPlanTax` e `healthFund` | `equityPlanTax` non tocca l'imponibile; `healthFund` comprende `4CLT`, ancora aperta (PA9) |
| D-BP78 | `reducesTaxable` sulla categoria al posto del caso speciale di Q9 | Aggiungere `9R62` al caso speciale | Una proprietà della categoria vale anche per la proiezione e per un template futuro |
| D-BP79 | Tre PR, non due: l'entrata in Cashflow è una PR a sé (DB3) | Metterla nella PR dell'interfaccia | Tocca l'area Cashflow (il dialogo delle spese, i saldi dei conti): va in coda dietro a ogni altro lavoro su Cashflow |

### 21.8 Punti aperti

| # | Punto | Quando si chiude |
| --- | --- | --- |
| PA3 | **Chiuso il 18/12/2026** dal cedolino vero: il ricalcolo sta nella riga C (fiscale, detrazioni, INPS IVS 1%); la riga A non lo contiene; la tredicesima è una voce `5WTD` con la quantità in dodicesimi | — |
| PA14 | Formula del ricalcolo Sell to Cover di dicembre (`9R62`): su quale base e con quale aliquota Intesa ricalcola il rimborso di luglio. Un solo cedolino non basta a ricavarla | Regolamento del piano o ufficio del personale (Giorgio); prima di dare una cifra in R9 |
| PA15 | `6CA6` ogni anno? È sempre una integrazione di dicembre o può comparire in altri mesi? | Il cedolino di dicembre 2027 |
| PA11 | (resta aperto, § 20.6) Il conguaglio stampato a gennaio | Il primo gennaio vero con la riga C |

### 21.9 Criteri di accettazione (cifre inventate e tonde)

**Scenario sintetico di dicembre** (`__tests__/fixtures/payslips/scenarios.ts`, decimo scenario, PDF generato con
`renderPayslipPdf`): testata con tre componenti, stipendio 2.440,00 · ad personam 50,00 · concorso spese tram 10,00 =
«RETRIBUZIONE MENSILE» 2.500,00; voci `0RLM` 2.500,00, `/4W7` 40,00, `/4Y8` 200,00, `5WTD` 2.075,00 (quantità 10:
2.490,00 × 10/12), `1137` 10,00, `9R62` 100,00, `6CA6` −50,00 figurativo; riga C fiscale con IRPEF lorda e netta col meno in
coda, riga C delle detrazioni senza giorni, riga C INPS con il solo IVS 1% negativo. Le altre cifre le fissa l'implementazione,
tonde e coerenti con Q1–Q10 per costruzione, con il conto a mano nel commento dello scenario.

- **DB-K1 (R1)** `parseItalianAmount('1.000,00-')` = −1000; `'-1.000,00'` = −1000; `'-1.000,00-'` = null; `'12,5-'` = −12,5.
- **DB-K2 (R2, R3)** Il template sul dicembre sintetico restituisce `fiscal.C`, `deductions.C` (con `days` 0) e `inps.C` (`taxable`
  e `contributions` 0, `ivs1pct` negativo), le tre componenti della testata, e nessun avviso di riga incompleta. Sui nove scenari
  esistenti il risultato è identico a oggi (snapshot), salvo `salaryComponents` se i PDF rigenerati le stampano.
- **DB-K3 (R4, R5)** Sul dicembre sintetico Q1–Q10 tornano; Q9 fallisce se `9R62` è mappato su `otherDeduction`. Un messaggio di
  Q1 fallita su 2.286,11 € la stampa così (prima della correzione: «228.611,00 €»). Q10 fallisce di 0,10 se `totals.fiscal` è
  alterato di 0,10.
- **DB-K4 (R4)** `lineAmount` di `6CA6` = +50,00; i benefit dell'anno crescono di 50,00 con il dicembre sintetico.
- **DB-K5 (R6)** R = 30.000,00, 305 giorni, anno 2026: coefficiente (50.000 − 30.000) / 22.000 = 0,90909… → 0,9090;
  1.910 × 0,9090 = 1.736,19; × 305/365 = 1.450,79; + 65 = **1.515,79** (oggi il motore dà 1.505,10: 65 € riproporzionati).
  Ulteriore detrazione, R = 36.000,00, 305 giorni: 1.000 × 4.000/8.000 = 500,00 × 305/365 = **417,81**.
- **DB-K6 (R3, R7)** Base della tredicesima sul dicembre sintetico 2.490,00, non 2.500,00; mesi 10 → lorda 2.075,00; cassa
  sanitaria 1,10% → 22,83 (2.075,00 × 0,011 = 22,825 → 22,83 al centesimo come il cedolino; il test fissa l'arrotondamento).
  Senza componenti la base è `monthlySalary` (i nove scenari: stima di oggi invariata tranne R6 e la cassa).
- **DB-K7 (R8)** Una voce attesa `1137`, dicembre, 10,00, trattenuta: il netto stimato di dicembre scende di 10,00.
- **DB-K8 (R9)** Con un piano nell'anno la stima ha la riga «Ricalcolo del piano: non stimato» e il netto stimato non la
  contiene; senza piano la riga non c'è.
- **DB-K9 (R10, R11)** Sui nove scenari + dicembre sintetico: le cause reali sommano al saldo reale entro ±0,05; le voci del netto
  sommano allo scarto al centesimo; `9R62` e `1137` compaiono per nome.
- **DB-K10 (R12)** Saldo del piano a consuntivo sugli scenari: conto a mano nel commento del test (rimborso, ricalcolo 100,00,
  IRPEF a R e R₀ per scaglioni, detrazioni con R6).
- **DB-K11 (C-R2, C-R3)** Funzione pura `matchIncomeRow`: una riga nel mese → quella; nessuna → `create`; due → `choose`; una riga
  già collegata a un altro cedolino è esclusa; il netto 0 → `skip`.
- **DB-K12 (C-R5)** `applyPayslipToIncome` su una riga passata con conto collegato 2.100,00 → 1.800,00: il conto scende di 300,00;
  su una riga futura il conto non si muove e la riga resta in attesa; i mesi dei totali segnati sono quelli della data vecchia e
  nuova.
- **DB-K13 (e2e)** `e2e/buste-paga.dicembre.spec.ts`: nove scenari + dicembre sintetico → Esploso con la riga del conguaglio,
  Anno fiscale «consuntivo» e le due righe di confronto. `e2e/buste-paga.cashflow.spec.ts`: collegamento della categoria, entrata
  stimata del mese scritta nell'emulatore, salvataggio del cedolino → l'entrata ha netto e data valuta; dettaglio «coincide».
- **DB-K14 (suite privata, solo Mac)** Il dicembre anonimizzato in `.private/fixture_buste_paga/`: gli attesi del JSON di Giorgio,
  Q1–Q10 su tutti i dieci mesi, l'imponibile del mese, le detrazioni annue (lavoro dipendente e ulteriore), il saldo del piano, le
  rate delle addizionali 2027 con la residenza di Giorgio; le cifre vere stanno solo nei file di `.private/`.

### 21.10 Step (in fila)

| Step | Contenuto | File principali | Dipende da |
| --- | --- | --- | --- |
| **DB1** | Parser e modello: R1–R5 (segno in coda, riga C, componenti della testata, voci e categorie nuove, `invertSign`, `reducesTaxable`, Q9, Q10, messaggi), il dicembre sintetico e il suo PDF, il dettaglio con le righe C, «Rielabora» per le componenti; suite privata DB-K14 (parte parser) | `lib/payslips/{italianNumber,categories,checks,payslipNarrative}.ts`, `lib/payslips/templates/{intesaSanpaolo,intesaSanpaoloCodes,intesaSanpaoloLayout}.ts`, `types/payslip.ts`, `__tests__/fixtures/payslips/{scenarios,intesa-layout.json,renderPayslipPdf}.ts`, `PayslipDetailDialog.tsx` | — |
| **DB2** | Motore e interfaccia: R6–R13, `PAYSLIP_ENGINE_VERSION` alzata (D-BP53), Voci attese con importo; Esploso, Anno fiscale, blocco del piano; guida § DB | `lib/payslips/tax/{formulas,projection,settlement,settlementBreakdown}.ts`, `lib/payslips/summary/{fiscalYear,decemberRow,planCost,grossFlow,history}.ts`, `lib/payslips/expectedLines.ts`, `PayslipsFiscalYear.tsx`, l'Esploso, `PayslipSettingsDialog.tsx` | DB1 |
| **DB3** | Entrata in Cashflow: C-R1–C-R7, la funzione degli effetti estratta dal dialogo delle spese, le regole provate | `types/{payslip,expenses}.ts`, `lib/services/{payslipService,expenseService}.ts`, `lib/services/payslipIncome.ts` (nuovo), `lib/utils/payslipIncome.ts` (nuovo), `PayslipReviewDialog.tsx`, `PayslipDetailDialog.tsx`, `PayslipSettingsDialog.tsx`, `components/expenses/ExpenseDialog.tsx` | DB1 (può andare prima o dopo DB2); nessun altro lavoro aperto su Cashflow |

Ogni step è un thread, un branch dal `main` del fork e una PR in bozza; la guida `doc/guide/buste-paga.md` si aggiorna nella
stessa PR (§ DB) e qui sotto si aggiunge un «Esito DBn». **Giro Mac** dopo DB2 e dopo DB3: `perf:build`/`perf:budget` di
`/dashboard/buste-paga` (e di `/dashboard/cashflow` per DB3), `mobile:budget` delle due schede, giudizio visivo a 1440 e 390
contro gli schizzi, la suite privata DB-K14.

**Esito DB1 (18/12/2026).** Guida: `doc/guide/buste-paga.md` § DB1. Fatto: R1–R5 per intero e il dicembre sintetico. `parseItalianAmount` legge il meno in coda; la riga C di `fiscal`, `deductions` e `inps` esiste appena stampa un importo, con le celle vuote a zero (`macRow(…, emptyIsZero)`); il template legge le righe della testata in `PayslipData.salaryComponents` (importi con il bordo destro a 263,5, tolleranza di colonna) e passa alla versione 2 (`intesa-sanpaolo@2`, quindi «Rielabora» è offerto ai cedolini già salvati e porta le componenti insieme alla nuova lettura; non sono una differenza da decidere). Cinque codici nuovi in `INTESA_CODES`; due categorie nuove (`equityPlanRecalc`, `healthFundEmployer`, D-BP77); `CategoryDef.reducesTaxable` (D-BP78: fondo pensione, cassa sanitaria e ricalcolo del piano) governa Q9; `invertSign` sulla mappatura, copiato sulla voce, con `lineAmount(line)` per ogni lettore (D-BP67) e letto da `grossFlow` nella quota azienda della cassa (i benefit dell'anno crescono di 50,00 con il dicembre sintetico). Quadrature: **Q10** (errore: IRPEF netta M + C + addizionali = trattenute fiscali, «manuale» non verificabile) e **Q11** (avviso: le righe della testata sommano alla retribuzione mensile, non verificabile senza componenti, il punto Q11 della R3). I messaggi di Q1–Q5, Q9 e Q10 stampano gli euro e non i centesimi (R5 d). Il dettaglio e il riesame mostrano le sezioni «INPS, riga C», «Fiscale, riga C», «Detrazioni, riga C» con la frase «C = conguaglio: si somma alla riga A» solo quando ci sono. Scenari: i dieci mesi stampano ora le tre righe della testata (2.440,00 + 50,00 + 10,00); `buildScenarios()` resta i nove di prima, `buildDecemberScenario()` e `buildAllScenarios()` portano il dicembre (conto a mano nel commento di `buildDecember`); `scripts/payslips/generateFixtures.mts` genera tutti e dieci.

Scostamenti dalla specifica: **(a)** i layout delle posizioni della riga C passano a `derived: false` solo per i campi visti sul cedolino vero (imponibile, IRPEF lorda, detrazioni, IRPEF netta, lavoro dipendente e IVS 1%); `inps.*.ivs1pct` sposta il bordo destro da 201,1 a 205,9, la posizione vera. **(b)** `deductions.C.days` non è stampato dal cedolino: resta zero per costruzione (R2) e il rendering sintetico lo lascia vuoto. **(c)** Il test sullo scheletro del layout si arricchisce di `salaryComponents` (posizioni, nessun valore); il test privato accetta fino a 10 pt di scarto sul bordo destro di un importo con il meno in coda.

Verifiche: Vitest completo 438 file, 8980 test verdi; `tsc` e `eslint` puliti; il template sui dieci PDF veri anonimizzati della Library (nella suite privata, `.private/fixture_buste_paga/`, DB-K14 parte parser): Q1–Q11 tornano su tutti i dieci mesi, nessuna segnalazione di lettura, le tre componenti della testata in ogni mese, la riga C solo a dicembre, i confronti con i JSON attesi (riga C e trattenute fiscali comprese) verdi. Le cifre vere restano in `.private/` e non entrano nel repository. Il giro Mac (`perf:build`/`perf:budget`, `mobile:budget`, il giudizio visivo del dettaglio) tocca solo il dettaglio e il riesame, e va fatto con DB2.

**Esito DB2 (18/12/2026).** Guida: `doc/guide/buste-paga.md` § DB2. Fatto: R6–R13 e `PAYSLIP_ENGINE_VERSION` `2026.12-2`. Motore: il +65 € intero (`employmentBonus`), la tredicesima sulla testata senza tram e con la cassa sanitaria, le voci attese con importo nel netto stimato e, quando la categoria lo dice, nel reddito; il netto di dicembre composto in centesimi (`decemberParts`), quindi coincide con l'Esploso; «Ricalcolo del piano: non stimato» con un piano. Consuntivo: `lib/payslips/summary/actualYear.ts` (`buildActualYear`, `compareDecemberNet`), il modello porta `actual` (facoltativo, uno snapshot chiuso prima resta valido); verdetto al passato, striscia con saldo e reddito reali, riquadro «Conguaglio di dicembre» con il chip «consuntivo», la riga «Stimato a novembre · scarto» e il netto «stimato · reale · scarto» con il «Perché»; l'Esploso con dicembre pieno e la riga sottile del conguaglio; il blocco del piano a consuntivo (`buildPlanActual`). Corretto un difetto: la riga C di dicembre finiva in Addizionali (`explodePayslip`).

Scostamenti dalla specifica, approvati nel piano: **(a)** le cause reali si calcolano sulle cifre stampate invece che con `breakdownSettlement` sui valori dell'anno, così sommano al saldo per costruzione senza una riga «Arrotondamenti»; **(b)** la riga sottile dell'Esploso confronta il conguaglio con la stima di novembre della cella IRPEF intera, perché la stima non separa il conguaglio dall'IRPEF della tredicesima; **(c)** il verdetto dice «La stima di novembre diceva X € a tuo favore/da pagare» in parole; **(d)** la striscia con dicembre mostra «Reddito dell'anno · reale» (riga A + riga C) al posto del proiettato.

Verifiche nel cloud: Vitest completo 438 file, 8973 test verdi (nuovo `__tests__/payslipDecemberEngine.test.ts`, DB-K5–DB-K10 con il conto a mano nei commenti); `tsc` ed `eslint` puliti; e2e `buste-paga*` 7/7 verdi sugli emulatori (nuovo `e2e/buste-paga.dicembre.spec.ts`, DB-K13 per la parte DB2; gli altri allineati alle cifre nuove: tredicesima 2.075,00, saldo +1.398,79, R 29.326,81; e ai controlli Q10–Q11 e al parser `@2` di DB1, rossi da DB1). Catture a 1440 e 390 nella Library `buste-paga/db2/`. Restano per il giro Mac di DB1+DB2: `perf:build`/`perf:budget` e `mobile:budget` di Buste paga, il giudizio visivo a 1440/390 contro gli schizzi, la suite privata DB-K14 con il dicembre vero. Difetto già noto e fuori da DB2: la striscia su telefono colora di rosso le cifre «da pagare» (D-BP21 a).

**Esito DB3 (18/12/2026).** Guida: `doc/guide/buste-paga.md` § DB3. Fatto: C-R1–C-R7. Collegamento per datore in «Impostazioni delle buste paga» (`employers[i].cashflowIncome`); `matchIncomeRow`, `incomeTarget` e le frasi in `lib/utils/payslipIncome.ts`; `applyPayslipToIncome` in `lib/services/payslipIncome.ts` sopra `updateExpense`/`createExpenseSettledOnDate` e gli effetti di `editedRowSettlement`, estratta dal dialogo delle spese e usata da lui (non regressione: stessi effetti e stessa attesa del calcolo di prima su sei casi). Il riquadro «Cashflow» nel riesame (spuntato, «Riprova» se l'entrata fallisce dopo il cedolino) e nel dettaglio («coincide» / «dice X, il cedolino Y», «Aggiorna l'entrata»). `Payslip.linkedExpenseId` ed `Expense.linkedPayslipId`, puliti alla cancellazione dell'uno o dell'altra.

Scostamenti dalla specifica: **(a)** il co-titolare che cancella l'entrata non può togliere il puntatore dal cedolino privato di chi l'ha caricato (le regole lo rifiutano, ed è giusto): il puntatore orfano si legge come nessun legame, senza regole nuove. **(b)** Il dialogo della spesa nomina il mese della riga, non quello del cedolino, perché il co-titolare non può leggere il cedolino. **(c)** Una riga nuova senza data valuta prende l'ultimo giorno del mese. **(d)** Il dettaglio offre «Crea l'entrata» quando nel mese non c'è una riga, come il riesame.

Verifiche nel cloud: Vitest completo 440 file verdi (nuovi `__tests__/payslipIncome.test.ts`, DB-K11 e non regressione del dialogo, e `__tests__/payslipIncomeService.test.ts`, DB-K12 sul servizio vero con un Firestore finto: 2.100,00 → 1.800,00 abbassa il conto di 300,00, una riga futura resta in attesa, i mesi dei totali vecchio e nuovo); `tsc` ed `eslint` puliti; `npm run test:rules` 56/56 (quattro casi nuovi); e2e `e2e/buste-paga.cashflow.spec.ts` (DB-K13, seconda metà) e gli altri `buste-paga*` 9/9; `cashflow*` desktop 42/42 (`cashflow.picker-grid` una volta rosso nella corsa intera e verde da solo, senza legame con DB3). Restano per il giro Mac di DB1+DB2+DB3: `perf:build`/`perf:budget` di `/dashboard/buste-paga` e `/dashboard/cashflow`, `mobile:budget` delle due schede di Buste paga, il giudizio visivo del riquadro a 1440/390, la suite privata DB-K14.
