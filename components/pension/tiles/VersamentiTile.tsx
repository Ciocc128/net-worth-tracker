'use client';

/**
 * VERSAMENTI — «in quale mese manca qualcosa?»: the ledger of the axis year. The tile is the one
 * management surface of Previdenza.
 *
 * From `desktop:` it is a table with ONE ROW PER MONTH and one column per nature (D-PD1), beside
 * the chart: a hole in TFR or in the employer's share is a dash in a column. A month opens on its
 * contributions (date, recording date when later, notes, account, fund, the delete), one `<tbody>`
 * per month so the arrow's `aria-controls` has a node to name; the totals by nature close the
 * table (D-PD2, the former «Versato» tile) and are summed over the whole year, whatever number of
 * months is shown. Below `desktop:` it is a flat `divide-y` list after the same totals — a card
 * per row would be a card inside the tile. ONE of the two is mounted, chosen by the `desktop:`
 * media query: mounting both and hiding one doubled every row's subtree and its hooks (2026-09-13).
 *
 * Nothing is computed here: the rows come from `summarizeLedger`, the months from
 * `groupLedgerByMonth`, the shares from `summarizeVersato`, the words from the narrative; the
 * component formats a date and an amount. A contribution is a flow, never a gain, so no figure
 * wears a sign token.
 *
 * Elimina is a two-click confirm without a timer (`useArmedDelete`): a 3-second auto-disarm would
 * be a WCAG time limit, and the row unmounts on success, so the hook disarms BEFORE delegating.
 * The armed button reads «Conferma» and the ROW says the consequence in visible words
 * («eliminando, il conto verrà riaccreditato», in the hint cell — the action column cannot hold a
 * sentence), the same words the button's accessible name carries: a sighted reader used to get
 * less than a screen reader at the destructive moment. The arm and the disarm are announced
 * through ONE live region for the whole tile (emptying a live region announces nothing, so the
 * disarm is a sentence too); one region per row made a keyboard reader hear «Eliminazione
 * annullata» on every Tab away from an armed button. In demo the buttons are disabled and the
 * aside says why in visible copy.
 */

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import type { Narrative } from '@/lib/utils/narrative';
import {
  NATURE_LABELS,
  planLedgerFocus,
  resolveLedgerFocus,
  type LedgerFocus,
  type LedgerRow,
  type PensionMonth,
  type PensionMonthTable,
  type VersatoRow,
} from '@/lib/utils/pensionSummary';
import {
  describeLedgerMonth,
  describeLedgerMonthToggle,
  describeNatureShare,
  describeShowAllMonths,
} from '@/lib/utils/pensionNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { NarrativeSegments } from '@/components/ui/narrative-text';
import { TileMethodNote } from '@/components/ui/tile-method-note';
import { useAddedRows } from '@/lib/hooks/useAddedRows';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { GHOST_BUTTON_CLASS } from '@/components/pension/pensionStyles';

export interface VersamentiTileProps {
  /** The axis year — the eyebrow's scope and the «competenza» hint of a straddling row. */
  taxYear: number;
  /** `describeVersamenti(ledger)` — how many months, the latest one. */
  reading: Narrative;
  /** `describeVersamentiAside(ledger)` — «7 mesi · 14 versamenti». */
  aside: string;
  /** `describeVersamentiNote(versato)` — the previous year and the competence rule, the footer's line. */
  note: Narrative;
  /** `VERSAMENTI_FOOTER` — what deleting a row undoes, behind the footer's action. */
  footer: Narrative;
  /** The year's rows, newest first (`summarizeLedger(...).rows`). */
  rows: LedgerRow[];
  /** `groupLedgerByMonth(ledger)`. */
  table: PensionMonthTable;
  /** `summarizeVersato(...).rows` — each nature's total, share and deductibility. */
  natures: VersatoRow[];
  /** Months shown before «Mostra tutti»: fewer when the tiles beside are taller (two contributors). */
  visibleMonths: number;
  /** More than one fund on the account: the fund is named on each contribution. */
  showFund: boolean;
  /** Called on the confirming click; the parent owns the mutation and the toast. */
  onDelete: (row: LedgerRow) => void;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  /** Demo mode: every delete is disabled and the aside says so. */
  isDemo: boolean;
  className?: string;
}

/** Rows shown below `desktop:` before «Mostra tutti»: a year of monthly TFR + employer + voluntary is 36, most years are fewer. */
const VISIBLE_ROWS = 12;


// The head and the cells share the same right padding: a right-aligned «Importo» header without
// it would end 16px past the amounts under it (border-collapse aligns edges, not text).
const HEAD_CLASS = cn(TILE_SUB_EYEBROW_CLASS, 'border-b border-border pb-2 pr-3 text-left align-bottom');
const AMOUNT_CLASS = 'whitespace-nowrap py-2 pr-3 text-right align-middle font-mono text-[13px] tabular-nums text-foreground';

function formatDay(date: Date): string {
  return date.toLocaleDateString('it-IT');
}

/** «Volontario» → «volontario» in a sentence; an acronym (TFR) keeps its case. */
function natureInSentence(row: LedgerRow): string {
  const label = NATURE_LABELS[row.nature];
  return label === label.toUpperCase() ? label : label.toLowerCase();
}

interface HintOptions {
  /** Print the fund's name first (more than one fund on the account). */
  fund: boolean;
  /** Print «competenza {year}» for a straddling row — the phone row prints it beside the date instead. */
  competence: number | null;
  /** Append the free-text notes — the table has a column for them, the phone line does not. */
  notes: boolean;
}

/** The muted hints of a row, in the order the eye reads them: fund, source, recording date, competence, notes. */
function rowHints(row: LedgerRow, { fund, competence, notes }: HintOptions): string[] {
  const hints: string[] = [];
  if (fund) hints.push(row.fundName);
  if (row.sourceAccountName) hints.push(`dal ${row.sourceAccountName}`);
  if (row.recordedInLaterMonth) hints.push(`registrato il ${formatDay(row.recordedOn)}`);
  if (competence !== null && row.isStraddling) hints.push(`competenza ${competence}`);
  if (notes && row.notes) hints.push(row.notes);
  return hints;
}

/** What deleting THIS row undoes, in the words the armed button and its name both use. */
function deleteConsequence(row: LedgerRow): string | null {
  return row.nature === 'voluntary' ? 'il conto verrà riaccreditato' : null;
}

/**
 * What the armed delete will undo, printed in the row's hint cell in the destructive colour:
 * «eliminando, il conto verrà riaccreditato · registrato il 18/08/2026». Nothing for a row
 * whose delete only debits the fund back (TFR, employer): the footer already says that.
 */
function ArmedConsequence({ row, armed }: { row: LedgerRow; armed: boolean }) {
  const consequence = deleteConsequence(row);
  if (!armed || !consequence) return null;
  return <span className="text-destructive">eliminando, {consequence} · </span>;
}

interface DeleteButtonProps {
  row: LedgerRow;
  onDelete: (row: LedgerRow) => void;
  disabled: boolean;
  /** The tile's one live region: arm and disarm are sentences, spoken there. */
  announce: (text: string) => void;
  /** The tile prints the consequence in the ROW while this button is armed (the 90px column cannot hold it). */
  onArmedChange: (rowId: string, armed: boolean) => void;
}

function DeleteButton({ row, onDelete, disabled, announce, onArmedChange }: DeleteButtonProps) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, () => onDelete(row));
  // Each transition is announced once, after the render where the state flipped; the disarm
  // only when an arm preceded it (the first render is not a cancellation).
  const wasArmed = useRef(false);
  useEffect(() => {
    if (armed) {
      wasArmed.current = true;
      announce('Premi di nuovo per eliminare il versamento');
      onArmedChange(row.id, true);
    } else if (wasArmed.current) {
      wasArmed.current = false;
      announce('Eliminazione annullata');
      onArmedChange(row.id, false);
    }
  }, [armed, announce, onArmedChange, row.id]);

  const subject = `versamento ${natureInSentence(row)} del ${formatDay(row.date)}`;
  const consequence = deleteConsequence(row);
  const label = armed ? `Conferma eliminazione del ${subject}${consequence ? `, ${consequence}` : ''}` : `Elimina ${subject}`;

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      onBlur={onBlur}
      disabled={disabled}
      aria-pressed={armed}
      aria-label={label}
      className={cn(
        GHOST_BUTTON_CLASS,
        'h-11 w-11 shrink-0 whitespace-nowrap text-destructive hover:bg-ghost-destructive-hover hover:text-destructive desktop:h-8 desktop:w-8',
        // Ten red bins down the table read as an alarm: from desktop the bin shows on the row
        // under the pointer or on keyboard focus; a touch screen keeps it always visible.
        !armed && 'desktop:opacity-0 desktop:group-hover:opacity-100 desktop:focus-visible:opacity-100',
        armed && 'w-auto border border-destructive px-3 text-[12px] font-medium desktop:w-auto desktop:px-2',
      )}
    >
      {armed ? 'Conferma' : <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
    </button>
  );
}

interface LedgerDisplayProps {
  rows: LedgerRow[];
  table: PensionMonthTable;
  taxYear: number;
  showFund: boolean;
  onDelete: (row: LedgerRow) => void;
  isDemo: boolean;
  announce: (text: string) => void;
  armedRowId: string | null;
  onArmedChange: (rowId: string, armed: boolean) => void;
  addedIds: ReadonlySet<string>;
}

/** The hints of a contribution inside its open month: where from, when it was recorded, the notes. */
function DetailHints({ row, showFund, armed }: { row: LedgerRow; showFund: boolean; armed: boolean }) {
  return (
    <span className="text-[11px] text-muted-foreground">
      <ArmedConsequence row={row} armed={armed} />
      {[formatDay(row.date), ...rowHints(row, { fund: showFund, competence: null, notes: true })].join(' · ')}
    </span>
  );
}

function MonthTable({ rows, table, natures, visibleMonths, taxYear, showFund, onDelete, isDemo, announce, armedRowId, onArmedChange, addedIds }: LedgerDisplayProps & { natures: VersatoRow[]; visibleMonths: number }) {
  // Session-only: every month closed, the list cut to the most recent.
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // The delete in flight, and where the focus goes when its row is gone.
  const pendingFocus = useRef<LedgerFocus | null>(null);

  // One hidden month alone is not worth a press: it is shown.
  const canUnfold = table.months.length > visibleMonths + 1;
  const months = showAll || !canUnfold ? table.months : table.months.slice(0, visibleMonths);

  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    const outcome = resolveLedgerFocus(pending, rows, taxYear);
    if (outcome === 'wait') return;
    pendingFocus.current = null;
    // Another year: either a delete that failed (the reader is on the year axis, leave them there) or the
    // year's only row, which took its year with it — then the focus is on nothing and goes to the heading.
    if (outcome === 'drop' && document.activeElement !== document.body) return;
    const next = pending.monthKey ? boxRef.current?.querySelector<HTMLElement>(`[data-month="${pending.monthKey}"]`) : null;
    if (next) {
      next.focus();
      return;
    }
    const heading = boxRef.current?.closest('section')?.querySelector<HTMLElement>('h3');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  }, [rows, taxYear]);

  const toggle = (month: PensionMonth) => {
    const next = new Set(openKeys);
    if (!next.delete(month.key)) next.add(month.key);
    // Closing a month takes its armed row with it: the confirm is cancelled, and said.
    if (openKeys.has(month.key) && month.rows.some((row) => row.id === armedRowId)) {
      onArmedChange(armedRowId!, false);
      announce('Eliminazione annullata');
    }
    setOpenKeys(next);
  };

  const handleDelete = (row: LedgerRow) => {
    pendingFocus.current = planLedgerFocus(table, row.id, taxYear);
    onDelete(row);
  };

  return (
    <div ref={boxRef} className="flex flex-col">
      {rows.length > 0 && (
        <table className="mt-3.5 w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={HEAD_CLASS}>Mese</th>
              {table.natures.map((nature) => (
                <th key={nature} scope="col" className={cn(HEAD_CLASS, 'text-right')}>{NATURE_LABELS[nature]}</th>
              ))}
              <th scope="col" className={cn(HEAD_CLASS, 'text-right')}>Totale</th>
              <th scope="col" className={cn(HEAD_CLASS, 'w-[84px] pr-0')}>
                <span className="sr-only">Azioni</span>
              </th>
            </tr>
          </thead>
          {months.map((month) => {
            const open = openKeys.has(month.key);
            const panelId = `pension-month-${month.key}`;
            return (
              <Fragment key={month.key}>
                <tbody>
                  <tr className="border-b border-border" data-month-row="" data-row-added={month.rows.some((row) => addedIds.has(row.id)) ? '' : undefined}>
                    <th scope="row" className="whitespace-nowrap py-2 pr-3 text-left align-middle text-[13px] font-normal text-foreground">
                      {describeLedgerMonth(month.key, taxYear)}
                    </th>
                    {table.natures.map((nature) => (
                      <td key={nature} className={AMOUNT_CLASS}>
                        {month.byNature[nature] === undefined ? <span className="text-muted-foreground">–</span> : cachedFormatCurrencyEUR(month.byNature[nature])}
                      </td>
                    ))}
                    <td className={cn(AMOUNT_CLASS, 'font-semibold')}>{cachedFormatCurrencyEUR(month.total)}</td>
                    <td className="py-1 text-right align-middle">
                      <button
                        type="button"
                        data-month={month.key}
                        onClick={() => toggle(month)}
                        aria-expanded={open}
                        aria-controls={panelId}
                        aria-label={describeLedgerMonthToggle(month.key)}
                        className={cn(GHOST_BUTTON_CLASS, 'h-8 w-8')}
                      >
                        <ChevronDown className={cn('h-4 w-4 motion-safe:transition-transform', open && 'rotate-180')} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </tbody>
                <tbody id={panelId} hidden={!open} className="bg-muted/40">
                  {open &&
                    month.rows.map((row) => (
                      <tr key={row.id} data-row="" data-row-added={addedIds.has(row.id) ? '' : undefined} className="group border-b border-border">
                        <td colSpan={table.natures.length + 1} className="py-1.5 pl-3 pr-3 align-middle text-[13px] text-foreground">
                          {NATURE_LABELS[row.nature]} <DetailHints row={row} showFund={showFund} armed={armedRowId === row.id} />
                        </td>
                        <td className={cn(AMOUNT_CLASS, 'py-1.5')}>{cachedFormatCurrencyEUR(row.amount)}</td>
                        <td className="py-1 text-right align-middle">
                          <DeleteButton row={row} onDelete={handleDelete} disabled={isDemo} announce={announce} onArmedChange={onArmedChange} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </Fragment>
            );
          })}
          <tfoot>
            <tr>
              <th scope="row" className="py-2 pr-3 text-left align-top text-[13px] font-semibold text-foreground">Totale {taxYear}</th>
              {table.natures.map((nature) => {
                const share = natures.find((row) => row.nature === nature);
                return (
                  <td key={nature} className={cn(AMOUNT_CLASS, 'align-top font-semibold')}>
                    {cachedFormatCurrencyEUR(table.totals.byNature[nature] ?? 0)}
                    {share && <span className="block whitespace-normal font-sans text-[11px] font-normal text-muted-foreground">{describeNatureShare(share)}</span>}
                  </td>
                );
              })}
              <td className={cn(AMOUNT_CLASS, 'align-top font-semibold')}>{cachedFormatCurrencyEUR(table.totals.total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      )}
      {canUnfold && (
        <button
          type="button"
          onClick={() => setShowAll((previous) => !previous)}
          aria-expanded={showAll}
          className={cn(GHOST_BUTTON_CLASS, 'mt-1 h-8 self-start px-2 text-[12px]')}
        >
          {showAll ? 'Mostra meno' : describeShowAllMonths(table.months.length)}
        </button>
      )}
    </div>
  );
}

/** Below `desktop:`: the year's totals by nature, then flat rows with the hints on a second line and a 44px delete. */
function LedgerList({ rows, table, natures, taxYear, showFund, onDelete, isDemo, announce, armedRowId, onArmedChange, addedIds }: LedgerDisplayProps & { natures: VersatoRow[] }) {
  const [showAll, setShowAll] = useState(false);
  const visibleRows = showAll ? rows : rows.slice(0, VISIBLE_ROWS);

  return (
    <>
      <dl aria-label="Totale per natura" className="mt-3 flex flex-col gap-1.5 border-b border-border pb-3">
        {table.natures.map((nature) => {
          const share = natures.find((row) => row.nature === nature);
          return (
            <div key={nature} className="flex items-baseline justify-between gap-3">
              <dt className="min-w-0 text-[13px] text-foreground">
                {NATURE_LABELS[nature]}
                {share && <span className="ml-2 text-[11px] text-muted-foreground">{describeNatureShare(share)}</span>}
              </dt>
              <dd className="shrink-0 font-mono text-[13px] font-semibold tabular-nums text-foreground">
                {cachedFormatCurrencyEUR(table.totals.byNature[nature] ?? 0)}
              </dd>
            </div>
          );
        })}
      </dl>
      <ul className="flex flex-col divide-y divide-border">
        {visibleRows.map((row) => {
          const hints = rowHints(row, { fund: showFund, competence: null, notes: false });
          return (
            <li key={row.id} data-row="" data-row-added={addedIds.has(row.id) ? '' : undefined} className="flex min-h-[44px] items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[13px] text-foreground">{NATURE_LABELS[row.nature]}</span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{formatDay(row.date)}</span>
                  {row.isStraddling && <span className="text-[11px] text-muted-foreground">competenza {taxYear}</span>}
                </div>
                {/* The hints truncate; the consequence, while armed, is worth a second line. */}
                {(hints.length > 0 || armedRowId === row.id) && (
                  <p className={cn('m-0 text-[11px] text-muted-foreground', armedRowId === row.id ? 'whitespace-normal' : 'truncate')}>
                    <ArmedConsequence row={row} armed={armedRowId === row.id} />
                    {hints.join(' · ')}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-[13px] tabular-nums text-foreground">{cachedFormatCurrencyEUR(row.amount)}</span>
                <DeleteButton row={row} onDelete={onDelete} disabled={isDemo} announce={announce} onArmedChange={onArmedChange} />
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > VISIBLE_ROWS && (
        <button
          type="button"
          onClick={() => setShowAll((previous) => !previous)}
          aria-expanded={showAll}
          className={cn(GHOST_BUTTON_CLASS, 'mt-2 h-11 w-full px-3 text-[12px]')}
        >
          {showAll ? 'Mostra meno' : `Mostra tutti (${rows.length})`}
        </button>
      )}
    </>
  );
}

export function VersamentiTile({ taxYear, reading, aside, note, footer, rows, table, natures, visibleMonths, showFund, onDelete, isDemo, collapse, asideWhenClosed, className }: VersamentiTileProps) {
  const [announcement, setAnnouncement] = useState('');
  // The row whose delete is armed: its consequence is printed IN the row, beside the hints.
  const [armedRowId, setArmedRowId] = useState<string | null>(null);
  const handleArmedChange = useCallback((rowId: string, armed: boolean) => {
    setArmedRowId((current) => (armed ? rowId : current === rowId ? null : current));
  }, []);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const addedIds = useAddedRows(rows.map((row) => row.id));

  const shared: LedgerDisplayProps = {
    rows,
    table,
    taxYear,
    showFund,
    onDelete,
    isDemo,
    announce: setAnnouncement,
    armedRowId,
    onArmedChange: handleArmedChange,
    addedIds,
  };

  return (
    <Tile
      eyebrow={`Versamenti ${taxYear}`}
      ariaLabel={`Versamenti ${taxYear}`}
      aside={isDemo ? `${aside} · non modificabile in demo` : aside}
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={reading}
      className={className}
    >
      {/* The desktop table stays mounted on an emptied year: it is where the focus lands from. */}
      {isDesktop ? (
        <MonthTable {...shared} natures={natures} visibleMonths={visibleMonths} />
      ) : (
        rows.length > 0 && <LedgerList {...shared} natures={natures} />
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>

      <div className="mt-auto pt-3.5">
        <TileMethodNote subject="Versamenti" actionLabel="Che cosa succede se elimini" summary={<NarrativeSegments segments={note} figureClassName="font-medium" />}>
          <span>
            <NarrativeSegments segments={footer} figureClassName="font-medium" />
          </span>
        </TileMethodNote>
      </div>
    </Tile>
  );
}
