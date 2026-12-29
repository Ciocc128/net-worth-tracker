/**
 * Since when the running month is the one last read (doc/rendimenti-review/ren15b.md § 4.2 rule 7).
 *
 * Every answer that names the running month is a witness, not only the day's reading: the metrics and the custom range
 * read it with their rows. All of them are asked and settled HERE, one log for each account, so that none is missed
 * and an answer that comes late, or from before a restart, is put in its place (Codex, PR 421, R3, R3a, R3b).
 */
import type { QueryClient } from '@tanstack/react-query';
import { pageInstant } from '@/lib/query/listReads';
import { queryKeys } from '@/lib/query/queryKeys';
import type { PerformanceReading } from '@/lib/services/performanceReadingClient';

/** A reading as the cache keeps it. */
export interface KnownReading extends PerformanceReading {
  /**
   * From when the lists of the closed months go with this running month (a `pageInstant`). Absent in a reading
   * persisted before 2026-12-29, and when the first question of a day failed: no list is known to be recent enough.
   */
  since?: number;
  /** The `pageInstant` this question left: the order of the readings, whichever answer arrives last. */
  asked?: number;
}

interface Log {
  /** The answer asked last, among those in. */
  last?: { captureKey: string; since: number | undefined; asked: number };
  /** The questions still out, by the instant they left. */
  out: Set<number>;
}
const logs = new WeakMap<QueryClient, Map<string, Log>>();

const readingQueries = (client: QueryClient, ownerId: string) => client.getQueryCache().findAll({ queryKey: queryKeys.expenses.fingerprint(ownerId) });

/** The readings of the account in the cache, one a day, the last ASKED first: yesterday's may answer after today's. */
export function knownReadings(client: QueryClient, ownerId: string): KnownReading[] {
  return readingQueries(client, ownerId)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .flatMap((query) => (query.state.data as KnownReading | undefined) ?? [])
    .sort((a, b) => (b.asked ?? 0) - (a.asked ?? 0));
}

function logOf(client: QueryClient, ownerId: string): Log {
  const ofClient = logs.get(client) ?? new Map<string, Log>();
  logs.set(client, ofClient);
  const known = ofClient.get(ownerId);
  if (known) return known;
  // The first question of this page: it continues what was restored from the disk.
  const restored = knownReadings(client, ownerId)[0];
  const log: Log = { out: new Set() };
  if (restored?.capture) log.last = { captureKey: restored.capture.captureKey, since: restored.since, asked: restored.asked ?? 0 };
  ofClient.set(ownerId, log);
  return log;
}

/**
 * Ask something that names the running month, and put its answer in order.
 *
 * The answer inherits the `since` of the last one while the running month is the same. Not with another question still
 * out, which may be the one that saw it change and come back: the lists are read once more. A late answer that names
 * another running month says the same of the past, so the lists read until now are not to be trusted.
 */
export async function askRunningMonth<T>(
  client: QueryClient,
  ownerId: string,
  ask: () => Promise<T>,
  readingOf: (answer: T) => PerformanceReading,
): Promise<{ answer: T; known: KnownReading }> {
  const log = logOf(client, ownerId);
  const asked = pageInstant(client);
  log.out.add(asked);
  let answer: T;
  try {
    answer = await ask();
  } finally {
    log.out.delete(asked);
  }
  const { fingerprint, capture } = readingOf(answer);
  const { last } = log;
  const isSame = last?.captureKey === capture.captureKey;
  let since = asked;
  if (last && last.asked > asked) {
    since = isSame ? Math.max(last.since ?? 0, asked) : pageInstant(client);
    if (!isSame) distrustUntil(client, ownerId, last, since);
  } else {
    if (isSame && log.out.size === 0) since = last?.since ?? asked;
    log.last = { captureKey: capture.captureKey, since, asked };
  }
  return { answer, known: { fingerprint, capture, since, asked } };
}

/** The last answer goes with lists asked from `since` on: in the log, and in the cache, which the page and the disk read. */
function distrustUntil(client: QueryClient, ownerId: string, last: NonNullable<Log['last']>, since: number) {
  last.since = since;
  for (const { queryKey, state } of readingQueries(client, ownerId)) {
    const data = state.data as KnownReading | undefined;
    if (data?.asked === last.asked) client.setQueryData<KnownReading>(queryKey, { ...data, since }, { updatedAt: state.dataUpdatedAt });
  }
}
