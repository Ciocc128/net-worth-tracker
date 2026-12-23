#!/usr/bin/env bash
set -euo pipefail

# The emulator is shared only by these three cache stages; ordinary unit tests skip them.
ren11_artifact=$(mktemp)
trap 'rm -f "$ren11_artifact"' EXIT
export REN11_CACHE_ARTIFACT="$ren11_artifact"
TZ=Europe/Rome npx vitest run __tests__/ren11Emulator.test.ts
TZ=UTC npx vitest run __tests__/ren11Emulator.test.ts
TZ=Europe/Rome REN11_CACHE_STAGE=write npx vitest run __tests__/ren11CacheEmulator.test.ts
TZ=UTC REN11_CACHE_STAGE=read npx vitest run __tests__/ren11CacheEmulator.test.ts
TZ=America/New_York REN11_CACHE_STAGE=last-read npx vitest run __tests__/ren11CacheEmulator.test.ts
