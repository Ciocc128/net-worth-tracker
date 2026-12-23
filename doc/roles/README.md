# Ruoli dell'esperimento Claude + Codex

> Materiale sperimentale. Per l’uscita seguire [D-EXP-16](../decisions.md), anche per il diario.

Claude Code e Codex (desktop o CLI) possono ricoprire ogni ruolo (D-EXP-04). Il proprietario decide a chi delegare
ogni task e i ruoli; il punto di partenza per categoria è in [workflow-classificazione](../workflow-classificazione.md), dove Claude scrive specifica e codice e Codex critica e rivede i Critici (D-WF-25).
I ruoli si possono invertire sul singolo task, motivandolo. Il Piccolo parte da un prompt breve; il
provider del coordinatore può scrivere il codice in una sessione worker separata (D-WF-15). Al cambio di sessione o agente rileggere
[STATUS](../STATUS.md), [decisioni](../decisions.md) e ultimo handoff prima di riprendere.

| Ruolo | File | In una riga |
| --- | --- | --- |
| Coordinatore | [coordinator.md](coordinator.md) | Discute con il proprietario, scrive spec e decisioni, assegna i task; non scrive codice di produzione |
| Worker | [worker.md](worker.md) | Implementa un task di una spec con test e apre la bozza dopo l’OK |
| Revisore | [reviewer.md](reviewer.md) | Confronta una PR con la spec e con le decisioni; segnala, non riscrive |

**Chi fa cosa** sta su Todoist (D-EXP-05): sull'epic la label `exp-coord:claude` o `exp-coord:codex` (un solo
coordinatore per epic), sul task la label `exp-agent:claude` o `exp-agent:codex`. Un task senza label `exp-agent:*`
segue il flusso ordinario. La label identifica il worker anche durante la review. I Critici li rivede Codex; Normale e Diffuso una sessione nuova di Claude (D-WF-26), sempre su incarico del proprietario.
Con label in conflitto o coordinamento incerto, chiarire l’assegnazione prima di procedere.

Per autorizzazioni e passaggi della PR seguire [WORKFLOW § 1](../../WORKFLOW.md). Per le comunicazioni usare
[il template](../handoff-template.md), anche in sola lettura o senza accesso. Il coordinatore raccoglie
gli eventi significativi nel [diario](../experiment-log.md).
