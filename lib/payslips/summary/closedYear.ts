/**
 * «Chiudi anno», the snapshot and its reading (doc/buste-paga/README.md § 20.4 R5–R7, R10; D-BP44, D-BP46, D-BP51–D-BP55).
 * Pure: no React, no Firebase. The service writes what `buildClosedYear` returns; the tab draws what `resolveFiscalYearView`
 * answers, which is the snapshot's model when the year is closed and the live model otherwise.
 *
 * SIGNS. The summary keeps the engine's sign (+ = withheld); the screen says it from the person's side (D-BP21 a).
 */
import type { ClosedTaxYear, Payslip, PayslipSettings } from '@/types/payslip';
import type { PageVerdictModel } from '@/lib/utils/narrative';
import type { StripFigure } from '@/lib/utils/verdictStrip';
import { toCents } from '../italianNumber';
import { eur, MONTH_NAMES } from '../payslipNarrative';
import { settlementYearOf } from '../tax/settlement';
import { PAYSLIP_ENGINE_VERSION } from '../tax/version';
import { surtaxesNextYearTotal } from './answers';
import { buildFiscalYear, describeLaterPeriods, FISCAL_STRIP_SECTIONS, type FiscalYearModel } from './fiscalYear';
import { appCuFigures, compareCu, describeCuMatch } from './cuFigures';
import { buildYearSummary, type YearSummary } from './yearSummary';

export type OkFiscalYear = Extract<FiscalYearModel, { status: 'ok' }>;

/** D-BP52: the shape of the snapshot this code writes and knows how to read. */
export const CLOSED_YEAR_SCHEMA = 1 as const;

/** The section ids of a closed year (R11). The Riepilogo is THE tile; the strip lands on it or opens a row. */
export const CLOSED_SECTIONS = {
  summary: 'bustepaga-riepilogo',
  settlement: 'bustepaga-conguaglio-chiuso',
  surtaxes: 'bustepaga-addizionali',
  income: FISCAL_STRIP_SECTIONS.income,
  marginal: FISCAL_STRIP_SECTIONS.marginal,
} as const;

/** The strip ids of a closed year that land on THE tile (the page scrolls to them). */
export const CLOSED_TILE_TARGETS: readonly string[] = [CLOSED_SECTIONS.summary];

/** «18/01/2027»: the day of an ISO instant, in Italy. */
export function formatClosedDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

const periodYear = (period: string) => Number(period.slice(0, 4));

/**
 * The payslips a snapshot of `year` is made of (R6, D-BP54): the year's, plus the later ones whose row C was confirmed as this
 * year's settlement (R1). In order.
 */
export function closingPayslips(payslips: readonly Payslip[], year: number): Payslip[] {
  return payslips
    .filter((p) => periodYear(p.period) === year || (periodYear(p.period) === year + 1 && settlementYearOf(p) === year))
    .sort((a, b) => a.period.localeCompare(b.period) || (a.sequence ?? 1) - (b.sequence ?? 1));
}

/** «Bari · Puglia», «Comune X · Regione (scritto a mano)»; undefined without a residence. */
export function residenceLabelOf(model: OkFiscalYear): string | undefined {
  const r = model.residence;
  if (!r) return undefined;
  return `${r.municipality} · ${r.region}${r.origin === 'manual' ? ' (scritto a mano)' : ''}`;
}

/**
 * R5: the snapshot of `year`, or null when the year cannot be closed (the model is not 'ok', there is no December, or two
 * employers: `buildYearSummary` is null then). `now` is the closing instant.
 */
export function buildClosedYear(model: FiscalYearModel, payslips: readonly Payslip[], year: number, now: Date = new Date()): ClosedTaxYear | null {
  if (model.status !== 'ok' || model.year !== year) return null;
  const summary = buildYearSummary(payslips, year);
  if (!summary) return null;
  const residenceLabel = residenceLabelOf(model);
  const surtaxDataUpdatedOn = model.residence?.preset?.updatedOn;
  return {
    schemaVersion: CLOSED_YEAR_SCHEMA,
    closedAt: now.toISOString(),
    engineVersion: PAYSLIP_ENGINE_VERSION,
    formulaSet: model.params.formulaSet,
    paramsVerifiedOn: model.params.verifiedOn,
    userCorrected: model.userCorrected,
    ...(residenceLabel ? { residenceLabel } : {}),
    ...(surtaxDataUpdatedOn ? { surtaxDataUpdatedOn } : {}),
    payslips: closingPayslips(payslips, year).map((p) => ({ id: p.id, period: p.period, updatedAt: new Date(p.updatedAt).getTime() })),
    model: JSON.stringify(model),
    summary,
  };
}

/** R5: the model a snapshot holds, or null when it cannot be read (another schema, a broken string, not an 'ok' model). */
export function readClosedModel(closed: ClosedTaxYear | undefined | null): OkFiscalYear | null {
  if (!closed || closed.schemaVersion !== CLOSED_YEAR_SCHEMA || typeof closed.model !== 'string') return null;
  try {
    const parsed = JSON.parse(closed.model) as FiscalYearModel;
    return parsed && parsed.status === 'ok' ? parsed : null;
  } catch {
    return null;
  }
}

export interface ChangedSinceClosing {
  /** The periods of the payslips saved after the closing. */
  changed: string[];
  /** The periods of the payslips that were not in the snapshot. */
  added: string[];
  /** The periods of the payslips that were in the snapshot and are gone. */
  removed: string[];
}

/** R6 (D-BP51, D-BP54): what moved among the payslips of a closed year since the snapshot. */
export function changedSinceClosing(closed: Pick<ClosedTaxYear, 'payslips'>, payslips: readonly Payslip[], year: number): ChangedSinceClosing {
  const now = closingPayslips(payslips, year);
  const before = new Map(closed.payslips.map((p) => [p.id, p]));
  const ids = new Set(now.map((p) => p.id));
  const changed: string[] = [];
  const added: string[] = [];
  for (const p of now) {
    const old = before.get(p.id);
    if (!old) added.push(p.period);
    else if (new Date(p.updatedAt).getTime() > old.updatedAt) changed.push(p.period);
  }
  const removed = closed.payslips.filter((p) => !ids.has(p.id)).map((p) => p.period);
  const uniq = (list: string[]) => [...new Set(list)].sort();
  return { changed: uniq(changed), added: uniq(added), removed: uniq(removed) };
}

/** «luglio», «gennaio 2027» for a period outside the year. */
function monthName(period: string, year: number): string {
  const name = MONTH_NAMES[Number(period.slice(5, 7)) - 1] ?? period;
  return periodYear(period) === year ? name : `${name} ${periodYear(period)}`;
}

function listMonths(periods: readonly string[], year: number): string {
  const names = periods.map((p) => monthName(p, year));
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/**
 * R6: the notice under the verdict, or null when nothing moved. «Il cedolino di luglio è cambiato dopo la chiusura. Le cifre qui
 * sotto sono quelle del 18/01/2027: riapri l’anno per rileggerle.» Several months are named, separated by commas.
 */
export function describeChangedSinceClosing(changes: ChangedSinceClosing, closedAt: string, year: number): string | null {
  const parts: string[] = [];
  const say = (periods: string[], one: string, many: string) => {
    if (periods.length === 0) return;
    const plural = periods.length > 1;
    parts.push(`${plural ? 'I cedolini' : 'Il cedolino'} di ${listMonths(periods, year)} ${plural ? many : one} dopo la chiusura.`);
  };
  say(changes.changed, 'è cambiato', 'sono cambiati');
  say(changes.added, 'è stato aggiunto', 'sono stati aggiunti');
  say(changes.removed, 'è stato tolto', 'sono stati tolti');
  if (parts.length === 0) return null;
  return `${parts.join(' ')} Le cifre qui sotto sono quelle del ${formatClosedDate(closedAt)}: riapri l’anno per rileggerle.`;
}

export type CloseProposal = 'none' | 'ready' | 'waitingSettlement';

/**
 * R7 (D-BP46): the proposal under the verdict. `none` when the year is closed, has no December, is not 'ok' or has two
 * employers; `ready` with December and a settlement (a December row C ≠ 0, or a later row C confirmed as this year's);
 * `waitingSettlement` with December and no settlement (the button is there all the same).
 */
export function closeProposal(payslips: readonly Payslip[], year: number, settings: Pick<PayslipSettings, 'closedYears'> | null | undefined, model: FiscalYearModel): CloseProposal {
  if (settings?.closedYears?.[String(year)]) return 'none';
  if (model.status !== 'ok') return 'none';
  const summary = buildYearSummary(payslips, year);
  if (!summary) return 'none';
  return summary.settlementPeriods.length > 0 ? 'ready' : 'waitingSettlement';
}

/** R7: the proposal's words. */
export function describeCloseProposal(proposal: Exclude<CloseProposal, 'none'>, year: number): string {
  return proposal === 'ready'
    ? `Il ${year} ha tutti i cedolini. Chiudilo per fissare queste cifre: non cambieranno più se cambiano i parametri, le aliquote del comune o i calcoli dell’app.`
    : `Il cedolino di dicembre non ha il conguaglio: se arriva a gennaio o febbraio, chiudi il ${year} dopo averlo caricato.`;
}

/** D-BP56: what the dialog says is fixed, one line each; the rules used come last. */
export function describeWhatIsFixed(model: OkFiscalYear, summary: YearSummary): string[] {
  const year = model.year;
  const sources = summary.settlementPeriods.some((p) => periodYear(p) > year)
    ? `righe A di dicembre e C di dicembre e ${describeLaterPeriods(summary.settlementPeriods.filter((p) => periodYear(p) > year))}`
    : 'righe A e C di dicembre';
  const lines = [`Il riepilogo dell’anno, letto dai cedolini (${sources})`];
  if (model.estimate) lines.push('La stima del conguaglio fatta a novembre e le sue cause');
  if (model.surtaxes.status === 'ok') lines.push(`Le rate delle addizionali previste per il ${year + 1}`);
  lines.push('Reddito, sistema paghe e marginale come li vedi ora');
  const residence = model.residence;
  const surtax = residence
    ? residence.preset
      ? `, ${residence.municipality} · ${residence.region} (aliquote aggiornate al ${isoDay(residence.preset.updatedOn)})`
      : `, ${residence.municipality} · ${residence.region} (aliquote scritte da te)`
    : '';
  const corrected = model.userCorrected ? ' con le tue correzioni' : '';
  lines.push(`Le regole usate: parametri IRPEF ${model.params.year}${corrected} (verificati il ${isoDay(model.params.verifiedOn)})${surtax}, versione dei calcoli ${PAYSLIP_ENGINE_VERSION}`);
  return lines;
}

/** '2026-12-08' → '08/12/2026'. */
export function isoDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/**
 * D-BP80: a closed year's conguaglio means what the open year's does (row C less the further deduction's conguaglio), which its
 * snapshot's consuntivo holds. A snapshot without it falls back to the Riepilogo's row C.
 */
function closedConguaglio(closed: ClosedTaxYear, model: OkFiscalYear): number {
  return model.actual?.settlement ?? closed.summary.rows.settlement;
}

/**
 * R10: the verdict of a closed year. «Il 2026 è chiuso: il conguaglio ti ha rimborsato 1.402,10 €.» and «Cifre fissate il
 * 18/01/2027 con i parametri IRPEF 2026 e le aliquote di Bari.»
 */
export function buildClosedVerdict(closed: ClosedTaxYear, model: OkFiscalYear): PageVerdictModel {
  const year = model.year;
  const settlement = closedConguaglio(closed, model);
  const cents = toCents(settlement);
  const headline =
    cents === 0
      ? `Il ${year} è chiuso: il conguaglio non ha mosso niente.`
      : `Il ${year} è chiuso: il conguaglio ti ha ${cents < 0 ? 'rimborsato' : 'trattenuto'} ${eur(Math.abs(settlement))}.`;
  const surtax = model.residence ? ` e le aliquote di ${model.residence.municipality}` : '';
  // R9 (CH3): the CU's sentence follows, once the person has typed its figures.
  const cu = describeCuMatch(compareCu(closed.cu, appCuFigures(closed, model.surtaxes)), year);
  return {
    headline,
    tone: 'neutral',
    sentence: [{ text: `Cifre fissate il ${formatClosedDate(closed.closedAt)} con i parametri IRPEF ${model.params.year}${surtax}.${cu ? ` ${cu}` : ''}`, binding: true }],
  };
}

/** R10: the strip of a closed year below `desktop:`: Conguaglio · IRPEF netta · Reddito · Rate {N+1}. */
export function selectClosedStrip(closed: ClosedTaxYear, model: OkFiscalYear): StripFigure[] {
  const { rows } = closed.summary;
  const cells: StripFigure[] = [
    { label: 'Conguaglio', value: -closedConguaglio(closed, model), format: 'signed-currency', decimals: 2, opens: CLOSED_SECTIONS.settlement },
    { label: 'IRPEF netta', value: rows.netTax, format: 'currency', decimals: 2, opens: CLOSED_SECTIONS.summary },
    { label: 'Reddito', value: rows.taxable, format: 'currency', decimals: 0, opens: CLOSED_SECTIONS.income },
  ];
  const rates = surtaxesNextYearTotal(model.surtaxes);
  cells.push(
    rates === null
      ? { label: `Rate ${model.year + 1}`, value: null, format: 'currency', reason: 'serve la residenza', opens: CLOSED_SECTIONS.surtaxes }
      : { label: `Rate ${model.year + 1}`, value: rates, format: 'currency', decimals: 2, opens: CLOSED_SECTIONS.surtaxes },
  );
  return cells;
}

/** «La stima era 16,78 € più bassa del vero.», from the person's side (+ = a tuo favore). */
export function describeEstimateGap(gapFavour: number): string {
  const cents = toCents(gapFavour);
  if (cents === 0) return 'La stima era giusta al centesimo.';
  return `La stima era ${eur(Math.abs(gapFavour))} più ${cents > 0 ? 'bassa' : 'alta'} del vero.`;
}

export interface FiscalYearView {
  /** What the tab draws: the snapshot's model for a closed year that reads, the live one otherwise. */
  model: FiscalYearModel;
  /** The snapshot, when the year is closed AND it reads. */
  closed: ClosedTaxYear | null;
  /** R5: the year is closed but its snapshot does not read; the live model is drawn with a notice. */
  unreadable: boolean;
  proposal: CloseProposal;
  /** R6: null for an open year. */
  changes: ChangedSinceClosing | null;
}

/** R5–R7: what the Anno fiscale of `year` shows. */
export function resolveFiscalYearView(payslips: readonly Payslip[], year: number, settings: PayslipSettings | null | undefined): FiscalYearView {
  const stored = settings?.closedYears?.[String(year)];
  if (stored) {
    const model = readClosedModel(stored);
    if (model) return { model, closed: stored, unreadable: false, proposal: 'none', changes: changedSinceClosing(stored, payslips, year) };
    return { model: buildFiscalYear(payslips, year, settings ?? undefined), closed: null, unreadable: true, proposal: 'none', changes: null };
  }
  const model = buildFiscalYear(payslips, year, settings ?? undefined);
  return { model, closed: null, unreadable: false, proposal: closeProposal(payslips, year, settings, model), changes: null };
}

/** R5: the notice of a closed year whose snapshot does not read. */
export const unreadableNotice = (year: number) => `La chiusura del ${year} non si legge: riaprila per ricalcolare.`;
