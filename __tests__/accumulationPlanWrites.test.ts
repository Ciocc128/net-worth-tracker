/**
 * The rules of a write on a line of the active plan (doc/accumulo-semplice/README.md § 5.4) and, with Firestore
 * simulated, the model's version (case 17).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, Record<string, unknown>>();
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, _col: string, id: string) => ({ id })),
  getDoc: vi.fn(),
  deleteDoc: vi.fn(),
  runTransaction: vi.fn(async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      get: async (ref: { id: string }) => ({ exists: () => store.has(ref.id), id: ref.id, data: () => store.get(ref.id) }),
      set: (ref: { id: string }, payload: Record<string, unknown>) => store.set(ref.id, payload),
    }),
  ),
}));

import type { AccumulationPlan, InstallmentLine } from '@/types/accumulationPlan';
import type { Asset } from '@/types/assets';
import type { PlanLineTarget } from '@/types/assetTransactions';
import { saveModelPortfolio } from '@/lib/services/modelPortfolioService';
import { resolveLivePlan } from '@/lib/utils/accumulationLivePlan';
import { applyLineWrite, captureLineWrite, type PlanLinePatch, type PlanLineWrite } from '@/lib/utils/accumulationPlanWrites';

const NOW = new Date('2026-12-15T12:00:00Z');
const CHANGED = 'Il piano è cambiato, ricarica la pagina.';
const line = (plannedQuantity: number, extra: Partial<InstallmentLine> = {}): InstallmentLine => ({
  positionId: 'pX', assetId: 'X', plannedQuantity, priceEurAtPlan: 100, plannedAmountEur: plannedQuantity * 100, status: 'planned', ...extra,
});
const asset = (id: string, quantity: number, currentPrice: number, assetClass: Asset['assetClass'] = 'equity') =>
  ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice }) as Asset;

/** November late, December current, January: three shares of X at 100 € each saved, one sale of S. */
const plan = (overrides: Partial<AccumulationPlan> = {}): AccumulationPlan => ({
  id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2026-11', months: 3, revision: 4,
  liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 },
  positions: [{ id: 'pX', label: 'X', targetPercentage: 100, memberAssetIds: ['X'], buyAssetId: 'X' }],
  disposals: [{ assetId: 'S', estimatedProceedsEur: 500, status: 'planned' }],
  installments: ['2026-11', '2026-12', '2027-01'].map((month, i) => ({ index: i + 1, month, lines: [line(3)], carryInEur: { pX: 0 } })),
  residualEur: 0, createdAt: NOW, updatedAt: NOW, ...overrides,
});
/** 1.100 € − 300 € late + 500 € of sale = 1.300 € over two months: 6 shares, then 7. */
const live = (saved: AccumulationPlan, price = 100) =>
  resolveLivePlan({
    plan: saved, transactions: [], assetsById: new Map([asset('X', 0, price), asset('S', 5, 100), asset('conto', 1100, 1, 'cash')].map((a) => [a.id, a])),
    deps: { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice }, today: NOW, ready: true,
  });
const at = (index: number): PlanLineTarget => ({ kind: 'installment', index, positionId: 'pX' });
const context = { sourceCashEur: 1100, now: NOW };
const bought: PlanLinePatch = { status: 'executed', transactionIds: ['t1'], executedQuantity: 6, executedAmountEur: 600 };

describe('writing one line of the plan', () => {
  it('the first line closed saves the whole calendar on screen, one version up; the late one stays as saved', () => {
    const saved = plan();
    const write = captureLineWrite(live(saved), at(2));
    const result = applyLineWrite(saved, write, bought, context);
    expect(result.revision).toBe(5);
    expect(result.installments.map((i) => i.lines[0].plannedQuantity)).toEqual([3, 6, 7]);
    expect(result.installments[1].lines[0]).toMatchObject(bought);
    expect(result.installments[1].confirmedAt).toEqual(NOW);
    expect(result.installments[0]).toBe(saved.installments[0]);
  });

  it('a late line names no calendar: it closes at its saved figures', () => {
    const write = captureLineWrite(live(plan()), at(1));
    expect(write.calendar).toBeUndefined();
    const result = applyLineWrite(plan(), write, { status: 'skipped' }, context);
    expect(result.installments[0].lines[0].status).toBe('skipped');
    expect(result.installments[1]).toEqual(plan().installments[1]);
  });

  it('reopening a line empties it and its installment’s closing', () => {
    const saved = plan();
    saved.installments[1] = { ...saved.installments[1], lines: [line(3, { status: 'executed', executedAmountEur: 300, executedQuantity: 3 })], confirmedAt: NOW, measurement: { measuredAt: NOW, classNotionalEur: {}, marketBaseEur: 1 } };
    const result = applyLineWrite(saved, { target: at(2), expectedRevision: 4 }, { status: 'planned' }, context);
    expect(result.installments[1].lines[0]).toEqual({ ...line(3), executedAmountEur: undefined, executedQuantity: undefined, transactionIds: undefined });
    expect(result.installments[1].confirmedAt).toBeUndefined();
    expect(result.installments[1].measurement).toBeUndefined();
  });

  it('a sale closes on its own, without the calendar', () => {
    const write = captureLineWrite(live(plan()), { kind: 'disposal', assetId: 'S' });
    const result = applyLineWrite(plan(), write, { status: 'executed', transactionIds: ['s1'], executedAmountEur: 510 }, context);
    expect(result.disposals[0]).toMatchObject({ status: 'executed', executedAmountEur: 510 });
    expect(result.installments).toEqual(plan().installments);
  });

  it('a plan saved before versions existed counts as version 0', () => {
    const old = plan({ revision: undefined });
    expect(applyLineWrite(old, { target: at(1), expectedRevision: 0 }, { status: 'skipped' }, context).revision).toBe(1);
  });

  it('refuses, whole, everything the reader did not see', () => {
    const write = captureLineWrite(live(plan()), at(2));
    const refused = (stored: AccumulationPlan, w: PlanLineWrite, sourceCashEur = 1100) => () => applyLineWrite(stored, w, bought, { sourceCashEur, now: NOW });
    expect(refused(plan({ revision: 5 }), write)).toThrow(CHANGED);
    expect(refused(plan({ status: 'cancelled' }), write)).toThrow(CHANGED);
    // The installment follows today's prices: without the calendar on screen its saved line would close blind.
    expect(refused(plan(), { ...write, calendar: undefined })).toThrow(CHANGED);
    expect(refused(plan(), write, 1000)).toThrow(/meno soldi di prima/);
    expect(refused(plan(), { ...write, calendar: { ...write.calendar!, installments: write.calendar!.installments.slice(0, 1) } })).toThrow(CHANGED);
    expect(refused(plan(), { ...write, target: { kind: 'installment', index: 2, positionId: 'gone' } })).toThrow(CHANGED);
  });
});

describe('case 17: the model saved by another window', () => {
  const assets = [asset('A', 1, 100), asset('B', 1, 100)];
  const model = (a: number, b: number) => ({ origin: 'manual' as const, weights: [{ assetId: 'A', targetPercentage: a }, { assetId: 'B', targetPercentage: b }] });
  const weights = () => (store.get('u1')!.weights as { targetPercentage: number }[]).map((w) => w.targetPercentage);
  beforeEach(() => store.clear());

  it('window 1 has 60/40 open, window 2 saves 70/30, window 1 replaces → refused, the model stays 70/30', async () => {
    await saveModelPortfolio('u1', model(60, 40), assets, null);
    await saveModelPortfolio('u1', model(70, 30), assets, 1);
    await expect(saveModelPortfolio('u1', model(50, 50), assets, 1)).rejects.toThrow('Il portafoglio modello è cambiato, ricarica la pagina.');
    expect(weights()).toEqual([70, 30]);
  });

  it('a model created meanwhile counts as a change; one without a version is version 0', async () => {
    store.set('u1', { userId: 'u1', ...model(60, 40) });
    await expect(saveModelPortfolio('u1', model(50, 50), assets, null)).rejects.toThrow(/portafoglio modello è cambiato/);
    await saveModelPortfolio('u1', model(50, 50), assets, 0);
    expect(weights()).toEqual([50, 50]);
  });
});
