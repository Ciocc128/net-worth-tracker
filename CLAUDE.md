@AGENTS.md

# Notes for Claude only

Everything shared by every agent is in `AGENTS.md` (imported above). This file holds only what concerns Claude Code
and the claude.ai project that coordinates the work (D-EXP-03 in `doc/decisions.md`). The feature index that lived
here until 2026-12-21 is `doc/indice.md`; its «Latest» entries are `doc/cronologia.md`.

- **The claude.ai project's memory is not a source** (D-EXP-02, D-EXP-11). It holds operational notes only. At the
  start of a coordination session, and always after an epic coordinated by another agent, read `doc/STATUS.md` and
  `doc/decisions.md` first; where the memory says something else, the files win, and the memory is corrected.
- **A decision taken in a thread exists only once it is written** in `doc/decisions.md` or in its dossier
  (D-EXP-06). Never save a decision only in memory; save at most a pointer to where it is written.
- **Cloud threads of the project** follow WORKFLOW.md § 1 rule 6: intermediate commits and pushes to the thread's own
  branch are allowed, the PR is always a draft and opened only after the owner's OK, never a push to `main`.
- **`.claude/settings.json`** denies pushes to `main`, force-pushes and pushes to upstream; do not work around it.
- **Sub-agents and worktrees**: several threads may share the owner's Mac checkout; each uses its own git worktree
  (`.claude/worktrees/<name>`), never the main checkout.
- **Keep this file short**: it is injected into every turn. A rule for every agent goes in `AGENTS.md` (if it is one
  of the few essentials) or `doc/guide/convenzioni.md`; a session rule in `WORKFLOW.md`; project state in
  `doc/STATUS.md`.
