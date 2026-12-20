/**
 * The words of the rebalance review (RC2; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.5–5.9, the
 * sketches of P-C1): the reading at the head of the review, the lines of each order, «Esegui in quest'ordine»,
 * what stays on the account, the warnings, and when the next review is. Pure, SDK-free; the screens (RC3)
 * render them.
 */

import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import { cachedFormatCurrencyEUR, formatCurrency, formatPercentageIt, formatNumberIt } from '@/lib/utils/formatters';
import { ASSET_CLASS_LABELS, resolveMinSaleEur, type RebalanceRule } from '@/lib/utils/allocationUtils';
import { classSubject, describeBand } from '@/lib/utils/allocazioneNarrative';
import { taxTreatmentLabel } from '@/lib/utils/taxTreatment';
import { reviewMonthName, type ReviewStatus } from '@/lib/utils/reviewCalendar';
import type { ReviewOrder, ReviewResult, ReviewWarning } from '@/lib/utils/rebalanceReview';

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });

/** Whole euro: «2.100 €». */
const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);
/** With cents: «31,20 €». */
const euroCents = (value: number) => formatCurrency(Math.abs(value), 'EUR', 2);
const pct = (value: number) => formatPercentageIt(value, 1);

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/** «31 marzo» from an ISO day. */
function dayAndMonth(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
}

/** «A», «A e B», «A, B e C». */
function listOf(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

function methodName(rule: RebalanceRule): string {
  return rule.method === 'excessOnly' ? 'Taglia il sovrappeso' : rule.method === 'trade' ? 'Riporta al target' : 'Solo versamenti';
}

function ruleClause(rule: RebalanceRule): string {
  const band = rule.band.type === 'rule525' ? 'la regola 5/25' : `la soglia del ${describeBand(rule.band)}`;
  return `con ${band}, «${methodName(rule)}»`;
}

function classLabel(assetClass: string): string {
  return ASSET_CLASS_LABELS[assetClass] ?? assetClass;
}

export interface ReviewWordsContext {
  /** The review's date, ISO. */
  date: string;
  rule: RebalanceRule;
  /** The instrument as the page names it: its display ticker. */
  labelOf: (assetId: string) => string;
}

/** Each sale contributes to the head as «2.100 € di ORO», grouped per class. */
function salesByClass(orders: ReviewOrder[]): Map<string, ReviewOrder[]> {
  const byClass = new Map<string, ReviewOrder[]>();
  for (const order of orders) {
    if (order.side !== 'sell' || !order.reason.assetClass) continue;
    const list = byClass.get(order.reason.assetClass) ?? [];
    list.push(order);
    byClass.set(order.reason.assetClass, list);
  }
  return byClass;
}

/** Why a class above the band gets no sale, as a sentence of the head. */
function skippedSentence(result: ReviewResult, rule: RebalanceRule): Narrative {
  const out: Narrative = [];
  for (const entry of result.skipped) {
    const label = classLabel(entry.assetClass);
    const subject = classSubject(entry.assetClass, label);
    const pronoun = subject.plural ? (subject.feminine ? 'le' : 'li') : subject.feminine ? 'la' : 'lo';
    switch (entry.why) {
      case 'belowMinimum':
        out.push(prose(` ${label}: sotto l'ordine minimo di `), figure(euro(resolveMinSaleEur(rule))), prose(`, ${pronoun} diluiscono i versamenti.`));
        break;
      case 'reenter':
        out.push(prose(` ${label} ${subject.plural ? 'rientrano' : 'rientra'} con il piano di accumulo: nessuna vendita.`));
        break;
      case 'contributionsOnly':
        out.push(prose(` ${label} sopra la banda: con «Solo versamenti» nessuna vendita, ${pronoun} diluiscono i versamenti.`));
        break;
      case 'noCandidate':
        out.push(prose(` ${label} sopra la banda: nessuno strumento da vendere.`));
        break;
      case 'coveredByOtherSale':
        out.push(prose(` ${label}: ${subject.plural ? 'scendono' : 'scende'} già con le altre vendite.`));
        break;
    }
  }
  return out;
}

/**
 * The reading at the head of the review (sketch «Ordini → Revisione»): «Revisione del 31 marzo con la regola
 * 5/25, «Taglia il sovrappeso»: vendi 2.100 € di ORO per riportare le materie prime a metà banda, con 31 € di
 * imposte stimate dopo 300 € di zainetto; poi compri CRY e TRD con 5.069 €. Nessun'altra classe è sopra la banda.»
 */
export function describeReviewHead(result: ReviewResult, ctx: ReviewWordsContext): Narrative {
  const head: Narrative = [prose(`Revisione del ${dayAndMonth(ctx.date)} ${ruleClause(ctx.rule)}: `)];
  const sales = salesByClass(result.orders);
  const buys = result.orders.filter((order) => order.side === 'buy');

  if (sales.size > 0) {
    head.push(prose('vendi '));
    const classes = [...sales.entries()];
    classes.forEach(([, orders], classIndex) => {
      orders.forEach((order, index) => {
        if (classIndex > 0 || index > 0) head.push(prose(classIndex === classes.length - 1 && index === orders.length - 1 ? ' e ' : ', '));
        head.push(figure(euro(order.amountEur)), prose(` di ${ctx.labelOf(order.assetId)}`));
      });
    });
    const subjects = classes.map(([assetClass]) => classSubject(assetClass, classLabel(assetClass)).subject);
    const toTarget = classes.some(([, orders]) => orders[0].reason.kind === 'sellToTarget');
    head.push(prose(` per riportare ${listOf(subjects)} ${toTarget ? 'al target' : 'a metà banda'}`));
    if (result.warnings.includes('unknownTax')) head.push(prose(', imposte non stimabili per una vendita'));
    else if (result.taxEur > 0 || result.lossesUsedEur > 0) {
      head.push(prose(', con '), figure(euro(result.taxEur)), prose(' di imposte stimate'));
      if (result.lossesUsedEur > 0) head.push(prose(' dopo '), figure(euro(result.lossesUsedEur)), prose(' di zainetto'));
    } else head.push(prose(', senza imposte stimate'));
  } else head.push(prose('nessuna vendita'));

  if (buys.length > 0) {
    head.push(prose(sales.size > 0 ? '; poi compri ' : '. Compri '));
    head.push(prose(listOf(buys.map((order) => ctx.labelOf(order.assetId)))), prose(' con '), figure(euro(result.cashAvailableEur)));
  } else if (result.noBuys === 'activePlan') {
    head.push(prose(sales.size > 0 ? '; gli acquisti li fa la rata del piano di accumulo' : '. Gli acquisti li fa la rata del piano di accumulo'));
  } else if (result.noBuys === 'noModel') {
    head.push(prose('. Salva un portafoglio modello in Strategia per gli acquisti a cascata'));
  } else if (result.cashAvailableEur > 0) {
    head.push(prose(sales.size > 0 ? '; nessun acquisto sopra l\'ordine minimo' : ". Nessun acquisto sopra l'ordine minimo"));
  }
  head.push(prose('.'));

  const skipped = skippedSentence(result, ctx.rule);
  if (skipped.length > 0) head.push(...skipped);
  else if (sales.size > 0) head.push(prose(" Nessun'altra classe è sopra la banda."));
  return head;
}

/** The note over a list whose order matters: a loss or a sale that uses the carry-forward (§ 5.7). */
export const REVIEW_EXECUTION_ORDER_NOTE = "Esegui in quest'ordine: lo zainetto vale solo per le vendite successive.";

export function needsExecutionOrderNote(result: ReviewResult): boolean {
  return result.orders.some((order) => order.side === 'sell' && order.tax && (order.tax.gainEur < 0 || order.tax.lossesUsedEur > 0));
}

export interface ReviewOrderWords {
  /** «vendi» / «compra». */
  verb: string;
  /** «42 quote × 50 € · ETC, azione, obbligazione» */
  quantityLine: string;
  /** «Materie prime 13,0% → 11,3% · imposte stimate 31,20 € (zainetto usato 300 €)» */
  reasonLine: string;
  /** The accessible label of «Registra»/«Salta»: «vendi 42 quote di ORO». */
  accessibleName: string;
}

/** The lines of one order (sketch): what to trade, and why this one. `buyRank` = 0 for the first buy, 1 for the second. */
export function describeReviewOrder(order: ReviewOrder, ctx: Pick<ReviewWordsContext, 'labelOf'>, buyRank = 0): ReviewOrderWords {
  const label = ctx.labelOf(order.assetId);
  const quantity = Number.isInteger(order.quantity) ? formatNumberIt(order.quantity, 0) : formatNumberIt(order.quantity, 4);
  const unit = order.quantity === 1 ? 'quota' : 'quote';
  const verb = order.side === 'sell' ? 'vendi' : 'compra';
  const treatment = order.side === 'sell' && order.treatment ? ` · ${taxTreatmentLabel(order.treatment)}${order.treatmentConfirmed === false ? ' (proposto dal tipo)' : ''}` : '';
  const quantityLine = `${quantity} ${unit} × ${formatCurrency(order.priceEur, 'EUR', order.priceEur % 1 === 0 ? 0 : 2)}${treatment}`;

  let reasonLine: string;
  if (order.side === 'sell') {
    const where = `${classLabel(order.reason.assetClass ?? '')} ${pct(order.reason.fromPct)} → ${pct(order.reason.toPct)}`;
    const tax = order.tax;
    let taxText: string;
    if (!tax || tax.taxEur === null) taxText = 'imposte: stima non disponibile';
    else if (tax.gainEur <= 0) taxText = `in perdita: ${euroCents(tax.newLossEur)} allo zainetto`;
    else {
      taxText = `imposte stimate ${euroCents(tax.taxEur)}`;
      if (tax.lossesUsedEur > 0) taxText += ` (zainetto usato ${euro(tax.lossesUsedEur)})`;
    }
    reasonLine = `${where} · ${taxText}`;
  } else {
    const lead = buyRank === 0 ? 'il più sotto il suo peso' : 'secondo più sotto';
    reasonLine = `${lead}: ${pct(order.reason.fromPct)} → ${pct(order.reason.toPct)} (modello ${formatPercentageIt(order.reason.modelPct ?? 0, (order.reason.modelPct ?? 0) % 1 === 0 ? 0 : 1)})`;
  }
  return { verb, quantityLine, reasonLine, accessibleName: `${verb} ${quantity} ${unit} di ${label}` };
}

/** «Restano 33,80 € sul conto: vanno alla prossima revisione.» — or with the PAC, the installment buys. */
export function describeCashLeft(result: ReviewResult): string | null {
  if (result.cashLeftEur <= 0.004) return null;
  const amount = euroCents(result.cashLeftEur);
  if (result.noBuys === 'activePlan') return `Restano ${amount} sul conto: gli acquisti li fa la rata del piano di accumulo.`;
  if (result.noBuys === 'noModel') return `Restano ${amount} sul conto: senza un portafoglio modello la revisione non compra.`;
  return `Restano ${amount} sul conto: vanno alla prossima revisione.`;
}

/** One line per warning, for the head of the review. */
export function describeReviewWarning(warning: ReviewWarning): string {
  switch (warning) {
    case 'unconfirmedTreatment':
      return 'Uno strumento venduto ha la tassazione proposta dal tipo: confermala nel suo dialog, cambia la stima delle imposte.';
    case 'unknownTax':
      return 'Per una vendita manca il prezzo di carico o l\'aliquota: le imposte di quella vendita non sono stimate.';
    case 'modelStage':
      return 'Il portafoglio modello è una tappa («Raggiungibile»): gli acquisti seguono i suoi pesi, non il target finale.';
    case 'modelIncoherent':
      return 'Il portafoglio modello non traduce i target per classe: rivedilo in Strategia.';
    case 'noModel':
      return 'Salva un portafoglio modello in Strategia per gli acquisti a cascata.';
    case 'expiringLosses':
      return "Una riga dello zainetto scade quest'anno: una vendita in guadagno di un ETC o di un titolo la userebbe.";
  }
}

// ─── When the review is ─────────────────────────────────────────────────────────────────────

/** «fine giugno» — when the next review falls, for «vendita alla revisione di fine giugno». */
export function describeNextReview(status: ReviewStatus): string {
  return `fine ${reviewMonthName(status.period)}`;
}

/** «Revisione di marzo da fare» while the review is due; `null` otherwise. */
export function describeDueReview(status: ReviewStatus): string | null {
  return status.state === 'due' ? `Revisione di ${reviewMonthName(status.period)} da fare` : null;
}

/** «vendi ORO, compra CRY e TRD» — the orders of a review in the due verdict's headline. */
export function describeReviewOrdersBrief(result: Pick<ReviewResult, 'orders'>, labelOf: (assetId: string) => string): string | null {
  const sells = result.orders.filter((order) => order.side === 'sell').map((order) => labelOf(order.assetId));
  const buys = result.orders.filter((order) => order.side === 'buy').map((order) => labelOf(order.assetId));
  const parts = [...(sells.length > 0 ? [`vendi ${listOf(sells)}`] : []), ...(buys.length > 0 ? [`compra ${listOf(buys)}`] : [])];
  return parts.length > 0 ? parts.join(', ') : null;
}
