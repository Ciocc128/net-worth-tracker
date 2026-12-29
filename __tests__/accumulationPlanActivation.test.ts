/**
 * «Attiva il piano» and «Salva bozza» against a model saved elsewhere (doc/accumulo-semplice/README.md § 5.4, case 17;
 * review of SP3, D1). The real services on a Firestore held in memory: a transaction's writes land together at its end,
 * or not at all, and a read after a write is refused as the SDK does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;
const mocks = vi.hoisted(() => ({ store: new Map<string, Record<string, unknown>>(), next: 0 }));
const { store } = mocks;

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  type Ref = { path: string; id: string };
  const snapshot = (ref: Ref) => ({ id: ref.id, exists: () => mocks.store.has(ref.path), data: () => mocks.store.get(ref.path) });
  return {
    collection: (_db: unknown, name: string) => ({ name }),
    doc: (parent: { name?: string }, name?: string, id?: string) => {
      const key = id ?? `new-${++mocks.next}`;
      return { id: key, path: `${name ?? parent.name}/${key}` };
    },
    query: (source: unknown) => source,
    where: () => null,
    deleteField: () => undefined,
    getDoc: async (ref: Ref) => snapshot(ref),
    getDocs: async ({ name }: { name: string }) => ({
      docs: [...mocks.store].filter(([path]) => path.startsWith(`${name}/`)).map(([path, data]) => ({ id: path.slice(name.length + 1), data: () => data })),
    }),
    runTransaction: async (_db: unknown, body: (tx: unknown) => Promise<unknown>) => {
      const writes: [string, Record<string, unknown>][] = [];
      const result = await body({
        get: async (ref: Ref) => {
          if (writes.length > 0) throw new Error('a read after a write');
          return snapshot(ref);
        },
        set: (ref: Ref, data: Record<string, unknown>) => writes.push([ref.path, data]),
        update: (ref: Ref, data: Record<string, unknown>) => writes.push([ref.path, { ...mocks.store.get(ref.path), ...data }]),
      });
      for (const [path, data] of writes) mocks.store.set(path, data);
      return result;
    },
  };
});

import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AccumulationPlanDraft } from '@/types/accumulationPlan';
import type { ModelWrite } from '@/lib/services/modelPortfolioService';
import { activateDraft, createDraftPlan, updateDraftPlan } from '@/lib/services/accumulationPlanService';

const asset = (id: string, quantity: number, assetClass = 'equity', currentPrice = 10) =>
  ({ id, userId: 'u', name: id, ticker: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice }) as Asset;
const allAssets = [asset('A', 60), asset('B', 40), asset('N', 0), asset('conto', 1000, 'cash', 1)];
const position = (ids: string, targetPercentage: number) => {
  const memberAssetIds = ids.split('+');
  return { id: `p${ids}`, label: ids, targetPercentage, memberAssetIds, buyAssetId: memberAssetIds[0] };
};
/** A replaced by N on the plan and on the model, over the model at 60 and 40 that the window had read. */
const draft: AccumulationPlanDraft = {
  name: 'P', startMonth: '2026-12', months: 2, liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 }, positions: [position('N+A', 60), position('B', 40)], disposals: [],
};
const model: ModelWrite = {
  expectedRevision: 0, allAssets,
  input: { weights: [{ assetId: 'N', targetPercentage: 60, memberAssetIds: ['N', 'A'] }, { assetId: 'B', targetPercentage: 40 }], origin: 'manual' },
};
const input = {
  allAssets, targets: {} as AssetAllocationTarget, compare: (() => ({ byAssetClass: {}, marketValue: 0 })) as never,
  deps: { valueOf: (a: Asset) => a.quantity * a.currentPrice, priceOf: (a: Asset) => a.currentPrice }, today: new Date('2026-12-10T12:00:00Z'),
};
const savedDraft = (): Data => ({ ...draft, userId: 'u', status: 'draft', positions: [position('A', 60), position('B', 40)], installments: [], revision: 3, createdAt: new Date(0), updatedAt: new Date(0) });
const everything = () => structuredClone([...store]);

beforeEach(() => {
  store.clear();
  for (const each of allAssets) store.set(`assets/${each.id}`, { ...each });
  store.set('modelPortfolios/u', { userId: 'u', origin: 'manual', revision: 0, weights: [{ assetId: 'A', targetPercentage: 60 }, { assetId: 'B', targetPercentage: 40 }] });
});
const savedElsewhere = () =>
  void store.set('modelPortfolios/u', { userId: 'u', origin: 'manual', revision: 1, weights: [{ assetId: 'A', targetPercentage: 70 }, { assetId: 'B', targetPercentage: 30 }] });

describe('a model saved elsewhere while the window is open', () => {
  it('D1, a new plan: refused twice, and nothing is written either time', async () => {
    savedElsewhere();
    const before = everything();
    await expect(activateDraft('u', null, draft, { ...input, model })).rejects.toThrow(/ricarica la pagina/);
    await expect(activateDraft('u', null, draft, { ...input, model })).rejects.toThrow(/ricarica la pagina/);
    expect(everything()).toEqual(before);
  });

  it('D1, over a saved draft: the draft keeps the instruments it had', async () => {
    store.set('accumulationPlans/p1', savedDraft());
    savedElsewhere();
    const before = everything();
    await expect(activateDraft('u', { planId: 'p1', expectedRevision: 3 }, draft, { ...input, model })).rejects.toThrow(/ricarica la pagina/);
    expect(everything()).toEqual(before);
  });

  it('a draft on the model’s weights is refused too, also when no instrument was changed', async () => {
    store.set('accumulationPlans/p1', savedDraft());
    savedElsewhere();
    const before = everything();
    await expect(updateDraftPlan('p1', draft, 3, { expectedRevision: 0 })).rejects.toThrow(/ricarica la pagina/);
    store.delete('accumulationPlans/p1');
    await expect(createDraftPlan('u', draft, { expectedRevision: 0 })).rejects.toThrow(/ricarica la pagina/);
    expect(everything()).toEqual(before.filter(([path]) => path !== 'accumulationPlans/p1'));
  });
});

describe('with the model as it was', () => {
  it('a new plan is written active, and the model with it', async () => {
    const id = await activateDraft('u', null, draft, { ...input, model });
    const plan = store.get(`accumulationPlans/${id}`)!;
    expect([plan.status, plan.positions, (plan.installments as unknown[]).length]).toEqual(['active', draft.positions, 2]);
    expect(store.get('modelPortfolios/u')).toMatchObject({ revision: 1, weights: model.input!.weights });
  });

  it('the saved draft becomes the active plan the window shows, one version up', async () => {
    store.set('accumulationPlans/p1', savedDraft());
    expect(await activateDraft('u', { planId: 'p1', expectedRevision: 3 }, { ...draft, months: 1 }, { ...input, model })).toBe('p1');
    const plan = store.get('accumulationPlans/p1')!;
    expect([plan.status, plan.revision, plan.months, plan.positions, (plan.installments as unknown[]).length]).toEqual(['active', 4, 1, draft.positions, 1]);
  });

  it('a draft changed elsewhere is refused, and so is a second open plan', async () => {
    store.set('accumulationPlans/p1', savedDraft());
    await expect(activateDraft('u', { planId: 'p1', expectedRevision: 2 }, draft, { ...input, model })).rejects.toThrow(/Il piano è cambiato/);
    await expect(activateDraft('u', null, draft, { ...input, model })).rejects.toThrow(/già un piano/);
    expect(store.get('modelPortfolios/u')).toMatchObject({ revision: 0 });
  });
});
