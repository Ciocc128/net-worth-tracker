'use client';

/**
 * BandRing — the classes against their bands as an 84px ring (D-RB6, doc/ribilanciamento-2027/README.md
 * § 5.6): one arc per class with a target, as long as its target over the sum of the targets, in the
 * colour of its state — in banda (OK), sopra (VENDI), sotto (COMPRA), the same hues as the chips of Per
 * classe through `useActionColors` — and «N su M» over «in banda» in the middle.
 *
 * It replaced `BalanceRing`, which carried the balance score: a vote of 0-100 said «allineato al 92%»
 * to a portfolio with every class inside its band. The ring keeps its place and its size; what it
 * shows is now the band's, so it moves with Bilanciamento's band trial, at once (no animation on a
 * change of state: the chips beside it change at once too, § 9.3). The arcs are not the only signal:
 * the legend under it and «Fuori banda» name the states in words, and the SVG's title says them.
 */

import { useId } from 'react';
import { useActionColors } from '@/lib/hooks/useActionColors';
import type { ClassBandState } from '@/lib/utils/allocationUtils';

const SIZE = 84;
const STROKE = 6;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The space between two arcs, in degrees. */
const GAP_DEG = 3;

export interface BandRingArc {
  key: string;
  label: string;
  /** The class's target, the arc's length on the sum of the targets. */
  targetPercentage: number;
  state: ClassBandState;
}

interface BandRingProps {
  arcs: BandRingArc[];
  /** `describeBandRing(...)`: «3 classi su 5 in banda: Obbligazioni sopra, Azioni sotto». */
  label: string;
  /** px the ring is wider than its 84, when its tile has room (The No-Holes Rule); the drawing scales, the block does not. */
  extraSize?: number;
}

/** The action whose hue each state wears — the chips' mapping. */
export const BAND_STATE_ACTION = { in: 'OK', above: 'VENDI', below: 'COMPRA' } as const;

export function BandRing({ arcs, label, extraSize = 0 }: BandRingProps) {
  const actionColors = useActionColors();
  const titleId = useId();

  const size = SIZE + extraSize;
  const withTarget = arcs.filter((arc) => arc.targetPercentage > 0);
  const total = withTarget.reduce((sum, arc) => sum + arc.targetPercentage, 0);
  const inBand = arcs.filter((arc) => arc.state === 'in').length;
  const gap = withTarget.length > 1 ? (CIRCUMFERENCE * GAP_DEG) / 360 : 0;

  const fullOf = (arc: BandRingArc) => (total > 0 ? (arc.targetPercentage / total) * CIRCUMFERENCE : 0);
  const segments = withTarget.map((arc, index) => ({
    arc,
    length: Math.max(0, fullOf(arc) - gap),
    // Where the arc starts: the full lengths of the arcs before it.
    offset: withTarget.slice(0, index).reduce((sum, previous) => sum + fullOf(previous), 0),
  }));

  return (
    <div className="relative h-[84px] w-[84px] shrink-0" style={extraSize > 0 ? { width: size, height: size } : undefined} data-testid="band-ring">
      <svg width={size} height={size} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-labelledby={titleId} className="-rotate-90">
        <title id={titleId}>{label}</title>
        {segments.length === 0 && <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--muted)" strokeWidth={STROKE} />}
        {segments.map(({ arc, length, offset }) => (
          <circle
            key={arc.key}
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={actionColors[BAND_STATE_ACTION[arc.state]]}
            strokeWidth={STROKE}
            strokeLinecap="butt"
            strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
            strokeDashoffset={-offset}
            data-state={arc.state}
          >
            <title>{`${arc.label}: ${arc.state === 'in' ? 'in banda' : arc.state === 'above' ? 'sopra la banda' : 'sotto la banda'}`}</title>
          </circle>
        ))}
      </svg>
      {/* The SVG's title already says the count and the states; the printed figures are for the eye. */}
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="font-mono text-[18px] font-semibold leading-none tabular-nums text-foreground">
          {inBand}
          <span className="ml-1 text-[12px] font-normal text-muted-foreground">su {arcs.length}</span>
        </span>
        <span className="mt-1 text-[10px] leading-none text-muted-foreground">in banda</span>
      </div>
    </div>
  );
}
