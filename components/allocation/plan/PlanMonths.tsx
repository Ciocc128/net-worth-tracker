'use client';

/** «Mese per mese»: the calendar the window would save, closed until asked for. The purchases wrap, never scroll. */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { MonthKey } from '@/types/accumulationPlan';
import { monthLabelShort } from '@/lib/utils/accumulationNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { PLAN_MONTHS_TITLE } from '@/lib/utils/planDialogView';

export function PlanMonths({ rows }: { rows: Array<{ month: MonthKey; purchases: string; totalEur: number }> }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-t border-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-between text-left text-[13px] text-foreground">
        {PLAN_MONTHS_TITLE}
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <table className="w-full text-[12px]">
          <tbody>
            {rows.map((row) => (
              <tr key={row.month} className="border-t border-border align-top">
                <th scope="row" className="whitespace-nowrap py-2 pr-3 text-left font-normal text-foreground">{monthLabelShort(row.month)}</th>
                <td className="py-2 text-muted-foreground">{row.purchases}</td>
                <td className="whitespace-nowrap py-2 pl-3 text-right font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(row.totalEur, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
