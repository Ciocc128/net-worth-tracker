# AGENTS.md — Net Worth Tracker

The entry point for **any** coding agent on this repo. It is short on purpose: it says what the repo is, how to build
and test it, the two rules every agent obeys, and where the rest lives. Detail is linked, never copied here.

**Net Worth Tracker** is a Next.js app for Italian investors: net worth, assets, cashflow, dividends, returns,
allocation and long-term planning (FIRE, Monte Carlo, payslips) on Firebase. This repo is the fork
`Ciocc128/net-worth-tracker` of `GiuseppeDM98/net-worth-tracker` (upstream). **`main` deploys to production on Vercel.**

> **Language**: code, identifiers and comments use English. Keep each document’s language. UI text and the
> conversation with the owner are in Italian (WORKFLOW.md § 1). Page names stay Italian: Panoramica, Patrimonio,
> Cashflow, Analisi, Rendimenti, Allocazione, Storico, Previdenza, FIRE, Buste paga, Impostazioni.

## 1. Two rules every agent obeys

- **D-EXP-06 — A decision exists only if it is written down.** A decision is valid only if it is written in
  `doc/decisions.md` or in a dossier indexed by `doc/decisions.md`, with its ID. It holds for every agent and every
  provider: a chat, a thread, an agent's memory or a Todoist comment is not a decision.
  At every handoff, the register and indexed dossiers override agent memory for decisions. Check Git for code,
  GitHub for PRs and Todoist for tasks. Read STATUS and the latest handoff for context. If authoritative sources
  conflict, flag the discrepancy and pause the affected work until it is resolved (D-WF-11).
- **D-EXP-07 — No agent pushes to `main`.** `main` goes to production on Vercel. On the Mac, use a dedicated
  worktree and keep the main checkout read-only. Open drafts on the fork per WORKFLOW.md § 1. Only the owner merges.
  No force-push or history rewrite. Follow WORKFLOW.md § 1 for approvals regardless of local tooling.

Session rules (branch per task, when to commit, answering in Italian, sketches before UI choices, regression test
for every review fix, the guided verification) are in **WORKFLOW.md**. Read it before starting.

## 2. Where things live

| File | Owns |
| --- | --- |
| `doc/STATUS.md` | What the project is doing now: active epics, work in progress, Mac rounds owed, next steps |
| `doc/decisions.md` | The register of decisions: one row per dossier series, the D-EXP decisions, open points |
| `doc/specs/README.md` | Spec → dossier and section (AFU, ATE, tasks), with state |
| `doc/handoff-template.md` | The handoff block an agent leaves when it stops |
| `doc/workflow-classificazione.md` | How a task is classified (piccolo, normale, diffuso, critico) and who does spec, code and review (D-WF-13…24) |
| `doc/roles/` · `doc/experiment-log.md` | Claude + Codex experiment only (D-EXP-04, D-EXP-09): coordinator, worker, reviewer; the experiment diary |
| `doc/indice.md` | What each feature is and where it lives; architecture, Key Files, cross-cutting Known Issues |
| `doc/cronologia.md` | What shipped and when, newest first |
| `doc/guide/convenzioni.md` | **Every repo-wide rule**: conventions, data/state, UI patterns, testing, the stubs of the area guides. Read by section: its § 0 says which |
| `doc/guide/collaudo.md` | The guided verification with the owner, emulators, fixture accounts, browser probes |
| `doc/guide/<tema>.md` | One per page, tab or subsystem: its rules, its files, the suites to run, its blind spots |
| `doc/<feature>/README.md` | A feature's dossier: AFU, ATE (technical spec), tasks, **Decisioni**, open points |
| `DESIGN.md` | The aesthetic spec, rules cited by name. Hand-maintained: never regenerate it |
| `PRODUCT.md` · `README.md` | Product truth and users · what the user sees |
| `SETUP.md` | Env vars, Firebase, emulators, Playwright, production-build checks |
| `DEVELOPMENT_GUIDELINES.md` · `COMMENTS.md` | How to write code and comments here |

**Before changing an area**, open its guide (`doc/guide/<tema>.md`, the list is in `doc/indice.md` § Key Features) and,
for a planned feature, its dossier and spec (`doc/specs/README.md`). **Guides are long: read them by section**
(D-WF-33). List the headings (`grep -n "^#" <file>`), then read the scope line, § Files, the blind spots and the sections
your change touches; read more when the change crosses them. The backlog and the state of each task live on **Todoist**
(project «Net-Worth-Tracker»; sections Backlog → Spec pronta → In sviluppo → In review → Parcheggio).

## 3. Repository layout

```
app/                 App Router; protected pages under app/dashboard/*, API routes under app/api/*
components/          React components per area (assets/, cashflow/, allocation/, fire-simulations/, ui/ = primitives)
lib/services/        Service layer (Firestore client)        lib/utils/      Pure, tested functions (the logic)
lib/server/          Server-only (Admin SDK, crons, AI)      lib/hooks/      React hooks (React Query)
lib/constants/       Single sources: navigation, AI models…  types/          Shared TypeScript types
__tests__/           Vitest suites (one per pure module)     e2e/            Playwright specs (filename picks the project)
scripts/             Seeds, emulator, backup, perf, census   perf/           Bundle and first-screen budgets
doc/                 Dossiers, guides, status, decisions     data/           Archived datasets (Monte Carlo)
firestore.rules      Security rules (published BY HAND)      firestore.indexes.json
```

## 4. Commands

| Goal | Command |
| --- | --- |
| Install | `npm ci` (Node 24) |
| Type check | `npx tsc --noEmit` — before any PR, and again after writing the tests |
| Lint | `npx eslint app components lib types e2e scripts __tests__` (zero warnings; `npm run lint` also reads git-ignored folders) |
| Unit tests | `npx vitest run` · one file: `npx vitest run __tests__/<module>.test.ts` · also under `TZ=Europe/Rome` |
| Firestore rules | `npm run test:rules` (emulator; not part of `npm test`) |
| Dev on emulators | `npm run emulators` (Java ≥ 21) + `npm run emulators:seed` + `npm run dev` |
| E2E | `npm run test:e2e` with the emulators up; app on :3100 (SETUP.md → Step 7) |
| Bundle budget | `npm run perf:build` then `npm run perf:budget -- --dist=.next-perf` (doc/guide/velocita.md) |
| First screen (390) | `npm run mobile:census -- --email=census@example.com` then `npm run mobile:budget` (doc/guide/prima-schermata.md) |
| Mac round measures, in one go | `npm run mac:round` (the two rows above, emulators and server included; doc/guide/velocita.md) |
| Production build | `npm run build` |

**CI** (`.github/workflows/ci.yml`) runs `tsc`, eslint, Vitest and the rules suite on every PR. **Where each other
check runs** (WORKFLOW.md § 3): E2E on emulators with invented data can run in the cloud; production data, the mirror
(`mirror:seed`), `perf:budget`, `mobile:budget` and the visual judgement run on the owner's Mac. Every impl runs
`perf:build` + `perf:budget` before marking the PR ready unless explicitly waived (WORKFLOW.md § 1 rule 10). The traps of each command (stale
`node_modules`, generated `.next*` types, Windows Git Bash) are in `doc/guide/convenzioni.md` § Commands.

## 5. Essential conventions

The full set, with dates and where each rule is pinned, is `doc/guide/convenzioni.md` (by section, § 2 above). The ones broken most often:

- **Logic in pure, tested functions** (`lib/utils/*`), Firestore-coupled code thin; a new pure module gets
  `__tests__/<module>.test.ts`; every fix born from a review carries a test that fails without it (WORKFLOW rule 9).
- **Test figures are invented and round** (2500, 1120, 50). The owner's real figures never enter the repo: the fork is
  **public** (WORKFLOW rule 7). No secrets, tokens, uids or personal data in any tracked file.
- **Italian formatting** through the shared formatters: `1.234,50 €`, thousands always grouped (D-SM1), `+1,01%`
  (convenzioni § Italian Localization). Dates by the Italian clock: `lib/utils/dateHelpers.ts` (§ Firebase Dates and
  Timezone).
- **One source per rule**: the shared primitives and utils listed in `doc/indice.md` § Key Files (navigation, expense
  windows, formatters, recurrence, month-end projection). Never re-derive their logic in a component.
- **Firestore writes** go through `removeUndefinedDeep`; a write invalidates its readers' React Query keys
  (convenzioni § Firestore Writes, § React Query and Derived State). A rules change is published by hand: say so.
- **Layout**: the `desktop:` breakpoint and the tile grid; touch targets 44px; the tile, verdict and modal primitives
  (convenzioni § Tailwind Breakpoints, § Layout and Color Tokens, § Accessibility; DESIGN.md).
- **Heavy modules are lazy** (charts through `components/ui/charts/recharts.ts`, dialogs and tabs as chunks): a route
  that grows past its ceiling raises it with `raisedBy` in the same commit (doc/guide/velocita.md).
- **Comments say why**, in English (COMMENTS.md). Identifiers in English; Italian only in UI strings.

## 6. How work moves

1. A feature starts as a **dossier** `doc/<feature>/README.md` (AFU: Obiettivo · Perimetro · Casi d'uso · Regole di
   calcolo · Decisioni · Punti aperti · Criteri di accettazione), then its ATE and tasks; the index is
   `doc/specs/README.md`. Decisions get an ID in the dossier's series (see `doc/decisions.md`).
2. An **impl** takes ONE task of a spec, on its own branch, with tests, and opens a draft PR with owner approval. An ambiguous spec is a
   question for the owner, not a decision to take alone.
3. When it stops, the agent leaves a handoff (`doc/handoff-template.md`); only the coordinator updates `doc/STATUS.md`,
   for significant changes (D-WF-03). A shipped change adds its entry at the top of `doc/cronologia.md` and its line in the
   area guide.
4. **Before starting any task, read `doc/workflow-classificazione.md`**: it classifies the task (piccolo, normale,
   diffuso, critico) and says who writes the spec, the code and the review, and with which Claude model.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
