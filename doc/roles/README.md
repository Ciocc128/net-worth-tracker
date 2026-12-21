# Ruoli dell'esperimento Claude + Codex

> **Solo per l'esperimento** (D-EXP-08): questa cartella, `doc/experiment-log.md` e `.codex/config.toml` sono nel
> commit `chore(exp): setup esperimento codex` e se ne vanno con il suo `git revert`. Le regole che restano comunque
> (D-EXP-06, D-EXP-07, il formato dei dossier, i comandi) stanno in `AGENTS.md`, `WORKFLOW.md` e `doc/`; qui non si
> copiano.

I ruoli non dipendono dal provider (D-EXP-04): Claude Code o Codex CLI possono ricoprirne uno qualsiasi. Configurazione
di base: Claude coordina, Codex lavora o revisiona. I ruoli si invertono **per epic**, mai a metà di un task.

| Ruolo | File | In una riga |
| --- | --- | --- |
| Coordinatore | [coordinator.md](coordinator.md) | Discute con il proprietario, scrive spec e decisioni, assegna i task; non scrive codice di produzione |
| Worker | [worker.md](worker.md) | Implementa **una** spec su un branch suo, con i test, e apre la PR in bozza |
| Revisore | [reviewer.md](reviewer.md) | Confronta una PR con la spec e con le decisioni; segnala, non riscrive |

**Chi fa cosa** sta su Todoist (D-EXP-05): sull'epic la label `exp-coord:claude` o `exp-coord:codex` (un solo
coordinatore per epic), sul task la label `exp-agent:claude` o `exp-agent:codex`. Un task senza label `exp-agent:*`
segue il flusso di sempre (thread del progetto claude.ai).

**Passaggio di consegne**: ogni ruolo, quando si ferma, lascia il blocco di [`doc/handoff-template.md`](../handoff-template.md)
come commento sulla card Todoist e in coda alla spec. Quando succede qualcosa di significativo per l'esperimento, una
riga in [`doc/experiment-log.md`](../experiment-log.md) (D-EXP-09).
