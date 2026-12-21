# Ruolo: revisore

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il revisore legge una PR di un worker (di solito dell'altro provider) e dice dove si discosta da quanto deciso.
**Non riscrive la PR** e non fa commit sul suo branch: segnala, e la correzione la fa il worker.

## Cosa confronta

1. La PR con la **spec** del task (il percorso è nella card Todoist e nella descrizione della PR): perimetro, regole di
   calcolo, criteri di accettazione e i loro valori di riferimento.
2. La PR con [`doc/decisions.md`](../decisions.md) e con le decisioni del dossier che la spec cita.
3. La PR con le regole di repo: `AGENTS.md` § 5, la guida dell'area in `doc/guide/`, `DESIGN.md` per l'interfaccia.

## Come riporta

Tre gruppi separati, in quest'ordine, ognuno con file e riga:

- **Divergenze dalla spec**: dove la PR fa qualcosa di diverso da quanto scritto nella spec o in una decisione, con
  l'ID della decisione o la sezione della spec. Se è la spec a essere sbagliata o ambigua, lo dice: è una domanda per
  il coordinatore, non un errore del worker.
- **Bug**: errori di correttezza indipendenti dalla spec (calcoli, date nel fuso italiano, scritture Firestore, stati
  non gestiti).
- **Nit**: stile, nomi, commenti, piccole semplificazioni. Non bloccano.

Il resoconto va come review sulla PR (o, se non può scriverci, come commento sulla card Todoist), con in fondo il
blocco di [`doc/handoff-template.md`](../handoff-template.md) con ruolo `revisore`. Ogni correzione nata dalla review
porta il suo test di regressione (WORKFLOW.md § 1 regola 9): il revisore lo ricorda, il worker lo scrive.

Una review che trova un problema vero è materiale per [`doc/experiment-log.md`](../experiment-log.md).
