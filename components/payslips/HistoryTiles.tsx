'use client';

/**
 * The history tiles of the Cedolini tab (doc/buste-paga/README.md § 11.3): Cascata, Cumulati, Aliquote, Netto mese per
 * mese, Benefit, La RAL negli anni. Every figure comes from `lib/payslips/summary/history.ts`; here only the
 * drawing. Bars are plain SVG/CSS: the shapes are fixed and the page's weight is watched (perf budget).
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tile, TILE_FOOTER_ACTION_CLASS, type TileCollapse } from '@/components/ui/tile';
import { eur, periodLabel } from '@/lib/payslips/payslipNarrative';
import type { CascadeStep, Benefits, CumulativeView, NetMonth, OvertimeMonth, Rates, RalYear } from '@/lib/payslips/summary/history';
import { barValue, describeHealthEmployerFrom, monthName } from '@/lib/payslips/summary/history';
import { answerCascade, answerCumulative, answerNetByMonth } from '@/lib/payslips/summary/answers';

const nf = new Intl.NumberFormat('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (n: number) => nf.format(n);
const pct1 = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;
const short = (period: string) => monthName(period).slice(0, 3);

interface WithCollapse {
  collapse?: TileCollapse;
}

const Row = ({ label, value, sub }: { label: string; value: string; sub?: boolean }) => (
  <div className={cn('flex justify-between gap-3 border-b border-border py-1.5 text-[13.5px] last:border-b-0', sub && 'pl-3')}>
    <span className={sub ? 'text-muted-foreground' : undefined}>{label}</span>
    <span className="whitespace-nowrap tabular-nums">{value}</span>
  </div>
);

// ─────────────────────────────── Cascata ───────────────────────────────

export function CascadeTile({
  steps,
  periods,
  period,
  onPeriod,
  collapse,
}: WithCollapse & { steps: CascadeStep[]; periods: string[]; period: string; onPeriod(p: string): void }) {
  const i = periods.indexOf(period);
  const top = Math.max(...steps.map((s) => Math.abs(s.amount)), 1);
  const H = 190;
  const bot = H - 36;
  const sc = (v: number) => ((bot - 14) * Math.abs(v)) / top;
  const bw = 100 / steps.length;
  // The running level before each step: a total sets it, a deduction lowers it (computed once, no reassignment in render).
  const levels = steps.reduce<number[]>((acc, s, idx) => {
    const before = idx === 0 ? 0 : acc[idx - 1];
    acc.push(s.total ? s.amount : before + s.amount);
    return acc;
  }, []);
  const bars = steps.map((s, idx) => {
    const h = sc(s.amount);
    const before = idx === 0 ? 0 : levels[idx - 1];
    // A deduction hangs from the level before it; an addition (the Sell to Cover refund, D-BP30) sits on top of it.
    const y = s.total ? (s.amount >= 0 ? bot - h : bot) : bot - sc(Math.max(before, before + s.amount));
    return { ...s, x: idx * bw, y, h: Math.max(h, 2) };
  });
  return (
    <Tile
      eyebrow="Cascata del mese"
      aside={
        <span className="inline-flex items-center gap-1">
          <button type="button" aria-label="Mese precedente" disabled={i <= 0} onClick={() => onPeriod(periods[i - 1])} className="inline-flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-30 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[7.5rem] text-center">{periodLabel(period)}</span>
          <button type="button" aria-label="Mese successivo" disabled={i >= periods.length - 1} onClick={() => onPeriod(periods[i + 1])} className="inline-flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-30 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </span>
      }
      asideWhenClosed={answerCascade(steps, period) ?? periodLabel(period)}
      collapse={collapse}
    >
      <div className="relative hidden h-[190px] w-full sm:block" data-testid="cascata-bars">
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
          {bars.map((b) => (
            <rect key={b.id} x={b.x + 1.5} y={b.y} width={bw - 3} height={b.h} rx={1} fill={b.total ? (b.id === 'net' ? 'var(--flow-in)' : 'var(--foreground)') : 'var(--muted-foreground)'} opacity={b.total ? 1 : 0.55} />
          ))}
        </svg>
        {/* D-BP38: the value on top of each bar, in whole euros (the rows below carry the cents); decoration, the rows are the text. */}
        {bars.map((b) => (
          <span
            key={b.id}
            data-testid={`cascata-valore-${b.id}`}
            aria-hidden="true"
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-full pb-0.5 text-[10px] tabular-nums text-muted-foreground"
            style={{ left: `${b.x + bw / 2}%`, top: `${(b.y / H) * 100}%` }}
          >
            {barValue(b.amount, b.total)}
          </span>
        ))}
      </div>
      <div className="mt-1">
        {steps.map((s) => (
          <Row key={s.id} label={s.label} value={!s.total && s.amount > 0 ? `+${n2(s.amount)}` : n2(s.amount)} />
        ))}
      </div>
    </Tile>
  );
}

// ─────────────────────────────── Cumulati ───────────────────────────────

export function CumulativeTile({
  year,
  yearView,
  alwaysView,
  overtime = [],
  collapse,
}: WithCollapse & { year: number; yearView: CumulativeView | null; alwaysView: CumulativeView | null; overtime?: OvertimeMonth[] }) {
  const [scope, setScope] = useState<'year' | 'always'>('year');
  const view = scope === 'year' ? yearView : alwaysView;
  if (!view) return null;
  const c = view.current;
  const p = view.previous;
  const delta = (cur: number, prev?: number) => (p && prev !== undefined ? ` · ${n2(prev)} nel ${year - 1}` : '');
  return (
    <Tile
      eyebrow="Cumulati"
      aside={
        <SegmentedPill size="sm"
          options={[
            { value: 'year', label: `Quest’anno` },
            { value: 'always', label: 'Da sempre' },
          ]}
          value={scope}
          onChange={setScope}
          layoutId="payslips-cumulative"
          ariaLabel="Periodo dei cumulati"
          semantics="radio"
        />
      }
      asideWhenClosed={answerCumulative(c.collected)}
      collapse={collapse}
    >
      <p className="mb-1 text-[12.5px] text-muted-foreground">
        {scope === 'year' ? `Da ${periodLabel(view.from)}${p ? ', con il confronto alla stessa data dell’anno prima' : ''}` : `Da ${periodLabel(view.from)}: tutti i cedolini e tutti i datori`}
      </p>
      <Row label="Netto incassato" value={`${n2(c.collected)}${delta(c.collected, p?.collected)}`} />
      <Row label="IRPEF pagata, piano compreso" value={`${n2(c.irpef)}${delta(c.irpef, p?.irpef)}`} />
      <Row label="Contributi INPS versati da te" value={`${n2(c.inps)}${delta(c.inps, p?.inps)}`} />
      <Row label="Addizionali" value={`${n2(c.surtaxes)}${delta(c.surtaxes, p?.surtaxes)}`} />
      {scope === 'year' ? (
        <div className="flex items-baseline justify-between gap-3 border-b border-border py-1.5 text-[13.5px] last:border-b-0">
          <span>Straordinari</span>
          <span className="flex items-baseline gap-2 whitespace-nowrap tabular-nums">
            {c.overtimePaid > 0 || c.overtimeBankHours > 0 ? (
              <>
                {`${c.overtimePaid > 0 ? `${n2(c.overtimePaid)} pagati` : ''}${c.overtimePaid > 0 && c.overtimeBankHours > 0 ? ' · ' : ''}${c.overtimeBankHours > 0 ? `${c.overtimeBankHours} ore in banca` : ''}`}
                <OvertimeByMonth months={overtime} />
              </>
            ) : (
              'nessuno'
            )}
          </span>
        </div>
      ) : (
        <>
          <Row label="TFR maturato" value={n2(c.tfr.accrued)} />
          <Row label="al fondo pensione" value={n2(c.tfr.toFund)} sub />
          <Row label="in azienda o Tesoreria INPS" value={n2(c.tfr.toTreasury)} sub />
        </>
      )}
      {scope === 'always' && <p className="mt-2 text-[12px] text-muted-foreground">Il TFR è quello stampato sul cedolino, senza rivalutazione.</p>}
    </Tile>
  );
}

// ─────────────────────────────── Aliquote ───────────────────────────────

export function RatesTile({ rates, collapse }: WithCollapse & { rates: Rates }) {
  return (
    <Tile eyebrow="Aliquote" aside="su 100 € di lordo" asideWhenClosed={rates.netOverGross === null ? undefined : `${pct1(rates.netOverGross)} netto`} collapse={collapse}>
      <div className="mt-1 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[12.5px] text-muted-foreground">
            Media effettiva <span className="rounded border border-dashed border-muted-foreground px-1 text-[11px]">stima</span>
          </p>
          <p className="text-[24px] font-semibold tabular-nums">{pct1(rates.average)}</p>
        </div>
        <div>
          <p className="text-[12.5px] text-muted-foreground">Su 100 € in più ti restano</p>
          <p className="text-[24px] font-semibold tabular-nums">{eur(rates.kept)}</p>
        </div>
      </div>
      <div className="relative my-3 h-4 rounded-md bg-muted" role="img" aria-label={`In media ne perdi ${n2(rates.average)} su 100; sui prossimi 100 ne perdi ${n2(rates.marginal)}`}>
        <div className="absolute inset-y-0 left-0 rounded-l-md bg-foreground/75" style={{ width: `${Math.min(100, rates.average)}%` }} />
        <div className="absolute -inset-y-1 border-l-2 border-dashed border-primary" style={{ left: `${Math.min(100, rates.marginal)}%` }} />
      </div>
      <p className="text-[12px] text-muted-foreground">
        Pieno: la media (INPS, IRPEF dovuta e addizionali sul lordo dell’anno, {eur(rates.grossYear)} con la tredicesima
        {rates.planTaxable > 0 ? ` e ${eur(rates.planTaxable)} di piano azionario imponibile` : ''}). Tratteggio: la marginale, sui prossimi 100 €.
      </p>
      {rates.netOverGross !== null && <Row label="Netto su lordo dello stipendio, da inizio anno" value={pct1(rates.netOverGross)} />}
    </Tile>
  );
}

// ─────────────────────────────── Netto mese per mese ───────────────────────────────

export function NetByMonthTile({ months, collapse }: WithCollapse & { months: NetMonth[] }) {
  const [mode, setMode] = useState<'collected' | 'ordinary'>('collected');
  if (months.length === 0) return null;
  const values = months.map((m) => (mode === 'ordinary' ? m.ordinary : m.collected));
  const hi = Math.max(...values, 0);
  const lo = Math.min(...values, 0);
  const range = hi - lo || 1;
  const H = 130;
  const zero = (hi / range) * (H - 20) + 4;
  const bw = 100 / months.length;
  return (
    <Tile
      eyebrow="Netto mese per mese"
      aside={
        <SegmentedPill size="sm"
          options={[
            { value: 'collected', label: 'Incassato' },
            { value: 'ordinary', label: 'Ordinario' },
          ]}
          value={mode}
          onChange={setMode}
          layoutId="payslips-net-mode"
          ariaLabel="Netto incassato o ordinario"
          semantics="radio"
        />
      }
      asideWhenClosed={answerNetByMonth(months)}
      collapse={collapse}
    >
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="h-[130px] w-full" role="img" aria-label="Netto di ogni mese">
        {values.map((v, i) => {
          const h = (Math.abs(v) / range) * (H - 20);
          return <rect key={months[i].period} x={i * bw + 1} y={v >= 0 ? zero - h : zero} width={bw - 2} height={Math.max(h, 0.5)} rx={0.8} fill={v < 0 ? 'var(--muted-foreground)' : 'var(--flow-in)'} opacity={v < 0 ? 0.5 : 1} />;
        })}
      </svg>
      <ul className="mt-1 grid list-none gap-x-2 p-0 text-[11px] text-muted-foreground" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
        {months.map((m, i) => (
          <li key={m.period} className="text-center">
            <span className="block">{short(m.period)}</span>
            <span className="block tabular-nums text-foreground">{Math.round(values[i])}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-muted-foreground">
        {mode === 'ordinary'
          ? 'Ordinario: senza tredicesima, premi, piano azionario e conguagli: il netto che il mese avrebbe avuto.'
          : 'Incassato: quello che è arrivato sul conto, anche sotto zero quando le trattenute hanno superato le competenze.'}
      </p>
    </Tile>
  );
}

// ─────────────────────────────── Benefit ───────────────────────────────

export function BenefitsTile({ benefits, collapse }: WithCollapse & { benefits: Benefits }) {
  const healthFrom = describeHealthEmployerFrom(benefits.healthEmployerFrom);
  const healthNote = [
    healthFrom,
    benefits.healthEmployeePercent !== null ? `tua quota ${benefits.healthEmployeePercent.toFixed(2).replace('.', ',')}% della retribuzione` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const dec = benefits.withDecember;
  return (
    <Tile eyebrow="Benefit dell’azienda" asideWhenClosed={eur(benefits.total)} collapse={collapse}>
      <Row label="Fondo pensione (azienda)" value={n2(benefits.pensionEmployer)} />
      <Row label="Fondo sanitario integrativo – quota azienda" value={n2(benefits.healthEmployer)} />
      {healthNote && <p className="-mt-0.5 pb-1 pl-3 text-[12px] text-muted-foreground">{healthNote}</p>}
      <Row label={`Buoni pasto${benefits.mealDetail ? `, ${benefits.mealDetail}` : ''}`} value={n2(benefits.mealVouchers)} />
      {benefits.policyPremiums !== 0 && <Row label="Premi polizza" value={n2(benefits.policyPremiums)} />}
      {benefits.tfr !== 0 && <Row label="TFR maturato · stipendio differito" value={n2(benefits.tfr)} />}
      {benefits.planNet !== 0 && <Row label="Piano azionario, al netto delle imposte" value={n2(benefits.planNet)} />}
      <div className="mt-1 flex justify-between gap-3 border-t border-border pt-2 text-[13.5px]">
        <span>Benefit</span>
        <span className="tabular-nums">{n2(benefits.total)}</span>
      </div>
      <Row label="Netto dello stipendio" value={n2(benefits.salaryNet)} />
      <div className="mt-1 flex justify-between gap-3 border-t border-border pt-2 text-[14px] font-semibold">
        <span>Retribuzione totale</span>
        <span className="tabular-nums">{n2(benefits.totalCompensation)}</span>
      </div>
      <p className="mt-1 text-[12px] text-muted-foreground">Netto dello stipendio più i benefit.</p>
      {dec && (
        <p className="mt-1 text-[12px] text-muted-foreground">
          Con dicembre (stima), tredicesima compresa: benefit {eur(dec.total)}, retribuzione totale {eur(dec.totalCompensation)}.
        </p>
      )}
    </Tile>
  );
}

// ─────────────────────────────── Straordinari (a row of Cumulati, D-BU6) ───────────────────────────────

/** «per mese» on the Straordinari row of Cumulati: a popover with the hours and amounts of each month of the year. */
function OvertimeByMonth({ months }: { months: OvertimeMonth[] }) {
  if (months.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger className={cn(TILE_FOOTER_ACTION_CLASS, 'rounded-sm text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')} aria-label="Straordinari per mese">
        per mese
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] text-[13px] leading-[1.5]">
        <span className="block font-semibold text-foreground">Straordinari, mese per mese</span>
        <div className="mt-1.5">
          {months.map((m) => (
            <Row
              key={m.period}
              label={monthName(m.period)}
              value={[
                m.paidHours || m.paidAmount ? `${m.paidHours ? `${m.paidHours} ore ` : ''}pagate ${n2(m.paidAmount)}` : '',
                m.bankHours || m.bankAmount ? `${m.bankHours} ore in banca${m.bankAmount ? ` (${n2(m.bankAmount)})` : ''}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ─────────────────────────────── La RAL negli anni ───────────────────────────────

export function RalTile({ years, collapse }: WithCollapse & { years: RalYear[] }) {
  const max = Math.max(...years.map((y) => y.ral), 1);
  const last = years[years.length - 1];
  return (
    <Tile eyebrow="La RAL negli anni" aside="stipendio mensile × mensilità" asideWhenClosed={last.nominalGrowth === null ? undefined : `${last.nominalGrowth >= 0 ? '+' : ''}${pct1(last.nominalGrowth)}`} collapse={collapse}>
      <ul className="m-0 list-none space-y-2 p-0">
        {years.map((y) => (
          <li key={y.year}>
            <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
              <span>{y.year}</span>
              <span className="tabular-nums">
                {eur(y.ral)}
                <span className="ml-2 text-[12px] text-muted-foreground">
                  {y.nominalGrowth === null ? '' : `${y.nominalGrowth >= 0 ? '+' : ''}${pct1(y.nominalGrowth)} nominale`}
                  {y.realGrowth !== null ? ` · ${y.realGrowth >= 0 ? '+' : ''}${pct1(y.realGrowth)} reale` : ''}
                </span>
              </span>
            </div>
            <div className="mt-1 h-2 rounded bg-muted">
              <div className="h-2 rounded bg-foreground/70" style={{ width: `${(y.ral / max) * 100}%` }} />
            </div>
            {y.missingInflation !== null && <p className="mt-0.5 text-[11.5px] text-muted-foreground">Inflazione {y.missingInflation} non ancora pubblicata.</p>}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-muted-foreground">
        RAL = lo stipendio mensile dell’ultimo cedolino dell’anno × {last.payments} mensilità. Crescita reale con l’inflazione HICP dell’Italia.
      </p>
    </Tile>
  );
}
