/**
 * The pure half of `npm run mac:round` (scripts/macRound.mts): the outcome of each measure, the
 * lines of a log worth repeating, the summary the owner pastes and the exit code.
 */

export const MAC_ROUND_STEPS = ['perf:build', 'perf:budget', 'mobile:census', 'mobile:budget'] as const;
export type MacRoundStep = (typeof MAC_ROUND_STEPS)[number];

export type StepOutcome = 'verde' | 'rosso' | 'avviso' | 'non eseguito';

export interface StepResult {
  step: MacRoundStep;
  outcome: StepOutcome;
  /** Why it was not run, or what the warning is about. */
  reason?: string;
  /** The log lines that explain a red or a warning. */
  details?: string[];
  /** A step left out by the calendar is expected: it does not fail the round. */
  expected?: boolean;
}

export interface RoundContext {
  sha: string;
  branch: string;
  /** Uncommitted changes: the measure is of the working tree, not of `sha`. */
  dirty: boolean;
  date: string;
}

export const MAX_DETAIL_LINES = 15;

function capped(lines: string[]): string[] {
  if (lines.length <= MAX_DETAIL_LINES) return lines;
  return [...lines.slice(0, MAX_DETAIL_LINES), `… altre ${lines.length - MAX_DETAIL_LINES} righe nel log`];
}

/** The consecutive indented lines that follow the first line starting with `header`. */
function blockAfter(log: string, header: string): string[] {
  const lines = log.split('\n');
  const start = lines.findIndex((line) => line.startsWith(header));
  if (start === -1) return [];
  const block: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!/^\s+[-·]\s/.test(line)) break;
    block.push(line.trim().replace(/^[-·]\s+/, ''));
  }
  return block;
}

function lastLines(log: string): string[] {
  return log
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '')
    .slice(-MAX_DETAIL_LINES);
}

/**
 * What a failed step says about itself: the violation list of the two budgets, the surfaces the
 * census could not measure. Anything else (a crash, a build error) is the tail of the log.
 */
export function redDetails(step: MacRoundStep, log: string): string[] {
  let found: string[] = [];
  if (step === 'perf:budget') found = blockAfter(log, '[perf:budget] ROSSO:');
  if (step === 'mobile:budget') found = blockAfter(log, '[mobile:budget] ROSSO:');
  if (step === 'mobile:census') {
    found = log.split('\n').filter((line) => /\s(MISSING|UNSETTLED)\s*$/.test(line) || line.startsWith('[mobile:census] ROSSO'));
  }
  return found.length ? capped(found) : lastLines(log);
}

/** The outcome of a step that ran, from its exit code and its log. */
export function judgeStep(step: MacRoundStep, exitCode: number | null, log: string): StepResult {
  if (exitCode !== 0) return { step, outcome: 'rosso', details: redDetails(step, log) };
  if (step === 'mobile:budget') {
    const informational = blockAfter(log, 'Informative');
    if (informational.length) {
      return { step, outcome: 'avviso', reason: 'voci informative oltre il budget', details: capped(informational) };
    }
  }
  return { step, outcome: 'verde' };
}

export function notRun(step: MacRoundStep, reason: string, expected = false): StepResult {
  return { step, outcome: 'non eseguito', reason, expected };
}

/** 1 on any red, or on a step that should have run and did not. */
export function roundExitCode(results: readonly StepResult[]): number {
  return results.some((r) => r.outcome === 'rosso' || (r.outcome === 'non eseguito' && !r.expected)) ? 1 : 0;
}

/** A pasted summary carries no local path (the home folder names the machine's user). */
export function hideLocalPaths(text: string, repoDir: string, homeDir: string): string {
  return text.split(repoDir).join('.').split(homeDir).join('~');
}

export function formatSummary(context: RoundContext, results: readonly StepResult[], notes: readonly string[] = []): string {
  const lines = [
    `## Giro Mac · ${context.date}`,
    `Commit ${context.sha} (${context.branch})${context.dirty ? ' · con modifiche non committate' : ''}`,
    '',
  ];
  for (const r of results) {
    lines.push(`- ${r.step}: **${r.outcome}**${r.reason ? ` (${r.reason})` : ''}`);
    for (const detail of r.details ?? []) lines.push(`    ${detail}`);
  }
  for (const note of notes) lines.push('', `Avviso: ${note}`);
  lines.push('', 'Il giudizio visivo resta a te. Log completi in `.mac-round/`.');
  return lines.join('\n');
}
