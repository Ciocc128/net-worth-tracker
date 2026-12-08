'use client';

/**
 * The Esploso (doc/buste-paga/README.md § 11.3, D-BP18): one month per row, the columns that make the row add up, a Totale
 * row. From `md` the eleven columns; below it three (Lordo with the further deduction, Trattenute, Netto incassato) so the
 * table fits a phone without scrolling sideways. A row opens the payslip.
 */
import { cn } from '@/lib/utils';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import type { ExplodedRow, ExplodedTotals } from '@/lib/payslips/summary/exploded';

const nf = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (n: number) => nf.format(n);
const dash = (n: number) => (n === 0 ? '—' : n2(n));

const HEAD_CLASS = 'whitespace-nowrap px-2 py-1.5 text-right text-[11px] font-medium text-muted-foreground first:text-left';
const CELL_CLASS = 'whitespace-nowrap px-2 py-2 text-right text-[13px] tabular-nums first:text-left';

const COLUMNS: { head: string; pick: (r: ExplodedTotals) => string; tone?: 'positive' }[] = [
  { head: 'Lordo', pick: (r) => n2(r.gross) },
  { head: 'Ult. detraz.', pick: (r) => dash(r.further), tone: 'positive' },
  { head: 'INPS', pick: (r) => n2(r.inps) },
  { head: 'Cassa e altre', pick: (r) => dash(r.fundsAndOther) },
  { head: 'IRPEF lorda', pick: (r) => n2(r.grossTax) },
  { head: 'Detrazioni', pick: (r) => n2(r.deductions) },
  { head: 'IRPEF netta', pick: (r) => n2(r.netTax) },
  { head: 'Addizionali', pick: (r) => dash(r.surtaxes) },
  { head: 'Una tantum', pick: (r) => dash(r.oneOff) },
  { head: 'Netto', pick: (r) => n2(r.net) },
  { head: 'Incassato', pick: (r) => n2(r.collected) },
];

interface ExplodedTableProps {
  rows: readonly ExplodedRow[];
  totals: ExplodedTotals;
  onOpen(row: ExplodedRow): void;
}

/** What the phone's three columns say: gross with the further deduction, what was withheld, what arrived. */
const phoneGross = (r: ExplodedTotals) => r.gross + r.further;
const phoneWithheld = (r: ExplodedTotals) => Math.round((r.gross + r.further - r.collected) * 100) / 100;

export function ExplodedTable({ rows, totals, onOpen }: ExplodedTableProps) {
  return (
    <>
      <div className="mt-3 hidden overflow-x-auto md:block" data-testid="esploso-wide">
        <table className="w-full min-w-[960px] border-collapse">
          <caption className="sr-only">Esploso dei cedolini, un mese per riga</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={HEAD_CLASS}>
                Mese
              </th>
              {COLUMNS.map((c) => (
                <th key={c.head} scope="col" className={HEAD_CLASS}>
                  {c.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.period}
                data-row={row.period}
                onClick={() => onOpen(row)}
                className="cursor-pointer border-b border-border last:border-b-0 hover:bg-muted/50"
              >
                <th scope="row" className={cn(CELL_CLASS, 'font-normal')}>
                  <button type="button" className="rounded-sm text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Apri il cedolino di ${periodLabel(row.period)}`}>
                    {periodLabel(row.period).split(' ')[0]}
                  </button>
                </th>
                {COLUMNS.map((c) => (
                  <td key={c.head} className={cn(CELL_CLASS, c.head === 'Netto' && 'font-semibold', c.tone === 'positive' && row.further > 0 && 'text-positive')}>
                    {c.pick(row)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t-2 border-foreground font-semibold">
              <th scope="row" className={cn(CELL_CLASS, 'font-semibold')}>
                Totale
              </th>
              {COLUMNS.map((c) => (
                <td key={c.head} className={CELL_CLASS}>
                  {c.pick(totals)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-3 md:hidden" data-testid="esploso-compact">
        <table className="w-full border-collapse">
          <caption className="sr-only">Esploso dei cedolini, un mese per riga</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={HEAD_CLASS}>Mese</th>
              <th scope="col" className={HEAD_CLASS}>Lordo</th>
              <th scope="col" className={HEAD_CLASS}>Trattenute</th>
              <th scope="col" className={HEAD_CLASS}>Netto incassato</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.period} data-row={row.period} onClick={() => onOpen(row)} className="cursor-pointer border-b border-border last:border-b-0 active:bg-muted">
                <th scope="row" className={cn(CELL_CLASS, 'font-normal')}>
                  <button type="button" className="flex min-h-11 items-center rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Apri il cedolino di ${periodLabel(row.period)}`}>
                    {periodLabel(row.period).split(' ')[0]} <span aria-hidden="true" className="ml-1 text-muted-foreground">›</span>
                  </button>
                </th>
                <td className={CELL_CLASS}>{n2(phoneGross(row))}</td>
                <td className={CELL_CLASS}>{n2(phoneWithheld(row))}</td>
                <td className={cn(CELL_CLASS, 'font-semibold')}>{n2(row.collected)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-foreground font-semibold">
              <th scope="row" className={cn(CELL_CLASS, 'font-semibold')}>Totale</th>
              <td className={CELL_CLASS}>{n2(phoneGross(totals))}</td>
              <td className={CELL_CLASS}>{n2(phoneWithheld(totals))}</td>
              <td className={CELL_CLASS}>{n2(totals.collected)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Un tocco sulla riga apre il cedolino. Lordo e trattenute su telefono comprendono l’ulteriore detrazione.</p>
    </>
  );
}
