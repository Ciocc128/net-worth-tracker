#!/usr/bin/env bash
set -euo pipefail

# The emulator is shared only by these suites, one after the other; ordinary unit tests skip them.
ren11_artifact=$(mktemp)
trap 'rm -f "$ren11_artifact"' EXIT
export REN11_CACHE_ARTIFACT="$ren11_artifact"
TZ=Europe/Rome npx vitest run __tests__/ren11Emulator.test.ts
TZ=UTC npx vitest run __tests__/ren11Emulator.test.ts
TZ=Europe/Rome REN11_CACHE_STAGE=write npx vitest run __tests__/ren11CacheEmulator.test.ts
TZ=UTC REN11_CACHE_STAGE=read npx vitest run __tests__/ren11CacheEmulator.test.ts
TZ=America/New_York REN11_CACHE_STAGE=last-read npx vitest run __tests__/ren11CacheEmulator.test.ts

# REN12a: a corrected, moved or deleted expense, and the writes that land inside a read (A1–A4d, A7–A7c).
TZ=Europe/Rome npx vitest run __tests__/ren12aEmulator.test.ts
TZ=UTC npx vitest run __tests__/ren12aEmulator.test.ts

# REN15a: closed months by day and account, conditional batches, the largest document that fits.
TZ=Europe/Rome npx vitest run __tests__/ren15aEmulator.test.ts
TZ=UTC npx vitest run __tests__/ren15aEmulator.test.ts

# REN15b, writer: the photo and its copy at one instant, a trade that lands meanwhile, the largest copy that fits.
TZ=Europe/Rome npx vitest run __tests__/ren15bEmulator.test.ts
TZ=UTC npx vitest run __tests__/ren15bEmulator.test.ts

# REN15b, reader: the pair read back, a row that changed month, a new snapshot between two calls.
TZ=Europe/Rome npx vitest run __tests__/ren15bReaderEmulator.test.ts
TZ=UTC npx vitest run __tests__/ren15bReaderEmulator.test.ts

# REN1, stage 2: a payment linked to an income typed by hand, against the payment itself and against another answer.
TZ=Europe/Rome npx vitest run __tests__/ren1Emulator.test.ts
TZ=UTC npx vitest run __tests__/ren1Emulator.test.ts
