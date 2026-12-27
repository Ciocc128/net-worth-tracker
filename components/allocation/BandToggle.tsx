'use client';

/**
 * BandToggle — the rebalance band as a tile aside: ±2% | ±5% | 5/25 | Personalizza.
 *
 * WHY this form: the band is the lever that reclassifies every COMPRA/VENDI/OK on the page, but
 * it is a scope, not a question — so it sits in the Bilanciamento tile's aside as a
 * `SegmentedPill size="sm"` (11px, 28px painted with a mouse, 44px on touch; AR3) instead of the
 * labelled panel with a help popover that `RebalanceBandControl` was. What the band drives is now
 * said in words by the reading under it («entro la soglia del ±2% sono 2 classi su 5 fuori
 * target»), so the panel's explanatory copy became redundant the moment the tile got a reading.
 *
 * The custom value keeps the old rule: a fixed band of 2 or 5 IS its preset, any other fixed
 * value is «Personalizza», and the last custom value is remembered so re-selecting the option
 * restores it (3 by default, between the two presets). The band is session-only page state —
 * nothing is persisted, so there is no Settings write and no demo-mode concern.
 */

import { useId, useState } from 'react';
import Link from 'next/link';
import { TypedNumberField } from '@/components/ui/typed-number-field';
import { draftProblem, type NumberLimits, type NumberRule, type TypedFigure } from '@/lib/utils/numberInput';
import { MIN_RULE_BAND_PP } from '@/lib/utils/allocationUtils';
import { RULE_BAND, RULE_BAND_LIMITS } from '@/lib/utils/targetsDraft';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import { describeBandTrial } from '@/lib/utils/allocazioneNarrative';
import { STRATEGIA_RULE_HREF } from '@/lib/utils/allocationChain';
import { TILE_FOOTER_ACTION_CLASS } from '@/components/ui/tile';

interface BandToggleProps {
  band: RebalanceBand;
  onChange: (band: RebalanceBand, typed?: TypedFigure) => void;
  /** The text of the custom field, when the parent keeps it (the saved rule); otherwise the toggle does. */
  typed?: TypedFigure;
  fieldId?: string;
  refused?: boolean;
  /**
   * The account's saved rule band (AR4). Given: a line under the pill says whether the pill shows
   * the rule («La tua regola · cambiala in Strategia») or a session trial («Prova · la tua regola è
   * 5/25 · cambiala in Strategia»). Absent (the rule's own editor in Strategia): no line.
   */
  ruleBand?: RebalanceBand;
  /** Distinct per mount point, so two pills never share a motion identity. */
  layoutId?: string;
  ariaLabel?: string;
}

type BandOptionKey = '2' | '5' | 'rule525' | 'custom';

const BAND_OPTIONS: ReadonlyArray<{ value: BandOptionKey; label: string }> = [
  { value: '2', label: '±2%' },
  { value: '5', label: '±5%' },
  { value: 'rule525', label: '5/25' },
  { value: 'custom', label: 'Personalizza' },
];

const DEFAULT_CUSTOM_PP = 3;
/** Above this a band no longer classifies anything: every class is «in linea». */
const MAX_CUSTOM_PP = 50;
/** A trial can go down to 0; the saved rule starts at 0,5 (`parseRebalanceRule`). */
const TRIAL_BAND: NumberRule = { kind: 'percent', min: 0, max: MAX_CUSTOM_PP };
const TRIAL_BAND_LIMITS: NumberLimits = { required: 'Scrivi la soglia', max: RULE_BAND_LIMITS.max };

/** Which option is active for the band: 2 and 5 are their presets, any other fixed value is custom. */
function activeKey(band: RebalanceBand): BandOptionKey {
  if (band.type === 'rule525') return 'rule525';
  if (band.pp === 2) return '2';
  if (band.pp === 5) return '5';
  return 'custom';
}

export function BandToggle({ band, onChange, ruleBand, layoutId = 'rebalance-band', ariaLabel = 'Soglia di ribilanciamento', typed, fieldId, refused }: BandToggleProps) {
  const ownFieldId = useId();
  const customFieldId = fieldId ?? ownFieldId;
  // Only a trial keeps its own text: the saved rule's belongs to the targets' draft, which refuses the save on it.
  const [trialTyped, setTrialTyped] = useState<TypedFigure | undefined>();
  const isRule = ruleBand === undefined;
  const selected = activeKey(band);
  // Remembered so «Personalizza» restores the last custom value instead of resetting to 3.
  const [customPp, setCustomPp] = useState<number>(
    band.type === 'fixed' && selected === 'custom' ? band.pp : DEFAULT_CUSTOM_PP,
  );

  const handleSelect = (key: BandOptionKey) => {
    switch (key) {
      case '2':
        onChange({ type: 'fixed', pp: 2 });
        break;
      case '5':
        onChange({ type: 'fixed', pp: 5 });
        break;
      case 'rule525':
        onChange({ type: 'rule525' });
        break;
      case 'custom':
        onChange({ type: 'fixed', pp: customPp });
        break;
    }
  };

  const handleCustom = (next: TypedFigure, value: number | undefined) => {
    // Outside the limits nothing is corrected: the band stays, the field says why, the rule is not saved.
    const min = isRule ? MIN_RULE_BAND_PP : 0;
    const applies = value !== undefined && value >= min && value <= MAX_CUSTOM_PP;
    const pp = applies ? value : band.type === 'fixed' ? band.pp : customPp;
    if (applies) setCustomPp(pp);
    const kept = { draft: next.draft, applied: pp };
    setTrialTyped(kept);
    onChange({ type: 'fixed', pp }, kept);
  };

  const shownTyped = isRule ? typed : trialTyped;
  const limits = isRule ? RULE_BAND_LIMITS : TRIAL_BAND_LIMITS;
  // A figure outside the limits reads fine, so the field has to say it; an unreadable one says itself on leaving.
  const bandError =
    shownTyped && shownTyped.draft.reading.status !== 'invalid' && band.type === 'fixed' && Object.is(shownTyped.applied, band.pp)
      ? (draftProblem(shownTyped.draft, isRule ? RULE_BAND : TRIAL_BAND, limits) ?? undefined)
      : undefined;
  const trial = ruleBand ? describeBandTrial({ band, ruleBand }) : null;
  return (
    <div className="flex flex-col gap-1.5">
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedPill size="sm" semantics="radio" layoutId={layoutId} options={BAND_OPTIONS} value={selected} onChange={handleSelect} ariaLabel={ariaLabel} />
      {selected === 'custom' && (
        // A naked number box with «pp» beside it told the eye nothing; the `aria-label` covered
        // only a screen reader. The visible label says what the figure is, and 32px is the
        // desktop dense floor — `desktop:h-7` is 28px and is never a target (doc/guide/convenzioni.md).
        <div className="flex items-center gap-1.5">
          <label htmlFor={customFieldId} className="text-[11px] text-muted-foreground">
            ±
          </label>
          <div className="w-16">
            <TypedNumberField
              id={customFieldId}
              rule={isRule ? RULE_BAND : TRIAL_BAND}
              figure={band.type === 'fixed' ? band.pp : customPp}
              typed={isRule ? typed : trialTyped}
              onTyped={handleCustom}
              refused={refused}
              error={bandError}
              ariaLabel="Soglia personalizzata in punti percentuali"
              className="h-11 w-full px-2 font-mono tabular-nums desktop:h-8 desktop:text-[11px]"
              messageClassName="mt-1 w-40 text-[11px]"
            />
          </div>
          <span className="text-[11px] text-muted-foreground">pp</span>
        </div>
      )}
    </div>
      {trial && (
        <p className="text-[11px] leading-[1.4] text-muted-foreground">
          {trial.text} ·{' '}
          <Link href={STRATEGIA_RULE_HREF} className={TILE_FOOTER_ACTION_CLASS}>
            cambiala in Strategia
          </Link>
        </p>
      )}
    </div>
  );
}
