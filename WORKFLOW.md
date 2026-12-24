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
> the only project-specific part: it says what "automate it yourself" and "show me the app"
> concretely mean *here*.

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

When a freshly implemented feature has to be verified by hand, do **not** hand over a checklist and
disappear. The verification is done together, in chat, one phase at a time.

### Five obligations

1. **You prepare the test data.** A throwaway script (untracked by git, deleted when the
   verification ends) that plants **decoy words** — invented terms such as *fenicottero*,
   *ornitorinco*, which appear nowhere else in the data. Not entered by hand by the owner.

2. **One phase per message.** Give the phase, wait for the report, then the next one. Never deliver
   all the phases at once: it breaks their prerequisites.

3. **State the expected outcome before running, not after** — otherwise the reading always bends to
   fit whatever happened.

4. **Do every check you can automate yourself, and leave the owner only what you cannot do.**
   "Together, in chat" does not mean "one dictated click at a time". If the sessions are JWT-based
   or otherwise scriptable, write a throwaway script that opens a **real browser** (e.g. Playwright)
   with an authenticated session — your own if the role allows it, otherwise a throwaway test
   identity created for the occasion — and verify every outcome **against the database or the HTTP
   response, never against the look of the page alone**. Report the results phase by phase, with the
   expected outcome stated first.
   **Any automated end-to-end test that you are able to run, you run.** Never declare a feature
   verified while an automated check that could have covered it was left unrun. What is left to the
   owner is only what is genuinely not automatable: visual and aesthetic judgement, physical
   hardware (a real barcode scanner), or an interactive login that cannot be driven by a script (a
   real OAuth flow with MFA).

5. **Before dismantling, let the owner look.** When the session touched something visible, ask for
   the OK and then walk the owner onto the dev server **with the fixtures still alive**: exact URLs,
   under which identity, and at most **five** things to look at — for each one, what must happen and
   what would be the bug. Only what a probe cannot say: layout, whether the screen says what it must
   say, the words, whether an action gives feedback that it happened. State also **what that tour
   does not cover**, and never ask the owner to redo by hand something already verified. Whatever
   the tour finds becomes an assertion before the session ends, or it will come back: the tour
   exists to discover what nobody thought to assert, not to replace the tests.

### Standard phases, when they make sense

| | Phase | What it establishes |
| --- | --- | --- |
| **A** | Invarianza | What worked before still works |
| **B** | Cambio di contesto | The new role/state is genuinely active |
| **C** | Comportamento nuovo | It does what it must, and not what it must not — obligation 4 matters most here: automate |
| **D** | Sotto la UI | The same rules hold when the route is called directly |
| **E** | Casi negativi | Someone without rights is refused, with the right error |
| **F** | Giro guidato | The only phase the owner executes: they look with their own eyes, fixtures still alive |
| **G** | Ripristino | Configuration restored, fixtures removed, script deleted |

### A negative test alone never proves a security guard

It always takes the pair: **own resource** (positive control — must succeed) and **someone else's
resource** (the test — must fail), with the same identical file or record.

### Closing a verification

Restore any configuration that was changed, remove fixtures and test attachments, delete the script,
and **record the outcome somewhere that survives the session** (the handoff, significant changes in
`doc/STATUS.md` via the coordinator (D-WF-03), and the dossier's index when there is one).
*A verification that was not recorded counts as not done.*

---

## 3. What this means in THIS repo

The rules above are the standard. This section is the local translation of obligations 4 and 5 — it
changes from repo to repo and is the only part to rewrite when the tooling changes.

### The commands that exist

| Purpose | Command |
| --- | --- |
| Types | `npx tsc --noEmit` |
| Unit tests | `TZ=Europe/Rome npx vitest run` (or `npm test -- <file>`) |
| Lint | `npm run lint` (flat ESLint config, `eslint.config.mjs`) |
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

npm is the package manager (`package-lock.json`; there is no Makefile, no pnpm/yarn lockfile).
**Phantom `tsc` errors** clustered in `e2e/` and `lib/utils/expenseImport.ts` after a branch switch
mean stale artifacts: run `npm install` first (doc/guide/convenzioni.md → *Commands*).

### The isolated environment (there is one — never verify against production Firebase)

Check ports and process ownership before starting services. Coordinate shared emulator use, seeds and cleanup.
Do not reset shared data or stop someone else's processes. If a port is busy, agree on a handover first.

Firebase Emulator Suite, three steps, in three terminals:

```bash
npm run emulators        # Auth :9099 · Firestore :8080 · UI :4000 — leave it running
npm run emulators:seed   # once: creates test-user-1 and its data (scripts/seedEmulator.ts)
npm run dev:emulator     # the app on :3000 pointed at the emulators
```

Prerequisites (a JDK) and the full guide: SETUP.md → Step 6. Port 3100 (`npm run dev:e2e`, isolated
`.next-e2e` build dir) is the Playwright server; keep it separate from the tour server on :3000. Port
3200 (`npm run perf:serve`, the `.next-perf` production build) is the speed benchmark's and the first-screen census's
(`npm run mobile:census`, `doc/guide/prima-schermata.md`).

### Obligation 5 — how to hand the owner an app already authenticated

The app **is** locally runnable; there is no fallback to declare.

- **The tour server**: `npm run dev:emulator` → `http://localhost:3000`. It reads the emulators, so
  nothing seen there can touch production data.
- **The tour starts at the owner's go, not when the work is ready** (owner, 2026-10-05): finish everything that needs
  no eyes, say «pronto», and wait — the owner starts it when they can give it at least 20 minutes, because a session
  left idle mid-tour is what the memory watchdog kills, emulators and dev server with it.
- **One `next dev` at a time.** Have its owner stop the :3100 server before the tour: it exists for the suite only.
  On 2026-09-07 three background processes (the emulators and two `next dev`) plus Playwright and
  Vitest exhausted the machine's memory and the system killed all three; an emulator killed that
  way exports nothing, so the fixtures have to be re-seeded. The tour runs on the emulators plus
  ONE server.
- **Getting in**: the login is email/password on `/login` — no OAuth, no MFA, so it is a five-second
  manual step and also fully scriptable. Fixture identities (all password `test1234`):

  | Account | UID | What it is for |
  | --- | --- | --- |
  | `test@example.com` | `test-user-1` | The base seed: assets, expenses, snapshots — the account most tours use |
  | `analisi@example.com` | `test-user-analisi` | Everything dated to January, so year-to-date windows contain it whatever month it is |
  | `centri@example.com` | `test-user-centri` | Centri di Costo ON: «Fenicottero» (annual ceiling the calendar will cross) and «Ornitorinco» (dormant, 27 movements) — `npm run e2e:seed:centri` |
  | `degraded@example.com` | `test-user-degraded` | The states in which a return is *not* a measure — empty/degraded readings |
  | `split@example.com` | `test-user-split` | Cashflow › Divisione ON: Ghiandaia and Nibbio at 60/40, with one row dated 31 December that stays «in calendario» all year — `npm run e2e:seed:split` |
  | `hof@example.com` | `hof-user` | Hall of Fame: 47 monthly snapshots from novembre 2022 with a story (best month marzo 2024, worst ottobre 2023, a two-month first year); NO rankings document — the specs press «Aggiorna i record» — `npm run e2e:seed:hof` |
  | `essenziale@example.com` | `test-user-essenziale` | The Essenziale view (F17, 2026-11-26): the base portfolio in Essenziale — the menu of eight entries, the «non è nel tuo menu» line, «Mostrala nel menu», the «Verso il FIRE» tile (the account has a plan written); `npm run e2e:seed:essenziale` puts it back in Essenziale |
  | `census@example.com` | `census-user` | The first-screen budget's fixture (since 2026-10-10, doc/guide/prima-schermata.md): every surface with data, each option in its default state — Centri and Divisione on, a coupon, a Budget ceiling, a pension fund, 47 snapshots ending last month, one row «in calendario» on the month's last day; FIRE › Obiettivi ON with ONE invented goal since 2026-10-15, the day that tab was composed for a phone (every option in its default state) — dated relative to the run; `npm run mobile:census` re-seeds it and rebuilds its Hall of Fame (`npm run e2e:seed:census` alone does not) |

- **So the screen is not empty**: `npm run emulators:seed` for the base account, plus the fixture the
  page needs — `npm run e2e:seed` (Previdenza), `npm run e2e:seed:analisi` (Analisi),
  `npm run e2e:seed:coast` (Coast FIRE). Give the owner the **exact URL**, e.g.
  `http://localhost:3000/dashboard/pension`, not "go to Previdenza".
- **The routes** are `/dashboard` plus `assets · cashflow · analisi · performance · history · allocation · pension ·
  fire-simulations · hall-of-fame · assistant · settings`. Dividendi, Budget, Centri di Costo and Divisione are TABS of
  Cashflow: `/dashboard/cashflow?tab=` `tracking · dividends · budget · cost-centers · split` — `/dashboard/dividends`
  answers 404 (2026-09-25). The list is `perf/routes.json`, held equal to `lib/constants/navigation.ts` by a test.
- **The owner's REAL data, without touching production — the standard since 2026-09-07**: `npm run mirror:seed --
  <production email>` reads the production account (service account from `.env.local`, `.get()` only, refuses to run
  with `FIRESTORE_EMULATOR_HOST`) and seeds it into the emulators under `mirror@example.com` / `test1234` (uid
  `prod-mirror`), re-keyed, in one command and with nothing written to disk (`scripts/mirrorProdAccount.mts`). The
  ACCOUNT is the standard, the DATA is not: it is re-read on every seed because a month later it has changed, and
  `npm run mirror:remove` takes it out at the end of the session (phase G). It is the right tour when the change moves
  the owner's own figures (Rendimenti, Storico): a fixture proves the mechanism, the mirror shows what the owner will
  see tomorrow.
- **A reading the owner cannot open with their own account**: this app has a role split — *viewer*
  (`user.uid`) vs *owner* (`ownerId`), grants in `account-access/{ownerUid}`. To show the delegated
  view, seed a grant for the second identity and log in as *that* identity (SETUP.md → Step 5b);
  do not ask the owner to reason about what a guest "would" see.
- Two areas are deliberately out of reach of a tour: the **assistant** needs
  `NEXT_PUBLIC_ASSISTANT_AI_ENABLED` and a live Anthropic key, and **email/PDF** have no DOM — they
  are verified by rendering them from a throwaway spec (doc/guide/email-pdf.md).

### Obligation 4 — automate it here

- **Choose the browser for the check.** Use an available browser for interactive inspection and Playwright
  for repeatable evidence or when the extension is unavailable. Layout evidence (1440 and 390, overflow, sub-44px
  targets, console, the `detect.js` overlay) comes from a throwaway Playwright script on the emulator
  dev server — copied into the repo root as `.tmp-*.mjs` so `import 'playwright'` resolves, deleted
  after — that logs in for real and waits on the page's `h1`, never on `networkidle` (Firestore keeps
  its sockets open). Report which tool supplied the evidence. And the tour still goes on
  the MIRROR (below), not on the fixture: the fixture proves the mechanism, the mirror shows what the
  owner will see — on 2026-09-13 the mirror surfaced a stale-value reading the fixture cannot produce. **Read the
  in-page detector's count before quoting it** (2026-09-18, Centri di Costo: 71 and 110 findings, the CLI on the same
  files 0): every Cashflow tab stays mounted and hidden (`forceMount`), so ~36 hits per scan were Tracciamento's; the
  9–11px «undersized text» is the enumerated ramp; the shell, the sidebar and the overlay's own yellow (`dark-glow
  #ffba00` on a second injection) are in there too. Count what belongs to the surface, say the rest is not its. **A probe never opens a control that SPENDS** (2026-09-20): «Analizza con AI» starts its analysis on open, and an evidence pass told to «open and press Escape» made five real Anthropic calls. Read what a control does before scripting a click on it; on Rendimenti that dialog is opened once, to check the abort, or not at all. **The session's background tasks die with it**: a restart of the Claude Code session, or its memory watchdog (on the
  on both of the owner's machines, even with memory free and even mid-suite), kills the emulators and the dev
  server alike, and an emulator killed that way exports nothing. The safe default for the owner's tour: the emulators and
  the dev server run in the OWNER's terminals, which the watchdog does not touch; the agent re-seeds the mirror, checks
  the ports and reports the URLs, and does not restart a killed process on its own. When the owner asks the agent to
  start them, say they hang on the session and check the ports before every hand-over; on Windows start each one DETACHED —
  `Start-Process cmd.exe "/c npm run <script> > <scratchpad>\<name>.log 2>&1" -WindowStyle Hidden` — which is neither a
  session task the watchdog reaps nor subject to the tools' 10-minute cap; run the full suite the same way and follow its
  log with a monitor; keep only what the step needs up (no `perf:serve` beside the suite); at the end export the
  emulators through the hub and stop every process by PID (doc/guide/e2e-emulatori.md § Emulator Exercise Scripts).
- **Throwaway fixtures** follow the existing seed pattern (`scripts/seedEmulator.ts`,
  `scripts/seedAnalisiE2E.mts`, `scripts/seedPensionE2E.mts`, `scripts/seedCoastFireE2E.mts`) or
  live as a throwaway `scripts/*.tmp.mts` inside the repo (untracked, deleted in phase G) — never in
  the session scratchpad, where `firebase-admin` does not resolve. `.mts`, never `.ts`: a `.ts` script
  is CJS under tsx and has no top-level await (doc/guide/e2e-emulatori.md § Emulator Exercise Scripts).
- **The authenticated browser already exists.** The Playwright projects park an authenticated
  `storageState` per fixture account (`e2e/.auth/{user,analisi,degraded}.json`, minted by the three
  `auth*.setup.ts` projects), so a script does not have to reproduce the login:
  `npx playwright test --project=<desktop|mobile|analisi|analisi-mobile|degraded>`. A throwaway spec
  must match that project's `testMatch` to be collected, and must be deleted at the end.
- **Automated suites are yours to run, always**: `npx tsc --noEmit`, `TZ=Europe/Rome npx vitest run`
  and `npx playwright test`.
- **Assert on data, not on pixels.** Read back from the Firestore emulator —
  `curl -H "Authorization: Bearer owner" "http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents/<collection>"`;
  without that header the call is silently filtered to an empty result, which looks exactly like
  "there are no documents" — or from the API route's own response, or from the emulator UI on
  `http://127.0.0.1:4000`. Arithmetic belongs to Vitest; the browser is for what only a browser
  knows (doc/guide/e2e-emulatori.md § Browser-Driven E2E (Playwright)).
- **Prove the check can fail.** Break the thing under test on purpose once and watch the assertion
  go red. A green check that has never been seen red is indistinguishable from one asserting
  nothing. **When it stays green, the sentence that motivated the test was wrong, not the test**
  (2026-09-07: «the picker overflows a 360 phone» — it did not): rewrite the claim everywhere it was
  written, keep the test as a regression guard, and say in its header which of the two it is.
- **Phase E here is the delegation boundary**: `assertCanAccessAccount`, `firestore.rules`,
  `REGISTRATION_WHITELIST`. The positive/negative pair is the owner's document against another
  account's document — same collection, same shape.
- **Phase G**: prefer deleting the few documents you created (`curl -X DELETE` with the same
  `Bearer owner` header) over wiping `.emulator-data/`, which throws away the shared seed. A
  document with side effects — a transaction or trade, whose deletion re-runs the replay — is
  deleted BY THE APP instead: a REST delete skips the replay (doc/guide/e2e-emulatori.md § Browser-Driven E2E (Playwright)).

### Where things are recorded

- **Branches and PRs** follow § 1, including when a task spans sessions.
- **A spec is retired by a session of its own** (since 2026-09-28: the fourteen PERF specs, then the nine MOB ones —
  their history in README.md § Documentation): the code is read against the
  spec, every divergence gets a verdict, the lessons go to the relevant guide, code comment or coordinator handoff,
  then the spec and every pointer to it go. **The LAST spec of a series retires its whole folder** (`doc/perf/` on
  2026-10-08, `doc/mobile/` on 2026-10-17): before the delete, each operative piece of the index goes to ONE home — a rule
  to doc/guide/convenzioni.md or the guide, a measure table to a guide, a live artefact (a budget file) moved with `git mv` and never
  deleted —, every numbered decision cited in code, tests and guides is rewritten as its rule and date (a number outlives
  the document that numbered it), and the series' history goes to README.md § Documentation. A text-only defect found there is fixed in the retirement with `tsc`, lint
  and Vitest, no Playwright; a runtime one only on the owner's call, with the area suite and the full Playwright; a
  deferral nobody wrote goes where its theme lives (a guide's blind spots, the speed manual); a tour done in the
  implementation session is recorded by the dossier's index. **`Draft Release Temp.md` never says a spec was retired**
  (owner, 2026-10-08): its § Documentation line names what the guides now say, surface by surface. **The draft carries
  user-visible changes only** (owner, 2026-10-10): a developer tool — a census, a budget, a seed, a script — gets no
  row, not even a «dev» one; its home is the guide and `doc/cronologia.md`.
- **Closing a session.** Check the diff, report tests and gaps, and leave the [handoff](doc/handoff-template.md).
  Temporary `SESSION_NOTES.md` is optional and untracked. When findings need preserving, check **Cosa** (change),
  **Perché** (reason), **Nota** (dated observations or measurements) and **Dove va a fine sessione** (destination).
  If using notes, end with that block. Transfer findings to the relevant documents, flag pending transfers in
  the handoff and remove your temporary notes before committing.
  Update affected guides and the changelog for shipped work. Only user-visible changes belong in
  `Draft Release Temp.md`. The coordinator records durable decisions and significant status changes.
- **The draft ACCUMULATES until a release is tagged**: a session PREPENDS its entries to the
  existing sections and never rewrites the file from scratch — on 2026-09-11 a session replaced 534 lines with 5
  and 308 commits of draft had to be recovered from git two days later. **The owner DELETES the file when cutting
  the tag** (2026-09-26, `v10.0.0 — Kalendae`): its body has become the release; `git log -1 --format=%ad <last tag>`
  says when. A file that is missing is therefore never a loss — the first session after a tag recreates it from
  this template, and every later one prepends: a `# Draft release notes` title, a quote line («Accumulates until
  the next tag (WORKFLOW.md § Where things are recorded). Grouped by area; one entry per surface, rewritten to its
  final state.»), then the four sections `## ✨ New Features`, `## 🐛 Bug Fixes`, `## 🔧 Improvements`,
  `## 📚 Documentation`, one blank line between the entries of different areas. **The draft carries no private
  data** (owner, 2026-09-20): it becomes public release notes, so an example sentence takes round invented figures and
  generic names («Conto corrente», «un ETF») — never an amount, an instrument, a bank or a family detail of the real
  account, which the mirror makes easy to paste. That day 33 entries had to be rewritten.
- **Impeccable critiques are committed** (since 2026-09-12): `.impeccable/critique/*.md` is tracked,
  so the snapshot `polish` reads as its backlog is the same on every machine. A critique is
  committed in the session that produces it; one that describes a surface since rebuilt is
  deleted, not kept as history (the eleven pre-«Verdict over Tiles» ones were removed that day). **A critique is written
  on the fixture, never on the mirror** (2026-10-15): the sixteen written «live sul mirror» printed the real account's
  figures and accounts in a public repo and were redacted — amounts «x.xxx €», the account «Banca X», a family surname replaced by an invented name in the fixtures that
  had copied it. The same rule as for the draft above: nothing of the real account in a tracked file — nor the owner's
  machines by model or name: «the reference machine» and «the other» (2026-10-15).
  `.impeccable/hook.cache.json` stays local (`.git/info/exclude`). **A snapshot closes only through
  `polish`, never by fixing the code** (2026-09-13): `critique-storage latest` judges it current from the
  fingerprint of the ONE target file (`page.tsx`, a 32-line wrapper), so corrections made in the
  components leave it open — the polish pass verifies each Priority Issue against the code and runs
  `critique-storage close`, which stamps `closed: true` in the tracked file. Once the target file has changed,
  `critique-storage latest` exits 2 with NO output (a JSON parser on its pipe dies on an empty stdin, 2026-09-18): keep
  the snapshot's FILE NAME from the `write` step and hand it to `close` directly — the bare name
  (`2026-09-20T09-25-18Z__app-dashboard-history-page-tsx.md`): the absolute path `write` prints, and the
  repo-relative one, both exit 2 with no output (2026-09-20). **`close` takes TWO arguments**, the resolved target AND
  that file name (`close <target> <snapshot-file>`); with the file alone it prints its usage and exits 1 (2026-09-21).
  **`close` itself can answer exit 2 and still stamp the file**
  (2026-09-20, Rendimenti: the target had changed, so `latest` had already closed the backlog): read `closed: true` in the
  snapshot, not the exit code. **A snapshot's `target_path` and
  `target_fingerprint` are those of the machine that wrote it** (2026-09-14): `latest` accepts only the local
  absolute path and the local bytes (a Windows checkout is CRLF under `* text=auto`, so its fingerprint never
  matches a macOS checkout's), while `trend` and `signals` match by slug. On 2026-09-14 the four snapshots written on Windows
  were rewritten to the macOS path and LF fingerprint. The owner works from two machines with different line endings, so
  close a snapshot on the machine that wrote it. **Impeccable runs on the Windows machine since 2026-10-17** (owner): every
  command that writes or closes a snapshot — `critique`, `polish`, `critique-storage` — runs there, so a snapshot's path and
  CRLF fingerprint always match the checkout that reads them. Every snapshot was deleted that day (the owner, closing the mobile-composition series), so the history
  starts on Windows; the Mac-stamped snapshots before it are in `git log`.
- **Do not duplicate project conventions here.** Code and comment conventions live in
  `DEVELOPMENT_GUIDELINES.md` and `COMMENTS.md`, repo-wide patterns and traps in `doc/guide/convenzioni.md`, the
  per-area rules in `doc/guide/<tema>.md`, the aesthetic in `DESIGN.md`, environment and emulators
  in `SETUP.md`. This file holds only the portable standard and its local translation.
