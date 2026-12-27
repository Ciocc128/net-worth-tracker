'use client';

/**
 * IMPOSTAZIONI › SIMULAZIONI — «Ipotesi di mercato»: the REAL CAGR, the volatility and the uncertainty of the
 * seven classes the Monte Carlo simulates, one expected inflation, and the commodity sub-category read as Oro
 * (doc/montecarlo/README.md § 14.9).
 *
 * A controlled tile: the page owns the draft, the dirty snapshot and the single «Salva» (one Save
 * for the whole page, the state per tab). The draft holds ONLY what the user typed (`overrides`); every other
 * figure follows the defaults in force — Obbligazioni and Liquidità the ECB rates, Trend and Carry the Liquidità
 * plus a premium (RQ2) — so the tile resolves them with `buildMarketNumbers` and says where each comes from.
 * The Monte Carlo and the Ventaglio READ what is saved here through `resolveMonteCarloMarketForPortfolio`;
 * they declare it, they never edit it.
 *
 * The «media» of each class (the arithmetic mean the lognormal draws imply, rule R1) is in the row's `title`.
 */

import { RotateCcw } from 'lucide-react';
import type { MonteCarloClassOverride } from '@/types/assets';
import type { Narrative } from '@/lib/utils/narrative';
import { MONTE_CARLO_CLASSES, MONTE_CARLO_CLASS_LABELS, type MonteCarloClass } from '@/lib/constants/monteCarloClasses';
import { describeAnchorLines } from '@/lib/utils/marketAnchors';
import {
  MONTE_CARLO_CLASS_DEFAULTS,
  MONTE_CARLO_CLASS_SOURCES,
  MONTE_CARLO_FROZEN_ANCHORS,
  MONTE_CARLO_HEDGEABLE_CLASSES,
  defaultCorrelations,
  normalizeHedge,
  type MonteCarloAnchors,
  type MonteCarloHedgeableClass,
} from '@/lib/constants/monteCarloMarketDefaults';
import { buildMarketNumbers, countEditedCorrelations, type MonteCarloMarketDraft, type MonteCarloMarketOverrides } from '@/lib/utils/monteCarloMarket';
import { describeHedgeProposal, describeHedgeReading } from '@/lib/utils/settingsNarrative';
import { proposedHedgeClasses } from '@/lib/utils/monteCarloHedgeShare';
import { toLogNormal } from '@/lib/utils/monteCarloDraw';
import { portfolioScenarioBand, realReturn, type FireWeightsOrigin } from '@/lib/utils/fireAssumptions';
import { formatPercentageIt } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TypedNumberField } from '@/components/ui/typed-number-field';
import { draftProblem, isEmptyDraft, shownDraft, type TypedFigure } from '@/lib/utils/numberInput';
import { MARKET_RULES, marketFieldId, marketFieldKey, type MarketFieldKind, type TypedFigures } from '@/lib/utils/settingsFigures';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';

export type { MonteCarloMarketDraft };

interface MonteCarloMarketTileProps {
  reading: Narrative;
  draft: MonteCarloMarketDraft;
  onDraftChange: (draft: MonteCarloMarketDraft) => void;
  /** The commodity sub-categories the user can name as Oro. */
  commoditySubCategories: string[];
  /** AL20: share of each hedgeable class held in instruments flagged «Coperto in EUR»; the tile proposes the switch, never sets it. */
  hedgedShares?: Partial<Record<MonteCarloHedgeableClass, number>>;
  /** The sub-category in force: the draft's, or the one the default rule finds. */
  effectiveGoldSubCategory: string | null;
  /** The weights the FIRE page simulates (targets of Allocazione, else the portfolio held): the tile shows what they return on the typed numbers. */
  portfolio?: { weights: Record<MonteCarloClass, number>; origin: FireWeightsOrigin; /** Percent a year of TER and stamp duty (RC3); the rates shown are net of it. */ costPct?: number } | null;
  /** The ECB anchors in force and their dates (the daily cron's, else the frozen ones). */
  anchors?: MonteCarloAnchors;
  /** The texts written over the figures (`marketFieldKey`); the page keeps them, a refused save reads them. */
  typed?: TypedFigures;
  onTypedChange: (typed: TypedFigures) => void;
  refused?: boolean;
  disabled?: boolean;
  className?: string;
}

const PORTFOLIO_SUBJECT: Record<FireWeightsOrigin, string> = {
  targets: 'Il portafoglio target rende',
  holdings: 'Il portafoglio di oggi rende',
  default: 'Un portafoglio 60/40 rende',
};

const NONE_VALUE = '__none__';

const fmtBound = (value: number | undefined): string => (value ?? 0).toLocaleString('it-IT', { useGrouping: 'always' });

const fmt2 = (value: number): string => value.toLocaleString('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * One hypothesis of the market: a figure that can be read is taken at once, an empty field keeps the one in force
 * (leaving it shows it again), a text that cannot be read stays and stops «Salva».
 */
export function MarketField({
  fieldKey,
  kind,
  value,
  typed,
  onTyped,
  onCommit,
  ariaLabel,
  disabled,
  refused,
  className,
  step,
  written,
}: {
  fieldKey: string;
  kind: MarketFieldKind;
  value: number;
  typed: TypedFigure | undefined;
  onTyped: (typed: TypedFigure | undefined) => void;
  onCommit: (value: number) => void;
  ariaLabel: string;
  disabled?: boolean;
  refused?: boolean;
  className?: string;
  /** Arrow-key step, clamped to the field's bounds. */
  step?: number;
  /** The reader typed this figure (it replaces the research's estimate): the box is tinted. */
  written?: boolean;
}) {
  const rule = MARKET_RULES[kind];
  const draft = shownDraft(typed, value, rule);
  return (
    <span className="min-w-0" data-written={written ? 'true' : undefined}>
      <TypedNumberField
        id={marketFieldId(fieldKey)}
        rule={rule}
        figure={value}
        typed={typed}
        onTyped={(entry, figure) => {
          onTyped(entry);
          if (figure !== undefined && !Object.is(figure, value)) onCommit(figure);
        }}
        emptyFigure={value}
        onBlur={() => {
          if (isEmptyDraft(draft)) onTyped(undefined);
        }}
        onKeyDown={
          step === undefined
            ? undefined
            : (event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                const raw = value + (event.key === 'ArrowUp' ? step : -step);
                const snapped = Math.round(raw / step) * step;
                onTyped(undefined);
                onCommit(Math.min(rule.max ?? Infinity, Math.max(rule.min ?? -Infinity, Number(snapped.toFixed(6)))));
              }
        }
        limitError={draftProblem(draft, rule, {
          min: { value: rule.min ?? -Infinity, message: `Almeno ${fmtBound(rule.min)}` },
          max: { value: rule.max ?? Infinity, message: `Al massimo ${fmtBound(rule.max)}` },
        })}
        refused={refused}
        ariaLabel={ariaLabel}
        disabled={disabled}
        className={cn('h-8 px-1 text-center font-mono text-[12px] tabular-nums', written && 'border-primary/50 bg-primary/15', className)}
        messageClassName="mt-1 text-[11px] leading-[1.3]"
      />
    </span>
  );
}

export function MonteCarloMarketTile({
  reading,
  draft,
  onDraftChange,
  commoditySubCategories,
  effectiveGoldSubCategory,
  portfolio,
  hedgedShares,
  anchors = MONTE_CARLO_FROZEN_ANCHORS,
  typed,
  onTypedChange,
  refused,
  disabled,
  className,
}: MonteCarloMarketTileProps) {
  /** What every field shares: its typed text, under its key. */
  const fieldProps = (key: string) => ({
    fieldKey: key,
    typed: typed?.[key],
    onTyped: (entry: TypedFigure | undefined) => onTypedChange({ ...typed, [key]: entry }),
    disabled,
    refused,
  });
  /** «Torna alla stima» drops the texts with the figures. */
  const dropTyped = (keys: string[]) => onTypedChange({ ...typed, ...Object.fromEntries(keys.map((key) => [key, undefined])) });
  const numbers = buildMarketNumbers(draft.overrides, anchors);
  const hedged = normalizeHedge(draft.overrides.hedged);
  const writtenAny = Object.keys(draft.overrides.classes).length > 0 || draft.overrides.inflationRate !== undefined || Object.values(hedged).some(Boolean);

  const proposals = hedgedShares ? proposedHedgeClasses(hedgedShares, hedged) : [];

  const setOverrides = (overrides: MonteCarloMarketOverrides) => onDraftChange({ ...draft, overrides });
  const setField = (cls: MonteCarloClass, field: keyof MonteCarloClassOverride, value: number) =>
    setOverrides({ ...draft.overrides, classes: { ...draft.overrides.classes, [cls]: { ...draft.overrides.classes[cls], [field]: value } } });
  const resetClass = (cls: MonteCarloClass) => {
    dropTyped((['cagr', 'premium', 'volatility', 'uncertainty'] as const).map((field) => marketFieldKey.class(cls, field)));
    const classes = { ...draft.overrides.classes };
    delete classes[cls];
    setOverrides({ ...draft.overrides, classes });
  };
  const resetField = (cls: MonteCarloClass, field: keyof MonteCarloClassOverride) => {
    dropTyped([marketFieldKey.class(cls, field)]);
    const rest = { ...draft.overrides.classes[cls] };
    delete rest[field];
    const classes = { ...draft.overrides.classes };
    if (Object.keys(rest).length > 0) classes[cls] = rest;
    else delete classes[cls];
    setOverrides({ ...draft.overrides, classes });
  };
  // Q4 (RQ7): a default correlation follows the hedge; a matrix the user edited stays as it is.
  const withHedge = (next: Partial<Record<MonteCarloHedgeableClass, boolean>> | undefined): MonteCarloMarketDraft => {
    const matrixEdited = countEditedCorrelations(draft.correlations, hedged) > 0;
    return {
      ...draft,
      overrides: { ...draft.overrides, hedged: next },
      correlations: matrixEdited ? draft.correlations : defaultCorrelations(next),
    };
  };
  const setHedge = (cls: MonteCarloHedgeableClass, value: boolean) => {
    const next = Object.fromEntries(MONTE_CARLO_HEDGEABLE_CLASSES.filter((key) => (key === cls ? value : hedged[key])).map((key) => [key, true]));
    onDraftChange(withHedge(Object.keys(next).length > 0 ? next : undefined));
  };
  const resetAll = () => {
    onTypedChange({});
    onDraftChange({ ...withHedge(undefined), overrides: { classes: {} } });
  };

  // The Oro select lists the configured names, plus the one in force when it is not among them.
  const goldOptions = effectiveGoldSubCategory && !commoditySubCategories.includes(effectiveGoldSubCategory) ? [...commoditySubCategories, effectiveGoldSubCategory] : commoditySubCategories;

  const band = portfolio
    ? portfolioScenarioBand(
        portfolio.weights,
        numbers.scenarios.base,
        Object.fromEntries(MONTE_CARLO_CLASSES.map((cls) => [cls, numbers.classes[cls].uncertainty])) as Record<MonteCarloClass, number>,
        draft.correlations,
        draft.leverageSpread,
        portfolio.costPct ?? 0,
      )
    : null;
  const portfolioReal = band ? (['bear', 'base', 'bull'] as const).map((key) => ({ key, value: realReturn(band[key], numbers.inflationRate) })) : [];

  const anchorLines = describeAnchorLines(anchors, new Date(), fmt2);
  const anchorLine = (cls: MonteCarloClass): string | null => {
    const entry = numbers.classes[cls];
    const kind = MONTE_CARLO_CLASS_DEFAULTS[cls].kind;
    if (kind === 'anchor') {
      if (entry.origin === 'saved') return 'scritto a mano';
      return `${cls === 'bonds' ? anchorLines.aaa10y : anchorLines.estr}, meno l’inflazione`;
    }
    if (kind === 'premium') return `CAGR = liquidità ${fmt2(numbers.classes.cash.cagr)}% + premio`;
    return null;
  };

  return (
    <Tile eyebrow="Ipotesi di mercato" aside="in euro, termini reali, %" reading={reading} ariaLabel="Ipotesi di mercato delle simulazioni" className={className}>
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground" data-testid="mc-market-legend">
          <span className="flex items-center gap-1.5">
            <Input readOnly tabIndex={-1} aria-hidden="true" className="pointer-events-none h-4 w-8 px-0" />
            Stima del lavoro
          </span>
          <span className="flex items-center gap-1.5">
            <Input readOnly tabIndex={-1} aria-hidden="true" className="pointer-events-none h-4 w-8 border-primary/50 bg-primary/15 px-0" />
            Scritto da te
          </span>
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={resetAll} disabled={disabled || !writtenAny} className="h-8">
          <RotateCcw className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
          Torna alle stime
        </Button>
      </div>

      {band ? (
        <p className="mt-3 text-[13px] text-muted-foreground" data-testid="mc-market-portfolio-return">
          {PORTFOLIO_SUBJECT[portfolio!.origin]} (reale, composto, 30 anni):{' '}
          {portfolioReal.map((entry, index) => (
            <span key={entry.key}>
              {index > 0 ? ' · ' : ''}
              {entry.key === 'bear' ? 'Bear' : entry.key === 'base' ? 'Base' : 'Bull'}{' '}
              <span className="font-mono font-medium tabular-nums text-foreground">{formatPercentageIt(Math.round(entry.value * 10) / 10, 1)}</span>
            </span>
          ))}
          {portfolio!.costPct ? <span> · al netto di costi {formatPercentageIt(Math.round(portfolio!.costPct * 100) / 100, 2)}</span> : null}
        </p>
      ) : null}

      <div className="mt-4 flex flex-col" role="group" aria-label="Ipotesi di mercato per classe">
        <div className="grid grid-cols-[minmax(0,1.8fr)_1fr_1fr_1fr_28px] items-end gap-2 pb-1.5 text-[11px] text-muted-foreground">
          <span className={TILE_SUB_EYEBROW_CLASS}>Classe</span>
          <span className="text-center">CAGR reale</span>
          <span className="text-center">Volatilità</span>
          <span className="text-center">Incertezza ±</span>
          <span aria-hidden="true" />
        </div>
        {MONTE_CARLO_CLASSES.map((cls) => {
          const entry = numbers.classes[cls];
          const kind = MONTE_CARLO_CLASS_DEFAULTS[cls].kind;
          const premiumClass = kind === 'premium';
          const mean = toLogNormal({ cagr: entry.cagr, volatility: entry.volatility }).arithmeticMean * 100;
          const source = MONTE_CARLO_CLASS_SOURCES[cls];
          const written = draft.overrides.classes[cls];
          const label = MONTE_CARLO_CLASS_LABELS[cls];
          const sub = anchorLine(cls);
          const canUseAnchor = kind === 'anchor' && written?.cagr !== undefined;
          return (
            <div
              key={cls}
              className="grid grid-cols-[minmax(0,1.8fr)_1fr_1fr_1fr_28px] items-center gap-2 border-t border-border py-2"
              title={`media ${mean.toLocaleString('it-IT', { useGrouping: 'always', minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`}
              data-testid={`mc-market-row-${cls}`}
            >
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{label}</p>
                <p className="truncate text-[11px] leading-[1.35] text-muted-foreground" title={`${source.series}, ${source.period}${source.note ? `. ${source.note}` : ''}`}>
                  {source.series} · {source.period}
                </p>
                {sub ? (
                  <p className="text-[11px] leading-[1.35] text-muted-foreground">
                    {sub}
                    {canUseAnchor ? (
                      <button type="button" className="ml-1.5 underline underline-offset-2" onClick={() => resetField(cls, 'cagr')} disabled={disabled}>
                        Usa il tasso BCE
                      </button>
                    ) : null}
                  </p>
                ) : null}
              </div>
              {premiumClass ? (
                <div className="flex flex-col items-center gap-0.5">
                  <span className="text-[11px] leading-none text-muted-foreground">premio</span>
                  <div className="flex w-full items-center justify-center gap-0.5">
                    <span className="font-mono text-[12px] text-muted-foreground" aria-hidden="true">
                      +
                    </span>
                    <MarketField
                      {...fieldProps(marketFieldKey.class(cls, 'premium'))}
                      kind="premium"
                      value={entry.premium ?? 0}
                      onCommit={(value) => setField(cls, 'premium', value)}
                      ariaLabel={`Premio ${label} sopra la liquidità (%)`}
                      written={written?.premium !== undefined}
                    />
                  </div>
                  <span className="font-mono text-[11px] leading-none tabular-nums text-muted-foreground" data-testid={`mc-market-resulting-cagr-${cls}`}>
                    = {fmt2(entry.cagr)}%
                  </span>
                </div>
              ) : (
                <MarketField {...fieldProps(marketFieldKey.class(cls, 'cagr'))} kind="cagr" value={entry.cagr} onCommit={(value) => setField(cls, 'cagr', value)} ariaLabel={`CAGR reale ${label} (%)`} written={written?.cagr !== undefined} />
              )}
              <MarketField {...fieldProps(marketFieldKey.class(cls, 'volatility'))} kind="volatility" value={entry.volatility} onCommit={(value) => setField(cls, 'volatility', value)} ariaLabel={`Volatilità ${label} (%)`} written={written?.volatility !== undefined} />
              <MarketField {...fieldProps(marketFieldKey.class(cls, 'uncertainty'))} kind="uncertainty" value={entry.uncertainty} onCommit={(value) => setField(cls, 'uncertainty', value)} ariaLabel={`Incertezza ${label} (punti)`} written={written?.uncertainty !== undefined} />
              {written ? (
                <button
                  type="button"
                  className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Torna alla stima: ${label}`}
                  title="Torna alla stima"
                  onClick={() => resetClass(cls)}
                  disabled={disabled}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <span aria-hidden="true" />
              )}
            </div>
          );
        })}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <div className="min-w-0">
            <span className="text-[13px] font-medium">Inflazione attesa %</span>
            <p className="text-[11px] leading-[1.35] text-muted-foreground">
              {numbers.inflationOrigin === 'anchor' ? anchorLines.inflation : 'scritta a mano'}
              {numbers.inflationOrigin === 'saved' ? (
                <button type="button" className="ml-1.5 underline underline-offset-2" onClick={() => {
                  dropTyped([marketFieldKey.inflation]);
                  setOverrides({ ...draft.overrides, inflationRate: undefined });
                }} disabled={disabled}>
                  Usa il dato BCE
                </button>
              ) : null}
            </p>
          </div>
          <MarketField
            {...fieldProps(marketFieldKey.inflation)}
            kind="inflation"
            value={numbers.inflationRate}
            onCommit={(value) => setOverrides({ ...draft.overrides, inflationRate: value })}
            ariaLabel="Inflazione attesa (%)"
            className="w-20"
            written={numbers.inflationOrigin === 'saved'}
          />
        </div>
      </div>

      <div className="mt-4 border-t border-border pt-4" role="group" aria-label="Copertura del cambio" data-testid="mc-market-hedge">
        <span className="text-[13px] font-medium">Copertura del cambio</span>
        <p className="mt-0.5 text-[11px] leading-[1.4] text-muted-foreground" data-testid="mc-market-hedge-reading">
          {describeHedgeReading(hedged)}
        </p>
        <div className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          {MONTE_CARLO_HEDGEABLE_CLASSES.map((cls) => (
            <div key={cls} className="flex items-center justify-between gap-3 py-1.5">
              <Label htmlFor={`mc-market-hedge-${cls}`} className="flex-1 cursor-pointer text-[13px] font-normal">
                {MONTE_CARLO_CLASS_LABELS[cls]}
              </Label>
              <Switch id={`mc-market-hedge-${cls}`} checked={hedged[cls]} onCheckedChange={(checked) => setHedge(cls, checked)} disabled={disabled} />
            </div>
          ))}
        </div>
        {proposals.length > 0 ? (
          <ul className="mt-1 space-y-1" data-testid="mc-market-hedge-proposals">
            {proposals.map((cls) => (
              <li key={cls} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-[1.4] text-muted-foreground">
                <span>{describeHedgeProposal(cls, hedgedShares![cls]!)}</span>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center px-1 font-medium text-foreground underline underline-offset-2 disabled:opacity-50"
                  onClick={() => setHedge(cls, true)}
                  disabled={disabled}
                  aria-label={`Imposta coperto: ${MONTE_CARLO_CLASS_LABELS[cls]}`}
                  data-testid={`mc-market-hedge-propose-${cls}`}
                >
                  Imposta coperto
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="min-w-0">
          <Label htmlFor="mc-market-gold" className="text-[13px]">
            Sottocategoria dell&apos;oro
          </Label>
          <p className="mt-0.5 text-[11px] leading-[1.4] text-muted-foreground">Le materie prime in questa sottocategoria sono simulate come Oro, il resto come Materie prime.</p>
        </div>
        <Select
          value={effectiveGoldSubCategory ?? NONE_VALUE}
          onValueChange={(value) => onDraftChange({ ...draft, goldSubCategory: value === NONE_VALUE ? null : value })}
          disabled={disabled}
        >
          <SelectTrigger id="mc-market-gold" className="w-52" aria-label="Sottocategoria dell'oro">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE_VALUE}>Nessuna</SelectItem>
            {goldOptions.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="min-w-0">
          <Label htmlFor="mc-market-spread" className="text-[13px]">
            Spread della leva %
          </Label>
          <p className="mt-0.5 text-[11px] leading-[1.4] text-muted-foreground">
            Il debito costa la liquidità dell&apos;anno più{' '}
            <span className="font-mono tabular-nums">{draft.leverageSpread.toLocaleString('it-IT', { useGrouping: 'always', minimumFractionDigits: 1, maximumFractionDigits: 2 })}%</span>. Conta solo se i pesi del Monte Carlo sommano oltre il 100%.
          </p>
        </div>
        <MarketField
          {...fieldProps(marketFieldKey.spread)}
          kind="spread"
          value={draft.leverageSpread}
          onCommit={(value) => onDraftChange({ ...draft, leverageSpread: value })}
          ariaLabel="Spread della leva (%)"
          className="w-20"
          step={0.1}
        />
      </div>
    </Tile>
  );
}
