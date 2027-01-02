/** The copy of the running month's movements — doc/rendimenti-review/ren15b.md § 3.1, C3, C18. Figures invented and round. */
import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { firestoreDocumentBytes } from '@/lib/utils/expenseDays';
import { CAPTURE_MAX_BYTES, SNAPSHOT_CAPTURES_COLLECTION, buildSnapshotCapture, preciseIso, type CaptureSources } from '@/lib/utils/runningMonthCapture';

const at = (iso: string) => Timestamp.fromDate(new Date(iso));
const CREATED = new Timestamp(at('2025-03-08T10:00:00Z').seconds, 123_456_000);
const none: CaptureSources = { expenses: [], trades: [], dividends: [], contributions: [], incomeLinks: [] };
const build = (sources: Partial<CaptureSources>) =>
  buildSnapshotCapture({ userId: 'owner-1', captureId: 'capture-1', year: 2025, month: 3, capturedAt: at('2025-03-10T18:00:00Z'), captureDay: '2025-03-10', sources: { ...none, ...sources } });
const row = (data: Record<string, unknown>, id = 'row-1') => ({ id, createTime: CREATED, data });

describe('what a copied row keeps', () => {
  it('the whole document with its id and creation time, minus the free text', () => {
    const { capture } = build({
      expenses: [row({ amount: -50, date: at('2025-03-08T11:00:00Z'), balancePending: true, settlementSkipped: ['conto-1'], notes: 'fenicottero', link: 'https://example.com', categoryName: 'Casa' })],
      trades: [row({ quantity: 3, pricePerUnit: 100.123456789, note: 'ornitorinco' }, 'trade-1')],
    });
    expect(JSON.parse(capture.rows)).toEqual({
      expenses: [{ id: 'row-1', createTime: '2025-03-08T10:00:00.123456000Z', amount: -50, date: '2025-03-08T11:00:00.000Z', balancePending: true, settlementSkipped: ['conto-1'], categoryName: 'Casa' }],
      trades: [{ id: 'trade-1', createTime: '2025-03-08T10:00:00.123456000Z', quantity: 3, pricePerUnit: 100.123456789 }],
      dividends: [],
      contributions: [],
      incomeLinks: [],
    });
    expect(capture).toMatchObject({ schemaVersion: 1, captureId: 'capture-1', captureDay: '2025-03-10', oversize: false });
  });

  it('a field called `id` or `createTime` does not take the place of Firestore’s', () => {
    const { capture } = build({ dividends: [row({ id: 'altro', createTime: 'mai' })] });
    expect(JSON.parse(capture.rows).dividends).toEqual([{ id: 'row-1', createTime: '2025-03-08T10:00:00.123456000Z' }]);
  });

  it('two instants inside one millisecond stay in order', () => {
    const earlier = new Timestamp(1_741_600_000, 5_000_000);
    const later = new Timestamp(1_741_600_000, 5_001_000);
    expect(earlier.toMillis()).toBe(later.toMillis());
    expect(preciseIso(earlier) < preciseIso(later)).toBe(true);
  });

  it('a date stored below the millisecond keeps what is below it', () => {
    const { capture } = build({ expenses: [row({ date: CREATED })] });
    expect(JSON.parse(capture.rows).expenses[0].date).toBe('2025-03-08T10:00:00.123456000Z');
  });

  it('a figure JSON would turn into null in silence is refused', () => {
    expect(() => build({ expenses: [row({ amount: NaN })] })).toThrow();
  });
});

describe('C3 — the size of the document', () => {
  it('a timestamp counts 8 bytes', () => {
    // Field name of one character: 1 + 1 bytes, plus the 8 of the value.
    expect(firestoreDocumentBytes('c', 'd', { t: at('2025-03-10T18:00:00Z') }) - firestoreDocumentBytes('c', 'd', {})).toBe(10);
  });

  it('921.600 bytes are saved whole, 921.601 without their rows; accents and emoji count as bytes', () => {
    const start = build({ expenses: [row({ categoryName: 'è🦩' })] }).bytes;
    // «è» is 2 bytes and the emoji 4: 6 more than an empty name, not 3 (UTF-16 units).
    expect(start - build({ expenses: [row({ categoryName: '' })] }).bytes).toBe(6);

    const full = build({ expenses: [row({ categoryName: 'è🦩' + 'a'.repeat(CAPTURE_MAX_BYTES - start) })] });
    expect(full.bytes).toBe(921_600);
    expect(full.capture.oversize).toBe(false);
    expect(firestoreDocumentBytes(SNAPSHOT_CAPTURES_COLLECTION, 'owner-1', full.capture)).toBe(921_600);

    const over = build({ expenses: [row({ categoryName: 'è🦩' + 'a'.repeat(CAPTURE_MAX_BYTES - start + 1) })] });
    expect(over.bytes).toBe(921_601);
    expect(over.capture).toMatchObject({ oversize: true, rows: '', captureId: 'capture-1' });
  });
});
