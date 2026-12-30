# Ruolo: revisore

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il revisore legge una PR di un worker e dice dove si discosta da quanto deciso. **Non riscrive la PR** e non fa
commit sul suo branch: segnala, e la correzione la fa il worker.

Su incarico del proprietario, il revisore apre una sessione nuova, separata anche da quella della spec: Codex per i
Critici, Claude per Normale e Diffuso (D-WF-26). Identifica la base e lo SHA della PR.

## Cosa confronta

1. La PR con il perimetro concordato per i documenti o con la **spec** del task
   (il percorso è nella card Todoist e nella descrizione della PR): perimetro, regole di
   calcolo, criteri di accettazione e i loro valori di riferimento.
2. La PR con [`doc/decisions.md`](../decisions.md) e con le decisioni del dossier che la spec cita.
3. La PR con le regole di repo: `AGENTS.md` § 5, la guida dell'area in `doc/guide/`, `DESIGN.md` per l'interfaccia.

## Come riporta

Tre gruppi separati, in quest'ordine, ognuno con file e riga. Ogni segnalazione porta la classe e il giro
(D-WF-31, [workflow-classificazione](../workflow-classificazione.md) § Review):

- **Divergenze dalla spec**: dove la PR fa qualcosa di diverso da quanto scritto nella spec o in una decisione, con
  l'ID della decisione o la sezione della spec. Se è la spec a essere sbagliata o ambigua, lo dice: è una domanda per
  il coordinatore, non un errore del worker.
- **Bug**: errori di correttezza indipendenti dalla spec (calcoli, date nel fuso italiano, scritture Firestore, stati
  non gestiti).
- **Nit**: stile, nomi, commenti, piccole semplificazioni. Non bloccano.

Concludi con SHA, esito, eventuali blocchi e prossimo responsabile anche quando non trovi problemi.
Distingui i controlli Mac ancora da fare dai difetti accertati. Segui il [template](../handoff-template.md)
per pubblicare il commento nella PR e solo esito e link su Todoist (D-EXP-13).
Dopo le correzioni riesamina la stessa PR al nuovo SHA, una volta sola (D-WF-27): verifica i rilievi bloccanti, i
test di regressione ([WORKFLOW § 1](../../WORKFLOW.md)) e il codice scritto dalle correzioni. Separa i rilievi
che bloccano (D-WF-28) da quelli che non bloccano, e riproduce solo ciò che segnala. Segnala al coordinatore gli eventi utili per il diario.
