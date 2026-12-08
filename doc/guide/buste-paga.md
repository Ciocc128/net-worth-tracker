# Buste paga (BP6, BP7) — pagina, caricamento, revisione, Anno fiscale

Dossier: `doc/buste-paga/README.md` (§ 11.1–11.4, D-BP17–D-BP27, Esito BP6 e BP7).

## Cosa c'è
- Rotta `/dashboard/buste-paga` (voce «Buste paga» dopo «Analisi spese»), area della vista `bustePaga` (spenta in Essenziale, accesa in Completa).
- Scheda Cedolini: verdetto («A novembre ti sono arrivati X.»), tre celle, avvisi, Esploso (LA tile) e, nell'ordine di D-BP17, Dove va il lordo · Cascata · Cumulati · Aliquote · Netto mese per mese · Benefit · Straordinari · La RAL negli anni (BP7). Sotto `desktop:` l'Esploso è aperto, le altre sono righe chiuse con la risposta (`useMobileSections`, route `buste-paga`, tab `cedolini`).
- Scheda Anno fiscale (`?tab=anno`, BP7): `buildFiscalYear` compone il motore di BP4 sui cedolini dell'anno (un datore solo, D-BP12); `PayslipsFiscalYear` mostra verdetto, striscia, Conguaglio (LA tile), Reddito, Implicito contro proiezione, Marginale, Addizionali dell'anno dopo e la riga chiusa Parametri (chiusa a ogni larghezza, `rowsAtDesktop`).
- Esploso: `lib/payslips/summary/exploded.ts`. Ogni riga somma al centesimo: Lordo + Ult. detraz. − INPS − Cassa e altre − IRPEF netta − Addizionali − Una tantum = Incassato. «Cassa e altre» è un residuo; Incassato = netto − incapienza. Un cedolino aggiuntivo si somma al suo mese. «Lordo» del verdetto = solo la retribuzione.
- Caricamento: `PayslipHeaderActions` (bottone pieno «Carica cedolino», «Inserisci a mano»), coda ordinata per periodo (`prepareUpload`, `orderByPeriod`), duplicato per hash → toast «già caricato» (`findPayslipByHash`).
- Revisione: `PayslipReviewDialog` — PDF a sinistra (`renderPdfPage`, riquadro del campo), campi a destra, chip Q1–Q9, «corretto a mano · letto X» (`applyFieldEdit`: `manualEdits` tiene il PRIMO valore letto), codici non classificati con select (scritti in `codeMappings` dopo il salvataggio), scelta Sostituisci / Aggiungi come cedolino aggiuntivo. Un controllo in errore chiede «Salva comunque». Oltre 900 KB il PDF non si salva.
- Modalità manuale: PDF di un altro datore o lettura fallita → `ManualPayslipFields`.
- Dettaglio: `PayslipDetailDialog` (Modifica, Elimina a due tocchi, Apri PDF).

## Punti delicati
- I cedolini sono privati di chi li carica (`useAuth().user.uid`, non `ownerId`), mai nella cache persistita.
- pdfjs: un canvas non regge due render insieme e distruggere il documento subito dopo il render lo svuota → `renderPdfPage` restituisce un `destroy()` chiamato dal cleanup, un canvas nuovo per ogni effetto.
- pdfjs e Safari: il testo si legge con `page.streamTextContent().getReader()` (`readTextItems` in `pdfText.ts`), mai con `page.getTextContent()`, che fa `for await` su uno stream: Safari 26.3 non lo sa fare, il PDF si disegnava e ogni cedolino finiva nei campi a mano (08/12/2026). Il WebKit di Playwright (26.5) lo sa fare e non lo mostra: il Vitest e l'e2e tolgono `Symbol.asyncIterator` agli stream.
- `useSavePayslip` attende le invalidazioni: il file successivo di una coda vede `saved` fresco (altrimenti falso Q6).
- Nessuna richiesta di rete oltre Firebase durante l'estrazione (lo verifica l'e2e).
- Il Chromium del cloud stampa «1836,42» senza il punto delle migliaia.
- Regole Firestore di BP3: da pubblicare a mano.

## BP7 — Anno fiscale e tile della storia
- Funzioni pure in `lib/payslips/summary/`: `fiscalYear.ts` (modello, cause, verdetto, striscia, messaggio RF-13), `grossFlow.ts` (rami del Sankey), `history.ts` (cascata, cumulati e «Da sempre», aliquote, netto ordinario, benefit, straordinari, RAL). Tutto in euro, somme in centesimi, test `__tests__/payslipSummaries.test.ts` con cifre fatte a mano sui 9 scenari.
- **Segni** (D-BP21 a): il motore dice «+ = trattenuta», la UI inverte con `favour = −engine`: «+» e `text-positive` per «a tuo favore», «−» nell'inchiostro per «da pagare», mai il rosso. Il saldo di dicembre è `estimate.december` (IRPEF ordinaria di dicembre + conguaglio); le tre cause del § 9.6 sommano al solo conguaglio, per questo la tabella aggiunge «IRPEF ordinaria di dicembre» e le righe sommano al saldo al centesimo (test).
- **Dove va il lordo**: i rami a destra sommano al «lordo in busta» (retribuzione + ulteriore detrazione) al centesimo; «Cassa sanitaria (tua quota)» e «Altre trattenute» dividono il residuo `fundsAndOther` senza mai uscire dalla somma. I benefit dell'azienda (fondo, cassa, buoni pasto = quantità × valore) sono una fonte a parte e non entrano nella somma. «Con dicembre (stima)»: tredicesima, INPS, IRPEF di dicembre (`estimate.december`) e rate delle addizionali dell'ultimo cedolino; il netto di dicembre è il residuo dei rami, entro un centesimo da `estimate.decemberNet`. Sotto 640 px barra a quote con righe. Il Sankey è un SVG a mano, non nivo.
- **Reddito implicito**: se le due detrazioni non danno lo stesso reddito (`consistent: false`, i 9 scenari sintetici arrotondano) il grafico usa quello dell'ulteriore detrazione e lo dice.
- **Parametri**: fonti voce per voce (link Normattiva), correzioni dell'utente distinte dai default con «Ripristina», residenza al 1° gennaio con le aliquote (scritte dall'utente, `residenceByYear`), mappatura dei codici. Scrive solo `payslipSettings/{uid}`; le regole di BP3 non cambiano. **Non c'è ancora un editor delle correzioni numeriche** (`taxOverrides` si legge e si ripristina, non si scrive dalla UI).
- **RAL e inflazione** (D-BP26, D-BP27): `employers[].monthlyPayments` (default 13). La crescita reale legge `ecb-rate-cache/hicp-italy` (`{ years: { 'YYYY': % }, fetchedAt }`) con `useHicpItaly`; senza il documento o senza l'anno la tile dice «Inflazione {anno} non ancora pubblicata». La scrittura è del cron serale dal BP8 (§ BP8).
- E2E: `e2e/buste-paga.anno-fiscale.spec.ts` (9 scenari: saldo +1385,32, cause, residenza → rate 440,02 / 234,68 / 70,40, Sankey 22860,00 e 2980,00, netto ordinario).

## BP8 — Rielabora e inflazione
- «Rielabora» (footer del dettaglio, outline: il pieno resta «Applica la rielaborazione») compare con `needsReprocess`: parser salvato ≠ `parserTag` di oggi dello stesso modello, PDF presente, non in demo. Il PDF si rilegge sul dispositivo (`rereadPayslip`, modello scelto per id) e `diffReprocess` confronta foglia per foglia (centesimi) più le voci per codice e occorrenza (`lines.<codice>#n`: cambiata, nuova, tolta). Il periodo non entra mai nel confronto.
- Un campo corretto a mano (`manualEdits`) compare solo se il lettore ora legge diverso da come leggeva (`extracted`), parte non spuntato; confermato prende la nuova lettura e perde il segno, altrimenti resta e il segno mostra la lettura di oggi. Applicare riscrive dati, `fieldSources`, `parser`, `manualEdits` e `checks` con un solo `updatePayslip`.
- Cron serale: fase `hicp-italy` (`hicpItalyService`, serie `HICP/A.IT.N.000000.4D0.AVR` dal 2019, una volta ogni 20 ore, un errore lascia il documento com'è). Un anno entra solo con `OBS_STATUS`.
- E2E: `e2e/buste-paga.rielabora.spec.ts` (porta il cedolino a `@0` e a una IRPEF lorda sbagliata con la porta REST dell'emulatore).

## Netto su lordo (D-BP28)
- Una sola formula, `lib/payslips/summary/netShare.ts` (`netShareOf`): netto ordinario (incassato + imposta del piano + riga C − competenze una tantum e tredicesima) su lordo della busta (con l'ulteriore detrazione, senza una tantum). La striscia di Cedolini («Netto su lordo»), «Aliquote» (`netOverGross`) e la riga sotto «Dove va il lordo» (`GrossFlow.netShare`, assente con «Con dicembre (stima)») citano la stessa cifra; la frase del verdetto non ha percentuale. Il ramo «Netto incassato» del Sankey è la quota dell'incassato e può differire nei mesi con una tantum.
- Cifre di riferimento sui nove scenari: 16.333,51 / 22.860,00 = 71,45% (`__tests__/payslipNetShare.test.ts`).
