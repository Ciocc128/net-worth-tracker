'use client';

/**
 * "Allocazione ideale" (Allocazione › Strategia) — the weight optimizer's objectives
 * (doc/weight-optimizer-ate.md §7.3). A controlled leaf: the page owns the state, the load and
 * the Salva button; this component only edits `value` in place through `onChange`. Nothing here
 * writes to Firestore on its own (no second Save path — doc/guide/impostazioni.md § Settings —
 * the FIVE places).
 */

import { Fragment } from 'react';
import { Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { TypedNumberField } from '@/components/ui/typed-number-field';
import { draftProblem, type TypedFigure } from '@/lib/utils/numberInput';
import { SETTINGS_PERCENT, SETTINGS_PERCENT_LIMITS, type TypedFigures } from '@/lib/utils/settingsFigures';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/multi-select';
import { Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatNumber, formatPercentage } from '@/lib/services/chartService';
import { buildIdealAllocationInput, describeIdealAllocation, describeSecondLevelSetupHint, IDEAL_CLASS_CONSTRAINT_TEXT } from '@/lib/utils/settingsNarrative';
import { areasFromCountries, type SecondLevelGap } from '@/lib/utils/weightOptimizer';
import { describeSecondLevelGaps } from '@/lib/utils/weightOptimizerNarrative';
import { GEO_AREAS, GEO_AREA_LABELS } from '@/lib/constants/geoAreas';
import { INDEX_PROFILES } from '@/lib/constants/instrumentProfiles';
import { describeMissingGroupMembers } from '@/lib/utils/assetUsageNarrative';
import type { AssetClass, IdealAllocationSettings, ObjectivePriority } from '@/types/assets';

const PRIORITY_OPTIONS: Array<{ value: ObjectivePriority; label: string }> = [
  { value: 'essential', label: 'Essenziale' },
  { value: 'high', label: 'Alta' },
  { value: 'medium', label: 'Media' },
  { value: 'low', label: 'Bassa' },
];

const LEVERAGE_PRIORITY_OPTIONS: Array<{ value: ObjectivePriority | 'off'; label: string }> = [
  { value: 'off', label: 'Off' },
  ...PRIORITY_OPTIONS,
];

/** Reference indices with a published country breakdown — the only ones usable as a geography target. */
const REFERENCE_INDEX_OPTIONS = Object.values(INDEX_PROFILES).filter(
  (profile) => (profile.countries?.length ?? 0) > 0
);

function createGroupLimitId(): string {
  return `group-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface FactorClassOption {
  assetClass: AssetClass;
  label: string;
}

export interface TradableAssetOption {
  id: string;
  label: string;
}

interface IdealAllocationTileProps {
  value: IdealAllocationSettings;
  onChange: (next: IdealAllocationSettings) => void;
  /** deriveTargetLeverageRatio(targets) — read-only, shown next to the Leva priority select. */
  targetLeverageRatio: number;
  /** Classes with sub-category targets enabled — the only ones a second-level objective can target. */
  factorClassOptions: FactorClassOption[];
  /** Classes with target > 0 but sub-categories still OFF (§3.2's guided hint). */
  secondLevelReadyClasses: FactorClassOption[];
  /** §3.3/G5 — instruments a second-level objective cannot place today (preventive, never blocks Salva). */
  secondLevelGaps: SecondLevelGap[];
  tradableAssets: TradableAssetOption[];
  /** The texts written over the limits, kept by the screen that saves them. */
  typed: TypedFigures;
  onTypedChange: (typed: TypedFigures) => void;
  refused?: boolean;
  disabled?: boolean;
  /**
   * Without the surrounding `Tile`: the editor now also lives in a modal (Allocazione › Accumulo,
   * RV6), and a tile inside a modal is a card in a card.
   */
  bare?: boolean;
}

/** The note under a group's selector when some members are gone (`describeMissingGroupMembers`). */
function missingGroupMembersNote(assetIds: string[], options: MultiSelectOption[]): string | null {
  const known = new Set(options.map((option) => option.value));
  return describeMissingGroupMembers(assetIds.filter((id) => !known.has(id)).length);
}

/** `typed` with one field's text replaced (the React Compiler takes no computed key built in place). */
function withTyped(typed: TypedFigures, key: string, entry: TypedFigure): TypedFigures {
  const next = { ...typed };
  next[key] = entry;
  return next;
}

const rowLabelClass = 'text-[13px] font-medium';
const rowHintClass = 'mt-0.5 text-[11px] leading-[1.4] text-muted-foreground';

export function IdealAllocationTile({
  value,
  onChange,
  targetLeverageRatio,
  factorClassOptions,
  secondLevelReadyClasses,
  secondLevelGaps,
  tradableAssets,
  typed,
  onTypedChange,
  refused,
  disabled = false,
  bare = false,
}: IdealAllocationTileProps) {
  const factorObjectiveByClass = new Map(value.factorObjectives.map((f) => [f.assetClass, f.priority]));
  const geographyProfile = value.geography ? INDEX_PROFILES[value.geography.referenceIndexId] : undefined;
  const geographyPreview =
    geographyProfile?.countries && geographyProfile.countries.length > 0
      ? areasFromCountries(
          geographyProfile.countries.map((c) => ({ key: c.code, weight: c.weight })),
          geographyProfile.otherAreaSplit,
          null
        ).areas
      : null;

  const assetOptions: MultiSelectOption[] = tradableAssets.map((a) => ({ value: a.id, label: a.label }));

  const readingInput = buildIdealAllocationInput(value, targetLeverageRatio);

  const usedInstrumentAssetIds = new Set(value.instrumentLimits.map((l) => l.assetId));
  const firstUnusedAssetId = tradableAssets.find((a) => !usedInstrumentAssetIds.has(a.id))?.id;

  const updateInstrumentLimit = (assetId: string, patch: Partial<{ assetId: string; minPct?: number; maxPct?: number }>) => {
    onChange({
      ...value,
      instrumentLimits: value.instrumentLimits.map((limit) =>
        limit.assetId === assetId ? { ...limit, ...patch } : limit
      ),
    });
  };

  const removeInstrumentLimit = (assetId: string) => {
    onChange({ ...value, instrumentLimits: value.instrumentLimits.filter((l) => l.assetId !== assetId) });
  };

  const addInstrumentLimit = () => {
    if (!firstUnusedAssetId) return;
    onChange({ ...value, instrumentLimits: [...value.instrumentLimits, { assetId: firstUnusedAssetId }] });
  };

  const updateGroupLimit = (id: string, patch: Partial<IdealAllocationSettings['groupLimits'][number]>) => {
    onChange({
      ...value,
      groupLimits: value.groupLimits.map((group) => (group.id === id ? { ...group, ...patch } : group)),
    });
  };

  const removeGroupLimit = (id: string) => {
    onChange({ ...value, groupLimits: value.groupLimits.filter((g) => g.id !== id) });
  };

  const addGroupLimit = () => {
    onChange({
      ...value,
      groupLimits: [
        ...value.groupLimits,
        { id: createGroupLimitId(), label: '', assetIds: [], maxPct: 0, priority: 'medium' },
      ],
    });
  };

  const toggleFactorObjective = (assetClass: AssetClass, checked: boolean) => {
    if (checked) {
      onChange({
        ...value,
        factorObjectives: [...value.factorObjectives, { assetClass, priority: 'medium' }],
      });
    } else {
      onChange({
        ...value,
        factorObjectives: value.factorObjectives.filter((f) => f.assetClass !== assetClass),
      });
    }
  };

  const setFactorObjectivePriority = (assetClass: AssetClass, priority: ObjectivePriority) => {
    onChange({
      ...value,
      factorObjectives: value.factorObjectives.map((f) => (f.assetClass === assetClass ? { ...f, priority } : f)),
    });
  };

  const setGeographyEnabled = (checked: boolean) => {
    if (value.geography) {
      onChange({ ...value, geography: { ...value.geography, enabled: checked } });
      return;
    }
    if (!checked) return;
    const firstIndexId = REFERENCE_INDEX_OPTIONS[0]?.indexId;
    if (!firstIndexId) return;
    onChange({ ...value, geography: { enabled: true, referenceIndexId: firstIndexId, priority: 'medium' } });
  };

  const content = (
    <>
      <div className="mt-3.5 flex items-center justify-between gap-4 py-2">
        <div className="min-w-0">
          <p className={rowLabelClass}>Attiva</p>
          <p className={rowHintClass}>Propone i pesi degli strumenti: nel portafoglio modello e nel passo Target del PAC.</p>
        </div>
        <Switch
          checked={value.enabled}
          onCheckedChange={(checked) => onChange({ ...value, enabled: checked })}
          disabled={disabled}
          aria-label="Attiva allocazione ideale"
        />
      </div>

      {value.enabled && (
        <div className="mt-1 flex flex-col divide-y divide-border">
          {/* Classi — a constraint since RB2 (D-RB13): no priority to pick; `classPriority` stays saved, read only by Raggiungibile. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p className={rowLabelClass}>Classi</p>
              <p className={rowHintClass}>Target delle classi qui sopra</p>
            </div>
            <p className="text-[13px] text-muted-foreground" data-testid="ideal-class-constraint">
              {IDEAL_CLASS_CONSTRAINT_TEXT}
            </p>
          </div>

          {/* Leva */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p className={rowLabelClass}>Leva</p>
              <p className={rowHintClass}>Leva target: {formatNumber(targetLeverageRatio, 2)}×</p>
            </div>
            <Select
              value={value.leveragePriority}
              onValueChange={(priority: ObjectivePriority | 'off') => onChange({ ...value, leveragePriority: priority })}
              disabled={disabled}
            >
              <SelectTrigger className="w-40" aria-label="Priorità leva">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEVERAGE_PRIORITY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Secondo livello (sottocategorie) */}
          <div className="py-3">
            <p className={rowLabelClass}>Secondo livello (sottocategorie)</p>
            <p className={rowHintClass}>
              Il significato lo scegli tu per ogni classe: per l&apos;azionario, per esempio, i fattori (mercato,
              momentum, small cap value).
            </p>
            {factorClassOptions.length === 0 ? (
              <p className={rowHintClass}>Nessuna classe con sotto-categorie abilitate qui sopra.</p>
            ) : (
              <div className="mt-2 flex flex-col gap-2">
                {factorClassOptions.map((opt) => {
                  const priority = factorObjectiveByClass.get(opt.assetClass);
                  return (
                    <div key={opt.assetClass} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <label className="flex min-w-0 items-center gap-2 text-[13px]">
                        <Checkbox
                          checked={priority !== undefined}
                          onCheckedChange={(state) => toggleFactorObjective(opt.assetClass, state === true)}
                          disabled={disabled}
                          aria-label={`Secondo livello — ${opt.label}`}
                        />
                        {opt.label}
                      </label>
                      {priority !== undefined && (
                        <Select
                          value={priority}
                          onValueChange={(p: ObjectivePriority) => setFactorObjectivePriority(opt.assetClass, p)}
                          disabled={disabled}
                        >
                          <SelectTrigger className="w-40" aria-label={`Priorità secondo livello — ${opt.label}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PRIORITY_OPTIONS.map((p) => (
                              <SelectItem key={p.value} value={p.value}>
                                {p.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {secondLevelReadyClasses.length > 0 && (
              <p className={cn(rowHintClass, 'mt-2')}>
                {describeSecondLevelSetupHint(secondLevelReadyClasses.map((c) => c.label))}
              </p>
            )}
            {secondLevelGaps.length > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                {describeSecondLevelGaps(secondLevelGaps).map((line) => (
                  <p key={line} className={cn(rowHintClass, 'text-warning-foreground')}>
                    {line}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Geografia */}
          <div className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <p className={rowLabelClass}>Geografia</p>
                <p className={rowHintClass}>Ambito: azioni</p>
              </div>
              <Switch
                checked={value.geography?.enabled ?? false}
                onCheckedChange={setGeographyEnabled}
                disabled={disabled || REFERENCE_INDEX_OPTIONS.length === 0}
                aria-label="Attiva geografia"
              />
            </div>
            {value.geography && (
              <div className="mt-2 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <Select
                    value={value.geography.referenceIndexId}
                    onValueChange={(referenceIndexId: string) =>
                      onChange({ ...value, geography: { ...value.geography!, referenceIndexId } })
                    }
                    disabled={disabled}
                  >
                    <SelectTrigger className="w-64" aria-label="Indice di riferimento">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {REFERENCE_INDEX_OPTIONS.map((profile) => (
                        <SelectItem key={profile.indexId} value={profile.indexId}>
                          {profile.label}
                          {profile.asOf ? ` (${profile.asOf})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={value.geography.priority}
                    onValueChange={(priority: ObjectivePriority) =>
                      onChange({ ...value, geography: { ...value.geography!, priority } })
                    }
                    disabled={disabled}
                  >
                    <SelectTrigger className="w-40" aria-label="Priorità geografia">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {geographyPreview && (
                  <p className={rowHintClass}>
                    {GEO_AREAS.map((area, index) => (
                      <Fragment key={area}>
                        {index > 0 && ' · '}
                        {GEO_AREA_LABELS[area]} {formatPercentage(geographyPreview[area] * 100, 1)}
                      </Fragment>
                    ))}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Limiti per strumento */}
          <div className="py-3">
            <p className={cn(TILE_SUB_EYEBROW_CLASS)}>Limiti per strumento</p>
            <div className="mt-2 flex flex-col gap-2">
              {value.instrumentLimits.map((limit) => {
                const options = tradableAssets.filter(
                  (a) => a.id === limit.assetId || !usedInstrumentAssetIds.has(a.id)
                );
                return (
                  <div key={limit.assetId} className="flex flex-wrap items-center gap-2">
                    <Select
                      value={limit.assetId}
                      onValueChange={(assetId: string) => updateInstrumentLimit(limit.assetId, { assetId })}
                      disabled={disabled}
                    >
                      <SelectTrigger className="w-52" aria-label="Strumento">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="w-24">
                      <TypedNumberField
                        rule={SETTINGS_PERCENT}
                        figure={limit.minPct}
                        typed={typed[`min:${limit.assetId}`]}
                        onTyped={(entry, figure) => {
                          onTypedChange(withTyped(typed, `min:${limit.assetId}`, entry));
                          updateInstrumentLimit(limit.assetId, { minPct: figure });
                        }}
                        limitError={typed[`min:${limit.assetId}`] ? draftProblem(typed[`min:${limit.assetId}`]!.draft, SETTINGS_PERCENT, SETTINGS_PERCENT_LIMITS) : null}
                        refused={refused}
                        placeholder="Min %"
                        disabled={disabled}
                        ariaLabel={`Minimo % — ${limit.assetId}`}
                        messageClassName="mt-1 text-[11px] leading-[1.3]"
                      />
                    </div>
                    <div className="w-24">
                      <TypedNumberField
                        rule={SETTINGS_PERCENT}
                        figure={limit.maxPct}
                        typed={typed[`max:${limit.assetId}`]}
                        onTyped={(entry, figure) => {
                          onTypedChange(withTyped(typed, `max:${limit.assetId}`, entry));
                          updateInstrumentLimit(limit.assetId, { maxPct: figure });
                        }}
                        limitError={typed[`max:${limit.assetId}`] ? draftProblem(typed[`max:${limit.assetId}`]!.draft, SETTINGS_PERCENT, SETTINGS_PERCENT_LIMITS) : null}
                        refused={refused}
                        placeholder="Max %"
                        disabled={disabled}
                        ariaLabel={`Massimo % — ${limit.assetId}`}
                        messageClassName="mt-1 text-[11px] leading-[1.3]"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeInstrumentLimit(limit.assetId)}
                      disabled={disabled}
                      aria-label="Rimuovi limite"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addInstrumentLimit}
                disabled={disabled || !firstUnusedAssetId}
                className="w-fit"
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Aggiungi limite
              </Button>
            </div>
          </div>

          {/* Limiti di gruppo */}
          <div className="py-3">
            <p className={cn(TILE_SUB_EYEBROW_CLASS)}>Limiti di gruppo</p>
            <div className="mt-2 flex flex-col gap-2">
              {value.groupLimits.map((group) => (
                <div key={group.id} className="flex flex-col gap-2 rounded-lg border border-border p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      placeholder="Etichetta"
                      className="w-40"
                      value={group.label}
                      onChange={(e) => updateGroupLimit(group.id, { label: e.target.value })}
                      disabled={disabled}
                      aria-label="Etichetta del gruppo"
                    />
                    <div className="w-24">
                      <TypedNumberField
                        rule={SETTINGS_PERCENT}
                        figure={group.maxPct}
                        typed={typed[`group:${group.id}`]}
                        onTyped={(entry, figure) => {
                          onTypedChange(withTyped(typed, `group:${group.id}`, entry));
                          updateGroupLimit(group.id, { maxPct: figure ?? 0 });
                        }}
                        emptyFigure={0}
                        zeroOnBlur
                        limitError={typed[`group:${group.id}`] ? draftProblem(typed[`group:${group.id}`]!.draft, SETTINGS_PERCENT, SETTINGS_PERCENT_LIMITS) : null}
                        refused={refused}
                        placeholder="Tetto %"
                        disabled={disabled}
                        ariaLabel={'Tetto % del gruppo'}
                        messageClassName="mt-1 text-[11px] leading-[1.3]"
                      />
                    </div>
                    <Select
                      value={group.priority}
                      onValueChange={(priority: ObjectivePriority) => updateGroupLimit(group.id, { priority })}
                      disabled={disabled}
                    >
                      <SelectTrigger className="w-36" aria-label="Priorità del gruppo">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRIORITY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeGroupLimit(group.id)}
                      disabled={disabled}
                      aria-label="Rimuovi gruppo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <MultiSelect
                    options={assetOptions}
                    defaultValue={group.assetIds}
                    onValueChange={(assetIds) => updateGroupLimit(group.id, { assetIds })}
                    placeholder="Strumenti del gruppo"
                    disabled={disabled}
                  />
                  {missingGroupMembersNote(group.assetIds, assetOptions) && (
                    <p className="text-[11px] text-muted-foreground">{missingGroupMembersNote(group.assetIds, assetOptions)}</p>
                  )}
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={addGroupLimit} disabled={disabled} className="w-fit">
                <Plus className="mr-1 h-3.5 w-3.5" /> Aggiungi gruppo
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (bare) return <div className="min-w-0">{content}</div>;
  return (
    <Tile eyebrow="Criteri del modello" reading={describeIdealAllocation(readingInput)}>
      {content}
    </Tile>
  );
}
