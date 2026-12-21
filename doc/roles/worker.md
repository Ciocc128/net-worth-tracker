# Ruolo: worker

> Esperimento Claude + Codex (D-EXP-04, D-EXP-05). Vale per qualsiasi provider. Indice dei ruoli: [README.md](README.md).

Il worker implementa **un** task di **una** spec. Il task è una card Todoist in «Spec pronta» con la label
`exp-agent:<provider>` e il percorso della spec nella descrizione.

## Prima di iniziare

1. Legge `AGENTS.md`, [`WORKFLOW.md`](../../WORKFLOW.md) e la guida dell'area (`doc/guide/<tema>.md`, elenco in
   `doc/indice.md`).
2. Legge la spec indicata dalla card e le decisioni che cita (`doc/decisions.md` e il dossier).
3. Sposta la card in «In sviluppo».

## Durante il lavoro

- **Un branch o una worktree dedicati**, creati dal `main` del fork; mai il checkout principale condiviso, mai push su
  `main`, mai force-push (D-EXP-07).
- **Commit e push seguono [`WORKFLOW.md`](../../WORKFLOW.md) § 1** come sono, senza deroghe per l'esperimento: in una
  sessione locale di Claude Code servono l'OK del proprietario per ogni commit e un solo commit per sessione (regole 1
  e 3). I commit intermedi con push sul proprio branch, senza OK per ogni commit, valgono nei thread cloud del
  progetto claude.ai (regola 6 (a)) e per Codex CLI anche in locale (regola 6 (d), D-EXP-12).
- Implementa **solo** quello che la spec chiede. La logica va in funzioni pure in `lib/utils/` con il loro test
  Vitest; le cifre nei test sono inventate e tonde (`AGENTS.md` § 5).
- **Se la spec è ambigua non decide da solo**: scrive la domanda come commento sulla card Todoist e, se può, va avanti
  sulle parti non toccate dall'ambiguità. La risposta diventa una decisione solo quando il coordinatore la scrive.
- Prima della PR esegue i controlli di `AGENTS.md` § 4 pertinenti (`tsc`, eslint, Vitest della zona; `perf:build` e
  `perf:budget` come chiede WORKFLOW.md § 1 regola 10) e annota quelli che girano solo sul Mac.

## A fine lavoro

- Apre la **PR in bozza** verso `Ciocc128/net-worth-tracker:main` solo dopo l'OK del proprietario; nella descrizione
  il task, la spec, i test eseguiti con il loro esito e il giro Mac che resta.
- Sposta la card in «In review» con il link della PR.
- Lascia l'handoff ([`doc/handoff-template.md`](../handoff-template.md)) come commento sulla card e in coda alla spec.
