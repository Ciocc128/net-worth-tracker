/**
 * AllocationBreakdown — the body of the Per classe tile: one flat list, inline accordion at
 * every depth.
 *
 * It used to be a Card of its own with a «Composizione» header and the excluded wealth at its
 * foot. On the redesigned page the Tile is the frame (the eyebrow asks the question, the
 * reading answers it) and the excluded assets have their own tile in the Dettaglio, so this
 * component is now only the rows: no chrome, no header, no second list. The interaction is
 * unchanged on every breakpoint — tap an asset class to reveal its sub-categories, tap a
 * tracked sub-category to reveal its theoretical specific-asset targets — and indentation, not
 * a tinted box, signals depth (a `bg-muted/20` band inside a tile is the box-in-box the tile
 * grid forbids).
 *
 * Classes follow `ASSET_CLASS_SEQUENCE`, the app-wide enumeration, so a class sits where
 * Storico and the Bilanciamento bars put it — and not `ASSET_CLASS_ORDER` from assetService,
 * which drags the Firebase SDK into a tile that never fetches.
 *
 * Expansion animates via `CollapseRegion`, a pure-CSS `grid-template-rows: 0fr → 1fr`
 * transition. doc/guide/convenzioni.md flags Framer `AnimatePresence` + `height:'auto'` as unreliable for
 * lists of sub-items (it left rows stuck at opacity 0); the grid technique needs no height
 * measurement and never gets stuck. Its content stays mounted, so collapsed regions are made
 * `inert` to keep them out of the focus order and the a11y tree.
 *
 * The action colours are resolved ONCE here and passed down — `useActionColors` reads the
 * computed styles after paint, and a hook per row would do that thirty times.
 */
'use client';

import { type ReactNode, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { TILE_FILL_LIST_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { useActionColors } from '@/lib/hooks/useActionColors';
import { useRovingFocus } from '@/lib/hooks/useRovingFocus';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { isDormantClass } from '@/lib/utils/allocazioneSummary';
import {
  ASSET_CLASS_LABELS,
  NO_SUBCATEGORY_LABEL,
  assetClassSequenceIndex,
  filterSpecificAssets,
  groupSubCategoriesByAssetClass,
  hasSpecificAssetTracking,
  type AllocationAction,
  type ClassBandState,
} from '@/lib/utils/allocationUtils';
import { describeNegativeClassNote } from '@/lib/utils/allocazioneNarrative';
import type { AllocationResult, AssetAllocationTarget } from '@/types/assets';
import { AllocationRow } from './AllocationRow';
import { getAssetClassCssVar } from '@/lib/constants/colors';

interface AllocationBreakdownProps {
  /** Banded, with `bySubCategory` ALREADY stripped of orphaned sub-targets (the page does it). */
  allocation: AllocationResult;
  targets: AssetAllocationTarget | null;
  /** Euro of each class sitting in EXCLUDED assets — what a dormant class's note names. */
  excludedByClass?: Record<string, number>;
  /**
   * Each active class against its band (D-RB5): the state, the line under the name and the band's
   * width. Absent = the action chips of before (no caller left without it on Allocazione).
   */
  classStates?: Record<string, ClassRowState>;
  /** The saved method is «Riporta al target»: a class below the band asks to buy, so it wears the hue. */
  belowActs?: boolean;
  /** D-RB10 — per class, the line on the instruments outside the model (`describeOutsideModelLine`). */
  outsideModelByClass?: Record<string, string>;
  className?: string;
}

export interface ClassRowState {
  state: ClassBandState;
  /** `describeClassCure(...)`; empty inside the band. */
  cure: string;
  bandPp: number;
  /** The cure asks for an action now or at the review (`isActingCure`): the chip and the gap wear its hue. */
  acting: boolean;
}

/** The band state a sub-row reads from its banded action — the same strict comparison (`classBandState`). */
const ACTION_STATE: Record<AllocationAction, ClassBandState> = { OK: 'in', COMPRA: 'below', VENDI: 'above' };

/**
 * Where a dormant class's money actually is. «esclusa dall'allocazione · 60.000 €» is the whole
 * point of keeping the row: without it the reader is told a class they own is «in linea» at zero.
 */
function dormantNote(excludedValue: number | undefined): string {
  if (!excludedValue || excludedValue <= 0) return 'senza target e senza valore';
  return `esclusa dall'allocazione · ${cachedFormatCurrencyEUR(excludedValue, true)}`;
}

/**
 * Smooth height collapse via `grid-template-rows` (0fr ↔ 1fr). Content stays mounted so the
 * transition has something to size to; `inert` when closed removes the clipped content from
 * the focus order and the accessibility tree.
 */
function CollapseRegion({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
      )}
    >
      <div className="overflow-hidden" inert={!open}>
        {children}
      </div>
    </div>
  );
}

const toggleKey = (set: Set<string>, key: string): Set<string> => {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

export function AllocationBreakdown({ allocation, targets, excludedByClass, classStates, belowActs = false, outsideModelByClass, className }: AllocationBreakdownProps) {
  const actionColors = useActionColors();
  // The hue of a state that asks for an action: above = VENDI's, below = COMPRA's (only with «Riporta al target»).
  const stateColor = (state: ClassBandState, acting: boolean): string | null =>
    !acting || state === 'in' ? null : actionColors[state === 'above' ? 'VENDI' : 'COMPRA'];
  const subBandState = (action: AllocationAction) => {
    const state = ACTION_STATE[action];
    return { state, color: stateColor(state, state === 'above' || belowActs) };
  };
  const [expandedClasses, setExpandedClasses] = useState<Set<string>>(new Set());
  const [expandedSubs, setExpandedSubs] = useState<Set<string>>(new Set());

  const subCategoriesByClass = groupSubCategoriesByAssetClass(allocation.bySubCategory);
  // A dormant class closes the list, for the reason the residual sleeve does: it is what is LEFT
  // of the plan, so reading it between two verdicts would put a non-verdict in the middle of a
  // column of them.
  const assetClasses = Object.entries(allocation.byAssetClass).sort(([a, dataA], [b, dataB]) => {
    const dormancy = Number(isDormantClass(dataA)) - Number(isDormantClass(dataB));
    return dormancy !== 0 ? dormancy : assetClassSequenceIndex(a) - assetClassSequenceIndex(b);
  });
  // Only the classes that OPEN are focusable, so the roving positions are theirs alone. Built as a
  // map up front: a counter incremented inside the JSX is a reassignment after render, which the
  // React Compiler refuses (`react-hooks/immutability`).
  const rovingIndexByClass = new Map(
    assetClasses
      .filter(([assetClass]) => {
        const subs = subCategoriesByClass[assetClass];
        return !!subs && Object.keys(subs).length > 0;
      })
      .map(([assetClass], index) => [assetClass, index] as const),
  );
  const roving = useRovingFocus(rovingIndexByClass.size);

  if (assetClasses.length === 0) {
    return (
      <p className={cn('text-[13px] leading-[1.45] text-muted-foreground', className)}>
        Nessuna classe da confrontare con un target.{' '}
        <Link href="/dashboard/assets" className="text-foreground underline-offset-2 hover:underline">
          Vai al Patrimonio
        </Link>
      </p>
    );
  }

  return (
    <div className={cn(TILE_FILL_LIST_CLASS, 'divide-y divide-border', className)} {...roving.containerProps}>
      {assetClasses.map(([assetClass, data]) => {
        const subs = subCategoriesByClass[assetClass];
        const hasSubs = !!subs && Object.keys(subs).length > 0;
        const isClassOpen = expandedClasses.has(assetClass);
        const rovingIndex = rovingIndexByClass.get(assetClass);
        const classState = classStates?.[assetClass];
        // The page judges a class still empty today when the active plan gives it a target, and leaves one held
        // without a target out of the states (`selectCountedGaps`).
        const dormant = isDormantClass(data) && !classState;
        const untargetedClass = !!classStates && !classState && !dormant;

        return (
          <div key={assetClass}>
            <AllocationRow
              name={ASSET_CLASS_LABELS[assetClass] ?? assetClass}
              classCssVar={getAssetClassCssVar(assetClass)}
              data={data}
              actionColor={actionColors[data.action]}
              depth={0}
              expandable={hasSubs}
              expanded={isClassOpen}
              onToggle={hasSubs ? () => setExpandedClasses((s) => toggleKey(s, assetClass)) : undefined}
              dormant={dormant}
              untargeted={untargetedClass}
              // A class below zero — its debts outweigh its assets (2026-10-17) — says why under
              // its figures; declared, never clamped.
              note={dormant ? dormantNote(excludedByClass?.[assetClass]) : data.currentValue < 0 ? describeNegativeClassNote(assetClass, data.currentValue) : undefined}
              bandState={
                classState
                  ? { state: classState.state, color: stateColor(classState.state, classState.acting || classState.state === 'above'), cure: classState.cure || undefined, bandPp: classState.bandPp }
                  : undefined
              }
              outsideModel={outsideModelByClass?.[assetClass]}
              rovingProps={rovingIndex === undefined ? undefined : roving.itemProps(rovingIndex)}
            />

            {hasSubs && (
              <CollapseRegion open={isClassOpen}>
                <div className="divide-y divide-border border-t border-border">
                  {/* The sub-rows' «corrente» is a share of THEIR CLASS, not of the portfolio: the
                      column is the same 52px mono one, so the base has to be said or «All World
                      100,0%» under «Azioni 55,1%» reads as "the whole portfolio is All World". */}
                  <p className={cn(TILE_SUB_EYEBROW_CLASS, 'pl-4 pt-2')}>% della classe · target · gap</p>
                  {Object.entries(subs)
                    // Alphabetical, except the residual sleeve, which closes the list: it is what
                    // is LEFT of the class, so reading it between two targeted sleeves would put a
                    // non-verdict in the middle of a column of verdicts.
                    .sort(([a], [b]) => {
                      if (a === NO_SUBCATEGORY_LABEL) return 1;
                      if (b === NO_SUBCATEGORY_LABEL) return -1;
                      return a.localeCompare(b);
                    })
                    .map(([subCategory, subData]) => {
                      const isUntargeted = subCategory === NO_SUBCATEGORY_LABEL;
                      const subKey = `${assetClass}:${subCategory}`;
                      const hasSpecific = hasSpecificAssetTracking(targets, assetClass, subCategory);
                      const isSubOpen = expandedSubs.has(subKey);
                      const specificAssets = hasSpecific ? filterSpecificAssets(allocation.bySpecificAsset, assetClass, subCategory) : {};
                      const specificEntries = Object.entries(specificAssets).sort(([a], [b]) => a.localeCompare(b));

                      return (
                        <div key={subCategory}>
                          <AllocationRow
                            name={subCategory}
                            classCssVar={getAssetClassCssVar(assetClass)}
                            data={subData}
                            actionColor={actionColors[subData.action]}
                            depth={1}
                            untargeted={isUntargeted}
                            bandState={classStates ? subBandState(subData.action) : undefined}
                            expandable={hasSpecific}
                            expanded={isSubOpen}
                            onToggle={hasSpecific ? () => setExpandedSubs((s) => toggleKey(s, subKey)) : undefined}
                          />

                          {hasSpecific && (
                            <CollapseRegion open={isSubOpen}>
                              <div className="border-t border-border pb-1">
                                <p className={cn(TILE_SUB_EYEBROW_CLASS, 'pl-8 pt-2')}>Target teorici</p>
                                {specificEntries.length === 0 ? (
                                  <p className="py-2 pl-8 text-[12px] text-muted-foreground">Nessun asset specifico configurato.</p>
                                ) : (
                                  <div className="divide-y divide-border">
                                    {specificEntries.map(([assetName, assetData]) => (
                                      <AllocationRow
                                        key={assetName}
                                        name={assetName}
                                        data={assetData}
                                        actionColor={actionColors[assetData.action]}
                                        depth={2}
                                        theoretical
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            </CollapseRegion>
                          )}
                        </div>
                      );
                    })}
                </div>
              </CollapseRegion>
            )}
          </div>
        );
      })}
    </div>
  );
}
