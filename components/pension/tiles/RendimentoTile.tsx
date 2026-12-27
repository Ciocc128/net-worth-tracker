'use client';

/**
 * «Quanto ha reso il mercato?» — the Rendimento tile of Previdenza.
 *
 * The one tile of the page OFF the year axis: a TWR is measured on the window where the
 * contributions are trustworthy, not on a fiscal year, so the aside names that window
 * («nov 2025 → ago 2026») instead of the picker's year. The shape is one KPI per contributor —
 * the TWR, net of every contribution — with the euro that explain it as flat rows underneath:
 * the market's gain (a gain, sign-coloured), the return on the person's own capital once the
 * employer's share is counted (a return, sign-coloured) and that employer share itself, muted
 * and captioned «retribuzione, non rendimento» because it is compensation, never yield.
 *
 * Only a MEASURED block prints figures. A suspicious, idle or not-yet-open window is explained
 * by the reading (and by the verdict above the grid); printing «Guadagno di mercato» under a
 * sentence saying «that difference is not market return» would contradict it forty pixels away,
 * and the eye reads the number first (`isPensionReturnMeasurable`, lib/utils/pensionReturn.ts).
 * The words are all the narrative layer's — this component only formats and lays out.
 */

import type { ReactNode } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { RENDIMENTO_INSTRUCTIONS, RENDIMENTO_NOTE_SUMMARY } from '@/lib/utils/pensionNarrative';
import { buildPensionReturnPair, type PensionMemberBlock } from '@/lib/utils/pensionSummary';
import { PAIR_ROW_HEIGHT, PensionPairTable } from '@/components/pension/tiles/PensionPairTable';
import type { PensionReturnResult } from '@/lib/utils/pensionReturn';
import { cachedFormatCurrencyEUR, formatSignedEuro, formatSignedPercentIt, printedSign } from '@/lib/utils/formatters';
import { getMetricValueColor } from '@/lib/utils/metricColors';
import { cn } from '@/lib/utils';
import { Tile, TILE_FILL_LIST_CLASS, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { TileMethodNote } from '@/components/ui/tile-method-note';
import { NarrativeSegments } from '@/components/ui/narrative-text';

export interface PensionRendimentoTileProps {
  /** The answer in words, from `describeRendimento` — it also explains every block that is not a measure. */
  reading: Narrative;
  /** The window actually measured («nov 2025 → ago 2026»), or why there is none yet, from `describeRendimentoAside`. */
  aside: string;
  /** The secondary fact pinned at the bottom (`RENDIMENTO_FOOTER`). */
  /** `RENDIMENTO_FOOTER` — what the TWR leaves out and where the window starts, behind «Come si calcola». */
  footer: Narrative;
  /** One block per contributor; only those with `returnState === 'measured'` print figures. */
  blocks: PensionMemberBlock[];
  /** Every contribution ever recorded on the funds: the one figure an unmeasured tile can still offer. */
  contributionsAllTime: number;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  className?: string;
}

const KPI_VALUE_CLASS = 'font-mono text-[22px] font-semibold leading-none tracking-[0.01em] tabular-nums';
const ROW_CLASS = 'flex items-baseline justify-between gap-3 py-2 text-[13px]';
const ROW_VALUE_CLASS = 'shrink-0 whitespace-nowrap font-mono tabular-nums';

// Every signed figure here is signed and toned on the PRINTED text, never on the raw value
// (doc/guide/convenzioni.md § Layout and Color Tokens). Until 2026-10-16 the tile chose the sign with
// `value >= 0`, so a TWR of −0,004 printed «−0,00%» in red under the strip's «0,00%» (the cell and
// the reading both decide on `printedSign`). The formatters' helpers are the one rule; the
// typographic «−» comes with them.

/** «+7,96%» / «−2,40%» / «0,00%». */
function signedPct(value: number): string {
  return formatSignedPercentIt(value, 2);
}

/** «+2.229 €» / «−700 €» / «0 €» — whole euro; the cents are in the growth account («Come si calcola»). */
function signedCurrency(value: number): string {
  return formatSignedEuro(value);
}

/** The tone of a figure printed at `decimals`: none when it prints as zero. */
function printedTone(value: number, decimals: number): string {
  return getMetricValueColor(printedSign(value, decimals), 'percentage');
}

function Row({
  label,
  hint,
  muted,
  children,
}: {
  label: string;
  hint?: string;
  /** A row about a flow rather than a return reads muted, label and value alike. */
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={ROW_CLASS}>
      <span className={cn('min-w-0', muted ? 'text-muted-foreground' : 'text-foreground')}>
        {label}
        {/* The hint takes its own line: this is the page's 3-column tile, and inline the label
            broke mid-word first («Contributo / datoriale retribuzione, non / rendimento», 2026-09-13). */}
        {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

/** A block the caller already narrowed: its `return` is the measure it prints. */
interface MeasuredEntry {
  block: PensionMemberBlock;
  result: PensionReturnResult;
}

/** The rows that enter only if the neighbours leave room (D-PD9), in the order they take it. */
const EXTRA_ROWS = [
  { label: 'Versamenti nel periodo', value: (result: PensionReturnResult) => result.contributions.total },
  { label: 'Crescita del valore', value: (result: PensionReturnResult) => result.valueGrowth },
  { label: 'Valore iniziale', value: (result: PensionReturnResult) => result.startValue },
] as const;

/** One row's height, the unit `useFillRows` hands out. */
const FILL_ROW_HEIGHT = 37;

function FillRow({ label, value }: { label: string; value: number }) {
  return (
    <div data-fill-row="">
      <Row label={label} muted>
        <span className={cn(ROW_VALUE_CLASS, 'text-muted-foreground')}>{cachedFormatCurrencyEUR(value, true)}</span>
      </Row>
    </div>
  );
}

function MeasuredBlock({ block, result, named, first, extraRows }: MeasuredEntry & { named: boolean; first: boolean; extraRows: number }) {
  // With several contributors the sub-eyebrow names whose TWR this is; an unassigned fund falls
  // back to its first fund name, which can be long, so only the name truncates — never the label.
  const owner = named ? (block.name ?? block.fundNames[0]) : null;
  // The employer's share is what separates the personal return from the TWR: without it the two
  // figures coincide and the row would print the KPI a second time.
  const personalReturn = result.contributions.employer > 0 ? result.personalReturn : null;

  return (
    <div className={cn('flex flex-auto flex-col', first ? 'mt-3.5' : 'mt-4')}>
      <p className={cn(TILE_SUB_EYEBROW_CLASS, 'flex min-w-0 items-baseline gap-1')}>
        {owner !== null && <span className="min-w-0 truncate">{owner}</span>}
        <span className="shrink-0">{owner !== null ? '· TWR · al netto dei versamenti' : 'TWR · al netto dei versamenti'}</span>
      </p>
      <p className={cn(KPI_VALUE_CLASS, 'mt-1.5', printedTone(result.twr, 2))}>
        {signedPct(result.twr)}
      </p>
      <p className="mt-1.5 text-[11px] leading-[1.45] text-muted-foreground">
        {result.annualizedTwr === null ? (
          <>
            Su <span className="font-mono tabular-nums">{result.monthsCovered}</span>{' '}
            {result.monthsCovered === 1 ? 'mese' : 'mesi'}: troppo pochi per annualizzare.
          </>
        ) : (
          <>
            <span className="font-mono tabular-nums">{signedPct(result.annualizedTwr)}</span> annualizzato
          </>
        )}
      </p>

      {/* Each row is wrapped: the fill list turns its direct children into centred columns. */}
      <div className={cn(TILE_FILL_LIST_CLASS, 'mt-3.5 divide-y divide-border')}>
        <div>
          <Row label="Guadagno di mercato">
            <span className={cn(ROW_VALUE_CLASS, printedTone(result.marketGain, 0))}>{signedCurrency(result.marketGain)}</span>
          </Row>
        </div>
        {personalReturn !== null && (
          <div>
            <Row label="Ritorno sul tuo capitale" hint="mercato + datore">
              <span className={cn(ROW_VALUE_CLASS, printedTone(personalReturn, 2))}>{signedPct(personalReturn)}</span>
            </Row>
          </div>
        )}
        {EXTRA_ROWS.slice(0, extraRows).map((row) => (
          <FillRow key={row.label} label={row.label} value={row.value(result)} />
        ))}
      </div>
    </div>
  );
}

/** The account of the growth, to the cent: start, what was paid in by nature, the market, end. */
function GrowthAccount({ result, owner }: { result: PensionReturnResult; owner: string | null }) {
  const lines: Array<[label: string, figure: string]> = [
    ['Valore iniziale', cachedFormatCurrencyEUR(result.startValue)],
    ['TFR', `+${cachedFormatCurrencyEUR(result.contributions.tfr)}`],
    ['Volontari', `+${cachedFormatCurrencyEUR(result.contributions.voluntary)}`],
    ['Datore', `+${cachedFormatCurrencyEUR(result.contributions.employer)}`],
    ['Guadagno di mercato', formatSignedEuro(result.marketGain, false)],
    ['Valore finale', cachedFormatCurrencyEUR(result.endValue)],
  ];
  return (
    <span className="flex flex-col divide-y divide-border">
      {owner !== null && <span className="pb-1 text-foreground">{owner}</span>}
      {lines.map(([label, figureText], index) => (
        <span key={label} className={cn('flex items-baseline justify-between gap-3 py-1', index === lines.length - 1 && 'font-semibold text-foreground')}>
          <span>{label}</span>
          <span className="shrink-0 font-mono tabular-nums text-foreground">{figureText}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * «Quanto ha reso il mercato?» — one TWR per contributor, the euro behind it as rows, on the
 * window the aside names. A block whose return is not a measure prints nothing here: the reading
 * already says why.
 */
export function RendimentoTile({ reading, aside, footer, blocks, contributionsAllTime, collapse, asideWhenClosed, className }: PensionRendimentoTileProps) {
  // `returnState === 'measured'` is only ever resolved from a non-null result (pensionSummary's
  // `resolveReturnState`); the `return` check narrows the type without a non-null assertion.
  const measured: MeasuredEntry[] = blocks.flatMap((block) =>
    block.returnState === 'measured' && block.return ? [{ block, result: block.return }] : [],
  );
  const named = blocks.length > 1;
  // Extra rows are a desktop matter (below it nothing stretches the tile) and one block's: two
  // contributors already fill it. With no measure the one figure left is what was ever paid in.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const unmeasured = measured.length === 0;
  // Two contributors are compared in columns from `desktop:`; below it they stay blocks.
  const pair = isDesktop ? buildPensionReturnPair(blocks) : null;
  const fillable = !isDesktop ? 0 : pair ? pair.extraRows.length : named ? 0 : unmeasured ? Number(contributionsAllTime > 0) : EXTRA_ROWS.length;
  const [boxRef, fill] = useFillRows([Array<number>(fillable).fill(pair ? PAIR_ROW_HEIGHT : FILL_ROW_HEIGHT)]);
  const extraRows = fill.counts[0] ?? 0;

  return (
    <Tile eyebrow="Rendimento" ariaLabel="Rendimento del fondo" aside={aside} asideWhenClosed={asideWhenClosed} reading={reading} className={className} collapse={collapse}>
      <div ref={boxRef} className="flex flex-1 flex-col">
        <div style={fill.contentStyle} className="flex flex-col [&>*]:flex-auto">
          {pair ? (
            <div className="mt-3.5 flex flex-col">
              <PensionPairTable model={pair} extraRows={extraRows} caption="Rendimento per contribuente" />
            </div>
          ) : (
            measured.map(({ block, result }, index) => (
              <MeasuredBlock key={block.key} block={block} result={result} named={named} first={index === 0} extraRows={extraRows} />
            ))
          )}
          {/* Nothing more to show here (D-TL9): the free height is split between the two, never piled above the footer. */}
          {unmeasured && (
            <div className={TILE_FILL_LIST_CLASS}>
              <div>
                <p className="mt-3 text-[11px] leading-[1.45] text-muted-foreground">{RENDIMENTO_INSTRUCTIONS}</p>
              </div>
              {extraRows > 0 && (
                <div data-fill-row="">
                  <div className="mt-3 border-t border-border">
                    <Row label="Versati in tutto" muted>
                      <span className={cn(ROW_VALUE_CLASS, 'text-muted-foreground')}>{cachedFormatCurrencyEUR(contributionsAllTime, true)}</span>
                    </Row>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
      </div>

      <div className="mt-auto pt-3.5">
        <TileMethodNote subject="Rendimento" summary={RENDIMENTO_NOTE_SUMMARY}>
          {measured.map(({ block, result }) => (
            <GrowthAccount key={block.key} result={result} owner={named ? (block.name ?? block.fundNames[0]) : null} />
          ))}
          <span>
            <NarrativeSegments segments={footer} figureClassName="font-medium" />
          </span>
        </TileMethodNote>
      </div>
    </Tile>
  );
}
