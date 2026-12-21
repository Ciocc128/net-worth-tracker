# Template di handoff

> Il blocco che un agente lascia quando si ferma: come **commento sulla card Todoist** del task e in **coda alla spec**
> (il dossier o `doc/specs/<slug>.md`). Vale per ogni ruolo e ogni provider (D-EXP-08: resta anche dopo l'esperimento).
> Le decisioni si citano per ID e devono essere già scritte in `doc/decisions.md` o nel dossier indicizzato lì
> (D-EXP-06): un handoff non prende decisioni. Dopo l'handoff il coordinatore aggiorna `doc/STATUS.md`.

```
HANDOFF · <data> · <ruolo>/<provider>
Fatto: …
Decisioni: Dxx, Dyy (già scritte in decisions.md) | nessuna
File/PR: …
Aperti/domande: …
Prossimo passo: …
```

- **ruolo**: coordinatore, worker o revisore; **provider**: claude o codex.
- **Fatto**: cosa è cambiato, in una o due righe, con i test eseguiti e il loro esito.
- **File/PR**: il branch, la PR (link) e i file principali.
- **Aperti/domande**: le ambiguità della spec lasciate al proprietario, mai risolte da soli.
- **Prossimo passo**: chi fa cosa, e su quale task.
