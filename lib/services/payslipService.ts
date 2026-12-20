/**
 * PAYSLIP SERVICE (client SDK) — persistence for the Buste paga feature (doc/buste-paga/README.md § 10).
 *
 * Three collections, all private to the UPLOADER (`userId` = the signed-in uid, never the account's
 * `ownerId`; the rules use `isOwner`, not `canAccess`, D-BP6):
 *   - `payslips`        one parsed payslip per document, auto id;
 *   - `payslipFiles`    the PDF as `Bytes`, one document per file, read ONLY when the PDF is opened;
 *   - `payslipSettings` `{uid}`: employers, code mappings, residence, overrides.
 *
 * QUERY SHAPE — equality filters only, no `orderBy`, so `firestore.indexes.json` stays untouched; the
 * order (period, then sequence) and the year filter are applied in memory (a person has ~13 payslips a year).
 *
 * `fieldSources` and `manualEdits` are keyed by dotted paths ('fiscal.M.grossTax'). They are always
 * written as WHOLE fields (the object is the value): `updateDoc` would read a dotted key at its top level
 * as a nested path, so a patch never names them with a dot in its own keys.
 */
import {
  Bytes,
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  updateDoc,
  setDoc,
  deleteField,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { toDate } from '@/lib/utils/dateHelpers';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import type { ClosedTaxYear, Payslip, PayslipFile, PayslipSettings } from '@/types/payslip';
import type { CuFigures } from '@/lib/payslips/summary/cuFigures';

export const PAYSLIPS_COLLECTION = 'payslips';
export const PAYSLIP_FILES_COLLECTION = 'payslipFiles';
export const PAYSLIP_SETTINGS_COLLECTION = 'payslipSettings';
// Written only to clear an income row's pointer when its payslip is deleted (DB3).
const EXPENSES_COLLECTION = 'expenses';

/** The Firestore document limit is 1 MiB; the rules refuse a PDF above this (§ 10.1). */
export const MAX_PAYSLIP_FILE_BYTES = 900_000;

export type PayslipDraft = Omit<Payslip, 'id' | 'userId' | 'fileId' | 'fileHash' | 'createdAt' | 'updatedAt' | 'manualEdits'> & {
  manualEdits?: Payslip['manualEdits'];
};

export interface PayslipUpload {
  bytes: Uint8Array;
  /** sha-256 hex, from `sha256Hex` */
  hash: string;
}

export interface NewEmployer {
  id: string;
  name: string;
  taxCode?: string;
  templateId?: string;
}

/** SHA-256 of the bytes as lowercase hex (the duplicate check of D-BP13). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes); // a plain ArrayBuffer-backed copy for `subtle`
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Doc → domain
// ---------------------------------------------------------------------------

function toPayslip(id: string, data: Record<string, unknown>): Payslip {
  const manualEdits = (data.manualEdits ?? {}) as Record<string, { extracted: number | string | null; value: number | string | null; at: unknown }>;
  return {
    ...(data as unknown as Payslip),
    id,
    fieldSources: (data.fieldSources ?? {}) as Payslip['fieldSources'],
    checks: (data.checks ?? []) as Payslip['checks'],
    manualEdits: Object.fromEntries(
      Object.entries(manualEdits).map(([path, edit]) => [path, { ...edit, at: toDate(edit.at as Date | Timestamp) }]),
    ),
    createdAt: toDate(data.createdAt as Date | Timestamp),
    updatedAt: toDate(data.updatedAt as Date | Timestamp),
  };
}

function toPayslipFile(id: string, data: Record<string, unknown>): PayslipFile {
  return { ...(data as unknown as PayslipFile), id, createdAt: toDate(data.createdAt as Date | Timestamp) };
}

function sortPayslips(list: Payslip[]): Payslip[] {
  return [...list].sort((a, b) => a.period.localeCompare(b.period) || a.sequence - b.sequence);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The uploader's payslips, by period then sequence; `year` narrows it ('YYYY-' prefix of the period). */
export async function listPayslips(uid: string, year?: number): Promise<Payslip[]> {
  const snap = await getDocs(query(collection(db, PAYSLIPS_COLLECTION), where('userId', '==', uid)));
  const all = snap.docs.map((d) => toPayslip(d.id, d.data()));
  return sortPayslips(year === undefined ? all : all.filter((p) => p.period.startsWith(`${year}-`)));
}

export async function getPayslip(id: string): Promise<Payslip | null> {
  const snap = await getDoc(doc(db, PAYSLIPS_COLLECTION, id));
  return snap.exists() ? toPayslip(snap.id, snap.data()) : null;
}

/** The PDF document: only when the PDF is opened (it weighs up to 900 KB). */
export async function getPayslipFile(fileId: string): Promise<PayslipFile | null> {
  const snap = await getDoc(doc(db, PAYSLIP_FILES_COLLECTION, fileId));
  return snap.exists() ? toPayslipFile(snap.id, snap.data()) : null;
}

/**
 * D-BP13: the same file (hash) or the same period of the same employer is already there.
 * Two equality queries, so no composite index: the uploader's `userId` is always part of both.
 */
export async function findDuplicates(
  uid: string,
  employerId: string,
  period: string,
  hash?: string,
): Promise<{ sameHash?: Payslip; samePeriod: Payslip[] }> {
  const col = collection(db, PAYSLIPS_COLLECTION);
  const [byHash, byPeriod] = await Promise.all([
    hash ? getDocs(query(col, where('userId', '==', uid), where('fileHash', '==', hash))) : Promise.resolve(null),
    getDocs(query(col, where('userId', '==', uid), where('employerId', '==', employerId), where('period', '==', period))),
  ]);
  const hashDoc = byHash?.docs[0];
  return {
    sameHash: hashDoc ? toPayslip(hashDoc.id, hashDoc.data()) : undefined,
    samePeriod: sortPayslips(byPeriod.docs.map((d) => toPayslip(d.id, d.data()))),
  };
}

/** The payslip saved from this very file, if any (the first thing checked on an upload: «già caricato»). */
export async function findPayslipByHash(uid: string, hash: string): Promise<Payslip | undefined> {
  const snap = await getDocs(query(collection(db, PAYSLIPS_COLLECTION), where('userId', '==', uid), where('fileHash', '==', hash)));
  const hit = snap.docs[0];
  return hit ? toPayslip(hit.id, hit.data()) : undefined;
}

export async function getPayslipSettings(uid: string): Promise<PayslipSettings | null> {
  const snap = await getDoc(doc(db, PAYSLIP_SETTINGS_COLLECTION, uid));
  return snap.exists() ? (snap.data() as PayslipSettings) : null;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/**
 * Saves a payslip and its PDF in ONE batch: file + payslip (+ the employer in `payslipSettings` when
 * it is new). Without a PDF (a manual entry) only the payslip is written. Returns the new payslip id.
 */
export async function savePayslip(
  uid: string,
  draft: PayslipDraft,
  upload?: PayslipUpload,
  employer?: NewEmployer,
): Promise<string> {
  if (upload && upload.bytes.byteLength > MAX_PAYSLIP_FILE_BYTES) {
    throw userFacingError('Il PDF supera i 900 KB: non posso conservarlo. Puoi salvare il cedolino senza il PDF.');
  }
  const now = Timestamp.now();
  const batch = writeBatch(db);
  const payslipRef = doc(collection(db, PAYSLIPS_COLLECTION));

  let fileId: string | undefined;
  if (upload) {
    const fileRef = doc(collection(db, PAYSLIP_FILES_COLLECTION));
    fileId = fileRef.id;
    batch.set(fileRef, {
      userId: uid,
      payslipId: payslipRef.id,
      bytes: Bytes.fromUint8Array(upload.bytes),
      size: upload.bytes.byteLength,
      hash: upload.hash,
      contentType: 'application/pdf',
      createdAt: now,
    });
  }

  batch.set(
    payslipRef,
    removeUndefinedDeep({
      ...draft,
      manualEdits: draft.manualEdits ?? {},
      userId: uid,
      fileId,
      fileHash: upload?.hash,
      createdAt: now,
      updatedAt: now,
    }),
  );

  if (employer) {
    const settingsRef = doc(db, PAYSLIP_SETTINGS_COLLECTION, uid);
    const existing = await getPayslipSettings(uid);
    if (!existing?.employers?.some((e) => e.id === employer.id)) {
      batch.set(
        settingsRef,
        removeUndefinedDeep({
          userId: uid,
          employers: [...(existing?.employers ?? []), employer],
          codeMappings: existing?.codeMappings ?? {},
          residenceByYear: existing?.residenceByYear ?? {},
          ...(existing?.taxOverrides ? { taxOverrides: existing.taxOverrides } : {}),
          ...(existing?.expectedLines ? { expectedLines: existing.expectedLines } : {}),
        }),
      );
    }
  }

  await batch.commit();
  return payslipRef.id;
}

/** Corrections and re-elaboration: only the fields in `patch` change, `updatedAt` always. */
export async function updatePayslip(
  id: string,
  patch: Partial<Omit<Payslip, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
): Promise<void> {
  await updateDoc(doc(db, PAYSLIPS_COLLECTION, id), removeUndefinedDeep({ ...patch, updatedAt: Timestamp.now() }));
}

/**
 * § 20.4 R1 (D-BP48): the year of the payslip's row C, confirmed by the person. `null` takes the field away (the row C is
 * the year of the payslip's period again); `updatedAt` moves, as for any change of the payslip.
 */
export async function setPayslipSettlementYear(id: string, year: number | null): Promise<void> {
  await updateDoc(doc(db, PAYSLIPS_COLLECTION, id), { settlementYear: year === null ? deleteField() : year, updatedAt: Timestamp.now() });
}

/**
 * RNF-04: the payslip and its PDF go together, in one batch. DB3 (§ 21.6 C-R6): its income row in Cashflow stays and loses its
 * pointer, after the batch and best effort (the row may be gone already).
 */
export async function deletePayslip(id: string): Promise<void> {
  const ref = doc(db, PAYSLIPS_COLLECTION, id);
  const snap = await getDoc(ref);
  const batch = writeBatch(db);
  const fileId = snap.exists() ? (snap.data().fileId as string | undefined) : undefined;
  const linkedExpenseId = snap.exists() ? (snap.data().linkedExpenseId as string | undefined) : undefined;
  if (fileId) batch.delete(doc(db, PAYSLIP_FILES_COLLECTION, fileId));
  batch.delete(ref);
  await batch.commit();
  if (linkedExpenseId) {
    try {
      await updateDoc(doc(db, EXPENSES_COLLECTION, linkedExpenseId), { linkedPayslipId: deleteField() });
    } catch (error) {
      console.warn('Could not clear the payslip link of an expense:', error);
    }
  }
}

/**
 * Merge of the changed fields only (`setDoc` merge would also work, but a nested map merge would keep
 * keys the user deleted): top-level fields in `patch` replace the stored ones whole.
 */
export async function updatePayslipSettings(
  uid: string,
  patch: Partial<Omit<PayslipSettings, 'userId'>>,
): Promise<void> {
  await setDoc(
    doc(db, PAYSLIP_SETTINGS_COLLECTION, uid),
    removeUndefinedDeep({ ...patch, userId: uid }),
    { mergeFields: ['userId', ...Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined)] },
  );
}

/**
 * «Chiudi anno» (doc/buste-paga/README.md § 20.4 R5, D-BP47): writes ONLY `closedYears.{year}`, never the whole map, so the
 * other closed years stay as they are. The settings document normally exists (the first payslip writes its employer); when it
 * does not, a merge `setDoc` creates it with its `userId`. The rules of `payslipSettings` stay as they are.
 */
export async function closePayslipYear(uid: string, year: number, snapshot: ClosedTaxYear): Promise<void> {
  const ref = doc(db, PAYSLIP_SETTINGS_COLLECTION, uid);
  const value = removeUndefinedDeep(snapshot);
  const snap = await getDoc(ref);
  if (snap.exists()) await updateDoc(ref, { [`closedYears.${year}`]: value });
  else await setDoc(ref, { userId: uid, closedYears: { [String(year)]: value } }, { merge: true });
}

/** «Riapri» (§ 20.4 R5, D-BP46, D-BP55): the snapshot of `year` is deleted, with the CU's figures; the other years stay. */
export async function reopenPayslipYear(uid: string, year: number): Promise<void> {
  await updateDoc(doc(db, PAYSLIP_SETTINGS_COLLECTION, uid), { [`closedYears.${year}`]: deleteField() });
}

/**
 * «Scrivi le cifre della CU» (doc/buste-paga/README.md § 20.4 R9, D-BP50): writes ONLY `closedYears.{year}.cu` and
 * `.cuTypedAt` of a closed year. The map is written whole (an emptied field drops its figure); no figure at all deletes both.
 */
export async function writePayslipCuFigures(uid: string, year: number, cu: CuFigures, now: Date = new Date()): Promise<void> {
  const empty = Object.keys(cu).length === 0;
  await updateDoc(doc(db, PAYSLIP_SETTINGS_COLLECTION, uid), {
    [`closedYears.${year}.cu`]: empty ? deleteField() : cu,
    [`closedYears.${year}.cuTypedAt`]: empty ? deleteField() : now.toISOString(),
  });
}
