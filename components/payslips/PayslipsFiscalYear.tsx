'use client';

/**
 * The Anno fiscale tab (doc/buste-paga/README.md § 11.4, D-BP19): the verdict says what December will do, the Conguaglio tile
 * (THE tile) shows why, in causes that add up to the saldo to the cent. From the person's side (D-BP21): «a tuo favore» in
 * `--positive` with a «+», «da pagare» in the ink with a «−», never the red; every estimated figure carries «stima» or a
 * dashed edge. Below `desktop:` the Conguaglio is the open tile and the rest are closed rows with their answer; Parametri is a
 * closed row at every width.
 */
import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageRest } from '@/components/ui/page-rest';
import { PageVerdict } from '@/components/ui/page-verdict';
import { TILE_CELL_CLASS, TILE_ROW_CELL_CLASS, Tile } from '@/components/ui/tile';
import { useMobileSections, type SectionSpec } from '@/lib/hooks/useMobileSections';
import { eur, periodLabel, wholeEuro } from '@/lib/payslips/payslipNarrative';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { TileMethodNote } from '@/components/ui/tile-method-note';
import { answerIncome, answerMarginal, answerSurtaxes } from '@/lib/payslips/summary/answers';
import {
  buildFiscalVerdict,
  describeIncomeGap,
  describeJump,
  describeSettlementAccount,
  FISCAL_STRIP_SECTIONS,
  formatFavour,
  formatJump,
  goneOfHundred,
  monthShort,
  selectFiscalStrip,
  type FiscalYearModel,
  type SettlementCause,
} from '@/lib/payslips/summary/fiscalYear';
import { isoToItalian } from '@/lib/payslips/summary/surtaxText';
import { cn } from '@/lib/utils';
import { REST_CELL_CLASS } from '@/lib/utils/tabletComposition';
import type { Payslip, PayslipSettings } from '@/types/payslip';
import { PayslipParameters } from './PayslipParameters';

const nf = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (n: number) => nf.format(n);
const GRID = 'grid grid-cols-1 gap-3 desktop:grid-cols-12';

const SECTIONS: readonly SectionSpec[] = [
  { id: 'bustepaga-reddito', eyebrow: 'Reddito' },
  { id: 'bustepaga-implicito', eyebrow: 'Reddito implicito contro proiezione' },
  { id: 'bustepaga-marginale', eyebrow: 'Marginale' },
  { id: 'bustepaga-addizionali', eyebrow: 'Addizionali dell’anno dopo' },
  { id: 'bustepaga-parametri', eyebrow: 'Parametri' },
];
const ROWS_AT_DESKTOP = ['bustepaga-parametri'] as const;

const Stima = () => <span className="ml-1.5 rounded border border-dashed border-muted-foreground px-1 align-[2px] text-[11px] font-medium text-muted-foreground">stima</span>;

interface Props {
  model: FiscalYearModel;
  year: number;
  payslips: readonly Payslip[];
  settings: PayslipSettings | null | undefined;
  uid: string;
  isDemo: boolean;
}

export function PayslipsFiscalYear({ model, year, settings, uid, isDemo }: Props) {
  const sections = useMobileSections({ route: 'buste-paga', tab: 'anno', sections: SECTIONS, rowsAtDesktop: ROWS_AT_DESKTOP });
  const verdict = useMemo(() => buildFiscalVerdict(model), [model]);
  const strip = useMemo(() => selectFiscalStrip(model), [model]);
  const [openResidence, setOpenResidence] = useState(0);

  const askResidence = () => {
    sections.reveal('bustepaga-parametri');
    sections.collapse('bustepaga-parametri')?.onOpenChange(true);
    setOpenResidence((n) => n + 1);
  };

  // A cell of the strip opens a row, or scrolls to THE tile (the Conguaglio, never a closed row).
  const openFromStrip = (id: string) => {
    if (id !== FISCAL_STRIP_SECTIONS.settlement && id !== FISCAL_STRIP_SECTIONS.decemberNet) return sections.reveal(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const notices: string[] = [];
  if (model.status === 'ok') {
    if (model.fallbackFrom !== undefined) notices.push(`Parametri ${year} non ancora verificati: uso quelli del ${model.fallbackFrom}.`);
    if (model.projection.lowIncome) notices.push('Sotto i 20.000 € la stima lascia fuori il trattamento integrativo e la somma esente: il conguaglio può essere diverso.');
    if (model.breakdown?.unexplained) notices.push(`La stima non spiega ${eur(Math.abs(model.breakdown.residual))} del conguaglio.`);
  }

  return (
    <div className="space-y-4">
      <div className="pt-1">
        <PageVerdict verdict={verdict} ariaLabel="Verdetto sull’anno fiscale" strip={<VerdictStrip figures={strip} onOpen={openFromStrip} eyebrows={{ ...sections.eyebrows, [FISCAL_STRIP_SECTIONS.settlement]: 'il conguaglio', [FISCAL_STRIP_SECTIONS.decemberNet]: 'il netto di dicembre' }} />} />
      </div>

      {notices.length > 0 && (
        <ul aria-label="Avvisi sull’anno fiscale" className="m-0 max-w-[920px] list-none space-y-2 p-0">
          {notices.map((text) => (
            <li key={text} className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning px-3 py-2 text-[13px] text-warning-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}

      {model.status === 'ok' && model.estimate && (
        <div className={GRID}>
          <div id={FISCAL_STRIP_SECTIONS.settlement} className={cn(TILE_CELL_CLASS, 'scroll-mt-24 desktop:col-span-8')}>
            <CongaglioTile model={model} />
          </div>
          <PageRest sections={sections} className={REST_CELL_CLASS} />

          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
            <Tile eyebrow="Reddito" aside={<Stima />} asideWhenClosed={answerIncome(model.impliedNow, model.projection.R)} collapse={sections.collapse('bustepaga-reddito')}>
              <RedditoBody model={model} />
            </Tile>
          </div>
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-8')}>
            <Tile eyebrow="Reddito implicito contro proiezione" aside="per mese" asideWhenClosed="per mese" collapse={sections.collapse('bustepaga-implicito')}>
              <ImpliedChart model={model} />
            </Tile>
          </div>
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
            <Tile eyebrow="Marginale" aside={<>su 100 € in più <Stima /></>} asideWhenClosed={answerMarginal(model.kept.kept)} collapse={sections.collapse('bustepaga-marginale')}>
              <MarginalBody model={model} onAskResidence={askResidence} />
            </Tile>
          </div>
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-12')}>
            <Tile eyebrow="Addizionali dell’anno dopo" aside={model.surtaxes.status === 'ok' ? <Stima /> : undefined} asideWhenClosed={answerSurtaxes(model.surtaxes, year)} collapse={sections.collapse('bustepaga-addizionali')}>
              <SurtaxBody model={model} year={year} onAskResidence={askResidence} />
            </Tile>
          </div>
        </div>
      )}

      {model.status === 'ok' && !model.estimate && (
        <p className="max-w-[920px] text-[14px] text-muted-foreground">Con il cedolino di dicembre non resta niente da stimare: il confronto fra stima e reale è nel verdetto.</p>
      )}

      {model.status === 'ok' && (
        <div className={cn(TILE_ROW_CELL_CLASS)}>
          <Tile
            eyebrow="Parametri"
            aside={`${year}`}
            asideWhenClosed={model.fallbackFrom !== undefined ? `del ${model.fallbackFrom}` : model.userCorrected ? 'con correzioni tue' : 'verificati'}
            collapse={sections.collapse('bustepaga-parametri')}
          >
            <PayslipParameters key={`${openResidence}-${settings === undefined ? 'loading' : 'ready'}`} uid={uid} year={year} settings={settings} employerId={model.projection.employerId} isDemo={isDemo} focusResidence={openResidence > 0} firstYearSuggested={model.firstYearSuggested} />
          </Tile>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────── Conguaglio ───────────────────────────────

function CongaglioTile({ model }: { model: Extract<FiscalYearModel, { status: 'ok' }> }) {
  const { estimate, causes, comparison } = model;
  if (!estimate) return null;
  const maxAbs = Math.max(...causes.map((c) => Math.abs(c.favour)), Math.abs(estimate.december), 1);
  const favourSaldo = -estimate.december;
  const sentences = describeSettlementAccount(model);
  const verifiedOn = model.params.verifiedOn.split('-').reverse().join('/');
  return (
    <Tile eyebrow="Conguaglio di dicembre" aside={<Stima />} className="w-full">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 text-[11.5px] text-muted-foreground max-md:hidden">
        <span />
        <span className="grid w-[260px] grid-cols-2">
          <span className="pr-2 text-right">a tuo favore</span>
          <span className="pl-2">da pagare</span>
        </span>
      </div>
      <ul className="m-0 list-none p-0" data-testid="settlement-causes">
        {causes.map((c) => (
          <CauseRow key={c.id} cause={c} maxAbs={maxAbs} />
        ))}
        <li className="flex min-h-[44px] items-center justify-between gap-3 border-t border-foreground py-2 text-[16px] font-semibold" data-testid="settlement-saldo">
          <span>Saldo di dicembre</span>
          <span className={cn('tabular-nums', favourSaldo > 0 && 'text-positive')}>
            <span className="border-b border-dashed border-muted-foreground">{formatFavour(favourSaldo)}</span>
          </span>
        </li>
      </ul>
      <p className="mb-2 mt-2 text-[12px] text-muted-foreground">Le righe sommano al saldo, che comprende l’IRPEF ordinaria di dicembre.</p>
      {sentences && (
        <div className="space-y-1 text-[13.5px]" data-testid="settlement-account">
          <p className="m-0">{sentences.account}</p>
          <p id={FISCAL_STRIP_SECTIONS.decemberNet} className="m-0 scroll-mt-24">{sentences.december}</p>
        </div>
      )}
      {comparison && (
        <p className="mt-2 rounded-xl border border-border px-3 py-2 text-[13px]" data-testid="settlement-comparison">
          Stima contro reale: avevo stimato {formatFavour(-comparison.estimate)}, a dicembre è stato {formatFavour(-comparison.actual)} (differenza {eur(Math.abs(comparison.difference))}).
        </p>
      )}
      <TileMethodNote summary={`Stima con i parametri IRPEF ${model.params.year}, verificati il ${verifiedOn}.`} subject="Il conguaglio di dicembre" className="mt-3">
        <span>
          L’IRPEF dovuta sull’anno è {eur(estimate.due.grossTax)} (IRPEF lorda) − {eur(estimate.due.employment)} (detrazione per lavoro dipendente) − {eur(estimate.due.further)} (ulteriore detrazione) = {eur(estimate.due.net)}.
        </span>
        <span>Dalla dovuta si toglie quanto hai già sostenuto fino all’ultimo cedolino, ulteriore detrazione pagata compresa. A dicembre si aggiunge l’IRPEF ordinaria del mese.</span>
      </TileMethodNote>
    </Tile>
  );
}

function CauseRow({ cause, maxAbs }: { cause: SettlementCause; maxAbs: number }) {
  const width = `${(Math.abs(cause.favour) / maxAbs) * 100}%`;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-border py-2">
      <div className="min-w-0">
        <p className="text-[13.5px]">{cause.label}</p>
        {cause.hint && <p className="text-[12px] text-muted-foreground">{cause.hint}</p>}
      </div>
      <div className="flex items-center gap-3">
        <span className={cn('whitespace-nowrap text-right text-[13.5px] font-semibold tabular-nums', cause.favour > 0 && 'text-positive')}>{formatFavour(cause.favour)}</span>
        <span className="grid h-3.5 w-[260px] grid-cols-2 max-md:hidden" aria-hidden="true">
          <span className="flex justify-end border-r border-foreground">
            {cause.favour > 0 && <span className="h-3.5 rounded-l bg-positive" style={{ width }} />}
          </span>
          <span>{cause.favour < 0 && <span className="block h-3.5 rounded-r bg-muted-foreground/60" style={{ width }} />}</span>
        </span>
      </div>
    </li>
  );
}

function Line({ label, value, estimated }: { label: string; value: string; estimated?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-b border-border py-1.5 last:border-b-0">
      <span>{label}</span>
      <span className={cn('whitespace-nowrap tabular-nums', estimated && 'border-b border-dashed border-muted-foreground')}>{value}</span>
    </div>
  );
}

// ─────────────────────────────── Reddito ───────────────────────────────

function RedditoBody({ model }: { model: Extract<FiscalYearModel, { status: 'ok' }> }) {
  const { projection } = model;
  const gap = describeIncomeGap(model);
  return (
    <div className="text-[13.5px]">
      <Line label="Reddito proiettato" value={eur(projection.R)} estimated />
      <p className="py-1.5 text-[12.5px] text-muted-foreground">
        Imponibile fino a {periodLabel(projection.lastPeriod)} {eur(projection.progressive)} + {projection.remaining} {projection.remaining === 1 ? 'mese' : 'mesi'} a {eur(projection.ordinary)} (media di {projection.window.map(monthShort).join(', ')}) + tredicesima netta {eur(projection.thirteenthNet)}.
      </p>
      {model.impliedNow !== null && <Line label="Reddito visto dal sistema paghe" value={`circa ${wholeEuro(Math.round(model.impliedNow / 100) * 100)}`} />}
      {gap && <p className="mt-2 text-[14px]" data-testid="income-gap">{gap}</p>}
    </div>
  );
}

// ─────────────────────────────── Implicito contro proiezione ───────────────────────────────

function ImpliedChart({ model }: { model: Extract<FiscalYearModel, { status: 'ok' }> }) {
  const pts = model.implied;
  const W = 800;
  const H = 240;
  const l = 48;
  const r = W - 56;
  const values = [...pts.flatMap((p) => [p.implied, p.projected]).filter((v): v is number => v !== null), ...model.thresholds];
  const lo = Math.floor((Math.min(...values) - 1000) / 1000) * 1000;
  const hi = Math.ceil((Math.max(...values) + 1000) / 1000) * 1000;
  const y = (v: number) => 10 + (H - 36) * ((hi - v) / (hi - lo || 1));
  const x = (i: number) => (pts.length === 1 ? (l + r) / 2 : l + ((r - l) * i) / (pts.length - 1));
  const line = (pick: (p: (typeof pts)[number]) => number | null) =>
    pts
      .map((p, i) => ({ v: pick(p), i }))
      .filter((q): q is { v: number; i: number } => q.v !== null)
      .map((q) => `${x(q.i)},${y(q.v)}`)
      .join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Reddito implicito nelle detrazioni di ogni mese, contro il reddito proiettato con i cedolini fino a quel mese">
        {model.thresholds.map((t) => (
          <g key={t}>
            <line x1={l} x2={r} y1={y(t)} y2={y(t)} stroke="var(--muted-foreground)" strokeDasharray="4 4" opacity={0.55} />
            <text x={r + 6} y={y(t) + 4} fontSize={11} fill="var(--muted-foreground)">
              {t / 1000}k
            </text>
          </g>
        ))}
        <polyline fill="none" stroke="var(--foreground)" strokeWidth={2.5} opacity={0.8} points={line((p) => p.implied)} />
        <polyline fill="none" stroke="var(--chart-1)" strokeWidth={2.5} points={line((p) => p.projected)} />
        {pts.map((p, i) => (
          <text key={p.period} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
            {monthShort(p.period)}
          </text>
        ))}
      </svg>
      <ul className="m-0 mt-1 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-3.5 rounded" style={{ background: 'var(--chart-1)' }} aria-hidden="true" />
          reddito proiettato coi cedolini fino a quel mese
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-3.5 rounded" style={{ background: 'var(--foreground)', opacity: 0.8 }} aria-hidden="true" />
          reddito implicito nelle detrazioni del mese
        </li>
        <li>linee tratteggiate: le soglie delle detrazioni</li>
      </ul>
      {pts.some((p) => p.implied !== null && !p.consistent) && (
        <p className="mt-1 text-[12px] text-muted-foreground">In alcuni mesi le due detrazioni non danno lo stesso reddito: il grafico usa quella dell’ulteriore detrazione.</p>
      )}
    </div>
  );
}

// ─────────────────────────────── Marginale ───────────────────────────────

function MarginalBody({ model, onAskResidence }: { model: Extract<FiscalYearModel, { status: 'ok' }>; onAskResidence(): void }) {
  const { kept, curve, jumps } = model;
  // § 16.4 R5 (D-BP34): the curve is the SLOPE; the jumps are points with their amount, never a peak of the line.
  const W = 380;
  const H = 168;
  const L = 30; // room for the vertical axis
  const T = 18; // room for the labels of the jumps above the line
  const B = 22; // room for the income ticks
  const R0 = curve[0]?.R ?? 20000;
  const R1 = curve[curve.length - 1]?.R ?? 50000;
  const hi = Math.min(100, Math.ceil(Math.max(...curve.map((c) => c.kept), kept.kept) / 10) * 10 + 10);
  const lo = Math.max(0, Math.floor(Math.min(...curve.map((c) => c.kept), kept.kept) / 10) * 10 - 10);
  const x = (R: number) => L + ((W - L - 8) * (R - R0)) / (R1 - R0 || 1);
  const y = (v: number) => T + (H - T - B) * ((hi - v) / (hi - lo || 1));
  const d = curve.map((c, i) => `${i === 0 ? 'M' : 'L'}${x(c.R).toFixed(1)},${y(c.kept).toFixed(1)}`).join(' ');
  const here = Math.min(Math.max(kept.R, R0), R1);
  const at = (R: number) => curve.reduce((best, c) => (Math.abs(c.R - R) < Math.abs(best.R - R) ? c : best), curve[0]);
  const yTicks = Array.from({ length: Math.floor((hi - lo) / 10) + 1 }, (_, i) => lo + i * 10);
  const contributionsLabel = kept.health > 0 ? 'Contributi (INPS e cassa sanitaria)' : 'Contributi';
  return (
    <div className="text-[13.5px]" data-testid="marginal">
      <p className="text-[26px] font-semibold tabular-nums">{eur(kept.kept)}</p>
      <p className="mb-1 text-[12.5px] text-muted-foreground">ti restano su 100 € lordi in più</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Quanto resta di 100 euro in più, per reddito da 20.000 a 50.000 euro, fra ${lo} e ${hi} euro${jumps.length ? `; salti: ${jumps.map(describeJump).join('; ')}` : ''}`}>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - 8} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth={1} />
            <text x={L - 5} y={y(v) + 4} textAnchor="end" fontSize={10.5} fill="var(--muted-foreground)" className="tabular-nums">
              {v}
            </text>
          </g>
        ))}
        <line x1={L} x2={L} y1={T} y2={H - B} stroke="var(--muted-foreground)" strokeWidth={1} />
        <text x={L - 5} y={10} textAnchor="end" fontSize={10.5} fill="var(--muted-foreground)">
          €
        </text>
        <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth={2.2} />
        {placeJumpLabels(
          jumps.map((j) => ({ j, cx: x(j.R), cy: y(at(j.R).kept) })),
          [{ cx: x(here), up: false }],
        ).map(({ j, cx, cy, up, level }) => {
          const anchor = cx < L + 24 ? 'start' : cx > W - 40 ? 'end' : 'middle';
          return (
            <g key={`${j.cause}-${j.R}`} data-testid="marginal-jump">
              <circle cx={cx} cy={cy} r={4} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.6} />
              <text x={anchor === 'start' ? cx - 3 : cx} y={up ? cy - 8 - 12 * level : cy + 15 + 12 * level} textAnchor={anchor} fontSize={10.5} fill="var(--foreground)" className="tabular-nums">
                {formatJump(j.kept)}
              </text>
            </g>
          );
        })}
        <circle cx={x(here)} cy={y(kept.kept)} r={5} fill="var(--foreground)" />
        <text x={x(here)} y={y(kept.kept) + 17} textAnchor="middle" fontSize={11} fill="var(--foreground)">
          oggi
        </text>
        {[20000, 30000, 40000, 50000].map((k) => (
          <text key={k} x={x(k)} y={H - 6} textAnchor={k === R0 ? 'start' : k === R1 ? 'end' : 'middle'} fontSize={11} fill="var(--muted-foreground)">
            {k / 1000}k
          </text>
        ))}
      </svg>
      <Line label={contributionsLabel} value={n2z(kept.contributions)} />
      <Line label="IRPEF lorda marginale" value={n2z(kept.irpefGross)} />
      <Line label="Detrazione art. 13 persa" value={n2z(kept.employmentLost)} />
      <Line label="Ulteriore detrazione persa" value={n2z(kept.furtherLost)} />
      {kept.surtaxes === null ? (
        <div className="flex items-center justify-between gap-3 py-1.5" data-testid="marginal-surtax-missing">
          <span>Addizionali</span>
          <button type="button" onClick={onAskResidence} className="text-right text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground">
            non calcolate: indica la residenza
          </button>
        </div>
      ) : (
        <Line label="Addizionali" value={n2z(kept.surtaxes)} />
      )}
      <div className="flex justify-between gap-3 border-t border-foreground py-1.5 font-semibold" data-testid="marginal-gone">
        <span>Vanno via</span>
        <span className="whitespace-nowrap tabular-nums">{n2z(goneOfHundred(kept))}</span>
      </div>
      <TileMethodNote summary="Su 100 € lordi in più, in euro: ciò che va via e ciò che ti resta." subject="La marginale" className="mt-3">
        <span>Contributi, IRPEF marginale, detrazioni che si riducono con il reddito e addizionali: la somma delle righe è ciò che va via, il resto è tuo.</span>
        {jumps.length > 0 && (
          <span data-testid="marginal-jumps">
            I punti sul grafico sono salti: superata la soglia, ti restano quei soldi in più o in meno una volta sola.
            {jumps.map((j) => (
              <span key={`${j.cause}-${j.R}`} className="mt-1 block">
                {capitalize(describeJump(j))}
              </span>
            ))}
          </span>
        )}
      </TileMethodNote>
    </div>
  );
}

/** 0,00 for a float residue (never «−0,00»). */
const n2z = (v: number) => n2(Math.abs(v) < 0.005 ? 0 : v);
const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Where each jump's label goes: above for a gain, below for a loss, flipped when it would overlap a label already on that
 * side (the tile is four columns wide at 1440, and 20.000 and 25.000 sit ≈ 60 units apart). When both sides are taken (the
 * Lazio's 28.000 and 30.000 sit ≈ 25 units apart) the label goes one line further out on its own side. «oggi» holds the
 * place under its point (`reserved`). Giro Mac 2026-12-10: −148,19 and −60 were drawn on top of each other.
 */
function placeJumpLabels<T extends { j: { kept: number }; cx: number; cy: number }>(items: T[], reserved: { cx: number; up: boolean }[] = []): (T & { up: boolean; level: number })[] {
  const MIN_GAP = 64;
  const taken: { cx: number; up: boolean; level: number }[] = reserved.map((r) => ({ ...r, level: 0 }));
  const free = (cx: number, up: boolean, level: number) => taken.every((t) => t.up !== up || t.level !== level || Math.abs(t.cx - cx) >= MIN_GAP);
  return items.map((it) => {
    const preferred = it.j.kept > 0;
    let up = preferred;
    let level = 0;
    if (!free(it.cx, up, 0)) {
      if (free(it.cx, !up, 0)) up = !up;
      else while (!free(it.cx, up, level)) level += 1;
    }
    taken.push({ cx: it.cx, up, level });
    return { ...it, up, level };
  });
}

// ─────────────────────────────── Addizionali ───────────────────────────────

function SurtaxBody({ model, year, onAskResidence }: { model: Extract<FiscalYearModel, { status: 'ok' }>; year: number; onAskResidence(): void }) {
  const s = model.surtaxes;
  if (s.status === 'noResidence') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 text-[13.5px]" data-testid="surtax-no-residence">
        <p className="m-0">Indica la residenza al 1° gennaio {year}: le rate delle addizionali dell’anno dopo si stimano con le aliquote del tuo comune e della tua regione.</p>
        <Button type="button" variant="outline" size="sm" onClick={onAskResidence}>
          Indica la residenza
        </Button>
      </div>
    );
  }
  const months = Array.from({ length: 12 }, (_, i) => `${year + 1}-${String(i + 1).padStart(2, '0')}`);
  const amountAt = (period: string) =>
    [...s.balanceInstallments, ...s.advanceInstallments].filter((r) => r.period === period).reduce((sum, r) => sum + Math.round(r.amount * 100), 0) / 100;
  return (
    <div className="text-[13.5px]" data-testid="surtax-plan">
      <div className="mb-3 flex flex-wrap gap-x-8 gap-y-2">
        <Fig label={`Regionale ${year}${model.residence ? ` · ${model.residence.region}` : ''}`} value={eur(s.regional)} />
        <Fig label={`Comunale ${year}${model.residence ? ` · ${model.residence.municipality}` : ''}`} value={eur(s.municipal)} />
        <Fig label={`Acconto comunale ${year + 1}`} value={eur(s.nextAdvance)} />
      </div>
      <ul className="m-0 grid list-none grid-cols-3 gap-1.5 p-0 sm:grid-cols-6 desktop:grid-cols-12">
        {months.map((p) => {
          const a = amountAt(p);
          return (
            <li key={p} className={cn('rounded-xl border border-border px-2 py-1.5 text-center', a === 0 && 'opacity-45')}>
              <span className="block text-[11.5px] text-muted-foreground">{monthShort(p)} {year + 1}</span>
              <span className="block font-semibold tabular-nums">{a === 0 ? '—' : <span className="border-b border-dashed border-muted-foreground">{n2(a)}</span>}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[12px] text-muted-foreground">
        Saldo in {s.balanceInstallments.length} rate da gennaio, acconto in {s.advanceInstallments.length} rate da marzo
        {s.advanceMunicipality ? ` (al comune di ${s.advanceMunicipality}, la tua residenza al 1° gennaio ${year + 1})` : ''}.
        {s.firstYear ? ` Primo anno di lavoro: nel ${year} non si trattengono addizionali né acconto, quelle del ${year} si pagano nel ${year + 1}.` : ''}
      </p>
      <SurtaxSourceLine residence={model.residence} />
    </div>
  );
}

/** Where the rates come from: a dataset row (its date and «presunto») or the user's own figures. */
function SurtaxSourceLine({ residence }: { residence: Extract<FiscalYearModel, { status: 'ok' }>['residence'] }) {
  if (!residence) return null;
  if (!residence.preset) return <p className="mt-1 text-[12px] text-muted-foreground">Aliquote scritte da te in Parametri.</p>;
  const p = residence.preset;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground" data-testid="surtax-source">
      <span>
        Aliquote aggiornate al {isoToItalian(p.updatedOn)}
        {p.fallbackFrom !== undefined ? `, quelle del ${p.fallbackFrom}` : ''}.
      </span>
      {p.presumed && (
        <span className="rounded-full border border-warning-border bg-warning px-2 py-0.5 text-[11.5px] text-warning-foreground" title="Il comune non ha ancora una delibera per l’anno: vale l’ultima.">
          presunto
        </span>
      )}
    </p>
  );
}

const Fig = ({ label, value }: { label: string; value: string }) => (
  <div>
    <p className="text-[12.5px] text-muted-foreground">{label}</p>
    <p className="text-[22px] font-semibold tabular-nums">
      <span className="border-b border-dashed border-muted-foreground">{value}</span>
    </p>
  </div>
);
