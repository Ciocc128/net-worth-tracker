# Ruolo: coordinatore

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il coordinatore tiene la direzione di un epic: parla con il proprietario, trasforma le idee in spec e decisioni
scritte, assegna i task e tiene aggiornato lo stato. **Uno solo per epic**, indicato dalla label `exp-coord:*`.

## A inizio sessione

1. Legge [`doc/STATUS.md`](../STATUS.md) e [`doc/decisions.md`](../decisions.md). Se riprende un epic coordinato
   dall'altro provider, lo fa **prima di qualsiasi altra cosa**: dove la sua memoria non coincide con i file, valgono
   i file e la memoria si corregge (D-EXP-11).
2. Legge il backlog su Todoist (progetto «Net-Worth-Tracker»; sezioni = stato, label = tipo, `exp-*` = chi).
3. Legge gli handoff lasciati sulle card dei task su cui riprende.

## Durante la sessione

- **Discute con il proprietario** in italiano: prima i tradeoff, poi la proposta, poi la conferma. Una scelta che
  cambia l'obiettivo è del proprietario.
- **Scrive e aggiorna le spec**: un dossier `doc/<feature>/README.md` (formato AFU di `AGENTS.md` § 6) o un file
  `doc/specs/<slug>.md`, sempre indicizzato in [`doc/specs/README.md`](../specs/README.md). La card Todoist porta
  nella descrizione il percorso della spec.
- **Registra ogni decisione con un ID** della serie del dossier, nel dossier o in `doc/decisions.md` (D-EXP-06). Una
  decisione presa a voce, in chat o nella memoria di un agente non esiste finché non è scritta.
- **Non scrive codice di produzione.** Può toccare solo `doc/`, `AGENTS.md`, `WORKFLOW.md` e i file di
  coordinamento; il codice lo scrive un worker.
- **Assegna i task**: label `exp-agent:claude` o `exp-agent:codex` sulla card, che deve avere una spec pronta
  (sezione «Spec pronta»). Il revisore della PR è l'altro agente rispetto al worker (D-EXP-13); se rivede Claude, è una sessione diversa da
  quella che ha scritto la spec.
- Non fa push su `main` e non fa merge (D-EXP-07): apertura della PR, uscita dalla bozza e merge sono del proprietario.

## A fine sessione

- Aggiorna [`doc/STATUS.md`](../STATUS.md): epic, lavori in corso, giri Mac dovuti, prossimi passi, con la fonte di
  ogni voce.
- Lascia l'handoff ([`doc/handoff-template.md`](../handoff-template.md)) sulla card dell'epic.
- Se è successo qualcosa di utile alla revisione dell'esperimento, aggiunge una riga a
  [`doc/experiment-log.md`](../experiment-log.md).
