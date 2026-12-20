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
 */

import { useId } from 'react';
import { SegmentedPill, type SegmentedPillOption } from '@/components/ui/segmented-pill';
import { Input } from '@/components/ui/input';
import { Tile } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { BandToggle } from '@/components/allocation/BandToggle';
import { describeRebalanceMethod, describeRebalanceRule } from '@/lib/utils/allocazioneNarrative';
import { DEFAULT_MIN_SALE_EUR, MAX_MIN_SALE_EUR, type RebalanceMethod, type RebalanceRule } from '@/lib/utils/allocationUtils';

const METHOD_OPTIONS: SegmentedPillOption<RebalanceMethod>[] = [
  { value: 'trade', label: 'Riporta al target' },
  { value: 'excessOnly', label: 'Taglia il sovrappeso' },
  { value: 'contributionsOnly', label: 'Solo versamenti' },
];

interface RegolaTileProps {
  rule: RebalanceRule;
  onChange: (rule: RebalanceRule) => void;
  /** Nothing saved yet AND the draft still holds the default: the reading says «(predefinita)». */
  isDefault: boolean;
  /** The class with the largest target of the draft: the example under the pill applies the rule to it. */
  largestTarget?: { label: string; targetPercentage: number } | null;
  disabled?: boolean;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3">
      <p className="text-[13px] font-medium text-foreground">{label}</p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function RegolaTile({ rule, onChange, isDefault, largestTarget = null, disabled = false }: RegolaTileProps) {
  const methodHelpId = useId();
  const minSaleId = useId();
  const { sentence, example } = describeRebalanceMethod(rule, largestTarget);
  // A cleared field holds NaN in the draft: shown empty, saved as the default (`normalizeRebalanceRule`).
  const minSale = rule.minSaleEur === undefined ? DEFAULT_MIN_SALE_EUR : rule.minSaleEur;
  const onMethodChange = (method: RebalanceMethod) =>
    onChange(method === 'excessOnly' ? { band: rule.band, method, sellTo: 'halfBand', minSaleEur: rule.minSaleEur ?? DEFAULT_MIN_SALE_EUR } : { band: rule.band, method });
  return (
    <Tile eyebrow="Regola di ribilanciamento" reading={describeRebalanceRule(rule, isDefault)}>
      <div className="mt-1 flex w-full flex-col divide-y divide-border">
        <Row label="Soglia">
          {/* `disabled` (demo): the picker has no disabled prop, so the fieldset greys and blocks it. */}
          <fieldset disabled={disabled} className="min-w-0 border-0 p-0">
            <BandToggle
              band={rule.band}
              onChange={(band) => onChange({ ...rule, band })}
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
              <label htmlFor={minSaleId} className="text-[12px] text-muted-foreground">
                Ordine minimo
              </label>
              <Input
                id={minSaleId}
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_MIN_SALE_EUR}
                step={100}
                value={Number.isFinite(minSale) ? String(minSale) : ''}
                onChange={(event) => {
                  const raw = event.target.value;
                  onChange({ ...rule, sellTo: 'halfBand', minSaleEur: raw === '' ? Number.NaN : Number(raw) });
                }}
                disabled={disabled}
                className="h-11 w-[120px] text-right font-mono tabular-nums desktop:h-9"
              />
              <span className="font-mono text-[12px] text-muted-foreground" aria-hidden="true">
                €
              </span>
            </div>
          )}
        </Row>
      </div>
      <div className="sr-only" role="status" aria-live="polite">
        <NarrativeText segments={describeRebalanceRule(rule, isDefault)} />
      </div>
    </Tile>
  );
}
