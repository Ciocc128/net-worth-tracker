import { MONTH_NAMES } from '@/lib/constants/months';
import type { DividendType } from '@/types/dividend';
import type { IncomeReviews, PerformanceMetrics } from '@/types/performance';

export function estimateNotice(count: number | undefined, total: number): string | null {
  if (!count) return null;
  const subject = count === total ? 'Tutto il periodo è'
    : count === 1 ? `1 mese su ${total} è` : `${count} mesi su ${total} sono`;
  return `${subject} una stima dal Cashflow: manca il dettaglio per strumento.`;
}

export function fxNotice(warnings: PerformanceMetrics['unverifiedFx']): string | null {
  if (!warnings?.length) return null;
  const instruments = new Set(warnings.map(w => w.assetId));
  if (instruments.size > 1) return `Cambio non verificato per ${instruments.size} strumenti: il valore in euro coincide con il prezzo in valuta estera.`;
  const { month, name, currency } = warnings[warnings.length - 1];
  const label = MONTH_NAMES[Number(month.slice(5)) - 1].toLowerCase();
  const unit = currency === 'USD' ? 'dollari' : currency === 'GBp' ? 'sterline' : currency;
  return `Cambio di ${label} non verificato per ${name}: il valore in euro coincide con il prezzo in ${unit}.`;
}

export interface IncomeReviewNotice {
  title: string;
  detail: string;
}

/** «Cedola», «Dividendo»: a payment whose kind is not known is a «Pagamento». */
export function paymentNoun(type: DividendType | undefined): string {
  if (type === undefined) return 'Pagamento';
  return type === 'coupon' ? 'Cedola' : type === 'finalPremium' ? 'Premio finale' : 'Dividendo';
}

/** The one title of a payment to check, in Rendimenti and in Dividendi (ren1.md §§ 4.1, 4.7.1). */
export function incomeNoticeTitle(count: number, firstKind: 'candidate' | 'changed'): string {
  if (count > 1) return `${count} incassi possono essere contati due volte.`;
  return firstKind === 'changed' ? 'Un incasso collegato è cambiato.' : 'Un incasso può essere contato due volte.';
}

/** The payments of the period that may count twice, or null. `detail` names the newest, as the spec's § 4.1 does. */
export function incomeNotice(reviews: IncomeReviews | undefined): IncomeReviewNotice | null {
  if (!reviews?.first) return null;
  const { kind, name, dividendType, day } = reviews.first;
  const [, month, date] = day.split('-').map(Number);
  const on = `${date === 8 || date === 11 ? "dell'" : 'del '}${date === 1 ? '1°' : date} ${MONTH_NAMES[month - 1].toLowerCase()}`;
  const what = kind === 'changed' ? "l'entrata collegata è cambiata" : "c'è anche un'entrata manuale";
  return {
    title: incomeNoticeTitle(reviews.incomeIds.length, kind),
    detail: `${paymentNoun(dividendType)}${name ? ` di ${name}` : ''} ${on}: ${what}. Finché non controlli, le cifre possono non essere esatte.`,
  };
}

/** All of it in one paragraph, for the PDF and the email: the open questions, and the answers the figures do not show yet. */
export function incomeNoticeSentence(reviews: IncomeReviews | undefined): string | null {
  const notice = incomeNotice(reviews);
  return [notice && `${notice.title} ${notice.detail}`, awaitingSnapshotNotice(reviews)].filter(Boolean).join(' ') || null;
}

/** For the AI comment, which receives a count and no name, day or id. */
export function incomeCountSentence(count: number | undefined): string | null {
  return count ? `${incomeNoticeTitle(count, 'candidate')} Finché il titolare non controlla, le cifre possono non essere esatte.` : null;
}

/** A link made, moved or undone after the running month was copied: the figures follow with the next copy. */
export function awaitingSnapshotNotice(reviews: Pick<IncomeReviews, 'isAwaitingSnapshot'> | undefined): string | null {
  return reviews?.isAwaitingSnapshot ? 'Risposta salvata: Rendimenti si aggiorna con il prossimo snapshot.' : null;
}

/** Why the question cannot be answered here, or null: an answer is the owner's (§ 3.3). */
export function describeAnswerBlock({ isDemo, isOwner }: { isDemo: boolean; isOwner: boolean }): string | null {
  if (isDemo) return 'Non disponibile in modalità demo.';
  return isOwner ? null : 'Può rispondere solo il titolare del conto.';
}
