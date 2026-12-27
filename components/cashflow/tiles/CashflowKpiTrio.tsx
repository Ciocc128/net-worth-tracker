import type { PeriodCashflowTotals } from '@/lib/utils/tracciamentoSummary';
import { cachedFormatCurrencyEUR, formatEuroMinus } from '@/lib/utils/formatters';
import { formatNumber, formatPercentage } from '@/lib/services/chartService';
import { printedDelta, type LeftOutWords, type SetAsideNotes } from '@/lib/utils/cashflowNarrative';
import { cn } from '@/lib/utils';
import { LIFTED_FIGURE_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { SeriesDot } from '@/components/ui/series-dot';
import { SettledFigure } from '@/components/ui/settled-figure';

// Module-level formatters: a stable identity for the leaf, and the frame prints in the landed face.
const formatExactEuro = (value: number) => cachedFormatCurrencyEUR(value);
const formatExactEuroMinus = (value: number) => formatEuroMinus(value, false);

// 22px where the trio has room; in a phone's column the three five-digit figures touched, so the
// size follows the trio's own width (container units) down to a 15px floor.
const KPI_VALUE_CLASS = 'font-mono text-[clamp(15px,5.8cqw,22px)] font-bold leading-none tracking-[0.01em] tabular-nums';

/**
 * Colour of a period-over-period delta: a rise in income is good, a rise in spending is not —
 * `positiveGood` flips the reading for the Spese KPI (DESIGN.md → Delta Annotation).
 */
export function deltaClass(delta: number, positiveGood: boolean): string {
  if (delta === 0) return 'text-muted-foreground';
  return (delta > 0) === positiveGood ? 'text-positive' : 'text-destructive';
}

/**
 * Colour of the period's savings and its rate — one sign for both: neutral by default, signed where
 * a theme names the net-figure tokens. The coverage ratio beside them stays muted, a secondary unit.
 */
export function netFigureClass(net: number): string {
  if (net > 0) return 'text-net-gain-figure';
  if (net < 0) return 'text-net-loss-figure';
  return 'text-foreground';
}

function DeltaLine({ delta, positiveGood, previousLabel, leftOut = null, lifted = false }: { delta: number | null; positiveGood: boolean; previousLabel: string | null; leftOut?: LeftOutWords | null; lifted?: boolean }) {
  const lineClass = cn('text-[11px] text-muted-foreground', lifted && LIFTED_FIGURE_CLASS);
  // What the figure above holds, said first; the change under it is read without it (D-IM35).
  const ofWhich = leftOut?.ofWhich ? <p className={lineClass}>{leftOut.ofWhich}</p> : null;
  // No previous period, or a zero base: the change is absent rather than a placeholder.
  if (delta === null) return ofWhich;
  const lead = leftOut?.without ? `${leftOut.without}, ` : '';
  // Decided on the printed figure: a 0,04% change prints as 0,0% and reads as no change.
  const printed = printedDelta(delta);
  return (
    <>
      {ofWhich}
      {printed === 0 ? (
        <p className={lineClass}>{lead}{previousLabel ? `come ${previousLabel}` : 'invariate'}</p>
      ) : (
        <p className={lineClass}>
          {lead}
          <span className={cn('font-mono tabular-nums', deltaClass(delta, positiveGood))}>
            {delta > 0 ? '↑' : '↓'} {formatPercentage(printed, 1)}
          </span>
          {previousLabel && <> vs {previousLabel}</>}
        </p>
      )}
    </>
  );
}

interface CashflowKpiTrioProps {
  totals: PeriodCashflowTotals;
  /** Income and spending against the previous window, in percent; null when there is no baseline. */
  incomeDelta: number | null;
  expensesDelta: number | null;
  /**
   * The caption of a delta («luglio», «2025»), printed after each arrow; null when the caller
   * prints ONE caption for both under the trio (Analisi, whose baseline is a long window name).
   */
  previousLabel: string | null;
  /** How Spese and its change name the «Fuori dal budget» rows (`describeLeftOut`, Tracciamento only: Analisi's stays on money). */
  expensesLeftOut?: LeftOutWords | null;
  /** What is set aside, under Spese and Risparmio (`describeSetAsideNotes`, Tracciamento only). */
  setAsideNotes?: SetAsideNotes | null;
  /**
   * The three values are the phone's strip (The Lifted-Figure Rule; doc/guide/cashflow-tracciamento.md
   * § Composizione mobile): hidden below `desktop:` by `LIFTED_FIGURE_CLASS`; the labels, the deltas,
   * the savings rate and the coverage stay — only the figure the strip repeats goes.
   */
  lifted?: boolean;
  /**
   * The spending delta a page's verdict already prints (Analisi: «−1,5% su 2025» in its first
   * sentence, owner's call 2026-10-14), hidden below `desktop:` like a lifted value.
   * Default false: Tracciamento's verdict names no delta.
   */
  expensesDeltaLifted?: boolean;
  /**
   * The coverage ratio («· 2,38×») after the savings rate. Tracciamento drops it (D-CF12: «per ogni euro speso ne
   * entrano…» is gone); Analisi keeps it.
   */
  showCoverage?: boolean;
  className?: string;
}

/**
 * Entrate · Spese · Risparmio at 22px with their deltas — the same trio on Tracciamento's hero
 * and on Analisi's Periodo tile, one component so the two cannot drift. The three values glide
 * when the period moves (The Period-Transforms Rule; on Tracciamento across the skeleton of a new
 * read, through the tab's `FigureMemory`). The savings rate and
 * the coverage ratio sit together on purpose: same relationship, two units.
 */
export function CashflowKpiTrio({ totals, incomeDelta, expensesDelta, previousLabel, expensesLeftOut = null, setAsideNotes = null, lifted = false, expensesDeltaLifted = false, showCoverage = true, className }: CashflowKpiTrioProps) {
  const { income, expenses, net, savingsRate, coverageRatio } = totals;
  const valueClass = cn(KPI_VALUE_CLASS, lifted && LIFTED_FIGURE_CLASS);
  return (
    <div className={cn('@container grid grid-cols-3 gap-3.5', className)}>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className={TILE_SUB_EYEBROW_CLASS}><SeriesDot color="var(--flow-in)" />Entrate</p>
        <p className={cn(valueClass, income > 0 ? 'text-income-figure' : 'text-muted-foreground')}>
          <SettledFigure value={income} format={formatExactEuro} memoryKey="trio:income" smallCents />
        </p>
        <DeltaLine delta={incomeDelta} positiveGood={true} previousLabel={previousLabel} />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className={TILE_SUB_EYEBROW_CLASS}><SeriesDot color="var(--flow-out)" />Spese</p>
        <p className={cn(valueClass, expenses > 0 ? 'text-expense-figure' : 'text-muted-foreground')}>
          <SettledFigure value={expenses} format={formatExactEuro} memoryKey="trio:expenses" smallCents />
        </p>
        {setAsideNotes?.expenses && <p className="text-[11px] text-muted-foreground">{setAsideNotes.expenses}</p>}
        <DeltaLine delta={expensesDelta} positiveGood={false} previousLabel={previousLabel} leftOut={expensesLeftOut} lifted={expensesDeltaLifted} />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className={TILE_SUB_EYEBROW_CLASS}>Risparmio</p>
        {/* The strip's cell repeats this figure on a phone: ONE formatter decides the «−», and a
            net that prints as zero takes none (doc/guide/convenzioni.md § Layout and Color Tokens, 2026-10-12). */}
        <p className={cn(valueClass, netFigureClass(net))}>
          <SettledFigure value={net} format={formatExactEuroMinus} memoryKey="trio:net" smallCents />
        </p>
        <p className="text-[11px] text-muted-foreground">
          {savingsRate !== null ? (
            <span className={cn('font-mono tabular-nums', netFigureClass(net))}>{formatPercentage(savingsRate, 1)}</span>
          ) : (
            <span>—</span>
          )}
          {showCoverage && coverageRatio !== null && (
            <>
              {' '}
              · <span className="font-mono tabular-nums">{formatNumber(coverageRatio, 2)}×</span>
            </>
          )}
        </p>
        {setAsideNotes?.savings && <p className="text-[11px] text-muted-foreground">{setAsideNotes.savings}</p>}
      </div>
    </div>
  );
}
