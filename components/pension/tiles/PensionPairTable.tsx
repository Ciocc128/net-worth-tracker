'use client';

/**
 * Two contributors side by side (PD3, doc/previdenza-desktop/README.md § 8.3): one column per
 * person, the same figure of the two on one line. From `desktop:` only, in Rendimento and Anno
 * fiscale; the rows come from `buildPensionReturnPair` / `buildPensionTaxPair`.
 *
 * The first row is the tile's KPI and is set larger. Rows past `rows` enter only where the
 * neighbours leave room (`data-fill-row`, counted by the caller's `useFillRows`).
 */

import type { PensionPairFormat, PensionPairRow, PensionPairTableModel } from '@/lib/utils/pensionSummary';
import { cachedFormatCurrencyEUR, formatSignedEuro, formatSignedPercentIt, printedSign } from '@/lib/utils/formatters';
import { getMetricValueColor } from '@/lib/utils/metricColors';
import { cn } from '@/lib/utils';

/** One row's height, the unit `useFillRows` hands out. */
export const PAIR_ROW_HEIGHT = 37;

function print(format: PensionPairFormat, value: number): string {
  switch (format) {
    case 'signed-percent':
      return formatSignedPercentIt(value, 2);
    case 'signed-euro':
      return formatSignedEuro(value);
    case 'euro':
      return cachedFormatCurrencyEUR(value, true);
  }
}

/** Signed figures are toned on the PRINTED text; a flow or an amount wears no sign token. */
function tone(format: PensionPairFormat, value: number): string | undefined {
  if (format !== 'signed-percent' && format !== 'signed-euro') return undefined;
  // The euro prints whole, the percentage to two decimals.
  return getMetricValueColor(printedSign(value, format === 'signed-euro' ? 0 : 2), 'percentage');
}

export interface PensionPairTableProps {
  model: PensionPairTableModel;
  /** How many of the model's `extraRows` fit. */
  extraRows: number;
  /** The accessible name of the table («Rendimento per contribuente»). */
  caption: string;
  /** The first row is an estimate (the IRPEF saving): the estimate ink and «~». */
  estimateLead?: boolean;
}

export function PensionPairTable({ model, extraRows, caption, estimateLead }: PensionPairTableProps) {
  const [lead, ...rest] = model.rows;

  const row = (entry: PensionPairRow, isLead: boolean, fill: boolean) => (
    <tr key={entry.key} data-fill-row={fill ? '' : undefined} className="border-t border-border first:border-t-0">
      <th scope="row" className={cn('py-2 pr-2 text-left align-middle font-normal', entry.muted || isLead ? 'text-muted-foreground' : 'text-foreground')}>
        {entry.label}
        {entry.hint && <span className="block text-[11px] text-muted-foreground">{entry.hint}</span>}
      </th>
      {entry.values.map((value, index) => (
        <td
          key={index}
          className={cn(
            'whitespace-nowrap py-2 pl-2 text-right align-middle font-mono tabular-nums',
            isLead ? 'text-[17px] font-semibold leading-none' : entry.muted ? 'text-muted-foreground' : 'text-foreground',
            value !== null && tone(entry.format, value),
            value !== null && isLead && estimateLead && 'text-estimate-figure',
          )}
        >
          {value === null ? '–' : `${isLead && estimateLead ? '~' : ''}${print(entry.format, value)}`}
        </td>
      ))}
    </tr>
  );

  return (
    // `h-full` so the tile's free height is shared by the rows, never piled above the footer.
    <table className="h-full w-full text-[13px]">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <td />
          {model.names.map((name, index) => (
            <th key={index} scope="col" className="pb-1.5 pl-2 text-right text-[12px] font-normal text-muted-foreground">
              {/* A fund's name can be long (a fund linked to nobody is named by it). */}
              <span className="ml-auto block max-w-[11ch] truncate" title={name}>
                {name}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {row(lead, true, false)}
        {rest.map((entry) => row(entry, false, false))}
        {model.extraRows.slice(0, extraRows).map((entry) => row(entry, false, true))}
      </tbody>
    </table>
  );
}
