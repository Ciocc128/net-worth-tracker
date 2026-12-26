# Import CSV: righe già presenti

Card Todoist 6jFGV4Q6w75m6QCr (finding D3 della review di sicurezza, novembre 2026). Categoria: normale.
Specifica e codice: Claude.

## Obiettivo

Ricaricare un CSV di spese non deve duplicare le voci senza che chi importa lo veda, e un import interrotto a metà
deve restare annullabile.

## Perimetro

Incluso: avviso nell'anteprima di Impostazioni → Spese → «Import CSV», scelta di saltare le righe già presenti,
annulla dopo un errore di scrittura. Escluso: ricerca dei doppioni già salvati, righe ripetute solo dentro il file,
l'id del lotto salvato su server (chiudere la pagina durante la scrittura lo perde ancora).

## Regole di calcolo

Una riga è **già presente** quando una voce salvata ha lo stesso giorno (fuso Europe/Rome), lo stesso importo con
segno, la stessa categoria (nome e tipo), la stessa nota (maiuscole e spazi ignorati) e la stessa valuta. La
sottocategoria non conta. L'abbinamento è uno a uno: due righe uguali nel file contro una voce salvata ne lasciano
una nuova. Si leggono le voci del periodo coperto dal file, dal server: senza rete l'anteprima non si apre.

## Decisioni

- **D-CSV1** (26/12/2026) — La regola di «già presente» qui sopra. Scartato: solo data, importo e nota (due spese
  senza nota dello stesso giorno e importo in categorie diverse risulterebbero uguali).
- **D-CSV2** (26/12/2026) — L'anteprima avvisa e il pulsante principale importa solo le righe nuove; «Importa tutte»
  resta disponibile. Se tutte sono presenti non c'è un pulsante principale. Scartato: solo avviso, con import
  invariato.
- **D-CSV3** (26/12/2026) — Se un blocco di scrittura fallisce, si aspetta che gli altri finiscano, si marcano i
  totali mensili e la tessera offre «Annulla import» con l'id del lotto.

## Criteri di accettazione

- File di 42 righe con 3 già salvate: «3 righe già presenti», pulsanti «Importa le 39 nuove» e «Importa tutte le 42».
- Lo stesso file ricaricato per intero: nessun pulsante principale, «Importa comunque le 42».
- Errore in un blocco di scrittura: la tessera offre «Annulla import» e non un secondo «Importa».

Test: `__tests__/expenseImport.test.ts`, `__tests__/expenseImportService.test.ts`,
`__tests__/settingsNarrative.test.ts`, `e2e/fork-features.spec.ts` («Import CSV delle spese»).
