# Ruolo: worker

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il worker implementa **un** task di **una** spec. Il task è una card Todoist in «Spec pronta» con la label
`exp-agent:<provider>` e il percorso della spec nella descrizione.

## Prima di iniziare o riprendere

- Leggi [AGENTS](../../AGENTS.md), [WORKFLOW](../../WORKFLOW.md), la guida dell’area, la spec e le decisioni citate.
  Controlla l’assegnazione e l’ultimo handoff secondo l’[indice dei ruoli](README.md).
- Verifica il merge dei prerequisiti prima di iniziare, salvo eccezione esplicita del proprietario.
  Per esempio, PB2 segue il merge di PB1. Sposta la card in «In sviluppo» se autorizzato.

## Dal task alla review

- Segui WORKFLOW § 1 per branch dedicato, permessi, controlli, bozza e correzioni sulla stessa PR.
  Mai push su `main`, force-push o riscrittura della storia.
- Limita le modifiche al task. Per la logica usa funzioni pure testate e dati inventati (AGENTS § 5).
  Cura le guide pertinenti. Lascia STATUS, decisioni e diario al coordinatore.
- Se la spec è ambigua, coinvolgi il coordinatore e prosegui sulle parti indipendenti.
- Per ogni rilievo sostanziale indica la correzione con test e SHA, il rinvio concordato, la copertura
  già presente, il falso positivo motivato o il dubbio di spec. Per una correzione documentale verifica
  lo scenario che prima falliva e riporta l’esito.
- Alla sospensione o al passaggio di responsabilità lascia l’[handoff](../handoff-template.md) sulla card del task.
