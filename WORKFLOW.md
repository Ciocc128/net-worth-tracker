# Workflow — standing instructions

> **Standing instructions for any AI agent working on this repo.** They are not suggestions and not
> per-session: they hold until this file says otherwise.
>
> **Why they live in the repo and not in agent memory**: agent memory is per-machine and per
> install, so the same rules drift into different versions on each machine and in a cloud
> session. A tracked file travels with the clone and can be reviewed in a diff. If you are an agent
> with persistent memory, do **not** re-save these rules there — save one pointer to this file. If
> the owner states a new rule, it is added *here*, in that session's commit.
>
> Sections 1-2 are the portable standard, identical across every repo that adopts it. Section 3 is
> the project-specific part: commands, where checks run, where things are recorded.

---

## 1. Session and collaboration rules

1. **Get approval before committing.** Show the diff and obtain the owner's OK for the specific commit.
   Get explicit approval for each push. Both permissions can be given in the same message.
   Rule 6 lists exceptions. Explicit limits for the current task always apply.
   Never push to `main`, force-push or rewrite history.

2. **One task, one branch, one PR** (D-WF-08). Start from the fork's current `origin/main` and target
   `Ciocc128/net-worth-tracker:main`. Only use an integration branch as base and target when the owner agrees
   to release a series together. Its final PR targets the fork's `main`. Upstream work needs separate instructions.
   On the Mac keep the main checkout read-only and use a dedicated worktree per task. In an isolated cloud
   checkout a task branch suffices. On resuming, reuse the task worktree after checking ownership, handoff,
   branch, HEAD, local changes and PR. Stop on unexpected edits or concurrent use. Keep the same branch and PR.

3. **One commit per session by default.** Agree exceptions before committing. Keep published history intact.

4. **Always answer in Italian** when working on this repo. This applies to the conversational
   channel; code, identifiers and comments stay in English.

5. **Group questions by topic** (D-WF-05). Ask one at a time when requested or when a choice depends on an earlier answer.
   Use the interactive tool with multi-select for compatible options when available, otherwise ask in chat.
   Recommend an option first, explain alternatives and allow free text.

6. **Exceptions to rules 1 and 3.** All PR approvals and branch restrictions still apply.
   (a) In project threads on claude.ai, intermediate commits and pushes to the task branch need no individual
   approval so work survives sandbox restarts. Local Claude Code sessions follow the defaults.
   (b) **Codex desktop and CLI during the experiment** (D-EXP-15). The owner may explicitly approve local
   commits for the whole task, including intermediate commits. Otherwise request approval per commit.
   Each push to the task branch requires a separate explicit OK. Neither permission authorizes a PR.

7. **Figures in tests are invented and round, never the mirror's** (2026-10-12). A Vitest fixture,
   an E2E decoy or a seed carries amounts like 2500, 1120, 50: the owner's real figures never
   enter the repo, not even as an expected value. The mirror is for the guided tour only
   (§ 3, phase G removes it).
8. **Every interface proposal comes with an «oggi / proposta» sketch** (2026-10-23). Before the owner chooses among
   UI or UX proposals (layout, wording on screen, animations, transitions), each one is shown as a sketch that puts
   today's behaviour beside the proposal; for motion the sketch moves (a published page with «Riproduci» on both sides,
   readable on a phone). Text alone is not enough to judge the difference. The worked example is
   `doc/animazioni/README.md` and its sketch page.
9. **Every fix born from a review carries its regression test** (2026-11-16, D-T3). A correction that comes out of
   a review (calcoli, sicurezza, modello dati, test health, …) lands with a test that fails without it, and the
   comment above the assertion gives the reference value **worked out by hand**, with the steps, not copied from
   the code's own output. The figures stay invented and round (rule 7). It is written before the other corrections
   of the same review start, so each one has a net under it.
10. **Mac checks and PRs** (D-WF-04). Unless explicitly waived, every implementation runs `npm run perf:build` and `npm run perf:budget`
    on the owner's Mac. Record any justified route ceiling increase with `raisedBy` in the same commit
    (doc/guide/velocita.md). See § 3 for other checks and where they run.
11. **Keep command output short** (D-WF-33). Everything a command prints stays in the session's context and is paid for
    again at every later request. For tests, builds, lint, type checks and E2E, send the output to a file outside the
    repo and print only the exit code, the summary and the failures, for example
    `npx vitest run <file> > /tmp/vitest.log 2>&1; echo "exit $?"; grep -E "FAIL|Error:" /tmp/vitest.log | head -40; tail -n 8 /tmp/vitest.log`.
    Open the full log, by range, when the summary does not explain a failure: never guess to save output.
    Search with file names or counts first, then read the lines you need. While fixing, rerun only what failed.
12. **Long waits on long sessions** (D-WF-34). When a finished task waits for a review, an OK or the Mac, push the work and
    leave the [handoff](doc/handoff-template.md) before stopping. Make the corrections in a **new** session when all four
    hold: the wait lasted over an hour, the old session's context is large (about 150,000 tokens or more), the work is
    pushed, and the corrections are well defined. Otherwise resume the same session, above all when a problem is still
    being diagnosed. The new session is started with the owner's go, which covers pushes to the task's existing branch;
    it reads the handoff, the findings and the diff, and keeps the same branch and PR (rule 2).

### Responsibilities and coordination

The coordinator manages scope, decisions and project status. The worker implements and verifies the task
and manages its PR. When commissioned, the reviewer evaluates it independently in a fresh session.
These are responsibilities even when a single agent fills multiple roles.

- **Scheduling.** Compare scope and expected files. Sequence dependent or substantially overlapping tasks.
  Allow independent tasks in the same area. Ask the owner if uncertain. Before starting, the worker verifies
  that prerequisites have merged into the agreed target branch unless the owner explicitly grants an exception.
- **STATUS.** Before editing, the coordinator checks open PRs, handoffs and accessible worktrees for changes
  to `doc/STATUS.md`. Agree on the order with any active editor and start from the latest version. A draft
  alone does not block work. Before pushing, recheck the target branch, integrate intervening updates and
  resolve any contradictions with the owner.
- **Todoist.** An explicit assignment authorizes the following actions on only its Todoist card, subject to
  stricter owner limits. The coordinator posts the epic handoff. The worker posts the task handoff and moves
  the task between «In sviluppo» and «In review», including corrections. The reviewer posts the outcome and
  link after publication. Closing, reassignment, priority or due date changes and edits to other cards require
  separate permission. For ambiguous cards or missing access, use the [handoff fallback](doc/handoff-template.md).
  GitHub comments require separate explicit approval, which can accompany push approval.

### From draft to merge (D-WF-01, D-WF-04, D-WF-12)

- **Draft.** Run available checks. For documentation-only PRs the author acts as worker for PR operations.
  With explicit owner approval, the worker opens the draft against the target in rule 2. Include the task,
  spec or agreed scope, tested SHA, results and outstanding
  Mac checks. For documentation changes check links, instructions, scenarios and whitespace. Mark unrelated
  app performance checks as inapplicable.
  Move the task to «In review» under the Todoist permissions above.
- **Review.** The owner decides case by case. Recommend review with the diff for code, calculations, data
  or shared rules. Explain when a typo, link or routine STATUS update could skip it. The draft may open
  before the decision. Confirm the choice and complete any requested review before marking the PR ready.
  Blocking findings return the task to «In sviluppo». Fix on the same branch, add regression coverage
  (rule 9), rerun relevant checks and return to «In review» for review of the new SHA on the same PR.
  Reply in each inline thread or post one summary keyed by finding ID for a consolidated review.
  Include SHA and verification for fixes, reasons for other outcomes and any open questions.
  Nits do not block. Reproduce failures on the base before calling them pre-existing. Flag unverified causes.
- **Ready.** Complete applicable Mac checks or record the owner's explicit waiver for each outstanding check.
  Only the owner or an explicitly delegated agent marks the PR ready.
- **Merge.** Only the owner merges, with green CI and no unresolved blockers or new blocking regressions.
  A Mac waiver never overrides CI. After confirming the merge, the coordinator closes the task when authorized.

---

## 2. Guided verification (*collaudo guidato*)

The full procedure, its phases, the fixture accounts and the emulator and browser traps are in
[doc/guide/collaudo.md](doc/guide/collaudo.md). **Open it when you are about to verify a feature by hand or start the
emulators**, not before. What always holds:

- The verification is done together in chat, one phase per message, with the expected outcome stated before running.
- Prepare the data and automate every check you can. The owner is left only visual judgement, physical hardware and
  logins a script cannot drive.
- Never verify against production Firebase, and never let a probe open a control that spends (AI analyses).
- A security guard is proved by a pair: own resource succeeds, someone else's is refused.
- Remove fixtures and scripts at the end and record the outcome. A verification that was not recorded counts as not done.

---

## 3. What this means in THIS repo

Obligations 4 and 5, the isolated environment and the fixture accounts are in
[doc/guide/collaudo.md](doc/guide/collaudo.md).

### The commands that exist

| Purpose | Command |
| --- | --- |
| Types | `npx tsc --noEmit` |
| Unit tests | `TZ=Europe/Rome npx vitest run` (or `npm test -- <file>`) |
| Lint | `npx eslint app components lib types e2e scripts __tests__ --max-warnings 0`, as in CI (`npm run lint` also reads git-ignored folders) |
| Build | `npm run build` |
| Browser tests | `npm run test:e2e` (Playwright; needs Java ≥ 21 and the emulators up) |

**CI** (`.github/workflows/ci.yml`, since 2026-11-16, D-T1): on every pull request to `main` and every push to
`main` GitHub Actions runs `npx tsc --noEmit`, `npx eslint app components lib types e2e scripts __tests__
--max-warnings 0` and `TZ=Europe/Rome npx vitest run` on Node 24, in parallel jobs (types, lint, the unit suite in three
shards, the React Compiler file apart; public repo, no cost). A red CI is
not merged; a lint warning is red. CI also runs the Firestore rules suite. E2E runs separately.

### Where each check runs (D-T2)

| Check | Where |
| --- | --- |
| `tsc`, lint, Vitest | the cloud thread, and CI on the PR |
| E2E on the emulators with invented data (`test:e2e`, `e2e:seed*`) | the cloud thread can run it (Java ≥ 21); mind the four base specs that are red only there (doc/indice.md → Known Issues) |
| Copy of production data (`mirror:seed`/`mirror:remove`), `perf:build` + `perf:budget`, `mobile:census`/`mobile:budget` | the owner's Mac |
| Visual and aesthetic judgement | the owner |

**The Mac round** (D-WF-35). The owner launches the measuring part (`perf:build`, `perf:budget`, `mobile:census`,
`mobile:budget`) with one command, on the branch under test and from a dedicated worktree:

```bash
npm ci && npm run mac:round          # Node 24, Java ≥ 21; stop any emulators and perf:serve first
```

It prints a summary (also `.mac-round/summary.md`) with one outcome per measure: **verde**, **rosso**, **avviso**, **non
eseguito**. All green, or left out by the calendar: nothing to do. Otherwise the owner pastes the summary in the PR's
thread, and an agent is called only for that red or unclear result. Raising a ceiling or widening an entry is still a
change in the PR, with the owner's OK (doc/guide/velocita.md, doc/guide/prima-schermata.md). The mirror and the visual
judgement are not part of the script.

npm is the package manager (`package-lock.json`; there is no Makefile, no pnpm/yarn lockfile).
**Phantom `tsc` errors** clustered in `e2e/` and `lib/utils/expenseImport.ts` after a branch switch
mean stale artifacts: run `npm install` first (doc/guide/convenzioni.md → *Commands*).

### Where things are recorded

- **Branches and PRs** follow § 1, including when a task spans sessions.
- **Closing a session.** Check the diff, report tests and gaps, and leave the [handoff](doc/handoff-template.md).
  Temporary `SESSION_NOTES.md` is optional and untracked. When findings need preserving, check **Cosa** (change),
  **Perché** (reason), **Nota** (dated observations or measurements) and **Dove va a fine sessione** (destination).
  If using notes, end with that block. Transfer findings to the relevant documents, flag pending transfers in
  the handoff and remove your temporary notes before committing.
  Update affected guides and the changelog for shipped work. Only user-visible changes belong in
  `Draft Release Temp.md`. The coordinator records durable decisions and significant status changes.
- **Retiring a spec, the release draft (`Draft Release Temp.md`) and Impeccable critiques** have their own rules in
  [doc/guide/documenti-rilascio.md](doc/guide/documenti-rilascio.md). Open it only for those jobs. The draft accumulates
  until a tag: prepend entries, never rewrite it, and never put real figures or names in it.
- **Do not duplicate project conventions here.** Code and comment conventions live in
  `DEVELOPMENT_GUIDELINES.md` and `COMMENTS.md`, repo-wide patterns and traps in `doc/guide/convenzioni.md`, the
  per-area rules in `doc/guide/<tema>.md`, the aesthetic in `DESIGN.md`, environment and emulators
  in `SETUP.md`. This file holds only the portable standard and its local translation.
