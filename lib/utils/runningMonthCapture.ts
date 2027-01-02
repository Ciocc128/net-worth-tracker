/**
 * The copy of the running month's movements, saved with its snapshot — doc/rendimenti-review/ren15b.md § 2, § 3.1
 * (D-REN75, D-REN76).
 *
 * The evening snapshot has a value taken at one instant, while the month's movements keep changing after it. The copy
 * holds them as they were at that instant. It keeps EVERY document of the month: which ones count is decided by the
 * reader (task 3), so a rule that changes does not need the copy to be taken again.
 *
 * Pure and SDK-free: a stored Timestamp is read by its shape. The Firestore side is `lib/server/snapshotCapture.ts`.
 */
import { firestoreDocumentBytes } from '@/lib/utils/expenseDays';
import type { IncomeLink } from '@/lib/utils/runningMonth';

/** One document per account (`{uid}`), replaced at every snapshot of the running month. Server only. */
export const SNAPSHOT_CAPTURES_COLLECTION = 'snapshot-captures';
export const CAPTURE_SCHEMA_VERSION = 1;
/** 900 KiB for the whole document, names and overhead included: 124 KiB below Firestore's limit. */
export const CAPTURE_MAX_BYTES = 921_600;

/** The shape of a Firestore Timestamp (either SDK). */
export interface StoredInstant {
  seconds: number;
  nanoseconds: number;
  toDate(): Date;
}

/** A document as Firestore returned it, with the creation time Firestore itself assigned. */
export interface CapturedSource {
  id: string;
  createTime: StoredInstant;
  data: Record<string, unknown>;
}

export interface CaptureSources {
  expenses: CapturedSource[];
  trades: CapturedSource[];
  dividends: CapturedSource[];
  contributions: CapturedSource[];
  /**
   * Payments of other months linked by hand to a copied income (ren1.md § 3.3 «Read»). Always present, empty included:
   * a copy without the field is an older one, and nobody knows what was linked then.
   */
  incomeLinks: IncomeLink[];
}

/** `snapshot-captures/{uid}`. The snapshot it belongs to carries the same `captureId`. */
export interface SnapshotCapture<Instant extends StoredInstant = StoredInstant> {
  userId: string;
  schemaVersion: number;
  captureId: string;
  year: number;
  month: number;
  /** Firestore's own time of the reading, whole: a `Date` would lose what is below the millisecond. */
  capturedAt: Instant;
  /** The Italian day of `capturedAt`, YYYY-MM-DD. */
  captureDay: string;
  /** The rows did not fit: `rows` is empty and the month cannot be measured. */
  oversize: boolean;
  /** JSON of the four lists and the links, one string exempt from indexing (firestore.indexes.json). */
  rows: string;
}

/** Free text the measure never reads. */
const FREE_TEXT = new Set(['notes', 'note', 'link']);

const isStoredInstant = (value: object): value is StoredInstant =>
  typeof (value as StoredInstant).toDate === 'function' && typeof (value as StoredInstant).seconds === 'number' && typeof (value as StoredInstant).nanoseconds === 'number';

/** Always nine digits, so that two of these strings sort as the instants they name. */
export function preciseIso(instant: StoredInstant): string {
  return `${new Date(instant.seconds * 1000).toISOString().slice(0, 19)}.${String(instant.nanoseconds).padStart(9, '0')}Z`;
}

/** The ordinary ISO form, unless it would lose something. */
const isoOf = (instant: StoredInstant): string => (instant.nanoseconds % 1_000_000 === 0 ? instant.toDate().toISOString() : preciseIso(instant));

/** A stored value as JSON can hold it: instants as ISO strings. Throws rather than lose something in silence. */
export function jsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonValue);
  if (value && typeof value === 'object') {
    if (isStoredInstant(value)) return isoOf(value);
    if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error('A value of this type cannot be copied');
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, jsonValue(inner)]));
  }
  // JSON would turn it into null in silence, and the copy would no longer say what was stored.
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('A figure that is not a number cannot be copied');
  return value;
}

/** The document whole, minus its free text. Its id and creation time win over fields of the same name. */
function copiedRow({ id, createTime, data }: CapturedSource): Record<string, unknown> {
  const kept = Object.entries(data).filter(([key]) => !FREE_TEXT.has(key));
  return { ...(jsonValue(Object.fromEntries(kept)) as Record<string, unknown>), id, createTime: preciseIso(createTime) };
}

export interface BuildCaptureInput<Instant extends StoredInstant> {
  userId: string;
  captureId: string;
  year: number;
  month: number;
  capturedAt: Instant;
  captureDay: string;
  sources: CaptureSources;
}

/** The document to save, and its size as Firestore counts it. Above the limit it is saved without its rows. */
export function buildSnapshotCapture<Instant extends StoredInstant>({ sources, ...head }: BuildCaptureInput<Instant>): { capture: SnapshotCapture<Instant>; bytes: number } {
  const rows = JSON.stringify({
    expenses: sources.expenses.map(copiedRow),
    trades: sources.trades.map(copiedRow),
    dividends: sources.dividends.map(copiedRow),
    contributions: sources.contributions.map(copiedRow),
    incomeLinks: sources.incomeLinks,
  });
  const capture: SnapshotCapture<Instant> = { ...head, schemaVersion: CAPTURE_SCHEMA_VERSION, oversize: false, rows };
  const bytes = firestoreDocumentBytes(SNAPSHOT_CAPTURES_COLLECTION, head.userId, capture);
  return bytes > CAPTURE_MAX_BYTES ? { capture: { ...capture, oversize: true, rows: '' }, bytes } : { capture, bytes };
}
