/** The trial of `snapshot-capture:check` cleans up only when nothing can write any more (finding 3 of the review of PR #412). */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { waitForAll } from '../scripts/lib/waitForAll';

it('an error comes out only after the other operation has finished writing', async () => {
  const log: string[] = [];
  let release!: () => void;
  const snapshot = new Promise<void>((resolve) => (release = resolve)).then(() => void log.push('snapshot written'));
  const trade = Promise.reject(new Error('trade'));
  const trial = waitForAll([snapshot, trade]).catch((error: Error) => log.push(`clean-up after ${error.message}`));
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(log).toEqual([]);
  release();
  await trial;
  expect(log).toEqual(['snapshot written', 'clean-up after trade']);
});

it('the results keep their order', async () => {
  expect(await waitForAll([Promise.resolve(1), Promise.resolve('b')])).toEqual([1, 'b']);
});

it('the trial never races its operations with Promise.all', () => {
  expect(readFileSync('scripts/checkSnapshotCapture.mts', 'utf8')).not.toContain('Promise.all(');
});
