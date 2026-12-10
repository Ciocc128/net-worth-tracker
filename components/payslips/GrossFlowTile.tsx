'use client';

/**
 * «Dove va il lordo» (doc/buste-paga/README.md § 11.3, § 18 P5, D-BP22, D-PA1, D-PA5, D-PA7, D-PA8): where every euro went,
 * from up to four sources (the gross, the equity plan, the refund outside it, the employer's benefits). In a cell of 608px
 * or more (`FLUSSO_SANKEY_MIN_CELL`, the width Analisi's Flusso draws its Sankey from) it is the SAME thin Sankey as the
 * Flusso (`components/ui/charts/thin-sankey.tsx`: nodes 4px, two-line labels, whole euros and whole shares), with the
 * payslips' own colours; narrower, a share bar and ranked rows per source, with the cents. The Sankey is a lazy chunk:
 * nivo is not in the page's first JavaScript. Colours by meaning: `--flow-in` what arrives in cash, a second chart slot
 * what stays in the plan, the ink the taxes, a blue the contributions, grey the benefits.
 */
import { useMemo } from 'react';
import { CompositionBar } from '@/components/ui/composition-bar';
import { lazyComponent } from '@/components/ui/lazy-component';
import { RankedRows, type RankedRow } from '@/components/ui/ranked-rows';
import { Skeleton } from '@/components/ui/skeleton';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { useCssColorTokens } from '@/lib/hooks/useCssColorTokens';
import { useElementWidth } from '@/lib/hooks/useElementWidth';
import { eur } from '@/lib/payslips/payslipNarrative';
import { payslipBranches, sourceBranches, type FlowBranch, type FlowBranchId, type FlowKind, type FlowSourceId, type GrossFlow } from '@/lib/payslips/summary/grossFlow';
import { FLUSSO_SANKEY_MIN_CELL, resolveThinHeight } from '@/lib/utils/cashflowSankey';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';

/** The chunk starts downloading with the module on a wide screen, as Analisi's does; a rotation fetches it at the first draw. */
const ThinSankey = lazyComponent(() => import('@/components/ui/charts/thin-sankey').then((m) => m.ThinSankey));
if (typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches) {
  ThinSankey.preload().catch(() => {}); // a failure is retried by the first draw
}

/** The rows print cents (D-PA5): the chart whole euros, the rows what the payslip says. */
const formatCents = (v: number) => cachedFormatCurrencyEUR(v);
const pct = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;

/** The colours as CSS values, for what paints through `style` (the share bar, the rows, the legend). */
const COLOR: Record<FlowKind, string> = {
  in: 'var(--flow-in)',
  shares: 'var(--chart-3)',
  tax: 'var(--foreground)',
  contribution: 'var(--chart-1)',
  benefit: 'var(--muted-foreground)',
};
const OPACITY: Record<FlowKind, number> = { in: 1, shares: 1, tax: 0.85, contribution: 1, benefit: 0.6 };

const SOURCE_VAR: Record<FlowSourceId, string> = {
  salary: 'var(--foreground)',
  plan: 'var(--chart-3)',
  refund: 'var(--flow-in)',
  benefits: 'var(--muted-foreground)',
};

/** The three tokens the Sankey needs as hex (nivo interpolates neither `oklch()` nor `lab()`). */
const TOKENS = { flowIn: '--flow-in', foreground: '--foreground', muted: '--muted-foreground' } as const;
const TOKEN_FALLBACKS = { flowIn: '#2e9e5b', foreground: '#262626', muted: '#737373' } as const;

/** The chart's labels sit in a 170px margin (as Analisi's): the two longest names are shortened there, in full in the rows. */
const CHART_LABEL: Partial<Record<FlowBranchId, string>> = {
  healthYours: 'Fondo sanitario · tu',
  healthEmployer: 'Fondo sanitario · azienda',
  pensionEmployer: 'Fondo pensione · azienda',
};

/** The sentence over a source's rows on a phone. */
const PHONE_INTRO: Record<Exclude<FlowSourceId, 'salary'>, (amount: number) => string> = {
  plan: (a) => `Il piano azionario ti ha assegnato ${eur(a)}:`,
  refund: (a) => `Il rimborso del Sell to Cover, fuori dal valore assegnato: ${eur(a)}.`,
  benefits: (a) => `In più, fuori dalla busta, l’azienda ha messo ${eur(a)}:`,
};

const LEGEND_TEXT: Record<FlowKind, string> = {
  in: 'ti arriva',
  shares: 'resta nel piano',
  tax: 'imposte',
  contribution: 'contributi e cassa',
  benefit: 'benefit fuori busta',
};

interface Props {
  flow: GrossFlow;
}

export function GrossFlowTile({ flow }: Props) {
  const [cellRef, cellWidth] = useElementWidth();
  // Until the cell is measured the cheap drawing: no chunk is fetched for a frame.
  const wide = cellWidth !== null && cellWidth >= FLUSSO_SANKEY_MIN_CELL;
  const plan = flow.sources.find((src) => src.id === 'plan');
  const kinds = new Set(flow.branches.map((b) => b.kind));
  return (
    <div ref={cellRef} data-testid="gross-flow">
      {wide ? <GrossFlowSankey flow={flow} /> : <GrossFlowRows flow={flow} />}

      {flow.netShare !== null && (
        <p className="mt-2 text-[12px] text-muted-foreground" data-testid="gross-flow-net-share">
          Netto su lordo dello stipendio: {pct(flow.netShare)} (senza una tantum e conguagli).
        </p>
      )}
      {plan && (
        <p className="mt-1 text-[12px] text-muted-foreground" data-testid="gross-flow-plan-note">
          Le imposte del piano le trattiene la busta: il netto su lordo dello stipendio le conta come netto.
        </p>
      )}

      {wide && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground" aria-label="Legenda">
          {(['in', 'shares', 'tax', 'contribution', 'benefit'] as const)
            .filter((kind) => kinds.has(kind))
            .map((kind) => (
              <li key={kind} className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[kind], opacity: OPACITY[kind] }} aria-hidden="true" />
                {LEGEND_TEXT[kind]}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

/** The Sankey of Analisi, with the payslips' nodes: the sources on the left (bold), every branch on the right. */
function GrossFlowSankey({ flow }: Props) {
  const slots = useChartColors();
  const hex = useCssColorTokens(TOKENS, TOKEN_FALLBACKS, true);
  const model = useMemo(() => {
    const kindHex: Record<FlowKind, string> = { in: hex.flowIn, shares: slots[2] ?? hex.muted, tax: hex.foreground, contribution: slots[0] ?? hex.muted, benefit: hex.muted };
    const sourceHex: Record<FlowSourceId, string> = { salary: hex.foreground, plan: slots[2] ?? hex.muted, refund: hex.flowIn, benefits: hex.muted };
    const branches = flow.branches.filter((b) => b.amount > 0);
    const sources = flow.sources.filter((src) => branches.some((b) => b.source === src.id));
    const nodes = [
      ...sources.map((src) => ({ id: `s:${src.id}`, label: src.label, nodeColor: sourceHex[src.id] })),
      ...branches.map((b) => ({ id: `b:${b.id}`, label: CHART_LABEL[b.id] ?? b.label, nodeColor: kindHex[b.kind] })),
    ];
    const links = branches.map((b) => ({ source: `s:${b.source}`, target: `b:${b.id}`, value: b.amount }));
    // The share of a node is on its source: the gross for the salary, the assigned value for the plan, the total of the benefits.
    const base = new Map<string, number>();
    for (const src of sources) base.set(`s:${src.id}`, branches.filter((b) => b.source === src.id).reduce((s, b) => s + b.amount, 0));
    for (const b of branches) base.set(`b:${b.id}`, base.get(`s:${b.source}`) ?? 0);
    return { nodes, links, base };
  }, [flow, hex, slots]);

  const height = resolveThinHeight(model.nodes, model.links);
  const planSource = flow.sources.find((src) => src.id === 'plan');
  const ariaLabel = `Dove va il lordo: ${eur(flow.gross)} di retribuzione${planSource ? `, ${eur(planSource.amount)} di piano azionario` : ''} e ${eur(flow.benefitsTotal)} di benefit dell’azienda`;
  const viewKey = flow.sources.map((s) => s.id).join('-');
  return (
    <ThinSankey
      nodes={model.nodes}
      links={model.links}
      viewKey={viewKey}
      height={height}
      ariaLabel={ariaLabel}
      nodeSort="input"
      shareBase={(node) => model.base.get(node.id) ?? 0}
      isStrong={(node) => node.id.startsWith('s:')}
      tooltip={({ id, label, value }) => {
        const base = model.base.get(id) ?? 0;
        return (
          <div className="rounded-md border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
            <strong>{label}</strong>
            <br />
            <span className="font-mono tabular-nums">{eur(value)}</span>
            {base > 0 && (
              <>
                <br />
                <span className="font-mono text-xs tabular-nums text-muted-foreground">{pct((value / base) * 100)}</span>
              </>
            )}
          </div>
        );
      }}
      fallback={<Skeleton className="w-full" style={{ height }} />}
    />
  );
}

const rowOf = (b: FlowBranch): RankedRow => ({ key: b.id, label: b.label, caption: b.note, amount: b.amount, percentage: b.share ?? 0, color: COLOR[b.kind] });

/** Below 608px a cell is too narrow for a four-column flow: the same figures as a share bar and rows, with the cents. */
function GrossFlowRows({ flow }: Props) {
  const inPayslip = payslipBranches(flow);
  const others = flow.sources.filter((src) => src.id !== 'salary');
  const segments = inPayslip
    .filter((b) => b.amount > 0 && flow.gross > 0)
    .map((b) => ({ key: b.id, label: b.label, pct: (b.amount / flow.gross) * 100, color: COLOR[b.kind] }));
  return (
    <div data-testid="gross-flow-bars">
      <div className="my-1">
        <CompositionBar segments={segments} ariaLabel="Dove va il lordo" showLegend={false} />
      </div>
      <RankedRows rows={inPayslip.map(rowOf)} color={SOURCE_VAR.salary} formatAmount={formatCents} ariaLabel="Dove va il lordo" />
      <div className="flex justify-between gap-3 border-t border-border py-1.5 text-[13.5px] font-semibold">
        <span>Lordo</span>
        <span className="tabular-nums">{eur(flow.gross)}</span>
      </div>
      {others.map((src) => {
        const rows = sourceBranches(flow, src.id);
        if (rows.length === 0) return null;
        return (
          <div key={src.id} data-testid={`gross-flow-source-${src.id}`}>
            <p className="mb-1 mt-3 text-[13px] text-muted-foreground">{PHONE_INTRO[src.id as Exclude<FlowSourceId, 'salary'>](src.amount)}</p>
            <RankedRows rows={rows.map(rowOf)} color={SOURCE_VAR[src.id]} formatAmount={formatCents} ariaLabel={src.label} />
          </div>
        );
      })}
    </div>
  );
}
