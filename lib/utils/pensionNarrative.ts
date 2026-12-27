/**
 * Previdenza's words: the verdict that answers «il fondo sta lavorando?» before any number, and
 * the reading line under each tile.
 *
 * Same design as the other `*Narrative.ts` modules: every function is pure and returns a
 * `Narrative` (segments flagged `mono`) rendered by `NarrativeText`; the phrasings are pinned by
 * `__tests__/pensionNarrative.test.ts`, and a sentence never claims what the data cannot support
 * (DESIGN.md → The Narrative Honesty Rule). Three rules of this page:
 *
 *  - **Three causes, three numbers, never one blended percentage.** The verdict names the market
 *    (TWR), the employer's share (compensation, in euro) and the IRPEF saving (in euro) as three
 *    clauses; a cause with nothing behind it drops its clause instead of printing a zero.
 *  - **A return that is not a measure is said as such** — «il rendimento non è misurabile perché
 *    mancano versamenti registrati» takes the place of the percentage, in the verdict and in the
 *    Rendimento tile alike (`isPensionReturnMeasurable` is the one predicate behind both).
 *  - **The verdict is per contributor**: one sentence per block, the subject being that person's
 *    fund («Il fondo di Mario», «I fondi di Anna») or, for a fund linked to no member, the fund's
 *    own name. «restituisce» rather than «ti restituisce»: a household can track a spouse's fund.
 *
 * Only the TWR (and the month effect chip) wears a sign token: a contribution and a saving are
 * flows, never gains. Percentages go through chartService's it-IT formatter, currency through
 * `cachedFormatCurrencyEUR` (no-break space before €) — doc/guide/convenzioni.md → Italian Localization.
 */

import { cachedFormatCurrencyEUR, formatSignedEuro, formatSignedPercentIt, printedSign } from '@/lib/utils/formatters';
import type { RowAnswerMap } from '@/components/ui/row-answers';
import { formatPercentage } from '@/lib/services/chartService';
import { MONTH_NAMES } from '@/lib/constants/months';
import type { Narrative, NarrativeSegment, PageVerdictModel, VerdictTone } from '@/lib/utils/narrative';
import { groupLedgerByMonth, hasPensionStrip, PENSION_SECTION_IDS, type FundTodaySummary, type LedgerSummary, type PensionMemberBlock, type PensionMemberTax, type VersatoSummary } from '@/lib/utils/pensionSummary';

// ─── Formatting helpers ───────────────────────────────────────────────────────

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });

/** A whole-euro figure in the prose: «2321 €», «31.450 €». */
const amount = (value: number): NarrativeSegment => figure(cachedFormatCurrencyEUR(Math.round(Math.abs(value)), true));

const TYPOGRAPHIC_MINUS = '−';

/**
 * «+7,96%» / «−2,40%», coloured by sign — and «0,00%», unsigned and uncoloured, when the value
 * PRINTS as zero (`printedSign`, doc/guide/convenzioni.md § Layout and Color Tokens; since 2026-10-16): the
 * strip cell «Mercato da …» prints the same TWR through `formatStripFigure`, which decides on the
 * text, and the two read «+0,00%» against «0,00%» until then.
 */
function signedPct(value: number): NarrativeSegment {
  const sign = printedSign(value, 2);
  const magnitude = formatPercentage(Math.abs(value), 2);
  if (sign === 0) return { text: magnitude, mono: true };
  return { text: `${sign > 0 ? '+' : TYPOGRAPHIC_MINUS}${magnitude}`, mono: true, sign: sign > 0 ? 'positive' : 'negative' };
}

/** 'YYYY-MM' → «novembre 2025» / «nov 2025». */
export function formatMonthKey(key: string, style: 'long' | 'short' = 'long'): string {
  const [year, month] = key.split('-').map(Number);
  const name = (MONTH_NAMES[month - 1] ?? String(month)).toLowerCase();
  return `${style === 'short' ? name.slice(0, 3) : name} ${year}`;
}

/** «10 agosto» — a day in the prose. */
function formatDayLong(date: Date): string {
  return `${date.getDate()} ${MONTH_NAMES[date.getMonth()].toLowerCase()}`;
}

/** «12 ago 2026» — a day in a footer. */
function formatDayShort(date: Date): string {
  return `${date.getDate()} ${MONTH_NAMES[date.getMonth()].slice(0, 3).toLowerCase()} ${date.getFullYear()}`;
}

const NUMBER_WORDS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'];
const numberWord = (n: number): string => NUMBER_WORDS[n] ?? String(n);
const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** «a, b e c» — the Italian list, on narratives. */
function joinList(items: Narrative[]): Narrative {
  const out: Narrative = [];
  items.forEach((item, index) => {
    if (index > 0) out.push(prose(index === items.length - 1 ? ' e ' : ', '));
    out.push(...item);
  });
  return out;
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

export interface PensionVerdictInput {
  blocks: PensionMemberBlock[];
  /** The axis year the two annual clauses (employer, IRPEF) are read on. */
  taxYear: number;
  currentYear: number;
}

/** The market clause of a block, by the state of its return. */
function marketClause(block: PensionMemberBlock): Narrative {
  const start = block.windowStart ? formatMonthKey(block.windowStart) : null;
  switch (block.returnState) {
    case 'measured':
      return [prose(`da ${start} il mercato ha reso `), signedPct(block.return!.twr), prose(' (TWR)')];
    case 'suspicious':
      return [prose('il rendimento non è misurabile perché mancano versamenti registrati')];
    case 'contradictory':
      return [prose('il rendimento non è misurabile perché risultano più versamenti della crescita')];
    case 'idle':
      return [prose(`da ${start} il valore non si è ancora mosso`)];
    case 'no-contributions':
      return [prose('il rendimento non è ancora misurabile: registra il primo versamento')];
    case 'one-point':
      return [prose(`il rendimento non è ancora misurabile: serve un secondo mese di valori dopo ${start}`)];
  }
}

/** «Il fondo di Mario vale 31.450 €: {market}, nel 2026 il datore ha aggiunto 134 € e il fisco restituisce circa 275 €.» */
function blockSentence(block: PensionMemberBlock, taxYear: number, currentYear: number): Narrative {
  const subject =
    block.kind === 'member'
      ? block.fundIds.length > 1
        ? `I fondi di ${block.name} valgono `
        : `Il fondo di ${block.name} vale `
      : `Il fondo ${block.fundNames[0]} vale `;

  const clauses: Narrative[] = [marketClause(block)];
  const annual: Narrative[] = [];
  if (block.tax && block.tax.employerInYear > 0) {
    annual.push([prose('il datore ha aggiunto '), amount(block.tax.employerInYear)]);
  }
  if (block.tax && block.tax.taxSaving !== null && block.tax.taxSaving > 0) {
    annual.push([prose(taxYear < currentYear ? 'il fisco ha restituito circa ' : 'il fisco restituisce circa '), amount(block.tax.taxSaving)]);
  }
  if (annual.length > 0) {
    annual[0] = [prose(`nel ${taxYear} `), ...annual[0]];
    clauses.push(...annual);
  }

  return [prose(subject), amount(block.value), prose(': '), ...joinList(clauses), prose('.')];
}

/** The headline judges the measured returns; a block whose return is not a measure is not judged. */
function resolveHeadline(blocks: PensionMemberBlock[]): { headline: string; tone: VerdictTone } {
  const many = blocks.length > 1;
  const measured = blocks.filter((b) => b.returnState === 'measured');
  if (measured.length === 0) {
    const pending = blocks.every((b) => b.returnState === 'no-contributions' || b.returnState === 'one-point');
    return {
      headline: `Il rendimento ${many ? 'dei fondi' : 'del fondo'} non è ${pending ? 'ancora ' : ''}misurabile.`,
      tone: 'neutral',
    };
  }
  const negatives = measured.filter((b) => (b.return?.twr ?? 0) < 0);
  if (negatives.length === 0) return { headline: many ? 'I fondi stanno lavorando.' : 'Il fondo sta lavorando.', tone: 'positive' };
  if (negatives.length === measured.length) return { headline: many ? 'I fondi hanno perso terreno.' : 'Il fondo ha perso terreno.', tone: 'negative' };
  return {
    headline:
      negatives.length === 1
        ? `Un fondo su ${numberWord(blocks.length)} ha perso terreno.`
        : `${capitalize(numberWord(negatives.length))} fondi su ${numberWord(blocks.length)} hanno perso terreno.`,
    tone: 'warning',
  };
}

/**
 * «Il fondo sta lavorando?» — three causes as three numbers, one sentence per contributor. The
 * market clause is the TWR on the block's trusted window, or the reason it is not a measure; the
 * employer's share and the IRPEF saving are read on the axis year and dropped when nothing is
 * behind them (no employer contribution, no RAL).
 */
export function buildPensionVerdict({ blocks, taxYear, currentYear }: PensionVerdictInput): PageVerdictModel {
  if (blocks.length === 0) {
    return {
      headline: 'Nessun fondo pensione ancora tracciato.',
      tone: 'neutral',
      sentence: [prose('Crea un asset di tipo «Fondo Pensione» da Patrimonio per registrare i versamenti e vedere qui il rendimento e il beneficio fiscale.')],
    };
  }

  const { headline, tone } = resolveHeadline(blocks);
  const sentence: Narrative = [];
  blocks.forEach((block, index) => {
    if (index > 0) sentence.push(prose(' '));
    sentence.push(...blockSentence(block, taxYear, currentYear));
  });
  // With ONE contributor measured the strip prints the three causes, and the sentence would print
  // them again: «title only» on a phone (The Binding-Clause Rule, `leadLength: 0`), the sentence whole
  // behind «Il perché», where it may repeat the cells (The Lifted-Figure Rule). With two or more, or a return
  // that is not a measure, there is no strip and nothing is cut.
  if (hasPensionStrip(blocks)) return { headline, tone, sentence, leadLength: 0, restLabel: 'le tre cause' };
  return { headline, tone, sentence };
}

// ─── The rows below `desktop:` ─────────────────────────────────────────────────

/** What each closed row says beside its eyebrow — words, never a figure (The Closed-Row Rule); Rendimento and Versamenti take their own aside. */
export const PENSION_CLOSED_ASIDES = {
  [PENSION_SECTION_IDS.annoFiscale]: 'beneficio e plafond',
} as const;

export interface PensionClosedAnswersInput {
  blocks: PensionMemberBlock[];
  ledger: LedgerSummary;
  contributionsError: boolean;
  snapshotsError: boolean;
}

/**
 * «perdita −1.527 €» — the market gain of the ONE block, in whole euro and signed on the printed value
 * as the tile's «Guadagno di mercato» row prints it. Not the annualised TWR: over twelve exact months
 * it IS the strip's «Mercato da …» figure. Null with two or more blocks (one figure cannot say whose
 * it is) and on a return that is not a measure (the row's aside says why).
 */
function rendimentoAnswer(blocks: PensionMemberBlock[]): Narrative | null {
  if (blocks.length !== 1) return null;
  const [block] = blocks;
  if (block.returnState !== 'measured' || !block.return) return null;
  const gain = block.return.marketGain;
  const sign = printedSign(gain, 0);
  const text = formatSignedEuro(gain);
  return [prose(sign < 0 ? 'perdita' : 'guadagno'), sign === 0 ? figure(text) : { text, mono: true, sign: sign > 0 ? 'positive' : 'negative' }];
}

/**
 * «restano 7050 €» — the year's deductible headroom, or «oltre il tetto 1200 €» when the deductible
 * contributions passed it (the reading's own two clauses). The IRPEF saving is the strip's «Fisco»
 * cell, so it is never the answer. Null with two or more blocks, and on a fund linked to no member.
 */
function annoFiscaleAnswer(blocks: PensionMemberBlock[]): Narrative | null {
  if (blocks.length !== 1) return null;
  const [block] = blocks;
  if (block.kind === 'unassigned' || !block.tax) return null;
  const tax = block.tax;
  if (tax.deductible > tax.effectiveCeiling) return [prose('oltre il tetto'), amount(tax.deductible - tax.effectiveCeiling)];
  return [prose('restano'), amount(tax.remaining)];
}

/** «ultimo il 20 settembre» — the latest contribution's day, in words as the reading says it; null on an empty year. */
function versamentiAnswer(ledger: LedgerSummary): Narrative | null {
  if (ledger.count === 0 || !ledger.latest) return null;
  return [prose(`${ledger.count === 1 ? 'il' : 'ultimo il'} ${formatDayLong(ledger.latest.date)}`)];
}

/**
 * What Previdenza's closed rows answer in the landscape index (components/ui/row-answers.tsx;
 * 2026-10-16): figures the strip (market, employer, IRPEF saving), THE tile and the verdict's title
 * never print. A row whose read failed keeps its red notice: Rendimento fails on the contributions
 * or the snapshots, the other two on the contributions — the same mapping as `resolvePensionSections`.
 */
export function describePensionClosedAnswers({ blocks, ledger, contributionsError, snapshotsError }: PensionClosedAnswersInput): RowAnswerMap {
  return {
    [PENSION_SECTION_IDS.rendimento]: contributionsError || snapshotsError ? null : rendimentoAnswer(blocks),
    [PENSION_SECTION_IDS.annoFiscale]: contributionsError ? null : annoFiscaleAnswer(blocks),
    [PENSION_SECTION_IDS.versamenti]: contributionsError ? null : versamentiAnswer(ledger),
  };
}

// ─── Il fondo oggi ────────────────────────────────────────────────────────────

/** «Da maggio 2026 sono entrati 2.450 € di versamenti.» — the value is the hero's figure, never repeated here. */
export function describeFondoOggi(today: FundTodaySummary): Narrative {
  if (today.contributionsAllTime > 0 && today.firstContributionMonth) {
    return [prose(`Da ${formatMonthKey(today.firstContributionMonth)} sono entrati `), amount(today.contributionsAllTime), prose(' di versamenti.')];
  }
  return [prose('Nessun versamento registrato.')];
}

/** What stands where the curve would be: the fund is new, or the monthly history was not read (D-PD10). */
export function describeFondoOggiNoChart(snapshotsError: boolean): string {
  return snapshotsError
    ? 'Lo storico mensile non si è caricato: il grafico torna quando ricarichi la pagina.'
    : 'Il grafico parte dal secondo mese: a fine mese l’app salva il valore del fondo.';
}

/** «Fondo Cometa · oggi» / «2 fondi · oggi». */
export function describeFondoOggiAside(today: FundTodaySummary): string {
  return today.fundCount === 1 ? `${today.fundNames[0]} · oggi` : `${today.fundCount} fondi · oggi`;
}

/**
 * «1 fondo · valore aggiornato a mano dall’estratto conto · ultimo aggiornamento 12 ago 2026».
 *
 * A hand-kept value has an age, and the footer judges it instead of printing a neutral date:
 * once the last update belongs to a closed month the clause becomes «valore fermo dal 12 ago
 * 2026», because the statement of that month has not been entered yet and the hero above may
 * be reading last month's figure as today's.
 */
export function describeFondoOggiFooter(today: FundTodaySummary): string {
  const parts = [`${today.fundCount} ${today.fundCount === 1 ? 'fondo' : 'fondi'}`, 'valore aggiornato a mano dall’estratto conto'];
  if (today.lastUpdated) {
    parts.push(today.valueIsStale ? `valore fermo dal ${formatDayShort(today.lastUpdated)}` : `ultimo aggiornamento ${formatDayShort(today.lastUpdated)}`);
  }
  return parts.join(' · ');
}

export interface FondoOggiChip {
  value: string;
  sign?: 'positive' | 'negative';
  caption: string;
}

/** The chip under the hero: this month's market effect (signed). What was paid in is the reading's. */
export function buildFondoOggiChips(today: FundTodaySummary): FondoOggiChip[] {
  const chips: FondoOggiChip[] = [];
  if (today.monthEffect !== null) {
    // Each figure is signed on its own printed text; the chip's colour and arrow follow the euro.
    const sign = printedSign(today.monthEffect, 0);
    const pct = today.monthEffectPct !== null ? ` (${formatSignedPercentIt(today.monthEffectPct, 2)})` : '';
    chips.push({
      value: `${formatSignedEuro(today.monthEffect)}${pct}`,
      ...(sign === 0 ? {} : { sign: sign > 0 ? 'positive' : 'negative' }),
      caption: 'questo mese, effetto mercato',
    });
  }
  return chips;
}

// ─── Rendimento ───────────────────────────────────────────────────────────────

/** Why a block has no measure, whole: these sentences are the only place the page says it (D-PD3). */
function unmeasuredClause(block: PensionMemberBlock, named: boolean): Narrative {
  const many = block.fundIds.length > 1;
  const start = block.windowStart ? formatMonthKey(block.windowStart) : null;
  const result = block.return;

  let body: Narrative;
  switch (block.returnState) {
    case 'measured':
      return [];
    case 'suspicious': {
      const r = result!;
      body = [
        prose(`${many ? 'i fondi sono cresciuti' : 'il fondo è cresciuto'} di `),
        amount(r.valueGrowth),
        prose(' ma risultano registrati solo '),
        amount(r.contributions.total),
        prose(' di versamenti: la differenza verrebbe letta come rendimento di mercato, e non lo è. Registra i versamenti mancanti'),
        prose(block.hasConfiguredStart ? '.' : ', oppure indica da quale mese il calcolo è affidabile nelle Impostazioni.'),
      ];
      break;
    }
    case 'contradictory': {
      const r = result!;
      body = [
        prose(`${many ? 'i fondi sono cresciuti' : 'il fondo è cresciuto'} di `),
        amount(r.valueGrowth),
        prose(' ma risultano registrati '),
        amount(r.contributions.total),
        prose(' di versamenti, più della crescita stessa: o alcuni erano già inclusi nel valore che hai inserito a mano, o sono stati contati due volte. Non è un rendimento negativo, è un dato da sistemare'),
        prose(block.hasConfiguredStart ? '.' : ': indica da quale mese il calcolo è affidabile nelle Impostazioni.'),
      ];
      break;
    }
    case 'idle':
      body = [prose(`da ${start} il valore ${many ? 'dei fondi' : 'del fondo'} non si è ancora mosso e non risultano versamenti registrati dopo quel mese: non c’è ancora niente da misurare. La prima misura arriva quando aggiorni il valore col prossimo estratto conto («Aggiorna valore», in alto).`)];
      break;
    case 'no-contributions':
      body = [prose(`registra il primo versamento per iniziare a misurare il rendimento: prima di quello la crescita ${many ? 'dei fondi' : 'del fondo'} e i versamenti sono indistinguibili.`)];
      break;
    case 'one-point':
      body = [prose(`serve un secondo mese dopo ${start} per calcolare un rendimento: con un solo valore non c’è nulla da confrontare.`)];
      break;
  }

  if (named) return [prose(`${block.name ?? block.fundNames[0]}: `), ...body];
  return [prose(capitalize(body[0].text)), ...body.slice(1)];
}

/** The side of the market as printed: the same test that colours the TWR (`printedSign`). */
function marketSide(block: PensionMemberBlock): 'in guadagno' | 'in perdita' | 'fermo' {
  const sign = printedSign(block.return!.twr, 2);
  return sign > 0 ? 'in guadagno' : sign < 0 ? 'in perdita' : 'fermo';
}

const blockName = (block: PensionMemberBlock): string => block.name ?? block.fundNames[0];

/**
 * «Mercato in guadagno da maggio 2026.» — the figures are the tile's, the reading only answers.
 * With several contributors all measured it is one sentence; with any of them unmeasured, one per
 * contributor, the unmeasured one keeping its whole explanation behind its name.
 */
export function describeRendimento(blocks: PensionMemberBlock[]): Narrative {
  const named = blocks.length > 1;
  const measured = blocks.filter((block) => block.returnState === 'measured' && block.return);

  if (named && measured.length === blocks.length) {
    const sides = blocks.map(marketSide);
    if (sides.every((side) => side === sides[0])) return [prose(`Mercato ${sides[0]} per ${blocks.length === 2 ? 'entrambi' : 'tutti'}.`)];
    return [prose(`${blocks.map((block, i) => `${blockName(block)} ${sides[i]}`).join(', ')}.`)];
  }

  const out: Narrative = [];
  blocks.forEach((block, index) => {
    if (index > 0) out.push(prose(' '));
    if (block.returnState !== 'measured') {
      out.push(...unmeasuredClause(block, named));
      return;
    }
    const clause = `ercato ${marketSide(block)} da ${formatMonthKey(block.windowStart!)}.`;
    out.push(prose(named ? `${blockName(block)}: m${clause}` : `M${clause}`));
  });
  return out;
}

/** Printed in the tile when nothing is measured: what to do, in place of the Dettaglio that used to open by itself (D-PD4). */
export const RENDIMENTO_INSTRUCTIONS =
  'Ordine giusto ogni mese: prima registra i versamenti, poi scrivi il valore dell’estratto conto con «Aggiorna valore». L’estratto li contiene già.';

/** The one line of the Rendimento note; the method is behind «Come si calcola». */
export const RENDIMENTO_NOTE_SUMMARY = 'Datore e TFR esclusi.';

/** «nov 2025 → ago 2026» — the window actually measured, or why there is none yet. */
export function describeRendimentoAside(blocks: PensionMemberBlock[]): string {
  if (blocks.length > 1) return 'una finestra per contribuente';
  const block = blocks[0];
  if (!block?.return) return 'non ancora misurabile';
  return `${formatMonthKey(block.return.windowStart, 'short')} → ${formatMonthKey(block.return.windowEnd, 'short')}`;
}

export const RENDIMENTO_FOOTER: Narrative = [
  prose('Un versamento sposta il valore, non la percentuale; il contributo del datore è retribuzione e il TFR salario differito, entrambi fuori dal TWR. La finestra parte da dove i versamenti sono registrati.'),
];

// ─── Anno fiscale ─────────────────────────────────────────────────────────────

type CeilingState = 'open' | 'reached' | 'over' | 'untouched';

function ceilingState(tax: PensionMemberTax): CeilingState {
  if (tax.deductible <= 0) return 'untouched';
  if (tax.deductible > tax.effectiveCeiling) return 'over';
  return tax.remaining > 0 ? 'open' : 'reached';
}

/** The sentence of a taxpayer the page cannot estimate for, or of a fund nobody is linked to. */
function fallbackClause(block: PensionMemberBlock, taxYear: number): Narrative {
  if (block.kind === 'unassigned' || !block.tax) {
    return [prose(`${block.fundNames.join(', ')} non è collegato a nessun contribuente: collega il fondo a un membro della famiglia dalla sua scheda in Patrimonio per stimare il beneficio fiscale.`)];
  }
  const tax = block.tax;
  const name = block.name ?? '';
  const over = tax.deductible > tax.effectiveCeiling;
  const out: Narrative = over
    ? [prose(`Nel ${taxYear} ${name} ha versato `), amount(tax.deductible), prose(' deducibili, di cui '), amount(tax.deducted), prose(' entro il tetto; senza la RAL il risparmio IRPEF non si stima.')]
    : [prose(`Nel ${taxYear} ${name} ha dedotto `), amount(tax.deducted), prose(' su un tetto di '), amount(tax.effectiveCeiling), prose('; senza la RAL il risparmio IRPEF non si stima.')];

  const rest: Narrative[] = [];
  if (over) rest.push([amount(tax.deductible - tax.effectiveCeiling), prose(' oltre il tetto non si deducono')]);
  else if (tax.remaining > 0) rest.push([prose('Restano '), amount(tax.remaining), prose(' deducibili')]);
  if (tax.tfr > 0) rest.push([prose(rest.length ? 'il TFR (' : 'Il TFR ('), amount(tax.tfr), prose(') non conta')]);
  if (rest.length) out.push(prose(' '), ...joinList(rest), prose('.'));
  return out;
}

/** True when the block has a sentence of its own that the short ones cannot replace: no taxpayer, or no RAL to estimate on. */
function needsFallback(block: PensionMemberBlock): boolean {
  return block.kind === 'unassigned' || !block.tax || (block.tax.ral === null && block.tax.deductible > 0);
}

/** One taxpayer, addressed as «tu»; the current year in the present, a closed one in the past. */
function singleAnnoFiscale(tax: PensionMemberTax, taxYear: number, closed: boolean): Narrative {
  const state = ceilingState(tax);
  if (closed) {
    if (state === 'over') return [prose(`Nel ${taxYear} `), amount(tax.deductible - tax.effectiveCeiling), prose(' oltre il tetto non si sono potuti dedurre.')];
    if (state === 'reached') return [prose(`Nel ${taxYear} hai raggiunto il tetto deducibile.`)];
    return [prose(`Nel ${taxYear} restavano `), amount(tax.remaining), prose(' deducibili.')];
  }
  switch (state) {
    case 'over':
      return [amount(tax.deductible - tax.effectiveCeiling), prose(' oltre il tetto non si deducono.')];
    case 'reached':
      return [prose('Hai raggiunto il tetto deducibile.')];
    case 'untouched':
      return [prose('Il tetto di '), amount(tax.effectiveCeiling), prose(' è tutto disponibile.')];
    case 'open':
      return [prose('Puoi ancora dedurre '), amount(tax.remaining), prose(tax.tfr > 0 ? '; il TFR non conta.' : '.')];
  }
}

/** One named clause of several taxpayers: headroom or ceiling, never a sum — each has a ceiling of their own. */
function namedAnnoFiscale(name: string, tax: PensionMemberTax, closed: boolean): string {
  const full = tax.remaining <= 0;
  if (closed) return full ? `${name} aveva raggiunto il tetto` : `a ${name} restavano deducibili`;
  return full ? `${name} ha raggiunto il tetto` : `${name} può ancora dedurre`;
}

/**
 * «Puoi ancora dedurre 4.250 €; il TFR non conta.» — the year's answer, without the figures the
 * tile prints under it. With several taxpayers the names, and no sum of their headrooms.
 */
export function describeAnnoFiscale(blocks: PensionMemberBlock[], taxYear: number, currentYear: number): Narrative {
  const closed = taxYear < currentYear;

  if (blocks.length === 1) {
    const [block] = blocks;
    return needsFallback(block) ? fallbackClause(block, taxYear) : singleAnnoFiscale(block.tax!, taxYear, closed);
  }

  const estimable = blocks.filter((block) => !needsFallback(block));
  if (estimable.length === blocks.length && estimable.length > 1) {
    const full = estimable.map((block) => block.tax!.remaining <= 0);
    const all = blocks.length === 2 ? 'entrambi' : 'tutti';
    const prefix = closed ? `Nel ${taxYear} ` : '';
    let sentence: string;
    if (full.every(Boolean)) sentence = closed ? `avevate raggiunto ${all} il tetto.` : `Avete raggiunto ${all} il tetto.`;
    else if (!full.some(Boolean)) sentence = closed ? `restavano deducibili per ${all}.` : `Potete ancora dedurre ${all}.`;
    else sentence = `${estimable.map((block) => namedAnnoFiscale(block.name ?? '', block.tax!, closed)).join(', ')}.`;
    return [prose(prefix ? prefix + sentence : capitalize(sentence))];
  }

  const out: Narrative = [];
  blocks.forEach((block, index) => {
    if (index > 0) out.push(prose(' '));
    if (needsFallback(block)) out.push(...fallbackClause(block, taxYear));
    else out.push(prose(`${closed ? `Nel ${taxYear} ` : ''}${namedAnnoFiscale(block.name ?? '', block.tax!, closed)}.`));
  });
  return out;
}

/** The one line of the Anno fiscale note; the caveats are behind «Come si calcola». */
export const ANNO_FISCALE_NOTE_SUMMARY = 'Stima, non consulenza fiscale.';

/** «Mario · RAL 38.000 €» / «Mario · senza RAL» / «fondo non assegnato» / «nessun fondo» / «per contribuente». */
export function describeAnnoFiscaleAside(blocks: PensionMemberBlock[]): string {
  if (blocks.length > 1) return 'per contribuente';
  const block = blocks[0];
  // A missing block and an unassigned fund are two states: without a fund there is nothing to link.
  if (!block) return 'nessun fondo';
  if (block.kind === 'unassigned' || !block.tax) return 'fondo non assegnato';
  return block.tax.ral !== null ? `${block.name} · RAL ${cachedFormatCurrencyEUR(block.tax.ral, true)}` : `${block.name} · senza RAL`;
}

export const ANNO_FISCALE_FOOTER: Narrative = [
  prose('Stima informativa, non consulenza fiscale: dipende dalla situazione di ciascun contribuente (altri oneri deducibili, incapienza, tetto). Verifica con un professionista.'),
];

// ─── Versamenti (the ledger) ──────────────────────────────────────────────────

/** 'YYYY-MM' → «novembre», or «gennaio 2027» for a month outside the tax year it is filed under. */
export function describeLedgerMonth(key: string, taxYear: number): string {
  const long = formatMonthKey(key);
  return key.startsWith(`${taxYear}-`) ? long.slice(0, long.lastIndexOf(' ')) : long;
}

/** «Apri novembre 2026» — the name of a month's arrow, year always said. */
export function describeLedgerMonthToggle(key: string): string {
  return `Apri ${formatMonthKey(key)}`;
}

/** «Sette mesi versati, l’ultimo a novembre.» / «Un mese versato: novembre.» — in digits from ten up. */
export function describeVersamenti(ledger: LedgerSummary): Narrative {
  const { months } = groupLedgerByMonth(ledger);
  if (months.length === 0) return [prose(`Nessun versamento registrato con competenza ${ledger.year}.`)];
  const latest = describeLedgerMonth(months[0].key, ledger.year);
  if (months.length === 1) return [prose(`Un mese versato: ${latest}.`)];
  const count = months.length < 10 ? prose(capitalize(numberWord(months.length))) : figure(String(months.length));
  return [count, prose(` mesi versati, l’ultimo ${latest.startsWith('a') ? 'ad' : 'a'} ${latest}.`)];
}

/** «7 mesi · 14 versamenti». */
export function describeVersamentiAside(ledger: LedgerSummary): string {
  const months = groupLedgerByMonth(ledger).months.length;
  return `${months} ${months === 1 ? 'mese' : 'mesi'} · ${ledger.count} ${ledger.count === 1 ? 'versamento' : 'versamenti'}`;
}

/** «Mostra tutti gli 11 mesi» — «gli» before the numbers that start with a vowel (8, 11). */
export function describeShowAllMonths(count: number): string {
  return `Mostra tutti ${count === 8 || count === 11 ? 'gli' : 'i'} ${count} mesi`;
}

/** «51% · deducibile» — under a nature's total (the share and the fact `summarizeVersato` already holds). */
export function describeNatureShare(row: VersatoSummary['rows'][number]): string {
  return `${Math.round(row.percentage)}% · ${row.deductible ? 'deducibile' : 'non deducibile'}`;
}

/** «Nel 2025: 1.000 €. Per anno d’imposta, non per data.» */
export function describeVersamentiNote(versato: VersatoSummary): Narrative {
  const out: Narrative = [];
  if (versato.previousYear !== null && versato.previousYearTotal !== null) {
    out.push(prose(`Nel ${versato.previousYear}: `), amount(versato.previousYearTotal), prose('. '));
  }
  out.push(prose('Per anno d’imposta, non per data.'));
  return out;
}

export const VERSAMENTI_FOOTER: Narrative = [
  prose('Eliminare un versamento annulla il suo effetto: il valore del fondo torna indietro e, per i volontari, il conto viene riaccreditato e il trasferimento rimosso. Un versamento di gennaio con competenza dell’anno prima resta sotto quell’anno.'),
];

// ─── Load errors and the windows ────────────────────────────────────────────

export type PensionLoadFailure = 'contributions' | 'snapshots';

/**
 * A fetch that failed is not an empty set: instead of a verdict computed on `[]` («nessun
 * versamento registrato», «non ancora misurabile») the page says what did not load.
 */
export function buildPensionLoadErrorVerdict(failures: PensionLoadFailure[]): PageVerdictModel {
  const what =
    failures.includes('contributions') && failures.includes('snapshots')
      ? 'i versamenti e lo storico mensile'
      : failures.includes('contributions')
        ? 'i versamenti'
        : 'lo storico mensile da cui si calcola il rendimento';
  return {
    headline: 'I dati della Previdenza non si sono caricati.',
    tone: 'neutral',
    sentence: [prose(`Non è stato possibile caricare ${what}: ricarica la pagina per riprovare. I dati registrati non sono stati toccati.`)],
  };
}

/** «nov 2025 → oggi · valore vivo» — the sparkline's window, closed on the live value. */
export function describeFondoOggiSeriesAside(today: FundTodaySummary): string {
  const first = today.series[0];
  if (!first) return 'valore vivo';
  return `${formatMonthKey(`${first.year}-${String(first.month).padStart(2, '0')}`, 'short')} → oggi · valore vivo`;
}

/**
 * What «Aggiorna valore» adds to its reading and hint — only what they do not already say: the
 * double count the order avoids, and why the month matters.
 */
export const COME_AGGIORNARE: readonly string[] = [
  'Un versamento già compreso nell’estratto, se lo registri dopo il valore, viene contato due volte.',
  'Fallo entro la fine del mese di competenza: lo storico salva una fotografia a fine mese e quella dei mesi passati non si riscrive, quindi un versamento di giugno registrato a luglio compare nel valore di luglio. Il rendimento resta corretto, perché va al mese in cui il valore si è mosso.',
];
