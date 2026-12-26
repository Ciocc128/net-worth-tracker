/**
 * The capital paid into the funds, drawn under the value curve of «Il fondo oggi» (Previdenza, D-PD5, D-PD11).
 *
 * A module of its own because only that page draws the line, while `pensionReturn.ts` also serves Panoramica,
 * Rendimenti and Storico.
 *
 * Nothing here decides which contributions a window counts: that is `contributionsMovingValue`, shared with
 * `computePensionReturn`, so the room between the two lines is the market gain Rendimento prints.
 */

import type { PensionContribution } from '@/types/pension';
import {
  contributionsMovingValue,
  monthKey,
  sumByNature,
  type PensionReturnResult,
  type PensionValuePoint,
} from '@/lib/utils/pensionReturn';
import { resolveSnapshotIndex, type PensionMemberBlock, type PensionSummaryInput } from '@/lib/utils/pensionSummary';

/**
 * The capital paid in along a measured window (D-PD5): the opening value plus every contribution, of any
 * nature, in the month its value moved. At the last month `value − capital` is `result.marketGain`.
 *
 * @param result - The window, from `computePensionReturn` on the same contributions
 * @param contributions - The same contributions handed to `computePensionReturn`
 * @param months - The points of the curve the line is drawn over
 * @returns One entry per month, null outside the window. A month with no snapshot has no entry; its
 *   contributions are in the next one.
 */
export function buildPaidInCapitalSeries(
  result: Pick<PensionReturnResult, 'windowStart' | 'windowEnd' | 'startValue'>,
  contributions: PensionContribution[],
  months: ReadonlyArray<Pick<PensionValuePoint, 'year' | 'month'>>
): Array<number | null> {
  return months.map(({ year, month }) => {
    const key = monthKey(year, month);
    if (key < result.windowStart || key > result.windowEnd) return null;
    return result.startValue + sumByNature(contributionsMovingValue(contributions, result.windowStart, key)).total;
  });
}

export interface PaidInCapitalLine {
  /** One entry per point of `FundTodaySummary.series`; null before the line starts. */
  capital: Array<number | null>;
  /** The capital at the last point. */
  paidIn: number;
  /** The room between the two lines at the last point: the sum of the blocks' `marketGain`. */
  marketGain: number;
}

/**
 * The capital paid in, drawn under the value curve of «Il fondo oggi» (D-PD5, D-PD11): each block's own
 * capital from its own window, summed from the month the last window opens. Someone who started earlier
 * brings the gain made until then, so the line may open already apart from the curve, and at the last
 * point the room is the sum of the gains Rendimento prints.
 *
 * Null keeps the curve alone: a block that is not measured, or windows that end in different months (an
 * emptied fund leaves the curve with its whole value while its contributions stay in the line). A block
 * whose funds never appear in the curve has nothing to say about it and is left out.
 */
export function summarizePaidInCapital(
  input: Pick<PensionSummaryInput, 'contributions' | 'funds' | 'snapshots' | 'snapshotIndex'>,
  blocks: readonly PensionMemberBlock[],
  series: readonly PensionValuePoint[]
): PaidInCapitalLine | null {
  if (series.length < 2) return null;
  const index = resolveSnapshotIndex(input);
  const drawn = blocks.filter(
    (block) => block.value > 0 || index.some((month) => block.fundIds.some((id) => (month.values.get(id) ?? 0) > 0))
  );
  const last = series[series.length - 1];
  const lastKey = monthKey(last.year, last.month);

  const lines: Array<Array<number | null>> = [];
  let marketGain = 0;
  for (const block of drawn) {
    // Emptied today: `overlayLivePensionValue` keeps the old snapshot of the month, so the block's window can
    // still end on the last point while the curve no longer holds its value.
    if (block.value <= 0) return null;
    if (block.returnState !== 'measured' || !block.return || block.return.windowEnd !== lastKey) return null;
    const contributions = input.contributions.filter((c) => block.fundIds.includes(c.assetId));
    lines.push(buildPaidInCapitalSeries(block.return, contributions, series));
    marketGain += block.return.marketGain;
  }
  if (lines.length === 0) return null;

  const capital = series.map((_, i) =>
    lines.reduce<number | null>((sum, line) => {
      const value = line[i];
      return sum === null || value === null ? null : sum + value;
    }, 0)
  );
  // Every window ends on the last point, so the last entry is always a number.
  return { capital, paidIn: capital[capital.length - 1] ?? 0, marketGain };
}
