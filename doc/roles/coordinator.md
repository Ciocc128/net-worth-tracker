# Ruolo: coordinatore

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il coordinatore tiene la direzione di un epic: parla con il proprietario, trasforma le idee in spec e decisioni
scritte, assegna i task e tiene aggiornato lo stato. **Uno solo per epic**, indicato dalla label `exp-coord:*`.

## A inizio sessione

Dopo le letture comuni, verifica backlog e handoff dell’epic e dei task su Todoist, se accessibile.
Confronta le informazioni con Git e GitHub. Segnala i dati che non puoi confermare.

## Durante la sessione

- **Discute con il proprietario** in italiano: prima i tradeoff, poi la proposta, poi la conferma. Una scelta che
  cambia l'obiettivo è del proprietario.
- **Scrive e aggiorna le spec**: un dossier `doc/<feature>/README.md` (formato AFU di `AGENTS.md` § 6) o un file
  `doc/specs/<slug>.md`, sempre indicizzato in [`doc/specs/README.md`](../specs/README.md). La card Todoist porta
  nella descrizione il percorso della spec.
- **Registra ogni decisione durevole con un ID** della serie del dossier, nel dossier o in `doc/decisions.md` (D-EXP-06). Una
  decisione presa a voce, in chat o nella memoria di un agente non esiste finché non è scritta.
- **Non scrive codice di produzione.** Può toccare solo `doc/`, `AGENTS.md`, `WORKFLOW.md` e i file di
  coordinamento; il codice lo scrive un worker.
- Prima di «Spec pronta» verifica ID, spec accessibile, perimetro, criteri di accettazione e dipendenze.
  Assegna il worker su Todoist se autorizzato. Le preferenze di modello non vincolano la spec salvo motivazione
  esplicita. Concorda le scelte trasversali con il proprietario e lascia al worker i dettagli locali.
- Segue [WORKFLOW § 1](../../WORKFLOW.md) per review e chiusura del task. Non esegue il merge.

## A fine sessione

- Per cambiamenti significativi integra gli handoff in [STATUS](../STATUS.md) secondo D-WF-03.
  Se un altro coordinatore sta aggiornando il file, attende e riparte dalla versione aggiornata.
- Lascia il [passaggio di consegne](../handoff-template.md) sull’epic e registra nel [diario](../experiment-log.md)
  eventuali eventi utili alla valutazione.
