# Documenti di rilascio — spec retirement, release draft, critiques

> **When to open this guide** — you are retiring a spec, writing in `Draft Release Temp.md`, or writing or closing an
> Impeccable critique. Not needed for any other task. Moved here from `WORKFLOW.md` § Where things are recorded on
> 2026-12-30, text unchanged (D-WF-33).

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
