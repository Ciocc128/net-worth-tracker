'use client';

/**
 * The Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP17): the verdict, the three cells, the notices, the Esploso (THE
 * tile) and, in the order of D-BP17, Dove va il lordo, Cascata, Cumulati, Aliquote, Netto mese per mese, Benefit
 * and La RAL negli anni (the overtime is a row of Cumulati, D-BU6). Below `desktop:` the Esploso is the open tile and the others closed rows with their answer.
 * Everything is derived from the saved payslips (D-BP9); the page reads Firestore, and the HICP document, nothing else (RNF-02).
 */
import { lazyComponent } from '@/components/ui/lazy-component';
import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useHicpItaly, usePayslips, usePayslipSettings } from '@/lib/hooks/usePayslips';
import { buildExplodedYear, payslipYears, type ExplodedRow } from '@/lib/payslips/summary/exploded';
import { netShareOf } from '@/lib/payslips/summary/netShare';
import { buildCedoliniVerdict, buildPayslipNotices, CEDOLINI_STRIP_SECTIONS, selectCedoliniStrip, type SalaryFigures } from '@/lib/payslips/summary/cedoliniNarrative';
import { answerGrossFlow } from '@/lib/payslips/summary/answers';
import { VerdictStrip } from '@/components/ui/verdict-strip';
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
import { buildDecemberView, describeDecemberSettlement } from '@/lib/payslips/summary/decemberRow';
import { buildBenefits, buildCascade, buildCumulative, buildNetByMonth, buildOvertime, buildRalByYear, buildRates } from '@/lib/payslips/summary/history';
import { BenefitsTile, CascadeTile, CumulativeTile, NetByMonthTile, RalTile, RatesTile } from './HistoryTiles';
import { GrossFlowTile } from './GrossFlowTile';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ExplodedTable } from './ExplodedTable';

const PayslipDetailDialog = lazyComponent(() => import('./PayslipDetailDialog').then((m) => m.PayslipDetailDialog));

const SKELETON_CELLS = [{ span: 12, lines: 10 }];
const GRID = 'grid grid-cols-1 gap-3 desktop:grid-cols-12';

const SECTIONS: readonly SectionSpec[] = [
  { id: 'bustepaga-lordo', eyebrow: 'Dove va il lordo' },
  { id: 'bustepaga-cascata', eyebrow: 'Cascata del mese' },
  { id: 'bustepaga-cumulati', eyebrow: 'Cumulati' },
  { id: 'bustepaga-aliquote', eyebrow: 'Aliquote' },
  { id: 'bustepaga-netto', eyebrow: 'Netto mese per mese' },
  { id: 'bustepaga-benefit', eyebrow: 'Benefit dell’azienda' },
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
  const yearPayslips = useMemo(() => payslips.filter((p) => year !== undefined && p.period.startsWith(`${year}-`)), [payslips, year]);
  const notices = useMemo(() => buildPayslipNotices(payslips.filter((p) => year === undefined || p.period.startsWith(`${year}-`)), settings?.expectedLines), [payslips, year, settings?.expectedLines]);

  const fiscal = useMemo(() => (year === undefined ? ({ status: 'empty' } as const) : buildFiscalYear(payslips, year, settings ?? undefined)), [payslips, year, settings]);
  const december: December | undefined = useMemo(() => {
    // § 21.5 R13: with the real December there is nothing to estimate (the estimate up to November is only for the comparison).
    if (fiscal.status !== 'ok' || !fiscal.estimate || fiscal.actual || year === undefined) return undefined;
    const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`)).sort((a, b) => a.period.localeCompare(b.period) || a.sequence - b.sequence);
    const last = inYear[inYear.length - 1];
    return last ? { last, estimate: fiscal.estimate } : undefined;
  }, [fiscal, payslips, year]);
  const decemberView = useMemo(() => (december ? buildDecemberView(totals, december) : undefined), [december, totals]);
  const decemberSettlement = useMemo(() => {
    if (fiscal.status !== 'ok' || !fiscal.actual || year === undefined) return undefined;
    const row = describeDecemberSettlement(fiscal.actual, fiscal.comparison?.estimate ?? null, fiscal.estimate?.conguaglio);
    return row ? { period: `${year}-12`, ...row } : undefined;
  }, [fiscal, year]);
  const flow = useMemo(() => (year === undefined ? null : buildGrossFlow(payslips, year, flowMode === 'withDecember' ? december : undefined)), [payslips, year, flowMode, december]);
  const periods = useMemo(() => rows.map((r) => r.period), [rows]);
  const period = pickedPeriod && periods.includes(pickedPeriod) ? pickedPeriod : periods[periods.length - 1];
  const cascade = useMemo(() => (period ? buildCascade(payslips, period) : []), [payslips, period]);
  const yearView = useMemo(() => (year === undefined ? null : buildCumulative(payslips, year, 'year')), [payslips, year]);
  const alwaysView = useMemo(() => (year === undefined ? null : buildCumulative(payslips, year, 'always')), [payslips, year]);
  const rates = useMemo(() => (year === undefined ? null : buildRates(payslips, year, fiscal)), [payslips, year, fiscal]);
  const netMonths = useMemo(() => (year === undefined ? [] : buildNetByMonth(payslips, year)), [payslips, year]);
  const benefits = useMemo(() => (year === undefined ? null : buildBenefits(payslips, year, december)), [payslips, year, december]);
  // U1: the salary's net is `GrossFlow.salaryNet`, the net on the payslips + the plan's taxes from the start of the year, whatever the pill says.
  const ytdFlow = useMemo(() => (year === undefined ? null : buildGrossFlow(payslips, year)), [payslips, year]);
  const salary: SalaryFigures = useMemo(
    () => ({ net: ytdFlow?.salaryNet ?? 0, share: netShareOf(yearPayslips).share, benefits: benefits?.total ?? null }),
    [ytdFlow, yearPayslips, benefits],
  );
  const verdict = useMemo(() => buildCedoliniVerdict(rows, totals, salary), [rows, totals, salary]);
  const strip = useMemo(() => selectCedoliniStrip(rows, totals, salary), [rows, totals, salary]);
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

  // A cell of the strip opens a row, or scrolls to THE tile (the Esploso, which is never a closed row).
  const openFromStrip = (id: string) => {
    if (id !== CEDOLINI_STRIP_SECTIONS.collected) return sections.reveal(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  const openRow = (row: ExplodedRow) => setDetail({ period: row.period, open: true });
  const openPayslips = detail ? payslips.filter((p) => p.period === detail.period) : [];

  return (
    <div className="space-y-4">
      <div className="pt-1">
        <PageVerdict verdict={verdict} ariaLabel="Verdetto sui cedolini" strip={<VerdictStrip figures={strip} onOpen={openFromStrip} eyebrows={{ ...sections.eyebrows, [CEDOLINI_STRIP_SECTIONS.collected]: 'l’Esploso' }} />} />
      </div>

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
          <div id={CEDOLINI_STRIP_SECTIONS.collected} className={cn(TILE_CELL_CLASS, 'scroll-mt-24 desktop:col-span-12')}>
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
              <ExplodedTable rows={rows} totals={totals} onOpen={openRow} firstYearOfWork={year !== undefined && settings?.residenceByYear?.[String(year)]?.firstYearOfWork === true} december={decemberView} decemberSettlement={decemberSettlement} />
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
                asideWhenClosed={answerGrossFlow(salary.share, flow.gross)}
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
              <CumulativeTile year={year} yearView={yearView} alwaysView={alwaysView} overtime={overtime} collapse={sections.collapse('bustepaga-cumulati')} />
            </div>
          )}
          {rates && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-3')}>
              <RatesTile rates={rates} collapse={sections.collapse('bustepaga-aliquote')} />
            </div>
          )}
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-8')}>
            <NetByMonthTile months={netMonths} collapse={sections.collapse('bustepaga-netto')} />
          </div>
          {benefits && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
              <BenefitsTile benefits={benefits} collapse={sections.collapse('bustepaga-benefit')} />
            </div>
          )}
          {ral && (
            <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-12')}>
              <RalTile years={ral} collapse={sections.collapse('bustepaga-ral')} />
            </div>
          )}
        </div>
      )}

      {uid && detail && openPayslips.length > 0 && (
        <PayslipDetailDialog fallback={null}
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
