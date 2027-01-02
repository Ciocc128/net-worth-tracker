# L'app da telefono (dossier)

> Card Todoist «REFACTOR TOTALE VERSIONE MOBILE» (6jHg87jvRfqfm72J). Aperto il 2027-01-02. Solo analisi e design:
> il codice arriva dopo, in card piccole. **Stato: passo 1 (uso) approvato; passo 2 (direzione) aperto dalle ispirazioni.**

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

## Uso: cosa resta sul telefono (approvata dal proprietario, 2027-01-02)

«Ridotta» = resta la parte che serve fuori casa. «Solo computer» = esce dal menu del telefono (D-MA2).

| Area | Funzione | Esito | Nota |
| --- | --- | --- | --- |
| Spese | Segnare una spesa, un’entrata o un trasferimento | telefono | Il pulsante c’è in ogni schermata e chiede per primo l’importo. |
| Spese | Opzioni di una voce: ricorrente, a rate, in comune, commissione, centro di costo | ridotta | Nello stesso modulo, chiuse finché non servono. |
| Spese | Cercare, correggere o eliminare un movimento | telefono | Oggi i movimenti sono una riga chiusa in fondo a Cashflow. |
| Spese | Da controllare: addebiti arrivati, «Hai pagato?» | telefono | Sono risposte da un tocco, giuste per il telefono. |
| Spese | Come va il mese: speso, tetto, quanto resta | telefono | La prima cosa che si legge aprendo le spese. |
| Spese | Budget per categoria | ridotta | Solo lettura: quanto hai speso su quanto. |
| Spese | Andamento del mese | telefono | Intera, con i mesi a confronto (scelta del proprietario) |
| Spese | Entrate, spese e risparmio degli ultimi 12 mesi | ridotta | Le cifre per intero sopra il grafico. Copre la card sui numeri che oggi non si vedono. |
| Spese | Impegni da pagare | ridotta | L’elenco e «pagato». Spostarli o modificarli al computer. |
| Spese | Piano dei budget dell’anno | solo computer | È pianificazione. |
| Spese | Categorie: creare, rinominare, spostare | solo computer |  |
| Spese | Divisione delle spese in comune | solo computer | Segnare una spesa «in comune» resta nel modulo. Qui si parla dei conti tra voi. |
| Spese | Centri di costo | solo computer |  |
| Spese | Dividendi e cedole | solo computer | Quelli incassati si vedono comunque tra le entrate. |
| Spese | Importare un CSV | solo computer |  |
| Patrimonio e titoli | Patrimonio totale e il suo grafico | telefono | Una sola schermata al posto delle due di oggi, che iniziano uguali. |
| Patrimonio e titoli | Variazione del mese e dell’anno | telefono |  |
| Patrimonio e titoli | Cosa l’ha mosso: mercato o risparmio | ridotta | Una riga sotto la cifra. |
| Patrimonio e titoli | Elenco dei titoli con valore e guadagno | telefono | Aperto, non più dietro una riga chiusa. |
| Patrimonio e titoli | Andamento di un titolo | telefono | Una schermata sua, con un grafico grande e leggibile. |
| Patrimonio e titoli | Aggiornare i prezzi | telefono |  |
| Patrimonio e titoli | Conti e liquidità | ridotta | I saldi. Aprire o modificare un conto al computer. |
| Patrimonio e titoli | Registrare un acquisto o una vendita | solo computer | Non era tra le cose che fai dal telefono. |
| Patrimonio e titoli | Aggiungere, modificare o eliminare uno strumento | solo computer |  |
| Patrimonio e titoli | Registro delle operazioni | solo computer |  |
| Patrimonio e titoli | Calcolo delle tasse su una vendita | solo computer |  |
| Patrimonio e titoli | Liquidabile, illiquido e netto dopo le tasse | solo computer |  |
| Patrimonio e titoli | Mutuo e intestatari | solo computer |  |
| Patrimonio e titoli | Creare uno snapshot a mano | solo computer |  |
| Allocazione | Peso di ogni classe contro il target | telefono | Una schermata sola: dove sei, dove dovresti essere. |
| Allocazione | Avviso se una classe è fuori banda o una revisione è da fare | ridotta | Una riga che lo dice. La revisione si fa al computer. |
| Allocazione | Rata del mese del piano di accumulo | ridotta | Solo lettura: cosa comprare e quanto. |
| Allocazione | Ordini: revisione, soldi in più, prelievo | solo computer |  |
| Allocazione | Strategia: target, regola, portafoglio modello, criteri | solo computer | È pianificazione. |
| Allocazione | Piano di accumulo: crearlo e vedere dove porta | solo computer | Se resta qui, il fix delle etichette del suo grafico diventa meno urgente. |
| Allocazione | Esposizione: titoli, settori, paesi, valute | solo computer |  |
| Analisi spese | Spese per categoria in un mese o in un anno | telefono | Toccando una categoria si vedono le sue voci. |
| Analisi spese | Confronto con il periodo prima | ridotta | Una cifra per categoria, non un grafico in più. |
| Analisi spese | Spese maggiori | ridotta | Le prime cinque. |
| Analisi spese | Categorie fuori scala | solo computer |  |
| Analisi spese | Calendario, flusso e confronto tra anni | solo computer | Hanno bisogno di larghezza. |
| Le altre pagine | Rendimenti | solo computer |  |
| Le altre pagine | Storico | solo computer | La curva del patrimonio nel tempo resta nel grafico del patrimonio. |
| Le altre pagine | Hall of Fame | solo computer |  |
| Le altre pagine | FIRE e simulazioni | solo computer |  |
| Le altre pagine | Traguardi | solo computer |  |
| Le altre pagine | Previdenza | solo computer |  |
| Le altre pagine | Buste paga | solo computer |  |
| Le altre pagine | Assistente AI | solo computer | Non era tra le cose che fai dal telefono. |
| Account | Tema e colore della fascia | telefono |  |
| Account | Cambiare account e uscire | telefono |  |
| Account | Tutte le altre impostazioni | solo computer |  |

## Decisioni

| ID | Decisione | Alternative scartate | Motivo | Stato |
| --- | --- | --- | --- | --- |
| D-MA1 | Il telefono ha schermate sue, solo per ciò che il proprietario ci fa; calcoli e dati restano quelli di oggi | continuare a ridurre il desktop; rifare tutte le pagine due volte | la riduzione è il problema di oggi; il doppione di tutto costa per sempre | presa, 2027-01-02 |
| D-MA2 | Pianificazioni e approfondimenti restano al computer: escono dal menu del telefono, un link diretto li apre ancora | toglierli del tutto | un link da un'email o un segnalibro non si rompe | presa, 2027-01-02 |
| D-MA3 | Il riferimento è un prototipo apribile dal telefono, con i componenti veri, più le regole nella repo | Figma come fonte | andrebbe tenuto allineato a mano | presa, 2027-01-02 |
| D-MA4 | La tabella «Uso» qui sopra dice cosa va sul telefono, cosa si riduce e cosa resta al computer | tutte le funzioni sul telefono | parte dai quattro usi del proprietario | presa, 2027-01-02 |
| D-MA5 | Il tablet usa sempre la versione desktop, in due tempi: prima l'orizzontale con i comandi ingranditi per il dito, poi il verticale con meno colonne e la tabella Strumenti ridotta. La composizione di oggi si toglie quando il verticale è pronto | desktop solo in orizzontale (tre disegni da mantenere); lasciare la composizione di oggi (al proprietario non piace) | in orizzontale regge già; alla fine i disegni sono due, telefono e desktop | presa, 2027-01-02 |

## Regole scritte che D-MA1 cambia (da aggiornare al passo 3)

- DESIGN.md: The First-Screen Rule («The small screen shows less, never something else»), la riga «Mobile-first, composed» e il
  Don't «nor give the small screen a second design».
- PRODUCT.md § Platform: «one composition for phone and tablet».
- `doc/essenziale/README.md`: D-ES1 scartava due composizioni della stessa pagina per la doppia manutenzione. D-MA1 accetta
  quel costo per poche schermate. Le aree accese e spente restano com'erano.

## Punti aperti

- **Tablet**: deciso con D-MA5. Resta da misurare il peso all'apertura su un tablet vero. Prova del 2027-01-02 con la
  versione desktop forzata: a 1180 × 820 regge (da ingrandire i comandi: in Patrimonio 37 su 40 sotto 44 px); a 820 × 1180
  no (nomi spariti nei riquadri stretti, tabella Strumenti tagliata, menu sovrapposto).
- **Direzione**: dai voti del proprietario sulle ispirazioni (2027-01-02). Da tenere: una cifra grande con il suo grafico
  (Revolut, Scalable), riquadri calmi con mini grafico e una frase che lo spiega (Apple Salute, Fitness), anelli e archi
  (Parqet, Robinhood, Finary), importo con tastierino (N26), «+» sempre visibile (Promemoria), una voce alla volta da
  confermare (YNAB). Da evitare: tabelle di budget fitte, schede di un titolo piene di cifre, moduli lunghi.
  Tre stili da provare su Patrimonio e Spese: A «Fascia», B «Riquadri», C «Arco». Da scegliere.
