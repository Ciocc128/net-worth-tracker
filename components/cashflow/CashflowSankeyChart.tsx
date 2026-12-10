/**
 * Cashflow Sankey Diagram — the FLOW view of the period, as a plot only.
 *
 * Since the Analisi redesign (2026-08-25) this component draws ONE view it is handed: the
 * Flusso tile owns the navigation state (the subcategory toggle, the single type drill) and
 * builds the `SankeyView` with the pure builders in lib/utils/cashflowSankey.ts, so the tile's
 * eyebrow, aside and reading can describe exactly what is drawn. Node clicks leave through
 * `onNodeClick` with the node's DESCRIPTOR — the index says what a node is, the handler never
 * infers it from the id's shape.
 *
 * Colours reach it as hex (react-spring cannot interpolate oklch — doc/guide/grafici.md § Recharts): the type
 * view's are hardcoded, the 50/30/20 view's roles are theme tokens resolved by useCssColorTokens.
 *
 * Drawn from 640px only: below it the Flusso is a share bar and rows (FlowShareMobile), so there is
 * no reduced phone variant. Fork: two desktop variants, the classic one and the THIN one the Flusso
 * draws (doc/guide/fork-scelte-ui.md § 1).
 *
 * Used by: components/cashflow/analisi/tiles/FlussoTile.tsx
 */
'use client';

import { useCallback, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTheme } from 'next-themes';
import { ResponsiveSankey } from '@nivo/sankey';
import { ThinSankey } from '@/components/ui/charts/thin-sankey';
import { LABEL_TEXT_COLORS, resolveThinSankeyHeight, type SankeyLink, type SankeyNode, type SankeyNodeDescriptor, type SankeyView } from '@/lib/utils/cashflowSankey';
import { formatCurrencyForSankey, formatPercentage } from '@/lib/services/chartService';
import { chartReveal, fadeVariants } from '@/lib/utils/motionVariants';

interface CashflowSankeyChartProps {
  view: SankeyView;
  /** Keyed on identity so switching views remounts the reveal animation. */
  viewKey: string;
  /** The plot's height, from the view's widest column (`resolveSankeyHeight`) — never a fixed 500. */
  height: number;
  /** Inside a type's own view a type node is a no-op — the tooltip must not promise a drill. */
  drilled: boolean;
  /** The svg's accessible name: what is drawn, in the tile's words. */
  ariaLabel: string;
  onNodeClick: (descriptor: SankeyNodeDescriptor, color: string) => void;
  /**
   * 'input' keeps the builder's node order inside each column (the 50/30/20 view: a role's
   * categories stay together instead of interleaving by value); 'auto' is d3-sankey's own.
   */
  nodeSort?: 'auto' | 'input';
  /**
   * 'thin' (Flusso on desktop, both views, owner's pick «B», 2026-09-15): hairline nodes, pale
   * gradient ribbons and a two-line label — the name, then amount · share — instead of thick bordered
   * nodes. Since 2026-09-15 the subcategory layer is thin too (owner): inner labels carry a card halo
   * over the ribbons and the plot grows by 36px per node of its widest column.
   */
  variant?: 'classic' | 'thin';
}

export function CashflowSankeyChart({ view, viewKey, height, drilled, ariaLabel, onNodeClick, nodeSort = 'auto', variant = 'classic' }: CashflowSankeyChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const prefersReducedMotion = useReducedMotion();

  // Nivo receives the graph only — never the descriptor index, which is ours.
  const chartData = useMemo(() => ({ nodes: view.nodes, links: view.links }), [view]);

  // Total for the tooltip shares: in the budget view only the income links (which all end at
  // the Budget node) are summed; in a drill-down every link leaves the same root.
  const totalAmount = useMemo(() => {
    const budgetNodeId = view.nodes.find((node) => view.index.get(node.id)?.kind === 'budget')?.id;
    return view.links.reduce((sum, link) => (drilled || link.target === budgetNodeId ? sum + link.value : sum), 0);
  }, [view, drilled]);

  const thin = variant === 'thin';
  // The labels' base is what flows THROUGH Budget — max(in, out), the node's own value — so Budget
  // reads 100% and the branches add up to it even when spending exceeds income and the type view has
  // no deficit node to balance the left side (income alone gave «Budget · 104%»). In a drill, the root.
  const labelBase = useMemo(() => {
    const budgetId = view.nodes.find((node) => view.index.get(node.id)?.kind === 'budget')?.id;
    if (!budgetId) return totalAmount;
    const sum = (pick: (link: SankeyLink) => boolean) => view.links.filter(pick).reduce((acc, link) => acc + link.value, 0);
    return Math.max(sum((link) => link.target === budgetId), sum((link) => link.source === budgetId));
  }, [view, totalAmount]);
  const shareBase = useCallback(() => labelBase, [labelBase]);
  const plotHeight = thin ? resolveThinSankeyHeight(view, height) : height;

  if (view.nodes.length === 0 || view.links.length === 0) {
    return <p className="py-8 text-center text-[13px] text-muted-foreground">Nessun flusso nel periodo.</p>;
  }

  const tooltip = ({ id, label, value }: { id: string; label: string; value: number }) => {
    const descriptor = view.index.get(id);
    const kind = descriptor?.kind;
    return (
      <div className="rounded-md border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
        <strong>{label}</strong>
        <br />
        <span className="font-mono tabular-nums">{formatCurrencyForSankey(value || 0)}</span>
        <br />
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{formatPercentage(totalAmount > 0 ? ((value || 0) / totalAmount) * 100 : 0, 1)}</span>
        {(kind === 'category' || kind === 'subCategory') && (
          <>
            <br />
            <span className="text-xs italic text-muted-foreground">Click per aprire la scheda</span>
          </>
        )}
        {!drilled && descriptor?.kind === 'others' && descriptor.parent.kind !== 'income' && (
          <>
            <br />
            <span className="text-xs italic text-muted-foreground">Click per vederle tutte</span>
          </>
        )}
        {!drilled && (kind === 'expenseType' || kind === 'spendingRole') && (
          <>
            <br />
            <span className="text-xs italic text-muted-foreground">{kind === 'spendingRole' ? 'Click per il dettaglio per ruolo' : 'Click per il dettaglio per tipologia'}</span>
          </>
        )}
      </div>
    );
  };

  const handleClick = (id: string, color: string) => {
    const descriptor = view.index.get(id);
    if (descriptor) onNodeClick(descriptor, color);
  };

  // The thin drawing is the shared primitive (D-PA7), here with Analisi's own bases, bold column and tooltip.
  if (thin) {
    return (
      <ThinSankey
        nodes={view.nodes}
        links={view.links}
        viewKey={viewKey}
        height={plotHeight}
        ariaLabel={ariaLabel}
        shareBase={shareBase}
        nodeSort={nodeSort}
        tooltip={tooltip}
        onNodeClick={handleClick}
      />
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={viewKey}
        variants={prefersReducedMotion ? fadeVariants : chartReveal}
        initial="hidden"
        animate="visible"
        exit="exit"
        style={{ height: plotHeight }}
      >
        <ResponsiveSankey
          data={chartData}
          margin={{ top: 40, right: 160, bottom: 40, left: 160 }}
          // `start`: a node sits at its depth from the sources, so a category without a
          // subcategory layer stays in the categories' column and the savings node beside
          // the types — `justify` pushed every leaf to the last column, 54 nodes deep.
          align="start"
          sort={nodeSort}
          role="img"
          ariaLabel={ariaLabel}
          colors={{ datum: 'nodeColor' }}
          valueFormat={(value) => formatCurrencyForSankey(value)}
          animate={!prefersReducedMotion}
          motionConfig="gentle"
          nodeOpacity={1}
          nodeHoverOpacity={0.84}
          nodeThickness={20}
          nodeSpacing={14}
          nodeBorderWidth={2}
          nodeBorderColor={{ from: 'color', modifiers: [['darker', 0.8]] }}
          nodeBorderRadius={3}
          linkOpacity={isDark ? 0.68 : 0.42}
          linkHoverOpacity={isDark ? 0.88 : 0.62}
          // nivo multiplies ribbons into the ground by default: harmless on a light tile, but on a
          // dark one every hue sank to near-black (owner's tour, 2026-09-26). Dark blends normally.
          linkBlendMode={isDark ? 'normal' : 'multiply'}
          linkContract={3}
          enableLabels
          layers={['links', 'nodes', 'labels', 'legends']}
          enableLinkGradient
          // No `|| node.id` fallback: ids are namespaced, and a missing label would put
          // "cat:fixed:aB3xK9" on screen. SankeyNode.label is required precisely so that
          // cannot happen; the cast is Nivo's accessor type omitting `label`.
          label={(node) => (node as unknown as SankeyNode).label}
          labelPosition="outside"
          labelPadding={12}
          labelOrientation="horizontal"
          // One neutral per mode (see LABEL_TEXT_COLORS): a label is read, not coloured.
          labelTextColor={isDark ? LABEL_TEXT_COLORS.dark : LABEL_TEXT_COLORS.light}
          // Links reach this callback too; only node data carries an id.
          onClick={(data) => {
            if (!('id' in data)) return;
            handleClick(data.id, data.color);
          }}
          nodeTooltip={({ node }) => tooltip({ id: node.id, label: node.label, value: node.value || 0 })}
          theme={{
            tooltip: {
              container: {
                background: 'var(--popover)',
                border: '1px solid var(--border)',
                color: 'var(--popover-foreground)',
                fontSize: '14px',
              },
            },
          }}
        />
      </motion.div>
    </AnimatePresence>
  );
}
