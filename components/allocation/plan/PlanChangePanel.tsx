'use client';

/**
 * PlanChangePanel — «Cosa cambia», beside the choices that change it (doc/accumulo-semplice/README.md § 6, D-SP3). A
 * running plan reads Adesso against Dopo; a new one has no «Adesso», so it reads today against its end. Below 900px of
 * container it stands above the fields, with the two rows that answer first and the rest behind «Mostra le classi».
 */
import { useState } from 'react';
import { ASSET_CLASS_LABELS } from '@/lib/utils/allocationUtils';
import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt } from '@/lib/utils/formatters';
import {
  PLAN_CHANGE_TITLE,
  PLAN_COL_AFTER,
  PLAN_COL_END,
  PLAN_COL_NOW,
  PLAN_COL_TODAY,
  PLAN_EFFECT_TITLE,
  PLAN_IN_BAND,
  PLAN_IN_BAND_NEW,
  describeInBand,
  describeInstallmentOf,
  type ClassChange,
  type PlanChange,
} from '@/lib/utils/planDialogView';

interface PlanChangePanelProps {
  change: PlanChange;
  /** What there is to invest and the leverage at the end, in words. */
  notes: string[];
}

const ROW_CLASS = 'border-t border-border';
const CELL_CLASS = 'whitespace-nowrap py-2 pl-3 text-right font-mono text-[13px] tabular-nums';
const LABEL_CLASS = 'py-2 text-left text-[13px] font-normal text-foreground';

function ClassCell({ value, strong }: { value: ClassChange['after']; strong?: boolean }) {
  const tone = value?.outOfBand ? 'text-warning-foreground' : strong ? 'text-foreground' : 'text-muted-foreground';
  return (
    <td className={`${CELL_CLASS} ${strong ? 'font-semibold' : ''} ${tone}`}>
      {value ? formatPercentageIt(value.pct, 1) : '—'}
      {value?.outOfBand && <span className="sr-only"> fuori banda</span>}
    </td>
  );
}

export function PlanChangePanel({ change, notes }: PlanChangePanelProps) {
  const [open, setOpen] = useState(false);
  const { month, installmentBeforeEur, installmentAfterEur, inBandBefore, inBandAfter, classes } = change;
  const running = installmentBeforeEur !== null;
  const allIn = inBandAfter.total > 0 && inBandAfter.inBand === inBandAfter.total;
  const more = open ? '' : 'hidden @[900px]:table-row';
  return (
    <aside aria-label={running ? PLAN_CHANGE_TITLE : PLAN_EFFECT_TITLE} className="self-start rounded-xl bg-muted p-4">
      <p className="text-xs font-medium text-muted-foreground">{running ? PLAN_CHANGE_TITLE : PLAN_EFFECT_TITLE}</p>
      {!running && month && (
        <p className="mt-2 flex items-baseline justify-between gap-3 text-[13px] text-foreground">
          <span>{describeInstallmentOf(month)}</span>
          <span className="font-mono font-semibold tabular-nums">{cachedFormatCurrencyEUR(installmentAfterEur, true)}</span>
        </p>
      )}
      <table className="mt-2 w-full">
        <thead>
          <tr>
            <td />
            <th scope="col" className="py-1.5 pl-3 text-right text-xs font-medium text-muted-foreground">{running ? PLAN_COL_NOW : PLAN_COL_TODAY}</th>
            <th scope="col" className="whitespace-nowrap py-1.5 pl-3 text-right text-xs font-medium text-muted-foreground">{running ? PLAN_COL_AFTER : PLAN_COL_END}</th>
          </tr>
        </thead>
        <tbody>
          {running && month && (
            <tr className={ROW_CLASS}>
              <th scope="row" className={LABEL_CLASS}>{describeInstallmentOf(month)}</th>
              <td className={`${CELL_CLASS} text-muted-foreground`}>{cachedFormatCurrencyEUR(installmentBeforeEur, true)}</td>
              <td className={`${CELL_CLASS} font-semibold text-foreground`}>{cachedFormatCurrencyEUR(installmentAfterEur, true)}</td>
            </tr>
          )}
          {inBandAfter.total > 0 && (
            <tr className={ROW_CLASS}>
              <th scope="row" className={LABEL_CLASS}>{running ? PLAN_IN_BAND : PLAN_IN_BAND_NEW}</th>
              <td className={`${CELL_CLASS} text-muted-foreground`}>{describeInBand(inBandBefore)}</td>
              <td className={`${CELL_CLASS} font-semibold ${allIn ? 'text-positive' : 'text-foreground'}`}>{describeInBand(inBandAfter)}</td>
            </tr>
          )}
          {classes.map((row) => (
            <tr key={row.assetClass} className={`${ROW_CLASS} ${more}`}>
              <th scope="row" className={LABEL_CLASS}>
                {ASSET_CLASS_LABELS[row.assetClass] ?? row.assetClass}{' '}
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">target {formatNumberIt(row.targetPct, Number.isInteger(Math.round(row.targetPct * 10) / 10) ? 0 : 1)}</span>
              </th>
              <ClassCell value={row.before} />
              <ClassCell value={row.after} strong />
            </tr>
          ))}
        </tbody>
      </table>
      {notes.length > 0 && <p className={`mt-3 text-[12px] leading-[1.5] text-muted-foreground ${open ? '' : 'hidden @[900px]:block'}`}>{notes.join(' ')}</p>}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mb-2 mt-1 flex min-h-11 items-center text-[12px] text-foreground underline underline-offset-2 @[900px]:hidden"
      >
        {open ? 'Nascondi le classi' : 'Mostra le classi'}
      </button>
    </aside>
  );
}
