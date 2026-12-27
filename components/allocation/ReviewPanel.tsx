'use client';

/**
 * ReviewPanel — the body of Ordini › Revisione (RC3; doc/ribilanciamento-2027/revisione-trimestrale.md § 9.3, the
 * sketches of P-C1). Two faces of the same list:
 *
 *   - the PROPOSAL (`fields` present): «Liquidità da investire» and «Data» with the account line and «Usa» (D-RC11:
 *     the balance is proposed, never filled on its own), the carry-forward row with «Modifica», the numbered orders
 *     in the order to execute them, what stays on the account, and «Conferma la revisione» — Bilanciamento's one
 *     filled button;
 *   - the CONFIRMED review (`fields` absent): the same rows frozen (D-RC13), «Registra» / «Salta» on each row still
 *     to do, «eseguita il 31/03» on the others, «Aggiorna» on the carry-forward once the sales are settled, «Salta
 *     gli ordini rimasti» and, while nothing reached the ledger, «Annulla la revisione».
 *
 * It computes nothing and writes no copy: the page hands it the engine's orders with their words
 * (`describeReviewOrder`) and the readings of `reviewNarrative.ts`. The amounts take the action colours (vendi/compra,
 * `useActionColors()`), as the old Ribilancia rows did; a figure here is an order, not a gain or a loss.
 */

import { useId } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import type { AllocationAction } from '@/lib/utils/allocationUtils';
import type { ReviewOrderWords } from '@/lib/utils/reviewNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { NumberField } from '@/components/ui/number-field';
import { EURO, type NumberDraft } from '@/lib/utils/numberInput';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { NarrativeSegments, NarrativeText } from '@/components/ui/narrative-text';
import { TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { ActionChip } from '@/components/allocation/ActionChip';

const MINUS = '−';

export interface ReviewPanelOrder {
  seq: number;
  side: 'sell' | 'buy';
  /** «ETC Oro fisico (ORO)» */
  title: string;
  words: ReviewOrderWords;
  amountEur: number;
  /** «eseguita il 31/03» · «saltato»: a closed row of a confirmed review. */
  state?: string | null;
  onRegister?: () => void;
  onSkip?: () => void;
}

export interface ReviewPanelFields {
  cashInput: NumberDraft;
  onCashInputChange: (value: NumberDraft) => void;
  date: string;
  onDateChange: (iso: string) => void;
  accounts: Array<{ id: string; name: string }>;
  accountId: string | null;
  onAccountChange: (id: string) => void;
  /** «Sul Conto broker ci sono 3.000 €» — `null` without a cash account. */
  cashLine: Narrative | null;
  onUseCash: (() => void) | null;
}

export interface ReviewPanelProps {
  /** Present = the proposal; absent = the confirmed review. */
  fields?: ReviewPanelFields;
  warnings: string[];
  losses: { title: Narrative; detail: Narrative; actionLabel: string; onAction: (() => void) | null };
  orders: ReviewPanelOrder[];
  /** «lo zainetto vale solo per le vendite successive»: a loss, or a sale that uses the carry-forward. */
  orderMatters: boolean;
  cashLeft: string | null;
  footer: string;
  actionColors: Record<AllocationAction, string>;
  confirm?: { onConfirm: () => void; disabled: boolean };
  onSkipRemaining?: (() => void) | null;
  onCancel?: (() => void) | null;
  /** The first click on «Salta gli ordini rimasti» or «Annulla la revisione» arms it; the second does it. */
  armed?: 'skip' | 'cancel' | null;
  busy?: boolean;
}

function OrderRow({ order, actionColors, busy }: { order: ReviewPanelOrder; actionColors: Record<AllocationAction, string>; busy?: boolean }) {
  const action: AllocationAction = order.side === 'sell' ? 'VENDI' : 'COMPRA';
  return (
    <li className="flex gap-3 py-3.5" data-row={`review-${order.seq}`}>
      <span className="w-4 shrink-0 pt-0.5 font-mono text-[12px] tabular-nums text-muted-foreground" aria-hidden="true">
        {order.seq}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <ActionChip action={action} color={actionColors[action]} />
          <span className="line-clamp-2 break-words text-[14px] font-medium text-foreground">{order.title}</span>
        </div>
        <p className="mt-1 font-mono text-[12px] tabular-nums text-muted-foreground">{order.words.quantityLine}</p>
        <p className="mt-0.5 text-[12px] leading-[1.45] text-muted-foreground">{order.words.reasonLine}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
        <p className="font-mono text-[16px] font-semibold tabular-nums leading-none" style={{ color: actionColors[action] }}>
          {order.side === 'sell' ? MINUS : '+'}
          {cachedFormatCurrencyEUR(order.amountEur, true)}
        </p>
        {order.state && <p className="text-[12px] text-muted-foreground">{order.state}</p>}
        {order.onRegister && (
          <Button
            variant="outline"
            className="h-11 rounded-full px-4 text-[12px] desktop:h-8"
            onClick={order.onRegister}
            disabled={busy}
            aria-label={`Registra: ${order.words.accessibleName}`}
          >
            Registra
          </Button>
        )}
        {order.onSkip && (
          <button type="button" onClick={order.onSkip} disabled={busy} className={`${TILE_FOOTER_ACTION_CLASS} text-[12px] text-muted-foreground`} aria-label={`Salta: ${order.words.accessibleName}`}>
            Salta
          </button>
        )}
      </div>
    </li>
  );
}

export function ReviewPanel({ fields, warnings, losses, orders, orderMatters, cashLeft, footer, actionColors, confirm, onSkipRemaining, onCancel, armed = null, busy }: ReviewPanelProps) {
  const cashId = useId();
  const dateId = useId();
  const accountId = useId();
  const listLabelId = useId();

  return (
    <div className="mt-3 flex flex-col">
      {fields && (
        <div className="flex flex-col gap-3 desktop:flex-row desktop:flex-wrap desktop:items-end desktop:gap-x-4">
          <div className="w-full max-w-[220px]">
            <label htmlFor={cashId} className={`${TILE_SUB_EYEBROW_CLASS} block`}>
              Liquidità da investire<span className="sr-only"> in euro</span>
            </label>
            <div className="mt-1.5">
              <NumberField
                id={cashId}
                rule={EURO}
                placeholder="0"
                value={fields.cashInput}
                onChange={fields.onCashInputChange}
                className="h-11 pl-7 font-mono tabular-nums desktop:h-9"
                messageClassName="mt-1 text-[12px]"
              >
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-muted-foreground" aria-hidden="true">
                  €
                </span>
              </NumberField>
            </div>
          </div>
          <div className="w-full max-w-[220px]">
            <label htmlFor={dateId} className={`${TILE_SUB_EYEBROW_CLASS} block`}>
              Data
            </label>
            <div className="mt-1.5">
              <DateField id={dateId} value={fields.date} onChange={(iso) => iso && fields.onDateChange(iso)} className="h-11 font-mono tabular-nums desktop:h-9" />
            </div>
          </div>
          {fields.accounts.length > 1 && (
            <div className="w-full max-w-[220px]">
              <label htmlFor={accountId} className={`${TILE_SUB_EYEBROW_CLASS} block`}>
                Conto
              </label>
              <select
                id={accountId}
                value={fields.accountId ?? ''}
                onChange={(event) => fields.onAccountChange(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-md border border-input bg-background px-3 text-[13px] text-foreground desktop:h-9"
              >
                {fields.accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {fields.cashLine && (
            <p className="text-[13px] leading-[1.5] text-muted-foreground desktop:pb-2">
              <NarrativeSegments segments={fields.cashLine} figureClassName="text-foreground" />
              {fields.onUseCash && (
                <>
                  {' · '}
                  <button type="button" onClick={fields.onUseCash} className={`${TILE_FOOTER_ACTION_CLASS} underline`}>
                    Usa
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 text-[12px] leading-[1.5] text-foreground">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center justify-between gap-3 rounded-[14px] bg-muted px-4 py-3">
        <div className="min-w-0">
          <NarrativeText segments={losses.title} className="text-[14px] font-medium text-foreground" figureClassName="font-medium" />
          {losses.detail.length > 0 && <NarrativeText segments={losses.detail} className="mt-0.5 text-[12px] leading-[1.5] text-muted-foreground" figureClassName="text-foreground" />}
        </div>
        {losses.onAction && (
          <button type="button" onClick={losses.onAction} className={`${TILE_FOOTER_ACTION_CLASS} shrink-0 text-[13px] underline`}>
            {losses.actionLabel}
          </button>
        )}
      </div>

      {orders.length > 0 && (
        <>
          <p id={listLabelId} className="mt-4 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Esegui in quest&apos;ordine
            {orderMatters && <span className="normal-case tracking-normal">: lo zainetto vale solo per le vendite successive</span>}
          </p>
          <ol className="divide-y divide-border" aria-labelledby={listLabelId}>
            {orders.map((order) => (
              <OrderRow key={order.seq} order={order} actionColors={actionColors} busy={busy} />
            ))}
          </ol>
        </>
      )}

      {cashLeft && <p className="mt-1 border-t border-border pt-3 text-[13px] leading-[1.5] text-muted-foreground">{cashLeft}</p>}

      <div className="mt-3 flex flex-col gap-3 desktop:flex-row desktop:items-center desktop:justify-between">
        <p className="text-[11px] leading-[1.5] text-muted-foreground">{footer}</p>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy} className={`${TILE_FOOTER_ACTION_CLASS} text-[12px] text-muted-foreground underline`}>
              {armed === 'cancel' ? 'Sì, annulla la revisione' : 'Annulla la revisione'}
            </button>
          )}
          {onSkipRemaining && (
            <button type="button" onClick={onSkipRemaining} disabled={busy} className={`${TILE_FOOTER_ACTION_CLASS} text-[12px] text-muted-foreground underline`}>
              {armed === 'skip' ? 'Sì, salta gli ordini rimasti' : 'Salta gli ordini rimasti'}
            </button>
          )}
          {confirm && (
            <Button className="h-11 rounded-full px-5 text-[13px] desktop:h-10" onClick={confirm.onConfirm} disabled={confirm.disabled || busy}>
              Conferma la revisione
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
