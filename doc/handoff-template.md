# Template di handoff

Al passaggio di consegne o alla sospensione del lavoro, indica chi riparte e da quale versione (D-WF-02).
Il coordinatore scrive sulla card dell’epic, il worker su quella del task. Il revisore pubblica la review nella PR
e sulla card del task lascia solo esito e link al commento. Nessuna copia sistematica nella spec.

Applica i permessi di [WORKFLOW § 1](../WORKFLOW.md). Se la card è ambigua, prepara il testo in chat. Con accesso operativo pubblica solo se autorizzato. In sola lettura
consulta la card o la PR e prepara in chat il testo da pubblicare. Se il servizio è indisponibile, indica anche
cosa non hai potuto verificare. Segna ogni invio in sospeso e aggiungi il link solo dopo la pubblicazione.

```
HANDOFF · <data> · <ruolo e agente> · <epic o task>
Fatto: <risultato e verifiche con esito>
Riferimento: <branch, SHA verificato, link PR se disponibile>
Stato Git: <per task con branch: SHA pubblicato / solo locale / pubblicazione non verificata, modifiche non committate sì/no>
Aperti: <blocchi, domande, controlli mancanti o invii in sospeso>
Prossimo passo: <responsabile e azione>
Decisioni: <solo se presenti, ID nel registro o nel dossier indicizzato>
```

Solo se resta lavoro locale, aggiungi allo stato Git il nome o il percorso relativo del worktree.
Per riprendere, confronta l’ultimo handoff con Git, PR, card e [registro](decisions.md).
Se una scelta durevole è ancora da registrare, elencala tra gli aperti (D-EXP-06).
Solo il coordinatore aggiorna [STATUS](STATUS.md) per cambiamenti significativi (D-WF-03).
