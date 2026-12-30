'use client';

/**
 * RegolaTile — «quando una classe è fuori, e come la rimetto a posto?» (AR4, D-RA3,
 * doc/allocazione-revisione/README.md § 5.2).
 *
 * The account's ONE rebalance rule, chosen once in Allocazione › Strategia and read by Bilanciamento,
 * Accumulo, the model, the monthly email and the PDF. Two rows, each a `SegmentedPill size="sm"`
 * (D-SE1): the band (±2% · ±5% · 5/25 · Personalizza, the same picker as Bilanciamento's trial) and
 * how to cure a drift — «Riporta al target» · «Taglia il sovrappeso» · «Solo versamenti» (D-RB7,
 * doc/ribilanciamento-2027/README.md § 5.5), with a sentence on what the chosen method does and an
 * example on the largest class's target under the pill, and «Ordine minimo» with «Taglia il
 * sovrappeso». It lives in the targets' draft: it is saved with «Salva i target» and undone by
 * «Annulla» (D-AR8), so it has no button of its own.
 *
 * RC3 (D-RC14, doc/ribilanciamento-2027/revisione-trimestrale.md § 5.9): a third row «Ogni quanto rivedi» — Mensile ·
 * Trimestrale · Semestrale · Annuale — with the calendar it implies and the next review's date under the pill.
 */

import { useId } from 'react';
import { SegmentedPill, type SegmentedPillOption } from '@/components/ui/segmented-pill';
import { TypedNumberField } from '@/components/ui/typed-number-field';
import { MIN_SALE, MIN_SALE_FIELD_ID, RULE_BAND_FIELD_ID } from '@/lib/utils/targetsDraft';
import type { TypedFigure } from '@/lib/utils/numberInput';
import { Tile } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { TILE_ACTION_CLASS } from '@/components/allocation/tiles/accumuloShared';
import { NarrativeText } from '@/components/ui/narrative-text';
import { BandToggle } from '@/components/allocation/BandToggle';
import { describeRebalanceMethod, describeRebalanceRule } from '@/lib/utils/allocazioneNarrative';
import { DEFAULT_MIN_SALE_EUR, DEFAULT_REVIEW_EVERY, resolveReviewEvery, type RebalanceMethod, type RebalanceRule, type ReviewEvery } from '@/lib/utils/allocationUtils';
import { describeReviewCadence } from '@/lib/utils/reviewNarrative';
import { reviewStatus } from '@/lib/utils/reviewCalendar';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

/** At 390 a pill of long labels wraps: scrolled, the last ones were out of sight. */
const WRAP_PILL_CLASS = 'flex-wrap justify-start rounded-3xl';

const EVERY_OPTIONS: SegmentedPillOption<ReviewEvery>[] = [
  { value: 'month', label: 'Mensile' },
  { value: 'quarter', label: 'Trimestrale' },
  { value: 'semester', label: 'Semestrale' },
  { value: 'year', label: 'Annuale' },
];

const METHOD_OPTIONS: SegmentedPillOption<RebalanceMethod>[] = [
  { value: 'trade', label: 'Riporta al target' },
  { value: 'excessOnly', label: 'Taglia il sovrappeso' },
  { value: 'contributionsOnly', label: 'Solo versamenti' },
];

interface RegolaTileProps {
  rule: RebalanceRule;
  onChange: (rule: RebalanceRule, typed?: { bandTyped?: TypedFigure; minSaleTyped?: TypedFigure }) => void;
  /** The texts of the custom band and of the minimum order, kept by the targets' draft. */
  bandTyped?: TypedFigure;
  minSaleTyped?: TypedFigure;
  refused?: boolean;
  /** Nothing saved yet AND the draft still holds the default: the reading says «(predefinita)». */
  isDefault: boolean;
  /** The class with the largest target of the draft: the example under the pill applies the rule to it. */
  largestTarget?: { label: string; targetPercentage: number } | null;
  disabled?: boolean;
  /** The date of the last confirmed review (`null` = none): the next review's date under the cadence pill. */
  lastReviewDate?: string | null;
  /** «Chiudi»: back to the read tile. Absent while the rule is edited but not saved (the bar is the way out). */
  onClose?: () => void;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3">
      <p className="text-[13px] font-medium text-foreground">{label}</p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function RegolaTile({ rule, onChange, isDefault, largestTarget = null, disabled = false, lastReviewDate = null, bandTyped, minSaleTyped, refused = false, onClose }: RegolaTileProps) {
  const methodHelpId = useId();
  const everyHelpId = useId();
  const every = resolveReviewEvery(rule);
  const cadence = describeReviewCadence(every, reviewStatus(getItalyDateIso(), every, lastReviewDate));
  // The default cadence is never written (`normalizeRebalanceRule`): choosing it drops the key.
  const withEvery = (next: RebalanceRule, value: ReviewEvery = every): RebalanceRule => {
    const { reviewEvery: _drop, ...rest } = next;
    void _drop;
    return value === DEFAULT_REVIEW_EVERY ? rest : { ...rest, reviewEvery: value };
  };
  const { sentence, example } = describeRebalanceMethod(rule, largestTarget);
  // A cleared field holds NaN in the draft: shown empty, saved as the default (`normalizeRebalanceRule`).
  const minSale = rule.minSaleEur === undefined ? DEFAULT_MIN_SALE_EUR : rule.minSaleEur;
  const onMethodChange = (method: RebalanceMethod) =>
    onChange(withEvery(method === 'excessOnly' ? { band: rule.band, method, sellTo: 'halfBand', minSaleEur: rule.minSaleEur ?? DEFAULT_MIN_SALE_EUR } : { band: rule.band, method }));
  return (
    <Tile eyebrow="Regola di ribilanciamento" reading={describeRebalanceRule(rule, isDefault)}>
      <div className="mt-1 flex w-full flex-col divide-y divide-border">
        <Row label="Soglia">
          {/* `disabled` (demo): the picker has no disabled prop, so the fieldset greys and blocks it. */}
          <fieldset disabled={disabled} className="min-w-0 border-0 p-0">
            <BandToggle
              band={rule.band}
              onChange={(band, typed) => onChange({ ...rule, band }, { bandTyped: typed })}
              typed={bandTyped}
              fieldId={RULE_BAND_FIELD_ID}
              refused={refused}
              layoutId="strategia-rule-band"
              ariaLabel="Soglia della regola di ribilanciamento"
            />
          </fieldset>
        </Row>
        <Row label="Come ribilanci">
          <div aria-describedby={methodHelpId}>
            <SegmentedPill
              size="sm"
              semantics="radio"
              layoutId="strategia-rule-method"
              options={METHOD_OPTIONS}
              value={rule.method}
              onChange={onMethodChange}
              ariaLabel="Come ribilanci"
              className={WRAP_PILL_CLASS}
              disabled={disabled}
            />
          </div>
          <div id={methodHelpId} className="mt-3 flex flex-col gap-1.5">
            <NarrativeText segments={sentence} className="text-[13px] leading-[1.5] text-foreground" figureClassName="text-foreground" />
            {example && (
              <NarrativeText segments={example} className="text-[12px] leading-[1.5] text-muted-foreground" figureClassName="text-foreground" />
            )}
          </div>
          {rule.method === 'excessOnly' && (
            <div className="mt-3 flex items-center gap-3">
              <label htmlFor={MIN_SALE_FIELD_ID} className="text-[12px] text-muted-foreground">
                Ordine minimo
              </label>
              <div className="w-[120px]">
                <TypedNumberField
                  id={MIN_SALE_FIELD_ID}
                  rule={MIN_SALE}
                  figure={minSale}
                  typed={minSaleTyped}
                  emptyFigure={Number.NaN}
                  refused={refused}
                  onTyped={(typed, value) => onChange({ ...rule, sellTo: 'halfBand', minSaleEur: value }, { minSaleTyped: typed })}
                  disabled={disabled}
                  className="h-11 w-full text-right font-mono tabular-nums desktop:h-9"
                  messageClassName="mt-1 justify-end text-right text-[12px]"
                />
              </div>
              <span className="font-mono text-[12px] text-muted-foreground" aria-hidden="true">
                €
              </span>
            </div>
          )}
        </Row>
        <Row label="Ogni quanto rivedi">
          <div aria-describedby={everyHelpId}>
            <SegmentedPill
              size="sm"
              semantics="radio"
              layoutId="strategia-rule-every"
              options={EVERY_OPTIONS}
              value={every}
              onChange={(value) => onChange(withEvery(rule, value))}
              ariaLabel="Ogni quanto rivedi"
              className={WRAP_PILL_CLASS}
              disabled={disabled}
            />
          </div>
          <div id={everyHelpId} className="mt-3">
            <NarrativeText segments={cadence} className="text-[12px] leading-[1.5] text-muted-foreground" figureClassName="text-foreground" />
          </div>
        </Row>
      </div>
      {onClose && (
        <div className="mt-auto flex border-t border-border pt-3.5">
          <Button variant="outline" className={TILE_ACTION_CLASS} onClick={onClose}>
            Chiudi
          </Button>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        <NarrativeText segments={describeRebalanceRule(rule, isDefault)} />
      </div>
    </Tile>
  );
}
