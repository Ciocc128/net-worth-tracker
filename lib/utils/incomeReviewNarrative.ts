/**
 * The words of an unanswered payment in Dividendi: the box over Pagamenti, the dialog that asks, the credit in the
 * coupon's details. What Rendimenti, the PDF and the email say is in `performanceNotices.ts` (doc/rendimenti-review/ren1.md §§ 4.1, 4.3–4.7). Pure.
 */
import { dividendTypeLabels } from '@/lib/constants/dividendTypes';
import { formatCurrency, formatDate } from '@/lib/utils/formatters';
import { toDate } from '@/lib/utils/dateHelpers';
import { italyMonthOf, monthIndex } from '@/lib/utils/expenseTotals';
import { incomeNoticeTitle, paymentNoun, type IncomeReviewNotice } from '@/lib/utils/performanceNotices';
import { isDividendIncome, netCentsIn, type IncomeReviewCase, type MatchableReceipt } from '@/lib/utils/incomeMatching';
import type { Expense } from '@/types/expenses';

/** What a payment is called in the registry's tab. */
export const paymentLabel = (receipt: MatchableReceipt) => receipt.assetName ?? paymentNoun(receipt.dividendType);
export const receiptNetLabel = (receipt: MatchableReceipt) =>
  receipt.netAmountEur !== undefined ? formatCurrency(receipt.netAmountEur) : formatCurrency(receipt.netAmount, receipt.currency);
export const receiptGrossLabel = (receipt: MatchableReceipt) =>
  receipt.grossAmountEur !== undefined ? formatCurrency(receipt.grossAmountEur) : receipt.grossAmount === undefined ? '—' : formatCurrency(receipt.grossAmount, receipt.currency);
export const receiptTypeLabel = (receipt: MatchableReceipt) => (receipt.dividendType ? dividendTypeLabels[receipt.dividendType] : 'Pagamento');

/** The box over the payments list. */
export function paymentsIncomeNotice(cases: IncomeReviewCase<MatchableReceipt, Expense>[]): IncomeReviewNotice | null {
  const [first] = cases;
  if (!first) return null;
  const [receipt] = first.receipts;
  const payment = `${paymentLabel(receipt)}, ${receiptNetLabel(receipt)} del ${formatDate(toDate(receipt.paymentDate))}`;
  const what = first.kind === 'candidate' ? "c'è anche un'entrata manuale" : first.income ? "l'entrata collegata è cambiata" : "l'entrata collegata non c'è più";
  return { title: incomeNoticeTitle(cases.length, first.kind), detail: `${payment}: ${what}.` };
}

const areCoupons = (receipts: MatchableReceipt[]) => receipts.every((receipt) => receipt.dividendType === 'coupon');

/** Selected minus credited, in words; null when they agree. */
export function describeDifference(cents: number | null): string | null {
  if (cents === null) return "Il netto non è noto nella valuta dell'entrata: non si può confrontare.";
  if (cents === 0) return null;
  return cents < 0 ? `Mancano ${formatCurrency(-cents / 100)}` : `${formatCurrency(cents / 100)} in più dell'entrata`;
}

/** «Scelte 2 cedole», and its total beside it. */
export function describeSelection(chosen: MatchableReceipt[], offered: MatchableReceipt[], currency: string): { label: string; total: string } {
  const coupons = areCoupons(offered);
  const count = chosen.length;
  const label = count === 0 ? (coupons ? 'Nessuna cedola scelta' : 'Nessun pagamento scelto')
    : count === 1 ? (coupons ? 'Scelta 1 cedola' : 'Scelto 1 pagamento')
    : coupons ? `Scelte ${count} cedole` : `Scelti ${count} pagamenti`;
  const cents = netCentsIn(chosen, currency);
  return { label, total: cents === null ? '—' : formatCurrency(cents / 100, currency) };
}

/** The title and the reading of the question. */
export function describeIncomeQuestion(offered: MatchableReceipt[], income: Expense | null, canMatch: boolean): { title: string; reading: string } {
  if (!income) return { title: "L'entrata collegata non c'è più", reading: "L'entrata del Cashflow che avevi collegato è stata eliminata." };
  if (!canMatch) return { title: "L'entrata collegata è cambiata", reading: "L'entrata del Cashflow che avevi collegato non è più un incasso tra i dividendi." };
  const coupons = areCoupons(offered);
  if (offered.length > 1) {
    return {
      title: coupons ? 'Quali cedole comprende?' : 'Quali pagamenti comprende?',
      reading: `Un'entrata manuale di ${formatCurrency(income.amount, income.currency)} del ${formatDate(toDate(income.date))} può coprire più incassi. Scegli quelli giusti.`,
    };
  }
  return { title: 'Sono lo stesso incasso?', reading: `${coupons ? 'Una cedola' : 'Un pagamento'} del registro e un'entrata scritta a mano nel Cashflow possono essere lo stesso denaro.` };
}

/**
 * What linking `chosen` does, after «Se è lo stesso,» or «Se confermi,» (§ 4.7.2: the running month waits for its next copy).
 *
 * @param released - The payments the same answer takes off the income: their month moves too
 */
export function describeMatchEffect(chosen: MatchableReceipt[], income: Expense, now: Date, released: MatchableReceipt[] = []): string {
  const running = monthIndex(italyMonthOf(now));
  const isRunning = [income.date, ...[...chosen, ...released].map((receipt) => receipt.paymentDate)].some((date) => monthIndex(italyMonthOf(toDate(date))) === running);
  const subject = areCoupons(chosen) ? (chosen.length > 1 ? 'le cedole scelte non verranno accreditate' : 'la cedola non verrà accreditata') : chosen.length > 1 ? 'i pagamenti scelti non verranno accreditati' : 'il pagamento non verrà accreditato';
  return `conta una volta sola e ${subject} di nuovo. Il saldo del conto non cambia. Rendimenti si aggiorna ${isRunning ? 'con il prossimo snapshot' : 'subito'}.`;
}

/** What undoing a link makes possible again, with how many payments it frees (§ 4.7.4). */
export function describeUnlinkConsequence(group: MatchableReceipt[]): string {
  const coupons = areCoupons(group);
  const subject = group.length > 1
    ? coupons ? `queste ${group.length} cedole possono essere accreditate` : `questi ${group.length} pagamenti possono essere accreditati`
    : coupons ? 'questa cedola può essere accreditata' : 'questo pagamento può essere accreditato';
  return `Senza collegamento ${subject} di nuovo sul conto.`;
}

export interface LinkedCredit {
  /** `unread` and `failed`: nothing can be said of the income, and nothing can be undone on it. */
  state: 'linked' | 'changed' | 'unread' | 'failed';
  title: string;
  detail: string;
}

/** The income of a link as the last reading left it: a failed one proves nothing, whatever it had read before. */
export function linkedIncomeOf({ incomes, isError }: { incomes: Map<string, Expense> | undefined; isError: boolean }, incomeId: string | undefined): Expense | null | undefined | 'failed' {
  if (isError) return 'failed';
  return incomeId && incomes ? (incomes.get(incomeId) ?? null) : undefined;
}

/**
 * «Accredito» in a payment's details. `income` is null when the row is gone, undefined until it is read, 'failed' when it
 * could not be: «conta una volta sola» is said only of an income that was read.
 */
export function describeLinkedCredit(group: MatchableReceipt[], income: Expense | null | undefined | 'failed', dividendCategoryId: string | undefined, isChanged: boolean): LinkedCredit {
  if (income === undefined) return { state: 'unread', title: 'Entrata manuale', detail: "Sto leggendo l'entrata collegata." };
  if (income === 'failed') return { state: 'failed', title: 'Entrata manuale', detail: "Non riesco a leggere l'entrata collegata dal Cashflow." };
  const rest = group.length > 1 ? `, con ${group.length === 2 ? 'un altro incasso' : `altri ${group.length - 1} incassi`}` : '';
  const counted = `Collegata da te${rest}: conta una volta sola.`;
  const ask = 'Controlla se sono ancora lo stesso incasso.';
  if (income === null) return { state: 'changed', title: "L'entrata collegata non c'è più", detail: "È stata eliminata dal Cashflow. Controlla se l'incasso c'è ancora." };
  if (!isChanged) return { state: 'linked', title: `Entrata manuale del ${formatDate(toDate(income.date))}, ${formatCurrency(income.amount, income.currency)}`, detail: counted };
  const cents = netCentsIn(group, income.currency ?? 'EUR');
  const net = cents === null ? null : formatCurrency(cents / 100, income.currency);
  const coupons = areCoupons(group);
  const detail = net === null ? ask
    : group.length > 1 ? `${coupons ? `Le ${group.length} cedole sono` : `I ${group.length} pagamenti sono`} di ${net} netti in tutto. ${ask}`
    : `${coupons ? 'La cedola' : 'Il pagamento'} è di ${net} netti. ${ask}`;
  if (dividendCategoryId && !isDividendIncome(income, dividendCategoryId)) return { state: 'changed', title: "L'entrata collegata è cambiata: non è più tra i dividendi", detail };
  return { state: 'changed', title: `L'entrata collegata è cambiata: ora è di ${formatCurrency(income.amount, income.currency)}`, detail };
}
