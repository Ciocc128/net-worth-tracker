# Ruoli dell'esperimento Claude + Codex

> Materiale sperimentale. Per l’uscita seguire [D-EXP-16](../decisions.md), anche per il diario.

Claude Code e Codex (desktop o CLI) possono ricoprire ogni ruolo (D-EXP-04). Il proprietario decide a chi delegare
ogni task e i ruoli; il punto di partenza per categoria è in [workflow-classificazione](../workflow-classificazione.md), dove A è chi coordina l'epic e B l'altro provider.
I ruoli si possono invertire anche sul singolo task, motivandolo (D-WF-14). Il Piccolo parte da un prompt breve; il
provider del coordinatore può scrivere il codice in una sessione worker separata (D-WF-15). Al cambio di sessione o agente rileggere
[STATUS](../STATUS.md), [decisioni](../decisions.md) e ultimo handoff prima di riprendere.

| Ruolo | File | In una riga |
| --- | --- | --- |
| Coordinatore | [coordinator.md](coordinator.md) | Discute con il proprietario, scrive spec e decisioni, assegna i task; non scrive codice di produzione |
| Worker | [worker.md](worker.md) | Implementa un task di una spec con test e apre la bozza dopo l’OK |
| Revisore | [reviewer.md](reviewer.md) | Confronta una PR con la spec e con le decisioni; segnala, non riscrive |

**Chi fa cosa** sta su Todoist (D-EXP-05): sull'epic la label `exp-coord:claude` o `exp-coord:codex` (un solo
coordinatore per epic), sul task la label `exp-agent:claude` o `exp-agent:codex`. Un task senza label `exp-agent:*`
segue il flusso ordinario. La label identifica il worker anche durante la review. L’altro provider revisiona
su incarico del proprietario in una sessione nuova, indipendente da chi ha scritto la spec (D-EXP-13).
Con label in conflitto o coordinamento incerto, chiarire l’assegnazione prima di procedere.

Per autorizzazioni e passaggi della PR seguire [WORKFLOW § 1](../../WORKFLOW.md). Per le comunicazioni usare
[il template](../handoff-template.md), anche in sola lettura o senza accesso. Il coordinatore raccoglie
gli eventi significativi nel [diario](../experiment-log.md).
