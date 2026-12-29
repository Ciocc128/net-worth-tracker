/**
 * An in-memory Admin SDK (`adminDb` + `adminAuth`) for route tests that must read what Firestore
 * would hold after a call, and for the authorization table, which must see every document path a
 * handler touched.
 *
 * Documents live in one Map keyed `collection/id` (a sub-collection is `a/b/c/d`). Queries support
 * `where` with `==`, `!=`, `<`, `<=`, `>`, `>=`, `in`, `array-contains`, then `orderBy`/`startAfter`/`limit`
 * (ordered since 2026-11-23: the expense totals read the oldest and newest row), and `count()` / `aggregate({ count, sum })`. `batch()` applies to the
 * same Map; `runTransaction` too, at its commit, and it runs again when a document or a query it read has changed. Every path read is pushed to `reads`, every path written to `writes`.
 *
 * Tokens: `adminAuth.verifyIdToken('token:<uid>')` decodes to `{ uid }`; anything else throws, as
 * an invalid token does.
 *
 * Use it from a `vi.mock` factory, which can import (the module registry gives the test file the
 * same instance):
 *
 *   vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
 *   import { fake } from './helpers/adminFake';
 *
 * A document has an `updateTime`, and a batch checks its conditions (`create`, `lastUpdateTime`, `exists`)
 * before it writes anything, failing with Firestore's codes (REN15a).
 *
 * It does not evaluate Firestore's reads-before-writes rule in transactions, nor security rules.
 */

import { FieldValue, Timestamp } from 'firebase-admin/firestore';

type Data = Record<string, unknown>;

const docs = new Map<string, Data>();
const reads: string[] = [];
const writes: string[] = [];
let nextId = 0;

// Every write stores a new object: a different object is a different version, also when a test wrote it.
const versions = new Map<string, { data: Data; updateTime: Timestamp }>();
let clock = 0;
function updateTimeOf(path: string): Timestamp | undefined {
  const data = docs.get(path);
  if (!data) return undefined;
  const seen = versions.get(path);
  if (seen?.data === data) return seen.updateTime;
  const updateTime = new Timestamp(1_000_000 + ++clock, 0);
  versions.set(path, { data, updateTime });
  return updateTime;
}

// Creation times, kept while a document exists, and the time of a read: the test's clock, a microsecond later each time.
const creations = new Map<string, Timestamp>();
let micros = 0;
const serverTime = () => new Timestamp(Math.floor(Date.now() / 1000), (Date.now() % 1000) * 1_000_000 + (++micros % 1000) * 1000);
function createTimeOf(path: string): Timestamp | undefined {
  if (!docs.has(path)) return void creations.delete(path);
  if (!creations.has(path)) creations.set(path, serverTime());
  return creations.get(path);
}

type Precondition = { lastUpdateTime?: Timestamp; exists?: boolean };
/** Throws what Firestore answers when a write's condition does not hold. */
function check(path: string, condition: Precondition) {
  const fail = (code: number, name: string) => {
    throw Object.assign(new Error(`${code} ${name}: ${path}`), { code });
  };
  const exists = docs.has(path);
  if (condition.exists === false && exists) fail(6, 'ALREADY_EXISTS');
  if (condition.exists === true && !exists) fail(5, 'NOT_FOUND');
  if (condition.lastUpdateTime && !(updateTimeOf(path)?.isEqual(condition.lastUpdateTime) ?? false)) fail(9, 'FAILED_PRECONDITION');
}

function comparable(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return value;
}

/** What Firestore stores for a written value: a `Date` comes back as a `Timestamp`. */
function stored(value: unknown): unknown {
  if (value instanceof Date) return Timestamp.fromDate(value);
  if (Array.isArray(value)) return value.map(stored);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, stored(inner)]));
  }
  return value;
}

function applyPatch(current: Data | undefined, patch: Data): Data {
  const next: Data = { ...(current ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    // `update` takes a dotted path to reach a nested field, as Firestore does.
    const path = key.split('.');
    let holder: Data = next;
    for (const step of path.slice(0, -1)) {
      holder[step] = { ...((holder[step] as Data | undefined) ?? {}) };
      holder = holder[step] as Data;
    }
    const last = path[path.length - 1];
    if (value instanceof FieldValue && value.isEqual(FieldValue.delete())) {
      delete holder[last];
    } else {
      holder[last] = stored(value);
    }
  }
  return next;
}

function snapshotOf(path: string) {
  const id = path.split('/').pop() as string;
  const data = docs.get(path);
  return {
    exists: data !== undefined,
    id,
    ref: docRef(path),
    updateTime: updateTimeOf(path),
    createTime: createTimeOf(path),
    readTime: serverTime(),
    data: () => (data === undefined ? undefined : { ...data }),
    get: (field: string) => data?.[field],
    /** The stored object itself: every write replaces it, so it tells one version of the document from the next. */
    version: data,
  };
}

function docRef(path: string) {
  const id = path.split('/').pop() as string;
  return {
    id,
    path,
    get: async () => {
      reads.push(path);
      return snapshotOf(path);
    },
    peek: () => snapshotOf(path),
    set: async (data: Data, options?: { merge?: boolean }) => {
      writes.push(path);
      docs.set(path, options?.merge ? applyPatch(docs.get(path), data) : applyPatch(undefined, data));
    },
    update: async (patch: Data) => {
      writes.push(path);
      if (!docs.has(path)) throw new Error(`NOT_FOUND: ${path}`);
      docs.set(path, applyPatch(docs.get(path), patch));
    },
    delete: async () => {
      writes.push(path);
      docs.delete(path);
    },
    collection: (name: string) => collectionRef(`${path}/${name}`),
  };
}
type DocRef = ReturnType<typeof docRef>;

type Filter = { field: string; op: string; value: unknown };

function matches(data: Data, { field, op, value }: Filter): boolean {
  const actual = comparable(data[field]);
  const expected = comparable(value);
  switch (op) {
    case '==': return actual === expected;
    case '!=': return actual !== expected;
    case '<': return (actual as number) < (expected as number);
    case '<=': return (actual as number) <= (expected as number);
    case '>': return (actual as number) > (expected as number);
    case '>=': return (actual as number) >= (expected as number);
    case 'in': return Array.isArray(value) && value.map(comparable).includes(actual);
    case 'array-contains': return Array.isArray(data[field]) && (data[field] as unknown[]).includes(value);
    default: throw new Error(`adminFake: unsupported operator ${op}`);
  }
}

function query(collectionPath: string, filters: Filter[], max?: number, order: Array<{ field: string; direction: 'asc' | 'desc' }> = [], after?: string) {
  const run = () => {
    const prefix = `${collectionPath}/`;
    let found = [...docs.entries()]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .filter(([, data]) => filters.every((filter) => matches(data, filter)));
    if (order.length > 0) {
      found = found.sort(([, a], [, b]) => {
        for (const { field, direction } of order) {
          const [x, y] = [comparable(a[field]) as number, comparable(b[field]) as number];
          if (x !== y) return (x < y ? -1 : 1) * (direction === 'desc' ? -1 : 1);
        }
        return 0;
      });
    }
    if (after) found = found.slice(found.findIndex(([path]) => path === after) + 1);
    found = found.slice(0, max);
    found.forEach(([path]) => reads.push(path));
    // A query on an empty collection still names the collection it read.
    if (found.length === 0) reads.push(collectionPath);
    const snaps = found.map(([path]) => snapshotOf(path));
    return { docs: snaps, readTime: serverTime(), empty: snaps.length === 0, size: snaps.length, forEach: (fn: (s: (typeof snaps)[number]) => void) => snaps.forEach(fn) };
  };
  /** The rows an aggregation runs on, none of which is billed as a read. */
  const uncounted = () => {
    const before = reads.length;
    const found = run();
    reads.length = before;
    return found;
  };
  const chain = {
    where: (field: string, op: string, value: unknown) => query(collectionPath, [...filters, { field, op, value }], max, order, after),
    orderBy: (field: string, direction: 'asc' | 'desc' = 'asc') => query(collectionPath, filters, max, [...order, { field, direction }], after),
    limit: (n: number) => query(collectionPath, filters, n, order, after),
    startAfter: (snap: { ref: { path: string } }) => query(collectionPath, filters, max, order, snap.ref.path),
    select: () => chain,
    get: async () => run(),
    peek: () => uncounted(),
    count: () => ({
      get: async () => {
        const count = uncounted().size;
        reads.push(`aggregate:${collectionPath}`);
        return { data: () => ({ count }) };
      },
    }),
    // `count()` and `sum(field)` (doc/totali-mensili § 5.3). Firestore bills one read per 1.000 index
    // entries, so the log gets ONE `aggregate:<collection>` entry, not the documents.
    aggregate: (spec: Record<string, { aggregateType: string; _field?: string }>) => ({
      get: async () => {
        const found = uncounted();
        reads.push(`aggregate:${collectionPath}`);
        const out: Record<string, number> = {};
        for (const [alias, field] of Object.entries(spec)) {
          if (field.aggregateType === 'count') out[alias] = found.size;
          else if (field.aggregateType === 'sum') {
            out[alias] = found.docs.reduce((total, doc) => {
              const value = doc.data()?.[field._field as string];
              return typeof value === 'number' ? total + value : total;
            }, 0);
          } else throw new Error(`adminFake: unsupported aggregate ${field.aggregateType}`);
        }
        return { data: () => out };
      },
    }),
  };
  return chain;
}

function collectionRef(path: string) {
  return {
    ...query(path, []),
    id: path.split('/').pop(),
    doc: (id?: string) => docRef(`${path}/${id ?? `auto-${++nextId}`}`),
    add: async (data: Data) => {
      const ref = docRef(`${path}/auto-${++nextId}`);
      await ref.set(data);
      return ref;
    },
  };
}

type Snapshot = ReturnType<typeof snapshotOf>;
/** What a transaction can read: `peek` is the same read, synchronous and not logged. */
type Source = { get: () => Promise<unknown>; peek?: () => unknown };

/** The documents a read returned, each in the version it was read at. */
const versionsOf = (result: unknown): unknown[] => {
  const snaps = (result as { docs?: Snapshot[] }).docs ?? [result as Snapshot];
  return snaps.flatMap((snap) => [snap.ref?.path, snap.version]);
};

function transaction() {
  const seen: Array<{ peek: () => unknown; versions: unknown[] }> = [];
  const pending: Array<() => void> = [];
  const read = async <T,>(source: { get: () => Promise<T>; peek?: () => unknown }): Promise<T> => {
    const result = await source.get();
    if (source.peek) seen.push({ peek: source.peek, versions: versionsOf(result) });
    return result;
  };
  const tx = {
    get: (refOrQuery: DocRef | Source) => read<unknown>(refOrQuery),
    getAll: async (...refs: DocRef[]) => Promise.all(refs.map((ref) => read(ref))),
    set: (ref: DocRef, data: Data, options?: { merge?: boolean }) => (pending.push(() => void ref.set(data, options)), tx),
    update: (ref: DocRef, patch: Data) => {
      pending.push(() => {
        writes.push(ref.path);
        docs.set(ref.path, applyPatch(docs.get(ref.path), patch));
      });
      return tx;
    },
    delete: (ref: DocRef) => (pending.push(() => void ref.delete()), tx),
    create: (ref: DocRef, data: Data) => (pending.push(() => void ref.set(data)), tx),
  };
  /**
   * False when something read has changed since: nothing is written then. Synchronous on purpose, so that no other
   * transaction can commit between the check and the writes (a write's body runs whole before its promise returns).
   */
  const commit = (): boolean => {
    const isCurrent = seen.every(({ peek, versions }) => {
      const now = versionsOf(peek());
      return versions.length === now.length && versions.every((version, i) => version === now[i]);
    });
    if (isCurrent) pending.forEach((write) => write());
    return isCurrent;
  };
  return { tx, commit };
}

/** A read-only transaction reads the documents as they are NOW, whatever `readTime` it was given: the past needs the emulator. */
async function runTransaction<T>(body: (tx: ReturnType<typeof transaction>['tx']) => Promise<T>, options?: { readOnly?: boolean; readTime?: Timestamp }): Promise<T> {
  if (options?.readOnly) return body(transaction().tx);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { tx, commit } = transaction();
    const result = await body(tx);
    if (commit()) return result;
  }
  throw new Error('ABORTED: too much contention');
}

function batch() {
  const ops: Array<{ path: string; condition: Precondition; run: () => Promise<unknown> }> = [];
  const push = (path: string, run: () => Promise<unknown>, condition: Precondition = {}) => (ops.push({ path, condition, run }), b);
  const b = {
    create: (ref: DocRef, data: Data) => push(ref.path, () => ref.set(data), { exists: false }),
    set: (ref: DocRef, data: Data, options?: { merge?: boolean }) => push(ref.path, () => ref.set(data, options)),
    update: (ref: DocRef, patch: Data, condition: Precondition = {}) => push(ref.path, () => ref.update(patch), { exists: true, ...condition }),
    delete: (ref: DocRef, condition: Precondition = {}) => push(ref.path, () => ref.delete(), condition),
    commit: async () => {
      for (const { path, condition } of ops) check(path, condition);
      for (const { run } of ops) await run();
      return ops.map(({ path }) => ({ writeTime: updateTimeOf(path) }));
    },
  };
  return b;
}

export const adminDb = {
  collection: (name: string) => collectionRef(name),
  doc: (path: string) => docRef(path),
  runTransaction,
  batch,
  getAll: async (...refs: DocRef[]) => Promise.all(refs.map((ref) => ref.get())),
};

export const adminAuth = {
  verifyIdToken: async (token: string) => {
    if (!token.startsWith('token:')) throw new Error('auth/argument-error');
    const uid = token.slice('token:'.length);
    return { uid, email: `${uid}@example.com` };
  },
  getUserByEmail: async () => {
    throw Object.assign(new Error('not found'), { code: 'auth/user-not-found' });
  },
  getUser: async (uid: string) => ({ uid, email: `${uid}@example.com` }),
};

/** What `vi.mock('@/lib/firebase/admin', …)` returns. */
export const adminModule = { adminDb, adminAuth, default: { adminDb, adminAuth } };

export const fake = {
  docs,
  reads,
  writes,
  reset() {
    docs.clear();
    creations.clear();
    reads.length = 0;
    writes.length = 0;
    nextId = 0;
  },
  /** Forget what was read and written so far, keep the documents. */
  clearLog() {
    reads.length = 0;
    writes.length = 0;
  },
  get: (path: string) => docs.get(path),
  set: (path: string, data: Data) => void docs.set(path, data),
  /**
   * Admit `uids` (doc/sicurezza/S2-utenti-ammessi.md RU1): since F04 `requireFirebaseAuth` refuses
   * a valid token whose `allowed-users/{uid}` is missing, so a route test admits its personas.
   */
  allow: (...uids: string[]) => {
    for (const uid of uids) docs.set(`allowed-users/${uid}`, { uid, email: `${uid}@example.com`, source: 'seed' });
  },
};

/** A request header for `uid`'s token. */
export const bearer = (uid: string) => ({ authorization: `Bearer token:${uid}` });
