/**
 * mac:round — the measuring part of the Mac round in one command (D-WF-35, WORKFLOW.md § 3):
 * perf:build, perf:budget, mobile:census, mobile:budget. It starts and stops the emulators and
 * perf:serve itself, keeps the full logs in .mac-round/ and prints a short summary.
 *
 *   npm ci && npm run mac:round            (macOS or Linux, Node 24, Java ≥ 21; no options)
 *
 * Three rules it never bends:
 *   - a port already taken stops the round before anything starts: the process on it is not ours,
 *     and measuring against it could mean measuring against another account's data;
 *   - only the processes started here are stopped, never «whatever listens on that port»;
 *   - the emulators start EMPTY, without the `--import`/`--export-on-exit` of `npm run emulators`:
 *     .emulator-data may hold the mirror of production, and the census fixture is all it needs.
 *
 * Exit 1 on a red, or on a measure that should have run and did not.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  MAC_ROUND_STEPS,
  formatSummary,
  hideLocalPaths,
  judgeStep,
  notRun,
  roundExitCode,
  type MacRoundStep,
  type StepResult,
} from '@/lib/utils/macRound';
import { isCensusDay, italianDay } from './mobileCensus.mjs';

const OUT = '.mac-round';
const CENSUS_RUN = '.mobile-census/last-run.json';
/** Emulator UI, Firestore, Auth (firebase.json) and perf:serve. */
const PORTS = [4000, 8080, 9099, 3200];
const READY_TIMEOUT_MS = 120_000;
/** The emulator CLI stops its own Java process on SIGINT: give it the time before forcing. */
const STOP_TIMEOUT_MS = 30_000;

interface Service {
  name: string;
  child: ChildProcess;
  log: string;
}

const services: Service[] = [];
const notes: string[] = [];
let current: ChildProcess | null = null;
let interrupted = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const logPath = (name: string) => join(OUT, `${name.replace(':', '-')}.log`);
const readLog = (path: string) => readFileSync(path, 'utf-8');

/** A child in its own process group, so that stopping it stops what it spawned and nothing else. */
function start(command: string, args: string[], log: string): ChildProcess {
  // After Ctrl-C the step being stopped returns a red: nothing further may start behind it.
  if (interrupted) throw new Error('interrotto');
  const fd = openSync(log, 'w');
  const child = spawn(command, args, { detached: true, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  // A command that cannot be spawned reports through `error`, with no exit code.
  child.on('error', (error) => writeFileSync(log, `${error.message}\n`, { flag: 'a' }));
  return child;
}

const hasExited = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null || child.pid === undefined;

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group is already gone.
  }
}

async function stop(child: ChildProcess): Promise<void> {
  if (hasExited(child)) return;
  signalGroup(child, 'SIGINT');
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (!hasExited(child) && Date.now() < deadline) await sleep(200);
  if (!hasExited(child)) signalGroup(child, 'SIGKILL');
}

async function stopServices(): Promise<void> {
  for (const service of services.splice(0).reverse()) await stop(service.child);
}

function isListening(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    const done = (value: boolean) => {
      socket.destroy();
      resolve(value);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(1000, () => done(false));
  });
}

/** Both loopbacks: a server bound to `localhost` may sit on either. */
async function isBusy(port: number): Promise<boolean> {
  return (await isListening(port, '127.0.0.1')) || (await isListening(port, '::1'));
}

async function busyPorts(): Promise<number[]> {
  const busy: number[] = [];
  for (const port of PORTS) if (await isBusy(port)) busy.push(port);
  return busy;
}

/** Starts a long-running service and waits until every port of it answers; null if it does not. */
async function startService(name: string, command: string, args: string[], ports: number[]): Promise<Service | null> {
  const log = logPath(name);
  const service = { name, child: start(command, args, log), log };
  services.push(service);
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline && !hasExited(service.child)) {
    const up = await Promise.all(ports.map(isBusy));
    if (up.every(Boolean)) return service;
    await sleep(500);
  }
  return null;
}

async function runStep(step: MacRoundStep, extra: string[] = []): Promise<StepResult> {
  console.log(`[mac:round] ${step}…`);
  const log = logPath(step);
  const child = start('npm', ['run', step, ...(extra.length ? ['--', ...extra] : [])], log);
  current = child;
  const exitCode = await new Promise<number | null>((resolve) => {
    child.once('exit', (code) => resolve(code));
    child.once('error', () => resolve(null));
  });
  current = null;
  return judgeStep(step, exitCode, readLog(log));
}

/** Whether the census of THIS round wrote its run: `mobile:budget` would read an older one. */
function writtenSince(path: string, since: number): boolean {
  try {
    return statSync(path).mtimeMs >= since;
  } catch {
    return false;
  }
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf-8' }).trim();

async function measure(results: StepResult[]): Promise<void> {
  const busy = await busyPorts();
  if (busy.length) {
    const reason = `porta ${busy.join(', ')} già occupata: chiudi il processo che la usa e rilancia`;
    for (const step of MAC_ROUND_STEPS) results.push(notRun(step, reason));
    return;
  }

  const build = await runStep('perf:build');
  results.push(build);
  if (build.outcome === 'rosso') {
    for (const step of MAC_ROUND_STEPS.slice(1)) results.push(notRun(step, 'la build è fallita'));
    return;
  }
  results.push(await runStep('perf:budget', ['--dist=.next-perf']));

  const today = italianDay();
  if (!isCensusDay(today)) {
    const reason = `oggi è il ${today.day}: il censimento vale dal 5 al ${today.lastDay - 1} del mese`;
    results.push(notRun('mobile:census', reason, true), notRun('mobile:budget', reason, true));
    return;
  }

  console.log('[mac:round] emulatori vuoti e perf:serve…');
  const emulators = await startService(
    'emulators',
    'firebase',
    ['emulators:start', '--project', 'demo-net-worth', '--only', 'auth,firestore'],
    [8080, 9099],
  );
  const server = emulators && (await startService('perf:serve', 'node', ['scripts/perfServe.mjs'], [3200]));
  if (!server) {
    const failed = services[services.length - 1];
    const reason = `${failed.name} non è partito: vedi ${failed.log}`;
    results.push(notRun('mobile:census', reason), notRun('mobile:budget', reason));
    return;
  }

  const startedAt = Date.now() - 1000;
  results.push(await runStep('mobile:census', ['--email=census@example.com']));
  results.push(
    writtenSince(CENSUS_RUN, startedAt)
      ? await runStep('mobile:budget')
      : notRun('mobile:budget', 'il censimento non ha scritto la sua corsa'),
  );
}

async function main(): Promise<void> {
  if (process.platform === 'win32') {
    console.error('[mac:round] solo macOS o Linux.');
    process.exit(1);
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  // Ctrl-C does not reach children in their own process group: pass it on, then leave.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    // `on`, not `once`: npm and tsx can deliver the same Ctrl-C twice, and an unhandled second
    // one would end this process before it has stopped its children.
    process.on(signal, () => {
      if (interrupted) return;
      interrupted = true;
      console.log('\n[mac:round] interrotto: chiudo i processi avviati…');
      void Promise.all([current ? stop(current) : null, stopServices()]).finally(() => process.exit(130));
    });
  }

  // Read before the build, which may rewrite next-env.d.ts and tsconfig.json.
  const context = {
    sha: git('rev-parse', '--short', 'HEAD'),
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
    date: new Date().toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' }),
  };
  if (!process.versions.node.startsWith('24.')) notes.push(`Node ${process.versions.node}, il repo chiede 24.x`);

  const results: StepResult[] = [];
  try {
    await measure(results);
  } finally {
    await stopServices();
  }
  // The signal handler owns the exit, and a half round has no summary.
  if (interrupted) return;

  const summary = hideLocalPaths(formatSummary(context, results, notes), process.cwd(), homedir());
  writeFileSync(join(OUT, 'summary.md'), `${summary}\n`);
  console.log(`\n${summary}`);
  process.exitCode = roundExitCode(results);
}

main().catch(async (error) => {
  if (interrupted) return;
  console.error(error);
  await stopServices();
  process.exit(1);
});
