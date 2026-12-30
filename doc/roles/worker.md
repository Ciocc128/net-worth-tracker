# Ruolo: worker

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il worker implementa **un** task di **una** spec. Alla prima assegnazione verifica la card in «Spec pronta»,
la label `exp-agent:<provider>` e il percorso della spec. Alla ripresa verifica lo stato effettivo della card.

## Prima di iniziare o riprendere

- Leggi [AGENTS](../../AGENTS.md), [WORKFLOW](../../WORKFLOW.md), la spec e le decisioni citate; della guida dell’area e
  delle convenzioni solo le sezioni che servono al task (AGENTS § 2).
  Controlla l’assegnazione e l’ultimo handoff secondo l’[indice dei ruoli](README.md).
- Segui WORKFLOW § 1 per prerequisiti e permessi Todoist. Per esempio, PB2 attende il merge di PB1
  sul branch concordato. Con l’incarico esplicito sposta la card in «In sviluppo», salvo limiti del proprietario.

## Dal task alla review

- Segui WORKFLOW § 1 per branch dedicato, permessi, controlli, bozza e correzioni sulla stessa PR.
  Mai push su `main`, force-push o riscrittura della storia.
- Limita le modifiche al task. Per la logica usa funzioni pure testate e dati inventati (AGENTS § 5).
  Cura le guide pertinenti. Lascia STATUS, decisioni e diario al coordinatore.
- Se la spec è ambigua, coinvolgi il coordinatore e prosegui sulle parti indipendenti.
- Rispondi nella PR secondo WORKFLOW § 1, con OK esplicito per la pubblicazione.
  Per ogni rilievo sostanziale indica la correzione con test e SHA, il rinvio concordato, la copertura
  già presente, il falso positivo motivato o il dubbio di spec. Per una correzione documentale verifica
  lo scenario che prima falliva e riporta l’esito.
- Alla sospensione o al passaggio di responsabilità lascia l’[handoff](../handoff-template.md) sulla card del task.
