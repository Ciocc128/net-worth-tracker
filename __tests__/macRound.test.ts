import { describe, it, expect } from 'vitest';
import {
  MAX_DETAIL_LINES,
  formatSummary,
  hideLocalPaths,
  judgeStep,
  notRun,
  redDetails,
  roundExitCode,
} from '@/lib/utils/macRound';
import { isCensusDay } from '../scripts/mobileCensus.mjs';

const PERF_RED = `route | chunk
/dashboard | 3 | ROSSO

[perf:budget] ROSSO:
  - /dashboard: 710 KB gz oltre il tetto di 700 KB
  - /login: 410 KB gz oltre il tetto di 400 KB
  Una route che cresce per una funzione nuova ALZA il suo tetto
`;

describe('judgeStep', () => {
  it('is green on exit 0', () => {
    expect(judgeStep('perf:budget', 0, '[perf:budget] verde').outcome).toBe('verde');
  });

  it('lists only the violations of a red budget, without the advice that follows', () => {
    const result = judgeStep('perf:budget', 1, PERF_RED);

    expect(result.outcome).toBe('rosso');
    expect(result.details).toEqual([
      '/dashboard: 710 KB gz oltre il tetto di 700 KB',
      '/login: 410 KB gz oltre il tetto di 400 KB',
    ]);
  });

  it('warns on a green mobile budget that printed informational breaches', () => {
    const log = '\nInformative (stampate, non vincolanti):\n  · panoramica@768: cifre 7 oltre 5\n\n[mobile:budget] verde';
    const result = judgeStep('mobile:budget', 0, log);

    expect(result.outcome).toBe('avviso');
    expect(result.details).toEqual(['panoramica@768: cifre 7 oltre 5']);
  });
});

describe('redDetails', () => {
  it('names the surfaces the census could not measure', () => {
    const log = '[390] panoramica             screens=2\n[390] storico                MISSING\n[768] fire-calcolatore       UNSETTLED\n';

    expect(redDetails('mobile:census', log)).toEqual([
      '[390] storico                MISSING',
      '[768] fire-calcolatore       UNSETTLED',
    ]);
  });

  it('falls back to the tail of the log, capped', () => {
    const log = Array.from({ length: 40 }, (_, i) => `riga ${i + 1}`).join('\n');
    const details = redDetails('perf:build', log);

    // The last 15 of 40 lines are 26…40.
    expect(details).toHaveLength(MAX_DETAIL_LINES);
    expect(details[0]).toBe('riga 26');
    expect(details.at(-1)).toBe('riga 40');
  });
});

describe('roundExitCode', () => {
  it('passes a round whose only missing measures are left out by the calendar', () => {
    const results = [judgeStep('perf:build', 0, ''), notRun('mobile:census', 'oggi è il 3', true)];

    expect(roundExitCode(results)).toBe(0);
  });

  it('fails a round with a measure that should have run', () => {
    expect(roundExitCode([notRun('perf:build', 'porta 8080 già occupata')])).toBe(1);
  });

  it('fails a round with a red', () => {
    expect(roundExitCode([judgeStep('perf:budget', 1, PERF_RED)])).toBe(1);
  });
});

describe('isCensusDay', () => {
  it('runs from the 5th to the second-to-last day of the month', () => {
    expect([4, 5, 30, 31].map((day) => isCensusDay({ day, lastDay: 31 }))).toEqual([false, true, true, false]);
  });
});

describe('the pasted summary', () => {
  it('states the commit, the dirty tree and one line per measure', () => {
    const summary = formatSummary(
      { sha: 'abc1234', branch: 'feat/x', dirty: true, date: '05/01/27, 10:00' },
      [judgeStep('perf:build', 0, ''), notRun('mobile:census', 'oggi è il 3', true)],
    );

    expect(summary).toContain('Commit abc1234 (feat/x) · con modifiche non committate');
    expect(summary).toContain('- perf:build: **verde**');
    expect(summary).toContain('- mobile:census: **non eseguito** (oggi è il 3)');
  });

  it('carries no local path', () => {
    const text = '/Users/nome/repo/app/page.tsx e /Users/nome/.nvm/node';

    expect(hideLocalPaths(text, '/Users/nome/repo', '/Users/nome')).toBe('./app/page.tsx e ~/.nvm/node');
  });
});
