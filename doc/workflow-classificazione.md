# Classificazione dei task e assegnazione dei ruoli

> **Regole permanenti** (D-WF-13…D-WF-24, `doc/decisions.md` § 2.1). Unica fonte per categoria di un task, flusso e
> ruoli A/B. Le regole di sessione (commit, push, bozza, merge, Todoist) restano in [WORKFLOW § 1](../WORKFLOW.md) e
> **non** cambiano. Prima di iniziare un task leggi questo file.

## Ruoli

**A è il provider che coordina l'epic, B è l'altro** (D-WF-14, 22/12). Sono etichette di un flusso, non una
gerarchia: nelle tabelle sotto indicano chi fa il passo.

| Epic | A | B | Flusso Normale: specifica → codice → review |
| --- | --- | --- | --- |
| Coordinata da Claude | Claude | Codex | Claude → Codex → Claude |
| Coordinata da Codex | Codex | Claude | Codex → Claude → Codex |

- Un task senza epic: A e B si indicano esplicitamente all'assegnazione.
- Sceglie il proprietario a chi delegare ogni task e quali ruoli assegnare; il flusso dà il punto di partenza.
  Si può derogare sul singolo task motivandolo nell'intestazione della specifica.
- L'intestazione registra i nomi effettivi dei provider, non solo A e B, così lo storico resta leggibile anche se
  il coordinatore cambia.
- Chi scrive il codice non fa la review dello stesso task; chi coordina l'epic scrive il codice solo in una sessione
  diversa da quella che coordina. Il passaggio da un provider all'altro lo avvia il proprietario.

## Come si classifica

Domande in ordine. La dimensione del diff non è un criterio.

1. **CRITICO**: basta un sì.
   - cambia un numero usato per decidere (tasse, rendimenti, allocazione), o lo mostra sbagliato o in ritardo
     (per esempio una cache non invalidata dopo una scrittura): su quel numero si decide comunque;
   - scrive, migra o ricalcola dati storici;
   - tocca autenticazione, permessi o dati personali.
2. **DIFFUSO**: chi non conosce la repo non potrebbe implementarlo da una pagina di specifica (funzioni condivise,
   comportamento da preservare, regole implicite nel codice). Può sommarsi a CRITICO.
3. **PICCOLO**, solo se valgono tutte: descrivibile in 2-3 frasi, nessuna decisione di design, errore subito visibile,
   annullabile con un revert.
4. Altrimenti **NORMALE**.

## Flussi

| Categoria | Specifica | Critica specifica | Codice | Review |
| --- | --- | --- | --- | --- |
| Piccolo | prompt breve | - | A | test + proprietario sul diff |
| Normale | A | - | B | A, sessione nuova |
| Diffuso | A | - | A | B |
| Critico | A | B | B | A, sessione nuova |
| Critico e diffuso | A | B | A | B, sessione nuova |

Il prompt breve del Piccolo non richiede un dossier: l'intestazione sotto va nella descrizione della PR.
Il reviewer segnala i problemi e non modifica il codice ([roles/reviewer.md](roles/reviewer.md)).
Il proprietario decide la review caso per caso (D-WF-12); questo file dice solo chi la farebbe.

## Chi decide la categoria

- Il coordinatore propone la categoria **dopo aver letto il codice**, citando prove concrete: file, funzioni, chiamanti.
- Può alzarla da solo. Per abbassarla serve l'OK del proprietario.
- **Piccoli e normali**: dichiara la categoria e procedi. Questo vale solo per la categoria: commit, push, bozza e merge
  restano soggetti agli OK di WORKFLOW § 1.
- **Critici, diffusi e dubbi**: aspetta l'approvazione del proprietario.
- Nel dubbio: la categoria più alta se il task tocca dati o calcoli, altrimenti la più bassa.
- Chi scopre che la categoria non regge si ferma e lo segnala.
- Più di due domande sostanziali dal worker, o più di due giri di correzione: rivaluta il task come diffuso.

## Task critici

- 2-3 casi con risultato atteso **calcolato a mano o da fonte esterna**, mai dal modello che scrive il codice
  (con le cifre inventate e tonde di WORKFLOW § 1 regola 7).
- I casi li prepara, prima del codice, chi critica la specifica (B nei flussi critici); se B scrive anche il
  codice, li approva il proprietario prima che il codice parta. Forma: per una migrazione stato iniziale, stato
  finale e invarianti; per i permessi accessi consentiti e negati; per la cache sequenza di eventi e valori attesi.
- Specifica e merge li approva sempre il proprietario.

## Intestazione di ogni specifica

```
Categoria:
Motivo:            (prove: file, funzioni, chiamanti; inversione di ruolo, se c'è, e perché)
Specifica: | Critica: | Codice: | Review:     (nomi dei provider: Claude o Codex)
Verifica:
```

## Quota finita

L'altro provider prende il ruolo scoperto, meglio tra un task e l'altro, con l'[handoff](handoff-template.md) di
stato, decisioni e prossimi passi. **L'indipendenza della review prevale sul subentro** (D-EXP-13): chi ha scritto
una parte del codice non revisiona la PR, e una nuova sessione dello stesso provider non basta.

- **Prima del codice**: il proprietario può invertire i ruoli con un handoff.
- **A codice iniziato**: per conservare la review incrociata si sospende il task e si procede su un altro. Se il
  proprietario sceglie il subentro, l'handoff registra entrambi gli autori e dice che manca un reviewer
  indipendente tra i due.
- **Manca solo il reviewer**: si attende il ripristino della quota. Rinunciare alla review è una decisione
  esplicita del proprietario (D-WF-12).

## Todoist

Label di flusso: `flusso-piccolo`, `flusso-normale`, `flusso-diffuso`, `flusso-critico` (le ultime due si
combinano). Sono permanenti e indipendenti dalle label `exp-agent:*` e `exp-coord:*` dell'esperimento (D-EXP-05).
Questo file è la sola documentazione delle label; creare o assegnare una label richiede l'OK del proprietario.

## Bilancio di fine mese

Per ogni task, nella descrizione della PR (una riga): bug reali trovati in review · giri di correzione · tempo di
coordinamento · bug emersi dopo il merge. Si distingue «review saltata» da «review con zero bug»; si annotano gli
interventi manuali del proprietario e gli stop per quota. I bug dopo il merge li aggiunge il coordinatore, nella
somma mensile, fino alla chiusura del mese successivo. Il coordinatore li somma una volta al mese nel diario
([experiment-log](experiment-log.md)) finché esiste; nessun campo è bloccante (D-EXP-09).
