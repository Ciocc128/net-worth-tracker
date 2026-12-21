import type { CSSProperties } from 'react';
import { buildPlanBar, type BudgetPlan, type PlanBarPart } from '@/lib/utils/budgetPlan';
import { planBarLabel } from '@/lib/utils/budgetPlanNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';

const stripes = (ink: string, ground: string) => `repeating-linear-gradient(135deg, ${ink} 0 6px, ${ground} 6px 12px)`;

/** The overrun is amber in every theme, Graphite included: its blue would read as one more budget. */
const PART_STYLE: Record<PlanBarPart, CSSProperties> = {
  spent: { background: 'var(--chart-5)' },
  monthly: { background: 'var(--hero-series)' },
  annual: { background: 'color-mix(in oklab, var(--hero-series) 50%, var(--card))' },
  unbudgeted: { background: stripes('color-mix(in oklab, var(--muted-foreground) 30%, var(--card))', 'var(--muted)') },
  over: { background: stripes('color-mix(in oklab, var(--warning-foreground) 45%, var(--warning-border))', 'var(--warning)'), boxShadow: 'inset 0 0 0 1px var(--warning-border)' },
};

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);

/** The year's spending, budget by budget, against the line of what fits under the ceiling (§ 6.1). */
export function PlanBarChart({ plan }: { plan: BudgetPlan }) {
  const bar = buildPlanBar(plan);
  if (!bar) return null;
  const legend = bar.parts.map((part) => ({ ...part, label: planBarLabel(part.id, plan.remaining), figure: euro(part.value) }));

  return (
    <div>
      <div
        role="img"
        aria-label={`${legend.map((part) => `${part.label} ${part.figure}`).join(', ')}. ${euro(plan.limit!)} sotto il tetto.`}
        className="relative mb-7 pt-1"
      >
        <div className="flex h-7 overflow-hidden rounded-lg bg-muted">
          {bar.parts.map((part) => (
            <span key={part.id} data-plan-part={part.id} style={{ ...PART_STYLE[part.id], width: `${part.percent}%` }} />
          ))}
        </div>
        <span className="absolute -top-0.5 h-10 w-0.5 bg-foreground" style={{ left: `calc(${bar.limitPercent}% - 2px)` }} />
        <span
          className={cn('absolute top-[38px] whitespace-nowrap font-mono text-[12px] tabular-nums', bar.limitPercent > 30 && '-translate-x-full')}
          style={{ left: `${bar.limitPercent}%` }}
        >
          {euro(plan.limit!)} <span className="font-sans">sotto il tetto</span>
        </span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground" aria-hidden="true">
        {legend.map((part) => (
          <li key={part.id} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="size-2.5 rounded-[3px]" style={PART_STYLE[part.id]} />
            <span>
              {part.label} · <span className="font-mono tabular-nums">{part.figure}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
