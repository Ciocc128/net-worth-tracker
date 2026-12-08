'use client';

/**
 * «Dove va il lordo» (doc/buste-paga/README.md § 11.3, D-BP22): the Sankey of the gross in the payslip and, as a separate
 * source, the employer's benefits. From 640 px a plain SVG (two columns, no library: the shape is fixed); below it a share
 * bar and rows, as the Flusso of Analisi does. Colours by meaning: `--flow-in` what arrives, the ink the taxes, a blue the
 * contributions, grey the benefits (the same tokens in both fork themes).
 */
import { useMemo } from 'react';
import { benefitBranches, payslipBranches, type FlowBranch, type FlowKind, type GrossFlow } from '@/lib/payslips/summary/grossFlow';
import { eur } from '@/lib/payslips/payslipNarrative';

const nf = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;

const COLOR: Record<FlowKind, string> = {
  in: 'var(--flow-in)',
  tax: 'var(--foreground)',
  contribution: 'var(--chart-1)',
  benefit: 'var(--muted-foreground)',
};
const OPACITY: Record<FlowKind, number> = { in: 1, tax: 0.85, contribution: 1, benefit: 0.6 };

interface Props {
  flow: GrossFlow;
}

const W = 1000;
const NODE_W = 12;
const LEFT_X = 250;
const RIGHT_X = 560;
const GAP = 8;
const LABEL_STEP = 19;

export function GrossFlowTile({ flow }: Props) {
  const draw = useMemo(() => layout(flow), [flow]);
  const inPayslip = payslipBranches(flow);
  const benefits = benefitBranches(flow);
  return (
    <div data-testid="gross-flow">
      <svg
        viewBox={`0 0 ${W} ${draw.height}`}
        className="hidden w-full sm:block"
        role="img"
        aria-label={`Dove va il lordo: ${eur(flow.gross)} in busta e ${eur(flow.benefitsTotal)} di benefit dell’azienda`}
      >
        {draw.ribbons.map((r) => (
          <path key={r.id} d={r.d} fill={COLOR[r.kind]} opacity={r.kind === 'benefit' ? 0.18 : 0.22} />
        ))}
        {draw.right.map((n) => (
          <g key={n.id}>
            <rect x={RIGHT_X} y={n.y} width={NODE_W} height={Math.max(n.h, 2)} rx={2} fill={COLOR[n.kind]} opacity={OPACITY[n.kind]} />
            <text x={RIGHT_X + NODE_W + 10} y={n.labelY + 4} fontSize={13} fill="var(--foreground)" className="tabular-nums">
              {n.label} <tspan fontWeight={600}>{nf.format(n.amount)}</tspan>
              {n.share !== null && (
                <tspan fill="var(--muted-foreground)"> {pct(n.share)}</tspan>
              )}
            </text>
          </g>
        ))}
        {draw.left.map((n) => (
          <g key={n.label}>
            <rect x={LEFT_X} y={n.y} width={NODE_W} height={n.h} rx={2} fill={n.benefit ? 'var(--muted-foreground)' : 'var(--foreground)'} opacity={n.benefit ? 0.6 : 1} />
            <text x={LEFT_X - 12} y={n.y + n.h / 2 - 4} textAnchor="end" fontSize={14} fontWeight={600} fill="var(--foreground)">
              {n.label}
            </text>
            <text x={LEFT_X - 12} y={n.y + n.h / 2 + 13} textAnchor="end" fontSize={13} fill="var(--foreground)" className="tabular-nums">
              {eur(n.amount)}
            </text>
            <text x={LEFT_X - 12} y={n.y + n.h / 2 + 29} textAnchor="end" fontSize={11.5} fill="var(--muted-foreground)">
              {n.note}
            </text>
          </g>
        ))}
      </svg>

      <div className="sm:hidden" data-testid="gross-flow-bars">
        <div className="my-1 flex h-[18px] gap-0.5 overflow-hidden rounded-md" aria-hidden="true">
          {inPayslip
            .filter((b) => b.amount > 0)
            .map((b) => (
              <div key={b.id} style={{ flex: b.amount, background: COLOR[b.kind], opacity: OPACITY[b.kind] }} />
            ))}
        </div>
        <ul className="m-0 list-none p-0">
          {inPayslip.map((b) => (
            <Row key={b.id} branch={b} />
          ))}
          <li className="flex justify-between gap-3 border-t border-border py-1.5 text-[13.5px] font-semibold">
            <span>Lordo in busta</span>
            <span className="tabular-nums">{eur(flow.gross)}</span>
          </li>
        </ul>
        {benefits.length > 0 && (
          <>
            <p className="mb-1 mt-3 text-[13px] text-muted-foreground">In più, fuori dalla busta, l’azienda ha messo {eur(flow.benefitsTotal)}:</p>
            <ul className="m-0 list-none p-0">
              {benefits.map((b) => (
                <Row key={b.id} branch={b} />
              ))}
            </ul>
          </>
        )}
      </div>

      {flow.netShare !== null && (
        <p className="mt-2 text-[12px] text-muted-foreground" data-testid="gross-flow-net-share">
          Netto ordinario su lordo ordinario: {pct(flow.netShare)} (senza una tantum e conguagli).
        </p>
      )}

      <ul className="mt-2 hidden flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground sm:flex" aria-label="Legenda">
        {(
          [
            ['in', 'ti arriva'],
            ['tax', 'imposte'],
            ['contribution', 'contributi e cassa'],
            ['benefit', 'benefit fuori busta'],
          ] as const
        ).map(([kind, text]) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[kind], opacity: OPACITY[kind] }} aria-hidden="true" />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ branch }: { branch: FlowBranch }) {
  return (
    <li className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-[13.5px] last:border-b-0">
      <span className="flex items-center gap-2">
        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLOR[branch.kind], opacity: OPACITY[branch.kind] }} aria-hidden="true" />
        {branch.label}
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {nf.format(branch.amount)}
        {branch.share !== null && <span className="ml-1.5 text-muted-foreground">{pct(branch.share)}</span>}
      </span>
    </li>
  );
}

interface LeftNode {
  label: string;
  amount: number;
  note: string;
  y: number;
  h: number;
  off: number;
  benefit: boolean;
}
interface RightNode extends FlowBranch {
  y: number;
  h: number;
  labelY: number;
}

function layout(flow: GrossFlow) {
  const right = [...payslipBranches(flow), ...benefitBranches(flow)].filter((b) => b.amount > 0);
  const total = flow.gross + flow.benefitsTotal;
  const height = Math.max(260, right.length * 38);
  const k = total > 0 ? (height - GAP * (right.length - 1)) / total : 0;
  const left: LeftNode[] = [];
  let y = 0;
  const payslipTotal = right.filter((b) => b.kind !== 'benefit').reduce((s, b) => s + b.amount, 0);
  const benefitTotal = right.filter((b) => b.kind === 'benefit').reduce((s, b) => s + b.amount, 0);
  left.push({ label: 'Lordo in busta', amount: payslipTotal, note: 'retribuzione e ulteriore detrazione', y, h: payslipTotal * k, off: 0, benefit: false });
  const nPayslip = right.filter((b) => b.kind !== 'benefit').length;
  y += payslipTotal * k + GAP * Math.max(0, nPayslip);
  if (benefitTotal > 0) {
    left.push({ label: 'Benefit dell’azienda', amount: benefitTotal, note: 'fuori dalla busta', y, h: benefitTotal * k, off: 0, benefit: true });
  }
  let ry = 0;
  // A thin branch keeps its own height but its LABEL never sits closer than LABEL_STEP to the one above.
  let labelY = -Infinity;
  const nodes: RightNode[] = right.map((b) => {
    const node = { ...b, y: ry, h: b.amount * k, labelY: 0 };
    node.labelY = Math.max(node.y + node.h / 2, labelY + LABEL_STEP);
    labelY = node.labelY;
    ry += node.h + GAP;
    return node;
  });
  const ribbons = nodes.map((n) => {
    const source = left[n.kind === 'benefit' ? left.length - 1 : 0];
    const y0 = source.y + source.off;
    source.off += n.h;
    const x0 = LEFT_X + NODE_W;
    const x1 = RIGHT_X;
    const m = (x0 + x1) / 2;
    const d = `M${x0},${y0} C${m},${y0} ${m},${n.y} ${x1},${n.y} L${x1},${n.y + n.h} C${m},${n.y + n.h} ${m},${y0 + n.h} ${x0},${y0 + n.h} Z`;
    return { id: n.id, kind: n.kind, d };
  });
  return { left, right: nodes, ribbons, height: Math.max(height, ry, labelY + 12) + 4 };
}
