/**
 * Payslip persistence (BP3, doc/buste-paga/README.md § 10.2): file and payslip go in ONE batch,
 * a delete takes both, duplicates are found by hash and by period. Firestore is faked; the
 * figures are invented.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const batchSet = vi.fn();
const batchDelete = vi.fn();
const batchCommit = vi.fn();
const getDocsMock = vi.fn();
const getDocMock = vi.fn();
const updateDocMock = vi.fn();
const setDocMock = vi.fn();
let autoId = 0;

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ collectionName: name }),
  doc: (a: { collectionName?: string } | unknown, b?: string, c?: string) =>
    typeof b === 'string'
      ? { collectionName: b, id: c }
      : { collectionName: (a as { collectionName: string }).collectionName, id: `auto${++autoId}` },
  getDocs: (...args: unknown[]) => getDocsMock(...args),
  getDoc: (...args: unknown[]) => getDocMock(...args),
  query: (ref: unknown, ...constraints: unknown[]) => ({ ref, constraints }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  writeBatch: () => ({ set: batchSet, delete: batchDelete, commit: batchCommit }),
  updateDoc: (...args: unknown[]) => updateDocMock(...args),
  setDoc: (...args: unknown[]) => setDocMock(...args),
  deleteField: () => 'DELETE_FIELD',
  Bytes: { fromUint8Array: (b: Uint8Array) => ({ bytesOf: b }) },
  Timestamp: { now: () => new Date('2026-06-15T12:00:00Z') },
}));

import {
  deletePayslip,
  findDuplicates,
  listPayslips,
  savePayslip,
  setPayslipSettlementYear,
  closePayslipYear,
  reopenPayslipYear,
  writePayslipCuFigures,
  sha256Hex,
  MAX_PAYSLIP_FILE_BYTES,
  type PayslipDraft,
} from '@/lib/services/payslipService';

const draft = { period: '2026-03', employerId: 'acme', sequence: 1, parser: 'manual', lines: [], checks: [], fieldSources: {} } as unknown as PayslipDraft;
const snapDoc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data, exists: () => true });
const row = (id: string, period: string, sequence = 1, extra: Record<string, unknown> = {}) =>
  snapDoc(id, { userId: 'u1', employerId: 'acme', period, sequence, createdAt: new Date(), updatedAt: new Date(), ...extra });

beforeEach(() => {
  [batchSet, batchDelete, batchCommit, getDocsMock, getDocMock].forEach((m) => m.mockReset());
  autoId = 0;
});

describe('savePayslip', () => {
  it('writes the PDF and the payslip in the SAME batch, the payslip pointing at the file', async () => {
    getDocMock.mockResolvedValue({ exists: () => false });
    const id = await savePayslip('u1', draft, { bytes: new Uint8Array([1, 2, 3]), hash: 'abc' }, { id: 'acme', name: 'Acme' });

    expect(batchCommit).toHaveBeenCalledTimes(1);
    const writes = batchSet.mock.calls.map(([ref, data]) => ({ col: ref.collectionName, data }));
    const file = writes.find((w) => w.col === 'payslipFiles')!;
    const payslip = writes.find((w) => w.col === 'payslips')!;
    const settings = writes.find((w) => w.col === 'payslipSettings')!;
    expect(file.data).toMatchObject({ userId: 'u1', size: 3, hash: 'abc', contentType: 'application/pdf' });
    expect(payslip.data).toMatchObject({ userId: 'u1', fileHash: 'abc', fileId: 'auto2' });
    expect(file.data.payslipId).toBe(id);
    expect(id).toBe('auto1');
    expect(settings.data.employers).toEqual([{ id: 'acme', name: 'Acme' }]);
  });

  it('writes no file and no settings for a manual entry of a known employer', async () => {
    getDocMock.mockResolvedValue(snapDoc('u1', { userId: 'u1', employers: [{ id: 'acme', name: 'Acme' }] }));
    await savePayslip('u1', draft, undefined, { id: 'acme', name: 'Acme' });
    expect(batchSet.mock.calls.map(([ref]) => ref.collectionName)).toEqual(['payslips']);
    expect(batchSet.mock.calls[0][1].fileId).toBeUndefined();
  });

  it('refuses a PDF over 900.000 bytes before writing anything', async () => {
    const big = new Uint8Array(MAX_PAYSLIP_FILE_BYTES + 1);
    await expect(savePayslip('u1', draft, { bytes: big, hash: 'x' })).rejects.toThrow(/900 KB/);
    expect(batchCommit).not.toHaveBeenCalled();
  });
});

describe('deletePayslip', () => {
  it('removes the payslip and its file in one batch', async () => {
    getDocMock.mockResolvedValue(snapDoc('p1', { fileId: 'f1' }));
    await deletePayslip('p1');
    expect(batchDelete.mock.calls.map(([ref]) => [ref.collectionName, ref.id])).toEqual([
      ['payslipFiles', 'f1'],
      ['payslips', 'p1'],
    ]);
    expect(batchCommit).toHaveBeenCalledTimes(1);
  });

  it('removes only the payslip when there is no PDF', async () => {
    getDocMock.mockResolvedValue(snapDoc('p2', {}));
    await deletePayslip('p2');
    expect(batchDelete).toHaveBeenCalledTimes(1);
  });
});

describe('findDuplicates', () => {
  it('finds the same file by hash and the same period of the same employer', async () => {
    getDocsMock
      .mockResolvedValueOnce({ docs: [row('h1', '2026-02', 1, { fileHash: 'abc' })] })
      .mockResolvedValueOnce({ docs: [row('s2', '2026-03', 2), row('s1', '2026-03', 1)] });
    const result = await findDuplicates('u1', 'acme', '2026-03', 'abc');
    expect(result.sameHash?.id).toBe('h1');
    expect(result.samePeriod.map((p) => p.id)).toEqual(['s1', 's2']); // by sequence
    const filters = getDocsMock.mock.calls.map(([q]) => q.constraints.map((c: { field: string }) => c.field));
    expect(filters).toEqual([['userId', 'fileHash'], ['userId', 'employerId', 'period']]);
  });

  it('without a hash asks only for the period', async () => {
    getDocsMock.mockResolvedValueOnce({ docs: [] });
    const result = await findDuplicates('u1', 'acme', '2026-03');
    expect(getDocsMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ sameHash: undefined, samePeriod: [] });
  });
});

describe('listPayslips', () => {
  it('sorts by period then sequence and narrows to a year in memory', async () => {
    getDocsMock.mockResolvedValue({ docs: [row('c', '2026-03', 2), row('a', '2025-12'), row('b', '2026-03', 1)] });
    expect((await listPayslips('u1')).map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect((await listPayslips('u1', 2026)).map((p) => p.id)).toEqual(['b', 'c']);
    // equality filter only: no composite index
    expect(getDocsMock.mock.calls[0][0].constraints).toEqual([{ field: 'userId', op: '==', value: 'u1' }]);
  });
});

describe('sha256Hex', () => {
  it('hashes the bytes of "abc" to the known SHA-256 vector', async () => {
    // NIST test vector for "abc"
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('setPayslipSettlementYear (§ 20.4 R1)', () => {
  it('writes the confirmed year, or deletes the field with null; updatedAt moves', async () => {
    updateDocMock.mockClear();
    await setPayslipSettlementYear('p1', 2026);
    expect(updateDocMock).toHaveBeenLastCalledWith({ collectionName: 'payslips', id: 'p1' }, { settlementYear: 2026, updatedAt: new Date('2026-06-15T12:00:00Z') });
    await setPayslipSettlementYear('p1', null);
    expect(updateDocMock).toHaveBeenLastCalledWith({ collectionName: 'payslips', id: 'p1' }, { settlementYear: 'DELETE_FIELD', updatedAt: new Date('2026-06-15T12:00:00Z') });
  });
});

describe('closePayslipYear / reopenPayslipYear (§ 20.4 R5, CH-K5)', () => {
  const snapshot = { schemaVersion: 1, closedAt: '2027-01-18T10:00:00.000Z', model: '{}', residenceLabel: undefined } as never;
  it('writes ONLY closedYears.2026 with a dotted update: a closedYears.2025 already there is never rewritten', async () => {
    getDocMock.mockResolvedValue({ exists: () => true });
    updateDocMock.mockClear();
    await closePayslipYear('u1', 2026, snapshot);
    expect(updateDocMock).toHaveBeenCalledTimes(1);
    const [ref, data] = updateDocMock.mock.calls[0];
    expect(ref).toEqual({ collectionName: 'payslipSettings', id: 'u1' });
    expect(Object.keys(data)).toEqual(['closedYears.2026']);
    // undefined fields are dropped before the write (Firestore refuses them).
    expect(data['closedYears.2026']).toEqual({ schemaVersion: 1, closedAt: '2027-01-18T10:00:00.000Z', model: '{}' });
  });
  it('creates the document with its userId when it does not exist yet', async () => {
    getDocMock.mockResolvedValue({ exists: () => false });
    setDocMock.mockClear();
    await closePayslipYear('u1', 2026, snapshot);
    expect(setDocMock).toHaveBeenCalledWith(
      { collectionName: 'payslipSettings', id: 'u1' },
      { userId: 'u1', closedYears: { '2026': { schemaVersion: 1, closedAt: '2027-01-18T10:00:00.000Z', model: '{}' } } },
      { merge: true },
    );
  });
  it('«Riapri» deletes the one key', async () => {
    updateDocMock.mockClear();
    await reopenPayslipYear('u1', 2026);
    expect(updateDocMock).toHaveBeenCalledWith({ collectionName: 'payslipSettings', id: 'u1' }, { 'closedYears.2026': 'DELETE_FIELD' });
  });
});

describe('writePayslipCuFigures (§ 20.4 R9, D-BP50)', () => {
  it('writes ONLY closedYears.2026.cu and .cuTypedAt; no figure deletes both', async () => {
    updateDocMock.mockClear();
    const at = new Date('2027-04-02T09:00:00Z');
    await writePayslipCuFigures('u1', 2026, { taxable: 30000, municipalAdvance: 44.98 }, at);
    expect(updateDocMock).toHaveBeenLastCalledWith(
      { collectionName: 'payslipSettings', id: 'u1' },
      { 'closedYears.2026.cu': { taxable: 30000, municipalAdvance: 44.98 }, 'closedYears.2026.cuTypedAt': '2027-04-02T09:00:00.000Z' },
    );
    await writePayslipCuFigures('u1', 2026, {}, at);
    expect(updateDocMock).toHaveBeenLastCalledWith(
      { collectionName: 'payslipSettings', id: 'u1' },
      { 'closedYears.2026.cu': 'DELETE_FIELD', 'closedYears.2026.cuTypedAt': 'DELETE_FIELD' },
    );
  });
});
