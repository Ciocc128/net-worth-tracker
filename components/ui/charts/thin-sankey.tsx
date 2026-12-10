/**
 * The THIN Sankey — hairline nodes, pale gradient ribbons and a two-line label (the name, then «amount · share») — as ONE
 * primitive (doc/buste-paga/README.md § 18 P5, D-PA7; doc/guide/fork-scelte-ui.md § 1). It was the `thin` variant of
 * `CashflowSankeyChart` (Analisi's Flusso, owner's pick «B», 2026-09-15); now Analisi and «Dove va il lordo» of the payslips
 * draw through it, so the two cannot drift: same nivo configuration, same fonts, same sizes, same entrance. What differs is
 * handed in: the nodes and links (each node carries its own `nodeColor`), the base of each node's share, which names are
 * set in bold, the tooltip and the click. The plot's height is the caller's (`resolveThinSankeyHeight` or its generic twin
 * `resolveThinHeight`), so a lazy placeholder can hold the same box open without importing this chunk.
 *
 * Colours reach it as hex (react-spring cannot interpolate oklch: doc/guide/grafici.md § Recharts).
 * Used by: components/cashflow/CashflowSankeyChart.tsx, components/payslips/GrossFlowTile.tsx
 */
'use client';

import { useMemo, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTheme } from 'next-themes';
import { ResponsiveSankey, type CustomSankeyLayerProps } from '@nivo/sankey';
import { formatCurrencyForSankey } from '@/lib/services/chartService';
import { LABEL_TEXT_COLORS } from '@/lib/utils/cashflowSankey';
import { chartReveal, fadeVariants } from '@/lib/utils/motionVariants';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';

export interface ThinSankeyNode {
  /** Opaque identity. */
  id: string;
  label: string;
  nodeColor: string;
}

export interface ThinSankeyLink {
  source: string;
  target: string;
  value: number;
}

type LayerNodes = CustomSankeyLayerProps<ThinSankeyNode, ThinSankeyLink>['nodes'];

export interface ThinSankeyProps {
  nodes: ThinSankeyNode[];
  links: ThinSankeyLink[];
  /** Keyed on identity so switching views remounts the reveal animation. */
  viewKey: string;
  /** The plot's final height in px. */
  height: number;
  ariaLabel: string;
  /** The base of a node's share, in the same unit as its value (the label reads «amount · share%»). */
  shareBase: (node: { id: string; layer: number; value: number }) => number;
  /** Names set in 600: Analisi's column of types, the payslips' sources. Default: the third column (layer 2). */
  isStrong?: (node: { id: string; layer: number }) => boolean;
  /** 'input' keeps the builder's node order inside each column; 'auto' is d3-sankey's own. */
  nodeSort?: 'auto' | 'input';
  tooltip: (node: { id: string; label: string; value: number }) => ReactNode;
  onNodeClick?: (nodeId: string, color: string) => void;
}

/** Two-line node labels: left of the first two columns, right of the others. */
function thinLabelsLayer(shareBase: ThinSankeyProps['shareBase'], isStrong: (n: { id: string; layer: number }) => boolean) {
  return function ThinLabels({ nodes }: { nodes: LayerNodes }) {
    const lastLayer = Math.max(...nodes.map((node) => node.layer));
    return (
      <g>
        {nodes.map((node) => {
          const onLeft = node.layer < Math.min(2, lastLayer);
          const x = onLeft ? node.x0 - 10 : node.x1 + 10;
          const y = (node.y0 + node.y1) / 2;
          const anchor = onLeft ? 'end' : 'start';
          const base = shareBase(node);
          const share = base > 0 ? Math.round((node.value / base) * 100) : 0;
          return (
            <g key={node.id} style={{ pointerEvents: 'none' }}>
              {/* A card-coloured halo: an inner column's label sits over the ribbons leaving it. */}
              <text x={x} y={y - 7} textAnchor={anchor} dominantBaseline="middle" fontSize={12} fill="var(--foreground)" fontWeight={isStrong(node) ? 600 : 400} stroke="var(--card)" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">
                {(node as unknown as ThinSankeyNode).label}
              </text>
              <text x={x} y={y + 8} textAnchor={anchor} dominantBaseline="middle" fontSize={11} fill="var(--muted-foreground)" className="font-mono tabular-nums" stroke="var(--card)" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">
                {`${cachedFormatCurrencyEUR(node.value, true)} · ${share}%`}
              </text>
            </g>
          );
        })}
      </g>
    );
  };
}

/** Analisi's bold names: the third column (the types or roles). */
const defaultIsStrong = (n: { layer: number }) => n.layer === 2;

export function ThinSankey({ nodes, links, viewKey, height, ariaLabel, shareBase, isStrong = defaultIsStrong, nodeSort = 'auto', tooltip, onNodeClick }: ThinSankeyProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const prefersReducedMotion = useReducedMotion();
  // Nivo receives the graph only — never the caller's own index.
  const chartData = useMemo(() => ({ nodes, links }), [nodes, links]);
  const labels = useMemo(() => thinLabelsLayer(shareBase, isStrong), [shareBase, isStrong]);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={viewKey} variants={prefersReducedMotion ? fadeVariants : chartReveal} initial="hidden" animate="visible" exit="exit" style={{ height }}>
        <ResponsiveSankey<ThinSankeyNode, ThinSankeyLink>
          data={chartData}
          // The spacing is the floor under an 11px label: with 10px two tiny nodes' labels touched.
          margin={{ top: 24, right: 170, bottom: 24, left: 170 }}
          // `start`: a node sits at its depth from the sources, so a node without a further layer stays in its column.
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
          nodeThickness={4}
          nodeSpacing={34}
          nodeBorderWidth={0}
          nodeBorderColor={{ from: 'color', modifiers: [['darker', 0.8]] }}
          nodeBorderRadius={2}
          // Ribbons in the dark at 0.5 (owner's tour, 2026-09-26), once they blend normally (below): the hues read on the
          // night ground and the labels over a ribbon keep their contrast.
          linkOpacity={isDark ? 0.5 : 0.22}
          linkHoverOpacity={isDark ? 0.72 : 0.4}
          // nivo multiplies ribbons into the ground by default: harmless on a light tile, but on a dark one every hue sank to
          // near-black (owner's tour, 2026-09-26). Dark blends normally.
          linkBlendMode={isDark ? 'normal' : 'multiply'}
          linkContract={0}
          enableLabels={false}
          layers={['links', 'nodes', labels, 'legends']}
          // Flat ribbons take the SOURCE colour: the gradient lets each ribbon arrive in its target's colour.
          enableLinkGradient
          label={(node) => (node as unknown as ThinSankeyNode).label}
          labelPosition="outside"
          labelPadding={12}
          labelOrientation="horizontal"
          // One neutral per mode (see LABEL_TEXT_COLORS): a label is read, not coloured.
          labelTextColor={isDark ? LABEL_TEXT_COLORS.dark : LABEL_TEXT_COLORS.light}
          // Links reach this callback too; only node data carries an id.
          onClick={(data) => {
            if (!('id' in data) || !onNodeClick) return;
            onNodeClick(data.id, data.color);
          }}
          nodeTooltip={({ node }) => <>{tooltip({ id: node.id, label: node.label, value: node.value || 0 })}</>}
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
