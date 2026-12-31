/** REN1 § 2. A valuation pair owns all intervening months, even those without trades. */
import type { Asset, MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PortfolioBoundaryFlow, PortfolioFlowSource } from '@/types/performance';
import { hasAssetBreakdown } from './snapshotAssetBreakdown';
import { monthKeyOf } from './cashFlowMap';
import { italyMonthLabel, monthIndex, monthFromIndex } from './expenseTotals';
import { EPSILON, sortTransactionsForReplay } from './assetTransactionUtils';
import { getItalyDateIso } from './dateHelpers';
import { toCents } from './cents';

interface Event {
  trade: AssetTransaction;
  day: string;
  month: string;
  before: number;
  after: number;
}

export interface LedgerIndex {
  events: Event[];
  coveredFrom: Map<string, string>;
}

export function indexLedger(trades: AssetTransaction[]): LedgerIndex {
  const coveredFrom = new Map<string, string>();
  const units = new Map<string, number>();
  const events: Event[] = [];
  const seen = new Map<string, AssetTransaction>();
  for (const trade of sortTransactionsForReplay(trades)) {
    const { assetId, quantity } = trade;
    const key = JSON.stringify([trade.userId, trade.id]);
    if (trade.id && seen.has(key)) {
      if (JSON.stringify(seen.get(key)) !== JSON.stringify(trade)) throw new Error('Conflicting versions of a trade');
      continue;
    }
    seen.set(key, trade);
    const before = units.get(assetId) ?? 0;
    // Replay quantities only. Imported partial histories may start with a sale.
    const after = trade.type === 'adjustment' || trade.isBaseline ? quantity
      : before + (trade.type === 'buy' ? quantity : -quantity);
    units.set(assetId, after);
    const month = monthKeyOf(trade.date);
    if (!coveredFrom.has(assetId)) coveredFrom.set(assetId, month);
    events.push({ trade, before, after, month, day: getItalyDateIso(trade.date) });
  }
  return { coveredFrom, events };
}

interface Position { units: number; total: number; native: number }

function positions(snapshot: MonthlySnapshot) {
  const result = new Map<string, Position>();
  for (const row of snapshot.byAsset ?? []) {
    const current = result.get(row.assetId) ?? { units: 0, total: 0, native: 0 };
    current.units += Number.isFinite(row.quantity) ? row.quantity : NaN;
    current.total += Number.isFinite(row.totalValue) ? row.totalValue : NaN;
    current.native += row.quantity * row.price;
    result.set(row.assetId, current);
  }
  return result;
}

export function snapshotUnitEur(position: Position | undefined): number | null {
  if (!position || !Number.isFinite(position.units) || !position.units) return null;
  const unit = position.total / position.units;
  return Number.isFinite(unit) ? unit : null;
}

function completeCycle(events: Event[]) {
  // Unobserved does not imply empty. A round trip on an existing holding is not a zero-to-zero cycle.
  if (!events.length || !Number.isFinite(events[0].before) || Math.abs(events[0].before) > EPSILON) return false;
  let units = 0;
  let started = false;
  let reset = false;
  for (const { trade } of events) {
    if (trade.isBaseline) return false;
    if (trade.type === 'adjustment') {
      if (!started) return false;
      reset = true;
      units = trade.quantity;
    } else {
      started = true;
      reset = false;
      units += trade.type === 'buy' ? trade.quantity : -trade.quantity;
    }
    if (units < -EPSILON) return false;
  }
  return started && !reset && Math.abs(units) <= EPSILON;
}

export interface SecurityLeg {
  assetId: string;
  cents: number;
  month: string;
  day?: string;
  tradeId?: string;
}

export interface IntervalPlan {
  opening: string;
  closing: string;
  months: string[];
  measured: boolean;
  estimated: boolean;
  openingDetail: boolean;
  purchases: Map<string, string>;
  legs: SecurityLeg[];
  missingMoney: boolean;
  fx: { assetId: string; name: string; month: string; currency: string }[];
  unknownAssets: string[];
  unobserved: string[];
  unknownCurrency: boolean;
  unlinkedTrade: boolean;
}

export interface BoundaryPlan {
  intervals: IntervalPlan[];
  firstObserved: Map<string, string>;
  accounts: Set<string>;
  flows: PortfolioBoundaryFlow[];
}

/** One advancing cursor includes pre-window replay without assigning its trades to the first pair. */
export function planBoundaryFlows(
  snapshots: MonthlySnapshot[], excluded: Set<string>, ledger: LedgerIndex, opaque: Set<string>,
  subset: boolean, assets: Asset[] = []
): BoundaryPlan {
  const cards = new Map(assets.map(a => [a.id, a]));
  const ordered = [...snapshots].sort((a, b) => monthIndex(a) - monthIndex(b));
  const intervals: IntervalPlan[] = [];
  const flows: PortfolioBoundaryFlow[] = [];
  const firstObserved = new Map<string, string>();
  const held = new Map<string, number>();
  let cursor = 0;
  let before = new Map<string, Position>();
  for (const [i, current] of ordered.entries()) {
    const closing = italyMonthLabel(current);
    const after = positions(current);
    for (const [id, position] of after) {
      if (position.units > EPSILON && !firstObserved.has(id)) firstObserved.set(id, closing);
    }
    const byId = new Map<string, Event[]>();
    while (cursor < ledger.events.length && ledger.events[cursor].month <= closing) {
      const event = ledger.events[cursor++];
      const id = event.trade.assetId;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id)!.push(event);
      held.set(id, event.after);
    }
    if (i === 0) {
      before = after;
      continue;
    }
    const previous = ordered[i - 1];
    const opening = italyMonthLabel(previous);
    if (opening >= closing) throw new Error('Duplicate performance valuation month');
    const months = Array.from({ length: monthIndex(current) - monthIndex(previous) },
      (_, j) => italyMonthLabel(monthFromIndex(monthIndex(previous) + j + 1)));
    const openingDetail = hasAssetBreakdown(previous);
    const detailed = openingDetail && hasAssetBreakdown(current);
    const pair: IntervalPlan = {
      opening, closing, months, openingDetail, measured: subset && detailed, estimated: subset && !detailed,
      purchases: new Map(), legs: [], fx: [], unknownAssets: [], unobserved: [], missingMoney: false, unknownCurrency: false, unlinkedTrade: false,
    };
    intervals.push(pair);
    let fromLedger = false;
    let fromQuantities = false;
    for (const id of new Set([...before.keys(), ...after.keys(), ...byId.keys()])) {
      if (excluded.has(id)) continue;
      const start = before.get(id)?.units ?? 0;
      const end = after.get(id)?.units ?? 0;
      const events = byId.get(id) ?? [];
      const real = events.filter(e => !e.trade.isBaseline && e.trade.type !== 'adjustment');
      if (detailed && Math.abs(start) <= EPSILON && Math.abs(end) <= EPSILON) {
        if (!real.length || !completeCycle(events)) {
          if (real.length) pair.unobserved.push(id);
          continue;
        }
      }
      const buy = real.find(e => e.trade.type === 'buy');
      if (buy) pair.purchases.set(id, buy.day);
      if (!pair.measured) continue;
      const card = cards.get(id);
      if (!card && real.length) pair.unknownAssets.push(id);
      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        if (!opaque.has(id)) pair.missingMoney = true;
        continue;
      }
      const covered = (ledger.coveredFrom.get(id) ?? '~') <= closing && card?.type !== 'cash';
      let delta = end - start;
      if (covered) {
        const baseline = events.find(e => e.trade.isBaseline);
        const openingUnits = events[0]?.before ?? held.get(id) ?? 0;
        const net = real.reduce((sum, { trade }) => sum + (trade.type === 'buy' ? trade.quantity : -trade.quantity), 0);
        // Observed units can lag a closed trade or reflect a split. Only replay can prove older units.
        if (Math.abs(start) <= EPSILON && end > EPSILON) {
          delta = openingUnits > EPSILON || baseline ? (held.get(id) ?? 0) - net : 0;
        } else {
          delta = baseline ? baseline.trade.quantity - start : 0;
        }
        fromLedger ||= real.length > 0 || Math.abs(start) > EPSILON;
        for (const { trade, day, month } of real) {
          if (!trade.linkedCashAssetId) pair.unlinkedTrade = true;
          const principal = trade.quantity * trade.priceEur;
          const cents = toCents((trade.type === 'buy' ? principal : -principal) + (trade.fees ?? 0));
          if (!Number.isSafeInteger(cents) || !Number.isFinite(trade.priceEur)) pair.missingMoney = true;
          else pair.legs.push({ assetId: id, month, day, tradeId: trade.id, cents });
        }
      }
      if (opaque.has(id) || Math.abs(delta) <= EPSILON) continue;
      fromQuantities = true;
      const reference = Math.abs(end) > EPSILON ? after.get(id) : before.get(id);
      const unit = snapshotUnitEur(reference);
      if (unit === null || !Number.isSafeInteger(toCents(delta * unit))) {
        pair.missingMoney = true;
        continue;
      }
      if (!card?.currency) pair.unknownCurrency = true;
      if (card?.currency && card.currency !== 'EUR' && reference &&
          Math.abs(unit - reference.native / reference.units / (card.currency === 'GBp' ? 100 : 1)) < EPSILON) {
        pair.fx.push({ assetId: id, name: card.name, currency: card.currency, month: reference === after.get(id) ? closing : opening });
      }
      pair.legs.push({ assetId: id, month: closing, cents: toCents(delta * unit) });
    }
    if (pair.measured) {
      const source: PortfolioFlowSource = fromLedger ? fromQuantities ? 'mixed' : 'ledger' : 'quantities';
      const totals = new Map<string, number>();
      for (const leg of pair.legs) totals.set(leg.month, (totals.get(leg.month) ?? 0) + leg.cents);
      for (const month of months) flows.push({ month, amount: (totals.get(month) ?? 0) / 100, source });
    }
    before = after;
  }
  const accounts = new Set(assets.filter(a => a.type === 'cash' && !excluded.has(a.id)).map(a => a.id));
  return { intervals, firstObserved, flows, accounts };
}

export function buildPortfolioBoundaryFlows(
  snapshots: MonthlySnapshot[], excludedAssetIds: string[], trades: AssetTransaction[] = [], opaqueAssetIds: string[] = []
): PortfolioBoundaryFlow[] {
  return planBoundaryFlows(snapshots, new Set(excludedAssetIds), indexLedger(trades), new Set(opaqueAssetIds), true).flows;
}

export function computeMonthlyPortfolioFlow(previous: MonthlySnapshot, current: MonthlySnapshot,
  excluded: Set<string>, ledger = indexLedger([]), opaque = new Set<string>()) {
  const plan = planBoundaryFlows([previous, current], excluded, ledger, opaque, true);
  const amount = plan.intervals[0].missingMoney ? null : plan.flows.reduce((sum, f) => sum + f.amount, 0);
  return { amount, source: plan.flows[0]?.source ?? 'quantities' };
}
