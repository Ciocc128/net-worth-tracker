# Calendario dei campi data (dossier)

> Stato: spec + impl nello stesso thread (2026-12-07), branch `claude/project-thread-m0mmv6`.
> Card Todoist «Calendario dell'app al posto di quello di Safari su Mac» (feat).

## 1. In breve

Su Safari per macOS un `<input type="date">` apre il piccolo calendario del sistema, che non segue né i temi né la
tipografia dell'app. Il selettore a rotelle di iOS e iPadOS non esiste su macOS, quindi non si può «portare» sul Mac.
La strada scelta (A, OK di Giorgio il 2026-12-07): **con il mouse** ogni campo data è un campo di testo italiano
(`gg/mm/aaaa`) con il calendario dell'app in un popover sotto il campo; **al tocco** (iPhone, iPad, Android) resta il
campo nativo, con le rotelle di iOS.

## 2. Stato di partenza (censimento)

Sedici campi, in nove file; nessuno usava un componente comune.

| # | Dove | Campo | Forma del valore | Limiti |
|---|---|---|---|---|
| 1 | Cashflow › Nuova voce (`ExpenseDialog`) | Data | `Date` via Controller | — |
| 2 | idem, rate | Prima rata il | `Date` | — |
| 3 | idem, rate manuali | Prima rata il | `Date` | — |
| 4 | Dividendi (`DividendDialog`) | Data ex-dividendo | `Date` | — |
| 5 | idem | Data di pagamento | `Date` | — |
| 6 | Patrimonio › Operazione (`TransactionDialog`) | Data | stringa ISO, `register` | min = posizione iniziale, max = oggi |
| 7 | Patrimonio › Strumento (`AssetDialog`) | Data di acquisto | stringa ISO, `register` | max = oggi |
| 8 | idem | Data di sblocco (fondo pensione) | stringa ISO | — |
| 9 | idem | Data di emissione (obbligazione) | stringa ISO | — |
| 10 | idem | Data di rimborso | stringa ISO | — |
| 11 | Previdenza › Versamento (`PensionContributionDialog`) | Data | stringa ISO, `register` | — |
| 12 | Traguardi (`GoalFormDialog`) | Data del traguardo | stringa ISO, stato | — |
| 13 | Rendimenti › Periodo personalizzato (`CustomDateRangeDialog`) | Data di inizio | stringa ISO | — |
| 14 | idem | Data di fine | stringa ISO | — |
| 15 | FIRE › Il mio piano › pensioni (`FirePlanBlock`) | Decorrenza | stringa ISO | min = oggi |
| 16 | Impostazioni › Investimenti | Rendimento del fondo calcolabile da | `YYYY-MM` (`type="month"`) | — |

Il 16 è il caso peggiore: Safari per macOS **non supporta** `type="month"` (caniuse, WebKit bug 200416) e lo
mostra come un campo di testo vuoto in cui scrivere `2024-01` a memoria.

Il selettore del periodo (`PeriodPicker`, Tracciamento) ha già il suo calendario dell'app e resta com'è.

## 3. Obiettivo e perimetro

**Incluso**: i sedici campi del § 2, con un componente unico `DateField` (`components/ui/date-field.tsx`).
**Escluso**: il `PeriodPicker` (già dell'app), gli intervalli (nessun campo dell'app sceglie un intervallo in un
campo solo), l'ora (nessun campo ne ha una).

## 4. Casi d'uso

1. Giorgio registra una spesa dal Mac: il campo mostra `07/12/2026`; un clic apre il calendario sotto il campo, un
   clic su un giorno lo sceglie e chiude.
2. Scrive la data a mano: `5/3/26`, `05032026` o `05/03/2026` valgono tutti 5 marzo 2026; uscendo dal campo si legge
   `05/03/2026`.
3. Inserisce un BTP che scade nel 2031: due selettori (mese, anno) nella testa del calendario, niente sessanta clic.
4. Da tastiera: ↓ entra nel calendario, le frecce muovono il giorno, Invio sceglie, Esc chiude il calendario senza
   chiudere la finestra intorno.
5. Dall'iPhone o dall'iPad: lo stesso campo è quello nativo, con le rotelle.
6. In Impostazioni sceglie il mese da cui calcolare il rendimento del fondo da una griglia di dodici mesi.

## 5. Regole

### 5.1 Chi vede cosa (D-CD1)
Il calendario dell'app quando vale `(hover: hover) and (pointer: fine)`: c'è un mouse o un trackpad come puntatore
principale. Altrimenti il campo nativo. Un iPad con trackpad resta sul nativo (il suo puntatore principale è il dito).

### 5.2 Il valore (D-CD5)
Il contratto non cambia: il campo riceve e restituisce la stringa ISO di `<input type="date">` (`YYYY-MM-DD`;
`YYYY-MM` per il mese; `''` = nessuna). I moduli che salvano una `Date` la costruiscono come prima. I campi con
`register` di react-hook-form passano a `Controller`.

### 5.3 Il testo (D-CD3) — `lib/utils/dateField.ts`
- Mostrato: `gg/mm/aaaa` (mese: `mm/aaaa`), cifre tabulari.
- Accettato: separatori `/ - . spazio`, giorno e mese a una o due cifre, anno a quattro o due cifre (`26` → 2026),
  otto cifre di fila (`15032026`) e la forma ISO (`2026-03-15`, un incolla o il `fill` dei test).
- Un testo parziale non cambia il valore; un giorno inesistente (31/04) o fuori dai limiti segna il campo in rosso
  mentre si scrive e, all'uscita, torna all'ultimo valore valido.
- Svuotare il campo dà `''`; i campi obbligatori lo ignorano come prima.

### 5.4 Il calendario (D-CD4)
Un mese alla volta; settimana da lunedì; nomi italiani; oggi (giorno italiano, `getItalyDateIso`) in colore
primario; il giorno scelto pieno; i giorni fuori dai limiti spenti; testa con i due selettori Mese · Anno e le frecce;
piede con «Oggi è il gg/mm/aaaa» e il pulsante «Oggi». Senza limiti l'anno va da 60 anni fa a 50 anni avanti. Per il
mese: frecce sull'anno, griglia 3×4, «Questo mese».

## 6. Interfaccia

- Il popover si apre sotto il campo, allineato al bordo sinistro, e si capovolge sopra se manca spazio (Radix).
- Clic nel campo: si apre e il fuoco resta nel testo (si può continuare a scrivere). Icona o ↓: il fuoco entra nel
  calendario sul giorno scelto.
- Esc chiude solo il popover e riporta il fuoco nel campo.
- Colori, raggi e ombra sono quelli del popover dell'app (`--popover`, `--primary`, bordo), quindi seguono Lime
  Frost, Graphite e gli altri temi senza regole proprie.
- Dentro un `ResponsiveModal` il popover è un livello Radix annidato: un clic nel calendario non chiude la finestra.

## 7. Peso (D-CD6)
`react-day-picker` e `date-fns` sono già dipendenze (il `PeriodPicker`). Il volto con il mouse (`date-field-desktop.tsx`: campo, icona, Popover) e il corpo del calendario sono due chunk lazy: il primo parte appena una pagina con un campo data si carica su un dispositivo con il mouse (al suo posto, per un istante, il valore in sola lettura), il secondo
(`next/dynamic`) caricato alla prima apertura: il primo caricamento di una route porta solo il guscio del campo. La
misura gzip va presa sul Mac (`perf:build` + `perf:budget`).

## 8. Decisioni

| ID | Decisione | Alternative scartate e motivo |
|---|---|---|
| D-CD1 | Calendario dell'app con il mouse, nativo al tocco, deciso da `(hover: hover) and (pointer: fine)` | Per larghezza (640/1440 px): un iPad in orizzontale perderebbe le rotelle. Per user agent: fragile. Calendario dell'app ovunque (B): su iPhone si perdono le rotelle. Lasciare Safari (C): è il problema. |
| D-CD2 | Un componente unico `DateField` per tutti i sedici campi | Correggere campo per campo: sedici varianti che divergono. |
| D-CD3 | Campo di testo italiano scrivibile, lettura tollerante, ritorno all'ultimo valido all'uscita | Solo pulsante con calendario (niente tastiera): più lento per chi scrive le date. Maschera a segmenti come Safari: molto codice per poco. |
| D-CD4 | Un mese, selettori Mese · Anno, «Oggi», lunedì primo giorno | Due mesi affiancati: inutili per una data sola. Solo frecce: lento per scadenze lontane. |
| D-CD5 | Valore ISO invariato, `register` → `Controller` | Cambiare il tipo salvato: rischio di regressioni nei salvataggi senza beneficio. |
| D-CD6 | Corpo del calendario lazy alla prima apertura | Import diretto: peso su ogni route con un modulo. |
| D-CD7 | `react-day-picker` 10 tramite `components/ui/calendar.tsx` | Una libreria nuova (react-aria): peso e un secondo stile. Griglia scritta a mano: accessibilità da rifare. |
| D-CD8 | Anche il campo mese (Impostazioni) passa al componente, con griglia di dodici mesi | Lasciarlo: su Safari macOS resta un testo libero senza aiuto. |

## 9. Punti aperti

- Nessuno bloccante. Da guardare sul Mac: l'aspetto in Safari (i selettori Mese · Anno sono `<select>` nativi
  invisibili sotto l'etichetta dell'app, l'elenco che si apre è quello di macOS).

## 10. Criteri di accettazione

1. Con il mouse nessun campo dell'app apre il calendario del browser; al tocco ogni campo è `type="date"` (o
   `month`) nativo. `e2e/date-field.spec.ts`, `e2e/date-field.mobile.spec.ts`.
2. `5/3/26`, `05032026`, `05/03/2026`, `2026-03-05` → `2026-03-05`; `31/04/2026`, `29/02/2025`, `15/13/2026` rifiutati;
   `29/02/2024` accettato. `__tests__/dateField.test.ts`, anche sotto `TZ=UTC`.
3. La tastiera: ↓, frecce, Invio scelgono; Esc chiude il popover e non la finestra (e2e).
4. I limiti: i giorni fuori da `min`/`max` sono spenti e un giorno scritto fuori dai limiti non passa al modulo (`isWithinBounds`, test unitario; nessun e2e dedicato).
5. Le specifiche esistenti che riempiono i campi data con `fill('YYYY-MM-DD')` restano verdi senza modifiche.
6. Mac: `perf:budget` verde (o tetto alzato con `raisedBy`), aspetto in Safari a 1440 in Lime Frost e Graphite,
   chiaro e scuro.
