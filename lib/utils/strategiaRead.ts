/**
 * Allocazione › Strategia as it is READ (doc/accumulo-semplice § 6, D-SP5): the rows of the class table
 * (target, band, today, model), the line that names the classes without a target, and the rule as four
 * label → value rows. Pure: no component re-derives a band or a percentage.
 */
import type { AllocationData, AssetAllocationTarget, AssetClass } from '@/types/assets';
import type { RebalanceBand, RebalanceRule } from './allocationUtils';
import { ASSET_CLASS_LABELS, bandForTarget, classBandState, resolveMinSaleEur, resolveReviewEvery } from './allocationUtils';
import type { ModelCoherence } from './modelPortfolio';
import type { Narrative } from './narrative';
import { TARGET_CLASS_ORDER } from './targetsDraft';
import { cachedFormatCurrencyEUR, formatNumberIt } from './formatters';

export interface StrategiaClassRow {
  assetClass: AssetClass;
  label: string;
  /** «70%», or «10.000 € fissi» for a fixed amount of cash. */
  target: string;
  /** «65–75»; `null` for a fixed amount, which has no percentage band to show. */
  band: string | null;
  todayPct: number;
  outOfBand: boolean;
  /** The model's mix with look-through; `null` without a model. */
  modelPct: number | null;
}

export interface StrategiaClassTable {
  rows: StrategiaClassRow[];
  /** «Immobili, Liquidità e Criptovalute sono senza target.», `null` when every class has one. */
  withoutTarget: string | null;
}

/** «70», «72,5»: decimals only when there are some. */
function trim(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return formatNumberIt(rounded, Number.isInteger(rounded) ? 0 : Number.isInteger(rounded * 10) ? 1 : 2);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export function buildStrategiaClassTable(input: {
  targets: AssetAllocationTarget;
  /** Today's allocation against `targets` (`compareAllocations`), the figures Bilanciamento reads. */
  byAssetClass: Record<string, AllocationData>;
  band: RebalanceBand;
  modelMix: Record<string, number> | null;
}): StrategiaClassTable {
  const rows: StrategiaClassRow[] = [];
  const without: string[] = [];
  for (const assetClass of TARGET_CLASS_ORDER) {
    const label = ASSET_CLASS_LABELS[assetClass] ?? assetClass;
    const entry = input.targets[assetClass];
    const fixed = assetClass === 'cash' && !!entry?.useFixedAmount && (entry.fixedAmount ?? 0) > 0;
    const data = input.byAssetClass[assetClass];
    const targetPct = entry?.useFixedAmount ? (data?.targetPercentage ?? 0) : (entry?.targetPercentage ?? 0);
    if (!fixed && !(targetPct > 0)) {
      without.push(label);
      continue;
    }
    const half = bandForTarget(input.band, targetPct);
    rows.push({
      assetClass,
      label,
      target: fixed ? `${cachedFormatCurrencyEUR(entry!.fixedAmount ?? 0, true)} fissi` : `${trim(targetPct)}%`,
      band: fixed ? null : `${trim(Math.max(0, targetPct - half))}–${trim(targetPct + half)}`,
      todayPct: data?.currentPercentage ?? 0,
      outOfBand: !!data && classBandState(data, input.band) !== 'in',
      modelPct: input.modelMix ? (input.modelMix[assetClass] ?? 0) : null,
    });
  }
  const withoutTarget = without.length === 0 ? null : `${joinNames(without)} ${without.length === 1 ? 'è' : 'sono'} senza target.`;
  return { rows, withoutTarget };
}

/** The reading of the class table when the model translates the targets well (D-RB4: the box then leaves the model). */
export const STRATEGIA_MODEL_COHERENT_READING = 'Il portafoglio modello traduce bene i target: ogni classe è entro metà banda.';

export function isModelCoherent(coherence: ModelCoherence | null): boolean {
  return !!coherence && coherence.rows.length > 0 && coherence.state === 'coherent';
}

const EVERY_WORDS = { month: 'ogni mese', quarter: 'ogni trimestre', semester: 'ogni semestre', year: 'ogni anno' } as const;

/** «Una classe è fuori banda quando si sposta di 5 punti o di un quarto del suo target.» */
export function describeRuleSummary(rule: RebalanceRule, isDefault = false): Narrative {
  const tail = isDefault ? ' (regola predefinita).' : '.';
  if (rule.band.type === 'rule525') {
    return [
      { text: 'Una classe è fuori banda quando si sposta di ' },
      { text: '5 punti', mono: true },
      { text: ' o di ' },
      { text: 'un quarto', mono: true },
      { text: ` del suo target${tail}` },
    ];
  }
  return [{ text: 'Una classe è fuori banda quando si sposta di più di ' }, { text: `${trim(rule.band.pp)} punti`, mono: true }, { text: tail }];
}

export function listRuleRows(rule: RebalanceRule): Array<{ label: string; value: string }> {
  const threshold = rule.band.type === 'rule525' ? '5/25' : `±${trim(rule.band.pp)}%`;
  const above =
    rule.method === 'trade'
      ? 'vendi fino al target'
      : rule.method === 'excessOnly'
        ? `vendi fino a metà banda, da ${cachedFormatCurrencyEUR(resolveMinSaleEur(rule), true)} in su`
        : 'non vendi';
  const below = rule.method === 'trade' ? 'compri fino al target' : 'la correggono i versamenti';
  return [
    { label: 'Soglia', value: threshold },
    { label: 'Se una classe è sopra', value: above },
    { label: 'Se una classe è sotto', value: below },
    { label: 'Ogni quanto rivedi', value: EVERY_WORDS[resolveReviewEvery(rule)] },
  ];
}
