/**
 * The Anno fiscale tab, as numbers and words (doc/buste-paga/README.md § 11.4, D-BP19, D-BP21). Pure: it composes the tax
 * engine of BP4 over the saved payslips of a year and says nothing the engine did not compute.
 *
 * SIGNS. The engine says «+ = withheld» (§ 9.6). The screen says it from the person's side (D-BP21 a): `favour` is the
 * engine's value with the sign turned, so a refund and a cause that lowers the tax are POSITIVE («a tuo favore», `--positive`,
 * with a «+»), and what is owed is negative («da pagare», the ink). The red is never used.
 *
 * DECEMBER. The «saldo di dicembre» is `estimate.december` (§ 9.5): the ordinary IRPEF of December PLUS the settlement.
 * The four rows of § 16.4 R3 (D-BP31) add up to it to the cent: the equity plan, the deductions recovered, December and the
 * thirteenth (which carries December's ordinary IRPEF), rounding and the rest (`rows` are whole cents under the hood).
 */
import type { Payslip, PayslipSettings, TaxYearParams } from '@/types/payslip';
import type { PageVerdictModel } from '@/lib/utils/narrative';
import { toCents } from '../italianNumber';
import { explodePayslip } from './exploded';
import { eur, MONTH_NAMES, periodLabel, wholeEuro } from '../payslipNarrative';
import type { StripFigure } from '@/lib/utils/verdictStrip';
import { impliedIncome } from '../tax/impliedIncome';
import { keptPer100, marginalCurve, marginalJumps, type KeptPer100, type MarginalJump } from '../tax/marginalRate';
import { resolveTaxYear } from '../tax/params';
import { healthRateOf, projectAnnualIncome, sortPayslips, type IncomeProjection, type TaxPayslip } from '../tax/projection';
import { expectedAmounts } from '../expectedLines';
import { buildActualYear, type ActualYear, type DecemberNetComparison } from './actualYear';
import {
  actualDecemberSettlement,
  decemberComparison,
  estimateSettlement,
  laterSettlements,
  withoutPriorSettlement,
  type DecemberComparison,
  type SettlementEstimate,
} from '../tax/settlement';
import { breakdownSettlement, type SettlementBreakdown } from '../tax/settlementBreakdown';
import { surtaxesNextYearTotal } from './answers';
import { estimateSurtaxes, resolveResidence, type ResolvedResidence, type SurtaxResult } from '../tax/surtaxes';

export type CauseId = 'equityPlan' | 'deductions' | 'decemberAndThirteenth' | 'brackets' | 'residual';

export interface SettlementCause {
  id: CauseId;
  label: string;
  hint: string;
  /** The engine's contribution to what is withheld (+ = withheld). */
  engine: number;
  /** From the person's side (D-BP21 a): + = a tuo favore. */
  favour: number;
}

export interface ImpliedPoint {
  period: string;
  /**
   * The income the payroll system assumed (RF-12). When the two deductions agree it is the art. 13 solution compatible with
   * the further deduction; when they do not (`consistent: false`) it is the further deduction's own reading, or art. 13's.
   * Null without days.
   */
  implied: number | null;
  consistent: boolean;
  /** The projection made with the payslips up to that month (RF-11). */
  projected: number | null;
}

export type FiscalYearModel =
  | { status: 'empty' }
  | { status: 'multipleEmployers'; employerIds: string[] }
  | {
      status: 'ok';
      year: number;
      params: TaxYearParams;
      /** Set when the year has no parameter file: the year whose numbers were used. */
      fallbackFrom?: number;
      userCorrected: boolean;
      projection: IncomeProjection;
      /** Null when the last payslip is December's: nothing is left to estimate. */
      estimate: SettlementEstimate | null;
      breakdown: SettlementBreakdown | null;
      causes: SettlementCause[];
      /**
       * With December in hand (RF-16, § 20.4 R3): the November estimate against the settlement withheld, a later row C confirmed
       * as this year's included. Then `estimate`, `breakdown` and `causes` are the ones made with the payslips up to November.
       */
      comparison: DecemberComparison | null;
      /**
       * § 21.5 R10–R11 (D-BP64): with December in hand, the year as printed (the consuntivo, causes and net). Optional: a closed
       * year's snapshot written before DB2 does not carry it, and is drawn as it was.
       */
      actual?: ActualFiscalYear | null;
      implied: ImpliedPoint[];
      impliedNow: number | null;
      /** projected − implied: negative = the payroll system OVERestimates the income (§ 11.4, RF-13). */
      incomeGap: number | null;
      surtaxes: SurtaxResult;
      residence?: ResolvedResidence;
      /** D-BP37: no surtax withheld in the year and no payslip of the year before; the box is proposed in Parametri. */
      firstYearSuggested: boolean;
      kept: KeptPer100;
      curve: KeptPer100[];
      /** The curve's jumps (§ 16.4 R5): drawn as points, never as a slope. */
      jumps: MarginalJump[];
      /** The thresholds of the two deductions, for the chart's dashed lines. */
      thresholds: number[];
    };

/** The consuntivo of § 21.5 R10 with its causes as the tile draws them (same rows, same signs as the estimate's). */
export type ActualFiscalYear = ActualYear & { causes: SettlementCause[] };

const CAUSE_TEXT: Record<Exclude<CauseId, 'residual'>, { label: string; main: string; hint: string }> = {
  equityPlan: {
    label: 'Piano azionario',
    main: 'il piano azionario',
    hint: 'le imposte trattenute sul piano contro l’IRPEF in più che il piano causa per scaglioni',
  },
  deductions: {
    label: 'Detrazioni recuperate',
    main: 'le detrazioni',
    hint: 'le detrazioni ricevute contro quelle dovute sul tuo reddito',
  },
  decemberAndThirteenth: {
    label: 'IRPEF di dicembre e tredicesima',
    main: 'l’IRPEF di dicembre e della tredicesima',
    hint: 'l’IRPEF del mese e la tredicesima, a scaglioni sull’anno intero',
  },
  brackets: {
    label: 'Scaglioni sull’anno intero',
    main: 'gli scaglioni sull’anno intero',
    hint: 'l’IRPEF dell’anno contro quella presa mese per mese, tredicesima compresa',
  },
};

/** The engine's tax payslips: every payslip carries its employer and its sequence. */
const asTax = (p: Payslip): TaxPayslip => p;

/** The settings' overrides for a year, merged by `resolveTaxYear`. */
export function resolveYearParams(year: number, settings?: Pick<PayslipSettings, 'taxOverrides'>) {
  const overrides = settings?.taxOverrides?.[String(year)];
  const resolved = resolveTaxYear(year, overrides);
  return { ...resolved, userCorrected: !!overrides && Object.keys(overrides).length > 0 };
}

/**
 * Rows of the settlement table, in cents (so the sum is exact), then returned as euros. With `decemberTax` (D-BP82) the rows add
 * up to the CONGUAGLIO, December's own IRPEF apart; an older snapshot's add up to the saldo.
 */
export function buildCauses(breakdown: SettlementBreakdown): SettlementCause[] {
  const make = (id: CauseId, label: string, hint: string, euros: number): SettlementCause => {
    const cents = toCents(euros);
    return { id, label, hint, engine: cents / 100, favour: -cents / 100 };
  };
  const hasPlan = toCents(breakdown.planTax) !== 0 || toCents(breakdown.planCost) !== 0;
  const planHint = hasPlan
    ? `trattenuti ${eur(breakdown.planTax)} sul piano, l’IRPEF in più è ${eur(breakdown.planBracketTax)}`
    : CAUSE_TEXT.equityPlan.hint;
  const rows: SettlementCause[] = [
    make('equityPlan', CAUSE_TEXT.equityPlan.label, planHint, breakdown.equityPlan),
    make('deductions', CAUSE_TEXT.deductions.label, CAUSE_TEXT.deductions.hint, breakdown.deductions),
    breakdown.decemberTax === undefined
      ? make('decemberAndThirteenth', CAUSE_TEXT.decemberAndThirteenth.label, CAUSE_TEXT.decemberAndThirteenth.hint, breakdown.decemberAndThirteenth)
      : make('brackets', CAUSE_TEXT.brackets.label, CAUSE_TEXT.brackets.hint, (toCents(breakdown.decemberAndThirteenth) - toCents(breakdown.decemberTax)) / 100),
    make('residual', 'Arrotondamenti e altro', breakdown.unexplained ? 'la stima non spiega questa parte' : '', breakdown.residual),
  ];
  // Without a plan its row is 0,00 by construction: it says nothing. Same for the rounding row (D-BU18): shown only when it
  // prints something, and always with the warning when the estimate leaves a part unexplained.
  return rows.filter((r) => (r.id === 'equityPlan' ? hasPlan : r.id === 'residual' ? toCents(r.engine) !== 0 || breakdown.unexplained : true));
}

/** The worker's health fund rate (§ 16.4 R5): it lives with the engine now (§ 21.5 R7 reads it for the thirteenth). */
export { healthRateOf };

/**
 * D-BP37: the app PROPOSES the first year of work when the year's payslips withheld no surtax (the Esploso's column, which
 * also reads a manual payslip) and there is no payslip of the year before. A proposal only: a missing upload looks the same.
 */
export function suggestFirstYearOfWork(payslips: readonly Payslip[], year: number): boolean {
  const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`));
  if (inYear.length === 0) return false;
  if (payslips.some((p) => p.period.startsWith(`${year - 1}-`))) return false;
  return inYear.every((p) => explodePayslip(p).surtaxes === 0);
}

export function buildFiscalYear(payslips: readonly Payslip[], year: number, settings?: PayslipSettings): FiscalYearModel {
  // § 20.4 R2: a payslip of this year whose row C was confirmed as the year before's counts here without that row.
  const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`)).map(withoutPriorSettlement);
  if (inYear.length === 0) return { status: 'empty' };
  const taxSlips = sortPayslips(inYear.map(asTax));
  const hasDecember = taxSlips.some((p) => p.period === `${year}-12`);

  // D-BP9: with December in hand the estimate shown is the one made with the payslips up to November.
  const expected = expectedAmounts(settings, taxSlips[0]?.employerId);
  const projectionResult = projectAnnualIncome(taxSlips, year, hasDecember ? { upTo: `${year}-11`, expected } : { expected });
  if (projectionResult.status === 'empty') return { status: 'empty' };
  if (projectionResult.status === 'multipleEmployers') {
    return { status: 'multipleEmployers', employerIds: projectionResult.employerIds };
  }
  const projection = projectionResult;
  const { params, fallbackFrom, userCorrected } = resolveYearParams(year, settings);
  // § 16.4 R7: the residence at 1 January of the year; the advance goes to the one at 1 January of the next year, with the
  // rates in force in this year (D.Lgs. 360/1998 art. 1 c. 4), so it is resolved on this year's dataset.
  const residence = resolveResidence(settings?.residenceByYear?.[String(year)], year);
  const advanceResidence = resolveResidence(settings?.residenceByYear?.[String(year + 1)], year);

  const estimate = estimateSettlement(taxSlips, projection, params);
  const breakdown = estimate ? breakdownSettlement(taxSlips, projection, estimate, params) : null;
  const causes = breakdown ? buildCauses(breakdown) : [];
  // R3: the settlement withheld also reads the row C of a later payslip confirmed as this year's (never the projection).
  const comparison = hasDecember ? decemberComparison([...taxSlips, ...laterSettlements(payslips, year)], year, params, {}, expected) : null;
  // R10–R11: the consuntivo, on the payslips as printed; the November estimate beside it.
  const printed = hasDecember ? buildActualYear(inYear, payslips, year, params, estimate) : null;
  const actual: ActualFiscalYear | null = printed ? { ...printed, causes: printed.hasConguaglio ? buildCauses(printed.breakdown) : [] } : null;

  // RF-11, RF-12, RF-13: month by month, what the payroll assumed against what the payslips so far project.
  const mainSlips = taxSlips.filter((p) => (p.sequence ?? 1) === 1);
  const implied: ImpliedPoint[] = mainSlips.map((p) => {
    const im = impliedIncome(p, params);
    const proj = projectAnnualIncome(taxSlips, year, { upTo: p.period });
    const fallback = typeof im?.fromFurther === 'number' ? im.fromFurther : (im?.fromEmployment[0] ?? null);
    return { period: p.period, implied: im?.value ?? fallback, consistent: !!im?.consistent, projected: proj.status === 'ok' ? proj.R : null };
  });
  const lastImplied = [...implied].reverse().find((x) => x.implied !== null)?.implied ?? null;
  const incomeGap = lastImplied === null ? null : projection.R - lastImplied;

  const due = estimate?.due.net ?? 0;
  const paidAdvance = inYear.reduce((s, p) => s + toCents(p.surtaxes.M?.municipalAdvance ?? 0), 0) / 100;
  const surtaxes = estimateSurtaxes(projection.R, due, residence, paidAdvance, params, advanceResidence);
  const ctx = { inpsRate: projection.inpsRate, healthRate: healthRateOf(taxSlips), residence };
  const kept = keptPer100(projection.R, params, ctx);
  const curve = marginalCurve(params, ctx);
  const jumps = marginalJumps(params, ctx);

  return {
    status: 'ok',
    year,
    params,
    fallbackFrom,
    userCorrected,
    projection,
    estimate,
    breakdown,
    causes,
    comparison,
    actual,
    implied,
    impliedNow: lastImplied,
    incomeGap,
    surtaxes,
    residence,
    firstYearSuggested: suggestFirstYearOfWork(payslips, year),
    kept,
    curve,
    jumps,
    thresholds: [params.further.from, params.irpefBrackets[0]?.upTo ?? params.further.from, params.further.fullUpTo, params.employment.bonus.to, params.further.zeroAt]
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b)
      .filter(
      (v, i, all) => all.indexOf(v) === i,
    ),
  };
}

/** The cause that weighs most (largest absolute engine value among the first three rows of § 16.4 R3). */
export function mainCause(causes: readonly SettlementCause[]): SettlementCause | null {
  const three = causes.filter((c) => c.id !== 'residual');
  if (three.length === 0) return null;
  return three.reduce((best, c) => (Math.abs(c.engine) > Math.abs(best.engine) ? c : best));
}

/** «+1.385,32 €» for a favour, «−911,60 €» for what is owed, from the person's side. */
export function formatFavour(favour: number): string {
  const abs = eur(Math.abs(favour));
  if (toCents(favour) === 0) return abs;
  return `${favour > 0 ? '+' : '−'}${abs}`;
}

const round5 = (n: number) => Math.round(n / 5) * 5;
const round100 = (n: number) => Math.round(n / 100) * 100;

/**
 * D-BP21 c: «A dicembre il conguaglio ti rimborserà / tratterrà circa X, soprattutto per {causa}.»
 * The cause is named only when the settlement is moved by it in the same direction as the saldo.
 */
export function buildFiscalVerdict(model: FiscalYearModel): PageVerdictModel {
  if (model.status === 'empty') {
    return {
      headline: 'Nessun cedolino per questo anno.',
      tone: 'neutral',
      sentence: [{ text: 'Carica i cedolini dell’anno: da questi il conguaglio di dicembre si può stimare.' }],
    };
  }
  if (model.status === 'multipleEmployers') {
    return {
      headline: 'Più datori di lavoro nello stesso anno.',
      tone: 'neutral',
      sentence: [{ text: 'La stima del conguaglio vale per un solo datore: con due, il reddito si somma e non lo calcolo.' }],
    };
  }
  const { estimate, causes, comparison, year } = model;
  if (model.actual) return describeActualYear(model.actual, comparison, year, estimate?.conguaglio);
  if (comparison) return describeActualSettlement(comparison, year);
  if (!estimate) {
    return {
      headline: `Il cedolino di dicembre ${year} c’è già.`,
      tone: 'neutral',
      sentence: [{ text: 'Non resta niente da stimare per quest’anno.' }],
    };
  }
  // D-BP82: the headline is the conguaglio alone, as once December is in; the saldo of December is named in the sentence.
  const conguaglio = estimate.conguaglio ?? estimate.december;
  const approx = Math.abs(round5(conguaglio));
  const main = mainCause(causes);
  const sameDirection = main && Math.sign(main.engine) === Math.sign(conguaglio) && Math.abs(main.engine) >= 1;
  const since = `Stima sui cedolini fino a ${periodLabel(model.projection.lastPeriod)}.`;
  return {
    headline:
      approx === 0
        ? 'A dicembre il conguaglio non ti rimborserà né tratterrà quasi niente.'
        : `A dicembre il conguaglio ti ${conguaglio < 0 ? 'rimborserà' : 'tratterrà'} circa ${wholeEuro(approx)}.`,
    tone: 'neutral',
    sentence: [{ text: `${describeMainCause(model, sameDirection ? main : null)}${describeEstimatedSaldo(estimate.december, estimate.decemberTax)} ${since}`, binding: true }],
  };
}

/** D-BP82: « Con l’IRPEF del mese, circa 900 €, il saldo di dicembre è circa 800 € trattenuti.» */
function describeEstimatedSaldo(saldo: number, decemberTax: number | undefined): string {
  if (decemberTax === undefined) return '';
  const tax = `circa ${wholeEuro(Math.abs(round5(decemberTax)))}`;
  const total = Math.abs(round5(saldo));
  const month = decemberTax < 0 ? `${tax} a tuo favore` : tax;
  return total === 0
    ? ` Con l’IRPEF del mese, ${month}, il saldo di dicembre è quasi zero.`
    : ` Con l’IRPEF del mese, ${month}, il saldo di dicembre è circa ${wholeEuro(total)} ${saldo < 0 ? 'rimborsati' : 'trattenuti'}.`;
}

/**
 * Where a later row C arrived (R1), with its article: «il cedolino di gennaio 2027», «i cedolini di gennaio e febbraio 2027»;
 * with `in`: «nel cedolino di gennaio 2027», «nei cedolini di …». Empty without periods.
 */
export function describeLaterPeriods(periods: readonly string[], form: 'the' | 'in' = 'the'): string {
  if (periods.length === 0) return '';
  const months = [...new Set(periods)].sort().map((p) => MONTH_NAMES[Number(p.slice(5, 7)) - 1]);
  const y = periods[0].slice(0, 4);
  const one = months.length === 1;
  const article = form === 'in' ? (one ? 'nel' : 'nei') : one ? 'il' : 'i';
  const list = one ? months[0] : `${months.slice(0, -1).join(', ')} e ${months[months.length - 1]}`;
  return `${article} ${one ? 'cedolino' : 'cedolini'} di ${list} ${y}`;
}

/** D-BP82: the two parts of a saldo (engine sign), or null for an older snapshot that did not keep them apart. */
export function splitSaldo(saldo: number, decemberTax: number | undefined): { conguaglio: number; decemberTax: number } | null {
  if (decemberTax === undefined) return null;
  return { conguaglio: (toCents(saldo) - toCents(decemberTax)) / 100, decemberTax };
}

/** The causes the page shows: the consuntivo's once December is in (§ 21.5 R10), the estimate's before. */
export function shownCauses(model: Extract<FiscalYearModel, { status: 'ok' }>): SettlementCause[] {
  return model.actual?.causes ?? model.causes;
}

/**
 * § 21.5 R13 with D-BP80: with December in hand the verdict is in the past tense and its headline is the conguaglio ALONE (the word
 * means the same as in the Esploso and in a closed year). The saldo of December (conguaglio and the month's IRPEF, the figure that
 * compares with the estimate) is named in the sentence, after the source and before the November estimate (D-BP21 a for the side).
 */
export function describeActualYear(actual: ActualYear, comparison: DecemberComparison | null, year: number, estimatedConguaglio?: number): PageVerdictModel {
  const saldo = actual.december;
  const where = actual.laterPeriods.length > 0 ? `Fra dicembre e ${describeLaterPeriods(actual.laterPeriods)}` : 'A dicembre';
  const conguaglio = actual.settlement;
  // Without a conguaglio the saldo is December's ordinary IRPEF: the headline must not call it a settlement.
  const headline = !actual.hasConguaglio
    ? toCents(saldo) === 0
      ? 'A dicembre non ti hanno trattenuto IRPEF e non c’è conguaglio.'
      : `A dicembre ti hanno ${saldo < 0 ? 'rimborsato' : 'trattenuto'} ${eur(Math.abs(saldo))} di IRPEF, senza conguaglio.`
    : toCents(conguaglio) === 0
      ? `${where} il conguaglio non ti ha né rimborsato né trattenuto niente.`
      : `${where} il conguaglio ti ha ${conguaglio < 0 ? 'rimborsato' : 'trattenuto'} ${eur(Math.abs(conguaglio))}.`;
  const saldoText = actual.hasConguaglio ? describeSaldo(saldo, conguaglio) : '';
  const source = actual.laterPeriods.length > 0 ? `Consuntivo dai cedolini di dicembre ${year} e ${describeLaterPeriods(actual.laterPeriods)}.` : `Consuntivo dal cedolino di dicembre ${year}.`;
  const sideOf = (n: number) => (toCents(n) === 0 ? eur(0) : `${eur(Math.abs(n))} ${n < 0 ? 'a tuo favore' : 'da pagare'}`);
  const estimateText = !comparison
    ? ''
    : estimatedConguaglio === undefined
      ? ` La stima di novembre ${saldoText ? 'per il saldo ' : ''}diceva ${sideOf(comparison.estimate)}.`
      : ` La stima di novembre diceva: conguaglio ${sideOf(estimatedConguaglio)}, saldo ${sideOf(comparison.estimate)}.`;
  return { headline, tone: 'neutral', sentence: [{ text: `${source}${saldoText}${estimateText}`, binding: true }] };
}

/**
 * D-BP80: «Saldo di dicembre: 350,00 € trattenuti, cioè 450,00 € di IRPEF del mese meno i 100,00 € di conguaglio.» Empty when the
 * saldo and the conguaglio are the same figure: the headline has already said it.
 */
function describeSaldo(saldo: number, conguaglio: number): string {
  const irpef = (toCents(saldo) - toCents(conguaglio)) / 100;
  if (toCents(irpef) === 0) return '';
  const amount = (n: number) => eur(Math.abs(n));
  if (toCents(conguaglio) === 0) return ` Saldo di dicembre: ${amount(saldo)} ${saldo < 0 ? 'rimborsati' : 'trattenuti'}, tutti di IRPEF del mese.`;
  const month = `${amount(irpef)} di IRPEF del mese${irpef < 0 ? ' a tuo favore' : ''}`;
  if (toCents(saldo) === 0) return ` Saldo di dicembre: zero, perché il conguaglio e i ${month} si compensano.`;
  const head = ` Saldo di dicembre: ${amount(saldo)} ${saldo < 0 ? 'rimborsati' : 'trattenuti'}, cioè`;
  // An ordinary month withholds; a conguaglio that refunds more than that leads the account.
  if (irpef > 0 && conguaglio < 0) return saldo > 0 ? `${head} ${month} meno i ${amount(conguaglio)} di conguaglio.` : `${head} i ${amount(conguaglio)} di conguaglio meno ${month}.`;
  if (irpef > 0) return `${head} ${month} più i ${amount(conguaglio)} di conguaglio.`;
  // A month that refunds (rare): each part says its own side.
  return `${head} ${amount(conguaglio)} di conguaglio ${conguaglio < 0 ? 'a tuo favore' : 'da pagare'} e ${month}.`;
}

/**
 * § 21.5 R13: the account of the consuntivo, «Il conto: IRPEF dell’anno 6.216,96 € − già trattenuta prima di dicembre 5.868,74 € =
 * −348,22 € da pagare.» From the person's side, as the estimate's (AF2).
 */
export function describeActualAccount(actual: ActualYear): string {
  const favour = -actual.december;
  const side = toCents(favour) >= 0 ? 'a tuo favore' : 'da pagare';
  return `Il conto: IRPEF dell’anno ${eur(actual.due.net)} − già trattenuta prima di dicembre ${eur(actual.borne)} = ${formatFavour(favour)} ${side}.`;
}

/** «stimato 5.473,35 € · reale 3.593,51 € · −1.879,84 €»: December's net in one line (R11). */
export function describeNetLine(net: DecemberNetComparison): { estimated: string; real: string; gap: string } {
  return { estimated: eur(net.estimated), real: eur(net.real), gap: formatFavour(net.gap) };
}

/**
 * R11: why the net differs, one item after the other with its sign: «Perché: IRPEF e conguaglio −1.747,01 € · Cong Sell To Cover
 * Lecoip (9R62) −100,00 € · …». The items add up to the gap to the cent; null when the estimate was right to the cent.
 */
export function describeNetGap(net: DecemberNetComparison): string | null {
  if (net.items.length === 0) return null;
  return `Perché: ${net.items.map((i) => `${i.label} ${formatFavour(i.gap)}`).join(' · ')}.`;
}

/**
 * CH-U1 (§ 20.3, § 20.4 R3): with December in hand the verdict says what was withheld, not what will be. The saldo is December's
 * IRPEF plus the settlement (as the estimate, so the two compare), with a later row C confirmed as this year's; the sentence
 * says the November estimate and the gap, from the person's side (D-BP21 a).
 */
function describeActualSettlement(comparison: DecemberComparison, year: number): PageVerdictModel {
  const { actual, estimate, difference, laterPeriods } = comparison;
  const verb = toCents(actual) < 0 ? 'ti hanno rimborsato' : 'ti hanno trattenuto';
  const where = laterPeriods.length > 0 ? `Fra dicembre ${year} e ${describeLaterPeriods(laterPeriods)}` : `A dicembre ${year}`;
  const gap = toCents(difference) === 0 ? 'la stima era giusta al centesimo' : `scarto ${formatFavour(-difference)} ${-difference > 0 ? 'a tuo favore' : 'da pagare'}`;
  return {
    headline: `${where} ${verb} ${eur(Math.abs(actual))} fra IRPEF e conguaglio.`,
    tone: 'neutral',
    sentence: [{ text: `La stima con i cedolini fino a novembre era ${formatFavour(-estimate)}: ${gap}.`, binding: true }],
  };
}

/**
 * AF1: the verdict's second sentence says the CAUSE and nothing else (the date of the parameters moved to the Conguaglio's
 * «Fonti e calcolo»). When the deductions weigh most and the payroll system's income is known, the cause is the gap between
 * the two incomes, from the person's side: «il sistema paghe ti ha considerato più ricco di circa 6.800 € e te ne ha date meno».
 */
function describeMainCause(model: Extract<FiscalYearModel, { status: 'ok' }>, main: SettlementCause | null): string {
  if (!main) return 'Nessuna causa pesa più delle altre.';
  const gap = model.incomeGap;
  if (main.id === 'deductions' && gap !== null && Math.abs(gap) >= 100) {
    const amount = wholeEuro(Math.abs(round100(gap)));
    return gap < 0
      ? `Soprattutto per le detrazioni: il sistema paghe ti ha considerato più ricco di circa ${amount} e te ne ha date meno.`
      : `Soprattutto per le detrazioni: il sistema paghe ti ha considerato meno ricco di circa ${amount} e te ne ha date di più.`;
  }
  return `Soprattutto per ${CAUSE_TEXT[main.id as keyof typeof CAUSE_TEXT].main}.`;
}

/**
 * D-BU17: the verdict's cells, read from the tiles' figures (The Lifted-Figure Rule). An estimated figure says so in its
 * label, the shared primitive does not change. The two December cells both land on the Conguaglio, THE tile (the page scrolls
 * to it): the saldo to the tile, the net to the sentence that says it. Two cells never share an id (`validateStrip`, the strip's React key).
 */
export const FISCAL_STRIP_SECTIONS = {
  settlement: 'bustepaga-conguaglio',
  decemberNet: 'bustepaga-conguaglio-netto',
  /** CH1: the gap between the November estimate and the settlement withheld, a row of the same tile. */
  gap: 'bustepaga-conguaglio-scarto',
  income: 'bustepaga-reddito',
  marginal: 'bustepaga-marginale',
} as const;

/** The strip ids that land on THE tile (the Conguaglio): the page scrolls to them, they never open a closed row. */
export const FISCAL_TILE_TARGETS: readonly string[] = [FISCAL_STRIP_SECTIONS.settlement, FISCAL_STRIP_SECTIONS.decemberNet, FISCAL_STRIP_SECTIONS.gap];

/**
 * D-BP82: what «Stima», «Reale» and «Scarto» compare, on every surface (strip, open and closed year), from the person's side: the
 * conguaglio when December printed one and the November estimate kept it apart, else December's saldo (a year closed before).
 */
export function comparedFigures(model: Extract<FiscalYearModel, { status: 'ok' }>): { basis: 'conguaglio' | 'saldo'; estimate: number; real: number; gap: number } | null {
  const { actual, comparison, estimate } = model;
  if (!comparison) return null;
  if (actual?.hasConguaglio && estimate?.conguaglio !== undefined) {
    const gap = (toCents(estimate.conguaglio) - toCents(actual.settlement)) / 100;
    return { basis: 'conguaglio', estimate: -estimate.conguaglio, real: -actual.settlement, gap };
  }
  return { basis: 'saldo', estimate: -comparison.estimate, real: -comparison.actual, gap: -comparison.difference };
}

export function selectFiscalStrip(model: FiscalYearModel): StripFigure[] {
  if (model.status !== 'ok') return [];
  const { estimate, projection, kept, comparison } = model;
  const cells: StripFigure[] = [];
  if (model.actual || comparison) {
    // CH1: December is in hand, the saldo is no longer an estimate and December's net is printed on its payslip.
    // D-BP82: the conguaglio when December printed one and the November estimate kept it apart, else the saldo.
    const conguaglio = model.actual?.hasConguaglio && estimate?.conguaglio !== undefined ? { real: model.actual.settlement, estimated: estimate.conguaglio } : null;
    const real = conguaglio?.real ?? (model.actual ? model.actual.december : comparison!.actual);
    cells.push({ label: conguaglio ? 'Conguaglio · reale' : 'Saldo di dicembre · reale', value: -real, format: 'signed-currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.settlement });
    const compared = comparedFigures(model);
    if (compared) cells.push({ label: 'Scarto sulla stima', value: compared.gap, format: 'signed-currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.gap });
  } else if (estimate) {
    const favour = -(estimate.conguaglio ?? estimate.december);
    cells.push({ label: estimate.conguaglio === undefined ? 'Saldo di dicembre · stima' : 'Conguaglio · stima', value: favour, format: 'signed-currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.settlement });
    cells.push({ label: 'Netto di dicembre · stima', value: estimate.decemberNet, format: 'currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.decemberNet });
  }
  // § 21.5 R13 (D-BP64): with the consuntivo the year's income is printed (row A + row C), no longer projected.
  if (model.actual) cells.push({ label: 'Reddito dell’anno · reale', value: model.actual.R, format: 'currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.income });
  else cells.push({ label: 'Reddito proiettato · stima', value: projection.R, format: 'currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.income });
  cells.push({ label: 'Su 100 € in più · stima', value: kept.kept, format: 'currency', decimals: 2, opens: FISCAL_STRIP_SECTIONS.marginal });
  return cells;
}

/**
 * AF2 (D-BU10): the account in two sentences, with the figures. `due − borne` is the settlement of the year; the saldo of
 * December also holds December's ordinary IRPEF, which is why the second sentence speaks of what ARRIVES.
 */
export function describeSettlementAccount(model: Extract<FiscalYearModel, { status: 'ok' }>): { account: string; december: string } | null {
  const { estimate } = model;
  if (!estimate) return null;
  const favour = (toCents(estimate.borne) - toCents(estimate.due.net)) / 100;
  const side = toCents(favour) === 0 ? '' : toCents(favour) > 0 ? ' a tuo favore' : ' da pagare';
  // D-BP82: the two parts are the engine's. `due − borne` is the year's account, which before November also holds what the
  // employer still withholds between the last payslip and December: it is named, or the parts would not be the headline's.
  let apart = '';
  if (estimate.decemberTax !== undefined && estimate.conguaglio !== undefined) {
    const parts = `l’IRPEF del mese è ${formatFavour(-estimate.decemberTax)} e il conguaglio ${formatFavour(-estimate.conguaglio)}`;
    const between = (toCents(-favour) - toCents(estimate.december)) / 100;
    apart =
      toCents(between) === 0
        ? ` Di questi, ${parts}.`
        : ` Fra l’ultimo cedolino e dicembre l’azienda ${between > 0 ? 'tratterrà' : 'restituirà'} ancora ${eur(Math.abs(between))}, così il saldo di dicembre è ${formatFavour(-estimate.december)}: ${parts}.`;
  }
  return {
    account: `Il conto: IRPEF dovuta sull’anno ${eur(estimate.due.net)} − già trattenuta ${eur(estimate.borne)} = ${formatFavour(favour)}${side}.${apart}`,
    december: `A dicembre ti arriveranno circa ${eur(estimate.decemberNet)}: stipendio e tredicesima, meno le trattenute, ${estimate.december <= 0 ? 'più' : 'meno'} il saldo${estimate.planRecalc === 'notEstimated' ? '; il ricalcolo del piano non è stimato e può spostare la cifra' : ''}.`,
  };
}

/** AF4 (D-BU11): what goes away of 100 € more, the sum of the rows as printed (to the cent): «Vanno via 50,71». */
export function goneOfHundred(kept: KeptPer100): number {
  const rows = [kept.contributions, kept.irpefGross, kept.employmentLost, kept.furtherLost, kept.surtaxes ?? 0];
  return rows.reduce((s, v) => s + toCents(Math.abs(v) < 0.005 ? 0 : v), 0) / 100;
}

/** RF-13: the sentence under the Reddito tile. Null without an implied income. */
export function describeIncomeGap(model: FiscalYearModel): string | null {
  if (model.status !== 'ok' || model.incomeGap === null || model.impliedNow === null) return null;
  const gap = model.incomeGap;
  if (Math.abs(gap) < 100) return 'Il sistema paghe e il tuo reddito proiettato coincidono: le detrazioni sono quelle giuste.';
  const x = wholeEuro(Math.abs(round100(gap)));
  return gap < 0
    ? `Il sistema paghe sta sovrastimando il tuo reddito di circa ${x}: ricevi meno detrazioni, le recuperi a dicembre.`
    : `Il sistema paghe sta sottostimando il tuo reddito di circa ${x}: ricevi più detrazioni di quelle dovute, le restituisci a dicembre.`;
}

/**
 * D-BP81: the income the Reddito tile is about, and the payroll system's gap from it (positive = the system sees less). With December
 * in hand it is the year's real income (row A + row C); before, the projection.
 */
export function shownIncome(model: Extract<FiscalYearModel, { status: 'ok' }>): { real: boolean; value: number; gap: number | null } {
  const real = !!model.actual;
  const value = model.actual?.R ?? model.projection.R;
  return { real, value, gap: model.impliedNow === null ? null : value - model.impliedNow };
}

/** D-BP81: «A novembre ne stimavamo 32.270 €.» Null before December, or when no month before December feeds the projection. */
export function describeEstimatedIncome(model: FiscalYearModel): string | null {
  if (model.status !== 'ok' || !model.actual || model.projection.lastPeriod >= `${model.year}-12`) return null;
  return `A novembre ne stimavamo ${wholeEuro(Math.round(model.projection.R))}.`;
}

/**
 * AF3 (D-BU8): the gap as a signed amount from the system's side, «+6.800 € di troppo» (it sees more income than the projection)
 * or «−1.200 € di meno», against the income the tile shows (D-BP81). Null without a gap worth saying (< 100 €) or without an implied income.
 */
export function describeIncomeScarto(model: FiscalYearModel): string | null {
  if (model.status !== 'ok') return null;
  const { gap } = shownIncome(model);
  if (gap === null || Math.abs(gap) < 100) return null;
  const amount = wholeEuro(Math.abs(round100(gap)));
  return gap < 0 ? `+${amount} di troppo` : `−${amount} di meno`;
}

/**
 * AF3: the sentence that ties the gap to the Conguaglio's row «Detrazioni recuperate» (the same figure the row prints).
 * Null when the payroll system's income is unknown, or when that row is 0,00: there is nothing to give back or recover.
 */
export function describeIncomeBridge(model: FiscalYearModel): string | null {
  if (model.status !== 'ok') return null;
  const { real, gap } = shownIncome(model);
  if (gap === null) return null;
  if (Math.abs(gap) < 100) return `Il sistema paghe e il tuo reddito ${real ? 'reale' : 'proiettato'} coincidono: le detrazioni ${real ? 'erano' : 'sono'} quelle giuste.`;
  const row = shownCauses(model).find((c) => c.id === 'deductions');
  if (row && toCents(row.favour) === 0) return null;
  const where = row ? `, ${formatFavour(row.favour)} nella riga Detrazioni recuperate` : '';
  if (real) {
    // December is done: past tense, and no sentence when the row moved the other way from the gap.
    if (!row || row.favour > 0 !== gap < 0) return null;
    return gap < 0
      ? `Per questo hai ricevuto meno detrazioni: le hai recuperate a dicembre${where}.`
      : `Per questo hai ricevuto più detrazioni di quelle dovute: le hai restituite a dicembre${where}.`;
  }
  return gap < 0
    ? `Per questo ricevi meno detrazioni: le recuperi a dicembre${where}.`
    : `Per questo ricevi più detrazioni di quelle dovute: le restituisci a dicembre${where}.`;
}

/** The five thresholds of the Reddito chart with the name of what happens there (AF3); the values are `model.thresholds`. */
export function incomeThresholdLabels(params: Pick<TaxYearParams, 'employment'>): string[] {
  return ['entra l’ulteriore', 'l’art. 13 cala più in fretta', 'l’ulteriore cala', `esce il +${params.employment.bonus.amount} €`, 'ulteriore a zero'];
}

/**
 * AF5: the Addizionali tile's sentence, «Nel 2027 ti tratterranno 824,58 €: le addizionali del 2026 in 11 rate da gennaio e
 * l’acconto comunale in 9 rate da marzo.» Null without a residence.
 */
export function describeSurtaxPlan(surtaxes: SurtaxResult, year: number): string | null {
  if (surtaxes.status !== 'ok') return null;
  const total = surtaxesNextYearTotal(surtaxes);
  const monthOf = (period: string | undefined) => MONTH_NAMES[Number(period?.slice(5, 7)) - 1];
  const parts: string[] = [];
  const bal = surtaxes.balanceInstallments;
  const adv = surtaxes.advanceInstallments;
  if (bal.length > 0) parts.push(`le addizionali del ${year} in ${bal.length} ${bal.length === 1 ? 'rata' : 'rate'} da ${monthOf(bal[0].period)}`);
  if (adv.length > 0) parts.push(`l’acconto comunale in ${adv.length} ${adv.length === 1 ? 'rata' : 'rate'} da ${monthOf(adv[0].period)}`);
  if (parts.length === 0 || total === null) return `Nel ${year + 1} non ti trattengono addizionali.`;
  return `Nel ${year + 1} ti tratterranno ${eur(total)}: ${parts.join(' e ')}.`;
}

export const actualDecemberOf = (slips: readonly Payslip[]) =>
  slips.filter((p) => p.period.endsWith('-12')).reduce((s, p) => s + actualDecemberSettlement(p), 0);

export const monthShort = (period: string) => MONTH_NAMES[Number(period.slice(5, 7)) - 1]?.slice(0, 3) ?? period;

const JUMP_TEXT: Record<MarginalJump['cause'], string> = {
  furtherIn: 'entra l’ulteriore detrazione',
  bonusIn: 'entra la maggiorazione di 65 € dell’art. 13',
  bonusOut: 'esce la maggiorazione di 65 € dell’art. 13',
  municipalThreshold: 'superi la soglia di esenzione comunale',
  regionalFlatEnd: 'finisce l’aliquota regionale unica: valgono gli scaglioni',
  regionalDeductionIn: 'entra la detrazione regionale',
  regionalDeductionOut: 'esce la detrazione regionale',
};

/** «+1.000 €», «−65 €»: a jump's amount, whole euros when it has no cents. */
export function formatJump(kept: number): string {
  const sign = kept > 0 ? '+' : '−';
  const abs = Math.abs(kept);
  const text = Number.isInteger(Math.round(abs * 100) / 100)
    ? new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' }).format(abs)
    : new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(abs);
  return `${sign}${text}\u00a0€`;
}

/** «oltre 25.000 €: +65 € (entra la maggiorazione di 65 € dell’art. 13)» — one jump of the Marginale, in words. */
export function describeJump(j: MarginalJump): string {
  return `oltre ${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' })
    .format(j.R)}\u00a0€: ${formatJump(j.kept)} (${JUMP_TEXT[j.cause]})`;
}
