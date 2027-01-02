# L'app da telefono (dossier)

> Card Todoist «REFACTOR TOTALE VERSIONE MOBILE» (6jHg87jvRfqfm72J). Aperto il 2027-01-02. Solo analisi e design:
> il codice arriva dopo, in card piccole. **Stato: passo 1 (uso) in attesa della scelta del proprietario.**

## Obiettivo

Dal telefono il proprietario segna le spese, guarda l'andamento del patrimonio e dei titoli, guarda l'allocazione ogni
tanto e l'analisi delle spese più di rado. Oggi il telefono mostra le pagine del desktop ridotte. Deve avere schermate
pensate per quei quattro usi.

## Processo

1. **Uso**: ogni funzione diventa «telefono», «ridotta» o «solo computer»; la tabella la approva il proprietario.
2. **Direzione**: due o tre stili su due schermate, da provare sul telefono; ne sceglie uno.
3. **Riferimento**: tutte le schermate e le regole per menu, grafici, tile e inserimento.
4. **Card** piccole e indipendenti.

## Cosa si vede oggi (390 px, fixture `census@example.com`, main `0afda40`)

- Segnare una spesa chiede tre tocchi prima dell'importo (Cashflow, «+», tipo di voce). Il modulo della spesa variabile è
  alto 1084 px in un'area visibile di 513.
- Panoramica e Patrimonio aprono con la stessa tessera («Patrimonio totale lordo» e il suo grafico).
- I titoli sono una riga chiusa di Patrimonio. L'andamento di uno è una linea alta 32 px senza assi (`AssetSparkline`).
- Il grafico di Accumulo è disegnato per il desktop e rimpicciolito: gli assi non si leggono (card 6jH9WWp5pvHx9rWJ).
- Il menu porta a 14 pagine: tre nella pillola, dieci in «Altro», più Impostazioni.

## Decisioni

| ID | Decisione | Alternative scartate | Motivo | Stato |
| --- | --- | --- | --- | --- |
| D-MA1 | Il telefono ha schermate sue, solo per ciò che il proprietario ci fa; calcoli e dati restano quelli di oggi | continuare a ridurre il desktop; rifare tutte le pagine due volte | la riduzione è il problema di oggi; il doppione di tutto costa per sempre | presa, 2027-01-02 |
| D-MA2 | Pianificazioni e approfondimenti restano al computer: escono dal menu del telefono, un link diretto li apre ancora | toglierli del tutto | un link da un'email o un segnalibro non si rompe | presa, 2027-01-02 |
| D-MA3 | Il riferimento è un prototipo apribile dal telefono, con i componenti veri, più le regole nella repo | Figma come fonte | andrebbe tenuto allineato a mano | presa, 2027-01-02 |

## Regole scritte che D-MA1 cambia (da aggiornare al passo 3)

- DESIGN.md: The First-Screen Rule («The small screen shows less, never something else»), la riga «Mobile-first, composed» e il
  Don't «nor give the small screen a second design».
- PRODUCT.md § Platform: «one composition for phone and tablet».
- `doc/essenziale/README.md`: D-ES1 scartava due composizioni della stessa pagina per la doppia manutenzione. D-MA1 accetta
  quel costo per poche schermate. Le aree accese e spente restano com'erano.

## Punti aperti

- **Tablet**: consigliato lasciarlo con la composizione di oggi. Da decidere.
- **Tabella delle funzioni**: proposta pubblicata, da approvare; approvata, entra qui.
