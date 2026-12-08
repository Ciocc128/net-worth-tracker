# Buste paga (BP6) — pagina, caricamento, revisione

Dossier: `doc/buste-paga/README.md` (§ 11.1–11.2, D-BP17–D-BP27, Esito BP6).

## Cosa c'è
- Rotta `/dashboard/buste-paga` (voce «Buste paga» dopo «Analisi spese»), area della vista `bustePaga` (spenta in Essenziale, accesa in Completa).
- Scheda Cedolini: verdetto («A novembre ti sono arrivati X.»), tre celle, avvisi, tile Esploso con pill dell'anno. Anno fiscale e dicembre sono BP7.
- Esploso: `lib/payslips/summary/exploded.ts`. Ogni riga somma al centesimo: Lordo + Ult. detraz. − INPS − Cassa e altre − IRPEF netta − Addizionali − Una tantum = Incassato. «Cassa e altre» è un residuo; Incassato = netto − incapienza. Un cedolino aggiuntivo si somma al suo mese. «Lordo» del verdetto = solo la retribuzione.
- Caricamento: `PayslipHeaderActions` (bottone pieno «Carica cedolino», «Inserisci a mano»), coda ordinata per periodo (`prepareUpload`, `orderByPeriod`), duplicato per hash → toast «già caricato» (`findPayslipByHash`).
- Revisione: `PayslipReviewDialog` — PDF a sinistra (`renderPdfPage`, riquadro del campo), campi a destra, chip Q1–Q9, «corretto a mano · letto X» (`applyFieldEdit`: `manualEdits` tiene il PRIMO valore letto), codici non classificati con select (scritti in `codeMappings` dopo il salvataggio), scelta Sostituisci / Aggiungi come cedolino aggiuntivo. Un controllo in errore chiede «Salva comunque». Oltre 900 KB il PDF non si salva.
- Modalità manuale: PDF di un altro datore o lettura fallita → `ManualPayslipFields`.
- Dettaglio: `PayslipDetailDialog` (Modifica, Elimina a due tocchi, Apri PDF).

## Punti delicati
- I cedolini sono privati di chi li carica (`useAuth().user.uid`, non `ownerId`), mai nella cache persistita.
- pdfjs: un canvas non regge due render insieme e distruggere il documento subito dopo il render lo svuota → `renderPdfPage` restituisce un `destroy()` chiamato dal cleanup, un canvas nuovo per ogni effetto.
- `useSavePayslip` attende le invalidazioni: il file successivo di una coda vede `saved` fresco (altrimenti falso Q6).
- Nessuna richiesta di rete oltre Firebase durante l'estrazione (lo verifica l'e2e).
- Il Chromium del cloud stampa «1836,42» senza il punto delle migliaia.
- Regole Firestore di BP3: da pubblicare a mano.
