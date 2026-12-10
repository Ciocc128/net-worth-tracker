'use client';

/**
 * The Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP17): the verdict, the three cells, the notices, the Esploso (THE
 * tile) and, in the order of D-BP17, Dove va il lordo, Cascata, Cumulati, Aliquote, Netto mese per mese, Benefit, Straordinari
 * and La RAL negli anni. Below `desktop:` the Esploso is the open tile and the others closed rows with their answer.
 * Everything is derived from the saved payslips (D-BP9); the page reads Firestore, and the HICP document, nothing else (RNF-02).
 */
import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useHicpItaly, usePayslips, usePayslipSettings } from '@/lib/hooks/usePayslips';
import { buildExplodedYear, payslipYears, type ExplodedRow } from '@/lib/payslips/summary/exploded';
import { netShareOf } from '@/lib/payslips/summary/netShare';
import { buildCedoliniStrip, buildCedoliniVerdict, buildPayslipNotices } from '@/lib/payslips/summary/cedoliniNarrative';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import { ErrorNotice } from '@/components/ui/error-notice';
import { PageVerdict } from '@/components/ui/page-verdict';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { PageRest } from '@/components/ui/page-rest';
import { TILE_CELL_CLASS, TILE_ROW_CELL_CLASS, Tile } from '@/components/ui/tile';
import { useMobileSections, type SectionSpec } from '@/lib/hooks/useMobileSections';
import { cn } from '@/lib/utils';
import { REST_CELL_CLASS } from '@/lib/utils/tabletComposition';
import { buildFiscalYear } from '@/lib/payslips/summary/fiscalYear';
import { buildGrossFlow, type December } from '@/lib/payslips/summary/grossFlow';
import { buildDecemberView } from '@/lib/payslips/summary/decemberRow';
import { buildBenefits, buildCascade, buildCumulative, buildNetByMonth, buildOvertime, buildRalByYear, buildRates } from '@/lib/payslips/summary/history';
import { eur } from '@/lib/payslips/payslipNarrative';
import { BenefitsTile, CascadeTile, CumulativeTile, NetByMonthTile, OvertimeTile, RalTile, RatesTile } from './HistoryTiles';
import { GrossFlowTile } from './GrossFlowTile';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ExplodedTable } from './ExplodedTable';
import { PayslipDetailDialog } from './PayslipDetailDialog';

const SKELETON_CELLS = [{ span: 12, lines: 10 }];
const GRID = 'grid grid-cols-1 gap-3 desktop:grid-cols-12';

const SECTIONS: readonly SectionSpec[] = [
  { id: 'bustepaga-lordo', eyebrow: 'Dove va il lordo' },
  { id: 'bustepaga-cascata', eyebrow: 'Cascata del mese' },
  { id: 'bustepaga-cumulati', eyebrow: 'Cumulati' },
  { id: 'bustepaga-aliquote', eyebrow: 'Aliquote' },
  { id: 'bustepaga-netto', eyebrow: 'Netto mese per mese' },
  { id: 'bustepaga-benefit', eyebrow: 'Benefit dell’azienda' },
  { id: 'bustepaga-straordinari', eyebrow: 'Straordinari' },
  { id: 'bustepaga-ral', eyebrow: 'La RAL negli anni' },
];

export function PayslipsCedolini() {
  const { user } = useAuth();
  const isDemo = useDemoMode();
  const uid = user?.uid;
  const { data: payslips = [], isLoading, isError, refetch } = usePayslips(uid);
  const { data: settings } = usePayslipSettings(uid);
  const sections = useMobileSections({ route: 'buste-paga', tab: 'cedolini', sections: SECTIONS });
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const [pickedPeriod, setPickedPeriod] = useState<string | null>(null);
  const [flowMode, setFlowMode] = useState<'ytd' | 'withDecember'>('ytd');
  // The window keeps its payslips while it closes: the period is released once it has left (`onExitComplete`).
  const [detail, setDetail] = useState<{ period: string; open: boolean } | null>(null);

  const years = useMemo(() => payslipYears(payslips), [payslips]);
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : years[0];
  const { rows, totals } = useMemo(
    () => (year === undefined ? { rows: [], totals: buildExplodedYear([], 0).totals } : buildExplodedYear(payslips, year)),
    [payslips, year],
  );
  const verdict = useMemo(() => buildCedoliniVerdict(rows, totals), [rows, totals]);
  const yearPayslips = useMemo(() => payslips.filter((p) => year !== undefined && p.period.startsWith(`${year}-`)), [payslips, year]);
  const strip = useMemo(() => buildCedoliniStrip(rows, totals, netShareOf(yearPayslips)), [rows, totals, yearPayslips]);
  const notices = useMemo(() => buildPayslipNotices(payslips.filter((p) => year === undefined || p.period.startsWith(`${year}-`)), settings?.expectedLines), [payslips, year, settings?.expectedLines]);

  const fiscal = useMemo(() => (year === undefined ? ({ status: 'empty' } as const) : buildFiscalYear(payslips, year, settings ?? undefined)), [payslips, year, settings]);
  const december: December | undefined = useMemo(() => {
    if (fiscal.status !== 'ok' || !fiscal.estimate || year === undefined) return undefined;
    const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`)).sort((a, b) => a.period.localeCompare(b.period) || a.sequence - b.sequence);
    const last = inYear[inYear.length - 1];
    return last ? { last, estimate: fiscal.estimate, inpsRate: fiscal.projection.inpsRate, monthlySalary: fiscal.projection.monthlySalary } : undefined;
  }, [fiscal, payslips, year]);
  const decemberView = useMemo(() => (december ? buildDecemberView(totals, december) : undefined), [december, totals]);
  const flow = useMemo(() => (year === undefined ? null : buildGrossFlow(payslips, year, flowMode === 'withDecember' ? december : undefined)), [payslips, year, flowMode, december]);
  const periods = useMemo(() => rows.map((r) => r.period), [rows]);
  const period = pickedPeriod && periods.includes(pickedPeriod) ? pickedPeriod : periods[periods.length - 1];
  const cascade = useMemo(() => (period ? buildCascade(payslips, period) : []), [payslips, period]);
  const yearView = useMemo(() => (year === undefined ? null : buildCumulative(payslips, year, 'year')), [payslips, year]);
  const alwaysView = useMemo(() => (year === undefined ? null : buildCumulative(payslips, year, 'always')), [payslips, year]);
  const rates = useMemo(() => (year === undefined ? null : buildRates(payslips, year, fiscal)), [payslips, year, fiscal]);
  const netMonths = useMemo(() => (year === undefined ? [] : buildNetByMonth(payslips, year)), [payslips, year]);
  const benefits = useMemo(() => (year === undefined ? null : buildBenefits(payslips, year, december)), [payslips, year, december]);
  const overtime = useMemo(() => (year === undefined ? [] : buildOvertime(payslips, year)), [payslips, year]);
  const { data: hicp } = useHicpItaly(years.length > 1);
  const ral = useMemo(() => buildRalByYear(payslips, settings ?? undefined, hicp), [payslips, settings, hicp]);

  if (isLoading) return <TileGridSkeleton cells={SKELETON_CELLS} label="Caricamento dei cedolini" />;

  if (isError) {
    return (
      <ErrorNotice
        className="max-w-[920px]"
        onRetry={() => void refetch()}
        notice={describeReadFailure({
          consequence: 'I cedolini non sono stati letti: senza di essi la pagina direbbe che non ne hai caricato nessuno.',
          untouched: 'I cedolini salvati non sono stati toccati.',
          canRetry: true,
        })}
      />
    );
  }

  const openRow = (row: ExplodedRow) => setDetail({ period: row.period, open: true });
  const openPayslips = detail ? payslips.filter((p) => p.period === detail.period) : [];

  return (
    <div className="space-y-4">
      <div className="pt-1">
        <PageVerdict verdict={verdict} ariaLabel="Verdetto sui cedolini" />
      </div>

      {strip.length > 0 && (
        <ul aria-label="Le cifre del verdetto" className="grid max-w-[920px] grid-cols-3 divide-x divide-border rounded-2xl border border-border bg-card max-md:grid-cols-1 max-md:divide-x-0 max-md:divide-y">
          {strip.map((cell) => (
            <li key={cell.label} className="px-4 py-3">
              <p className="text-[11px] text-muted-foreground">{cell.label}</p>
              <p className="text-[20px] font-semibold tabular-nums">{cell.value}</p>
            </li>
          ))}
        </ul>
      )}

      {notices.length > 0 && (
        <ul aria-label="Avvisi sui cedolini" className="max-w-[920px] space-y-2">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning px-3 py-2 text-[13px] text-warning-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{n.text}</span>
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && (
        <div className={GRID}>
          <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-12')}>
            <Tile
              eyebrow="Esploso"
              aside={
                years.length > 1 ? (
                  <SegmentedPill
                    options={years.map((y) => ({ value: String(y), label: String(y) }))}
                    value={String(year)}
                    onChange={(v) => setPickedYear(Number(v))}
                    layoutId="payslips-year"
                    ariaLabel="Anno dei cedolini"
                    semantics="radio"
                  />
                ) : (
                  `${year}`
                )
              }
            >
              <ExplodedTable rows={rows} totals={totals} onOpen={openRow} firstYearOfWork={year !== undefined && settings?.residenceByYear?.[String(year)]?.firstYearOfWork === true} december={decemberView} />
            </Tile>
          </div>
          <PageRest sections={sections} className={REST_CELL_CLASS} />

          {flow && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-12')}>
              <Tile
                eyebrow="Dove va il lordo"
                aside={
                  december ? (
                    <SegmentedPill
                      size="sm"
                      options={[
                        { value: 'ytd', label: 'Da inizio anno' },
                        { value: 'withDecember', label: 'Con dicembre (stima)' },
                      ]}
                      value={flowMode}
                      onChange={setFlowMode}
                      layoutId="payslips-flow-mode"
                      ariaLabel="Periodo del grafico"
                      semantics="radio"
                    />
                  ) : (
                    `${year}`
                  )
                }
                asideWhenClosed={`${eur(flow.gross)} in busta`}
                collapse={sections.collapse('bustepaga-lordo')}
              >
                <GrossFlowTile flow={flow} />
                <p className="mt-2 text-[12px] text-muted-foreground">
                  Le imposte del piano azionario tornano in parte col conguaglio di dicembre: vedi Anno fiscale.
                  {flow.withDecember ? ' Dicembre è una stima: tredicesima, conguaglio e IRPEF vengono dal motore fiscale.' : ''}
                </p>
              </Tile>
            </div>
          )}
          {period && cascade.length > 0 && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-5')}>
              <CascadeTile steps={cascade} periods={periods} period={period} onPeriod={setPickedPeriod} collapse={sections.collapse('bustepaga-cascata')} />
            </div>
          )}
          {year !== undefined && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
              <CumulativeTile year={year} yearView={yearView} alwaysView={alwaysView} collapse={sections.collapse('bustepaga-cumulati')} />
            </div>
          )}
          {rates && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-3')}>
              <RatesTile rates={rates} collapse={sections.collapse('bustepaga-aliquote')} />
            </div>
          )}
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-6')}>
            <NetByMonthTile months={netMonths} collapse={sections.collapse('bustepaga-netto')} />
          </div>
          {benefits && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-3')}>
              <BenefitsTile benefits={benefits} collapse={sections.collapse('bustepaga-benefit')} />
            </div>
          )}
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-3')}>
            <OvertimeTile months={overtime} collapse={sections.collapse('bustepaga-straordinari')} />
          </div>
          {ral && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-12')}>
              <RalTile years={ral} collapse={sections.collapse('bustepaga-ral')} />
            </div>
          )}
        </div>
      )}

      {uid && detail && openPayslips.length > 0 && (
        <PayslipDetailDialog
          key={detail.period}
          open={detail.open}
          payslips={openPayslips}
          saved={payslips}
          settings={settings}
          uid={uid}
          isDemo={isDemo}
          onClose={() => setDetail((d) => (d ? { ...d, open: false } : d))}
          onExitComplete={() => setDetail((d) => (d && !d.open ? null : d))}
        />
      )}
    </div>
  );
}
