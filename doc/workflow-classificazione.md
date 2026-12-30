# Classificazione dei task e assegnazione dei ruoli

> **Regole permanenti** (D-WF-13…D-WF-36, `doc/decisions.md` § 2.1). Unica fonte per categoria di un task, flusso e
> ruoli A/B. Le regole di sessione (commit, push, bozza, merge, Todoist) restano in [WORKFLOW § 1](../WORKFLOW.md) e
> **non** cambiano. Prima di iniziare un task leggi questo file.

## Ruoli

Dal 23/12/2026 (D-WF-25) i ruoli sono fissi per categoria, non per epic: **Claude scrive specifica e codice;
Codex critica la specifica e rivede il diff dove la tabella sotto lo dice.** La matrice A/B per epic (D-WF-14) non
si usa più. Il proprietario può comunque derogare sul singolo task, motivandolo nell'intestazione della specifica.

- Codex scrive codice solo come riserva (quota di Claude finita): task Piccoli o già specificati, mai la review del
  proprio codice (D-WF-29).
- Epic Rendimenti: Codex finisce la specifica REN11 già iniziata; dopo, specifiche e codice passano a Claude, con
  Codex critico (D-WF-30).
- L'intestazione della specifica registra i nomi effettivi dei provider, così lo storico resta leggibile.
- Chi scrive il codice non fa la review dello stesso task. Una sessione nuova dello stesso provider vale come
  review solo per Normale e Diffuso (D-WF-26).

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
| Piccolo | prompt breve | - | Claude | test + proprietario sul diff |
| Normale | Claude | - | Claude | Claude, sessione nuova |
| Diffuso | Claude | - | Claude | Claude, sessione nuova; Codex solo su richiesta del proprietario |
| Critico | Claude | Codex, se tocca calcoli, regole fiscali, migrazioni, permessi o sicurezza | Claude | Codex: un giro sul diff, poi verifica delle correzioni |

**Critico e diffuso** si tratta come Critico. Un Diffuso che tocca formatter condivisi, segni, arrotondamenti o un
salvataggio si tratta come Critico (D-WF-17: una cifra mostrata sbagliata conta).

## Modello di Claude (D-WF-32)

Rischio e difficoltà sono due domande diverse: la categoria misura il rischio, il modello segue entrambe.

| Lavoro | Modello |
| --- | --- |
| Piccolo, Normale, Diffuso: specifica, codice, review, ritocchi UI. Giri Mac, documenti, Todoist | Sonnet |
| Critico: specifica e codice | Opus |
| Difficile, di qualunque categoria: bug di causa ignota o intermittente, scelta di architettura che attraversa più aree, task che Sonnet non ha chiuso in due tentativi | Opus |

- Il coordinatore propone il modello insieme alla categoria, con il motivo se è Opus su un task non critico.
- Il passaggio da Sonnet a Opus avviene in una sessione nuova con l'[handoff](handoff-template.md): cambiare modello a
  metà sessione fa riscrivere tutto il contesto. Annotalo nella riga di bilancio della PR.
- Il proprietario può scegliere un altro modello sul singolo task.

## Review: un giro e cosa blocca il merge (D-WF-27, D-WF-28)

- **Un solo giro.** Il revisore pubblica una volta. Dopo le correzioni verifica solo i rilievi bloccanti e il
  codice che le correzioni hanno scritto o toccato. Nessun terzo giro: se resta un bloccante, ci si ferma e decide
  il proprietario (anche rinunciare alla verifica, D-WF-12).
- **Bloccano il merge** solo bug riproducibili con un caso concreto (passi, atteso, ottenuto): cifra sbagliata
  mostrata o salvata, dati persi o sovrascritti, scrittura su stato superato, sicurezza o permessi, regressione di un
  comportamento esistente.
- **Non bloccano**: stile, nomi, layout o pixel entro tolleranza, focus e accessibilità senza una regola scritta
  violata, casi senza un input realistico. Il revisore li elenca in un gruppo separato, una riga ciascuno; il
  proprietario li manda in backlog o li scarta. Un test che non prova ciò che dichiara si corregge di passaggio se
  costa pochi minuti.
- **Costo del revisore**: riproduce solo ciò che segnala; non riesegue le suite che la CI già esegue e non estende le
  prove ad altri motori o larghezze se il proprietario non lo chiede.
- **Etichetta ogni segnalazione** con la classe (bloccante, corner case realistico, corner case improbabile,
  stile) e il giro in cui è emersa: serve al bilancio e alla revisione del 17/01/2027 (D-WF-31).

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
- Più di due domande sostanziali dal worker: rivaluta il task come diffuso.

## Task critici

- 2-3 casi con risultato atteso **calcolato a mano o da fonte esterna**, mai dal modello che scrive il codice
  (con le cifre inventate e tonde di WORKFLOW § 1 regola 7).
- I casi li prepara, prima del codice, chi critica la specifica (Codex nei flussi critici); se Codex scrive
  anche il codice, li approva il proprietario prima che il codice parta. Forma: per una migrazione stato iniziale, stato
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
stato, decisioni e prossimi passi. **L'indipendenza della review prevale sul subentro** (D-WF-26): chi ha scritto
una parte del codice non revisiona la PR; per i Critici una nuova sessione dello stesso provider non basta.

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
coordinamento · bug emersi dopo il merge · modello usato ed eventuale passaggio a Opus. Si distingue «review saltata» da «review con zero bug»; si annotano gli
interventi manuali del proprietario e gli stop per quota. I bug dopo il merge li aggiunge il coordinatore, nella
somma mensile, fino alla chiusura del mese successivo. Il coordinatore li somma una volta al mese nel diario
([experiment-log](experiment-log.md)) finché esiste; nessun campo è bloccante (D-EXP-09).
