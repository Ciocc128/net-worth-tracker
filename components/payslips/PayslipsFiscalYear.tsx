'use client';

/**
 * The Anno fiscale tab (doc/buste-paga/README.md § 11.4, D-BP19): the verdict says what December will do, the Conguaglio tile
 * (THE tile) shows why, in causes that add up to the saldo to the cent. From the person's side (D-BP21): «a tuo favore» in
 * `--positive` with a «+», «da pagare» in the ink with a «−», never the red; every estimated figure carries «stima» or a
 * dashed edge. Below `desktop:` the Conguaglio is the open tile and the rest are closed rows with their answer. BU2 (D-BU1, D-BU9):
 * no «Parametri» row; the residence is the pencil of the Addizionali tile, the sources are «Fonti e calcolo» on each tile that uses the law.
 */
import { lazyComponent } from '@/components/ui/lazy-component';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ExternalLink, Pencil } from 'lucide-react';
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
  buildClosedVerdict,
  CLOSED_SECTIONS,
  CLOSED_TILE_TARGETS,
  describeChangedSinceClosing,
  describeCloseProposal,
  describeEstimateGap,
  formatClosedDate,
  isoDay,
  selectClosedStrip,
  unreadableNotice,
  type FiscalYearView,
  type OkFiscalYear,
} from '@/lib/payslips/summary/closedYear';
import { YEAR_SUMMARY_ROWS, type YearSummaryField } from '@/lib/payslips/summary/yearSummary';
import { appCuFigures, compareCu, cuSpecOf, type CuComparisonRow, type CuField } from '@/lib/payslips/summary/cuFigures';
import { answerInstallments, compareSurtaxInstallments, hasNextYearPayslip, type InstallmentsComparison } from '@/lib/payslips/summary/surtaxInstallments';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { useReopenYear } from '@/lib/hooks/usePayslips';
import { describeTileSources, type SourceTile, type TileSources } from '@/lib/payslips/summary/fiscalSources';
import {
  buildFiscalVerdict,
  describeEstimatedIncome,
  describeIncomeBridge,
  describeIncomeScarto,
  shownIncome,
  splitSaldo,
  comparedFigures,
  describeJump,
  describeLaterPeriods,
  FISCAL_TILE_TARGETS,
  describeSurtaxPlan,
  incomeThresholdLabels,
  describeSettlementAccount,
  describeActualAccount,
  describeNetGap,
  describeNetLine,
  FISCAL_STRIP_SECTIONS,
  formatFavour,
  formatJump,
  goneOfHundred,
  monthShort,
  selectFiscalStrip,
  type FiscalYearModel,
  type SettlementCause,
} from '@/lib/payslips/summary/fiscalYear';
import { cn } from '@/lib/utils';
import { REST_CELL_CLASS } from '@/lib/utils/tabletComposition';
import type { ClosedTaxYear, Payslip, PayslipSettings } from '@/types/payslip';
import { signed, SurtaxInstallmentsBody } from './SurtaxInstallmentsTile';
import { ResidenceDialog } from './ResidenceDialog';

const CuFiguresDialog = lazyComponent(() => import('./CuFiguresDialog').then((m) => m.CuFiguresDialog));

const CloseYearDialog = lazyComponent(() => import('./CloseYearDialog').then((m) => m.CloseYearDialog));

const nf = new Intl.NumberFormat('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (n: number) => nf.format(n);
const GRID = 'grid grid-cols-1 gap-3 desktop:grid-cols-12';

// D-BU9: the money first. Below `desktop:` the order of the closed rows is Addizionali · Reddito · Marginale (K15).
const SECTIONS: readonly SectionSpec[] = [
  { id: 'bustepaga-addizionali', eyebrow: 'Addizionali dell’anno dopo' },
  { id: 'bustepaga-reddito', eyebrow: 'Reddito: come ti vede il sistema paghe' },
  { id: 'bustepaga-marginale', eyebrow: 'Marginale' },
];

/** § 21.5 R13: with December the Conguaglio is printed, not estimated: a solid chip «consuntivo». */
const Consuntivo = () => (
  <span className="ml-1.5 rounded border border-muted-foreground px-1 align-[2px] text-[11px] font-medium text-muted-foreground" data-testid="consuntivo-chip">
    consuntivo
  </span>
);
const Stima = () => <span className="ml-1.5 rounded border border-dashed border-muted-foreground px-1 align-[2px] text-[11px] font-medium text-muted-foreground">stima</span>;
/** R10: in a closed year the «stima» chip says the day the figures were fixed, with a solid edge. */
const Fixed = ({ on }: { on: string }) => (
  <span className="ml-1.5 rounded border border-muted-foreground px-1 align-[2px] text-[11px] font-medium text-muted-foreground" data-testid="fixed-chip">
    fissato il {on}
  </span>
);

// § 20.4 R11: in a closed year the Riepilogo is THE tile; below `desktop:` the rest are closed rows with their answer.
const CLOSED_ROWS: readonly SectionSpec[] = [
  { id: CLOSED_SECTIONS.settlement, eyebrow: 'Conguaglio: stima e reale' },
  { id: CLOSED_SECTIONS.surtaxes, eyebrow: 'Addizionali dell’anno dopo' },
  { id: CLOSED_SECTIONS.income, eyebrow: 'Reddito: come ti vede il sistema paghe' },
  { id: CLOSED_SECTIONS.marginal, eyebrow: 'Marginale' },
];

/** The rules a tile calculates with, in words, each with the link named by its norm (U3, D-BU2). */
function SourceRules({ sources }: { sources: TileSources }) {
  return (
    <>
      {sources.rules.map((r) => (
        <span key={r.text}>
          {r.text}
          {r.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap text-foreground underline underline-offset-2">
              {l.label} <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ))}
        </span>
      ))}
    </>
  );
}

/** «Fonti e calcolo» at the foot of a tile: the line says what the figures ARE, the popover the rules behind them. */
function SourcesNote({
  model,
  tile,
  subject,
  summaryExtra,
  summaryTestId,
  before,
  children,
}: {
  model: Extract<FiscalYearModel, { status: 'ok' }>;
  tile: SourceTile;
  subject: string;
  summaryExtra?: ReactNode;
  summaryTestId?: string;
  /** Paragraphs that come before the rules (the Conguaglio's account). */
  before?: ReactNode;
  children?: ReactNode;
}) {
  const sources = describeTileSources(tile, { params: model.params, year: model.year, fallbackFrom: model.fallbackFrom, residence: model.residence });
  return (
    <TileMethodNote
      summary={
        <span data-testid={summaryTestId}>
          {sources.summary}
          {summaryExtra}
        </span>
      }
      actionLabel="Fonti e calcolo"
      subject={subject}
      className="mt-3"
    >
      {before}
      <SourceRules sources={sources} />
      {children}
    </TileMethodNote>
  );
}

interface Props {
  view: FiscalYearView;
  year: number;
  payslips: readonly Payslip[];
  settings: PayslipSettings | null | undefined;
  uid: string;
  isDemo: boolean;
}

/** § 20.4 R5: a closed year is drawn from its snapshot; an open one is recalculated, with the proposal to close it (R7). */
export function PayslipsFiscalYear(props: Props) {
  const { view } = props;
  const model = view.model;
  if (view.closed && model.status === 'ok') return <ClosedFiscalYear {...props} model={model} closed={view.closed} />;
  return <OpenFiscalYear {...props} />;
}

const NOTICE_CLASS = 'flex items-start gap-2 rounded-xl border border-warning-border bg-warning px-3 py-2 text-[13px] text-warning-foreground';

function OpenFiscalYear({ view, year, payslips, settings, uid, isDemo }: Props) {
  const model = view.model;
  // R8: once a payslip of N+1 exists, the Addizionali tile becomes the instalments planned against withheld.
  const withRates = hasNextYearPayslip(payslips, year);
  const openSections = useMemo(
    () => SECTIONS.map((r) => (r.id === 'bustepaga-addizionali' && withRates ? { ...r, eyebrow: ratesEyebrow(year) } : r)),
    [withRates, year],
  );
  const sections = useMobileSections({ route: 'buste-paga', tab: 'anno', sections: openSections });
  const installments = useMemo(
    () => (model.status === 'ok' && withRates ? compareSurtaxInstallments(model.surtaxes, payslips, year) : null),
    [model, payslips, withRates, year],
  );
  const verdict = useMemo(() => buildFiscalVerdict(model), [model]);
  const strip = useMemo(() => selectFiscalStrip(model), [model]);
  // The residence dialog: one for the pencil, the button and the Marginale's link; its draft restarts at each opening (the key).
  const [residenceRun, setResidenceRun] = useState(0);
  const [residenceOpen, setResidenceOpen] = useState(false);
  const askResidence = () => {
    setResidenceRun((n) => n + 1);
    setResidenceOpen(true);
  };

  // A cell of the strip opens a row, or scrolls to THE tile (the Conguaglio, never a closed row).
  const openFromStrip = (id: string) => {
    if (!FISCAL_TILE_TARGETS.includes(id)) return sections.reveal(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const [closeRun, setCloseRun] = useState(0);
  const [closeOpen, setCloseOpen] = useState(false);
  const askClose = () => {
    setCloseRun((n) => n + 1);
    setCloseOpen(true);
  };

  const notices: string[] = [];
  if (view.unreadable) notices.push(unreadableNotice(year));
  if (model.status === 'ok') {
    if (model.fallbackFrom !== undefined) notices.push(`Parametri ${year} non ancora verificati: uso quelli del ${model.fallbackFrom}.`);
    if (model.projection.lowIncome) notices.push('Sotto i 20.000 € la stima lascia fuori il trattamento integrativo e la somma esente: il conguaglio può essere diverso.');
    if (!model.actual && model.breakdown?.unexplained) notices.push(`La stima non spiega ${eur(Math.abs(model.breakdown.residual))} del conguaglio.`);
  }

  return (
    <div className="space-y-4">
      <div className="pt-1">
        <PageVerdict verdict={verdict} ariaLabel="Verdetto sull’anno fiscale" strip={<VerdictStrip figures={strip} onOpen={openFromStrip} eyebrows={{ ...sections.eyebrows, [FISCAL_STRIP_SECTIONS.settlement]: 'il conguaglio', [FISCAL_STRIP_SECTIONS.decemberNet]: 'il netto di dicembre', [FISCAL_STRIP_SECTIONS.gap]: 'lo scarto' }} />} />
      </div>

      {view.proposal !== 'none' && model.status === 'ok' && (
        <div className="flex max-w-[1040px] flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl border border-border bg-card px-4 py-3 text-[14px]" data-testid="close-proposal">
          <p className="m-0 min-w-0 flex-1 basis-[320px]">{describeCloseProposal(view.proposal, year)}</p>
          <Button type="button" variant="outline" onClick={askClose} disabled={isDemo}>
            Chiudi il {year}
          </Button>
        </div>
      )}

      {notices.length > 0 && (
        <ul aria-label="Avvisi sull’anno fiscale" className="m-0 max-w-[920px] list-none space-y-2 p-0">
          {notices.map((text) => (
            <li key={text} className={NOTICE_CLASS}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}
      {view.unreadable && <ReopenControl uid={uid} year={year} isDemo={isDemo} />}

      {model.status === 'ok' && (model.estimate || model.actual) && (
        <div className={GRID}>
          <div id={FISCAL_STRIP_SECTIONS.settlement} className={cn(TILE_CELL_CLASS, 'scroll-mt-24 desktop:col-span-8')}>
            {model.actual ? <ActualSettlementTile model={model} actual={model.actual} /> : <CongaglioTile model={model} />}
          </div>
          <PageRest sections={sections} className={REST_CELL_CLASS} />

          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
            <Tile
              eyebrow={installments ? ratesEyebrow(year) : 'Addizionali dell’anno dopo'}
              aside={model.surtaxes.status === 'ok' ? <SurtaxAside model={model} year={year} onEdit={askResidence} /> : undefined}
              asideWhenClosed={installments ? answerInstallments(installments) : answerSurtaxes(model.surtaxes, year)}
              collapse={sections.collapse('bustepaga-addizionali')}
            >
              {installments ? (
                <OpenInstallments installments={installments} model={model} onAskResidence={askResidence} />
              ) : (
                <SurtaxBody model={model} year={year} onAskResidence={askResidence} />
              )}
            </Tile>
          </div>
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-8')}>
            <Tile eyebrow="Reddito: come ti vede il sistema paghe" aside={model.actual ? <Consuntivo /> : <Stima />} asideWhenClosed={answerIncome(model.impliedNow, shownIncome(model).value, shownIncome(model).real)} collapse={sections.collapse('bustepaga-reddito')}>
              <RedditoBody model={model} />
            </Tile>
          </div>
          <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
            <Tile eyebrow="Marginale" aside={<>su 100 € in più <Stima /></>} asideWhenClosed={answerMarginal(model.kept.kept)} collapse={sections.collapse('bustepaga-marginale')}>
              <MarginalBody model={model} onAskResidence={askResidence} />
            </Tile>
          </div>
        </div>
      )}

      {model.status === 'ok' && !model.estimate && !model.actual && (
        <p className="max-w-[920px] text-[14px] text-muted-foreground">Con il cedolino di dicembre non resta niente da stimare: il confronto fra stima e reale è nel verdetto.</p>
      )}

      {model.status === 'ok' && residenceRun > 0 && (
        <ResidenceDialog
          key={residenceRun}
          open={residenceOpen}
          onClose={() => setResidenceOpen(false)}
          uid={uid}
          year={year}
          settings={settings}
          isDemo={isDemo}
          firstYearSuggested={model.firstYearSuggested}
        />
      )}
      {model.status === 'ok' && closeRun > 0 && (
        <CloseYearDialog fallback={null} key={closeRun} open={closeOpen} onClose={() => setCloseOpen(false)} uid={uid} model={model} payslips={payslips} isDemo={isDemo} />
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
  const parts = splitSaldo(estimate.december, estimate.decemberTax);
  const sentences = describeSettlementAccount(model);
  // CH1 (§ 20.4 R3, R11): with December in hand the tile is «stima e reale»: the causes and the saldo as estimated in November,
  // then what was withheld (a later row C confirmed as this year's included) and the gap, from the person's side.
  const real = comparison ? -comparison.actual : null;
  const gap = comparison ? -comparison.difference : null;
  return (
    <Tile eyebrow={comparison ? 'Conguaglio: stima e reale' : 'Conguaglio di dicembre'} aside={comparison ? undefined : <Stima />} className="w-full">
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
        {parts && <SplitRows parts={parts} estimated />}
        <li
          className={cn('flex min-h-[44px] items-center justify-between gap-3 border-t border-foreground py-2', comparison ? 'text-[14px]' : 'text-[16px] font-semibold')}
          data-testid="settlement-saldo"
        >
          <span>
            {comparison ? 'Saldo stimato a novembre' : 'Saldo di dicembre'}
            {comparison && <Stima />}
          </span>
          <span className={cn('tabular-nums', favourSaldo > 0 && 'text-positive')}>
            <span className="border-b border-dashed border-muted-foreground">{formatFavour(favourSaldo)}</span>
          </span>
        </li>
        {estimate.planRecalc === 'notEstimated' && (
          <li className="flex min-h-[44px] items-center justify-between gap-3 border-t border-border py-2 text-[13.5px]" data-testid="settlement-plan-recalc">
            <span>
              Ricalcolo del piano
              <span className="block text-[12px] text-muted-foreground">rimborso del Sell to Cover rifatto a dicembre: si legge sul cedolino</span>
            </span>
            <span className="text-muted-foreground">non stimato</span>
          </li>
        )}
        {comparison && real !== null && gap !== null && (
          <>
            <li className="flex min-h-[44px] items-center justify-between gap-3 border-t border-border py-2 text-[16px] font-semibold" data-testid="settlement-real">
              <span>
                Saldo reale
                <span className="block text-[12px] font-normal text-muted-foreground">
                  {comparison.laterPeriods.length > 0 ? `dicembre e ${describeLaterPeriods(comparison.laterPeriods)}` : 'dal cedolino di dicembre'}
                </span>
              </span>
              <span className={cn('tabular-nums', real > 0 && 'text-positive')}>{formatFavour(real)}</span>
            </li>
            <li id={FISCAL_STRIP_SECTIONS.gap} className="flex min-h-[44px] scroll-mt-24 items-center justify-between gap-3 border-t border-border py-2 text-[14px]" data-testid="settlement-gap">
              <span>Scarto sulla stima</span>
              <span className={cn('tabular-nums', gap > 0 && 'text-positive')}>{formatFavour(gap)}</span>
            </li>
          </>
        )}
      </ul>
      <p className="mb-2 mt-2 text-[12px] text-muted-foreground">
        {comparison
          ? 'La stima è sui cedolini fino a novembre; il saldo reale si legge dai cedolini.'
          : 'Le prime righe sommano al conguaglio; con l’IRPEF di dicembre fanno il saldo.'}
      </p>
      {sentences && (
        <div className="space-y-1 text-[13.5px]" data-testid="settlement-account">
          <p className="m-0">{sentences.account}</p>
          {!comparison && <p id={FISCAL_STRIP_SECTIONS.decemberNet} className="m-0 scroll-mt-24">{sentences.december}</p>}
        </div>
      )}
      <SourcesNote
        model={model}
        tile="settlement"
        subject="Il conguaglio di dicembre"
        before={
          <>
            <span>
              L’IRPEF dovuta sull’anno è {eur(estimate.due.grossTax)} (IRPEF lorda) − {eur(estimate.due.employment)} (detrazione per lavoro dipendente) − {eur(estimate.due.further)} (ulteriore detrazione) = {eur(estimate.due.net)}.
            </span>
            <span>Dalla dovuta si toglie quanto hai già sostenuto fino all’ultimo cedolino, ulteriore detrazione pagata compresa. A dicembre si aggiunge l’IRPEF ordinaria del mese.</span>
            {comparison && (
              <span>
                Il saldo reale è l’IRPEF netta della riga M di dicembre più il conguaglio della riga C, meno l’ulteriore detrazione pagata a dicembre
                {comparison.laterPeriods.length > 0 ? `, più il conguaglio di ${describeLaterPeriods(comparison.laterPeriods)} che hai indicato come del ${model.year}` : ''}.
              </span>
            )}
          </>
        }
      />
    </Tile>
  );
}

/**
 * § 21.5 R13 (D-BP64): the Conguaglio once December is in. The causes and the saldo are the payslip's (R10, they add up by
 * construction), the account to the cent, then the November estimate in ONE row with its gap, and December's net estimated against
 * real with the items of the gap (R11).
 */
function ActualSettlementTile({ model, actual }: { model: Extract<FiscalYearModel, { status: 'ok' }>; actual: NonNullable<Extract<FiscalYearModel, { status: 'ok' }>['actual']> }) {
  const { causes } = actual;
  const favourSaldo = -actual.december;
  const parts = actual.hasConguaglio ? splitSaldo(actual.december, actual.breakdown.decemberTax) : null;
  const estimatedConguaglio = actual.hasConguaglio ? model.estimate?.conguaglio : undefined;
  const maxAbs = Math.max(...causes.map((c) => Math.abs(c.favour)), Math.abs(favourSaldo), 1);
  const comparison = model.comparison;
  const net = actual.net;
  const netLine = net ? describeNetLine(net) : null;
  const why = net ? describeNetGap(net) : null;
  return (
    <Tile eyebrow="Conguaglio di dicembre" aside={<Consuntivo />} className="w-full">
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
        {parts && <SplitRows parts={parts} />}
        <li className="flex min-h-[44px] items-center justify-between gap-3 border-t border-foreground py-2 text-[16px] font-semibold" data-testid="settlement-saldo">
          <span>
            Saldo di dicembre
            <span className="block text-[12px] font-normal text-muted-foreground">
              {actual.laterPeriods.length > 0 ? `dicembre e ${describeLaterPeriods(actual.laterPeriods)}` : 'dal cedolino di dicembre'}
            </span>
          </span>
          <span className={cn('tabular-nums', toCentsSafe(favourSaldo) > 0 && 'text-positive')}>{formatFavour(favourSaldo)}</span>
        </li>
      </ul>
      <p className="mb-2 mt-2 text-[12px] text-muted-foreground">{parts ? 'Le prime righe sommano al conguaglio; con l’IRPEF di dicembre fanno il saldo del cedolino.' : 'Il saldo del cedolino è l’IRPEF ordinaria di dicembre.'}</p>
      <p className="m-0 text-[13.5px]" data-testid="settlement-account">
        {describeActualAccount(actual)}
      </p>
      <ul className="m-0 mt-2 list-none p-0 text-[13.5px]">
        {comparison && estimatedConguaglio !== undefined && (
          <li id={FISCAL_STRIP_SECTIONS.gap} className="flex min-h-[44px] scroll-mt-24 flex-wrap items-center justify-between gap-x-3 border-t border-border py-2" data-testid="settlement-conguaglio-gap">
            <span>Conguaglio stimato a novembre</span>
            <span className="tabular-nums">
              {formatFavour(-estimatedConguaglio)} · scarto{' '}
              <span className={cn(toCentsSafe(estimatedConguaglio - actual.settlement) > 0 && 'text-positive')}>{formatFavour(estimatedConguaglio - actual.settlement)}</span>
            </span>
          </li>
        )}
        {comparison && (
          <li id={estimatedConguaglio === undefined ? FISCAL_STRIP_SECTIONS.gap : undefined} className="flex min-h-[44px] scroll-mt-24 flex-wrap items-center justify-between gap-x-3 border-t border-border py-2" data-testid="settlement-gap">
            <span>{estimatedConguaglio === undefined ? 'Stimato a novembre' : 'Saldo stimato a novembre'}</span>
            <span className="tabular-nums">
              {formatFavour(-comparison.estimate)} · scarto <span className={cn(toCentsSafe(-comparison.difference) > 0 && 'text-positive')}>{formatFavour(-comparison.difference)}</span>
            </span>
          </li>
        )}
        {net && netLine && (
          <li id={FISCAL_STRIP_SECTIONS.decemberNet} className="scroll-mt-24 border-t border-border py-2" data-testid="settlement-net">
            <div className="flex min-h-[28px] flex-wrap items-center justify-between gap-x-3">
              <span>Netto di dicembre</span>
              <span className="tabular-nums">
                stimato {netLine.estimated} · reale <span className="font-semibold">{netLine.real}</span> · <span className={cn(toCentsSafe(net.gap) > 0 && 'text-positive')}>{netLine.gap}</span>
              </span>
            </div>
            {why && (
              <p className="m-0 mt-1 text-[12.5px] text-muted-foreground" data-testid="settlement-net-why">
                {why}
              </p>
            )}
          </li>
        )}
      </ul>
      <SourcesNote
        model={model}
        tile="settlement"
        subject="Il conguaglio di dicembre"
        before={
          <>
            <span>
              Consuntivo dal cedolino: l’IRPEF dell’anno è la riga A più la riga C (il conguaglio), {eur(actual.due.grossTax)} di IRPEF lorda − {eur(actual.due.deductions)} di detrazioni − {eur(actual.due.further)} di ulteriore detrazione = {eur(actual.due.net)}.
            </span>
            <span>
              Il piano azionario è l’IRPEF a scaglioni che il piano aggiunge contro le imposte trattenute; le detrazioni recuperate sono la riga C delle detrazioni più il conguaglio dell’ulteriore detrazione; gli scaglioni sull’anno intero sono il resto del conguaglio. L’IRPEF di dicembre è il saldo meno il conguaglio.
            </span>
            {comparison && <span>La stima è quella fatta con i cedolini fino a novembre, ricalcolata con il motore di oggi.</span>}
          </>
        }
      />
    </Tile>
  );
}

/** D-BP82: the subtotal the causes add up to, then December's own IRPEF: with it they make the saldo. */
function SplitRows({ parts, estimated }: { parts: { conguaglio: number; decemberTax: number }; estimated?: boolean }) {
  const figure = (favour: number) => (
    <span className={cn('tabular-nums', toCentsSafe(favour) > 0 && 'text-positive')}>
      <span className={cn(estimated && 'border-b border-dashed border-muted-foreground')}>{formatFavour(favour)}</span>
    </span>
  );
  return (
    <>
      <li className="flex min-h-[44px] items-center justify-between gap-3 border-b border-border py-2 text-[14px] font-semibold" data-testid="settlement-conguaglio">
        <span>Conguaglio</span>
        {figure(-parts.conguaglio)}
      </li>
      <li className="flex min-h-[44px] items-center justify-between gap-3 py-2 text-[13.5px]" data-testid="settlement-month">
        <span>
          IRPEF di dicembre e tredicesima
          <span className="block text-[12px] text-muted-foreground">la trattenuta del mese, agli scaglioni mensili</span>
        </span>
        {figure(-parts.decemberTax)}
      </li>
    </>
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

// ─────────────────────────────── Reddito (con l’implicito) ───────────────────────────────

const round100 = (n: number) => Math.round(n / 100) * 100;

/** AF3 (D-BU8): the projected income and the one the payroll system sees, the gap, how it reaches the settlement, and when it was born. */
function RedditoBody({ model }: { model: Extract<FiscalYearModel, { status: 'ok' }> }) {
  const { projection, impliedNow } = model;
  const scarto = describeIncomeScarto(model);
  const bridge = describeIncomeBridge(model);
  const income = shownIncome(model);
  const estimated = describeEstimatedIncome(model);
  const hi = Math.max(income.value, impliedNow ?? 0, 1);
  const common = Math.min(income.value, impliedNow ?? income.value);
  return (
    <div className="text-[13.5px]" data-testid="income-tile">
      <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-2">
        <Fig label={income.real ? 'Reddito dell’anno · reale' : 'Proiettato'} value={wholeEuro(Math.round(income.value))} />
        {impliedNow !== null && (
          <div>
            <p className="text-[12.5px] text-muted-foreground">Visto dal sistema paghe</p>
            <p className="text-[22px] font-semibold tabular-nums">circa {wholeEuro(round100(impliedNow))}</p>
          </div>
        )}
      </div>
      {impliedNow !== null && scarto && (
        <div className="mt-3" data-testid="income-gap-bar">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full bg-foreground/70" style={{ width: `${(common / hi) * 100}%` }} />
            <span className="block h-full bg-muted-foreground/40" style={{ width: `${(Math.abs(income.value - impliedNow) / hi) * 100}%` }} />
          </div>
          <p className="mt-1 text-[12.5px] font-medium tabular-nums">{scarto}</p>
        </div>
      )}
      {bridge && (
        <p className="mt-2 text-[14px]" data-testid="income-gap">
          {bridge}
        </p>
      )}
      {estimated && (
        <p className="mt-1 text-[12.5px] text-muted-foreground" data-testid="income-estimated">
          {estimated}
        </p>
      )}
      {model.implied.length > 0 && <ImpliedChart model={model} />}
      <SourcesNote model={model} tile="income" subject={income.real ? 'Il reddito dell’anno' : 'Il reddito proiettato'}>
        <span>
          {income.real && 'Il reddito reale è la riga A di dicembre più la riga C. La stima: '}
          Imponibile fino a {periodLabel(projection.lastPeriod)} {eur(projection.progressive)} + {projection.remaining} {projection.remaining === 1 ? 'mese' : 'mesi'} a {eur(projection.ordinary)} (media di {projection.window.map(monthShort).join(', ')}) + tredicesima netta {eur(projection.thirteenthNet)}.
        </span>
      </SourcesNote>
    </div>
  );
}

function ImpliedChart({ model }: { model: Extract<FiscalYearModel, { status: 'ok' }> }) {
  const pts = model.implied;
  const names = incomeThresholdLabels(model.params);
  const W = 800;
  const H = 240;
  const l = 48;
  const r = W - 110;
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
  // The gap between the two lines, in grey: one polygon per run of months where both exist.
  const runs: { i: number; implied: number; projected: number }[][] = [];
  pts.forEach((p, i) => {
    if (p.implied === null || p.projected === null) return;
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1].i === i - 1) last.push({ i, implied: p.implied, projected: p.projected });
    else runs.push([{ i, implied: p.implied, projected: p.projected }]);
  });
  const area = (run: (typeof runs)[number]) =>
    [...run.map((q) => `${x(q.i)},${y(q.projected)}`), ...[...run].reverse().map((q) => `${x(q.i)},${y(q.implied)}`)].join(' ');
  const lastIdx = pts.length - 1;
  const endProjected = pts[lastIdx]?.projected ?? null;
  const endImplied = pts[lastIdx]?.implied ?? null;
  // The two end labels never sit on each other: the lower line's label goes 13 units down when they are closer than that.
  const yP = endProjected === null ? null : y(endProjected);
  const yI = endImplied === null ? null : y(endImplied);
  const apart = yP !== null && yI !== null && Math.abs(yP - yI) < 13 ? 13 - Math.abs(yP - yI) : 0;
  const impliedBelow = yP !== null && yI !== null && yI >= yP;
  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Reddito implicito nelle detrazioni di ogni mese, contro il reddito proiettato con i cedolini fino a quel mese">
        {model.thresholds.map((t, i) => (
          <g key={t}>
            <line x1={l} x2={r} y1={y(t)} y2={y(t)} stroke="var(--muted-foreground)" strokeDasharray="4 4" opacity={0.55} />
            <text x={l + 4} y={y(t) - 4} fontSize={10.5} fill="var(--muted-foreground)" stroke="var(--card)" strokeWidth={3} paintOrder="stroke">
              {t / 1000}k · {names[i] ?? ''}
            </text>
          </g>
        ))}
        {runs.map((run) => (
          <polygon key={run[0].i} points={area(run)} fill="var(--muted-foreground)" opacity={0.18} />
        ))}
        <polyline fill="none" stroke="var(--foreground)" strokeWidth={2.5} opacity={0.8} points={line((p) => p.implied)} />
        <polyline fill="none" stroke="var(--chart-1)" strokeWidth={2.5} points={line((p) => p.projected)} />
        {yP !== null && (
          <text x={x(lastIdx) + 8} y={yP + 4 + (impliedBelow ? 0 : apart)} fontSize={11} fill="var(--chart-1)">
            proiettato
          </text>
        )}
        {yI !== null && (
          <text x={x(lastIdx) + 8} y={yI + 4 + (impliedBelow ? apart : 0)} fontSize={11} fill="var(--foreground)">
            implicito
          </text>
        )}
        {pts.map((p, i) => (
          <text key={p.period} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
            {monthShort(p.period)}
          </text>
        ))}
      </svg>
      {pts.some((p) => p.implied !== null && !p.consistent) && (
        <p className="mt-1 text-[12px] text-muted-foreground">In alcuni mesi le due detrazioni non danno lo stesso reddito: il grafico usa quella dell’ulteriore detrazione.</p>
      )}
    </div>
  );
}

// ─────────────────────────────── Marginale ───────────────────────────────

function MarginalBody({ model, onAskResidence }: { model: Extract<FiscalYearModel, { status: 'ok' }>; /** Absent in a closed year: the snapshot does not move. */ onAskResidence?: () => void }) {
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
          {onAskResidence ? (
            <button type="button" onClick={onAskResidence} className="text-right text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground">
              non calcolate: indica la residenza
            </button>
          ) : (
            <span className="text-right text-muted-foreground">non calcolate: la residenza non era indicata</span>
          )}
        </div>
      ) : (
        <Line label="Addizionali" value={n2z(kept.surtaxes)} />
      )}
      <div className="flex justify-between gap-3 border-t border-foreground py-1.5 font-semibold" data-testid="marginal-gone">
        <span>Vanno via</span>
        <span className="whitespace-nowrap tabular-nums">{n2z(goneOfHundred(kept))}</span>
      </div>
      <SourcesNote
        model={model}
        tile="marginal"
        subject="La marginale"
        before={<span>Su 100 € lordi in più: la somma delle righe è ciò che va via, il resto è tuo.</span>}
      >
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
      </SourcesNote>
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

/** The tile's aside: where the residence is, the «stima» chip once, the pencil that changes it (U4). */
function SurtaxAside({ model, year, onEdit }: { model: Extract<FiscalYearModel, { status: 'ok' }>; year: number; onEdit(): void }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-x-1.5">
      {model.residence && <span>{model.residence.municipality} · residenza {year}</span>}
      <Stima />
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Cambia la residenza al 1° gennaio ${year}`}
        title={`Cambia la residenza al 1° gennaio ${year}`}
        className="-my-2 flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring desktop:h-8 desktop:w-8"
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

function SurtaxBody({ model, year, onAskResidence }: { model: Extract<FiscalYearModel, { status: 'ok' }>; year: number; /** Absent in a closed year. */ onAskResidence?: () => void }) {
  const s = model.surtaxes;
  if (s.status === 'noResidence' && !onAskResidence) {
    return (
      <p className="m-0 text-[13.5px]" data-testid="surtax-no-residence">
        Alla chiusura la residenza al 1° gennaio {year} non era indicata: le rate del {year + 1} non si sono stimate.
      </p>
    );
  }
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
      <p className="m-0 text-[14px]" data-testid="surtax-sentence">
        {describeSurtaxPlan(s, year)}
      </p>
      <p className="mt-1 text-[12.5px] text-muted-foreground">
        Regionale {year}{model.residence ? ` · ${model.residence.region}` : ''} {eur(s.regional)} · comunale {year}{model.residence ? ` · ${model.residence.municipality}` : ''} {eur(s.municipal)} · acconto comunale {year + 1} {eur(s.nextAdvance)}.
      </p>
      <ul className="m-0 mt-3 grid list-none grid-cols-4 gap-x-2 gap-y-2.5 p-0">
        {months.map((p) => {
          const a = amountAt(p);
          return (
            <li key={p} className={cn('text-center', a === 0 && 'opacity-45')}>
              <span className="block text-[11.5px] text-muted-foreground">{monthShort(p)}</span>
              <span className="block text-[13px] font-semibold tabular-nums">{a === 0 ? '—' : <span className="border-b border-dashed border-muted-foreground">{n2(a)}</span>}</span>
            </li>
          );
        })}
      </ul>
      {(s.advanceMunicipality || s.firstYear) && (
        <p className="mt-2 text-[12px] text-muted-foreground">
          {s.advanceMunicipality ? `Acconto al comune di ${s.advanceMunicipality}, la tua residenza al 1° gennaio ${year + 1}.` : ''}
          {s.firstYear ? ` Primo anno di lavoro: nel ${year} non si trattengono addizionali né acconto, quelle del ${year} si pagano nel ${year + 1}.` : ''}
        </p>
      )}
      <SourcesNote
        model={model}
        tile="surtaxes"
        subject="Le addizionali"
        summaryTestId="surtax-source"
        summaryExtra={
          model.residence?.preset?.presumed ? (
            <span className="ml-1.5 rounded-full border border-warning-border bg-warning px-2 py-0.5 text-[11.5px] text-warning-foreground" data-testid="surtax-presumed" title="Il comune non ha ancora una delibera per l’anno: vale l’ultima.">
              presunto
            </span>
          ) : undefined
        }
      />
    </div>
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

/** R8 in an open year: the instalments against the payslips of N+1; without a residence, the button that asks for it. */
function OpenInstallments({ installments, model, onAskResidence }: { installments: InstallmentsComparison; model: OkFiscalYear; onAskResidence(): void }) {
  return (
    <>
      <SurtaxInstallmentsBody comparison={installments} closed={false} wide={false} source={installmentsSource(model, null)} />
      {!installments.hasPlan && (
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onAskResidence}>
          Indica la residenza
        </Button>
      )}
    </>
  );
}

// ─────────────────────────────── Anno chiuso (§ 20.4 R10, R11) ───────────────────────────────

/** D-BP55: «Riapri» asks in the row, never in a dialog: the first click arms, the second deletes the snapshot. */
function ReopenControl({ uid, year, isDemo, withCu = false }: { uid: string; year: number; isDemo: boolean; /** R9: the CU's figures go with the snapshot. */ withCu?: boolean }) {
  const reopen = useReopenYear(uid);
  const ref = useRef<HTMLButtonElement>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, () => reopen.mutateAsync(year));
  return (
    <span className="inline-flex items-center gap-2">
      {armed && (
        <span className="text-[13px]" role="status">
          {withCu ? `Riapri il ${year}? Le cifre fissate e le cifre della CU scritte si perdono.` : `Riapri il ${year}? Le cifre fissate si perdono.`}
        </span>
      )}
      <Button
        ref={ref}
        type="button"
        variant="outline"
        size="sm"
        onClick={onClick}
        onBlur={onBlur}
        disabled={isDemo || reopen.isPending}
        className={cn('h-8 rounded-full px-3', armed && 'border-foreground')}
        data-testid="reopen-year"
      >
        Riapri
      </Button>
    </span>
  );
}

const SUMMARY_HINTS: Partial<Record<YearSummaryField, (year: number) => string>> = {
  taxable: () => 'imponibile IRPEF dell’anno',
  deductions: () => 'lavoro dipendente e ulteriore detrazione',
  withheld: () => 'prima del conguaglio',
  regionalWithheld: (y) => `saldo del ${y - 1}`,
  municipalWithheld: (y) => `saldo del ${y - 1}`,
};

/** The Riepilogo's rows that have a point on the CU sintetica (D-BP57); the others show «—» in the CU column. */
const CU_OF_ROW: Partial<Record<YearSummaryField, CuField>> = {
  taxable: 'taxable',
  grossTax: 'grossTax',
  deductions: 'deductions',
  netTax: 'netTax',
  municipalAdvance: 'municipalAdvance',
};

/**
 * R4, R9, R11: the year «as the CU», read from the payslips at the closing. With the CU's figures typed, two more columns: the
 * CU and the gap (cu − cedolini, to the cent); below 640px they go on a line under the row.
 */
function SummaryTile({ closed, model, fixedOn, cuRows, onWriteCu, isDemo }: { closed: ClosedTaxYear; model: OkFiscalYear; fixedOn: string; cuRows: readonly CuComparisonRow[]; onWriteCu(): void; isDemo: boolean }) {
  const { summary } = closed;
  const year = model.year;
  const byField = new Map(cuRows.map((r) => [r.field, r]));
  const withCu = cuRows.some((r) => cuSpecOf(r.field).group === 'summary');
  const cols = withCu ? 'sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]' : 'sm:grid-cols-[minmax(0,1fr)_auto]';
  return (
    <Tile eyebrow="Riepilogo dell’anno" aside={<Fixed on={fixedOn} />} className="w-full">
      <div className="text-[13.5px]" data-testid="year-summary">
        <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 pb-1 text-right text-[12px] text-muted-foreground', cols)}>
          <span />
          <span className="w-[112px]">Dai cedolini</span>
          {withCu && <span className="hidden w-[112px] sm:block">CU</span>}
          {withCu && <span className="hidden w-[64px] sm:block">Scarto</span>}
        </div>
        <ul className="m-0 list-none p-0">
          {YEAR_SUMMARY_ROWS.map(({ field, label }) => {
            const value = summary.rows[field];
            const isSettlement = field === 'settlement';
            const favour = -value;
            const hint = isSettlement ? summary.settlementMonth : SUMMARY_HINTS[field]?.(year);
            const cuField = CU_OF_ROW[field];
            const cu = cuField ? byField.get(cuField) : undefined;
            const cuHint = withCu && cuField ? `CU ${cuSpecOf(cuField).points}` : null;
            return (
              <li
                key={field}
                data-field={field}
                className={cn(
                  'grid min-h-[44px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 border-b border-border py-2 last:border-b-0',
                  cols,
                  field === 'netTax' && 'border-t border-t-foreground font-semibold',
                )}
              >
                <span className="min-w-0">
                  {label(year)}
                  {(hint || cuHint) && <span className="block text-[12px] font-normal text-muted-foreground">{[hint, cuHint].filter(Boolean).join(' · ')}</span>}
                </span>
                <span className={cn('w-[112px] whitespace-nowrap text-right tabular-nums', isSettlement && toCentsSafe(favour) > 0 && 'text-positive')}>
                  {isSettlement ? favourGrouped(favour) : eurGrouped(value)}
                </span>
                {withCu && (
                  <span className="hidden w-[112px] whitespace-nowrap text-right tabular-nums sm:block" data-testid="cu-value">
                    {cu ? eurGrouped(cu.cu) : <span className="text-muted-foreground">—</span>}
                  </span>
                )}
                {withCu && (
                  <span className={cn('hidden w-[64px] whitespace-nowrap text-right tabular-nums sm:block', cu?.gap && toCentsSafe(cu.gap) !== 0 && 'font-semibold')} data-testid="cu-gap">
                    {cu && cu.gap !== null ? signed(cu.gap) : ''}
                  </span>
                )}
                {cu && (
                  <span className="col-span-2 text-right text-[12px] text-muted-foreground sm:hidden" data-testid="cu-line">
                    CU {eurGrouped(cu.cu)}
                    {cu.gap !== null ? ` · scarto ${signed(cu.gap)}` : ''}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-3">
          <p className="m-0 text-[12.5px] text-muted-foreground" data-testid="cu-typed">
            {closed.cuTypedAt ? `Cifre della CU scritte da te il ${formatClosedDate(closed.cuTypedAt)}.` : 'Con la CU in mano, scrivine le cifre: la pagina le confronta al centesimo.'}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onWriteCu} disabled={isDemo} data-testid="cu-open">
            {closed.cu && Object.keys(closed.cu).length > 0 ? 'Correggi le cifre della CU' : 'Scrivi le cifre della CU'}
          </Button>
        </div>
        <FixedSources closed={closed} model={model} />
      </div>
    </Tile>
  );
}

const toCentsSafe = (n: number) => Math.round(n * 100);
/** The Riepilogo reads as a statement: every figure grouped, «7.200,00 €» (it-IT leaves four digits ungrouped by default). */
const eurGrouped = (n: number) =>
  new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(n);
const favourGrouped = (favour: number) => (toCentsSafe(favour) === 0 ? eurGrouped(0) : `${favour > 0 ? '+' : '−'}${eurGrouped(Math.abs(favour))}`);

/** D-BP53: the rules a closed year was fixed with, in the Riepilogo's «Fonti e calcolo». */
function FixedSources({ closed, model }: { closed: ClosedTaxYear; model: OkFiscalYear }) {
  const later = closed.summary.settlementPeriods.filter((p) => !p.startsWith(`${model.year}-`));
  return (
    <TileMethodNote
      summary={<span data-testid="year-summary-source">Dai cedolini: righe A e C del cedolino di dicembre {model.year}{later.length > 0 ? `, riga C di ${describeLaterPeriods(later)}` : ''}.</span>}
      actionLabel="Fonti e calcolo"
      subject="Il riepilogo dell’anno"
      className="mt-3"
    >
      <span>
        Reddito, IRPEF lorda e detrazioni sono i progressivi della riga A di dicembre; l’ulteriore detrazione pagata nei mesi si aggiunge alle detrazioni. La trattenuta nei mesi è l’IRPEF di ogni cedolino senza conguaglio; l’IRPEF netta è la trattenuta più il conguaglio. Le addizionali sono quelle stampate nei cedolini dell’anno.
      </span>
      <span data-testid="closed-rules">
        Chiuso il {formatClosedDate(closed.closedAt)} con i parametri IRPEF {model.params.year} verificati il {isoDay(closed.paramsVerifiedOn)}
        {closed.userCorrected ? ', con le tue correzioni' : ''}
        {closed.residenceLabel ? `, residenza ${closed.residenceLabel}` : ''}
        {closed.surtaxDataUpdatedOn ? ` (aliquote aggiornate al ${isoDay(closed.surtaxDataUpdatedOn)})` : ''}, versione dei calcoli {closed.engineVersion}.
      </span>
    </TileMethodNote>
  );
}

function SettlementLine({ label, hint, value, testId }: { label: string; hint: string; value: number; testId: string }) {
  return (
    <li className="flex min-h-[44px] items-center justify-between gap-3 border-b border-border py-2" data-testid={testId}>
      <span className="min-w-0">
        {label}
        <span className="block text-[12px] text-muted-foreground">{hint}</span>
      </span>
      <span className={cn('whitespace-nowrap font-semibold tabular-nums', toCentsSafe(value) > 0 && 'text-positive')}>{formatFavour(value)}</span>
    </li>
  );
}

/** R11: the Conguaglio of a closed year, four columns wide: the November estimate, the saldo withheld, the gap, the causes as they were. */
function ClosedSettlementBody({ model, fixedOn }: { model: OkFiscalYear; fixedOn: string }) {
  const { comparison } = model;
  // § 21.5 R10: a year closed after DB2 keeps the causes of the saldo as printed; one closed before keeps November's.
  const causes = model.actual?.causes ?? model.causes;
  // D-BP82: a snapshot that kept December's IRPEF apart shows the two parts under the causes.
  const parts = model.actual ? splitSaldo(model.actual.december, model.actual.breakdown.decemberTax) : splitSaldo(model.estimate?.december ?? 0, model.breakdown?.decemberTax);
  const compared = comparedFigures(model);
  if (!comparison || !compared) return <p className="m-0 text-[13.5px] text-muted-foreground">Senza i cedolini fino a novembre non c’era una stima da confrontare.</p>;
  const { estimate, real, gap } = compared;
  return (
    <div className="text-[13.5px]" data-testid="closed-settlement">
      <ul className="m-0 list-none p-0">
        <SettlementLine label="Stima" hint={compared.basis === 'conguaglio' ? 'il conguaglio, sui cedolini fino a novembre' : 'sui cedolini fino a novembre'} value={estimate} testId="closed-settlement-estimate" />
        <SettlementLine
          label="Reale"
          hint={comparison.laterPeriods.length > 0 ? `dicembre e ${describeLaterPeriods(comparison.laterPeriods)}` : 'dal cedolino di dicembre'}
          value={real}
          testId="closed-settlement-real"
        />
        <li className="flex min-h-[44px] items-center justify-between gap-3 border-t border-foreground py-2 text-[16px] font-semibold" data-testid="closed-settlement-gap">
          <span>Scarto</span>
          <span className="tabular-nums">{formatFavour(gap)}</span>
        </li>
      </ul>
      <p className="m-0 mt-1">{describeEstimateGap(gap)}</p>
      {causes.length > 0 && (
        <>
          <p className="mb-0 mt-3 text-[12.5px] text-muted-foreground">{model.actual ? 'Le cause del saldo reale' : 'Le cause come erano a novembre'}</p>
          <ul className="m-0 list-none p-0">
            {causes.map((c) => (
              <li key={c.id} className="flex justify-between gap-3 border-b border-border py-1.5 last:border-b-0">
                <span>{c.label}</span>
                <span className={cn('whitespace-nowrap tabular-nums', toCentsSafe(c.favour) > 0 && 'text-positive')}>{formatFavour(c.favour)}</span>
              </li>
            ))}
            {parts && <SplitRows parts={parts} />}
          </ul>
        </>
      )}
      <p className="mb-0 mt-3 text-[12px] text-muted-foreground">Il saldo è l’IRPEF di dicembre più il conguaglio. Fissato il {fixedOn}.</p>
    </div>
  );
}

/** R8: «Rate delle addizionali nel {N+1}» once a payslip of N+1 exists; before it, the Addizionali of the year after. */
const ratesEyebrow = (year: number) => `Rate delle addizionali nel ${year + 1}`;

/** «Previste con Bari · Puglia, aliquote aggiornate al 09/12/2026.», the plan's source in one line. */
function installmentsSource(model: OkFiscalYear, closed: ClosedTaxYear | null): string {
  const r = model.residence;
  if (!r) return 'Nessuna previsione: la residenza non è indicata.';
  const when = r.preset ? `, aliquote aggiornate al ${isoDay(r.preset.updatedOn)}` : ', aliquote scritte da te';
  return `${closed ? 'Previste alla chiusura' : 'Previste'} con ${r.municipality} · ${r.region}${when}.`;
}

function ClosedFiscalYear({ model, closed, view, year, payslips, uid, isDemo }: Props & { model: OkFiscalYear; closed: ClosedTaxYear }) {
  const withRates = hasNextYearPayslip(payslips, year);
  const rows = useMemo(
    () => CLOSED_ROWS.map((r) => (r.id === CLOSED_SECTIONS.surtaxes && withRates ? { ...r, eyebrow: ratesEyebrow(year) } : r)),
    [withRates, year],
  );
  const sections = useMobileSections({ route: 'buste-paga', tab: 'anno', sections: rows });
  const installments = useMemo(() => compareSurtaxInstallments(model.surtaxes, payslips, year), [model.surtaxes, payslips, year]);
  const cuRows = useMemo(() => compareCu(closed.cu, appCuFigures(closed, model.surtaxes)), [closed, model.surtaxes]);
  const [cuRun, setCuRun] = useState(0);
  const [cuOpen, setCuOpen] = useState(false);
  const askCu = () => {
    setCuRun((n) => n + 1);
    setCuOpen(true);
  };
  const verdict = useMemo(() => buildClosedVerdict(closed, model), [closed, model]);
  const strip = useMemo(() => selectClosedStrip(closed, model), [closed, model]);
  const fixedOn = formatClosedDate(closed.closedAt);
  const changed = view.changes ? describeChangedSinceClosing(view.changes, closed.closedAt, year) : null;

  const openFromStrip = (id: string) => {
    if (!CLOSED_TILE_TARGETS.includes(id)) return sections.reveal(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  const gap = comparedFigures(model)?.gap ?? null;

  return (
    <div className="space-y-4" data-testid="closed-year">
      <div className="pt-1">
        <PageVerdict
          verdict={verdict}
          ariaLabel="Verdetto sull’anno fiscale"
          strip={<VerdictStrip figures={strip} onOpen={openFromStrip} eyebrows={{ ...sections.eyebrows, [CLOSED_SECTIONS.summary]: 'il riepilogo' }} />}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border bg-card px-3 py-1 text-[12.5px]" data-testid="closed-chip">
            Chiuso il {fixedOn}
          </span>
          <ReopenControl uid={uid} year={year} isDemo={isDemo} withCu={!!closed.cu && Object.keys(closed.cu).length > 0} />
        </div>
      </div>

      {changed && (
        <p className={cn(NOTICE_CLASS, 'm-0 max-w-[1040px]')} data-testid="closed-changed" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{changed}</span>
        </p>
      )}

      <div className={GRID}>
        <div id={CLOSED_SECTIONS.summary} className={cn(TILE_CELL_CLASS, 'scroll-mt-24 desktop:col-span-8')}>
          <SummaryTile closed={closed} model={model} fixedOn={fixedOn} cuRows={cuRows} onWriteCu={askCu} isDemo={isDemo} />
        </div>
        <PageRest sections={sections} className={REST_CELL_CLASS} />
        <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
          <Tile
            eyebrow="Conguaglio: stima e reale"
            aside={<Fixed on={fixedOn} />}
            asideWhenClosed={gap === null ? undefined : `${formatFavour(gap)} sulla stima`}
            collapse={sections.collapse(CLOSED_SECTIONS.settlement)}
          >
            <ClosedSettlementBody model={model} fixedOn={fixedOn} />
          </Tile>
        </div>
        <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-12')}>
          <Tile
            eyebrow={withRates ? ratesEyebrow(year) : 'Addizionali dell’anno dopo'}
            aside={
              <span className="flex flex-wrap items-center justify-end gap-x-1.5">
                {!withRates && model.residence && <span>{model.residence.municipality} · residenza {year}</span>}
                <Fixed on={fixedOn} />
              </span>
            }
            asideWhenClosed={withRates ? answerInstallments(installments) : answerSurtaxes(model.surtaxes, year)}
            collapse={sections.collapse(CLOSED_SECTIONS.surtaxes)}
          >
            {withRates ? (
              <SurtaxInstallmentsBody
                comparison={installments}
                closed
                wide
                source={installmentsSource(model, closed)}
                cuRows={cuRows.filter((r) => cuSpecOf(r.field).group === 'rates')}
              />
            ) : (
              <SurtaxBody model={model} year={year} />
            )}
          </Tile>
        </div>
        <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-8')}>
          <Tile eyebrow="Reddito: come ti vede il sistema paghe" aside={<Fixed on={fixedOn} />} asideWhenClosed={answerIncome(model.impliedNow, shownIncome(model).value, shownIncome(model).real)} collapse={sections.collapse(CLOSED_SECTIONS.income)}>
            <RedditoBody model={model} />
          </Tile>
        </div>
        <div className={cn(TILE_ROW_CELL_CLASS, 'desktop:col-span-4')}>
          <Tile eyebrow="Marginale" aside={<>su 100 € in più <Fixed on={fixedOn} /></>} asideWhenClosed={answerMarginal(model.kept.kept)} collapse={sections.collapse(CLOSED_SECTIONS.marginal)}>
            <MarginalBody model={model} />
          </Tile>
        </div>
      </div>
      {cuRun > 0 && <CuFiguresDialog fallback={null} key={cuRun} open={cuOpen} onClose={() => setCuOpen(false)} uid={uid} year={year} saved={closed.cu} isDemo={isDemo} />}
    </div>
  );
}
