'use client';

/**
 * The window of «Scegli i mesi» (AndamentoTile.tsx; doc/cashflow-revisione/README.md § 5.2.1, D-CF43): one cell per closed
 * month with its WHOLE spending, the figure the out-of-scale judgement reads. A tap takes a month out of the mean or puts
 * it back, and the tile behind follows at once. A chunk of its own; the popover or the sheet around it is the tile's.
 */

import { Button } from '@/components/ui/button';
import { MONTH_NAMES } from '@/lib/constants/months';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { canToggleTrendMonth, trendMonthKey, type TrendMonthChoice } from '@/lib/utils/trendMonths';
import { cn } from '@/lib/utils';

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);
const BAR_HEIGHT = 34;
const LOCKED_REASON = 'Servono almeno 2 mesi nella media: rimettine uno prima di togliere questo.';

interface ScegliMesiProps {
  months: readonly TrendMonthChoice[];
  /** The line of the tile, said again here: the window may cover it. */
  line: string;
  onToggle: (month: TrendMonthChoice) => void;
  /** Back to the app's proposal; null when there is no choice of the reader's to undo. */
  onReset: (() => void) | null;
  onDone: () => void;
}

export function ScegliMesi({ months, line, onToggle, onReset, onDone }: ScegliMesiProps) {
  const kept = months.filter((m) => m.kept);
  const mean = kept.reduce((sum, m) => sum + m.total, 0) / kept.length;
  const tallest = Math.max(...months.map((m) => m.total), 1);
  const locked = months.some((m) => !canToggleTrendMonth(months, m));

  return (
    <div>
      <p className="text-xs leading-[1.4] text-muted-foreground">Tocca un mese per toglierlo o rimetterlo. La cifra è la spesa del mese intero.</p>
      <div role="group" aria-label="Mesi nella media" className="mt-2.5 grid grid-cols-6 gap-1.5">
        {months.map((m) => {
          const off = !canToggleTrendMonth(months, m);
          return (
            <button
              key={trendMonthKey(m.year, m.month)}
              type="button"
              aria-pressed={m.kept}
              aria-disabled={off || undefined}
              title={off ? LOCKED_REASON : undefined}
              aria-label={`${MONTH_NAMES[m.month - 1]} ${m.year}, ${euro(m.total)}, ${m.kept ? 'nella media' : 'fuori dalla media'}`}
              onClick={() => {
                if (!off) onToggle(m);
              }}
              className={cn(
                'flex min-h-11 flex-col items-center rounded-lg border px-0.5 pb-1 pt-1.5 text-[11px] leading-[1.3] transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                m.kept ? 'border-transparent bg-muted' : 'border-dashed border-[var(--capital-invested)]',
                off ? 'cursor-not-allowed opacity-60' : 'hover:border-solid hover:border-foreground/40',
              )}
            >
              <span className="mb-1 flex items-end" style={{ height: BAR_HEIGHT }} aria-hidden="true">
                <span
                  className={cn('block w-3.5 rounded-t-[3px]', m.kept ? 'bg-[var(--capital-invested)]' : 'border-[1.5px] border-b-0 border-dashed border-[var(--capital-invested)]')}
                  style={{ height: Math.max(4, (m.total / tallest) * BAR_HEIGHT) }}
                />
              </span>
              <span className={cn('font-medium', !m.kept && 'text-muted-foreground line-through')}>{MONTH_NAMES_SHORT[m.month - 1]}</span>
              <span className="font-mono tabular-nums text-muted-foreground">{euro(m.total).replace(/\s*€/, '')}</span>
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-2.5 text-xs leading-[1.4] text-muted-foreground">
        {line}
        {locked && ' Per toglierne un altro, prima rimettine uno: servono almeno 2 mesi.'}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs">
          Media <span className="font-mono font-semibold tabular-nums">{euro(mean)}</span>
        </span>
        <span className="flex gap-2">
          {onReset && (
            <Button variant="ghost" className="h-11 text-[12px] desktop:h-8" onClick={onReset}>
              Torna alla proposta
            </Button>
          )}
          <Button variant="outline" className="h-11 text-[12px] desktop:h-8" onClick={onDone}>
            Fatto
          </Button>
        </span>
      </div>
    </div>
  );
}
