/**
 * When a list was ASKED, which React Query does not say: `dataUpdatedAt` is when the answer arrived, and an answer
 * that left before a change can arrive after it. Rendimenti needs the first (doc/rendimenti-review/ren15b.md § 4.2
 * rule 7; Codex, PR 421, R1): the four lists of its closed months go through `datedRead`, whichever page reads them.
 */
import type { Query, QueryClient, QueryKey } from '@tanstack/react-query';

/** The instants of a page: one clock for each client, that only goes forward. */
interface PageClock {
  startedAt: number;
  last: number;
}
const clocks = new WeakMap<QueryClient, PageClock>();

/**
 * It starts after everything the client holds, which came from the disk: the device's clock may have been set back
 * since, and what is asked now is later all the same (Codex, PR 421, R3a).
 */
function clockOf(client: QueryClient): PageClock {
  const known = clocks.get(client);
  if (known) return known;
  const restored = client.getQueryCache().getAll().flatMap(({ state }) => {
    const instants = state.data as { asked?: unknown; since?: unknown } | null | undefined;
    return [state.dataUpdatedAt, instants?.asked, instants?.since].filter((value) => typeof value === 'number');
  });
  const startedAt = restored.reduce((latest, value) => Math.max(latest, value + STEP), Date.now());
  const clock = { startedAt, last: startedAt };
  clocks.set(client, clock);
  return clock;
}

const STEP = 0.001;

/**
 * Now, on the scale of `Date.now()`, and always after the one given before: two requests of one millisecond keep their
 * order, and so do two with the device's clock set back in between.
 */
export function pageInstant(client: QueryClient): number {
  const clock = clockOf(client);
  clock.last = Math.max(Date.now(), clock.last + STEP);
  return clock.last;
}

interface Reads {
  /** When the last request left, answered or not. */
  asked: number;
  /** The request whose answer the cache holds, once it holds `updates` of them: a cancelled one never gets there. */
  held?: { asked: number; updates: number };
}
const readsOf = new WeakMap<Query, Reads>();

const queryOf = (client: QueryClient, queryKey: QueryKey) => client.getQueryCache().find({ queryKey, exact: true });

/** A list's `queryFn` that remembers when it was asked. */
export function datedRead<T>(read: () => Promise<T>) {
  return async ({ client, queryKey }: { client: QueryClient; queryKey: QueryKey }): Promise<T> => {
    const query = queryOf(client, queryKey);
    const asked = pageInstant(client);
    if (query) readsOf.set(query, { ...readsOf.get(query), asked });
    const data = await read();
    const reads = query && readsOf.get(query);
    if (query && reads && asked > (reads.held?.asked ?? 0)) reads.held = { asked, updates: query.state.dataUpdateCount + 1 };
    return data;
  };
}

/** A list as the page sees it. `dataUpdatedAt` is the render's: with it a memoized answer is worked out again when the list changes. */
export interface ListState {
  queryKey: QueryKey;
  dataUpdatedAt: number;
}

/** Whether what the cache holds of a list, received at `dataUpdatedAt`, was asked at `since` or later. */
export function wasAskedSince(client: QueryClient, { queryKey, dataUpdatedAt }: ListState, since: number): boolean {
  const query = queryOf(client, queryKey);
  if (!query) return false;
  const held = readsOf.get(query)?.held;
  if (held) return held.asked >= since && query.state.dataUpdateCount >= held.updates;
  // Restored from the disk: read before this page started, so good only for an instant that is older too.
  return since < clockOf(client).startedAt && dataUpdatedAt >= since;
}

/** Whether a request of the list is out that left before `since`: its answer may hold what was there before. */
export function isOlderReadOut(client: QueryClient, queryKey: QueryKey, since: number): boolean {
  const query = queryOf(client, queryKey);
  if (!query || query.state.fetchStatus === 'idle') return false;
  return (readsOf.get(query)?.asked ?? 0) < since;
}
