// components/pdf/sections/PerformanceSection.tsx
// Rendimenti: how the portfolio performed, and against how much risk — on the SAME base as the
// Rendimenti page (`resolvePerformanceBase` in pdfDataService), named on the scope line.

import { estimateNotice, incomeNoticeSentence } from '@/lib/utils/performanceNotices';
import { PDFPage, PDFSection, PDFMetrics, PDFNote, type PDFMetric } from '../primitives/PDFTile';
import type { PerformanceData } from '@/types/pdf';
import type { PeriodMonth } from '@/types/performance';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { dayAndMonth, upToDay } from '@/lib/utils/performanceNarrative';
import { describePerformanceSection, PDF_SECTION_TITLES } from '@/lib/utils/pdfNarrative';

interface PerformanceSectionProps {
  data: PerformanceData;
  reportScope: string;
}

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);

/**
 * A percentage that may be unknown.
 *
 * `null` is not zero: a metric the window cannot support prints «N/D», never «0,00%». The
 * distinction matters most on drawdown, where a zero would read as "never fell".
 */
function pct(value: number | null | undefined, decimals = 2): string {
  return value === null || value === undefined ? 'N/D' : `${formatPercentageIt(value, decimals)}`;
}

function signedPct(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'N/D';
  return `${value >= 0 ? '+' : '−'}${formatPercentageIt(Math.abs(value), 2)}`;
}

function sign(value: number | null | undefined): PDFMetric['sign'] {
  if (value === null || value === undefined) return undefined;
  return value >= 0 ? 'positive' : 'negative';
}

/** A duration in months, as years and months. */
function months(count: number | null): string {
  if (count === null) return 'N/D';
  const years = Math.floor(count / 12);
  const rest = count % 12;
  if (years === 0) return `${rest} ${rest === 1 ? 'mese' : 'mesi'}`;
  if (rest === 0) return `${years} ${years === 1 ? 'anno' : 'anni'}`;
  return `${years}a ${rest}m`;
}

/** «03/26». */
function monthLabel(month: PeriodMonth): string {
  return `${String(month.month).padStart(2, '0')}/${String(month.year).slice(-2)}`;
}

/**
 * The Rendimenti section: three blocks — return, risk, context — and a fourth when the
 * portfolio pays dividends.
 *
 * Each block keeps its one-line definition, because these are the report's most technical
 * figures and a reader who cannot tell TWR from IRR cannot use either. The definitions sit
 * under the block as a note rather than under each figure: six subtitles in a grid is noise,
 * one sentence per block is a reading.
 */
export function PerformanceSection({ data, reportScope }: PerformanceSectionProps) {
  const title = PDF_SECTION_TITLES.performance;
  const footerNote = `${title} · ${reportScope}`;
  const { metrics, periodLabel, baseLabel, drawdown, distributions } = data;

  // The day the measure stops at, always printed: with the running month left out it is the end of the last closed one.
  const endDay = data.endDay ?? getItalyDateIso(metrics.endDate);
  // An open drawdown runs to the window's end: the day of the running month's snapshot, or a whole month.
  const windowEnd = data.endDay ? dayAndMonth(data.endDay) : metrics.endMonth ? `${monthLabel(metrics.endMonth)}, fine periodo` : 'fine periodo';

  // The page's channels, already rounded: the pension has its own row, so the two rows add up to the page's total.
  const channelSum = (isPension: boolean) =>
    data.capitalEntered.channels.reduce((sum, channel) => ((channel.key === 'pension') === isPension ? sum + channel.amount : sum), 0);
  const capitalFlow = channelSum(false);
  const pensionFlow = channelSum(true);

  const hasDividendData =
    metrics.yocGross !== null ||
    metrics.yocNet !== null ||
    metrics.currentYield !== null ||
    metrics.currentYieldNet !== null;

  const incomeSentence = incomeNoticeSentence(metrics.incomeReviews);

  const returnMetrics: PDFMetric[] = [
    { label: 'Time-weighted return', value: signedPct(metrics.timeWeightedReturn), sign: sign(metrics.timeWeightedReturn), note: estimateNotice(metrics.estimatedMonths, metrics.numberOfMonths) ?? 'annualizzato, la metrica raccomandata' },
    { label: 'CAGR', value: signedPct(metrics.cagr), sign: sign(metrics.cagr), note: 'i versamenti nel capitale iniziale' },
    // The denominator IS the first month's capital: a note saying «versato» here was false (2026-09-07).
    { label: 'ROI totale', value: signedPct(metrics.roi), sign: sign(metrics.roi), note: 'sul capitale iniziale' },
    { label: 'Money-weighted (IRR)', value: signedPct(metrics.moneyWeightedReturn), sign: sign(metrics.moneyWeightedReturn), note: 'tiene conto di quando hai versato' },
  ];

  const riskMetrics: PDFMetric[] = [
    { label: 'Volatilità', value: pct(metrics.volatility), note: 'deviazione standard annualizzata' },
    { label: 'Sharpe ratio', value: metrics.sharpeRatio !== null ? metrics.sharpeRatio.toFixed(2).replace('.', ',') : 'N/D', note: 'rendimento per unità di rischio' },
    { label: 'Massimo drawdown', value: pct(drawdown?.value), sign: drawdown ? 'negative' : undefined, note: drawdown ? `minimo a ${monthLabel(drawdown.trough)}` : undefined },
    { label: 'Durata del drawdown', value: months(drawdown?.durationMonths ?? null), note: drawdown ? `${monthLabel(drawdown.peak)} - ${drawdown.recovery ? monthLabel(drawdown.recovery) : windowEnd}` : undefined },
    { label: 'Tempo di recupero', value: months(drawdown?.monthsToRecover ?? null), note: drawdown ? (drawdown.recovery ? `${monthLabel(drawdown.trough)} - ${monthLabel(drawdown.recovery)}` : 'non ancora') : undefined },
    { label: 'Durata del periodo', value: months(metrics.numberOfMonths), note: `finestra analizzata, fino ${upToDay(dayAndMonth(endDay))}` },
  ];

  const contextMetrics: PDFMetric[] = [
    {
      label: 'Contributi netti',
      value: euro(metrics.netCashFlow),
      sign: sign(metrics.netCashFlow),
      note: `entrate ${euro(metrics.totalIncome)} · uscite ${euro(metrics.totalExpenses)}`,
    },
    { label: 'Dividendi incassati', value: euro(distributions.gross), note: `lordi, nel periodo · netti ${euro(distributions.net)}` },
    // The pension channel, when the funds are in the base: capital that crossed its boundary and is neutralised like a contribution.
    ...(pensionFlow !== 0 ? [{ label: 'Flussi dei fondi pensione', value: euro(pensionFlow), sign: sign(pensionFlow), note: 'ingresso nella base e versamenti, non rendimento' } satisfies PDFMetric] : []),
    // The measured boundary flows: with a subset base this is what the formulas neutralised, not the savings.
    ...(metrics.flowSource !== 'cashflow' && metrics.measuredFlowMonths > 0
      ? [{ label: 'Capitale entrato nella base', value: euro(capitalFlow), sign: sign(capitalFlow), note: `misurato su ${metrics.measuredFlowMonths} mesi su ${metrics.numberOfMonths} (registro e quantità)` } satisfies PDFMetric]
      : []),
  ];

  const dividendMetrics: PDFMetric[] = [
    { label: 'YOC lordo', value: pct(metrics.yocGross), note: 'sul costo di carico' },
    { label: 'YOC netto', value: pct(metrics.yocNet), note: 'al netto delle imposte' },
    { label: 'Current yield lordo', value: pct(metrics.currentYield), note: 'sul valore di mercato' },
    { label: 'Current yield netto', value: pct(metrics.currentYieldNet), note: 'al netto delle imposte' },
  ];

  return (
    <PDFPage eyebrow="Net Worth Tracker" section={title} footerNote={footerNote}>
      <PDFSection eyebrow={title} scope={`${periodLabel} · ${baseLabel}`} reading={describePerformanceSection(data)} ruled={false}>
        <PDFMetrics items={returnMetrics} perRow={2} />
        {incomeSentence ? <PDFNote>{incomeSentence}</PDFNote> : null}
        <PDFNote>
          Il time-weighted return misura il portafoglio ignorando quando hai versato: è il numero da confrontare con un
          indice. Il money-weighted (IRR) misura il tuo risultato, versamenti compresi.
        </PDFNote>
      </PDFSection>

      <PDFSection eyebrow="Rischio" scope="quanto è oscillato per arrivarci">
        <PDFMetrics items={riskMetrics} />
      </PDFSection>

      <PDFSection eyebrow="Contesto" scope="quanto ci hai messo dentro">
        <PDFMetrics items={contextMetrics} perRow={2} />
        {incomeSentence ? <PDFNote>{`Dividendi incassati: ${incomeSentence}`}</PDFNote> : null}
      </PDFSection>

      {hasDividendData ? (
        <PDFSection eyebrow="Dividendi" scope="rendimenti annualizzati">
          <PDFMetrics items={dividendMetrics} perRow={4} />
          <PDFNote>
            Lo yield on cost si misura sul prezzo che hai pagato, il current yield sul valore di oggi: il primo cresce
            con gli anni, il secondo dice quanto rende comprare adesso.
          </PDFNote>
        </PDFSection>
      ) : null}
    </PDFPage>
  );
}
