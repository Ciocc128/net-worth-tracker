'use client';

/**
 * PlanInstruments — the instruments of the plan's window (doc/accumulo-semplice/README.md § 5.5, § 6). It prints where
 * each one goes and what the first installment buys; there is no weight to type. What the reader can do on a row is in
 * its ⋯ menu, and the choices that need more than a click open under the row.
 *
 * One table at every width: below 560px of container the two weights move under the name, so nothing scrolls sideways.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import type { Asset } from '@/types/assets';
import type { MonthKey, PlanDisposal } from '@/types/accumulationPlan';
import { addMonths, type AddableAsset } from '@/lib/utils/accumulationPlanUtils';
import { STRATEGIA_MODEL_HREF } from '@/lib/utils/allocationChain';
import { partialSaleProblem, partialSaleRule } from '@/lib/utils/allocationFigures';
import type { OwnWeights, WeightSource } from '@/lib/utils/accumulationPlanEdit';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { isUnreadable, type TypedFigure } from '@/lib/utils/numberInput';
import { describeAddableAsset, monthLabelLong } from '@/lib/utils/accumulationNarrative';
import {
  PLAN_ACTION_CLOSE_PANEL,
  PLAN_ACTION_KEEP,
  PLAN_ACTION_NEW_ASSET,
  PLAN_ACTION_REPLACE,
  PLAN_ACTION_SELL_ALL,
  PLAN_ACTION_SELL_PART,
  PLAN_ACTION_SPLIT,
  PLAN_COL_END,
  PLAN_COL_TODAY,
  PLAN_NEEDS_MODEL,
  PLAN_NEEDS_MODEL_ACTION,
  PLAN_REPLACE_HINT,
  PLAN_REPLACE_MERGES,
  PLAN_SALE_MONTH,
  PLAN_SELL_FIELD,
  PLAN_WEIGHTS_MODEL,
  PLAN_WEIGHTS_ONLY,
  PLAN_WEIGHTS_OWN,
  PLAN_WEIGHTS_TITLE,
  describeInstallmentOf,
  describePurchaseNote,
  describeSale,
  describeShares,
  describeStillRows,
  type InstrumentRow,
} from '@/lib/utils/planDialogView';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TypedNumberField } from '@/components/ui/typed-number-field';

/** An instrument «Sostituisci» may take: outside the plan, or already in it on its own (the two then become one). */
export type ReplacementOption = AddableAsset & { inPlan: boolean };

export interface InstrumentActions {
  replace: (positionId: string, assetId: string) => void;
  /** «+ Nuovo asset»: created empty, then it buys in the position's place. */
  replaceWithNew: (positionId: string) => void;
  split: (positionId: string) => void;
  sellPart: (assetId: string, quantity: number, typed: TypedFigure) => void;
  sellAll: (assetId: string) => void;
  keep: (assetId: string) => void;
  moveSale: (assetId: string, monthIndex: number) => void;
}

interface PlanInstrumentsProps {
  rows: { bought: InstrumentRow[]; still: InstrumentRow[] };
  sources: WeightSource[];
  source: WeightSource;
  own: OwnWeights;
  onSource: (source: WeightSource) => void;
  /** The first installment the window writes. */
  firstMonth: MonthKey;
  assetsById: ReadonlyMap<string, Asset>;
  optionsFor: (positionId: string) => ReplacementOption[];
  disposals: PlanDisposal[];
  /** The saved sales whose month can change, and the installments they can go to. */
  movable: { assetIds: ReadonlySet<string>; firstIndex: number; months: number };
  typed: Record<string, TypedFigure>;
  actions: InstrumentActions;
}

const HEAD_CLASS = 'py-1.5 text-right text-xs font-medium text-muted-foreground';
const WIDE_CELL = 'hidden @[560px]:table-cell';
const COLUMNS = 5;
const menuId = (key: string) => `plan-row-${key}`;

type Panel = { key: string; kind: 'replace' | 'sell' };

export function PlanInstruments({ rows, sources, source, own, onSource, firstMonth, assetsById, optionsFor, disposals, movable, typed, actions }: PlanInstrumentsProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [showStill, setShowStill] = useState(false);

  if (sources.length === 0) {
    return (
      <section>
        <h3 className="text-xs font-medium text-muted-foreground">{PLAN_WEIGHTS_TITLE}</h3>
        <p className="mt-2 max-w-[60ch] text-[13px] text-foreground">{PLAN_NEEDS_MODEL}</p>
        <Button asChild variant="outline" className="mt-3 h-11 text-[12px] desktop:h-8">
          <Link href={STRATEGIA_MODEL_HREF}>{PLAN_NEEDS_MODEL_ACTION}</Link>
        </Button>
      </section>
    );
  }

  const closePanel = (key: string) => {
    setPanel(null);
    requestAnimationFrame(() => document.getElementById(menuId(key))?.focus());
  };

  const itemsFor = (row: InstrumentRow): MenuItem[] => {
    const { positionId, assetId, sale } = row;
    const held = assetsById.get(assetId)?.quantity ?? 0;
    const alone = row.groupTickers.length === 0;
    const items: MenuItem[] = [];
    if (positionId && !sale?.locked) items.push({ label: PLAN_ACTION_REPLACE, opensPanel: true, run: () => setPanel({ key: row.key, kind: 'replace' }) });
    if (positionId && !alone) items.push({ label: PLAN_ACTION_SPLIT, run: () => actions.split(positionId) });
    if (sale && !sale.locked) items.push({ label: PLAN_ACTION_KEEP, run: () => actions.keep(sale.assetId) });
    // An instrument in a group is sold after «Separa»: the group has one weight.
    if (alone && held > 0 && !row.saleSettled) {
      if (positionId && (partialSaleRule(held).max ?? 0) > 0) items.push({ label: PLAN_ACTION_SELL_PART, opensPanel: true, run: () => setPanel({ key: row.key, kind: 'sell' }) });
      if (!sale || sale.quantity !== undefined) items.push({ label: PLAN_ACTION_SELL_ALL, run: () => actions.sellAll(assetId) });
    }
    return items;
  };

  const weights = (row: InstrumentRow) =>
    row.todayPct === null || row.finalPct === null ? '' : `${formatPercentageIt(row.todayPct, 1)} → ${formatPercentageIt(row.finalPct, 1)}`;

  const renderRow = (row: InstrumentRow) => {
    const { purchase, sale, positionId } = row;
    const open = panel?.key === row.key ? panel.kind : null;
    const note = describePurchaseNote(purchase, firstMonth);
    const identity = [row.ticker, row.groupTickers.length > 0 ? `con ${row.groupTickers.join(', ')}` : ''].filter(Boolean).join(' · ');
    const narrow = [identity, weights(row)].filter(Boolean).join(' · ');
    const disposal = sale ? disposals.find((d) => d.assetId === sale.assetId) : undefined;
    return [
      <tr key={row.key} className={open ? '' : 'border-b border-border'}>
        <th scope="row" className="min-w-0 py-2 pr-2 text-left font-normal">
          <span className="block text-[13px] leading-snug text-foreground [overflow-wrap:anywhere]">{row.name}</span>
          <span className="block text-[11px] text-muted-foreground">
            <span className="hidden @[560px]:inline">{identity}</span>
            <span className="tabular-nums @[560px]:hidden">{narrow}</span>
          </span>
          {sale && <span className="block text-[11px] text-foreground">{row.groupTickers.length > 0 && sale.ticker ? `${sale.ticker}: ` : ''}{describeSale(sale)}</span>}
          {disposal && movable.assetIds.has(disposal.assetId) && (
            <SaleMonthSelect disposal={disposal} firstIndex={movable.firstIndex} months={movable.months} firstMonth={firstMonth} onChange={(index) => actions.moveSale(disposal.assetId, index)} />
          )}
        </th>
        <td className={`${WIDE_CELL} px-2 py-2 text-right font-mono text-[13px] tabular-nums text-muted-foreground`}>{row.todayPct === null ? '—' : formatPercentageIt(row.todayPct, 1)}</td>
        <td className={`${WIDE_CELL} px-2 py-2 text-right font-mono text-[13px] font-semibold tabular-nums text-foreground`}>{row.finalPct === null ? '—' : formatPercentageIt(row.finalPct, 1)}</td>
        <td className="whitespace-nowrap py-2 pl-2 pr-1 text-right text-[13px]">
          {purchase.kind === 'now' ? (
            <>
              <span className="text-foreground">{describeShares(purchase.quantity)}</span>
              <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">{cachedFormatCurrencyEUR(purchase.amountEur, true)}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{note}</span>
          )}
        </td>
        <td className="w-9 py-1 text-right"><RowMenu id={menuId(row.key)} name={row.name} items={itemsFor(row)} /></td>
      </tr>,
      open && positionId && (
        <tr key={`${row.key}-panel`} className="border-b border-border">
          <td colSpan={COLUMNS} className="pb-3">
            <RowPanel label={`${open === 'replace' ? PLAN_ACTION_REPLACE.replace('…', '') : PLAN_ACTION_SELL_PART.replace('…', '')} · ${row.name}`} onClose={() => closePanel(row.key)}>
              {open === 'replace' ? (
                <ReplacePicker
                  options={optionsFor(positionId)}
                  onPick={(assetId) => {
                    setPanel(null);
                    actions.replace(positionId, assetId);
                  }}
                  onNew={() => {
                    setPanel(null);
                    actions.replaceWithNew(positionId);
                  }}
                />
              ) : (
                <PartialSale asset={assetsById.get(row.assetId)!} quantity={sale?.quantity} typed={typed[`sale:${row.assetId}`]} onSell={(quantity, next) => actions.sellPart(row.assetId, quantity, next)} />
              )}
            </RowPanel>
          </td>
        </tr>
      ),
    ];
  };

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">{PLAN_WEIGHTS_TITLE}</h3>
        {sources.length > 1 ? (
          <SegmentedPill
            size="sm"
            semantics="radio"
            layoutId="plan-weights-source"
            ariaLabel={PLAN_WEIGHTS_TITLE}
            options={[
              { value: 'model', label: PLAN_WEIGHTS_MODEL },
              { value: 'own', label: PLAN_WEIGHTS_OWN },
            ]}
            value={source}
            onChange={(next) => {
              setPanel(null);
              onSource(next);
            }}
          />
        ) : (
          <p className="text-[12px] text-foreground">{PLAN_WEIGHTS_ONLY[source === 'model' ? 'model' : own]}</p>
        )}
      </div>
      <table className="mt-2 w-full">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="py-1.5 text-left text-xs font-medium text-muted-foreground">Strumento</th>
            <th scope="col" className={`${WIDE_CELL} ${HEAD_CLASS} px-2`}>{PLAN_COL_TODAY}</th>
            <th scope="col" className={`${WIDE_CELL} ${HEAD_CLASS} px-2`}>{PLAN_COL_END}</th>
            <th scope="col" className={`${HEAD_CLASS} whitespace-nowrap pl-2 pr-1`}>{describeInstallmentOf(firstMonth)}</th>
            <th scope="col" className="w-9"><span className="sr-only">Azioni</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.bought.map(renderRow)}
          {showStill && rows.still.map(renderRow)}
        </tbody>
      </table>
      {rows.still.length > 0 && (
        <p className="mt-3 text-[12px] leading-[1.5] text-muted-foreground">
          {describeStillRows(rows.still)}{' '}
          <button
            type="button"
            aria-expanded={showStill}
            onClick={() => setShowStill(!showStill)}
            className="relative text-foreground underline underline-offset-2 before:absolute before:-inset-x-3 before:-inset-y-3.5 before:content-[''] desktop:before:-inset-y-2"
          >
            {showStill ? 'Nascondi' : 'Mostra'}
          </button>
        </p>
      )}
    </section>
  );
}

interface MenuItem {
  label: string;
  run: () => void;
  opensPanel?: boolean;
}

function RowMenu({ id, name, items }: { id: string; name: string; items: MenuItem[] }) {
  // The menu gives the focus back to its button when it closes: not when the choice opened a panel under the row.
  const openedPanel = useRef(false);
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button id={id} variant="ghost" className="-mr-2 h-11 w-11 p-0 text-muted-foreground desktop:h-8 desktop:w-8" aria-label={`Azioni su ${name}`}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (openedPanel.current) event.preventDefault();
          openedPanel.current = false;
        }}
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            className="min-h-11 desktop:min-h-8"
            onSelect={() => {
              openedPanel.current = !!item.opensPanel;
              item.run();
            }}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RowPanel({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} role="group" aria-label={label} tabIndex={-1} className="rounded-lg bg-muted p-3 outline-none">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-[12px] font-medium text-foreground">{label}</p>
        <Button variant="ghost" className="-my-1 h-11 px-2 text-[12px] desktop:h-7" onClick={onClose}>{PLAN_ACTION_CLOSE_PANEL}</Button>
      </div>
      {children}
    </div>
  );
}

function ReplacePicker({ options, onPick, onNew }: { options: ReplacementOption[]; onPick: (assetId: string) => void; onNew: () => void }) {
  return (
    <>
      <p className="mb-2 text-[12px] text-muted-foreground">{PLAN_REPLACE_HINT}</p>
      <ul className="max-h-64 overflow-y-auto">
        {options.map(({ asset, held, neverBought, inPlan }) => (
          <li key={asset.id}>
            <button
              type="button"
              className="min-h-11 w-full rounded-md px-2 py-1.5 text-left text-[12px] text-foreground transition-colors hover:bg-background desktop:min-h-8"
              onClick={() => onPick(asset.id)}
            >
              {describeAddableAsset({ name: asset.name, ticker: getAssetDisplayTicker(asset), held, neverBought })}
              {inPlan && <span className="text-muted-foreground"> · {PLAN_REPLACE_MERGES}</span>}
            </button>
          </li>
        ))}
      </ul>
      <Button variant="outline" className="mt-2 h-11 text-[12px] desktop:h-8" onClick={onNew}>{PLAN_ACTION_NEW_ASSET}</Button>
    </>
  );
}

function PartialSale({ asset, quantity, typed, onSell }: { asset: Asset; quantity: number | undefined; typed: TypedFigure | undefined; onSell: (quantity: number, typed: TypedFigure) => void }) {
  // Past the shares held the figure reads fine, so the field has to be told.
  const problem = typed && !isUnreadable(typed.draft) && Object.is(typed.applied, quantity) ? partialSaleProblem(typed.draft, asset.quantity) : null;
  return (
    <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-foreground">
      <span>{PLAN_SELL_FIELD}</span>
      <span className="w-28">
        <TypedNumberField
          rule={partialSaleRule(asset.quantity)}
          figure={quantity}
          typed={typed}
          error={problem ?? undefined}
          onTyped={(next, value) => onSell(value ?? 0, next)}
          className="h-11 bg-background text-right font-mono tabular-nums desktop:h-8"
          messageClassName="mt-1 text-[11px]"
        />
      </span>
      <span className="text-muted-foreground">su {describeShares(asset.quantity)}</span>
    </label>
  );
}

/** AL11: a saved sale still to do can go to any installment of the calendar, from the first one on. */
function SaleMonthSelect({ disposal, firstIndex, months, firstMonth, onChange }: { disposal: PlanDisposal; firstIndex: number; months: number; firstMonth: MonthKey; onChange: (index: number) => void }) {
  const current = disposal.monthIndex ?? 1;
  const indexes = Array.from({ length: months }, (_, i) => firstIndex + i);
  // The saved month stays on show even when the calendar no longer has it: before its first installment, or past a shortened end.
  if (current < firstIndex) indexes.unshift(current);
  else if (!indexes.includes(current)) indexes.push(current);
  return (
    <Select value={String(current)} onValueChange={(value) => onChange(Number(value))}>
      <SelectTrigger className="mt-1 h-11 w-44 text-[12px] desktop:h-7" aria-label={PLAN_SALE_MONTH}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {indexes.map((index) => (
          <SelectItem key={index} value={String(index)}>{monthLabelLong(addMonths(firstMonth, index - firstIndex))}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
