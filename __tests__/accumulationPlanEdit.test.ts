/**
 * The plan's weights in its window (doc/accumulo-semplice/README.md § 5.5): the source, the changes of instrument on
 * plan and model together, the sales. Weights are round and worked out by hand.
 */
import { describe, expect, it } from 'vitest';
import type { Asset } from '@/types/assets';
import type { ModelPortfolio, ModelPortfolioWeight } from '@/types/modelPortfolio';
import type { AccumulationPlan, PlanDisposal, PlanPosition } from '@/types/accumulationPlan';
import type { AssetTransaction } from '@/types/assetTransactions';
import { diffRevisionDisposals, type PlanDeps } from '@/lib/utils/accumulationPlanUtils';
import { matchPlanExecutions, salesToConfirm } from '@/lib/utils/accumulationPlanMatching';
import { comparePlanToModel, validateModelWeights } from '@/lib/utils/modelPortfolio';
import {
  applyEdit,
  availableSources,
  changeSource,
  hasNothingToBuy,
  isUnchangedSale,
  lockedSales,
  moveSale,
  openPlanEdit,
  positionsOf,
  replaceInstrument,
  separateInstruments,
  setSale,
  type PlanEdit,
  type PlanEditContext,
} from '@/lib/utils/accumulationPlanEdit';

const deps: PlanDeps = { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice };
const asset = (id: string, quantity: number, assetClass: Asset['assetClass'] = 'equity') =>
  ({ id, name: `Nome ${id}`, ticker: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice: 10 }) as Asset;
/** A 600 €, B 300 €, C 100 €, N never bought, the account. */
const assets = [asset('A', 60), asset('B', 30), asset('C', 10), asset('N', 0), asset('conto', 5000, 'cash')];
const byId = new Map(assets.map((a) => [a.id, a]));

const position = (ids: string, targetPercentage: number, id = `p${ids}`): PlanPosition => {
  const memberAssetIds = ids.split('+');
  return { id, label: `Nome ${memberAssetIds[0]}`, targetPercentage, memberAssetIds, buyAssetId: memberAssetIds[0] };
};
const row = (ids: string, targetPercentage: number, extra: Partial<ModelPortfolioWeight> = {}): ModelPortfolioWeight => {
  const members = ids.split('+');
  return { assetId: members[0], targetPercentage, ...(members.length > 1 ? { memberAssetIds: members } : {}), ...extra };
};
const model = (...weights: ModelPortfolioWeight[]) => ({ userId: 'u', weights, origin: 'manual', updatedAt: new Date(0) }) as ModelPortfolio;

function context(extra: Partial<PlanEditContext> = {}): PlanEditContext {
  let n = 0;
  return { plan: null, model: null, allAssets: assets, deps, newId: () => `n${++n}`, ...extra };
}
const plan = (positions: PlanPosition[], disposals: PlanDisposal[] = []) => ({ positions, disposals });
/** «A+C 40 · B 60», the buyer first. */
const read = (edit: PlanEdit) =>
  positionsOf(edit)
    .map((p) => `${[p.buyAssetId, ...p.memberAssetIds.filter((id) => id !== p.buyAssetId)].join('+')} ${Math.round(p.targetPercentage * 100) / 100}`)
    .join(' · ');
const readModel = (edit: PlanEdit) => (edit.model ?? []).map((w) => `${(w.memberAssetIds ?? [w.assetId]).join('+')} ${w.targetPercentage}${w.candidate ? '?' : ''}`).join(' · ');

describe('where the weights come from', () => {
  it('a new plan takes the model; a held instrument outside it stays at 0', () => {
    const edit = openPlanEdit(context({ model: model(row('A', 70), row('B', 30)) }));
    expect(edit.source).toBe('model');
    expect(read(edit)).toBe('A 70 · B 30 · C 0');
    expect(availableSources(context({ model: model(row('A', 100)) }))).toEqual(['model']);
  });

  it('without a model a new plan starts from today’s weights: 600, 300 and 100 €', () => {
    const edit = openPlanEdit(context());
    expect([edit.source, edit.own]).toEqual(['own', 'today']);
    expect(read(edit)).toBe('A 60 · B 30 · C 10');
  });

  it('with cash only and no model there is no source: the model comes first', () => {
    const cashOnly = context({ allAssets: [asset('conto', 5000, 'cash')] });
    expect(availableSources(cashOnly)).toEqual([]);
    expect(openPlanEdit(cashOnly).composition).toEqual([]);
    // A model of candidates at 0 has no weights either.
    expect(availableSources({ ...cashOnly, model: model(row('N', 0, { candidate: true })) })).toEqual([]);
  });

  it('a plan with weights of its own opens on them, and both sources are offered', () => {
    const ctx = context({ plan: plan([position('A', 50), position('B', 40), position('C', 10)]), model: model(row('A', 70), row('B', 30)) });
    const edit = openPlanEdit(ctx);
    expect(edit.source).toBe('own');
    expect(edit.composition).toEqual(ctx.plan!.positions);
    expect(availableSources(ctx)).toEqual(['model', 'own']);
    expect(read(changeSource(edit, 'model', ctx))).toBe('A 70 · B 30 · C 0');
    expect(openPlanEdit(ctx, true).source).toBe('model');
  });

  it('a plan with the model’s weights opens on the model, also after a whole sale rescaled them', () => {
    const saved = model(row('A', 60), row('B', 20), row('C', 20));
    expect(openPlanEdit(context({ plan: plan([position('A', 60), position('B', 20), position('C', 20)]), model: saved })).source).toBe('model');
    const sale: PlanDisposal = { assetId: 'C', estimatedProceedsEur: 100, status: 'planned' };
    const edit = openPlanEdit(context({ plan: plan([position('A', 75), position('B', 25)], [sale]), model: saved }));
    expect(edit.source).toBe('model');
    expect(read(edit)).toBe('A 75 · B 25');
  });

  it('a group in one and not in the other is a weight of its own', () => {
    const ctx = context({ plan: plan([position('A', 60), position('B', 30), position('C', 10)]), model: model(row('A+C', 70), row('B', 30)) });
    expect(openPlanEdit(ctx).source).toBe('own');
    expect(read(openPlanEdit(ctx, true))).toBe('A+C 70 · B 30');
  });

  it('an instrument bought after the plan was saved joins it at 0', () => {
    expect(read(openPlanEdit(context({ plan: plan([position('A', 60), position('B', 40)]) })))).toBe('A 60 · B 40 · C 0');
  });

  it('a calculation’s weights stay the only source', () => {
    const ctx = context({ seed: { positions: [position('A', 100)] }, model: model(row('B', 100)) });
    expect(availableSources(ctx)).toEqual(['own']);
    expect([openPlanEdit(ctx).own, read(openPlanEdit(ctx))]).toEqual(['seed', 'A 100 · B 0 · C 0']);
  });
});

describe('«Sostituisci» and «Separa» on plan and model', () => {
  const ctx = context({ model: model(row('A', 60), row('N', 0, { candidate: true }), row('B', 30), row('C', 10)) });

  it('with the model as source both change, and stay equal', () => {
    const opened = openPlanEdit(ctx);
    const target = opened.composition.find((p) => p.buyAssetId === 'B')!;
    const replaced = replaceInstrument(opened, target.id, 'N', assets, () => 'x');
    expect(read(replaced)).toBe('A 60 · N+B 30 · C 10');
    // N was in the model at 0, to evaluate: one row, no longer a candidate, because the group holds shares.
    expect(readModel(replaced)).toBe('A 60 · N+B 30 · C 10');
    expect(replaced.modelChanged).toBe(true);
    expect(comparePlanToModel(positionsOf(replaced), { weights: replaced.model! }).count).toBe(0);
    expect(validateModelWeights(replaced.model!, byId)).toBeNull();
  });

  it('with the plan’s own weights the model is left alone', () => {
    const own = openPlanEdit(context({ plan: plan([position('A', 50), position('B', 40), position('C', 10)]), model: ctx.model }));
    const replaced = replaceInstrument(own, 'pB', 'N', assets, () => 'x');
    expect(read(replaced)).toBe('A 50 · N+B 40 · C 10');
    expect(replaced.modelChanged).toBe(false);
    expect(replaced.model).toBe(ctx.model!.weights);
  });

  it('replaced by an instrument already in the plan: one position, the weights added, the buyer’s id', () => {
    const opened = openPlanEdit(ctx);
    const idOf = (id: string) => opened.composition.find((p) => p.buyAssetId === id)!.id;
    const merged = replaceInstrument(opened, idOf('C'), 'A', assets);
    expect(read(merged)).toBe('B 30 · A+C 70');
    expect(positionsOf(merged).find((p) => p.buyAssetId === 'A')!.id).toBe(idOf('A'));
    expect(readModel(merged)).toBe('A+C 70 · N 0? · B 30');
    expect(comparePlanToModel(positionsOf(merged), { weights: merged.model! }).count).toBe(0);
  });

  it('refused when the other instrument sits in a group of others', () => {
    const grouped = openPlanEdit(context({ model: model(row('A+C', 70), row('B', 30)) }));
    const b = grouped.composition.find((p) => p.buyAssetId === 'B')!;
    expect(replaceInstrument(grouped, b.id, 'C', assets)).toBe(grouped);
  });

  it('a group’s buyer gives way to another member', () => {
    const grouped = openPlanEdit(context({ model: model(row('A+C', 70), row('B', 30)) }));
    const swapped = replaceInstrument(grouped, grouped.composition[0].id, 'C', assets, () => 'x');
    expect(read(swapped)).toBe('C+A 70 · B 30');
    expect(readModel(swapped)).toBe('C+A 70 · B 30');
  });

  it('«Separa»: 600 € and 100 € share 70 % as 60 and 10', () => {
    const grouped = openPlanEdit(context({ model: model(row('A+C', 70), row('B', 30)) }));
    const split = separateInstruments(grouped, grouped.composition[0].id, assets, deps, () => 'x');
    expect(read(split)).toBe('A 60 · C 10 · B 30');
    expect(readModel(split)).toBe('A 60 · C 10 · B 30');
    expect(split.modelChanged).toBe(true);
  });

  it('«Separa» to the cent, the rounding on the buyer', () => {
    // 10 % on 600 € and 100 €: C takes 1,428… → 1,42, the buyer the remaining 8,58.
    const grouped = openPlanEdit(context({ model: model(row('A+C', 10), row('B', 90)) }));
    const split = separateInstruments(grouped, grouped.composition[0].id, assets, deps, () => 'x');
    expect(read(split)).toBe('A 8.58 · C 1.42 · B 90');
    expect(comparePlanToModel(positionsOf(split), { weights: split.model! }).count).toBe(0);
    expect(validateModelWeights(split.model!, byId)).toBeNull();
  });

  it('a group of the plan the model keeps apart comes apart with the model’s weights', () => {
    const own = context({ plan: plan([position('A+C', 50), position('B', 50)]), model: model(row('A', 20), row('C', 50), row('B', 30)) });
    const opened = openPlanEdit(own, true);
    expect(read(opened)).toBe('B 30 · A 20 · C 50');
    expect(opened.modelChanged).toBe(false);
  });

  it('changing source drops the changes of instrument and keeps the sales', () => {
    const both = context({ plan: plan([position('A', 50), position('B', 40), position('C', 10)]), model: ctx.model });
    let edit = openPlanEdit(both, true);
    edit = replaceInstrument(edit, 'pB', 'N', assets, () => 'x');
    edit = setSale(edit, byId.get('A')!, { quantity: 5 }, deps);
    const back = changeSource(edit, 'own', both);
    expect(read(back)).toBe('A 50 · B 40 · C 10');
    expect([back.modelChanged, back.model, back.disposals.length]).toEqual([false, ctx.model!.weights, 1]);
  });
});

describe('sales', () => {
  const opened = () => openPlanEdit(context({ plan: plan([position('A', 50), position('B', 30), position('C', 20)]) }));

  it('sold whole: its 20 points go to the others in proportion, and «Tieni» gives them back', () => {
    const sold = setSale(opened(), byId.get('C')!, {}, deps);
    expect(read(sold)).toBe('A 62.5 · B 37.5');
    expect(sold.disposals).toEqual([{ assetId: 'C', estimatedProceedsEur: 100, status: 'planned' }]);
    expect(positionsOf(setSale(sold, byId.get('C')!, null, deps))).toEqual(opened().composition);
  });

  it('in part: the weights do not move', () => {
    const sold = setSale(opened(), byId.get('C')!, { quantity: 3.7 }, deps);
    expect(read(sold)).toBe('A 50 · B 30 · C 20');
    expect(sold.disposals).toEqual([{ assetId: 'C', quantity: 3, estimatedProceedsEur: 30, status: 'planned' }]);
    expect(setSale(sold, byId.get('C')!, { quantity: 0 }, deps).disposals).toEqual([]);
  });

  it('a saved sale keeps its month while it stays as it was; with other shares it is a new one, in the first month', () => {
    const saved: PlanDisposal = { assetId: 'C', quantity: 2, monthIndex: 4, estimatedProceedsEur: 20, status: 'planned' };
    const edit = openPlanEdit(context({ plan: plan([position('A', 80), position('B', 20)], [saved]) }));
    const other = setSale(edit, byId.get('C')!, { quantity: 5 }, deps).disposals;
    expect([other[0].quantity, other[0].monthIndex]).toEqual([5, undefined]);
    // AL11, as the revision writes it: the saved one off, the new one entered.
    expect(diffRevisionDisposals({ disposals: [saved] }, other)).toMatchObject({ removedDisposalAssetIds: ['C'], newDisposals: other, movedDisposalMonthIndexes: {} });
    // Taken back and made again as it was: the same saved sale, not one moved to the first month.
    const again = setSale(setSale(edit, byId.get('C')!, null, deps), byId.get('C')!, { quantity: 2 }, deps);
    expect(again.disposals[0].monthIndex).toBe(4);
    expect([isUnchangedSale(again, again.disposals[0]), isUnchangedSale(again, { ...saved, quantity: 5 })]).toEqual([true, false]);
    expect(moveSale(edit, 'C', 6).disposals[0].monthIndex).toBe(6);
  });

  it('a group whose buyer is sold whole keeps its other member and buys nothing', () => {
    const sale: PlanDisposal = { assetId: 'A', estimatedProceedsEur: 600, status: 'planned' };
    const edit = openPlanEdit(context({ plan: plan([position('A+C', 50), position('B', 50)], [sale]) }));
    expect(read(edit)).toBe('C 0 · B 100');
  });

  it('nothing with a weight is left: the weights stay at 0, for the window to say so', () => {
    const edit = setSale(openPlanEdit(context({ plan: plan([position('A', 100)]) })), byId.get('A')!, {}, deps);
    expect(read(edit)).toBe('B 0 · C 0');
  });

  it('a sale already in Movimenti is locked, and an executed one is not in the window', () => {
    const disposals: PlanDisposal[] = [
      { assetId: 'A', estimatedProceedsEur: 1, status: 'executed' },
      { assetId: 'B', estimatedProceedsEur: 1, status: 'planned', transactionIds: ['t'] },
      { assetId: 'C', estimatedProceedsEur: 1, status: 'planned' },
    ];
    expect([...lockedSales({ disposals }, new Map())]).toEqual(['A', 'B']);
    expect(openPlanEdit(context({ plan: plan([position('A', 100)], disposals) })).disposals.map((d) => d.assetId)).toEqual(['B', 'C']);
  });

  it('review D4: a sale found in Movimenti and still to confirm is locked too, until its proposal is turned down', () => {
    const saved = {
      ...plan([position('A', 100)], [{ assetId: 'A', quantity: 3, monthIndex: 2, estimatedProceedsEur: 30, status: 'planned' }]),
      id: 'p', startMonth: '2026-11', months: 3, liquidity: { sourceCashAssetIds: [], reserveEur: 0, monthlyInflowEur: 0 }, installments: [], activatedAt: new Date('2026-11-01'),
    } as unknown as AccumulationPlan;
    const date = new Date('2026-11-10T12:00:00Z');
    const sold = { id: 't', assetId: 'A', type: 'sell', date, createdAt: date, quantity: 3, pricePerUnit: 10, priceEur: 10 } as AssetTransaction;
    const matches = (ignored?: Set<string>) => matchPlanExecutions(saved, [sold], date, false, ignored);
    expect([...lockedSales(saved, salesToConfirm(matches().matches))]).toEqual(['A']);
    const [key] = Object.keys(matches().lineStates);
    expect([...lockedSales(saved, salesToConfirm(matches(new Set([key])).matches))]).toEqual([]);
  });

  it('review B6: a skipped sale is no longer to do', () => {
    const skipped: PlanDisposal = { assetId: 'A', quantity: 3, estimatedProceedsEur: 30, status: 'skipped' };
    expect(openPlanEdit(context({ plan: plan([position('A', 100)], [skipped]) })).disposals).toEqual([]);
  });

  it('review B3: with everything sold there is nothing to buy; a draft saved so gets today’s weights back', () => {
    const all = [byId.get('A')!, byId.get('B')!, byId.get('C')!].reduce((edit, held) => setSale(edit, held, {}, deps), openPlanEdit(context()));
    expect(hasNothingToBuy(positionsOf(all))).toBe(true);
    expect(hasNothingToBuy(positionsOf(openPlanEdit(context())))).toBe(false);
    let again = openPlanEdit(context({ plan: plan(positionsOf(all), all.disposals) }));
    for (const id of ['A', 'B', 'C']) again = setSale(again, byId.get(id)!, null, deps);
    expect(read(again)).toBe('A 60 · B 30 · C 10');
  });
});

it('an instrument just created is named once the portfolio is read', () => {
  const edit = replaceInstrument(openPlanEdit(context({ plan: plan([position('A', 100)]) })), 'pA', 'nuovo', assets, () => 'x');
  const draft = { name: 'P', startMonth: '2026-11', months: 1, liquidity: { sourceCashAssetIds: [], reserveEur: 0, monthlyInflowEur: 0 }, positions: [], disposals: [] };
  expect(applyEdit(draft, edit, byId).positions[0].label).toBe('nuovo');
  expect(applyEdit(draft, edit, new Map([...byId, ['nuovo', asset('nuovo', 0)]])).positions[0].label).toBe('Nome nuovo');
});

it('a plan’s group that crosses one of the model’s gives way: B+C against A+B', () => {
  const crossing = model(row('A+B', 60), row('C', 40));
  const edit = changeSource(openPlanEdit(context({ plan: plan([position('A', 50), position('B+C', 50)]), model: crossing })), 'model', context({ plan: plan([position('A', 50), position('B+C', 50)]), model: crossing }));
  expect(read(edit)).toBe('A+B 60 · C 40');
  // «Separa» shares A+B's own 60 by value (600 and 300 €), and C keeps its row.
  expect(readModel(separateInstruments(edit, edit.composition[0].id, assets, deps))).toBe('A 40 · B 20 · C 40');
});

describe('review of SP3: the weights', () => {
  it('D2: over a model with B alone, a plan that buys A for A+B opens on its own, and taking the model buys B', () => {
    const ctx = context({ plan: plan([position('A+B', 100)]), model: model(row('B', 100)) });
    expect(openPlanEdit(ctx).source).toBe('own');
    const taken = changeSource(openPlanEdit(ctx), 'model', ctx);
    expect(positionsOf(taken).filter((p) => p.targetPercentage > 0).map((p) => [p.buyAssetId, p.memberAssetIds, p.targetPercentage])).toEqual([['B', ['B'], 100]]);
  });

  it('D2: the same group with another buyer takes the model’s', () => {
    const ctx = context({ plan: plan([position('A+B', 100)]), model: model(row('B+A', 100)) });
    expect(openPlanEdit(ctx).source).toBe('own');
    expect(positionsOf(changeSource(openPlanEdit(ctx), 'model', ctx))[0].buyAssetId).toBe('B');
  });

  it('D3: one cent of weight is a difference: 59,99 and 40,01 stay', () => {
    const ctx = context({ plan: plan([position('A', 59.99), position('B', 40.01)]), model: model(row('A', 60), row('B', 40)) });
    expect(openPlanEdit(ctx).source).toBe('own');
    expect(read(openPlanEdit(ctx))).toBe('A 59.99 · B 40.01 · C 0');
  });

  it('B1: «Separa» keeps 10,02 whole when the buyer is worth nothing and four members round up', () => {
    const universe = [asset('A', 0), ...['B', 'C', 'D', 'E'].map((id) => asset(id, 10)), asset('F', 90)];
    const opened = openPlanEdit(context({ allAssets: universe, model: model(row('A+B+C+D+E', 10.02), row('F', 89.98)) }));
    const split = separateInstruments(opened, opened.composition.find((p) => p.buyAssetId === 'A')!.id, universe, deps);
    expect(read(split)).toBe('A 0.02 · B 2.5 · C 2.5 · D 2.5 · E 2.5 · F 89.98');
    expect(validateModelWeights(split.model!, new Map(universe.map((a) => [a.id, a])))).toBeNull();
  });

  it('B2: a group nobody holds keeps its members, so none of them can take another’s place', () => {
    const universe = [asset('A', 0), asset('N', 0), asset('B', 40)];
    const opened = openPlanEdit(context({ allAssets: universe, model: model(row('A+N', 60, { candidate: true }), row('B', 40)) }));
    expect(read(opened)).toBe('B 40 · A+N 60');
    const b = opened.composition.find((p) => p.buyAssetId === 'B')!;
    expect(replaceInstrument(opened, b.id, 'N', universe)).toBe(opened);
  });

  it('B2: an instrument that takes a place leaves its old group in the model with that group’s weight', () => {
    // N sits in the model's A+N, but the plan does not know it: the row stays, without N.
    const universe = [asset('A', 10), asset('N', 0), asset('B', 40)];
    const opened = openPlanEdit(context({ allAssets: universe, model: model(row('A', 60), row('B', 40)) }));
    const edit = { ...opened, model: [row('N+A', 60), row('B', 40)] };
    const replaced = replaceInstrument(edit, opened.composition.find((p) => p.buyAssetId === 'B')!.id, 'N', universe);
    expect(readModel(replaced)).toBe('A 60 · N+B 40');
  });
});

/** Any order of gestures, on 300 invented plans (fixed seed): no weight is lost, no instrument is left out or doubled. */
it('300 random sequences: weights still make 100, on plan and model, and every instrument has one place', () => {
  let state = 7;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const universe = ['A', 'B', 'C', 'D', 'E'].map((id, i) => asset(id, (i + 1) * 10)).concat(asset('N', 0));
  const sum = (weights: { targetPercentage: number }[]) => weights.reduce((total, w) => total + w.targetPercentage, 0);
  const bought = (positions: PlanPosition[]) =>
    positions.filter((p) => p.targetPercentage > 0).map((p) => `${p.buyAssetId} ${[...p.memberAssetIds].sort().join('+')} ${p.targetPercentage.toFixed(5)}`).sort();
  let changes = 0;
  let kept = 0;
  let empty = 0;
  for (let run = 0; run < 300; run++) {
    const cut = 10 + Math.floor(random() * 50);
    const saved = random() < 0.5 ? model(row('A+B', cut), row('C', 90 - cut), row('D', 10)) : model(row('A', cut), row('B', 90 - cut), row('C+D', 10));
    const own = random() < 0.5 ? null : plan([position('A', 50), position('B+C', 30), position('D', 20)]);
    const ctx = context({ plan: own, model: saved, allAssets: universe });
    let edit = openPlanEdit(ctx);
    for (let step = 0; step < 8; step++) {
      const at = pick(edit.composition);
      const gesture = Math.floor(random() * 5);
      if (gesture === 0) edit = replaceInstrument(edit, at.id, pick(universe).id, universe, ctx.newId);
      if (gesture === 1) edit = separateInstruments(edit, at.id, universe, deps, ctx.newId);
      if (gesture === 2) edit = setSale(edit, pick(universe.slice(0, 5)), {}, deps);
      if (gesture === 3) edit = setSale(edit, pick(universe.slice(0, 5)), null, deps);
      if (gesture === 4 && step === 4) edit = changeSource(edit, pick(availableSources(ctx)), ctx);

      const positions = positionsOf(edit);
      const sold = edit.disposals.map((d) => d.assetId);
      // Zero only when every instrument that weighs is sold: the window then refuses to save.
      const soldIds = new Set(edit.disposals.map((d) => d.assetId));
      const allSold = edit.composition.every((p) => p.targetPercentage === 0 || soldIds.has(p.buyAssetId));
      expect(hasNothingToBuy(positions)).toBe(allSold);
      expect(sum(positions)).toBeCloseTo(allSold ? 0 : 100, 6);
      // Saved and reopened: the same purchases, whatever source the window opens on.
      if (!allSold) {
        const reopened = openPlanEdit({ ...ctx, plan: plan(positions, edit.disposals), model: { ...saved, weights: edit.model! } });
        expect(bought(positionsOf(reopened))).toEqual(bought(positions));
        kept++;
      } else empty++;
      const placed = [...positions.flatMap((p) => p.memberAssetIds), ...sold];
      expect(new Set(placed).size).toBe(placed.length);
      expect(universe.slice(0, 5).filter((a) => !placed.includes(a.id))).toEqual([]);
      expect(sum(edit.model!)).toBeCloseTo(100, 6);
      if (edit.source === 'model') expect(comparePlanToModel(edit.composition, { ...saved, weights: edit.model! }).count).toBe(0);
      if (edit.modelChanged) changes++;
    }
  }
  expect(changes).toBeGreaterThan(100);
  expect([kept > 100, empty > 0]).toEqual([true, true]);
});
