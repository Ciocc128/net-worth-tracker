/**
 * D-REN72 (doc/rendimenti-review/ren15a.md § 4.2): a browser write of an expense stamps `updatedAt` with the server's time, so
 * a change made offline and sent days later is still a recent one. The behaviour is proved on the emulator
 * (`ren15aEmulator.test.ts`); this keeps a new writer from going back to the device's clock.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The browser services that write expense rows, with the stamps that belong to something else (an asset, a category in memory). */
const WRITERS: Record<string, number> = {
  'lib/services/expenseService.ts': 0,
  'lib/services/expenseImportService.ts': 1,
  'lib/services/debtRepaymentService.ts': 1,
  'lib/services/loanMigration.ts': 1,
  'lib/services/dummySnapshotGenerator.ts': 1,
};

describe('the time of a change', () => {
  it.each(Object.entries(WRITERS))('%s never stamps a row with the device\'s clock', (file, others) => {
    const source = readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    expect(source.match(/updatedAt: (?:new Date\(\)|now\b|Timestamp\.now\(\))/g) ?? []).toHaveLength(others);
    expect(source).toContain('updatedAt: serverTimestamp()');
  });
});
