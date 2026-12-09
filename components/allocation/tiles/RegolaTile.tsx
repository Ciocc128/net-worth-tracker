'use client';

/**
 * RegolaTile — «quando una classe è fuori, e come la rimetto a posto?» (AR4, D-RA3,
 * doc/allocazione-revisione/README.md § 5.2).
 *
 * The account's ONE rebalance rule, chosen once in Allocazione › Strategia and read by Bilanciamento,
 * Accumulo, the model, the monthly email and the PDF. Two rows, each a `SegmentedPill size="sm"`
 * (D-SE1): the band (±2% · ±5% · 5/25 · Personalizza, the same picker as Bilanciamento's trial) and
 * how to cure a drift (selling and buying · only with new money). It lives in the targets' draft: it
 * is saved with «Salva i target» and undone by «Annulla» (D-AR8), so it has no button of its own.
 */

import { SegmentedPill, type SegmentedPillOption } from '@/components/ui/segmented-pill';
import { Tile } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { BandToggle } from '@/components/allocation/BandToggle';
import { describeRebalanceRule } from '@/lib/utils/allocazioneNarrative';
import type { RebalanceMethod, RebalanceRule } from '@/lib/utils/allocationUtils';

const METHOD_OPTIONS: SegmentedPillOption<RebalanceMethod>[] = [
  { value: 'trade', label: 'Vendendo e comprando' },
  { value: 'contributionsOnly', label: 'Solo con nuovi versamenti' },
];

interface RegolaTileProps {
  rule: RebalanceRule;
  onChange: (rule: RebalanceRule) => void;
  /** Nothing saved yet AND the draft still holds the default: the reading says «(predefinita)». */
  isDefault: boolean;
  disabled?: boolean;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3 tablet:flex-row tablet:items-center tablet:justify-between tablet:gap-4">
      <p className="text-[13px] font-medium text-foreground">{label}</p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function RegolaTile({ rule, onChange, isDefault, disabled = false }: RegolaTileProps) {
  return (
    <Tile eyebrow="Regola di ribilanciamento" reading={describeRebalanceRule(rule, isDefault)}>
      <div className="mx-auto mt-1 flex w-full max-w-[720px] flex-col divide-y divide-border">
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
          <SegmentedPill
            size="sm"
            semantics="radio"
            layoutId="strategia-rule-method"
            options={METHOD_OPTIONS}
            value={rule.method}
            onChange={(method) => onChange({ ...rule, method })}
            ariaLabel="Come ribilanci"
            disabled={disabled}
          />
        </Row>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        <NarrativeText segments={describeRebalanceRule(rule, isDefault)} />
      </p>
    </Tile>
  );
}
