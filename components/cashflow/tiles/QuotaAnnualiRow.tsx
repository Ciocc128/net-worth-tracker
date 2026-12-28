'use client';

/**
 * The quota of the annual budgets (CF6b, doc/cashflow-revisione/README.md § 5.5.1; D-CF26–D-CF32): the twelve
 * containers under the year's mosaic from `tablet:` (`QuotaAnnualiRow`), one row at the head of «Budget
 * dell'anno» below it (`QuotaAnnualiPhoneRow`). Past the quota is a mild warning, never red and never the ceiling's
 * amber (`--chart-3`). Every figure is `annualQuota.ts`'s, every word `cashflowNarrative.ts`'s; this file draws.
 */

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NarrativeSegments } from '@/components/ui/narrative-text';
import { useElementWidth } from '@/lib/hooks/useElementWidth';
import { useRovingFocus } from '@/lib/hooks/useRovingFocus';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/constants/months';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { QUOTA_GROWTH_CAP, type AnnualQuota } from '@/lib/utils/annualQuota';
import {
  describeAnnualQuota,
  describeQuotaBubble,
  describeQuotaHead,
} from '@/lib/utils/cashflowNarrative';

const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);

const SPENT = 'color-mix(in oklab, var(--flow-out) 62%, var(--card))';
const HATCH =
  'repeating-linear-gradient(-45deg, color-mix(in oklab, var(--flow-out) 62%, var(--card)) 0 2.5px, color-mix(in oklab, var(--flow-out) 16%, var(--card)) 2.5px 6px)';
const DOTS = {
  backgroundColor: 'color-mix(in oklab, var(--flow-out) 12%, var(--card))',
  backgroundImage: 'radial-gradient(circle, color-mix(in oklab, var(--flow-out) 62%, var(--card)) 1.3px, transparent 1.6px)',
  backgroundSize: '7px 7px',
} as const;
const PAST = 'color-mix(in oklab, var(--chart-5) 38%, var(--card))';
const DASH = 'var(--chart-5)';
const BOX = 43;
const GAP = 4;
const BUBBLE_W = 264;

function QuotaSentence({ quota, className }: { quota: AnnualQuota; className?: string }) {
  const { lead, advice } = describeAnnualQuota(quota);
  return (
    <p className={cn('text-foreground text-[13px] leading-[1.5]', className)}>
      <NarrativeSegments segments={lead} figureClassName="font-normal" />
      {advice && (
        <>
          {advice.before}
          <span className="text-warning-foreground font-mono tabular-nums">{advice.figure}</span>
          {advice.after}
        </>
      )}
    </p>
  );
}

function Swatch({ style }: { style: React.CSSProperties }) {
  return <span className="h-2.5 w-2.5 rounded-[3px]" style={style} />;
}

export interface QuotaAnnualiRowProps {
  quota: AnnualQuota;
  /** The chosen month is the running one: the pace says «a oggi». */
  chosenIsToday: boolean;
}

/** From `tablet:`: the twelve containers, each worth the quota, with the bubble of a month. */
export function QuotaAnnualiRow({ quota, chosenIsToday }: QuotaAnnualiRowProps) {
  const [ref, width] = useElementWidth();
  const [shown, setShown] = useState<number | null>(null);
  const roving = useRovingFocus(12, 'horizontal');
  const name = MONTH_NAMES[quota.chosen - 1].toLowerCase();
  const scale = BOX / quota.quota;
  const w = width ?? 0;
  const cellW = w > 0 ? (w - 11 * GAP) / 12 : 0;

  const bubble = shown !== null ? describeQuotaBubble(quota, shown, chosenIsToday) : null;
  const bubbleLeft =
    shown !== null && w > 0
      ? Math.min(Math.max(0, (shown - 1) * (cellW + GAP) + cellW / 2 - BUBBLE_W / 2), Math.max(0, w - BUBBLE_W))
      : 0;

  return (
    <div className="mt-5" data-quota-row>
      <div className="text-muted-foreground flex items-baseline justify-between text-[11px] font-medium">
        <span>Quota di ogni mese</span>
        <span className="font-mono tabular-nums">{describeQuotaHead(quota)}</span>
      </div>
      <div ref={ref} className="relative mt-2" {...roving.containerProps}>
        <div className="flex" style={{ gap: GAP, height: BOX * QUOTA_GROWTH_CAP }}>
          {quota.months.map((month) => {
            // The running year's view lights no month (D-CF40): today's month is drawn as a past one.
            const m = quota.lit || month.position !== 'chosen' ? month : { ...month, position: 'before' as const };
            const used = m.used;
            const inBox = Math.min(used, quota.quota);
            const cap = quota.quota * QUOTA_GROWTH_CAP;
            const extra = Math.max(0, Math.min(used, cap) - quota.quota);
            const clipped = used > cap;
            const after = m.position === 'after';
            const blue = m.position === 'chosen' ? Math.min(m.spent, inBox) : 0;
            const dots = m.position === 'chosen' ? Math.min(m.setAside, inBox - blue) : 0;
            const hatch = m.position === 'chosen' ? inBox - blue - dots : 0;
            const rovingProps = (month: number) => {
              const base = roving.itemProps(month - 1);
              return {
                ...base,
                onFocus: () => {
                  base.onFocus();
                  setShown(month);
                },
              };
            };
            const label = `${MONTH_NAMES[m.month - 1]}: ${euro(used)} su una quota di ${euro(quota.quota)}`;
            return (
              <button
                key={m.month}
                type="button"
                aria-label={label}
                data-quota-month={m.month}
                data-quota-position={m.position}
                onMouseEnter={() => setShown(m.month)}
                onMouseLeave={() => setShown((s) => (s === m.month ? null : s))}
                onBlur={() => setShown((s) => (s === m.month ? null : s))}
                onClick={() => setShown((s) => (s === m.month ? null : m.month))}
                className="focus-visible:ring-ring relative flex-1 rounded-[7px] focus-visible:ring-2 focus-visible:outline-none"
                {...rovingProps(m.month)}
              >
                {/* The box worth the quota: dashed frame, the fill from the bottom. */}
                <span
                  className="absolute inset-x-0 bottom-0 overflow-hidden rounded-[7px]"
                  style={{
                    height: BOX,
                    border: `1.5px dashed ${DASH}`,
                    opacity: after ? 0.4 : 1,
                  }}
                >
                  {!after && m.position === 'before' && (
                    <span
                      className="absolute inset-x-0 bottom-0"
                      style={{ height: inBox * scale, background: PAST }}
                    />
                  )}
                  {m.position === 'chosen' && (
                    <>
                      <span
                        className="absolute inset-x-0 bottom-0"
                        style={{ height: blue * scale, background: SPENT }}
                      />
                      {hatch > 0 && (
                        <span
                          className="absolute inset-x-0"
                          style={{ bottom: blue * scale, height: hatch * scale, backgroundImage: HATCH }}
                        />
                      )}
                      {dots > 0 && (
                        <span className="absolute inset-x-0" style={{ bottom: (blue + hatch) * scale, height: dots * scale, ...DOTS }} />
                      )}
                    </>
                  )}
                </span>
                {extra > 0 && (
                  <span
                    className="bg-warning border-warning-border absolute inset-x-0 rounded-t-[7px] border border-b-0"
                    style={{ bottom: BOX, height: extra * scale }}
                    data-quota-over
                  />
                )}
                {clipped && (
                  <span
                    className="text-warning-foreground absolute inset-x-0 text-center text-[11px] leading-none font-medium"
                    style={{ bottom: BOX + cap * scale - BOX + 2 }}
                    aria-hidden="true"
                  >
                    ↑
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex" style={{ gap: GAP }} aria-hidden="true">
          {quota.months.map((m) => (
            <span
              key={m.month}
              className={cn(
                'flex-1 text-center text-[10.5px]',
                quota.lit && m.position === 'chosen' ? 'text-foreground font-semibold' : 'text-muted-foreground',
              )}
            >
              {MONTH_NAMES_SHORT[m.month - 1].toLowerCase()}
            </span>
          ))}
        </div>

        {bubble && (
          <div
            role="status"
            className="bg-popover text-popover-foreground border-border pointer-events-none absolute z-20 rounded-xl border p-3 text-[12px] shadow-md"
            style={{ left: bubbleLeft, width: BUBBLE_W, bottom: BOX * QUOTA_GROWTH_CAP + 28 }}
          >
            <p className="font-medium">{bubble.title}</p>
            <dl className="mt-1.5 space-y-0.5">
              {bubble.rows.map((r) => (
                <div key={r.label} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd
                    className={cn(
                      'font-mono tabular-nums',
                      r.tone === 'warning' && 'text-warning-foreground',
                    )}
                  >
                    {r.value}
                  </dd>
                </div>
              ))}
            </dl>
            {bubble.parts && (
              <ul className="border-border mt-2 space-y-0.5 border-t pt-2">
                {bubble.parts.map((p) => (
                  <li key={p.label} className="flex justify-between gap-3">
                    <span>{p.label}</span>
                    <span className="font-mono tabular-nums">{euro(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            {bubble.pace && <p className="border-border mt-2 border-t pt-2">{bubble.pace}</p>}
          </div>
        )}
      </div>

      <div
        className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]"
        aria-hidden="true"
      >
        {quota.lit && (
          <span className="inline-flex items-center gap-1.5">
            <Swatch style={{ background: SPENT }} />
            {name}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <Swatch style={{ background: PAST }} />
          mesi passati
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Swatch
            style={{ background: 'var(--warning)', boxShadow: 'inset 0 0 0 1px var(--warning-border)' }}
          />
          sopra la quota
        </span>
      </div>
      <QuotaSentence quota={quota} className="mt-2" />
    </div>
  );
}

/** Below `tablet:` (D-CF32): «Quota di dicembre», its bar, and on a tap the month's categories and the pace. */
export function QuotaAnnualiPhoneRow({ quota }: { quota: AnnualQuota }) {
  const [open, setOpen] = useState(false);
  const chosen = quota.months[quota.chosen - 1];
  // The running year's view (D-CF40) has no month: the row is the year's pace, from January to today's month.
  const used = quota.lit ? chosen.used : quota.sinceJanuary;
  const of = quota.lit ? quota.quota : quota.expected;
  const overBy = quota.lit ? quota.overQuota : quota.overPace;
  const left = quota.lit ? quota.left : Math.max(0, quota.expected - quota.sinceJanuary);
  const max = Math.max(used, of, 1);
  const blue = (Math.min(used, of) / max) * 100;
  const over = used > of ? ((used - of) / max) * 100 : 0;
  const name = MONTH_NAMES[quota.chosen - 1];
  const parts = quota.lit ? chosen.parts : yearParts(quota);
  return (
    <div className="bg-muted/70 mb-2 rounded-2xl px-3" data-quota-phone>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="focus-visible:ring-ring block w-full py-3 text-left focus-visible:ring-2 focus-visible:outline-none"
      >
        <span className="flex items-baseline justify-between text-[13px]">
          <span className="font-medium">{quota.lit ? `Quota di ${name.toLowerCase()}` : 'Passo dell\'anno'}</span>
          <span className="flex items-center gap-2 font-mono tabular-nums">
            <span>
              {euro(used).replace(/\s*€$/, '')}
              <span className="text-muted-foreground"> di {euro(of)}</span>
            </span>
            <ChevronDown
              className={cn('text-muted-foreground h-4 w-4 transition-transform', open && 'rotate-180')}
              aria-hidden="true"
            />
          </span>
        </span>
        <span
          className="mt-1.5 flex h-2.5 overflow-hidden rounded-full"
          style={{ border: `1.5px dashed ${DASH}` }}
        >
          <span style={{ width: `${blue}%`, background: SPENT }} />
          {over > 0 && (
            <>
              <span className="w-0.5" style={{ background: 'var(--card)' }} />
              <span
                className="bg-warning border-warning-border border-y border-r"
                style={{ width: `${over}%` }}
              />
            </>
          )}
        </span>
        <span className="text-muted-foreground mt-1 flex justify-between text-[11px]">
          <span>
            {quota.categories} {quota.categories === 1 ? 'categoria annuale' : 'categorie annuali'}
          </span>
          {overBy > 0.5 ? (
            <span className="text-warning-foreground">
              {quota.lit ? 'sopra la quota di' : 'oltre il passo di'}{' '}
              <span className="font-mono tabular-nums">{euro(overBy)}</span>
            </span>
          ) : (
            <span>
              restano{' '}
              <span className="text-foreground font-mono tabular-nums">{euro(left)}</span>
            </span>
          )}
        </span>
        {quota.lit && quota.overQuota > 0.5 && (
          <span className="text-muted-foreground mt-1 block text-[11px]">
            È una media: un mese di picco ci sta.
          </span>
        )}
      </button>
      {open && (
        <div className="border-border border-t pt-2 pb-3">
          {parts.length > 0 && (
            <ul className="mb-2 space-y-1 text-[13px]">
              {parts.map((p) => (
                <li key={p.label} className="flex justify-between">
                  <span>{p.label}</span>
                  <span className="font-mono tabular-nums">{euro(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <QuotaSentence quota={quota} />
        </div>
      )}
    </div>
  );
}

/** What filled the year from January to the chosen month, largest first (the phone row of the year's view). */
function yearParts(quota: AnnualQuota): { label: string; amount: number }[] {
  const sums = new Map<string, number>();
  for (const m of quota.months.slice(0, quota.chosen)) for (const p of m.parts) sums.set(p.label, (sums.get(p.label) ?? 0) + p.amount);
  return [...sums.entries()].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'it'));
}
