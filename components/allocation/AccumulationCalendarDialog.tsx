'use client';

/**
 * AccumulationCalendarDialog — the plan's whole calendar, month by month (doc/pac-ate.md §10.4).
 *
 * `ClassDriftChart` draws the trajectory (D11: solid where measured, dashed where projected);
 * under it, one row per installment — month, total, the class drift after that rata (grey while
 * only projected), a status chip — that expands into its lines on a tap, with the manual actions of a line (mark it
 * executed by hand, skip it, undo that, unlink it from its trades). The calendar is the LIVE one (doc/accumulo-semplice § 5.1): the first line
 * closed here saves it, exactly as in the tile; the trades of Movimenti are confirmed only from the tile.
 */
import { useMemo, useState } from 'react';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import { ASSET_CLASS_LABELS, type RebalanceBand } from '@/lib/utils/allocationUtils';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { installmentLineLabel, liveClassEntries, projectClassTrajectory } from '@/lib/utils/accumulationPlanUtils';
import { installmentLineKey, type LineUiState } from '@/lib/utils/accumulationPlanMatching';
import { captureLineWrite, type PlanLineWrite } from '@/lib/utils/accumulationPlanWrites';
import type { LivePlan } from '@/lib/utils/accumulationLivePlan';
import { summarizeInstallment } from '@/lib/utils/accumuloSummary';
import { usePendingPlanWrites, useWritePlanLine, type PlanLineAction } from '@/lib/hooks/useAccumulationPlan';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { ManualRecordFields } from '@/components/allocation/ManualRecordFields';
import { EURO, PRECISE, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';
import { ClassDriftChart } from '@/components/allocation/ClassDriftChart';
import { cachedFormatCurrencyEUR, formatNumberIt } from '@/lib/utils/formatters';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import {
  ACCUMULO_ACTION_MARK_EXECUTED,
  ACCUMULO_ACTION_SKIP,
  ACCUMULO_ACTION_UNDO_EXECUTED,
  ACCUMULO_ACTION_UNDO_SKIP,
  ACCUMULO_ACTION_UNLINK,
  ACCUMULO_CALENDAR_TITLE,
  ACCUMULO_LINE_STATUS_LABEL,
  describeAccumuloModalEyebrow,
  describeCalendarMonthStatus,
  describeMeasuredOn,
  formatSignedPp,
  monthLabelLong,
} from '@/lib/utils/accumulationNarrative';

interface AccumulationCalendarDialogProps {
  open: boolean;
  onClose: () => void;
  live: LivePlan;
  ownerId: string;
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  band: RebalanceBand;
}

export function AccumulationCalendarDialog({ open, onClose, live, ownerId, allAssets, targets, band }: AccumulationCalendarDialogProps) {
  const isDemo = useDemoMode();
  const { plan, settled, currentIndex } = live;
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [manualLine, setManualLine] = useState<{ write: PlanLineWrite; quantity: NumberDraft; amount: NumberDraft } | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const writeLineMutation = useWritePlanLine(ownerId, targets);
  const disabled = usePendingPlanWrites(ownerId) > 0 || !live.live;

  const trajectory = useMemo(
    () =>
      open
        ? projectClassTrajectory({
            plan: settled,
            allAssets,
            installments: settled.installments,
            targets,
            band,
            compare: compareAllocations,
            currentIndex,
          })
        : [],
    [open, settled, allAssets, targets, band, currentIndex],
  );

  const writeLine = async (write: PlanLineWrite, action: PlanLineAction) => {
    setWriteError(null);
    try {
      await writeLineMutation.mutateAsync({ planId: plan.id, write, action });
      setManualLine(null);
    } catch (error) {
      setWriteError(describeWriteError(error));
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="lg"
      eyebrow={describeAccumuloModalEyebrow(plan.name)}
      title={ACCUMULO_CALENDAR_TITLE}
    >
      <div className="space-y-5">
        {writeError && (
          <p role="alert" className="text-[12px] text-destructive">
            {writeError}
          </p>
        )}
        <ClassDriftChart points={trajectory} band={band} startMonth={plan.startMonth} height={180} />

        <ul className="divide-y divide-border" aria-label={ACCUMULO_CALENDAR_TITLE}>
          {plan.installments.map((installment) => {
            const point = trajectory.find((p) => p.index === installment.index);
            // A month that buys nothing has no lines to open and nothing «da fare».
            const isEmpty = installment.lines.length === 0;
            const isOpen = !isEmpty && expandedIndex === installment.index;
            const { totalEur, closed } = summarizeInstallment(installment);
            return (
              <li key={installment.index} className="py-2.5">
                <button
                  type="button"
                  onClick={() => setExpandedIndex(isOpen ? null : installment.index)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 text-left disabled:cursor-default desktop:min-h-0"
                  disabled={isEmpty}
                  aria-expanded={isEmpty ? undefined : isOpen}
                >
                  <span className="min-w-0 flex-1">
                    <span className="text-[13px] font-medium text-foreground">{monthLabelLong(installment.month)}</span>
                    {installment.measurement && (
                      <span className="ml-2 text-[11px] text-muted-foreground">{describeMeasuredOn(installment.measurement.measuredAt)}</span>
                    )}
                  </span>
                  {!isEmpty && (
                    <span className="shrink-0 font-mono text-[13px] tabular-nums text-foreground">
                      {cachedFormatCurrencyEUR(totalEur)}
                    </span>
                  )}
                  <span className="shrink-0 text-[11px] text-muted-foreground">{describeCalendarMonthStatus(installment.lines.length, closed)}</span>
                </button>

                {point && (
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                    {liveClassEntries(point).map(([assetClass, data]) => (
                      <span
                        key={assetClass}
                        className={`font-mono text-[11px] tabular-nums ${point.source === 'measured' ? 'text-foreground' : 'text-muted-foreground'}`}
                      >
                        {ASSET_CLASS_LABELS[assetClass] ?? assetClass} {formatSignedPp(data.driftPp)}
                      </span>
                    ))}
                  </div>
                )}

                {isOpen && (
                  <ul className="mt-2.5 space-y-2 border-t border-border pt-2.5">
                    {installment.lines.map((line) => {
                      const key = installmentLineKey(installment.index, line.positionId);
                      const status: LineUiState = live.lineStates[key] ?? 'todo';
                      const capture = () => captureLineWrite(live, { kind: 'installment', index: installment.index, positionId: line.positionId });
                      const manualTarget = manualLine?.write.target;
                      const isManual = manualTarget?.kind === 'installment' && installmentLineKey(manualTarget.index, manualTarget.positionId) === key;
                      return (
                        <li key={line.positionId} className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <span className="min-w-0 flex-1 text-[13px] text-foreground">
                              {installmentLineLabel(line, plan.positions, (assetId) => allAssets.find((asset) => asset.id === assetId)?.name)}
                              <span className="ml-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                                {formatNumberIt(line.plannedQuantity, 0)} · {cachedFormatCurrencyEUR(line.plannedAmountEur)}
                              </span>
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">{ACCUMULO_LINE_STATUS_LABEL[status]}</span>
                            {!isDemo && (status === 'todo' || status === 'late') && (
                              <span className="flex shrink-0 gap-1.5">
                                <Button
                                  variant="outline"
                                  className="h-11 px-2 text-[11px] desktop:h-7"
                                  disabled={disabled}
                                  onClick={() =>
                                    setManualLine({ write: capture(), quantity: seedDraft(line.plannedQuantity, PRECISE), amount: seedDraft(Number(line.plannedAmountEur.toFixed(2)), EURO) })
                                  }
                                >
                                  {ACCUMULO_ACTION_MARK_EXECUTED}
                                </Button>
                                <Button variant="outline" className="h-11 px-2 text-[11px] desktop:h-7" disabled={disabled} onClick={() => void writeLine(capture(), { kind: 'patch', patch: { status: 'skipped' } })}>
                                  {ACCUMULO_ACTION_SKIP}
                                </Button>
                              </span>
                            )}
                            {!isDemo && (status === 'lostLink' || (status === 'executed' && !!line.transactionIds?.length)) && (
                              <Button variant="outline" className="h-11 shrink-0 px-2 text-[11px] desktop:h-7" disabled={disabled} onClick={() => void writeLine(capture(), { kind: 'unlink' })}>
                                {ACCUMULO_ACTION_UNLINK}
                              </Button>
                            )}
                            {!isDemo && (status === 'skipped' || (status === 'executed' && !line.transactionIds?.length)) && (
                              <Button variant="outline" className="h-11 shrink-0 px-2 text-[11px] desktop:h-7" disabled={disabled} onClick={() => void writeLine(capture(), { kind: 'patch', patch: { status: 'planned' } })}>
                                {status === 'skipped' ? ACCUMULO_ACTION_UNDO_SKIP : ACCUMULO_ACTION_UNDO_EXECUTED}
                              </Button>
                            )}
                          </div>
                          {isManual && manualLine && (
                            <ManualRecordFields
                              value={manualLine}
                              onChange={(figures) => setManualLine({ ...manualLine, ...figures })}
                              onCancel={() => setManualLine(null)}
                              onSave={({ quantity, amount }) => void writeLine(manualLine.write, { kind: 'patch', patch: { status: 'executed', executedQuantity: quantity, executedAmountEur: amount } })}
                              inputClassName="h-8"
                              buttonClassName="h-8 px-2 text-[11px]"
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </ResponsiveModal>
  );
}
