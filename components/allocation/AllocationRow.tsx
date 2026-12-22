/**
 * AllocationRow — one line of the Per classe tile, plus its tick.
 *
 * The old row was a block (name, a dominant euro value, a micro line, the bar): right for a
 * page whose composition section WAS the page, wrong inside a tile where six classes and their
 * sub-categories must read as one list. Here a row is exactly ONE line — name and chip on the
 * left, then three aligned mono columns (current %, target %, gap €) — and the 3px TargetTick
 * beneath it. The euro value went away on purpose: the tile's question is «how far from the
 * target?», and the current value answers a different one (Patrimonio's).
 *
 * The columns have fixed widths so the figures align down the whole list, sub-categories
 * included; a row that cannot expand keeps a spacer where the chevron would be, so the numbers
 * never shift by 14px between an expandable class and a leaf. The gap carries the operation's
 * sign (+ there is too much, − something is missing) in the ACTION colour, never in the sign
 * tokens: a drift is neither a gain nor a loss (doc/guide/convenzioni.md → Layout and Color Tokens).
 *
 * The "theoretical" variant is for specific-asset TARGETS, whose current value is always 0
 * (they are not linked to real holdings). A 0% column and an empty tick there would read as
 * missing data, so that variant prints the target alone and draws no tick.
 *
 * The "untargeted" variant is its mirror — the residual «Senza sottocategoria» sleeve, which has
 * a real weight and NO target. It prints the share and the value and stops: a target column, a
 * gap and an action chip would all answer «troppo o troppo poco?», and the honest answer there
 * is «classificalo», which no chip can say. It exists so the sleeves visibly reach 100%.
 *
 * The "dormant" variant is the third absence (2026-09-21): a class with neither allocated value
 * nor a target, which exists only because the target document carries a 0% entry for it. It cannot
 * be off target, so an OK chip on it is a verdict on a void — and it was: Per classe printed
 * «Immobili · OK · 0,0% · 0% · 0 €» while the Previdenza tile, on the same screen, printed
 * «Immobili 60.000 € · 20%», because the house is `excluded`. The row stays so a configured
 * target never vanishes, drops every verdict, and `note` says where its money actually is.
 *
 * NO `aria-label` on the row (2026-09-21): an accessible name on a `role="button"` REPLACES its
 * contents, so «Espandi Azioni» made a screen reader hear eight class names and not one figure —
 * the tile IS the page's data table. The chevron carries the expand/collapse wording instead.
 */
'use client';

import type { KeyboardEvent } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatPercentage } from '@/lib/services/chartService';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import type { AllocationData } from '@/types/assets';
import type { ClassBandState } from '@/lib/utils/allocationUtils';
import { ActionChip, BandStateChip } from './ActionChip';
import { TargetTick } from './TargetTick';

interface AllocationRowProps {
  name: string;
  /** CSS custom property of the row's asset class (`--chart-3`), for the tick's fill where the theme asks for it. */
  classCssVar?: string;
  data: AllocationData;
  /** Resolved, legibility-clamped colour for this row's action (from `useActionColors()`, once per tile). */
  actionColor: string;
  /** 0 = asset class, 1 = sub-category, 2 = specific-asset target. Drives indent and scale. */
  depth?: 0 | 1 | 2;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  /** Theoretical specific-asset target (current value always 0 → the target alone, no tick). */
  theoretical?: boolean;
  /** Residual sleeve with no target (→ share and value alone, no chip, no gap, no tick). */
  untargeted?: boolean;
  /** Class with neither value nor target (→ the note alone, no chip, no columns, no tick). */
  dormant?: boolean;
  /**
   * Where a dormant class's money actually is, when any: «esclusa dall'allocazione · 60.000 €»;
   * on a class with a verdict, the line under its figures (a class below zero: why).
   */
  note?: string;
  /**
   * The row against its band (D-RB5): the chip says the state, `color` (null = neutral) colours the
   * chip and the gap only when the state asks for an action, `cure` is the line under the name and
   * `bandPp` draws the band around the target on the tick. Absent = the action chip of before.
   */
  bandState?: { state: ClassBandState; color: string | null; cure?: string; bandPp?: number };
  /** D-RB10 — «fuori dal modello: EIMI · 2.000 €»: instruments the class holds and the model does not name. */
  outsideModel?: string;
  /** From `useRovingFocus().itemProps(i)`: makes the whole list ONE Tab stop. */
  rovingProps?: { tabIndex: number; onFocus: () => void; 'data-roving-item': string };
}

const DEPTH_PADDING: Record<0 | 1 | 2, string> = {
  0: '',
  1: 'pl-4',
  2: 'pl-8',
};

const MINUS = '−';

/** «+8085 €» over target, «−2500 €» under; «0 €» once the cents are dropped and nothing is left. */
function formatGap(differenceValue: number): string {
  const rounded = Math.round(Math.abs(differenceValue));
  if (rounded === 0) return cachedFormatCurrencyEUR(0, true);
  return `${differenceValue > 0 ? '+' : MINUS}${cachedFormatCurrencyEUR(rounded, true)}`;
}

export function AllocationRow({
  name,
  classCssVar,
  data,
  actionColor,
  depth = 0,
  expandable = false,
  expanded = false,
  onToggle,
  theoretical = false,
  untargeted = false,
  dormant = false,
  note,
  bandState,
  outsideModel,
  rovingProps,
}: AllocationRowProps) {
  const isInteractive = expandable && !!onToggle;
  /** Three different absences, three different forms — and none of them wears a verdict. */
  const withoutVerdict = untargeted || dormant;
  // A class row is the tile's 13px row; everything under it steps down to 12px so depth reads
  // from the type as well as from the indent.
  const rowText = depth === 0 ? 'text-[13px]' : 'text-[12px]';
  // The gap wears the hue only when the row asks for an action: the band state's colour, else the action's.
  const gapColor = bandState ? bandState.color : data.action !== 'OK' ? actionColor : null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onToggle!();
    }
  };

  return (
    <div
      className={cn(
        'flex flex-col justify-center py-2',
        DEPTH_PADDING[depth],
        isInteractive &&
          'min-h-[44px] cursor-pointer rounded-md transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset desktop:min-h-0',
      )}
      role={isInteractive ? 'button' : undefined}
      tabIndex={isInteractive ? 0 : undefined}
      aria-expanded={expandable ? expanded : undefined}
      onClick={isInteractive ? onToggle : undefined}
      onKeyDown={handleKeyDown}
      {...(isInteractive ? rovingProps : undefined)}
    >
      {/* The figures never wrap and never squeeze the name out: below ~140px of room for it (a 390px
          phone with the tile's padding) the name and chip take the first line and the columns drop to a
          second one, right-aligned — the tick under both still reads as the row's. */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <div className="flex min-w-0 flex-1 basis-[140px] items-center gap-2">
          <span className={cn('truncate font-medium', withoutVerdict ? 'text-muted-foreground' : 'text-foreground', rowText)} title={name}>
            {name}
          </span>
          {!withoutVerdict &&
            (bandState ? <BandStateChip state={bandState.state} color={bandState.color} /> : <ActionChip action={data.action} color={actionColor} />)}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2.5">

        {dormant ? (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {note ?? 'senza target e senza valore'}
          </span>
        ) : untargeted ? (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {formatPercentage(data.currentPercentage, 1)} · {cachedFormatCurrencyEUR(data.currentValue, true)} · senza target
          </span>
        ) : theoretical ? (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            target {formatPercentage(data.targetPercentage, 0)} · {cachedFormatCurrencyEUR(data.targetValue, true)}
          </span>
        ) : (
          <>
            <span className={cn('w-[52px] shrink-0 text-right font-mono tabular-nums text-foreground', rowText)}>
              {formatPercentage(data.currentPercentage, 1)}
            </span>
            <span className="w-[44px] shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatPercentage(data.targetPercentage, 0)}
            </span>
            <span
              className={cn('min-w-[76px] shrink-0 text-right font-mono tabular-nums', rowText, gapColor === null && 'text-muted-foreground')}
              style={gapColor !== null ? { color: gapColor } : undefined}
            >
              {formatGap(data.differenceValue)}
            </span>
          </>
        )}

        {/* The chevron, or its footprint: the columns above must not move between a class that opens
            and a leaf. It carries the expand wording as `sr-only` text, so the row's own figures stay
            the accessible name of the button. */}
        {expandable ? (
          <>
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none',
                expanded && 'rotate-90',
              )}
              aria-hidden="true"
            />
            <span className="sr-only">{expanded ? 'Comprimi' : 'Espandi'}</span>
          </>
        ) : (
          <span className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        </div>
      </div>

      {/* What happens to the class, under its name (D-RB5): «la correggono i versamenti». */}
      {!withoutVerdict && (bandState?.cure || outsideModel) && (
        // Two lines, side by side where the tile is wide enough for both (TB2: Per classe takes 7 columns at `desktop:`).
        <div className="mt-0.5 flex flex-col gap-y-0.5 text-[11px] leading-[1.4] text-muted-foreground desktop:flex-row desktop:flex-wrap desktop:gap-x-4">
          {bandState?.cure && <p>{bandState.cure}</p>}
          {outsideModel && <p>{outsideModel}</p>}
        </div>
      )}

      {!theoretical && !withoutVerdict && (
        <TargetTick
          className="mt-1"
          color={classCssVar ? `var(--allocation-row-bar, var(${classCssVar}))` : undefined}
          currentPercentage={data.currentPercentage}
          targetPercentage={data.targetPercentage}
          bandPp={bandState?.bandPp}
        />
      )}

      {/* A row with a verdict can still carry a note: the class below zero says that its debts
          outweigh its assets («−3.000 €: i prestiti superano i conti», 2026-10-17). */}
      {!withoutVerdict && note && (
        <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">{note}</p>
      )}
    </div>
  );
}
