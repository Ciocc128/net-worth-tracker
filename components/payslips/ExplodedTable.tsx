'use client';

/**
 * The Esploso (doc/buste-paga/README.md § 11.3, D-BP18): one month per row, the columns that make the row add up, a Totale
 * row. From `md` the eleven columns («Fuori busta» is the Sell to Cover refund typed on the payslip, D-BP30: Incassato
 * includes it); below it three (Lordo, Trattenute, Incassato; the month in three letters) so the table fits a phone without
 * scrolling sideways. A row opens the payslip. ONE gross and ONE IRPEF (D-BP29): the further deduction is inside
 * «Detrazioni» and lowers «IRPEF», it is not a column of its own.
 */
import { Fragment } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import type { ExplodedRow, ExplodedTotals } from '@/lib/payslips/summary/exploded';
import { describeDecemberIrpef, type DecemberTotals, type DecemberView } from '@/lib/payslips/summary/decemberRow';
import { TileMethodNote } from '@/components/ui/tile-method-note';

const nf = new Intl.NumberFormat('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (n: number | null) => (n === null ? '—' : nf.format(n));
const dash = (n: number | null) => (n === null || n === 0 ? '—' : nf.format(n));

const HEAD_CLASS = 'whitespace-nowrap px-2 py-1.5 text-right text-[11px] font-medium text-muted-foreground first:text-left';
const CELL_CLASS = 'whitespace-nowrap px-2 py-2 text-right text-[13px] tabular-nums first:text-left';
// The phone's table: narrower gutters, so four columns with a five-digit total and the check sign fit 390 (giro Mac 2026-12-10).
const PHONE_HEAD_CLASS = 'whitespace-nowrap px-1.5 py-1.5 text-right text-[11px] font-medium text-muted-foreground first:pl-0 first:text-left';
const PHONE_CELL_CLASS = 'whitespace-nowrap px-1.5 py-2 text-right text-[13px] tabular-nums first:pl-0 first:text-left';
/** «settembre 2026» → «set»: the Italian three-letter month, the phone's first column. */
const shortMonth = (period: string) => periodLabel(period).split(' ')[0].slice(0, 3);

const COLUMNS: { head: string; pick: (r: DecemberTotals, firstYear: boolean) => string }[] = [
  { head: 'Lordo', pick: (r) => n2(r.gross) },
  { head: 'INPS', pick: (r) => n2(r.inps) },
  { head: 'Cassa e altre', pick: (r) => dash(r.fundsAndOther) },
  { head: 'IRPEF lorda', pick: (r) => n2(r.grossTax) },
  { head: 'Detrazioni', pick: (r) => n2(r.deductions) },
  { head: 'IRPEF', pick: (r) => n2(r.netTax) },
  // D-BP37: in the first year of work nothing is withheld, and the cell says why instead of a bare dash.
  { head: 'Addizionali', pick: (r, firstYear) => (firstYear && r.surtaxes === 0 ? 'primo anno' : dash(r.surtaxes)) },
  { head: 'Una tantum', pick: (r) => dash(r.oneOff) },
  { head: 'Netto in busta', pick: (r) => n2(r.net) },
  { head: 'Fuori busta', pick: (r) => dash(r.offPayslip) },
  { head: 'Incassato', pick: (r) => n2(r.collected) },
];

interface ExplodedTableProps {
  rows: readonly ExplodedRow[];
  totals: ExplodedTotals;
  onOpen(row: ExplodedRow): void;
  /** The residence of the year says it is the first year of work (D-BP37). */
  firstYearOfWork?: boolean;
  /** D-BP38: the estimated December and the year's total with it, when the engine can estimate it. */
  december?: DecemberView;
  /** § 21.5 R13: with the real December, the thin row under it (the conguaglio and the November estimate). */
  decemberSettlement?: { period: string; text: string; favour: boolean };
}

/**
 * What the phone's three columns say: the gross, what was withheld, what arrived. The refund beside the payslip
 * (`offPayslip`) is not a withholding: it is taken back out, so a month with a refund reads Lordo − Trattenute + rimborso.
 */
const phoneWithheld = (r: DecemberTotals) => Math.round(((r.gross ?? 0) - (r.collected ?? 0) + (r.offPayslip ?? 0)) * 100) / 100;

/** D-BP38: the state of a row's checks beside its month: a tick when they all pass, a triangle naming the ones that do not. */
function CheckSign({ row }: { row: ExplodedRow }) {
  if (row.failedChecks.length === 0) {
    return (
      <span className="ml-1.5 inline-flex align-middle text-muted-foreground" title="Le quadrature tornano" data-testid="row-checks" data-ok="true">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">Le quadrature tornano</span>
      </span>
    );
  }
  const ids = row.failedChecks.map((c) => c.id).join(', ');
  const text = `${row.failedChecks.length === 1 ? 'Una quadratura non torna' : `${row.failedChecks.length} quadrature non tornano`} (${ids})`;
  return (
    <span className="ml-1.5 inline-flex align-middle text-warning-foreground" title={text} data-testid="row-checks" data-ok="false">
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{text}</span>
    </span>
  );
}

/**
 * U7: a negative withholding is a refund, and the cell says so instead of «−884,11». «rimborso» goes on its own line,
 * as «(stima)» under «Dicembre»: on one line the cell widened the column and pushed Incassato out of a 390 phone
 * (giro Mac 2026-12-10, the table 342px in 316).
 */
const phoneWithheldText = (r: DecemberTotals) => {
  const w = phoneWithheld(r);
  return w < 0 ? (
    <>
      <span className="block text-[11px]">rimborso</span>
      {n2(-w)}
    </>
  ) : (
    n2(w)
  );
};

/** The conguaglio's part of the thin row in `--positive` when it is in the person's favour (D-BP21 a), the rest muted. */
function SettlementText({ note }: { note: { text: string; favour: boolean } }) {
  const [head, ...rest] = note.text.split(' · ');
  return (
    <>
      <span className={cn(note.favour && 'text-positive')}>{head}</span>
      {rest.length > 0 && <span> · {rest.join(' · ')}</span>}
    </>
  );
}

const DECEMBER_ROW_CLASS = 'border-b border-dashed border-border bg-muted/20 text-muted-foreground italic';

export function ExplodedTable({ rows, totals, onOpen, firstYearOfWork = false, december, decemberSettlement }: ExplodedTableProps) {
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
              <Fragment key={row.period}>
              <tr
                data-row={row.period}
                onClick={() => onOpen(row)}
                className={cn('cursor-pointer border-b border-border last:border-b-0 hover:bg-muted/40', decemberSettlement?.period === row.period && 'border-b-0')}
              >
                <th scope="row" className={cn(CELL_CLASS, 'font-normal')}>
                  <button type="button" className="rounded-sm text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Apri il cedolino di ${periodLabel(row.period)}`}>
                    {periodLabel(row.period).split(' ')[0]}
                  </button>
                  <CheckSign row={row} />
                </th>
                {COLUMNS.map((c) => (
                  <td key={c.head} className={cn(CELL_CLASS, c.head === 'Netto in busta' && 'font-semibold')}>
                    {c.pick(row, firstYearOfWork)}
                  </td>
                ))}
              </tr>
              {decemberSettlement?.period === row.period && (
                <tr className="border-b border-border" data-testid="esploso-december-settlement">
                  <td colSpan={COLUMNS.length + 1} className="px-2 pb-2 pt-0 text-right text-[12px] text-muted-foreground">
                    <SettlementText note={decemberSettlement} />
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
            {december && (
              <tr data-testid="esploso-december" className={DECEMBER_ROW_CLASS}>
                <th scope="row" className={cn(CELL_CLASS, 'font-normal')}>
                  Dicembre <span className="text-[11px]">(stima)</span>
                </th>
                {COLUMNS.map((c) => {
                  const settlement = c.head === 'IRPEF' ? describeDecemberIrpef(december.row.netTax, december.conguaglio) : null;
                  return (
                    <td key={c.head} className={CELL_CLASS}>
                      {settlement ? <span className={cn('not-italic', settlement.favour && 'text-positive')} data-testid="december-irpef">{settlement.text}</span> : c.pick(december.row, firstYearOfWork)}
                    </td>
                  );
                })}
              </tr>
            )}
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
            {december && (
              <tr data-testid="esploso-year-total" className="font-semibold italic">
                <th scope="row" className={cn(CELL_CLASS, 'font-semibold')}>
                  Totale anno <span className="text-[11px] font-normal">(con dicembre stimato)</span>
                </th>
                {COLUMNS.map((c) => (
                  <td key={c.head} className={CELL_CLASS}>
                    {c.pick(december.yearTotals, firstYearOfWork)}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* overflow-x-auto is the safety net of a narrower phone: the table scrolls inside the tile, never the page. */}
      <div className="mt-3 overflow-x-auto md:hidden" data-testid="esploso-compact">
        <table className="w-full border-collapse">
          <caption className="sr-only">Esploso dei cedolini, un mese per riga</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={PHONE_HEAD_CLASS}>Mese</th>
              <th scope="col" className={PHONE_HEAD_CLASS}>Lordo</th>
              <th scope="col" className={PHONE_HEAD_CLASS}>Trattenute</th>
              <th scope="col" className={PHONE_HEAD_CLASS}>Incassato</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.period}>
              <tr data-row={row.period} onClick={() => onOpen(row)} className={cn('cursor-pointer border-b border-border last:border-b-0 active:bg-muted', decemberSettlement?.period === row.period && 'border-b-0')}>
                <th scope="row" className={cn(PHONE_CELL_CLASS, 'font-normal')}>
                  <button type="button" className="flex min-h-11 items-center rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Apri il cedolino di ${periodLabel(row.period)}`}>
                    {shortMonth(row.period)} <span aria-hidden="true" className="ml-1 text-muted-foreground">›</span>
                    <CheckSign row={row} />
                  </button>
                </th>
                <td className={PHONE_CELL_CLASS}>{n2(row.gross)}</td>
                <td className={PHONE_CELL_CLASS}>{n2(phoneWithheld(row))}</td>
                <td className={cn(PHONE_CELL_CLASS, 'font-semibold')}>{n2(row.collected)}</td>
              </tr>
              {decemberSettlement?.period === row.period && (
                <tr className="border-b border-border" data-testid="esploso-december-settlement-compact">
                  <td colSpan={4} className="whitespace-normal pb-2 pt-0 text-[12px] text-muted-foreground">
                    <SettlementText note={decemberSettlement} />
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
            {december && (
              <tr className={DECEMBER_ROW_CLASS}>
                <th scope="row" className={cn(PHONE_CELL_CLASS, 'font-normal')}>Dicembre <span className="block text-[11px]">(stima)</span></th>
                <td className={PHONE_CELL_CLASS}>{n2(december.row.gross)}</td>
                <td className={PHONE_CELL_CLASS} data-testid="december-withheld">{phoneWithheldText(december.row)}</td>
                <td className={PHONE_CELL_CLASS}>{n2(december.row.collected)}</td>
              </tr>
            )}
            <tr className="border-t-2 border-foreground font-semibold">
              <th scope="row" className={cn(PHONE_CELL_CLASS, 'font-semibold')}>Totale</th>
              <td className={PHONE_CELL_CLASS}>{n2(totals.gross)}</td>
              <td className={PHONE_CELL_CLASS}>{n2(phoneWithheld(totals))}</td>
              <td className={PHONE_CELL_CLASS}>{n2(totals.collected)}</td>
            </tr>
            {december && (
              <tr className="font-semibold italic">
                <th scope="row" className={cn(PHONE_CELL_CLASS, 'font-semibold')}>Anno <span className="block text-[11px] font-normal">(stima)</span></th>
                <td className={PHONE_CELL_CLASS}>{n2(december.yearTotals.gross)}</td>
                <td className={PHONE_CELL_CLASS}>{n2(phoneWithheld(december.yearTotals))}</td>
                <td className={PHONE_CELL_CLASS}>{n2(december.yearTotals.collected)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Un tocco sulla riga apre il cedolino.</p>
      <TileMethodNote actionLabel="Come si legge" subject="L’Esploso" className="mt-2">
        <span>Il segno accanto al mese dice se le quadrature del cedolino tornano.</span>
        <span>L’ulteriore detrazione è fra le detrazioni: abbassa l’IRPEF.</span>
        <span>«Fuori busta» è il rimborso del piano azionario che hai indicato sul cedolino: l’incassato lo comprende.</span>
        {december && <span>Dicembre è una stima del motore fiscale: IRPEF lorda e detrazioni non sono stimate a parte.</span>}
        {decemberSettlement && <span>A dicembre IRPEF lorda, detrazioni e IRPEF comprendono la riga C del cedolino, il conguaglio di fine anno.</span>}
      </TileMethodNote>
    </>
  );
}
