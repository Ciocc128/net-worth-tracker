'use client';

/**
 * «Rate delle addizionali nel {N+1}» (doc/buste-paga/README.md § 20.4 R8, D-BP49, D-BP59): one cell per month January–November,
 * the planned instalment dashed (an estimate, or fixed at the closing) over the one withheld, solid, read from the payslips of
 * N+1. In a closed year with the CU's figures, a line compares points 22, 27 and 29 with the plan.
 */
import { eur } from '@/lib/payslips/payslipNarrative';
import { cuSpecOf, type CuComparisonRow } from '@/lib/payslips/summary/cuFigures';
import { monthShort } from '@/lib/payslips/summary/fiscalYear';
import { describeInstallments, type InstallmentsComparison } from '@/lib/payslips/summary/surtaxInstallments';
import { cn } from '@/lib/utils';

const nf = new Intl.NumberFormat('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** «−0,02», «+1,38», «0,00»: a gap with its true minus. */
export const signed = (n: number) => {
  const c = Math.round(n * 100);
  return `${c > 0 ? '+' : c < 0 ? '−' : ''}${nf.format(Math.abs(c) / 100)}`;
};

interface Props {
  comparison: InstallmentsComparison;
  /** The year is closed: the plan is the snapshot's. */
  closed: boolean;
  /** The full-width row of a closed year: the eleven months on one line at 1440. */
  wide: boolean;
  /** «Previste con Bari · Puglia, aliquote aggiornate al 09/12/2026.» */
  source: string;
  /** R9, D-BP59: the CU's points 22, 27, 29 typed, against the plan. */
  cuRows?: readonly CuComparisonRow[];
}

export function SurtaxInstallmentsBody({ comparison, closed, wide, source, cuRows = [] }: Props) {
  const year = comparison.year;
  return (
    <div className="text-[13.5px]" data-testid="surtax-installments">
      <ul className={cn('m-0 mt-2 grid list-none grid-cols-4 gap-2 p-0 sm:grid-cols-6', wide && 'desktop:grid-cols-11')}>
        {comparison.cells.map((c) => (
          <li key={c.period} className="rounded-xl border border-border px-2.5 py-2" data-period={c.period}>
            <span className="block text-[11.5px] text-muted-foreground">{monthShort(c.period)}</span>
            <span className="block text-[13px] tabular-nums" data-testid="installment-planned">
              {c.planned === null ? <span className="text-muted-foreground">—</span> : <span className="border-b border-dashed border-muted-foreground">{nf.format(c.planned)}</span>}
            </span>
            <span className="block text-[13px] font-semibold tabular-nums" data-testid="installment-withheld">
              {c.withheld === null ? <span className="font-normal text-muted-foreground">—</span> : nf.format(c.withheld)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mb-0 mt-2 text-[12px] text-muted-foreground">
        <span className="border-b border-dashed border-muted-foreground">tratteggiata</span> la rata prevista {closed ? 'alla chiusura' : 'oggi'}, piena quella letta dal cedolino del {year + 1}
      </p>
      <p className="mb-0 mt-1 text-[14px]" data-testid="installments-sentence">
        {describeInstallments(comparison, closed)}
      </p>
      {cuRows.length > 0 && (
        <ul className="m-0 mt-2 list-none space-y-0.5 p-0 text-[13px]" data-testid="installments-cu">
          {cuRows.map((r) => (
            <li key={r.field} data-field={r.field}>
              CU {cuSpecOf(r.field).points} · {cuSpecOf(r.field).label(year)}: {eur(r.cu)}
              {r.app === null || r.gap === null ? '.' : Math.round(r.gap * 100) === 0 ? ', come la previsione.' : `, previsto ${eur(r.app)} (scarto ${signed(r.gap)}).`}
            </li>
          ))}
        </ul>
      )}
      <p className="mb-0 mt-3 border-t border-border pt-2 text-[12px] text-muted-foreground" data-testid="installments-source">
        {source} Trattenute: colonne delle addizionali dei cedolini del {year + 1}.
      </p>
    </div>
  );
}
