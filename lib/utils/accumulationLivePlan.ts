/**
 * accumulationLivePlan — the live calendar (doc/accumulo-semplice/README.md § 5.1–5.3, D-SP1, D-SP9–11, D-SP19).
 *
 * `resolveLivePlan` returns the saved plan with its REWRITABLE installments recomputed on today's prices and
 * portfolio. It is the one source of the month's installment, the chain, the verdicts, the calendar and the
 * trajectory, so no two surfaces can print different figures. It writes nothing: the service saves these
 * installments with the first line the reader closes.
 *
 * Pure: `today` and the ledger arrive as parameters.
 */
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { RebalanceBand } from './allocationUtils';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { AccumulationPlan, Installment, InstallmentLine, PlanDisposal, PlanLiquidity, PlanPosition } from '@/types/accumulationPlan';
import {
  addMonths,
  amountToday,
  computeAvailability,
  computeUsableLiquidity,
  isIntactInstallment,
  isOpenSavedDisposal,
  monthIndexOf,
  proceedsOfDisposal,
  projectClassTrajectory,
  projectPlanOutcome,
  readTodayClasses,
  resolvePositionStates,
  scheduleInstallments,
  selectRewritableInstallments,
  sumSourceCash,
  summarizeAvailability,
  toMonthKey,
  type AllocationCompare,
  type AvailabilityInput,
  type CommittedSpend,
  type DraftPreview,
  type PlanDeps,
  type PlanRevisionInput,
  type PositionState,
  type ScheduleSlot,
  type UsableLiquidity,
} from './accumulationPlanUtils';
import { computeCashDelta } from './assetTransactionUtils';
import {
  collectLinkedIds,
  disposalLineKey,
  installmentCandidates,
  installmentLineKey,
  matchPlanExecutions,
  type LineMatch,
  type LineUiState, salesToConfirm } from './accumulationPlanMatching';

export interface LivePlanInput {
  plan: AccumulationPlan;
  transactions: AssetTransaction[];
  assetsById: Map<string, Asset>;
  deps: PlanDeps;
  today: Date;
  /** False while the ledger or the prices are loading, or failed: the saved quantities stand and nothing may be written. */
  ready: boolean;
  /** Line keys whose proposed trade the reader turned down. */
  ignored?: ReadonlySet<string>;
}

export interface LivePlan {
  /** The plan with its rewritable installments at today's figures. */
  plan: AccumulationPlan;
  /** `plan` with every proposed trade already closed on its line: what projections read (§ 5.2). */
  settled: AccumulationPlan;
  /** The figures are today's; false = the saved ones, and no action may write the plan. */
  live: boolean;
  /** `monthIndexOf(plan, today)`. */
  currentIndex: number;
  /** Indexes of the installments the calculation wrote. */
  rewritableIndexes: number[];
  matches: LineMatch[];
  lineStates: Record<string, LineUiState>;
  /** Balance of the source accounts the figures stand on: a write refuses if it has dropped since. */
  sourceCashEur: number;
  /** What the late lines cost beyond the money there is; 0 when they are covered. */
  shortfallEur: number;
}

/** A line still to do that the calculation does not rewrite: it counts as bought, at today's price. */
interface OwedLine {
  index: number;
  line: InstallmentLine;
}

/** The state a line belongs to: by id, or by instrument when a revision replaced the position. */
function stateOfLine(states: PositionState[], positions: PlanPosition[], line: InstallmentLine): PositionState | undefined {
  const owner = positions.find((p) => p.id === line.positionId) ?? positions.find((p) => p.memberAssetIds.includes(line.assetId));
  return states.find((s) => s.positionId === owner?.id);
}

/** Today's portfolio and cash as if `trades` had not happened: the shares go back, the cash only if a source account paid. */
function withoutTrades(states: PositionState[], sourceCashEur: number, liquidity: PlanLiquidity, trades: Map<string, AssetTransaction[]>) {
  let cash = sourceCashEur;
  const adjusted = states.map((state) => {
    const own = trades.get(state.positionId) ?? [];
    for (const t of own) if (t.linkedCashAssetId && liquidity.sourceCashAssetIds.includes(t.linkedCashAssetId)) cash -= computeCashDelta(t);
    const shares = own.reduce((sum, t) => sum + t.quantity, 0);
    return { ...state, currentValueEur: Math.max(0, state.currentValueEur - shares * state.buyPriceEur) };
  });
  return { states: adjusted, sourceCashEur: cash };
}

export function resolveLivePlan(input: LivePlanInput): LivePlan {
  return calculateLivePlan(input).live;
}

interface LiveCalculation {
  live: LivePlan;
  /** What the rewritable installments may spend, on today's real portfolio. */
  liquidity: UsableLiquidity;
  /** Today's positions with the lines already owed counted as bought. */
  states: PositionState[];
  /** Today's positions, a sale already in the ledger taken off once. */
  todayStates: PositionState[];
}

function calculateLivePlan(input: LivePlanInput): LiveCalculation {
  const { plan, transactions, assetsById, deps, today, ready, ignored = new Set<string>() } = input;
  const currentIndex = monthIndexOf(plan, toMonthKey(today));
  const sourceCashEur = sumSourceCash(plan.liquidity, assetsById, deps);
  const savedMatching = matchPlanExecutions(plan, transactions, today, !ready, ignored);
  if (!ready || plan.status !== 'active') {
    return {
      live: { plan, settled: plan, live: false, currentIndex, rewritableIndexes: [], ...savedMatching, sourceCashEur, shortfallEur: 0 },
      liquidity: computeUsableLiquidity(plan.liquidity, assetsById, plan.disposals, plan.months, deps),
      states: resolvePositionStates(plan.positions, assetsById, deps, plan.disposals),
      todayStates: resolvePositionStates(plan.positions, assetsById, deps, plan.disposals),
    };
  }

  const first = Math.max(1, currentIndex);
  const rewritable = selectRewritableInstallments(plan, currentIndex);
  const rewritableIndexes = rewritable.map((i) => i.index);
  // A sale or an earlier purchase already in the ledger is inside today's figures, confirmed or not.
  const inside = new Set(savedMatching.matches.map((m) => (m.kind === 'disposal' ? disposalLineKey(m.assetId) : installmentLineKey(m.index!, m.positionId!))));
  const disposals: PlanDisposal[] = plan.disposals.map((d) => (inside.has(disposalLineKey(d.assetId)) ? { ...d, status: 'executed' } : d));

  const ownedStates = resolvePositionStates(plan.positions, assetsById, deps, disposals);
  const unpriced = new Set(ownedStates.filter((s) => s.unpriced).map((s) => s.positionId));
  // A line whose trade is already in the ledger owes nothing, with a price or without: its money has left.
  const isOwed = (installment: Installment, line: InstallmentLine) =>
    line.status === 'planned' &&
    !inside.has(installmentLineKey(installment.index, line.positionId)) &&
    (!rewritableIndexes.includes(installment.index) || unpriced.has(line.positionId));
  // Without a price a position keeps its saved lines: their amount is committed once, never recomputed.
  const owed: OwedLine[] = plan.installments.flatMap((installment) =>
    installment.lines.filter((line) => isOwed(installment, line)).map((line) => ({ index: installment.index, line }))
  );

  const costOf = (line: InstallmentLine) => amountToday(line, assetsById.get(line.assetId), deps.priceOf);
  /** The positions and the money with `due` counted as bought. */
  const commit = (base: { states: PositionState[]; sourceCashEur: number }, due: OwedLine[]) => {
    const states = base.states.map((s) => ({ ...s }));
    const committed: CommittedSpend[] = due.map(({ index, line }) => {
      const amountEur = costOf(line);
      const state = stateOfLine(states, plan.positions, line);
      if (state) state.currentValueEur += amountEur;
      return { index, amountEur };
    });
    const money: AvailabilityInput = {
      sourceCashEur: base.sourceCashEur, liquidity: plan.liquidity, disposals, committed, assetsById, deps, currentIndex: first, lastIndex: Math.max(plan.months, first),
    };
    return { states, money };
  };
  const calculate = (base: Parameters<typeof commit>[0], due: OwedLine[], slots: ScheduleSlot[], carryInEur: Record<string, number>) => {
    const { states, money } = commit(base, due);
    return scheduleInstallments({ states, slots, availability: computeAvailability(money), carryInEur });
  };
  const owned = { states: ownedStates, sourceCashEur };

  // A line outside the calculation keeps its shares and is read at today's price everywhere (§ 5.2).
  let installments = plan.installments.map((saved) =>
    rewritableIndexes.includes(saved.index) || !saved.lines.some((line) => line.status === 'planned')
      ? saved
      : { ...saved, lines: saved.lines.map((line) => (line.status === 'planned' ? { ...line, plannedAmountEur: costOf(line) } : line)) }
  );
  if (rewritable.length > 0) {
    const [open, ...later] = rewritable;
    const linked = collectLinkedIds(plan);
    // The open installment is computed as if its proposed trades had not happened, so that it reads the same
    // before and after they are confirmed. A trade whose position the calculation does not buy is not the
    // plan's: it goes back into the portfolio and the installment is computed again.
    const proposed = new Map<string, AssetTransaction[]>();
    for (const position of plan.positions) {
      if (unpriced.has(position.id) || ignored.has(installmentLineKey(open.index, position.id))) continue;
      const trades = installmentCandidates(plan, transactions, { index: open.index, month: open.month, positionId: position.id, assetId: position.buyAssetId }, linked);
      if (trades.length > 0) proposed.set(position.id, trades);
    }
    let schedule;
    for (;;) {
      schedule = calculate(withoutTrades(ownedStates, sourceCashEur, plan.liquidity, proposed), owed, rewritable, open.carryInEur ?? {});
      const bought = new Set(schedule.installments[0].lines.map((line) => line.positionId));
      const strangers = [...proposed.keys()].filter((id) => !bought.has(id));
      if (strangers.length === 0) break;
      for (const id of strangers) proposed.delete(id);
    }

    let calculated = schedule.installments;
    if (proposed.size > 0 && later.length > 0) {
      // After the open installment the real portfolio counts: what was actually bought, at what it actually cost.
      const stillToDo = calculated[0].lines.filter((line) => !proposed.has(line.positionId)).map((line) => ({ index: open.index, line }));
      const next = calculate(owned, [...owed, ...stillToDo], later, calculated[1].carryInEur);
      calculated = [calculated[0], ...next.installments];
    }

    const byIndex = new Map(calculated.map((i) => [i.index, i]));
    installments = installments.map((saved) => {
      const live = byIndex.get(saved.index);
      if (!live) return saved;
      const keptCarry = Object.fromEntries([...unpriced].map((id) => [id, Math.max(0, saved.carryInEur?.[id] ?? 0)]));
      return {
        index: saved.index,
        month: saved.month,
        lines: [...live.lines, ...saved.lines.filter((line) => unpriced.has(line.positionId))],
        carryInEur: { ...live.carryInEur, ...keptCarry },
      };
    });
  }

  const { matches, lineStates } = matchPlanExecutions({ ...plan, installments }, transactions, today, false, ignored);
  const settledPlan = settlePlan({ ...plan, installments }, matches);
  // What is left at the end: today's real money, less every line still to do. Never the planned figure, which a
  // partial purchase or a month closed differently would leave behind (D-SP18).
  const stillDue = settledPlan.installments.flatMap(({ index, lines }) => lines.filter((line) => line.status === 'planned').map((line) => ({ index, line })));
  const { money: moneyAtEnd } = commit(owned, stillDue);
  const residualEur = computeAvailability(moneyAtEnd)[moneyAtEnd.lastIndex];
  const dueNowEur = owed.reduce((sum, { index, line }) => (index <= first || currentIndex > plan.months ? sum + costOf(line) : sum), 0);
  const salesNowEur = disposals
    .filter((d) => d.status === 'planned' && (d.monthIndex ?? 1) <= first)
    .reduce((sum, d) => sum + proceedsOfDisposal(d, assetsById.get(d.assetId), deps), 0);
  const shortfallEur = Math.max(0, dueNowEur - Math.max(0, sourceCashEur - plan.liquidity.reserveEur + salesNowEur));

  const { states, money } = commit(owned, owed);
  return {
    live: {
      plan: { ...plan, installments, residualEur },
      settled: { ...settledPlan, residualEur },
      live: true,
      currentIndex,
      rewritableIndexes,
      matches,
      lineStates,
      sourceCashEur,
      shortfallEur: shortfallEur < 0.01 ? 0 : shortfallEur,
    },
    liquidity: summarizeAvailability(money, rewritableIndexes[rewritableIndexes.length - 1] ?? money.lastIndex, rewritableIndexes.length),
    states,
    todayStates: ownedStates,
  };
}

/** Closes the proposed trades on their lines: the ledger already moved the shares and the cash. */
function settlePlan(plan: AccumulationPlan, matches: LineMatch[]): AccumulationPlan {
  if (matches.length === 0) return plan;
  const byKey = new Map(matches.map((m) => [m.kind === 'disposal' ? disposalLineKey(m.assetId) : installmentLineKey(m.index!, m.positionId!), m]));
  return {
    ...plan,
    installments: plan.installments.map((installment) => ({
      ...installment,
      lines: installment.lines.map((line) => {
        const match = byKey.get(installmentLineKey(installment.index, line.positionId));
        return match ? { ...line, status: 'executed' as const, executedQuantity: match.quantity, executedAmountEur: match.amountEur } : line;
      }),
    })),
    disposals: plan.disposals.map((disposal) => {
      const match = byKey.get(disposalLineKey(disposal.assetId));
      return match ? { ...disposal, status: 'executed' as const, executedAmountEur: match.amountEur } : disposal;
    }),
  };
}

// ---------------------------------------------------------------------------
// «Rivedi il piano»: the same calculation on new choices
// ---------------------------------------------------------------------------

export type RevisedPlanResult =
  | {
      ok: true;
      plan: AccumulationPlan;
      settled: AccumulationPlan;
      /** The revised plan as the page will read it: today's prices on every line still to do. `plan` is what is saved. */
      read: AccumulationPlan;
      firstIndex: number;
      /** The sales already in Movimenti, not to be checked against what is held. */
      toConfirm: ReadonlyMap<string, LineMatch>;
      /** The figures the calendar was computed with: what the dialog prints. */
      liquidity: UsableLiquidity;
      states: PositionState[];
      todayStates: PositionState[];
      /** positionId → what the rewritten installments still have to buy. */
      purchases: Record<string, { amountEur: number; quantity: number }>;
    }
  | { ok: false; issue: 'nothing_to_revise' | 'months_range' | 'sale_month_range' | 'worked_installment' }
  | { ok: false; issue: 'duplicate_asset' | 'sale_after_end' | 'sale_in_ledger'; assetId: string };

/**
 * The carries under a changed composition (§ 5.3): each goes to the position that now holds the instrument the
 * old one bought. So a replaced position keeps its carry, a merge sums them, a split leaves it with the buyer.
 */
export function moveCarries(carryInEur: Record<string, number>, before: PlanPosition[], after: PlanPosition[]): Record<string, number> {
  const moved: Record<string, number> = {};
  for (const position of before) {
    const carry = carryInEur[position.id];
    const heir = carry ? after.find((p) => p.memberAssetIds.includes(position.buyAssetId)) : undefined;
    if (heir) moved[heir.id] = (moved[heir.id] ?? 0) + carry;
  }
  return moved;
}

/**
 * Rewrites the rewritable installments (D-SP19) with new inflow, reserve, months remaining, positions and
 * sales. Everything else stays: past installments, worked ones even if they come later, `baseline`. The
 * months remaining count from the first rewritable installment; ending the plan before a worked one is refused.
 * Pure: the service persists the result.
 */
export function buildRevisedPlan(
  plan: AccumulationPlan,
  revision: PlanRevisionInput,
  context: { assetsById: Map<string, Asset>; deps: PlanDeps; today: Date; transactions: AssetTransaction[]; ignored?: ReadonlySet<string> }
): RevisedPlanResult {
  const { assetsById, deps, today } = context;
  const [first] = selectRewritableInstallments(plan, monthIndexOf(plan, toMonthKey(today)));
  if (!first) return { ok: false, issue: 'nothing_to_revise' };
  const k = first.index;
  const months = k - 1 + revision.remainingMonths;
  if (!Number.isInteger(revision.remainingMonths) || revision.remainingMonths < 1 || months > 60) return { ok: false, issue: 'months_range' };
  if (plan.installments.some((i) => i.index > months && !isIntactInstallment(i))) return { ok: false, issue: 'worked_installment' };

  // AL11: a saved sale not yet executed can come off or move to a month ≥ k; an executed one stays as it is.
  const removedIds = new Set(revision.removedDisposalAssetIds ?? []);
  const moved = revision.movedDisposalMonthIndexes ?? {};
  for (const monthIndex of Object.values(moved)) {
    if (!Number.isInteger(monthIndex) || monthIndex < k || monthIndex > months) return { ok: false, issue: 'sale_month_range' };
  }
  // A sale already in Movimenti and still to confirm is a fact: taken off, its trade would be left without a sale.
  const inLedger = salesToConfirm(matchPlanExecutions(plan, context.transactions, today, false, context.ignored).matches);
  const touched = [...removedIds, ...Object.keys(moved)].find((id) => inLedger.has(id));
  if (touched) return { ok: false, issue: 'sale_in_ledger', assetId: touched };
  // D-A9: a kept open sale is saved at today's proceeds, as the revision counts it. One already made keeps the
  // estimate it had: today's portfolio no longer holds its shares.
  const keptDisposals = plan.disposals
    .filter((disposal) => !(isOpenSavedDisposal(disposal) && removedIds.has(disposal.assetId)))
    .map((disposal) => {
      if (!isOpenSavedDisposal(disposal) || inLedger.has(disposal.assetId)) return disposal;
      const refreshed = { ...disposal, estimatedProceedsEur: proceedsOfDisposal(disposal, assetsById.get(disposal.assetId), deps) };
      return moved[disposal.assetId] !== undefined ? { ...refreshed, monthIndex: moved[disposal.assetId] } : refreshed;
    });

  // A shorter plan must not leave a sale behind its end: its shares would leave the outcome, its money would not come in.
  const beyond = keptDisposals.find((disposal) => isOpenSavedDisposal(disposal) && !inLedger.has(disposal.assetId) && (disposal.monthIndex ?? 1) > months);
  if (beyond) return { ok: false, issue: 'sale_after_end', assetId: beyond.assetId };

  // One sale per instrument: the ledger matching and the plan's writes address a sale by its asset.
  const alreadySelling = new Set(keptDisposals.map((disposal) => disposal.assetId));
  const repeated = revision.disposals.find((disposal) => alreadySelling.has(disposal.assetId));
  if (repeated) return { ok: false, issue: 'duplicate_asset', assetId: repeated.assetId };

  const newDisposals: PlanDisposal[] = revision.disposals.map((disposal) => ({
    ...disposal,
    monthIndex: k,
    estimatedProceedsEur: proceedsOfDisposal(disposal, assetsById.get(disposal.assetId), deps),
  }));
  const disposals = [...keptDisposals, ...newDisposals];
  const liquiditySettings: PlanLiquidity = {
    ...plan.liquidity,
    ...(revision.sourceCashAssetIds ? { sourceCashAssetIds: revision.sourceCashAssetIds } : {}),
    monthlyInflowEur: revision.monthlyInflowEur,
    reserveEur: revision.reserveEur,
  };

  const installments: Installment[] = Array.from({ length: months }, (_, i) => {
    const index = i + 1;
    const saved = plan.installments.find((installment) => installment.index === index);
    if (saved && (index < k || !isIntactInstallment(saved))) return saved;
    return {
      index,
      month: addMonths(plan.startMonth, i),
      lines: saved?.lines ?? [],
      carryInEur: moveCarries(saved?.carryInEur ?? {}, plan.positions, revision.positions),
    };
  });
  const { live: revised, liquidity, states, todayStates } = calculateLivePlan({
    ...context,
    ready: true,
    plan: { ...plan, months, liquidity: liquiditySettings, positions: revision.positions, disposals, installments },
  });

  const purchases: Extract<RevisedPlanResult, { ok: true }>['purchases'] = {};
  for (const installment of revised.settled.installments) {
    if (!revised.rewritableIndexes.includes(installment.index)) continue;
    for (const line of installment.lines) {
      if (line.status !== 'planned') continue;
      const { amountEur, quantity } = purchases[line.positionId] ?? { amountEur: 0, quantity: 0 };
      purchases[line.positionId] = { amountEur: amountEur + line.plannedAmountEur, quantity: quantity + line.plannedQuantity };
    }
  }

  return {
    ok: true,
    firstIndex: k,
    toConfirm: inLedger,
    settled: revised.settled,
    read: revised.plan,
    liquidity,
    states,
    todayStates,
    purchases,
    plan: {
      ...revised.plan,
      // Only the rewritable installments are written: the others are READ at today's price, and stay as saved.
      installments: revised.plan.installments.map((live, i) => (revised.rewritableIndexes.includes(live.index) ? live : installments[i])),
      revisions: [
        ...(plan.revisions ?? []),
        {
          at: today,
          fromIndex: k,
          before: { months: plan.months, monthlyInflowEur: plan.liquidity.monthlyInflowEur, reserveEur: plan.liquidity.reserveEur },
        },
      ],
      updatedAt: today,
    },
  };
}

type PreviewContext = Parameters<typeof buildRevisedPlan>[2] & { allAssets: Asset[]; targets: AssetAllocationTarget; band: RebalanceBand; compare: AllocationCompare };

/**
 * The plan as it stands, in the shape of its revision's preview (the window's «Adesso»): the live calendar from the
 * first installment a revision would rewrite. Null when there is none.
 */
export function buildCurrentPreview(plan: AccumulationPlan, context: PreviewContext): DraftPreview | null {
  const [first] = selectRewritableInstallments(plan, monthIndexOf(plan, toMonthKey(context.today)));
  if (!first) return null;
  const { live, liquidity, states, todayStates } = calculateLivePlan({ ...context, plan, ready: true });
  return previewFrom(first.index, { read: live.plan, settled: live.settled, liquidity, states, todayStates }, context);
}

/**
 * The dialog's preview of a revision: `buildRevisedPlan` read from its first month on, in the shape of a draft's
 * preview (month 1 = the first revised one, point 0 = today). The same figures the page prints once it is saved.
 */
export function buildRevisionPreview(
  plan: AccumulationPlan,
  revision: PlanRevisionInput,
  context: PreviewContext
): { ok: true; preview: DraftPreview } | Extract<RevisedPlanResult, { ok: false }> {
  const result = buildRevisedPlan(plan, revision, context);
  return result.ok ? { ok: true, preview: previewFrom(result.firstIndex, result, context) } : result;
}

/** One reading for the plan of now and the revised one, so that the two columns can be compared. */
function previewFrom(
  firstIndex: number,
  { read, settled, liquidity, states, todayStates }: Pick<Extract<RevisedPlanResult, { ok: true }>, 'read' | 'settled' | 'liquidity' | 'states' | 'todayStates'>,
  { allAssets, assetsById, targets, band, compare, deps, today }: PreviewContext
): DraftPreview {
  const currentIndex = monthIndexOf(read, toMonthKey(today));
  // The purchases and the figures the calendar will print (`summarizeInstallment`): a skipped line is none, an
  // executed one is what it cost.
  const installments = read.installments
    .filter((i) => i.index >= firstIndex)
    .map((i) => ({
      ...i,
      index: i.index - firstIndex + 1,
      lines: i.lines
        .filter((line) => line.status !== 'skipped')
        .map((line) =>
          line.status === 'executed'
            ? { ...line, plannedQuantity: line.executedQuantity ?? line.plannedQuantity, plannedAmountEur: line.executedAmountEur ?? line.plannedAmountEur }
            : line
        ),
    }));
  const totals: Record<string, number> = {};
  for (const line of installments.flatMap((i) => i.lines)) {
    if (line.status === 'planned') totals[line.positionId] = (totals[line.positionId] ?? 0) + line.plannedAmountEur;
  }
  const residualEur = settled.residualEur ?? 0;
  const trajectory = projectClassTrajectory({ plan: settled, allAssets, installments: settled.installments, targets, band, compare, currentIndex });
  return {
    liquidity,
    totals,
    schedule: { installments, residualEur, totals },
    outcome: projectPlanOutcome(todayStates, settled.installments, residualEur, assetsById, settled.positions, deps),
    trajectory: [
      { index: 0, month: 'baseline', source: 'projected', byClass: readTodayClasses(allAssets, targets, band, compare) },
      ...trajectory.filter((point) => point.index >= firstIndex).map((point) => ({ ...point, index: point.index - firstIndex + 1 })),
    ],
    unpricedPositionIds: todayStates.filter((s) => s.unpriced).map((s) => s.positionId),
    states,
    todayStates,
  };
}
