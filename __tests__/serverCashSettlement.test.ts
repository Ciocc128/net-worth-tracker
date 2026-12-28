import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Integration test for `settleDueBalances` (lib/server/cashSettlement.ts) — the server job the
 * snapshot route runs first: every pending row whose date has arrived moves its account and, for
 * a mortgage instalment linked to a property, pays down the property's debt by its PRINCIPAL
 * (lib/utils/mortgageRepayment.ts), stamping the row with what it repaid.
 *
 * Runs the REAL function against an in-memory Admin Firestore whose transaction enforces the
 * SDK's «all reads before all writes» (a `get` after an `update` throws, as the live one does),
 * so an interleaved read of a property after the account writes would fail here. A Playwright
 * spec cannot reach this module (no `@/` alias in `e2e/`), which is why it is pinned here.
 */

type Doc = Record<string, unknown>;

const DELETE = Symbol('delete');
const collections: Record<string, Map<string, Doc>> = { expenses: new Map(), assets: new Map() };

interface FakeRef {
  collection: string;
  id: string;
}

function snapshotOf(ref: FakeRef) {
  const data = collections[ref.collection].get(ref.id);
  return { id: ref.id, ref, exists: data !== undefined, data: () => (data ? { ...data } : undefined) };
}

function applyUpdate(ref: FakeRef, update: Doc) {
  const current = { ...collections[ref.collection].get(ref.id)! };
  for (const [key, value] of Object.entries(update)) {
    if (value === DELETE) delete current[key];
    else current[key] = value;
  }
  collections[ref.collection].set(ref.id, current);
}

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DELETE } }));
vi.mock('@/lib/services/dashboardOverviewInvalidation.server', () => ({
  invalidateDashboardOverviewSummaryServer: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (name: string) => {
      const filters: [string, unknown][] = [];
      const query = {
        doc: (id: string): FakeRef => ({ collection: name, id }),
        where: (field: string, _op: string, value: unknown) => {
          filters.push([field, value]);
          return query;
        },
        get: async () => ({
          docs: [...collections[name].keys()]
            .map((id) => snapshotOf({ collection: name, id }))
            .filter((snap) => filters.every(([field, value]) => snap.data()![field] === value)),
        }),
      };
      return query;
    },
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      let hasWritten = false;
      const writes: [FakeRef, Doc][] = [];
      const tx = {
        get: async (ref: FakeRef) => {
          if (hasWritten) throw new Error('Firestore transactions require all reads to be executed before all writes.');
          return snapshotOf(ref);
        },
        update: (ref: FakeRef, update: Doc) => {
          hasWritten = true;
          writes.push([ref, update]);
        },
      };
      const result = await fn(tx);
      for (const [ref, update] of writes) applyUpdate(ref, update);
      return result;
    },
  },
}));

import { settleDueBalances } from '@/lib/server/cashSettlement';
import { appliedBalanceEffectsOf, type SettlementRow } from '@/lib/utils/cashSettlement';

const UID = 'u1';
const NOW = new Date(2026, 9, 10, 20);

function instalment(id: string, date: Date, extra: Doc = {}) {
  collections.expenses.set(id, {
    userId: UID,
    type: 'debt',
    amount: -1012,
    date,
    linkedCashAssetId: 'bnl',
    debtAssetId: 'casa',
    balancePending: true,
    ...extra,
  });
}

beforeEach(() => {
  collections.expenses.clear();
  collections.assets.clear();
  collections.assets.set('bnl', { userId: UID, quantity: 5000 });
  collections.assets.set('casa', { userId: UID, outstandingDebt: 200_000, debtInterestRate: 3.6 });
});

describe('settleDueBalances — a mortgage instalment on its day', () => {
  it('should debit the account, repay the principal and stamp the row, leaving a later row waiting', async () => {
    instalment('due', new Date(2026, 9, 10, 12));
    instalment('later', new Date(2026, 10, 10, 12));

    const { settled } = await settleDueBalances(UID, NOW);

    expect(settled).toBe(1);
    expect(collections.assets.get('bnl')!.quantity).toBe(5000 - 1012);
    // 200.000 × 3,6% / 12 = 600 of interest → 412 of principal.
    expect(collections.assets.get('casa')!.outstandingDebt).toBe(199_588);
    expect(collections.expenses.get('due')).toMatchObject({ debtPrincipalRepaid: 412, debtInterestPaid: 600 });
    expect(collections.expenses.get('due')).not.toHaveProperty('balancePending');
    expect(collections.expenses.get('later')).toMatchObject({ balancePending: true });
    expect(collections.expenses.get('later')).not.toHaveProperty('debtPrincipalRepaid');
  });

  it('should apply two due instalments in date order, the second on the debt the first left', async () => {
    instalment('september', new Date(2026, 8, 10, 12));
    instalment('october', new Date(2026, 9, 10, 12));

    await settleDueBalances(UID, NOW);

    expect(collections.expenses.get('september')!.debtPrincipalRepaid).toBe(412);
    expect(collections.expenses.get('october')!.debtPrincipalRepaid).toBe(413.24);
    expect(collections.assets.get('casa')!.outstandingDebt).toBe(199_174.76);
  });

  it('should settle a row whose property is someone else\'s without touching that debt', async () => {
    collections.assets.set('casa', { userId: 'someone-else', outstandingDebt: 200_000, debtInterestRate: 3.6 });
    instalment('due', new Date(2026, 9, 10, 12));

    const { settled } = await settleDueBalances(UID, NOW);

    expect(settled).toBe(1);
    expect(collections.assets.get('casa')!.outstandingDebt).toBe(200_000);
    expect(collections.expenses.get('due')).toMatchObject({ debtPrincipalRepaid: 0 });
    expect(collections.expenses.get('due')).not.toHaveProperty('balancePending');
  });

  it('should repay nothing twice when it runs again', async () => {
    instalment('due', new Date(2026, 9, 10, 12));

    await settleDueBalances(UID, NOW);
    const second = await settleDueBalances(UID, NOW);

    expect(second.settled).toBe(0);
    expect(collections.assets.get('casa')!.outstandingDebt).toBe(199_588);
    expect(collections.assets.get('bnl')!.quantity).toBe(5000 - 1012);
  });

  it('should store the balance to the cent, without the binary noise of the sum (2026-10-07)', async () => {
    expect(4033.37 - 0.07).not.toBe(4033.3); // the raw sum is noisy
    collections.assets.set('bnl', { userId: UID, quantity: 4033.37 });
    collections.expenses.set('coffee', { userId: UID, type: 'variable', amount: -0.07, date: new Date(2026, 9, 10, 12), linkedCashAssetId: 'bnl', balancePending: true });

    await settleDueBalances(UID, NOW);

    expect(collections.assets.get('bnl')!.quantity).toBe(4033.3);
  });

  it('should repay a LOAN asset through its quantity, the field a loan keeps its principal in (2026-10-10)', async () => {
    collections.assets.set('mutuo', { userId: UID, type: 'loan', quantity: 200_000, debtInterestRate: 3.6 });
    instalment('due', new Date(2026, 9, 10, 12), { debtAssetId: 'mutuo' });

    await settleDueBalances(UID, NOW);

    expect(collections.assets.get('mutuo')!.quantity).toBe(199_588);
    expect(collections.assets.get('mutuo')).not.toHaveProperty('outstandingDebt');
    expect(collections.expenses.get('due')).toMatchObject({ debtPrincipalRepaid: 412, debtInterestPaid: 600 });
    // The legacy property is untouched: the row named the loan.
    expect(collections.assets.get('casa')!.outstandingDebt).toBe(200_000);
  });

  it('should settle a payoff as all principal and leave the loan at zero', async () => {
    collections.assets.set('mutuo', { userId: UID, type: 'loan', quantity: 10_000, debtInterestRate: 3.6 });
    instalment('payoff', new Date(2026, 9, 10, 12), { debtAssetId: 'mutuo', amount: -10_000, isDebtPayoff: true });

    await settleDueBalances(UID, NOW);

    expect(collections.assets.get('mutuo')!.quantity).toBe(0);
    expect(collections.assets.get('bnl')!.quantity).toBe(5000 - 10_000);
    expect(collections.expenses.get('payoff')).toMatchObject({ debtPrincipalRepaid: 10_000, debtInterestPaid: 0 });
  });

  it('should settle a plain linked row exactly as before, with no debt stamp', async () => {
    collections.expenses.set('groceries', { userId: UID, type: 'variable', amount: -80, date: new Date(2026, 9, 10, 12), linkedCashAssetId: 'bnl', balancePending: true });

    await settleDueBalances(UID, NOW);

    expect(collections.assets.get('bnl')!.quantity).toBe(4920);
    expect(collections.expenses.get('groceries')).not.toHaveProperty('debtPrincipalRepaid');
    expect(collections.assets.get('casa')!.outstandingDebt).toBe(200_000);
  });
});

describe('settleDueBalances — a row with no certain day (IM2, D-IM9)', () => {
  // A tab still running the previous app can give such a row an account and leave `expectedFrom` on it.
  it('moves no money on the technical date, whatever account the row was given', async () => {
    collections.expenses.set('weekend', {
      userId: UID, type: 'variable', amount: -300, date: new Date(2026, 9, 10, 12), expectedFrom: '2026-10',
      linkedCashAssetId: 'bnl', balancePending: true,
    });

    const { settled } = await settleDueBalances(UID, NOW);

    expect(settled).toBe(0);
    expect(collections.assets.get('bnl')!.quantity).toBe(5000);
    expect(collections.expenses.get('weekend')).toMatchObject({ balancePending: true });
  });
});

/** REN15b (D-REN83, A26 and A33 of doc/rendimenti-review/ren15b.md § 6): the accounts a settlement did not find. */
describe('settleDueBalances — an account that is gone', () => {
  const pending = (id: string, fields: Doc) =>
    collections.expenses.set(id, { userId: UID, type: 'variable', amount: -100, date: new Date(2026, 9, 8, 12), balancePending: true, ...fields });
  beforeEach(() => collections.assets.set('a', { userId: UID, quantity: 1000 }));

  it('A26 — settles the expense and names the account it did not move', async () => {
    pending('spesa', { linkedCashAssetId: 'gone' });
    expect(await settleDueBalances(UID, NOW)).toEqual({ settled: 1 });
    expect(collections.expenses.get('spesa')).toMatchObject({ settlementSkipped: ['gone'] });
    expect(collections.expenses.get('spesa')).not.toHaveProperty('balancePending');
  });

  it('A33 — a transfer of 400 to a missing account leaves the origin at 600, and its delete gives back only that', async () => {
    pending('giro', { type: 'transfer', amount: 400, linkedCashAssetId: 'a', transferCashAssetId: 'gone' });
    await settleDueBalances(UID, NOW);
    expect(collections.assets.get('a')!.quantity).toBe(600); // 1000 − 400
    const row = collections.expenses.get('giro')! as unknown as SettlementRow;
    expect(row.settlementSkipped).toEqual(['gone']);
    expect(appliedBalanceEffectsOf(row)).toEqual([{ assetId: 'a', delta: -400 }]);
  });

  it('names an account of someone else too', async () => {
    collections.assets.set('foreign', { userId: 'u2', quantity: 1000 });
    pending('spesa', { linkedCashAssetId: 'foreign' });
    await settleDueBalances(UID, NOW);
    expect(collections.expenses.get('spesa')!.settlementSkipped).toEqual(['foreign']);
    expect(collections.assets.get('foreign')!.quantity).toBe(1000);
  });

  it('marks two rows that cancel out on a missing account', async () => {
    pending('uscita', { linkedCashAssetId: 'gone' });
    pending('entrata', { type: 'income', amount: 100, linkedCashAssetId: 'gone' });
    await settleDueBalances(UID, NOW);
    for (const id of ['uscita', 'entrata']) expect(collections.expenses.get(id)!.settlementSkipped).toEqual(['gone']);
  });

  it('removes the list of an earlier settlement when every account is there', async () => {
    pending('spesa', { linkedCashAssetId: 'a', settlementSkipped: ['gone'] });
    await settleDueBalances(UID, NOW);
    expect(collections.expenses.get('spesa')).not.toHaveProperty('settlementSkipped');
  });
});
