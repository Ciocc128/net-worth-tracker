/**
 * The typed figures of Impostazioni and of the optimizer's objectives (doc/specs/virgola-importi.md § 4.3, § 4.7):
 * the rule of each field and its limits. Pure.
 */
import { MONTE_CARLO_BOUNDS } from '@/lib/utils/monteCarloMarketValidation';
import { draftProblem, type NumberDraft, type NumberLimits, type NumberRule, type TypedFigure } from '@/lib/utils/numberInput';

/** A share from 0 to 100: bollo, risk-free, the limits of the objectives. */
export const SETTINGS_PERCENT: NumberRule = { kind: 'percent', min: 0, max: 100 };
export const SETTINGS_PERCENT_LIMITS: NumberLimits = { max: { value: 100, message: 'Una percentuale non può superare il 100%' } };
export const BRACKET_RATE_LIMITS: NumberLimits = { ...SETTINGS_PERCENT_LIMITS, required: "Scrivi l'aliquota" };

export type MarketFieldKind = 'cagr' | 'premium' | 'volatility' | 'uncertainty' | 'inflation' | 'correlation' | 'spread';

const percentOf = (kind: 'cagr' | 'premium' | 'volatility' | 'uncertainty' | 'inflation' | 'spread', signed: boolean): NumberRule => ({
  kind: 'percent',
  signed,
  ...MONTE_CARLO_BOUNDS[kind],
});

/** The market hypotheses: the bounds are `MONTE_CARLO_BOUNDS`, checked by name at «Salva». */
export const MARKET_RULES: Record<MarketFieldKind, NumberRule> = {
  cagr: percentOf('cagr', true),
  premium: percentOf('premium', true),
  volatility: percentOf('volatility', false),
  uncertainty: percentOf('uncertainty', false),
  inflation: percentOf('inflation', true),
  spread: percentOf('spread', false),
  // Shown at two decimals, saved whole.
  correlation: { kind: 'precise', signed: true, shown: 2, ...MONTE_CARLO_BOUNDS.correlation },
};

/** The key a market field's typed text is kept under in the draft. */
export const marketFieldKey = {
  class: (cls: string, field: 'cagr' | 'premium' | 'volatility' | 'uncertainty') => `class:${cls}:${field}`,
  inflation: 'inflation',
  spread: 'spread',
  correlation: (index: number) => `corr:${index}`,
};

/** The element id of a market field, for the focus a refused save takes there. */
export const marketFieldId = (key: string) => `mc-market-field-${key.replaceAll(':', '-')}`;

const kindOfKey = (key: string): MarketFieldKind => {
  if (key.startsWith('corr:')) return 'correlation';
  if (key === 'inflation' || key === 'spread') return key;
  return key.split(':')[2] as MarketFieldKind;
};

export type TypedFigures = Record<string, TypedFigure | undefined>;

/** The first market field whose text cannot be read, with the words to say it. */
export function findUnreadableMarketField(typed: TypedFigures | undefined, describe: (key: string) => string): { fieldId: string; message: string } | null {
  for (const [key, entry] of Object.entries(typed ?? {})) {
    if (!entry) continue;
    const problem = draftProblem(entry.draft, MARKET_RULES[kindOfKey(key)]);
    if (problem !== null) return { fieldId: marketFieldId(key), message: `${describe(key)}: ${problem}` };
  }
  return null;
}

/**
 * The first limit of the optimizer's objectives that cannot be used: «Salva gli obiettivi» refuses it and «Prova»
 * does not compute on the last figure read (§ 4.5). Only a limit still in the list counts, under the figure it gave.
 */
export function findObjectivesLimitProblem(
  objectives: { instrumentLimits: readonly { assetId: string; minPct?: number; maxPct?: number }[]; groupLimits: readonly { id: string; maxPct?: number }[] },
  typed: TypedFigures
): { fieldId: string; message: string } | null {
  const limits = [
    ...objectives.instrumentLimits.flatMap((limit) => [
      { key: `min:${limit.assetId}`, figure: limit.minPct },
      { key: `max:${limit.assetId}`, figure: limit.maxPct },
    ]),
    ...objectives.groupLimits.map((group) => ({ key: `group:${group.id}`, figure: group.maxPct })),
  ];
  return findFigureProblem(
    limits.map(({ key, figure }) => {
      const entry = typed[key];
      return { fieldId: key, label: 'Limiti', draft: entry && Object.is(entry.applied, figure) ? entry.draft : undefined, rule: SETTINGS_PERCENT, limits: SETTINGS_PERCENT_LIMITS };
    })
  );
}

/** The first of a list of fields that cannot be saved. */
export function findFigureProblem(
  fields: readonly { fieldId: string; label: string; draft: NumberDraft | undefined; rule: NumberRule; limits?: NumberLimits }[]
): { fieldId: string; message: string } | null {
  for (const { fieldId, label, draft, rule, limits } of fields) {
    if (!draft) continue;
    const problem = draftProblem(draft, rule, limits);
    if (problem !== null) return { fieldId, message: `${label}: ${problem}` };
  }
  return null;
}
