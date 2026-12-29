/**
 * «Le prossime rate»: the plan's coming installments, one row a month, drawn in the room of whichever of the Accumulo tab's
 * two tiles is the shorter one (The No-Holes Rule, doc/tile-senza-buchi/README.md § 5): Questo mese beside a month with few
 * purchases, Dove porta il piano beside a very long one. Never drawn without that room, so it carries nothing the
 * Calendario does not.
 */
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import type { UpcomingInstallment } from '@/lib/utils/accumuloSummary';
import { ACCUMULO_UPCOMING_TITLE, describeUpcomingPurchases, monthLabelLong } from '@/lib/utils/accumulationNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';

const ROW_HEIGHT = 32;
const TITLE_HEIGHT = 36;

/** The heights `useFillRows` counts with: the title comes with the first row. The last px of the room go to these rows too. */
export function upcomingRowHeights(upcoming: readonly UpcomingInstallment[]): number[] {
  return upcoming.map((_, i) => ROW_HEIGHT + (i === 0 ? TITLE_HEIGHT : 0));
}

export function UpcomingInstallments({ upcoming, shown }: { upcoming: readonly UpcomingInstallment[]; shown: number }) {
  if (shown === 0) return null;
  return (
    <div data-testid="accumulo-upcoming" style={{ flex: `${shown} 0 auto` }} className="flex flex-col">
      <p data-fill-row="" style={{ height: TITLE_HEIGHT }} className={cn(TILE_SUB_EYEBROW_CLASS, 'flex shrink-0 items-end pb-1.5')}>
        {ACCUMULO_UPCOMING_TITLE}
      </p>
      <ul aria-label={ACCUMULO_UPCOMING_TITLE} className="flex flex-1 flex-col">
        {upcoming.slice(0, shown).map((installment) => (
          <li key={installment.index} data-fill-row="" style={{ minHeight: ROW_HEIGHT }} className="flex flex-auto items-center gap-3 border-t border-border text-[12px]">
            <span className="min-w-0 flex-1 truncate text-foreground">{monthLabelLong(installment.month)}</span>
            <span className="shrink-0 text-muted-foreground">{describeUpcomingPurchases(installment.purchases)}</span>
            <span className="w-20 shrink-0 text-right font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(installment.amountEur, true)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
