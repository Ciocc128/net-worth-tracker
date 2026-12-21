# Diario dell'esperimento Claude + Codex

> **Solo per l'esperimento** (D-EXP-08, D-EXP-09). Note libere, da scrivere quando succede qualcosa di significativo:
> una review incrociata che trova un problema, un passaggio di consegne andato male, il contesto da rispiegare a mano,
> un ruolo che ha funzionato meglio con un provider. Nessuna metrica obbligatoria. Lo rilegge la revisione del
> **17/01/2027** (D-EXP-10); i ruoli sono in [`doc/roles/`](roles/README.md).

**Esempio ipotetico.** Raggiunto il limite di un agente, l’altro riprende il task dall’handoff senza
che il proprietario debba rispiegare le decisioni.

## Punto di partenza · solo Claude Code · 21/12/2026

Secondo il proprietario, qualità e velocità erano molto soddisfacenti. Il collaudo sul Mac faceva emergere
dettagli sfuggiti o requisiti interpretati male. Raramente serviva rifare tutto. La documentazione permetteva
di riprendere il lavoro in autonomia, con qualche promemoria sulle decisioni. Il coordinamento era leggero.
I limiti di utilizzo interrompevano spesso il lavoro fino al rinnovo. Anche il tempo disponibile per i collaudi
sul Mac limitava il ritmo.

## Valutazione del 17/01/2027 (D-EXP-17)

Confrontare diario, PR, Todoist ed esperienza del proprietario. I passaggi tra agenti hanno ridotto le attese?
Quali difetti sono emersi prima del collaudo? Quanto tempo è servito per rispiegare, coordinare e verificare?
Considerare anche review senza rilievi, falsi positivi e correzioni effettive. Distinguere le due direzioni di
review e indicare come non valutabili le combinazioni mai provate. Nessuna quota o rilevazione giornaliera.
Il proprietario valuta privatamente se qualità e produttività aggiuntive giustificano il costo complessivo.

Possibili esiti: continuare con entrambi se i vantaggi sono evidenti, modificare la divisione dei ruoli
se i benefici si concentrano in alcune attività oppure tornare allo strumento preferito.
Poiché workflow e secondo agente sono stati introdotti insieme, una ripresa più rapida potrebbe dipendere
anche da un handoff migliore. Distinguere le cause solo quando lo consentono le evidenze.

## Eventi

> Una riga per evento, la più recente in fondo:
>
> `- <data> · <task/epic> · <ruoli: chi coordina/chi esegue/chi revisiona> · <cosa è successo, in una o due righe>`

- 21/12/2026 · Setup esperimento · coordina claude/esegue claude/nessuna revisione · Ruoli, diario e configurazione
  Codex (server MCP di Todoist) nel commit `chore(exp): setup esperimento codex`.
- 21/12/2026 · [Review #341](https://github.com/Ciocc128/net-worth-tracker/pull/341#issuecomment-7928569141) ·
  coordina ed esegue Codex, revisiona Claude · La review ha rilevato la perdita della protezione del checkout
  principale e l’ambiguità dei permessi Todoist. Il proprietario ha chiarito entrambi i punti.
