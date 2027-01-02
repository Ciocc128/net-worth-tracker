'use client';

/**
 * The question on one income typed by hand: is it the credit of these payments? (doc/rendimenti-review/ren1.md § 4.4)
 *
 * It asks one case at a time, newest first, and closes after the last. Nothing is chosen in advance: amounts that agree
 * are not a proof. The answer carries the versions on screen, so the server refuses one given on documents that changed.
 *
 * A caller mounts it with a new `key` at each opening: what was answered belongs to one visit.
 */
import { useState, type RefObject } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Skeleton } from '@/components/ui/skeleton';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { useAssets } from '@/lib/hooks/useAssets';
import { useIncomeMatch, type IncomeReviewState } from '@/lib/hooks/useIncomeReviews';
import type { IncomeMatchRequest } from '@/lib/server/validation';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { formatCurrency, formatDate } from '@/lib/utils/formatters';
import { incomeVersion, matchDifferenceCents, offeredReceipts, seenReceipt, type IncomeReviewCase, type MatchableReceipt } from '@/lib/utils/incomeMatching';
import { describeDifference, describeIncomeQuestion, describeMatchEffect, describeSelection, describeUnlinkConsequence, paymentLabel, receiptGrossLabel, receiptNetLabel, receiptTypeLabel } from '@/lib/utils/incomeReviewNarrative';
import type { Expense } from '@/types/expenses';

const FIGURE_CLASS = 'shrink-0 font-mono text-[13px] font-medium tabular-nums';
const NO_IDS: string[] = [];

type Case = IncomeReviewCase<MatchableReceipt, Expense>;

export interface IncomeReviewDialogProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  review: IncomeReviewState<MatchableReceipt>;
  /** The owner's whole registry: a changed link can be moved to a payment that is still open. */
  receipts: MatchableReceipt[];
  /** Only these incomes are asked about (the ones a figure on the page depends on, or the one in the details). */
  incomeIds?: string[];
  /** Why the owner's answer cannot be given here, or null. */
  blockedReason: string | null;
  now: Date;
  /** Said when nothing is left to ask, instead of a generic sentence. */
  nothingLeft: string;
  triggerOrigin?: string;
  returnFocusTo?: RefObject<HTMLElement | null>;
}

const byDate = (day: Date) => formatDate(toDate(day));

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <p className="text-[13px]">{label}</p>
      <p className={FIGURE_CLASS}>{value}</p>
    </div>
  );
}

function OnePayment({ receipt, income, account }: { receipt: MatchableReceipt; income: Expense; account: string | undefined }) {
  return (
    <div className="grid gap-4 desktop:grid-cols-2">
      <div className="rounded-lg bg-muted p-4">
        <p className={TILE_SUB_EYEBROW_CLASS}>Dal registro</p>
        <p className="mt-1.5 text-[13px] font-medium">{paymentLabel(receipt)} · {receiptTypeLabel(receipt)}</p>
        <p className="text-[11px] text-muted-foreground">{receipt.dividendType === 'coupon' ? 'pagata' : 'pagato'} il {byDate(receipt.paymentDate)}</p>
        <div className="mt-2 divide-y divide-border">
          <Figure label="Lordo" value={receiptGrossLabel(receipt)} />
          <Figure label="Netto" value={receiptNetLabel(receipt)} />
        </div>
      </div>
      <div className="rounded-lg bg-muted p-4">
        <p className={TILE_SUB_EYEBROW_CLASS}>Dal Cashflow</p>
        <p className="mt-1.5 text-[13px] font-medium">Entrata manuale · {income.categoryName}</p>
        <p className="text-[11px] text-muted-foreground">del {byDate(income.date)}{account ? `, su ${account}` : ', senza conto collegato'}</p>
        <div className="mt-2 divide-y divide-border">
          <Figure label="Importo" value={formatCurrency(income.amount, income.currency)} />
        </div>
      </div>
    </div>
  );
}

interface PaymentChoiceProps {
  offered: MatchableReceipt[];
  chosen: MatchableReceipt[];
  currency: string;
  difference: string | null;
  disabled: boolean;
  onToggle: (id: string) => void;
}

function PaymentChoice({ offered, chosen, currency, difference, disabled, onToggle }: PaymentChoiceProps) {
  const { label, total } = describeSelection(chosen, offered, currency);
  return (
    <div className="rounded-lg bg-muted p-4">
      <p className={TILE_SUB_EYEBROW_CLASS}>Dal registro</p>
      <div className="mt-1 divide-y divide-border">
        {offered.map((receipt) => (
          <label key={receipt.id} className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
            <Checkbox checked={chosen.includes(receipt)} disabled={disabled} onCheckedChange={() => onToggle(receipt.id)} />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px]">{paymentLabel(receipt)}</span>
              <span className="block text-[11px] text-muted-foreground">{receiptTypeLabel(receipt)} · {byDate(receipt.paymentDate)}</span>
            </span>
            <span className={FIGURE_CLASS}>{receiptNetLabel(receipt)}</span>
          </label>
        ))}
      </div>
      <div role="status">
        <div className="mt-1 flex items-center justify-between border-t border-border pt-3">
          <span className="text-[13px] font-medium">{label}</span>
          <span className={FIGURE_CLASS}>{total}</span>
        </div>
        {chosen.length > 0 && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
            {difference === null && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            {difference ?? "Il totale coincide con l'entrata."}
          </p>
        )}
      </div>
    </div>
  );
}

export function IncomeReviewDialog({ open, onClose, ownerId, review, receipts, incomeIds, blockedReason, now, nothingLeft, triggerOrigin, returnFocusTo }: IncomeReviewDialogProps) {
  const send = useIncomeMatch(ownerId);
  const { data: assets } = useAssets(ownerId);
  const [answered, setAnswered] = useState<string[]>(NO_IDS);
  // The choice belongs to the income on screen: another one starts from its own.
  const [choice, setChoice] = useState<{ incomeId: string; ids: string[] } | null>(null);
  // The question stays as it was while its answer travels, and while the window closes on it.
  const [held, setHeld] = useState<Case | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remaining = review.cases.filter((c) => !answered.includes(c.incomeId) && (!incomeIds || incomeIds.includes(c.incomeId)));
  const current = held ?? remaining[0] ?? null;

  const income = current?.income ?? null;
  const question = current ? offeredReceipts(current, receipts, review.dividendCategoryId, getItalyDateIso(now)) : null;
  const offered = question?.receipts ?? [];
  const canMatch = question?.canMatch ?? false;
  const linkedIds = current?.kind === 'changed' ? current.receipts.map((receipt) => receipt.id) : NO_IDS;
  const chosenIds = offered.length === 1 ? [offered[0].id] : choice && choice.incomeId === current?.incomeId ? choice.ids : linkedIds;
  const chosen = offered.filter((receipt) => chosenIds.includes(receipt.id));
  const released = offered.filter((receipt) => linkedIds.includes(receipt.id) && !chosenIds.includes(receipt.id));
  const cents = income ? matchDifferenceCents(chosen, income) : null;
  const difference = describeDifference(cents);

  const toggle = (id: string) => {
    if (!current) return;
    setChoice({ incomeId: current.incomeId, ids: chosenIds.includes(id) ? chosenIds.filter((other) => other !== id) : [...chosenIds, id] });
  };

  const reopen = async (given: Omit<Extract<IncomeMatchRequest, { action: 'reopen' }>, 'action'>) => {
    try {
      await send({ action: 'reopen', ...given });
    } catch (failure) {
      toast.error(describeWriteError(failure));
    }
  };

  const answer = async (action: 'confirm' | 'distinct' | 'unlink') => {
    if (!current) return;
    const { incomeId } = current;
    const asked = action === 'confirm' ? chosen : offered;
    const askedIds = asked.map((receipt) => receipt.id);
    const linked = offered.filter((receipt) => linkedIds.includes(receipt.id)).map(seenReceipt);
    const seen = { userId: ownerId, incomeId, receipts: asked.map(seenReceipt) };
    const request: IncomeMatchRequest = action === 'unlink' || !income
      ? { action: 'unlink', userId: ownerId, incomeId, incomeVersion: income && incomeVersion(income), linked }
      : { action, ...seen, incomeVersion: incomeVersion(income), linked };
    // A payment just linked is no longer a candidate of the next questions.
    const isLast = !remaining.some((c) => c.incomeId !== incomeId && (c.kind === 'changed' || action !== 'confirm' || c.receipts.some((receipt) => !askedIds.includes(receipt.id))));
    setError(null);
    setHeld(current);
    setIsSending(true);
    try {
      await send(request);
    } catch (failure) {
      setError(describeWriteError(failure));
      setHeld(null);
      setIsSending(false);
      return;
    }
    setIsSending(false);
    if (action === 'confirm') toast.success('Collegamento salvato: conta una volta sola');
    else if (action === 'unlink') toast.success('Collegamento tolto');
    else toast.success('Segnati come incassi distinti', { action: { label: 'Annulla', onClick: () => void reopen({ ...seen, incomeVersion: request.incomeVersion ?? '' }) } });
    if (isLast) {
      onClose();
      return;
    }
    setAnswered((ids) => [...ids, incomeId]);
    setHeld(null);
  };

  const title = current ? describeIncomeQuestion(offered, income, canMatch) : review.isLoading ? { title: 'Incasso da verificare', reading: 'Sto leggendo il registro e il Cashflow.' } : review.isError ? { title: 'Incasso da verificare', reading: "Non riesco a leggere le entrate del Cashflow. Chiudi e riprova." } : { title: 'Niente da verificare', reading: nothingLeft };
  const isBlocked = isSending || blockedReason !== null;
  const account = income?.linkedCashAssetId ? assets?.find((asset) => asset.id === income.linkedCashAssetId)?.name : undefined;
  const isSingle = offered.length === 1;
  const isUnequal = isSingle && difference !== null;

  const footer = !current ? (
    <Button variant="outline" onClick={onClose}>Chiudi</Button>
  ) : !canMatch ? (
    <Button onClick={() => void answer('unlink')} disabled={isBlocked}>Scollega</Button>
  ) : (
    <>
      <Button variant="outline" onClick={() => void answer('distinct')} disabled={isBlocked}>
        {isSingle ? 'Sono due incassi' : 'Sono incassi distinti'}
      </Button>
      <Button onClick={() => void answer('confirm')} disabled={isBlocked || chosen.length === 0 || cents !== 0}>
        {isSingle ? 'È lo stesso incasso' : 'Conferma il collegamento'}
      </Button>
    </>
  );

  return (
    <ResponsiveModal
      open={open}
      onClose={() => {
        if (!isSending) onClose();
      }}
      eyebrow="Dividendi · Incasso da verificare"
      title={title.title}
      reading={error ? { narrative: [{ text: error }], tone: 'negative' } : title.reading}
      width="md"
      footer={footer}
      footerNote={current ? blockedReason : null}
      triggerOrigin={triggerOrigin}
      returnFocusTo={returnFocusTo}
    >
      {!current && review.isLoading && <Skeleton className="h-40 w-full rounded-lg" />}
      {current && canMatch && income && (
        <>
          {isSingle ? (
            <OnePayment receipt={offered[0]} income={income} account={account} />
          ) : (
            <PaymentChoice offered={offered} chosen={chosen} currency={income.currency ?? 'EUR'} difference={difference} disabled={isBlocked} onToggle={toggle} />
          )}
          {isUnequal ? (
            <p className="mt-4 text-[13px] leading-[1.5] text-muted-foreground">
              <span className="font-medium text-foreground">{difference}{difference.endsWith('.') ? '' : '.'}</span> Se è lo stesso incasso, correggi prima l&apos;importo sbagliato.
            </p>
          ) : chosen.length > 0 && cents === 0 && (
            <p className="mt-4 text-[13px] leading-[1.5] text-muted-foreground">
              <span className="font-medium text-foreground">{isSingle ? 'Se è lo stesso,' : 'Se confermi,'}</span> {describeMatchEffect(chosen, income, now, released)}
            </p>
          )}
        </>
      )}
      {current && linkedIds.length > 0 && (
        <p className="mt-4 text-[13px] leading-[1.5] text-muted-foreground">{describeUnlinkConsequence(current.receipts)}</p>
      )}
    </ResponsiveModal>
  );
}
