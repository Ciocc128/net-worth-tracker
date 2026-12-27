/**
 * The window's rows and the ones set aside in its months, shown as ONE answer (doc/impegni-da-pagare/README.md § 9.4).
 *
 * They are two reads, invalidated together and answered one at a time: an expense brought back to December leaves the
 * set-aside read before it reaches the window's, and for that instant it is in neither. So the last pair that stood
 * together stays on screen until both reads have finished. Pure; the hook is `useJudgedExpenses`.
 */

/** What a query says of itself: `busy` = a read in flight, paused or being retried. */
export interface ReadState<T> {
  data: T[] | undefined;
  busy: boolean;
  failed: boolean;
}

export interface JudgedPair<T> {
  /** The window it was read for: another window never shows it. */
  key: string;
  /** Undefined until the window has been read. */
  rows: T[] | undefined;
  /** Null = not known: the totals stand on `rows`, and nothing judges a month. */
  setAside: T[] | null;
}

export function nextJudgedPair<T>(held: JudgedPair<T> | null, key: string, window: ReadState<T>, aside: ReadState<T>): JudgedPair<T> {
  const rows = window.data;
  if (!rows) return { key, rows: undefined, setAside: null };
  // A failed reread leaves its old rows behind: they are not today's answer.
  if (window.failed || aside.failed) return { key, rows, setAside: null };
  const busy = window.busy || aside.busy;
  if (busy && held?.key === key && held.rows) return held;
  // Nothing held yet (a page just opened on its cache): two reads both in flight have not answered since they last stood
  // together; with only one in flight the other may already be newer.
  const together = window.busy === aside.busy;
  return { key, rows, setAside: together ? (aside.data ?? null) : null };
}

export function isSamePair<T>(a: JudgedPair<T> | null, b: JudgedPair<T>): boolean {
  return a !== null && a.key === b.key && a.rows === b.rows && a.setAside === b.setAside;
}
