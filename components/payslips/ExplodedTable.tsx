'use client';

/**
 * The Esploso (doc/buste-paga/README.md § 11.3, D-BP18): one month per row, the columns that make the row add up, a Totale
 * row. From `md` the eleven columns («Fuori busta» is the Sell to Cover refund typed on the payslip, D-BP30: Incassato
 * includes it); below it three (Lordo, Trattenute, Netto incassato) so the table fits a phone without
 * scrolling sideways. A row opens the payslip. ONE gross and ONE IRPEF (D-BP29): the further deduction is inside
 * «Detrazioni» and lowers «IRPEF», it is not a column of its own.
 */
import { cn } from '@/lib/utils';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import type { ExplodedRow, ExplodedTotals } from '@/lib/payslips/summary/exploded';

const nf = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (n: number) => nf.format(n);
const dash = (n: number) => (n === 0 ? '—' : n2(n));

const HEAD_CLASS = 'whitespace-nowrap px-2 py-1.5 text-right text-[11px] font-medium text-muted-foreground first:text-left';
const CELL_CLASS = 'whitespace-nowrap px-2 py-2 text-right text-[13px] tabular-nums first:text-left';

const COLUMNS: { head: string; pick: (r: ExplodedTotals, firstYear: boolean) => string }[] = [
  { head: 'Lordo', pick: (r) => n2(r.gross) },
  { head: 'INPS', pick: (r) => n2(r.inps) },
  { head: 'Cassa e altre', pick: (r) => dash(r.fundsAndOther) },
  { head: 'IRPEF lorda', pick: (r) => n2(r.grossTax) },
  { head: 'Detrazioni', pick: (r) => n2(r.deductions) },
  { head: 'IRPEF', pick: (r) => n2(r.netTax) },
  // D-BP37: in the first year of work nothing is withheld, and the cell says why instead of a bare dash.
  { head: 'Addizionali', pick: (r, firstYear) => (firstYear && r.surtaxes === 0 ? 'primo anno' : dash(r.surtaxes)) },
  { head: 'Una tantum', pick: (r) => dash(r.oneOff) },
  { head: 'Netto', pick: (r) => n2(r.net) },
  { head: 'Fuori busta', pick: (r) => dash(r.offPayslip) },
  { head: 'Incassato', pick: (r) => n2(r.collected) },
];

interface ExplodedTableProps {
  rows: readonly ExplodedRow[];
  totals: ExplodedTotals;
  onOpen(row: ExplodedRow): void;
  /** The residence of the year says it is the first year of work (D-BP37). */
  firstYearOfWork?: boolean;
}

/**
 * What the phone's three columns say: the gross, what was withheld, what arrived. The refund beside the payslip
 * (`offPayslip`) is not a withholding: it is taken back out, so a month with a refund reads Lordo − Trattenute + rimborso.
 */
const phoneWithheld = (r: ExplodedTotals) => Math.round((r.gross - r.collected + r.offPayslip) * 100) / 100;

export function ExplodedTable({ rows, totals, onOpen, firstYearOfWork = false }: ExplodedTableProps) {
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
                className="cursor-pointer border-b border-border last:border-b-0 hover:bg-muted/40"
              >
                <th scope="row" className={cn(CELL_CLASS, 'font-normal')}>
                  <button type="button" className="rounded-sm text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Apri il cedolino di ${periodLabel(row.period)}`}>
                    {periodLabel(row.period).split(' ')[0]}
                  </button>
                </th>
                {COLUMNS.map((c) => (
                  <td key={c.head} className={cn(CELL_CLASS, c.head === 'Netto' && 'font-semibold')}>
                    {c.pick(row, firstYearOfWork)}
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
                  {c.pick(totals, firstYearOfWork)}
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
                <td className={CELL_CLASS}>{n2(row.gross)}</td>
                <td className={CELL_CLASS}>{n2(phoneWithheld(row))}</td>
                <td className={cn(CELL_CLASS, 'font-semibold')}>{n2(row.collected)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-foreground font-semibold">
              <th scope="row" className={cn(CELL_CLASS, 'font-semibold')}>Totale</th>
              <td className={CELL_CLASS}>{n2(totals.gross)}</td>
              <td className={CELL_CLASS}>{n2(phoneWithheld(totals))}</td>
              <td className={CELL_CLASS}>{n2(totals.collected)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Un tocco sulla riga apre il cedolino. L’ulteriore detrazione è fra le detrazioni: abbassa l’IRPEF. «Fuori busta» è il rimborso del piano azionario che hai indicato sul cedolino: l’incassato lo comprende.</p>
    </>
  );
}
