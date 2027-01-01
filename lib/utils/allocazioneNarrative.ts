/**
 * Allocazione's words: the verdict that answers «sono allineato al piano, e cosa faccio con i
 * prossimi soldi?» before any number, and the reading line under each tile of that page.
 *
 * Same design as the other `*Narrative.ts` modules: every function is pure and returns a
 * `Narrative` (segments flagged `mono`/`sign`) rendered by `NarrativeText`; the phrasings are
 * pinned by tests, and a sentence never claims what the data cannot support — a missing input
 * drops its clause, never a placeholder (DESIGN.md → The Narrative Honesty Rule).
 *
 * Two things this page must keep straight. A drift is neither a gain nor a loss, so no figure
 * here carries a sign colour: the action colours (COMPRA/VENDI/OK) belong to the chips, never
 * to the prose. And the verdict's last clause is always the VERSA answer — «con 1000 € in più
 * compreresti…» — at the Piano tile's amount, whatever mode that tile is showing: the page's
 * question is about the next money, and a verdict that changed with a toggle would be that
 * tile's title, not the page's.
 *
 * Percentages go through the it-IT formatter (`formatPercentageIt`, comma decimals), currency through
 * `cachedFormatCurrencyEUR` (no-break space before €) — doc/guide/convenzioni.md → Italian Localization.
 */

import { cachedFormatCurrencyEUR, formatEuroMinus, formatNumberIt, formatSignedEuro } from '@/lib/utils/formatters';
import type { RowAnswerMap } from '@/components/ui/row-answers';
// formatters, not chartService (same function): the periodic email reads these sentences on the server.
import { formatPercentageIt as formatPercentage } from '@/lib/utils/formatters';
import { articleForPercent, atThePercent } from '@/lib/utils/patrimonioNarrative';
import { describeModelOutcome, monthLabelLong } from '@/lib/utils/accumulationNarrative';
import { reviewMonthName, type ReviewStatus } from '@/lib/utils/reviewCalendar';
import type { Narrative, NarrativeSegment, PageVerdictModel, VerdictTone } from '@/lib/utils/narrative';
import { bandForTarget, resolveMinSaleEur, resolveReviewEvery, type OrphanedTarget, type RebalanceBand, type RebalanceMove, type RebalanceRule, type ReviewEvery } from '@/lib/utils/allocationUtils';
import type { InstrumentTrade } from '@/lib/utils/leverageAwareAllocationUtils';
import type { TargetProblem } from '@/lib/utils/allocationTargetValidation';
import type { TargetsEffect, TargetsEffectModelGap, TargetsEffectRow } from '@/lib/utils/targetsEffect';
import { describeTargetProblem } from '@/lib/utils/settingsNarrative';
import {
  ALLOCAZIONE_SECTION_IDS,
  isActingCure,
  isNothingOutOfPosition,
  largestGapByValue,
  type ClassBandRow,
  type ClassGap,
  type ClassSlice,
  type ExposureCoverageSummary,
  type ExposureHighlights,
  type ExposureViewKey,
  type HoldingsGroup,
  type NextMoney,
  type PlanMode,
  type PlanView,
  type SaleTaxEstimate,
  type UntargetedWealth,
} from '@/lib/utils/allocazioneSummary';

// ─── Formatting helpers ───────────────────────────────────────────────────────

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });

/** An euro amount without cents, set in mono and uncoloured: a drift is neither a gain nor a loss. */
function amount(value: number): NarrativeSegment {
  return figure(cachedFormatCurrencyEUR(Math.abs(value), true));
}

/** «3,3 pp» — points of drift, uncoloured. */
function points(pp: number, decimals = 1): NarrativeSegment {
  return figure(`${formatPercentage(Math.abs(pp), decimals).replace('%', '')} pp`);
}

function percent(value: number, decimals = 1): NarrativeSegment {
  return figure(formatPercentage(Math.abs(value), decimals));
}

/** Leverage the Italian way: 1.3 → «1,30×». */
export function formatLeverage(ratio: number): string {
  return `${ratio.toLocaleString('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`;
}

/** The band as the pill prints it: «±2%», «±3,5%», «5/25». */
export function describeBand(band: RebalanceBand): string {
  if (band.type === 'rule525') return '5/25';
  return `±${band.pp.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 1 })}%`;
}

/** «entro la soglia del ±2%» / «con la regola 5/25» — the band as a clause. */
function bandClause(band: RebalanceBand): string {
  return band.type === 'rule525' ? 'con la regola 5/25' : `entro la soglia del ${describeBand(band)}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** «a, b e c» — joins narratives the Italian way. */
function joinList(parts: Narrative[]): Narrative {
  return parts.flatMap((part, i) => {
    if (i === 0) return part;
    const separator = i === parts.length - 1 ? ' e ' : ', ';
    return [prose(separator), ...part];
  });
}

const NUMBER_WORDS: Record<number, string> = { 2: 'due', 3: 'tre', 4: 'quattro', 5: 'cinque', 6: 'sei', 7: 'sette', 8: 'otto' };

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/** Each asset class as it reads in a sentence: with its article, after «da», as a bare object. */
export interface ClassSubject {
  subject: string;
  plural: boolean;
  feminine: boolean;
  from: string;
  object: string;
}

const CLASS_SUBJECTS: Record<string, ClassSubject> = {
  equity: { subject: 'le azioni', plural: true, feminine: true, from: 'dalle azioni', object: 'azioni' },
  bonds: { subject: 'le obbligazioni', plural: true, feminine: true, from: 'dalle obbligazioni', object: 'obbligazioni' },
  cash: { subject: 'la liquidità', plural: false, feminine: true, from: 'dalla liquidità', object: 'liquidità' },
  commodity: { subject: 'le materie prime', plural: true, feminine: true, from: 'dalle materie prime', object: 'materie prime' },
  crypto: { subject: 'le criptovalute', plural: true, feminine: true, from: 'dalle criptovalute', object: 'criptovalute' },
  realestate: { subject: 'gli immobili', plural: true, feminine: false, from: 'dagli immobili', object: 'immobili' },
  trendFollowing: { subject: 'il Trend Following', plural: false, feminine: false, from: 'dal Trend Following', object: 'Trend Following' },
  carry: { subject: 'il Carry', plural: false, feminine: false, from: 'dal Carry', object: 'Carry' },
};

export function classSubject(key: string, label: string): ClassSubject {
  return CLASS_SUBJECTS[key] ?? { subject: label, plural: false, feminine: false, from: `da ${label}`, object: label };
}

/** A class as the object of «di»/«in»; an instrument keeps its ticker. */
function sliceObject(slice: { key: string; label: string; kind: 'class' | 'instrument' }): string {
  return slice.kind === 'class' ? classSubject(slice.key, slice.label).object : slice.label;
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

export interface AllocazioneVerdictInput {
  hasAssets: boolean;
  /** Euro in `excluded` assets — the empty state says when everything is there. */
  excludedValue: number;
  /**
   * Every active class against its band, with its cure (`buildClassBandRows`), farthest beyond the
   * edge first. The headline is born from these states, never from a score (D-RB6).
   */
  bandRows: ClassBandRow[];
  /** The classes held without a target (`selectCountedGaps`): said apart, never judged. */
  untargetedClasses?: string[];
  /** The saved rule: its minimum order is named when a sale stays under it. */
  rule: RebalanceRule;
  /** Present when the portfolio is leveraged or the target is. */
  leverage: { current: number; target: number } | null;
  /** The Versa answer at the Piano's amount; null when the page has no amount. */
  nextMoney: NextMoney | null;
  orphans: OrphanedTarget[];
  /**
   * The active accumulation plan's open installment (PO3, doc/pac-ottimizzatore § RV2). When
   * present it takes the place of the Versa clause: «il piano di accumulo compra questo mese
   * 3134 € in 4 strumenti» — one answer to «cosa faccio con i prossimi soldi?», never two.
   * `null` (no active plan) leaves the sentence exactly as it was.
   */
  pac?: PacVerdictInput | null;
  /**
   * D-SP7: the classes in band at the end of the active plan, with its weights and with the model portfolio's, on the
   * band of the rows. Absent when the two say the same: the verdict then names no other weights.
   */
  withModel?: { plan: { inBand: number; total: number }; model: { inBand: number; total: number } } | null;
  /**
   * The review's calendar (RC2, D-RC14, § 5.9): a class sold «alla revisione» names its month («alla revisione di
   * fine giugno»), and a due review takes the headline («Revisione di marzo da fare: vendi ORO, compra CRY e TRD»).
   * Absent = the sentence of RB1 («alla prossima revisione»).
   */
  review?: AllocazioneReviewInput | null;
}

export interface AllocazioneReviewInput {
  status: ReviewStatus;
  /** The orders of the review in brief (`describeReviewOrdersBrief`), for the due headline; `null` = none computed. */
  ordersBrief?: string | null;
  /**
   * RC3: while due, what the review does and where it is («La revisione vende 42 quote di ORO (2.100 €) e investe il
   * ricavato con i 3.000 € del Conto broker. Apri la revisione negli Ordini.», `describeDueReviewSentence`), after the
   * lead class's sentence so the phone's first screen carries it.
   */
  dueSentence?: Narrative | null;
}

export interface PacVerdictInput {
  /** Σ `plannedAmountEur` of the open installment's lines that are not skipped. */
  monthTotalEur: number;
  /** The distinct positions on those lines. */
  instrumentCount: number;
  /** The month's name in lowercase, «ottobre». */
  monthLabel: string;
  /** Every line of the open installment is closed. */
  allClosed: boolean;
}

/**
 * «Le azioni pesano 3,3 pp più del target, le obbligazioni 9,1 pp meno e la liquidità 3,3 pp meno»
 * — the page's verdict and the periodic email's (which closes it on its band) say a drift alike.
 */
export function driftClause(offTarget: Pick<ClassGap, 'assetClass' | 'label' | 'differencePp'>[]): Narrative {
  const items = offTarget.map((gap, i) => {
    const subject = classSubject(gap.assetClass, gap.label);
    const direction = gap.differencePp > 0 ? 'più' : 'meno';
    if (i === 0) {
      return [prose(`${capitalize(subject.subject)} ${subject.plural ? 'pesano' : 'pesa'} `), points(gap.differencePp), prose(` ${direction} del target`)];
    }
    return [prose(`${subject.subject} `), points(gap.differencePp), prose(` ${direction}`)];
  });
  return joinList(items);
}

/** «con 1000 € in più compreresti 940 € di obbligazioni e 60 € di liquidità» */
function nextMoneyClause(nextMoney: NextMoney | null): Narrative {
  if (!nextMoney || nextMoney.amount <= 0 || nextMoney.slices.length === 0) return [];
  const slices = nextMoney.slices.map((slice) => [amount(slice.amount), prose(` di ${sliceObject(slice)}`)]);
  return [prose('con '), amount(nextMoney.amount), prose(' in più compreresti '), ...joinList(slices)];
}

/** «il piano di accumulo compra questo mese 3134 € in 4 strumenti» / «la rata di ottobre del piano di accumulo è chiusa» */
function pacClause(pac: PacVerdictInput): Narrative {
  if (pac.allClosed) return [prose(`la rata di ${pac.monthLabel} del piano di accumulo è chiusa`)];
  if (pac.instrumentCount === 0) return [prose('questo mese il piano di accumulo non compra niente')];
  return [
    prose('il piano di accumulo compra questo mese '),
    amount(pac.monthTotalEur),
    prose(pac.instrumentCount === 1 ? ' in 1 strumento' : ` in ${pac.instrumentCount} strumenti`),
  ];
}

export interface PacSubstitutionLabels {
  /** The instrument the Piano buys («DBMFE»). */
  replaced: string;
  /** The one the plan buys in its place («MFEH»). */
  buying: string;
}

/**
 * AL17, D-AL4 — the line above the Ordini' moves while a plan is active: what the accumulation plan
 * buys this month and that this Piano does not count it, plus, when the Piano buys an instrument
 * the plan replaced, which one the plan buys instead. «Il piano di accumulo compra questo mese
 * 4207 € in 7 strumenti; gli ordini non ne tengono conto. Il piano di accumulo compra MFEH al posto di DBMFE.»
 */
export function describePacOverlap(pac: PacVerdictInput, substitutions: PacSubstitutionLabels[] = []): Narrative {
  const head: Narrative = pac.allClosed
    ? [prose(`La rata di ${pac.monthLabel} del piano di accumulo è chiusa, ma gli ordini non ne tengono conto.`)]
    : pac.instrumentCount === 0
      ? [prose('Questo mese il piano di accumulo non compra niente.')]
      : [
        prose('Il piano di accumulo compra questo mese '),
        amount(pac.monthTotalEur),
        prose(pac.instrumentCount === 1 ? ' in 1 strumento' : ` in ${pac.instrumentCount} strumenti`),
        prose('; gli ordini non ne tengono conto.'),
      ];
  if (substitutions.length === 0) return head;
  const items = substitutions.map((item) => [figure(item.buying), prose(' al posto di '), figure(item.replaced)]);
  return [...head, prose(' Il piano di accumulo compra '), ...joinList(items), prose('.')];
}

function leverageClause(leverage: { current: number; target: number } | null): Narrative {
  if (!leverage) return [];
  const inLine = Math.abs(leverage.current - leverage.target) <= 0.01;
  if (inLine) return [prose('la leva è '), figure(formatLeverage(leverage.current)), prose(', in linea col target')];
  return [prose('la leva è '), figure(formatLeverage(leverage.current)), prose(' contro un target di '), figure(formatLeverage(leverage.target))];
}

function orphanSentence(orphans: OrphanedTarget[]): Narrative {
  if (orphans.length === 0) return [];
  const names = orphans.map((orphan) => [prose(`${orphan.label} (`), figure(`${Math.round(orphan.targetPercentage)}%`), prose(')')]);
  if (orphans.length === 1) {
    return [prose(' Il target '), ...names[0], prose(' non è raggiungibile: il suo valore è tutto in asset esclusi.')];
  }
  return [prose(' I target '), ...joinList(names), prose(' non sono raggiungibili: il loro valore è tutto in asset esclusi.')];
}

// ─── Band states in words (D-RB5–D-RB9, doc/ribilanciamento-2027/README.md § 5.3, § 5.6) ───

/** «5 pp», «2,5 pp» — a band's width, with a decimal only when it has one. */
function bandPoints(pp: number): NarrativeSegment {
  // Up to two decimals: a 5/25 band on a 5% target is 1,25 pp, and «1,3» would misstate the edge.
  const rounded = Math.round(pp * 100) / 100;
  return figure(`${formatNumberIt(rounded, Number.isInteger(rounded) ? 0 : Number.isInteger(rounded * 10) ? 1 : 2)} pp`);
}

/** The object pronoun of a class in a sentence: «le correggono», «lo correggono». */
function pronounOf(subject: ClassSubject): string {
  if (subject.plural) return subject.feminine ? 'le' : 'li';
  return subject.feminine ? 'la' : 'lo';
}

function stateWord(row: Pick<ClassBandRow, 'state'>): 'sopra' | 'sotto' {
  return row.state === 'above' ? 'sopra' : 'sotto';
}

/** «marzo 2027» — the month a plan brings a class back inside. */
function reentryWhen(row: Pick<ClassBandRow, 'reentryMonth'>): string {
  return row.reentryMonth ? monthLabelLong(row.reentryMonth) : '';
}

/**
 * The cure of a class as the verdict says it, after «oltre la banda di 5 pp: …» — with the figure
 * of an `excessOnly` sale (euro of exposure to half the band, D-RB9) and, under the minimum, both
 * the excess and the minimum.
 */
function verdictCureClause(row: ClassBandRow, subject: ClassSubject, rule: RebalanceRule): Narrative {
  const pronoun = pronounOf(subject);
  // A sale already confirmed is still to be registered: no advice against selling beside it.
  const sellsAlready = row.ruleSale?.cure === 'openSale';
  switch (row.cure) {
    case 'sellToHalfBand':
      return [prose('alla revisione si vende fino a metà banda, '), amount(row.excessEur), prose(' di esposizione')];
    case 'belowMinimum':
      return [
        prose('fino a metà banda sarebbero '),
        amount(row.excessEur),
        prose(", sotto l'ordine minimo di "),
        amount(resolveMinSaleEur(rule)),
        prose(`: nessuna vendita, ${pronoun} diluiscono i versamenti`),
      ];
    case 'sellToTarget':
      return [prose('si vende fino al target')];
    case 'buy':
      return [prose('si compra fino al target')];
    case 'contributions':
      return [prose(`${pronoun} correggono i versamenti`)];
    case 'dilute':
      return [prose(`${sellsAlready ? '' : 'nessuna vendita, '}${pronoun} diluiscono i versamenti`)];
    case 'reenter':
      return [prose(`${subject.plural ? 'rientrano' : 'rientra'} in banda con il piano da ${reentryWhen(row)}`)];
    case 'planShort':
      return [prose(`il piano non ${pronoun} riporta in banda`)];
    case 'endsBelow':
      return [prose(`il piano di accumulo ${pronoun} porta sotto la banda, quindi conviene cambiare il piano${sellsAlready ? '' : ', non vendere'}`)];
    case 'noSale':
      return [prose(noSaleClause(row, rule))];
    case 'openSale':
      return [prose('la revisione confermata vende '), amount(row.excessEur), prose(', ancora da registrare')];
    case 'none':
      return [];
  }
}

/** «Le obbligazioni pesano 6,0 pp più del target, oltre la banda di 5 pp: alla revisione si vende …» */
function classStateSentence(row: ClassBandRow, rule: RebalanceRule): Narrative {
  const subject = classSubject(row.assetClass, row.label);
  return [
    prose(`${capitalize(subject.subject)} ${subject.plural ? 'pesano' : 'pesa'} `),
    points(row.differencePp),
    prose(` ${row.differencePp > 0 ? 'più' : 'meno'} del target, oltre la banda di `),
    bandPoints(row.bandPp),
    prose(': '),
    ...verdictCureClause(row, subject, rule),
    prose('.'),
  ];
}

/** Why the review sells nothing of a class above the band, in the engine's own reasons. */
function noSaleClause(row: ClassBandRow, rule: RebalanceRule): string {
  switch (row.noSaleWhy) {
    case 'belowMinimum':
      return `alla revisione non si vende, l'ordine resterebbe sotto il minimo di ${cachedFormatCurrencyEUR(resolveMinSaleEur(rule), true)}`;
    case 'noCandidate':
      return 'alla revisione non si vende, non c\'è uno strumento da vendere';
    case 'coveredByOtherSale':
      return 'alla revisione bastano le altre vendite';
    case 'openReview':
      return 'la revisione confermata non ha altre vendite da registrare';
    case 'noTarget':
      return 'oggi il target è 0%, quindi alla revisione non si vende';
    case 'unverified':
      return "se c'è da vendere lo dice Ordini";
    default:
      return 'con la tua regola alla revisione non si vende';
  }
}

/** « Con la tua regola, però, alla revisione le azioni si vendono fino a metà banda, 5.000 € di esposizione.»: the sale a trial band hides. */
function ruleSaleSentence(row: ClassBandRow): Narrative {
  if (!row.ruleSale) return [];
  const subject = classSubject(row.assetClass, row.label);
  if (row.ruleSale.cure === 'openSale') return [prose(' La revisione confermata ha ancora da registrare '), amount(row.ruleSale.excessEur), prose(` di vendite per ${subject.subject}.`)];
  const head = ` Con la tua regola, però, alla revisione ${subject.subject} si ${subject.plural ? 'vendono' : 'vende'} fino`;
  return row.ruleSale.cure === 'sellToTarget'
    ? [prose(`${head} al target.`)]
    : [prose(`${head} a metà banda, `), amount(row.ruleSale.excessEur), prose(' di esposizione.')];
}

/** « Liquidità non ha un target.» — held, and out of every count (D-SP37). */
function untargetedSentence(labels: string[] = []): Narrative {
  if (labels.length === 0) return [];
  return [prose(' '), ...joinList(labels.map((label) => [prose(label)])), prose(labels.length === 1 ? ' non ha un target.' : ' non hanno un target.')];
}

/** «Obbligazioni», «Obbligazioni e Carry», «Obbligazioni e altre 2». */
function namesOf(rows: ClassBandRow[]): string {
  if (rows.length === 1) return rows[0].label;
  if (rows.length === 2) return `${rows[0].label} e ${rows[1].label}`;
  return `${rows[0].label} e altre ${rows.length - 1}`;
}

/** The headline of a group of classes sharing the lead's state and cure. */
function stateHeadline(group: ClassBandRow[], review?: AllocazioneReviewInput | null): string {
  const lead = group[0];
  const names = namesOf(group);
  const pronoun = group.length > 1 ? 'le' : pronounOf(classSubject(lead.assetClass, lead.label));
  const where = `${stateWord(lead)} la banda`;
  switch (lead.cure) {
    case 'sellToHalfBand':
      return review ? `${names} ${where}: vendita alla revisione di fine ${reviewMonthName(review.status.period)}.` : `${names} ${where}: vendita alla prossima revisione.`;
    case 'sellToTarget':
      return `${names} ${where}: vendi fino al target.`;
    case 'buy':
      return `${names} ${where}: compra fino al target.`;
    case 'contributions':
      return `${names} ${where}: ${pronoun} correggono i versamenti.`;
    case 'dilute':
      return `${names} ${where}: ${pronoun} diluiscono i versamenti.`;
    case 'belowMinimum':
      return `${names} ${where}, sotto l'ordine minimo: nessuna vendita.`;
    case 'reenter':
    case 'endsBelow':
    case 'planShort':
      // Only an active plan has these cures, and with one the headline is `planHeadline`'s.
      return `${names} ${where}.`;
    case 'noSale':
      if (lead.noSaleWhy === 'belowMinimum') return `${names} ${where}, sotto l'ordine minimo: nessuna vendita.`;
      if (lead.noSaleWhy === 'rule') return `${names} ${where} di prova: con la tua regola nessuna vendita.`;
      if (lead.noSaleWhy === 'unverified') return `${names} ${where}.`;
      if (lead.noSaleWhy === 'openReview') return `${names} ${where}: nessun'altra vendita da registrare.`;
      return `${names} ${where}: nessuna vendita alla revisione.`;
    case 'openSale':
      return `${names} ${where}: vendita confermata, da registrare.`;
    case 'none':
      return 'Tutte le classi sono in banda.';
  }
}

/** The classes the active plan leaves out of band, whatever they are today. */
const endsOut = (row: ClassBandRow): boolean => !!row.planEnd && row.planEnd.state !== 'in';

/** «Carry e Trend Following sotto la banda», «Azioni sopra e Carry sotto la banda», «Azioni e altre 2 fuori banda». */
function outClause(out: ClassBandRow[]): string {
  if (out.every((row) => row.state === out[0].state)) return `${namesOf(out)} ${stateWord(out[0])} la banda`;
  if (out.length === 2) return `${out[0].label} ${stateWord(out[0])} e ${out[1].label} ${stateWord(out[1])} la banda`;
  return `${namesOf(out)} fuori banda`;
}

/**
 * D-SP7: with an active plan the title says whether the plan is enough: every class out of band today comes back and
 * none goes out («il piano le riporta in banda da marzo 2027», the month of the last one), or it is not.
 */
function planHeadline(rows: ClassBandRow[]): string {
  const out = rows.filter((row) => row.state !== 'in');
  const short = rows.filter(endsOut);
  if (out.length === 0) {
    if (short.length === 0) return 'Tutte le classi sono in banda.';
    if (short.length > 1) return `Tutte le classi sono in banda, ma il piano ne porta fuori ${numberWord(short.length)}.`;
    return `Tutte le classi sono in banda, ma il piano porta ${short[0].label} ${short[0].planEnd!.state === 'above' ? 'sopra' : 'sotto'}.`;
  }
  if (short.length > 0) return `${outClause(out)}: il piano non basta.`;
  const last = out.map((row) => row.reentryMonth).filter((month) => month !== null).sort().pop();
  const pronoun = out.length > 1 ? 'le' : pronounOf(classSubject(out[0].assetClass, out[0].label));
  return last ? `${outClause(out)}: il piano ${pronoun} riporta in banda da ${monthLabelLong(last)}.` : `${outClause(out)}.`;
}

/** «Con le rate di oggi, a marzo 2028 il Trend Following è al 12,7% (target 20%) e il Carry al 6,5% (target 10%).» */
function planEndSentence(short: ClassBandRow[]): Narrative {
  const items = short.map((row, i): Narrative => {
    const subject = classSubject(row.assetClass, row.label);
    const target = row.planEnd!.targetPercentage;
    return [
      prose(`${subject.subject} ${i === 0 ? (subject.plural ? 'sono ' : 'è ') : ''}`),
      prose(atThePercent(row.planEnd!.percentage)),
      percent(row.planEnd!.percentage),
      prose(` (target ${formatPercentage(target, Math.abs(target - Math.round(target)) < 0.05 ? 0 : 1)})`),
    ];
  });
  return [prose(`Con le rate di oggi, a ${monthLabelLong(short[0].planEnd!.month)} `), ...joinList(items), prose('.')];
}

/** The lead sentence of a page where every class is inside its band: the farthest, in points. */
function allInBandLead(rows: ClassBandRow[]): Narrative {
  const farthest = rows.reduce<ClassBandRow | null>((best, row) => (!best || Math.abs(row.differencePp) > Math.abs(best.differencePp) ? row : best), null);
  if (!farthest || Math.abs(farthest.differencePp) < 0.05) return [prose('Ogni classe è sul suo target.')];
  return [
    prose(`La più lontana dal target è ${farthest.label}, `),
    points(farthest.differencePp),
    prose(` ${farthest.differencePp > 0 ? 'sopra' : 'sotto'}, dentro la sua banda di `),
    bandPoints(farthest.bandPp),
    prose('.'),
  ];
}

/** No class has a target: there is no band to be in or out of. */
const NO_TARGETED_CLASS = 'Nessuna classe ha un target.';

export function buildAllocazioneVerdict(input: AllocazioneVerdictInput): PageVerdictModel {
  if (!input.hasAssets) {
    if (input.excludedValue > 0) {
      return {
        headline: "Tutto il patrimonio è escluso dall'allocazione.",
        tone: 'neutral',
        sentence: [prose('I '), amount(input.excludedValue), prose(' che possiedi sono in asset esclusi dal ribilanciamento: cambia il ruolo di un asset in Patrimonio per vederlo qui.')],
      };
    }
    return {
      headline: 'Nessun asset da allocare.',
      tone: 'neutral',
      sentence: [prose('Aggiungi un asset in Patrimonio per confrontare la tua allocazione con i target.')],
    };
  }

  // The headline is born from the states (D-RB6): the class that asks for an action first (a sale at
  // the review, a trade with «Riporta al target»), else the farthest beyond its edge; the classes that
  // share its state and cure ride along in its headline («Obbligazioni e Carry sopra la banda: …»).
  const out = input.bandRows.filter((row) => row.state !== 'in');
  const acting = input.bandRows.some((row) => isActingCure(row.cure) || !!row.ruleSale);
  const lead = out.find((row) => isActingCure(row.cure)) ?? out[0] ?? null;
  // D-SP7: what the active plan leaves out of band is the news, before each class's own cure.
  const withPlan = input.bandRows.some((row) => row.planEnd !== null || row.cure === 'reenter');
  const short = input.bandRows.filter(endsOut);
  const group = lead ? out.filter((row) => row.state === lead.state && row.cure === lead.cure && row.noSaleWhy === lead.noSaleWhy && row.reentryMonth === lead.reentryMonth) : [];
  const noneTargeted = input.bandRows.length === 0;
  // A due review takes the headline (§ 5.9): it is the one thing to do on the page until it is confirmed.
  const due = input.review?.status.state === 'due' ? input.review : null;
  const headline = due
    ? `Revisione di ${reviewMonthName(due.status.period)} da fare${due.ordersBrief ? `: ${due.ordersBrief}` : ''}.`
    : withPlan
      ? planHeadline(input.bandRows)
      : lead
        ? stateHeadline(group, input.review)
        : noneTargeted
          ? NO_TARGETED_CLASS
          : 'Tutte le classi sono in banda.';
  const tone: VerdictTone = due || short.length > 0 ? 'warning' : acting ? 'warning' : !lead && !noneTargeted ? 'positive' : 'neutral';

  // The first sentence is the lead class — what a phone shows under the title; the other classes,
  // the leverage and the next money follow as sentences of their own («Il perché · le azioni, la leva»).
  const byCure = lead ? [lead, ...out.filter((row) => row !== lead)] : [];
  // A class the plan does not bring back is wholly said by the plan's sentence.
  const ordered = short.length > 0 ? byCure.filter((row) => row.cure !== 'planShort') : byCure;
  const following = short.length > 0 ? ordered : ordered.slice(1);
  const dueSentence: Narrative = due?.dueSentence?.length ? [prose(' '), ...due.dueSentence] : [];
  const leadSentence: Narrative = [
    ...(short.length > 0 ? planEndSentence(short) : lead ? classStateSentence(lead, input.rule) : noneTargeted ? [prose('Scegli i target in Strategia per confrontare la tua allocazione.')] : allInBandLead(input.bandRows)),
    ...input.bandRows.flatMap(ruleSaleSentence),
    ...dueSentence,
  ];
  const model: Narrative =
    short.length > 0 && input.withModel ? [prose(` ${describeModelOutcome(input.withModel.plan, input.withModel.model, 'Con i pesi del portafoglio modello')}`)] : [];
  const others: Narrative = following.flatMap((row) => [prose(' '), ...classStateSentence(row, input.rule)]);

  const leverage = leverageClause(input.leverage);
  // With an active PAC the next money is the plan's own month (the fork's `pacClause`).
  const next = input.pac ? pacClause(input.pac) : nextMoneyClause(input.nextMoney);
  const rest: Narrative = [...model, ...others, ...untargetedSentence(input.untargetedClasses), ...asSentence(leverage), ...asSentence(next)];
  const restParts = [
    ...(model.length > 0 ? ['il modello'] : []),
    ...following.map((row) => classSubject(row.assetClass, row.label).subject),
    ...(leverage.length > 0 ? ['la leva'] : []),
    ...(next.length > 0 ? [following.length > 0 || model.length > 0 || leverage.length > 0 ? 'i prossimi soldi' : 'dove vanno i prossimi soldi'] : []),
  ];
  const restLabel = restParts.length > 0 ? restParts.join(', ') : null;

  // An unreachable target changes the meaning of every figure above: it stays on the first
  // screen (`binding`, The Binding-Clause Rule), so the cut is cancelled by `splitVerdict`.
  const orphans = orphanSentence(input.orphans).map((segment) => ({ ...segment, binding: true }));
  const sentence: Narrative = [...leadSentence, ...rest, ...orphans];
  return restLabel ? { headline, tone, sentence, leadLength: leadSentence.length, restLabel } : { headline, tone, sentence };
}

/** A clause as a sentence of its own: a leading space, a capital, a full stop; nothing from nothing. */
function asSentence(clause: Narrative): Narrative {
  if (clause.length === 0) return [];
  const [first, ...others] = clause;
  return [prose(` ${capitalize(first.text)}`), ...others, prose('.')];
}

// ─── The rows below `desktop:` ─────────────────────────────────────────────────

/** What each closed row says beside its eyebrow — words, never a figure (The Closed-Row Rule). */
export const ALLOCAZIONE_CLOSED_ASIDES = {
  [ALLOCAZIONE_SECTION_IDS.perClasse]: 'corrente, target e gap',
  [ALLOCAZIONE_SECTION_IDS.piano]: 'Revisione, Versa o Preleva',
  [ALLOCAZIONE_SECTION_IDS.esposizione]: 'titoli, settori, emittenti',
  [ALLOCAZIONE_SECTION_IDS.previdenza]: 'il fondo nel mix',
} as const;

/** D-SP7: beside an active plan «Versa» is the money the plan does not know. */
export const PLAN_MODE_CONTRIBUTE = 'Versa';
export const PLAN_MODE_EXTRA_MONEY = 'Soldi in più';
export const PIANO_CLOSED_ASIDE_WITH_PLAN = 'Revisione, Soldi in più o Preleva';

/** Under the review's reading while a plan buys: whose the purchases are, and what the other tab is for. */
export function describePlanBuys(pac: PacVerdictInput): Narrative {
  const extra = prose(` «${PLAN_MODE_EXTRA_MONEY}» serve solo per una somma che il piano non conosce.`);
  if (pac.allClosed) return [prose(`Agli acquisti pensa il piano: la rata di ${pac.monthLabel} è chiusa.`), extra];
  if (pac.instrumentCount === 0) return [prose('Agli acquisti pensa il piano, che questo mese non compra niente.'), extra];
  return [prose(`Agli acquisti pensa il piano, con la rata di ${pac.monthLabel} da `), amount(pac.monthTotalEur), prose('.'), extra];
}

export const describeOpenInstallmentAction = (pac: PacVerdictInput): string => `Apri la rata di ${pac.monthLabel}`;

// ─── Header ───────────────────────────────────────────────────────────────────

/**
 * «Portafoglio 16.000 € su 300.000 € di patrimonio · fuori: Casa, Fondo pensione» — the compact
 * header's description on the three tabs (RU8, D-ST7; closes D-RU3). The portfolio is what the page
 * allocates (tradable and frozen), the net worth adds what it leaves out; the first two assets left
 * out by value are named, «e altri N» beyond. Where the weights come from is no longer said here: it
 * is the detail line of the chain's first cell.
 */
export function describeAllocazioneHeader(input: {
  portfolioValue: number;
  netWorth: number;
  /** The names of the `excluded` assets, heaviest first. */
  outside: string[];
}): string | undefined {
  if (input.portfolioValue <= 0 && input.netWorth <= 0) return undefined;
  const head = `Portafoglio ${cachedFormatCurrencyEUR(input.portfolioValue, true)} su ${cachedFormatCurrencyEUR(input.netWorth, true)} di patrimonio`;
  if (input.outside.length === 0) return head;
  const named = input.outside.slice(0, 2).join(', ');
  const others = input.outside.length - 2;
  return `${head} · fuori: ${named}${others > 0 ? ` e ${others === 1 ? 'un altro' : `altri ${others}`}` : ''}`;
}

// ─── Bilanciamento ────────────────────────────────────────────────────────────

export interface BalanceInput {
  marketValue: number;
  misallocationPct: number;
  /** Σdrift in points; non-zero only under a leveraged target (the exposure gap). */
  leverageGapPp: number;
  /** The classes above and below their band, farthest first (`summarizeBandRows`). */
  above: string[];
  below: string[];
  band: RebalanceBand;
  /** How many classes have a target (`summarizeBandRows().total`): with none the sentence cannot say «tutte in banda». */
  classCount?: number;
  /** Wealth held in classes the targets do not name — the honest reading of a negative Σdrift without leverage. */
  untargeted?: { pct: number; labels: string[] } | null;
}

/**
 * «Su 245.000 € allocati il 3,5% è fuori posizione; con la regola 5/25 Obbligazioni è sopra la banda
 * e Azioni sotto.» The misallocation is band-independent, the states are the band's: the two halves
 * of the sentence answer two different questions on purpose. A Σdrift is read as a leverage gap
 * only when the page says leverage is in play; otherwise it is wealth in classes without a target,
 * and the sentence names them.
 */
export function describeBalance(input: BalanceInput): Narrative {
  const head: Narrative = [prose('Su '), amount(input.marketValue), prose(' allocati ')];
  const hasLeverageGap = Math.abs(input.leverageGapPp) >= 0.5;
  const untargeted = input.untargeted && input.untargeted.pct >= 0.5 ? input.untargeted : null;
  // The strip's «Fuori posizione» cell says «nulla» on this same predicate (`isNothingOutOfPosition`).
  if (isNothingOutOfPosition(input)) {
    return [...head, prose('nulla è fuori posizione: ogni classe è sul suo target.')];
  }
  head.push(prose(articleForPercent(input.misallocationPct, 1)), percent(input.misallocationPct, 1), prose(' è fuori posizione'));
  if (hasLeverageGap) {
    head.push(prose(" e l'esposizione è "), points(input.leverageGapPp, 0), prose(` ${input.leverageGapPp < 0 ? 'sotto' : 'sopra'} il target di leva`));
  }
  if (untargeted) {
    const names = untargeted.labels.length > 0 ? ` (${untargeted.labels.join(', ')})` : '';
    head.push(prose(` e ${articleForPercent(untargeted.pct, 0)}`), percent(untargeted.pct, 0), prose(` è in classi senza target${names}`));
  }
  return [...head, ...(input.classCount === 0 ? [prose('; nessuna classe ha un target')] : [prose(`; ${bandClause(input.band)} `), ...bandStatesClause(input.above, input.below)]), prose('.')];
}

/** «Obbligazioni è sopra la banda e Azioni sotto» / «tutte le classi sono in banda». */
function bandStatesClause(above: string[], below: string[]): Narrative {
  const is = (names: string[]) => (names.length === 1 ? 'è' : 'sono');
  const list = (names: string[]) => joinList(names.map((name) => [prose(name)]));
  if (above.length === 0 && below.length === 0) return [prose('tutte le classi sono in banda')];
  if (above.length === 0) return [...list(below), prose(` ${is(below)} sotto la banda`)];
  const head: Narrative = [...list(above), prose(` ${is(above)} sopra la banda`)];
  if (below.length === 0) return head;
  return [...head, prose(' e '), ...list(below), prose(' sotto')];
}

/**
 * The rebalance rule in words (AR4, D-RA3) — the reading of the «Regola di ribilanciamento» tile.
 * «5/25: una classe è fuori quando si sposta di 5 punti o di un quarto del suo target, il limite più
 * stretto. Ribilanci vendendo e comprando.» A fixed band names its points, whatever the target.
 * `isDefault` (nothing saved yet) adds «(predefinita)»: the default is named as a default, never
 * printed like a choice the reader made.
 */
const REVIEW_EVERY_ADVERB: Record<ReviewEvery, string> = { month: 'ogni mese', quarter: 'ogni trimestre', semester: 'ogni semestre', year: 'ogni anno' };

export function describeRebalanceRule(rule: RebalanceRule, isDefault = false): Narrative {
  const mark = isDefault ? ' (predefinita)' : '';
  const how: Narrative =
    rule.method === 'trade'
      ? [prose(' Riporti al target: compri e vendi finché la classe torna al suo target.')]
      : rule.method === 'contributionsOnly'
        ? [prose(' Solo versamenti: non vendi mai, i nuovi soldi vanno alle classi sotto target.')]
        : [
            prose(' Tagli il sovrappeso: vendi solo le classi sopra la banda, fino a metà banda, con ordini da almeno '),
            amount(resolveMinSaleEur(rule)),
            prose('; le classi sotto la banda le correggono i versamenti.'),
          ];
  // RC3 (D-RC14): the cadence closes the rule, «Rivedi ogni trimestre.»
  const every: Narrative = [prose(` Rivedi ${REVIEW_EVERY_ADVERB[resolveReviewEvery(rule)]}.`)];
  if (rule.band.type === 'rule525') {
    return [figure('5/25'), prose(`${mark}: una classe è fuori quando si sposta di 5 punti o di un quarto del suo target, il limite più stretto.`), ...how, ...every];
  }
  return [figure(describeBand(rule.band)), prose(`${mark}: una classe è fuori quando si sposta di più di `), points(rule.band.pp), prose(', qualunque sia il suo target.'), ...how, ...every];
}

/** «72,5», «65» — a percentage of the rule's example, without the sign. */
function examplePct(value: number): NarrativeSegment {
  const rounded = Math.round(value * 100) / 100;
  return figure(formatNumberIt(rounded, Number.isInteger(rounded) ? 0 : Number.isInteger(rounded * 10) ? 1 : 2));
}

/**
 * Under the «Come ribilanci» pill (D-RB7): what the chosen method does, and an example on the target
 * of the largest class — «Esempio: Azioni 70%, banda 65–75. Sopra 75 vendi fino a 72,5.» The example
 * is dropped without a class with a target.
 */
export function describeRebalanceMethod(
  rule: RebalanceRule,
  largest: { label: string; targetPercentage: number } | null,
): { sentence: Narrative; example: Narrative | null } {
  const sentence: Narrative =
    rule.method === 'trade'
      ? [prose('Se una classe esce dalla banda, compri e vendi finché torna al suo target.')]
      : rule.method === 'contributionsOnly'
        ? [prose('Non vendi mai. I nuovi soldi vanno alle classi sotto target; una classe sopra rientra solo perché le altre crescono.')]
        : [
            prose('I versamenti vanno alle classi sotto. Vendi solo una classe sopra la banda, fino a metà banda, e solo se la vendita supera '),
            amount(resolveMinSaleEur(rule)),
            prose('.'),
          ];
  if (!largest || largest.targetPercentage <= 0) return { sentence, example: null };
  const target = largest.targetPercentage;
  const b = bandForTarget(rule.band, target);
  const upper = target + b;
  const example: Narrative = [
    prose(`Esempio: ${largest.label} `),
    figure(`${formatNumberIt(target, Number.isInteger(target) ? 0 : 1)}%`),
    prose(', banda '),
    examplePct(Math.max(0, target - b)),
    prose('–'),
    examplePct(upper),
    prose('. Sopra '),
    examplePct(upper),
  ];
  if (rule.method === 'contributionsOnly') example.push(prose(' non vendi: i versamenti vanno alle altre classi.'));
  else example.push(prose(' vendi fino a '), examplePct(rule.method === 'trade' ? target : target + b / 2), prose('.'));
  return { sentence, example };
}

/**
 * The line under the band pill in Bilanciamento (AR4): the pill is a TRIAL for the session while the
 * rule is the account's — said in one 11px line so a different band never passes for the saved one.
 */
export function describeBandTrial(input: { band: RebalanceBand; ruleBand: RebalanceBand }): { isRule: boolean; text: string } {
  const same = input.band.type === input.ruleBand.type && (input.band.type === 'rule525' || (input.ruleBand.type === 'fixed' && input.band.pp === input.ruleBand.pp));
  return same
    ? { isRule: true, text: 'La tua regola' }
    : { isRule: false, text: `Prova · la tua regola è ${describeBand(input.ruleBand)}` };
}

/**
 * What changing the band just did, for a screen reader — «Soglia ±5%: 3 classi su 6 fuori banda.»
 *
 * The band silently rewrites four regions at once (the verdict, this reading, the Piano's whole
 * body and every chip in Per classe). A sighted reader sees them move; without a live region a
 * keyboard reader pressed a button and nothing was announced at all.
 */
export function describeBandChange(input: { band: RebalanceBand; outOfBandCount: number; classCount: number }): string {
  const scope = input.band.type === 'rule525' ? 'Regola 5/25' : `Soglia ${describeBand(input.band)}`;
  if (input.outOfBandCount === 0) return `${scope}: tutte le classi in banda.`;
  const noun = input.outOfBandCount === 1 ? 'classe' : 'classi';
  return `${scope}: ${input.outOfBandCount} ${noun} su ${input.classCount} fuori banda.`;
}

/**
 * The tile's footer: what sits INSIDE the total but cannot move, and what sits OUTSIDE it —
 * two opposite relationships to the number above, hence two sentences, never one figure.
 */
export function describeBalanceFooter(input: { frozen: HoldingsGroup; excluded: HoldingsGroup; netWorth: number }): Narrative | null {
  const parts: Narrative[] = [];
  if (input.frozen.count > 0) {
    parts.push([prose('Nel totale '), amount(input.frozen.total), prose(` non negoziabili (${input.frozen.count} asset: contano nelle percentuali, nessun piano li muove).`)]);
  }
  if (input.excluded.count > 0) {
    parts.push([prose('Fuori dal totale '), amount(input.excluded.total), prose(` esclusi (${input.excluded.count} asset): il patrimonio è `), amount(input.netWorth), prose('.')]);
  }
  if (parts.length === 0) return null;
  return parts.flatMap((part, i) => (i === 0 ? part : [prose(' '), ...part]));
}

// ─── Piano ────────────────────────────────────────────────────────────────────

function operationsCount(n: number, balanced: boolean): Narrative {
  const label = n === 1 ? 'una sola operazione' : `${numberWord(n)} operazioni`;
  return [prose(`, ${label}${balanced ? ' a saldo zero' : ''}`)];
}

/**
 * A move the reader carries out: every buy, and every sell not blocked whole by non-tradable
 * holdings. The reading's «quattro operazioni» and the closed row's answer count the same moves.
 */
function isPlanOperation(move: RebalanceMove): boolean {
  if (move.action === 'COMPRA') return true;
  return move.action === 'VENDI' && !(move.limitedByFrozen && move.amount < MIN_MOVE);
}

function countPlanOperations(moves: RebalanceMove[]): number {
  return moves.filter(isPlanOperation).length;
}

/**
 * AR5 (D-RA6): where the money of a rebalance's purchases comes from when the targets leave a class
 * out — «servono 170.000 € che oggi stanno in classi senza target (Immobili, Liquidità)», or, with
 * sales, «le vendite ne coprono 20.000 €, gli altri 150.000 € oggi stanno in classi senza target (…)».
 * `null` when purchases do not exceed sales by at least 1 € or nothing is untargeted.
 */
function untargetedSourceClause(
  sold: number,
  bought: number,
  untargeted: UntargetedWealth | null | undefined,
  style: 'inline' | 'sentence',
): Narrative | null {
  if (!untargeted || bought - sold < 1) return null;
  const names = untargeted.labels.length > 0 ? ` (${untargeted.labels.join(', ')})` : '';
  const where = ` oggi stanno in classi senza target${names}`;
  if (sold < 1) {
    return style === 'inline'
      ? [prose(': servono '), amount(bought), prose(` che${where}`)]
      : [prose('Servono '), amount(bought), prose(` che${where}`)];
  }
  return style === 'inline'
    ? [prose('; le vendite ne coprono '), amount(sold), prose(', gli altri '), amount(bought - sold), prose(where)]
    : [prose('Le vendite ne coprono '), amount(sold), prose(', gli altri '), amount(bought - sold), prose(where)];
}

/** True when a Ribilancia's reading carries the «senza target» clause — the Piano then adds its line of ways out (AR5). */
export function rebalanceFundedByUntargeted(view: PlanView, untargeted: UntargetedWealth | null | undefined): boolean {
  if (!untargeted || view.mode !== 'rebalance' || view.trades) return false;
  const ops = view.moves.filter(isPlanOperation);
  const sold = ops.filter((m) => m.action === 'VENDI').reduce((sum, m) => sum + m.amount, 0);
  const bought = ops.filter((m) => m.action === 'COMPRA').reduce((sum, m) => sum + m.amount, 0);
  return bought - sold >= 1;
}

/** UM5a N8: from this many operations the reading stops listing them. */
const PLAN_LIST_MAX_OPERATIONS = 3;
/** From this many it also stops saying the totals and keeps the count and the largest. */
const PLAN_COUNT_ONLY_FROM = 10;

interface PlanOrder {
  /** «azioni», «VWCE»: what the order is on, already as it reads after «di». */
  object: string;
  action: 'vendi' | 'compra';
  amount: number;
}

/**
 * The reading of a plan with more than three operations (N8): «sei operazioni, vendi 12.000 € e compra
 * 12.000 € in totale; la maggiore: vendi 5000 € di azioni» from 4 to 9 operations, «10 operazioni; la
 * maggiore: …» from 10, never the list. A tie keeps the first order.
 */
function describeLargePlan(orders: PlanOrder[], untargeted?: UntargetedWealth | null): Narrative {
  const sold = orders.filter((o) => o.action === 'vendi').reduce((sum, o) => sum + Math.abs(o.amount), 0);
  const bought = orders.filter((o) => o.action === 'compra').reduce((sum, o) => sum + Math.abs(o.amount), 0);
  const largest = orders.reduce((best, o) => (Math.abs(o.amount) > Math.abs(best.amount) ? o : best), orders[0]);
  const count = orders.length;
  const sentence: Narrative = [prose(`Per rientrare nella soglia: ${numberWord(count)} operazioni`)];
  if (count < PLAN_COUNT_ONLY_FROM) {
    const totals: Narrative[] = [];
    if (sold > 0) totals.push([prose('vendi '), amount(sold)]);
    if (bought > 0) totals.push([prose('compra '), amount(bought)]);
    sentence.push(prose(', '), ...joinList(totals), prose(' in totale'));
  }
  sentence.push(prose(`; la maggiore: ${largest.action} `), amount(largest.amount), prose(` di ${largest.object}`), prose('.'));
  const source = untargetedSourceClause(sold, bought, untargeted, 'sentence');
  if (source) sentence.push(prose(' '), ...source, prose('.'));
  return sentence;
}

function describeMoves(moves: RebalanceMove[], band: RebalanceBand, untargeted?: UntargetedWealth | null): Narrative {
  if (moves.length === 0) return [prose(`Tutto in linea: nessuna operazione necessaria ${bandClause(band)}.`)];

  const sells = moves.filter((move) => move.action === 'VENDI');
  const buys = moves.filter((move) => move.action === 'COMPRA');
  const operations = countPlanOperations(moves);
  if (operations > PLAN_LIST_MAX_OPERATIONS) {
    return describeLargePlan(
      moves.filter(isPlanOperation).map((move) => ({
        object: classSubject(move.assetClass, move.label).object,
        action: move.action === 'VENDI' ? 'vendi' : 'compra',
        amount: move.amount,
      })),
      untargeted,
    );
  }
  let sold = 0;
  let bought = 0;

  const sellItems: Narrative[] = sells.map((move, i) => {
    const subject = classSubject(move.assetClass, move.label);
    if (move.limitedByFrozen && move.amount < MIN_MOVE) {
      return [prose(`${subject.subject} ${subject.plural ? 'sono' : 'è'} sopra target ma ${subject.plural ? 'tutte' : 'tutta'} non negoziabil${subject.plural ? 'i' : 'e'}`)];
    }
    sold += move.amount;
    const verb = i === 0 ? 'vendi ' : '';
    if (move.limitedByFrozen) {
      return [prose(`${verb}i `), amount(move.amount), prose(` negoziabili di ${subject.object} (il gap è `), amount(move.requestedAmount), prose(')')];
    }
    return [prose(verb), amount(move.amount), prose(` di ${subject.object}`)];
  });
  const buyItems: Narrative[] = buys.map((move) => {
    bought += move.amount;
    return [amount(move.amount), prose(` di ${classSubject(move.assetClass, move.label).object}`)];
  });

  const sentence: Narrative = [prose('Per rientrare nella soglia: ')];
  if (sellItems.length > 0) sentence.push(...sellItems.flatMap((item, i) => (i === 0 ? item : [prose(', '), ...item])));
  if (buyItems.length > 0) {
    if (sellItems.length > 0) sentence.push(prose(sellItems.length > 1 ? ', e ' : ' e '));
    sentence.push(prose('compra '), ...joinList(buyItems));
  }
  if (operations > 0) sentence.push(...operationsCount(operations, Math.abs(sold - bought) < 1));
  // «senza vendere nulla» belongs to a plan that sells nothing: the clause then says where the buys come from.
  const source = untargetedSourceClause(sold, bought, untargeted, 'inline');
  if (source) {
    if (sold < 1) sentence.push(prose(', senza vendere nulla'));
    sentence.push(...source);
  }
  sentence.push(prose('.'));
  return sentence;
}

const MIN_MOVE = 0.5;

function tradeItems(trades: InstrumentTrade[]): { sells: Narrative[]; buys: Narrative[] } {
  const label = (trade: InstrumentTrade) => trade.displayTicker || trade.ticker;
  return {
    sells: trades.filter((t) => t.amount < 0).map((t) => [amount(t.amount), prose(` di ${label(t)}`)]),
    buys: trades.filter((t) => t.amount > 0).map((t) => [amount(t.amount), prose(` di ${label(t)}`)]),
  };
}

function describeTrades(trades: InstrumentTrade[], resultingLeverageRatio: number | null): Narrative {
  if (trades.length === 0) return [prose('Tutto in linea: nessuna operazione riporta esposizione e leva più vicine al target.')];
  if (trades.length > PLAN_LIST_MAX_OPERATIONS) {
    const large = describeLargePlan(
      trades.map((t) => ({ object: t.displayTicker || t.ticker, action: t.amount < 0 ? 'vendi' : 'compra', amount: t.amount })),
    );
    if (resultingLeverageRatio === null) return large;
    return [...large.slice(0, -1), prose('; la leva risultante è '), figure(formatLeverage(resultingLeverageRatio)), prose('.')];
  }
  const { sells, buys } = tradeItems(trades);
  const sentence: Narrative = [prose('Per rientrare nella soglia: ')];
  if (sells.length > 0) sentence.push(prose('vendi '), ...joinList(sells));
  if (buys.length > 0) {
    if (sells.length > 0) sentence.push(prose(sells.length > 1 ? ', e ' : ' e '));
    sentence.push(prose('compra '), ...joinList(buys));
  }
  if (resultingLeverageRatio !== null) sentence.push(prose('; la leva risultante è '), figure(formatLeverage(resultingLeverageRatio)));
  sentence.push(prose('.'));
  return sentence;
}

/** «le azioni non ne prendono» / «la liquidità non ne prende» / «le azioni e la liquidità non ne prendono». */
function overTargetClause(labels: string[], byLabel: Map<string, ClassSubject>): Narrative {
  if (labels.length === 0) return [];
  const subjects = labels.map((label) => byLabel.get(label) ?? { subject: label, plural: false, feminine: false, from: `da ${label}`, object: label });
  const plural = subjects.length > 1 || subjects[0].plural;
  return [prose(`; ${joinList(subjects.map((s) => [prose(s.subject)])).map((seg) => seg.text).join('')} non ne ${plural ? 'prendono' : 'prende'}`)];
}

/** The subjects the plan's class labels map to — labels are what the plan carries, keys are what the prose needs. */
function subjectsByLabel(labels: Record<string, string>): Map<string, ClassSubject> {
  return new Map(Object.entries(labels).map(([key, label]) => [label, classSubject(key, label)]));
}

const LABELS_TO_KEYS: Record<string, string> = Object.fromEntries(
  Object.entries(CLASS_SUBJECTS).map(([key]) => [key, key]),
);

/**
 * The reading of the Piano tile for its mode, from the `PlanView` the page built.
 *
 * `saleTax` is appended to the modes that SELL — a rebalance and a withdrawal — because the figure
 * they name is gross and the money that reaches the account is not. A contribution never sells, so
 * it never carries the clause.
 */
export function describePlan(
  view: PlanView,
  band: RebalanceBand,
  saleTax: SaleTaxEstimate | null = null,
  labels: Record<string, string> = DEFAULT_LABELS,
  untargeted: UntargetedWealth | null = null,
): Narrative {
  const byLabel = subjectsByLabel(labels);
  const subjectFor = (node: { key: string; label: string }) => byLabel.get(node.label) ?? classSubject(LABELS_TO_KEYS[node.key] ?? node.key, node.label);
  /** The tax clause sits INSIDE the full stop the sentence already ends with. */
  const withTax = (sentence: Narrative, netIsTheSubject = false): Narrative => {
    const clause = describeSaleTaxClause(saleTax, netIsTheSubject);
    return clause.length === 0 ? sentence : [...sentence.slice(0, -1), ...clause, prose('.')];
  };

  if (view.mode === 'rebalance') {
    return withTax(view.trades ? describeTrades(view.trades, view.resultingLeverageRatio) : describeMoves(view.moves, band, untargeted));
  }

  if (view.mode === 'contribute') {
    if (view.amount <= 0) return [prose('Inserisci un importo per vedere dove andrebbe.')];
    if (view.trades) {
      if (view.trades.length === 0) return [prose('Con '), amount(view.amount), prose(' in più nessun acquisto avvicina il portafoglio al target.')];
      const { buys } = tradeItems(view.trades);
      return [prose('Con '), amount(view.amount), prose(' in più: '), ...joinList(buys), prose(', solo acquisti.')];
    }
    if (view.nodes.length === 0) return [prose('Con '), amount(view.amount), prose(' in più nessun acquisto avvicina il portafoglio al target.')];
    const items = view.nodes.map((node) => [amount(node.amount), prose(` in ${subjectFor(node).object}`)]);
    return [prose('Con '), amount(view.amount), prose(' in più: '), ...joinList(items), prose(', senza vendere nulla'), ...overTargetClause(view.overTarget, byLabel), prose('.')];
  }

  if (view.amount <= 0) return [prose('Inserisci un importo per vedere da dove conviene prelevare.')];
  if (view.exceedsPortfolio) {
    // Two different failures. Below the tradable total the request simply does not fit, and the
    // old sentence is still the right one. Above it, the request fits but its GROSS does not: the
    // reader asked for a net, so the sentence has to say the net will fall short — the tax clause
    // then names what actually arrives.
    if (!view.grossedUp) {
      return [amount(view.amount), prose(' superano i '), amount(view.tradableTotal), prose(' negoziabili: il piano liquida tutto.')];
    }
    // The full stop is its OWN segment: `withTax` inserts the clause before it, and a stop glued to
    // the prose would be sliced away with the words it sits on.
    return withTax([
      prose('Per prelevare '),
      amount(view.amount),
      prose(' netti servirebbe vendere più dei '),
      amount(view.tradableTotal),
      prose(' negoziabili: il piano liquida tutto'),
      prose('.'),
    ]);
  }
  // «Prelevare 1000 €» means 1000 € IN HAND, so the head names the net first and the gross second:
  // the rows below add up to the gross, and a reader who checks them must find the figure named.
  // The leverage engine is grossed up by the same fixed point, so it takes the same head.
  const head: Narrative = view.grossedUp
    ? [prose('Per prelevare '), amount(view.amount), prose(' netti vendi '), amount(view.grossAmount), prose(': ')]
    : [prose('Per prelevare '), amount(view.amount), prose(': ')];
  if (view.trades) {
    if (view.trades.length === 0) return [prose('Per prelevare '), amount(view.amount), prose(' nessuna vendita avvicina il portafoglio al target.')];
    const { sells } = tradeItems(view.trades);
    // «netti vendi 1080 €: vendi 648 € di…» would say the verb twice; the grossed head already has it.
    return withTax([...head, ...(view.grossedUp ? [] : [prose('vendi ')]), ...joinList(sells), prose('.')], view.grossedUp);
  }
  if (view.nodes.length === 0) return [prose('Per prelevare '), amount(view.amount), prose(' nessuna vendita avvicina il portafoglio al target.')];
  if (view.nodes.length === 1) {
    const subject = subjectFor(view.nodes[0]);
    const over = view.overTarget.includes(view.nodes[0].label);
    return withTax([...head, prose(`tutto ${subject.from}`), ...(over ? [prose(`, che ${subject.plural ? 'sono' : 'è'} sopra target`)] : []), prose('.')], view.grossedUp);
  }
  const items = view.nodes.map((node) => [amount(node.amount), prose(` ${subjectFor(node).from}`)]);
  return withTax(
    [...head, ...joinList(items), ...(view.overTarget.length > 0 ? [prose(', partendo da ciò che è sopra target')] : []), prose('.')],
    view.grossedUp,
  );
}

const DEFAULT_LABELS: Record<string, string> = {
  equity: 'Azioni',
  bonds: 'Obbligazioni',
  crypto: 'Criptovalute',
  realestate: 'Immobili',
  cash: 'Liquidità',
  commodity: 'Materie Prime',
  trendFollowing: 'Trend Following',
  carry: 'Carry',
};

/**
 * «; incassi 19.000 € netti, dopo circa 3000 € di ritenuta» — what a plan's sells actually deliver.
 *
 * In regime amministrato the broker withholds on the day of the sale, so a bare «vendi 22.000 €» is
 * a gross figure the reader never sees whole. When the estimate is not available the clause is
 * DROPPED, not softened (The Narrative Honesty Rule) — and the footer then keeps saying the tax is
 * not counted, so the surface never both hides a figure and implies it was included.
 */
export function describeSaleTaxClause(estimate: SaleTaxEstimate | null, netIsTheSubject = false): Narrative {
  if (!estimate || estimate.tax === null || estimate.net === null) return [];
  if (estimate.tax < 1) {
    return [prose('; nessuna ritenuta, le posizioni da vendere non sono in guadagno')];
  }
  // On a withdrawal the headline already opens on the net («Per prelevare 1000 € netti…»), so the
  // clause names only what the broker keeps: repeating the net would print it twice in one sentence.
  if (netIsTheSubject) return [prose('; la ritenuta stimata è '), amount(estimate.tax)];
  return [prose('; incassi '), amount(estimate.net), prose(' netti, dopo circa '), amount(estimate.tax), prose(' di ritenuta')];
}

/**
 * The disclaimer under the plan, per mode and per engine — the same words the panels carried.
 *
 * `taxEstimated` swaps the «le tasse sulla plusvalenza non sono considerate» admission for the
 * method behind the figure the reading now prints. The two must never both appear: a footer that
 * disclaims a tax the sentence above just quoted contradicts its own tile.
 */
export function describePlanFooter(mode: PlanMode, leveraged: boolean, taxEstimated = false): string {
  const disclaimer = 'Stima indicativa, non un consiglio finanziario.';
  const taxNote = taxEstimated
    ? 'La ritenuta è stimata sulla plusvalenza della quota venduta, al netto di eventuali minusvalenze pregresse che non sono considerate.'
    : 'Le tasse sulla plusvalenza non sono considerate.';
  if (mode === 'rebalance') {
    return leveraged
      ? `Operazioni sugli strumenti reali che detieni, a saldo cassa nullo, per riportare l'esposizione nozionale di ogni classe verso il target. ${taxNote} ${disclaimer}`
      : `Le vendite sono limitate a ciò che puoi negoziare. ${taxNote} ${disclaimer}`;
  }
  if (mode === 'contribute') {
    return leveraged
      ? `Ripartisce la nuova liquidità sugli strumenti reali che detieni (solo acquisti), verso l'esposizione nozionale target di ogni classe. ${disclaimer}`
      : `Colma prima le classi e le sottocategorie sotto target, senza vendere nulla. Sul singolo strumento segue i tuoi asset specifici, se configurati; altrimenti ripartisce in proporzione a quanto detieni. ${disclaimer}`;
  }
  return leveraged
    ? `Raccoglie la cifra vendendo gli strumenti reali che detieni (solo vendite), riportando l'esposizione nozionale verso il target. ${taxNote} ${disclaimer}`
    : `Attinge prima da classi e sottocategorie sopra target, così il prelievo ti riavvicina all'obiettivo. Dove non c'è un target, ripartisce in proporzione a quanto detieni. ${taxNote} ${disclaimer}`;
}

// ─── Per classe ───────────────────────────────────────────────────────────────

/**
 * The line under a class's name in Per classe (D-RB5, the sketch): what happens to it, by state and
 * method — «alla revisione: 3.500 € di esposizione fino a metà banda», «la correggono i versamenti»,
 * «rientra con il piano a marzo 2027». Empty inside the band.
 */
export function describeClassCure(row: ClassBandRow, rule: RebalanceRule): string {
  const own = describeOwnCure(row, rule);
  const cure = row.ruleSale ? [own, row.ruleSale.cure === 'openSale' ? 'una vendita confermata è da registrare' : 'con la tua regola alla revisione si vende'].filter(Boolean).join(', ') : own;
  if (!row.planEnd || (row.state === 'in' && row.planEnd.state === 'in')) return cure;
  // D-SP7: where the plan leaves the class, the same figure as «Dove porta il piano».
  const end = formatPercentage(row.planEnd.percentage, 1);
  if (row.cure === 'reenter') return `${cure}, ${end} a fine piano`;
  const goesOut = row.planEnd.state !== 'in' && row.planEnd.state !== row.state;
  const plan = `con il piano: ${end} a ${monthLabelLong(row.planEnd.month)}${goesOut ? `, ${row.planEnd.state === 'above' ? 'sopra' : 'sotto'} la banda` : ''}`;
  return cure ? `${cure} · ${plan}` : plan;
}

function describeOwnCure(row: ClassBandRow, rule: RebalanceRule): string {
  const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);
  switch (row.cure) {
    case 'sellToHalfBand':
      return `alla revisione: ${euro(row.excessEur)} di esposizione fino a metà banda`;
    case 'belowMinimum':
      return `${euro(row.excessEur)} fino a metà banda, sotto l'ordine minimo di ${euro(resolveMinSaleEur(rule))}: nessuna vendita`;
    case 'sellToTarget':
      return 'vendi fino al target';
    case 'buy':
      return 'compra fino al target';
    case 'contributions':
      return 'la correggono i versamenti';
    case 'dilute':
      return 'la diluiscono i versamenti';
    case 'reenter':
      return `rientra con il piano da ${reentryWhen(row)}`;
    case 'endsBelow':
      return row.ruleSale?.cure === 'openSale' ? 'si cambia il piano' : 'non si vende, si cambia il piano';
    case 'noSale':
      return noSaleClause(row, rule);
    case 'openSale':
      return `la revisione confermata vende ${euro(row.excessEur)}, da registrare`;
    case 'planShort':
    case 'none':
      return '';
  }
}

/** The cure as the Per classe reading says it — the sale's figure stays on the row. */
function readingCure(row: ClassBandRow): string {
  // The account's minimum is not known here, so the sentence does not name it.
  switch (row.cure === 'noSale' && row.noSaleWhy === 'belowMinimum' ? 'belowMinimum' : row.cure) {
    case 'sellToHalfBand':
      return 'alla revisione si vende fino a metà banda';
    case 'belowMinimum':
      return "la vendita resterebbe sotto l'ordine minimo: nessuna vendita";
    default:
      return describeClassCure(row, { band: { type: 'rule525' }, method: 'trade' });
  }
}

/**
 * «Obbligazioni è sopra la banda: alla revisione si vende fino a metà banda. Azioni è sotto la banda:
 * la correggono i versamenti. Materie Prime, Trend Following e Carry sono in banda.» (D-RB5, the
 * sketch.) With every class inside: «Tutte e cinque le classi sono in banda; la più lontana è …».
 */
export function describeClasses(rows: ClassBandRow[], untargeted: string[] = []): Narrative | null {
  if (rows.length === 0) return untargeted.length > 0 ? [prose(NO_TARGETED_CLASS)] : null;
  return [...describeCountedClasses(rows), ...untargetedSentence(untargeted)];
}

function describeCountedClasses(rows: ClassBandRow[]): Narrative {
  const inBand = rows.filter((row) => row.state === 'in');
  const plan = describeClassesWithPlan(rows);
  if (plan) return plan;

  if (inBand.length === rows.length) {
    const farthest = rows.reduce((best, row) => (Math.abs(row.differencePp) > Math.abs(best.differencePp) ? row : best));
    const head = rows.length === 1 ? "L'unica classe è in banda" : `Tutte e ${numberWord(rows.length)} le classi sono in banda`;
    if (rows.length === 1 || Math.abs(farthest.differencePp) < 0.05) return [prose(`${head}.`)];
    return [prose(`${head}; la più lontana è ${farthest.label}, `), points(farthest.differencePp), prose(` ${farthest.differencePp > 0 ? 'sopra' : 'sotto'} il target.`)];
  }

  const out: Narrative = rows
    .filter((row) => row.state !== 'in')
    .flatMap((row, i) => [prose(`${i === 0 ? '' : ' '}${row.label} è ${stateWord(row)} la banda: ${readingCure(row)}.`)]);
  if (inBand.length === 0) return out;
  const names = joinList(inBand.map((row) => [prose(row.label)]));
  return [...out, prose(' '), ...names, prose(inBand.length === 1 ? ' è in banda.' : ' sono in banda.')];
}

/**
 * D-SP7: «Due classi su cinque sono fuori banda. Sotto ognuna trovi dove la porta il piano.» — each row carries its
 * own line, so the reading counts. Null without an active plan, or with every class inside now and at its end.
 */
function describeClassesWithPlan(rows: ClassBandRow[]): Narrative | null {
  if (!rows.some((row) => row.planEnd)) return null;
  const out = rows.filter((row) => row.state !== 'in');
  const leaving = rows.filter((row) => row.state === 'in' && endsOut(row));
  if (out.length + leaving.length === 0) return null;
  const total = numberWord(rows.length);
  const head =
    out.length === 0
      ? 'Oggi nessuna classe è fuori banda.'
      : out.length === 1
        ? `Una classe su ${total} è fuori banda. Sotto trovi dove la porta il piano.`
        : `${capitalize(numberWord(out.length))} classi su ${total} sono fuori banda. Sotto ognuna trovi dove la porta il piano.`;
  const names = joinList(leaving.map((row) => [prose(row.label)])).map((segment) => segment.text).join('');
  const tail = leaving.length === 0 ? '' : leaving.length === 1 ? ` ${names} è in banda oggi, ma il piano la porta fuori.` : ` ${names} sono in banda oggi, ma il piano le porta fuori.`;
  return [prose(`${head}${tail}`)];
}

/**
 * Per classe's footer (D-RB5, the sketch): what the light strip on each bar is, and what the saved
 * method does with a class outside it. «La fascia chiara è la banda della regola 5/25 attorno al
 * target. Si vende solo una classe sopra la banda, fino a metà banda; quelle sotto le correggono i
 * versamenti.»
 */
export function describePerClasseFooter(band: RebalanceBand, method: RebalanceRule['method'], withPlan = false): string {
  const which = band.type === 'rule525' ? 'della regola 5/25' : `del ${describeBand(band)}`;
  const how =
    method === 'trade'
      ? 'Una classe fuori banda si riporta al target, comprando o vendendo.'
      : method === 'contributionsOnly'
        ? 'Non si vende mai: i versamenti vanno alle classi sotto, quelle sopra le diluiscono.'
        : `Si vende solo una classe sopra la banda, fino a metà banda; quelle sotto ${withPlan ? 'si correggono comprando' : 'le correggono i versamenti'}.`;
  return `La fascia chiara è la banda ${which} attorno al target. ${how}`;
}

/** «Obbligazioni sopra, Azioni sotto» — the «Fuori banda» KPI's caption; «nessuna» inside. */
export function describeOutOfBandCaption(rows: Pick<ClassBandRow, 'label' | 'state'>[]): string {
  const out = rows.filter((row) => row.state !== 'in');
  if (out.length === 0) return 'nessuna';
  return out.map((row) => `${row.label} ${stateWord(row)}`).join(', ');
}

/** The ring's accessible name: «3 classi su 5 in banda: Obbligazioni sopra, Azioni sotto». */
export function describeBandRing(rows: Pick<ClassBandRow, 'label' | 'state'>[]): string {
  const inBand = rows.filter((row) => row.state === 'in').length;
  const head = `${inBand} ${inBand === 1 ? 'classe' : 'classi'} su ${rows.length} in banda`;
  return inBand === rows.length ? head : `${head}: ${describeOutOfBandCaption(rows)}`;
}

// ─── Esposizione ──────────────────────────────────────────────────────────────

/**
 * «Il titolo più pesante è Apple (4,1% dell'azionario, in 3 strumenti); il primo settore è
 * Tecnologia (24,3%) e iShares gestisce il 22% del portafoglio; gran parte del rischio valutario
 * è in Dollaro USA (78%), anche se ogni tuo strumento quota in euro.» Null when nothing was read.
 *
 * The currency clause appears ONLY under the contrast the Valuta view exists to surface (every
 * instrument quotes in EUR, the real exposure is elsewhere) — otherwise it stays out of this
 * composite sentence; a plain top-currency line lives in the Valuta view itself when selected.
 *
 * The clause of the view the reader is IN comes first (upstream, 2026-09-21). The tile shows one
 * list at a time, and a reading that opened on the heaviest holding while the list ranked issuers
 * answered a question nobody had asked. The other facts stay, as the context of the first one;
 * Geografia has no clause of its own, so it keeps the holding-first order.
 */
export function describeExposure(highlights: ExposureHighlights, view: ExposureViewKey = 'holdings'): Narrative | null {
  /**
   * A clause that OPENS on a proper name is never capitalised: the issuer's own spelling is the
   * fact, and «iShares» turned into «IShares» is the app correcting a brand.
   */
  type Clause = { narrative: Narrative; opensOnProperName: boolean };

  const holdingClause = (): Clause | null => {
    if (!highlights.topHolding) return null;
    const { name, pct, sourceCount } = highlights.topHolding;
    return {
      narrative: [prose(`il titolo più pesante è ${name} (`), percent(pct, 1), prose(` dell'azionario, in ${sourceCount} strument${sourceCount === 1 ? 'o' : 'i'})`)],
      opensOnProperName: false,
    };
  };
  const sectorClause = (): Clause | null =>
    highlights.topSector
      ? {
          narrative: [prose(`il primo settore è ${highlights.topSector.label} (`), percent(highlights.topSector.pct, 1), prose(')')],
          opensOnProperName: false,
        }
      : null;
  const issuerClause = (): Clause | null => {
    if (!highlights.topIssuer) return null;
    const { family, pct } = highlights.topIssuer;
    return {
      narrative: [prose(`${family} gestisce ${articleForPercent(pct, 0)}`), figure(`${Math.round(pct)}%`), prose(' del portafoglio')],
      opensOnProperName: true,
    };
  };
  const currencyClause = (): Clause | null => {
    if (!highlights.currencyQuotationContrast || !highlights.topCurrency) return null;
    const { label, pct } = highlights.topCurrency;
    return {
      narrative: [prose(`gran parte del rischio valutario è in ${label} (`), percent(pct, 0), prose('), anche se ogni tuo strumento quota in euro')],
      opensOnProperName: false,
    };
  };

  const order: Array<Clause | null> =
    view === 'sectors'
      ? [sectorClause(), holdingClause(), issuerClause(), currencyClause()]
      : view === 'issuers'
        ? [issuerClause(), holdingClause(), sectorClause(), currencyClause()]
        : view === 'currency'
          ? [currencyClause(), holdingClause(), sectorClause(), issuerClause()]
          : [holdingClause(), sectorClause(), issuerClause(), currencyClause()];

  const clauses = order.filter((clause): clause is Clause => clause !== null);
  if (clauses.length === 0) return null;
  const [first, ...rest] = clauses;
  const sentence: Narrative = first.opensOnProperName
    ? [...first.narrative]
    : [prose(capitalize(first.narrative[0].text)), ...first.narrative.slice(1)];
  if (rest.length > 0) sentence.push(prose('; '), ...joinList(rest.map((clause) => clause.narrative)));
  sentence.push(prose('.'));
  return sentence;
}

/** What an empty exposure view means — the rule each list encoded, one line, no figure. */
export function describeExposureEmpty(view: ExposureViewKey): string {
  switch (view) {
    case 'holdings':
      return 'Nessun titolo riconosciuto: verifica che i ticker siano noti a Yahoo Finance o nella tabella curata.';
    case 'sectors':
      return 'Nessun dato settoriale per gli strumenti in portafoglio.';
    case 'geography':
      return 'Nessun dato geografico per gli strumenti in portafoglio.';
    case 'currency':
      return 'Nessun dato valutario per gli strumenti in portafoglio.';
    case 'issuers':
      return 'Nessun emittente riconosciuto.';
  }
}

/** «a, b e c» for plain instrument-name lists — the coverage line's parenthetical, not a `Narrative`. */
function joinNamesItalian(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** What "no security-level look-through" is called, per view — only holdings/sectors/geography
 *  ever populate `notApplicabile` (a currency or an issuer applies to every instrument). */
const LOOKTHROUGH_NOUN: Record<ExposureViewKey, string> = {
  holdings: 'azionaria',
  sectors: 'azionaria',
  geography: 'geografica',
  currency: 'valutaria',
  issuers: 'sull’emittente',
};

/**
 * The coverage line — replaces the old "12 asset su 15 analizzati", which counted an asset as
 * analysed even when nothing came back for it. Up to three sentences, each naming a distinct
 * destiny: `letta` is always said; `nonApplicabile` (a class with NO look-through by nature —
 * gold, managed futures, carry) and `nonLetta` (in scope, just not covered yet) only appear when
 * non-zero, so the reader never has to infer which is which from a single blended percentage.
 */
export function describeExposureCoverage(summary: ExposureCoverageSummary): string {
  const readPctText = formatPercentage(summary.readPct, 0);
  const sentences = [
    `Dei ${cachedFormatCurrencyEUR(summary.baseEur, true)} di ${summary.baseLabel} ne leggo ${articleForPercent(summary.readPct, 0)}${readPctText}.`,
  ];

  if (summary.notApplicableEur > 0.5 && summary.notApplicableInstruments.length > 0) {
    const verb = summary.notApplicableInstruments.length === 1 ? 'non ha' : 'non hanno';
    sentences.push(
      `${cachedFormatCurrencyEUR(summary.notApplicableEur, true)} (${joinNamesItalian(summary.notApplicableInstruments)}) ${verb} una composizione ${LOOKTHROUGH_NOUN[summary.view]} per natura.`
    );
  }

  if (summary.unreadEur > 0.5 && summary.unreadInstruments.length > 0) {
    const verb = summary.unreadInstruments.length === 1 ? 'non è ancora letto' : 'non sono ancora letti';
    sentences.push(`${cachedFormatCurrencyEUR(summary.unreadEur, true)} (${joinNamesItalian(summary.unreadInstruments)}) ${verb}.`);
  }

  return sentences.join(' ');
}

const EXPOSURE_METHOD =
  'Titoli e settori dalle prime ~10 posizioni per fondo (Yahoo Finance o un alias curato); geografia e valuta da una tabella curata, aggiornata periodicamente.';

/** The tile's footer: the method, then the day of the last computation AND the oldest curated
 *  fact this computation relied on, when older — a fresh Yahoo call can still rest on a
 *  months-old factsheet. */
export function describeExposureFooter(computedAt: string | null, oldestProfileAsOf: string | null): string {
  const parts = [EXPOSURE_METHOD];
  const computedDate = computedAt ? new Date(computedAt) : null;
  if (computedDate && !Number.isNaN(computedDate.getTime())) {
    const day = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Rome' }).format(computedDate);
    parts.push(`Aggiornato il ${day}.`);
  }
  const asOfDate = oldestProfileAsOf ? new Date(oldestProfileAsOf) : null;
  if (asOfDate && !Number.isNaN(asOfDate.getTime())) {
    const day = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Rome' }).format(asOfDate);
    parts.push(`La tabella curata più vecchia usata risale al ${day}.`);
  }
  return parts.join(' ');
}

// ─── Previdenza ───────────────────────────────────────────────────────────────

export interface PensionInput {
  fundCount: number;
  fundValue: number;
  fundSlices: ClassSlice[];
  combinedTotal: number;
  combinedSlices: ClassSlice[];
  hasExcluded: boolean;
  allFrozen: boolean;
}

/** «per il 70% obbligazioni e il 30% azioni» — a mix as a list, class names as bare objects. */
function mixList(slices: ClassSlice[], decimals: number): Narrative {
  return joinList(slices.map((slice) => [prose(articleForPercent(slice.percentage, decimals)), percent(slice.percentage, decimals), prose(` ${classSubject(slice.assetClass, slice.label).object}`)]));
}

/**
 * «Il fondo pensione (42.000 €) è per il 70% obbligazioni e il 30% azioni ed è già dentro il
 * totale allocato come non negoziabile; sull'intero patrimonio (425.000 €, esclusi compresi) gli
 * immobili pesano il 42,4% e le azioni il 33,6%.»
 */
export function describePension(input: PensionInput): Narrative {
  const many = input.fundCount > 1;
  const head: Narrative = [prose(many ? `I ${input.fundCount} fondi pensione (` : 'Il fondo pensione ('), amount(input.fundValue), prose(many ? ') sono per ' : ') è per '), ...mixList(input.fundSlices, 0)];
  const role = input.allFrozen
    ? prose(many ? ' e sono già dentro il totale allocato come non negoziabili' : ' ed è già dentro il totale allocato come non negoziabile')
    : prose(many ? ', ma non tutti dentro il totale allocato' : ', ma fuori dal totale allocato');
  const sentence: Narrative = [...head, role];

  const [top, second] = input.combinedSlices;
  if (top) {
    const topSubject = classSubject(top.assetClass, top.label);
    sentence.push(
      prose(`; sull'intero patrimonio (`),
      amount(input.combinedTotal),
      prose(`${input.hasExcluded ? ', esclusi compresi' : ''}) ${topSubject.subject} ${topSubject.plural ? 'pesano' : 'pesa'} ${articleForPercent(top.percentage, 1)}`),
      percent(top.percentage, 1),
    );
    if (second) {
      sentence.push(prose(` e ${classSubject(second.assetClass, second.label).subject} ${articleForPercent(second.percentage, 1)}`), percent(second.percentage, 1));
    }
  }
  sentence.push(prose('.'));
  return sentence;
}

/** «Cometa · 42.000 € · non negoziabile» — the Previdenza tile's aside. */
export function describePensionAside(input: { fundNames: string[]; fundValue: number; allFrozen: boolean }): string {
  const names = input.fundNames.length > 0 ? input.fundNames.join(', ') : 'Fondo pensione';
  const parts = [names, cachedFormatCurrencyEUR(input.fundValue, true)];
  if (input.allFrozen) parts.push(input.fundNames.length > 1 ? 'non negoziabili' : 'non negoziabile');
  return parts.join(' · ');
}

// ─── Dettaglio ────────────────────────────────────────────────────────────────

/** «1 asset, 42.000 €: contano nel totale e nelle percentuali, ma nessun piano li muove; il ruolo si cambia in Patrimonio.» */
export function describeFrozen(group: HoldingsGroup): Narrative {
  return [prose(`${group.count} asset, `), amount(group.total), prose(': contano nel totale e nelle percentuali, ma nessun piano li muove; il ruolo si cambia in Patrimonio.')];
}

/**
 * The line under a class row whose value is NEGATIVE — the debts that follow their assets into
 * the allocation (`resolveAllocationRoleWithin`, 2026-10-17) outweigh what the class holds. Declared,
 * never clamped (the owner's call): the percentages stay on the net total, and the row says why
 * its figure is below zero. The class decides the words: a personal loan nets Liquidità, a
 * mortgage Immobili; any other class reads the generic form.
 */
export function describeNegativeClassNote(assetClass: string, value: number): string {
  const figure = formatEuroMinus(value);
  const cause =
    assetClass === 'cash'
      ? 'i prestiti superano i conti'
      : assetClass === 'realestate'
        ? 'i mutui superano gli immobili'
        : 'i debiti superano gli asset della classe';
  return `${figure}: ${cause}`;
}

/** «2 asset, 200.000 €: nel patrimonio, fuori da ogni calcolo di questa pagina; per questo il totale allocato è più basso del patrimonio netto.» */
export function describeExcluded(group: HoldingsGroup): Narrative {
  return [prose(`${group.count} asset, `), amount(group.total), prose(': nel patrimonio, fuori da ogni calcolo di questa pagina; per questo il totale allocato è più basso del patrimonio netto.')];
}

// ─── The closed rows' answers (landscape index) ───────────────────────────────

/**
 * The longest answer the landscape index holds whole (2026-10-16): past it the class name would
 * be cut beside its figure — «Trend Following +12.345 €» keeps its scope instead.
 */
const ANSWER_MAX_CHARS = 22;

/** The answer as the index lays it out: each segment trimmed, one gap between them. */
function answerLength(answer: Narrative): number {
  return answer.map((segment) => segment.text.trim()).join(' ').length;
}

export interface AllocazioneClosedAnswersInput {
  /** The active classes (`activeClassGaps`), as the Per classe reading gets them. */
  gaps: ClassGap[];
  planView: PlanView | null;
  pension: PensionInput | null;
  /** RC3: the orders of the review the Piano shows (proposed or saved); `undefined` = the old Ribilancia reading. */
  reviewOrderCount?: number;
}

/**
 * «Immobili +250.000 €» — the class farthest from its target in EURO, signed as its row prints it
 * (+ too much, − missing) and uncoloured like the reading: Bilanciamento's legend prints every
 * class's share, and the verdict the drifts in points, so the euro is the one figure left. Null
 * when every class is in line (the reading then speaks in points) and past `ANSWER_MAX_CHARS`.
 */
function perClasseAnswer(gaps: ClassGap[]): Narrative | null {
  if (gaps.every((gap) => gap.action === 'OK')) return null;
  const largest = largestGapByValue(gaps);
  if (!largest) return null;
  const answer: Narrative = [prose(largest.label), figure(formatSignedEuro(largest.differenceValue, true))];
  return answerLength(answer) <= ANSWER_MAX_CHARS ? answer : null;
}

/**
 * «quattro operazioni» / «una sola operazione» / «nessuna operazione» — the moves of Ribilancia,
 * counted as the reading counts them, in words: no figure. Null in Versa and Preleva (their
 * sentences restate the verdict's «con 1000 € in più» and never fit), on the leverage engine (its
 * reading names trades, not a count) and when every move is blocked by non-tradable holdings.
 */
function pianoAnswer(view: PlanView | null): Narrative | null {
  if (!view || view.mode !== 'rebalance' || view.trades) return null;
  if (view.moves.length === 0) return [prose('nessuna operazione')];
  const operations = countPlanOperations(view.moves);
  if (operations === 0) return null;
  return [prose(operations === 1 ? 'una sola operazione' : `${numberWord(operations)} operazioni`)];
}

/** «nessun ordine» · «un ordine» · «tre ordini» — the review's row in the landscape index (RC3). */
function reviewAnswer(count: number): Narrative {
  if (count === 0) return [prose('nessun ordine')];
  return [prose(count === 1 ? 'un ordine' : `${numberWord(count)} ordini`)];
}

/**
 * «Azioni 100%» — the funds' own mix, its largest slice, to the unit like the reading. Not the
 * funds' value (Bilanciamento's footer prints it) nor the whole net worth's mix (its legend).
 */
function previdenzaAnswer(pension: PensionInput | null): Narrative | null {
  const top = pension?.fundSlices[0];
  if (!top) return null;
  return [prose(top.label), percent(top.percentage, 0)];
}

/**
 * What each closed row of Allocazione answers in the landscape index (2026-10-16): one figure per
 * row that the strip, THE tile and the verdict's first sentence do not print, read from what the
 * page already computed; null where the row keeps its scope. Esposizione is always null: below
 * `desktop:` its profiles are read only once its row is opened, and an answer that appears only
 * after a first opening would make the index differ between two visits.
 */
export function describeAllocazioneClosedAnswers(input: AllocazioneClosedAnswersInput): RowAnswerMap {
  return {
    [ALLOCAZIONE_SECTION_IDS.perClasse]: perClasseAnswer(input.gaps),
    [ALLOCAZIONE_SECTION_IDS.piano]: input.reviewOrderCount !== undefined ? reviewAnswer(input.reviewOrderCount) : pianoAnswer(input.planView),
    [ALLOCAZIONE_SECTION_IDS.esposizione]: null,
    [ALLOCAZIONE_SECTION_IDS.previdenza]: previdenzaAnswer(input.pension),
  };
}

// ─── Effetto dei target (AR6, doc/allocazione-revisione/README.md § 5.5) ─────────────────────────

/** The id of the closed row below `desktop:` (`useMobileSections`, memory `mobile-sections:allocation:strategia`). */
export const STRATEGIA_EFFECT_SECTION_ID = 'strategia-effetto';

/** «20.000 € di azioni» / «20.000 € di azioni e 5.000 € di oro»: one amount per class. */
function movedClauses(rows: TargetsEffectRow[]): NarrativeSegment[] {
  const out: NarrativeSegment[] = [];
  rows.forEach((row, i) => {
    if (i > 0) out.push(prose(i === rows.length - 1 ? ' e ' : ', '));
    out.push(amount(row.amount), prose(` di ${row.label.toLowerCase()}`));
  });
  return out;
}

/**
 * The tile's reading: what Bilanciamento would do with the DRAFT's targets under the DRAFT's band.
 * «Con questi target, con la regola 5/25, Bilanciamento venderebbe 20.000 € di azioni e comprerebbe
 * 20.000 € di obbligazioni.» / «… non muoverebbe nulla.» A sale and a purchase of 0 € are not a move.
 */
export function describeTargetsEffect(effect: TargetsEffect, band: RebalanceBand): Narrative {
  const sells = effect.rows.filter((row) => row.action === 'VENDI' && row.amount > 0.5);
  const buys = effect.rows.filter((row) => row.action === 'COMPRA' && row.amount > 0.5);
  const contributionsOnly = effect.method === 'contributionsOnly';
  const excessOnly = effect.method === 'excessOnly';
  const head = [
    prose(`Con questi target, con la regola `),
    figure(describeBand(band)),
    prose(contributionsOnly ? ' e solo nuovi versamenti, ' : excessOnly ? ' e il taglio del sovrappeso, ' : ', Bilanciamento '),
  ];
  const out: Narrative = [...head];
  if (sells.length === 0 && buys.length === 0) {
    out.push(prose(contributionsOnly ? 'Bilanciamento non chiederebbe nuovi versamenti.' : excessOnly ? 'Bilanciamento non chiederebbe nulla.' : 'non muoverebbe nulla.'));
  } else if (contributionsOnly) {
    out.push(prose('Bilanciamento userebbe i nuovi versamenti per comprare '), ...movedClauses(buys), prose(', senza vendere nulla.'));
  } else if (excessOnly) {
    if (sells.length > 0) out.push(prose('alla revisione si venderebbero '), ...movedClauses(sells), prose(' fino a metà banda'));
    if (sells.length > 0 && buys.length > 0) out.push(prose(', e '));
    if (buys.length > 0) out.push(prose('i nuovi versamenti comprerebbero '), ...movedClauses(buys));
    out.push(prose('.'));
  } else {
    if (sells.length > 0) out.push(prose('venderebbe '), ...movedClauses(sells));
    if (sells.length > 0 && buys.length > 0) out.push(prose(' e '));
    if (buys.length > 0) out.push(prose('comprerebbe '), ...movedClauses(buys));
    out.push(prose('.'));
  }
  // The same clause Bilanciamento closes its plan with (AR5): wealth in classes the draft does not name stays where it is.
  if (effect.untargeted) {
    out.push(prose(' '), amount(effect.untargeted.value), prose(` restano in classi senza target${effect.untargeted.labels.length > 0 ? ` (${effect.untargeted.labels.join(', ')})` : ''}.`));
  }
  return out;
}

/** The draft cannot be measured: the problem, then when the effect comes back (D-RA5). */
export function describeTargetsEffectProblem(problem: TargetProblem): Narrative {
  if (problem.kind === 'total-below-100') {
    return [prose('Il totale è '), figure(formatPercentage(problem.total, 0)), prose(": l'effetto si calcola quando arriva a "), figure('100'), prose('.')];
  }
  return [...describeTargetProblem(problem), prose(" L'effetto si calcola quando è a posto.")];
}

/** «Il portafoglio modello pesa Azioni 60%, 10 punti sopra il nuovo target: ricalcolalo dopo il salvataggio.» */
export function describeModelGap(gap: TargetsEffectModelGap): Narrative {
  const diff = Math.abs(gap.modelPct - gap.targetPct);
  const direction = gap.modelPct > gap.targetPct ? 'sopra' : 'sotto';
  return [
    prose(`Il portafoglio modello pesa ${gap.label} `),
    figure(formatPercentage(gap.modelPct, 0)),
    prose(', '),
    figure(formatPercentage(diff, 0).replace('%', '')),
    prose(` ${diff === 1 ? 'punto' : 'punti'} ${direction} il nuovo target: ricalcolalo dopo il salvataggio.`),
  ];
}

/** The closed row's answer: «compri 20.000 € · vendi 20.000 €» / «niente da muovere»; null on a draft with a problem. */
export function describeTargetsEffectAnswer(effect: TargetsEffect | null): Narrative | null {
  if (!effect) return null;
  if (effect.bought < 0.5 && effect.sold < 0.5) return [prose('niente da muovere')];
  const parts: Narrative = [];
  if (effect.bought >= 0.5) parts.push(prose('compri'), amount(effect.bought));
  if (effect.bought >= 0.5 && effect.sold >= 0.5) parts.push(prose('·'));
  if (effect.sold >= 0.5) parts.push(prose('vendi'), amount(effect.sold));
  return parts;
}
