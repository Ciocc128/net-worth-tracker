'use client';

/**
 * AssetMovementsDialog — per-asset ledger history + vitals (Registro operazioni asset, Phase C).
 *
 * Opens for one asset and lists every trade (date desc) at the tile's cadence — eyebrow, a
 * reading line that counts the operations by kind and names the average cost, then the vitals
 * and the rows (DESIGN.md → §5 Modal, Table inside a Tile):
 *   - P&L realizzato (cumulative realized since baseline), from the ledger alone.
 *   - Rendimento totale and XIRR: what the instrument earned over its whole recorded history, dividends and commissions
 *     included, before tax (`computeInstrumentReturn`, doc/rendimenti-review/ren5.md). They stand on a server read of their
 *     own (`useInstrumentFigures`); a figure the records cannot support is not there, and one line says why.
 *
 * Reads are lazy: the trade query fires only while the dialog is open (the exposure/lazy-load rule).
 * While the trades or the live instrument are being reread the figures are hidden and the trade actions locked
 * (`resolveLedgerViewState`, doc/rendimenti-review/fix-movimenti.md); while only the figures' records are, the actions are
 * free and the three figures still wait, to appear together.
 * Deletes use the two-click confirm WITHOUT a timer (`useArmedDelete`); the baseline row cannot be
 * deleted, only edited (quantity/PMC/note) via TransactionDialog.
 */

import { useMemo, useRef, useState } from 'react';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { Skeleton } from '@/components/ui/skeleton';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import {
  useAssetTransactions,
  useDeleteAssetTransaction,
  usePendingTradeWrites,
} from '@/lib/hooks/useAssetTransactions';
import { useAssets } from '@/lib/hooks/useAssets';
import { useInstrumentFigures } from '@/lib/hooks/useInstrumentFigures';
import { computeInstrumentReturn } from '@/lib/utils/instrumentReturn';
import {
  replayTransactions,
  replayTransactionsWithEffects,
  sortTransactionsForReplay,
  EPSILON,
  type LedgerTransactionEffect,
} from '@/lib/utils/assetTransactionUtils';
import { resolveEmptyLedger, resolveLedgerViewState, resolveLiveInstrument } from '@/lib/utils/ledgerViewState';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import {
  cachedFormatCurrencyEUR,
  formatCurrency,
  formatDate,
  formatPercentageIt,
} from '@/lib/utils/formatters';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import {
  describeInstrumentReasons,
  describeInstrumentTotal,
  describeInstrumentXirr,
  describeMovementsReading,
  describeWriteError,
  UNREAD_FIGURES_TEXT,
} from '@/lib/utils/dialogNarrative';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { ErrorNotice } from '@/components/ui/error-notice';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { RestingBin } from '@/components/ui/resting-bin';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TransactionDialog } from '@/components/assets/TransactionDialog';
import { cn } from '@/lib/utils';
import { Info, Pencil, Plus, ScrollText } from 'lucide-react';
import { toast } from 'sonner';
import type { InstrumentReturn } from '@/lib/utils/instrumentReturn';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';

interface AssetMovementsDialogProps {
  open: boolean;
  onClose: () => void;
  asset: Asset;
}

export function AssetMovementsDialog({ open, onClose, asset: named }: AssetMovementsDialogProps) {
  const { ownerId } = useActiveAccount();
  const isDemo = useDemoMode();

  const assetsQuery = useAssets(ownerId);
  // Memoised so that the figures' own memo (below) keeps a stable input.
  const { asset, isHeld } = useMemo(() => resolveLiveInstrument(assetsQuery.data, named), [assetsQuery.data, named]);
  const ledgerQuery = useAssetTransactions(ownerId, asset.id, {
    enabled: open,
  });
  const { data: transactions = [] } = ledgerQuery;
  const pendingWrites = usePendingTradeWrites(ownerId);
  const view = resolveLedgerViewState({
    assets: assetsQuery,
    ledger: ledgerQuery,
    isInstrumentHeld: isHeld,
    pendingWrites,
    tradeCount: transactions.length,
  });
  const isLocked = !view.canWrite;
  const deleteMutation = useDeleteAssetTransaction(ownerId || '');

  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<AssetTransaction | null>(null);

  // Ascending order for replay + per-transaction effects; the list renders descending.
  const sortedAsc = useMemo(() => sortTransactionsForReplay(transactions), [transactions]);
  const effectsById = useMemo((): Record<string, LedgerTransactionEffect> => {
    try {
      const { effects } = replayTransactionsWithEffects(sortedAsc);
      return Object.fromEntries(effects.map((effect) => [effect.transactionId, effect]));
    } catch {
      // A stored sequence is server-validated, so this should not happen; a failed replay must not
      // leave partial per-transaction figures on screen.
      return {};
    }
  }, [sortedAsc]);
  const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);

  const position = useMemo(() => {
    if (transactions.length === 0) return null;
    try {
      return replayTransactions(transactions);
    } catch {
      return null;
    }
  }, [transactions]);

  const { state: figuresState, records, todayIso, retry: retryFigures } = useInstrumentFigures({
    open,
    ownerId,
    assetId: asset.id,
    rows: transactions,
    ledgerRead: view.read,
    ledgerUpdatedAt: ledgerQuery.dataUpdatedAt,
  });
  const emptiness = view.isEmpty ? resolveEmptyLedger(figuresState) : null;
  const isUnread = view.read === 'unreadable' || emptiness === 'unverified';
  // An invalid history has no figure at all, so nothing is computed on it.
  const isReplayable = position !== null;
  const earned = useMemo(
    () => (records && isReplayable ? computeInstrumentReturn({ ...records, todayIso }) : null),
    [records, isReplayable, todayIso],
  );

  // The reading is a pure function of the ledger: every clause drops when its count is zero.
  const reading = useMemo(
    () =>
      describeMovementsReading({
        buys: sortedAsc.filter((t) => t.type === 'buy' && t.isBaseline !== true).length,
        sells: sortedAsc.filter((t) => t.type === 'sell').length,
        adjustments: sortedAsc.filter((t) => t.type === 'adjustment').length,
        hasBaseline: sortedAsc.some((t) => t.isBaseline === true),
        averageCostEur: position?.averageCostEur ?? null,
        firstDate: sortedAsc[0]?.date ?? null,
      }),
    [sortedAsc, position],
  );

  const isWaiting =
    transactions.length > 0 && (view.read === 'loading' || (view.read === 'ready' && isReplayable && figuresState === 'hidden'));

  const performDelete = async (transactionId: string) => {
    try {
      await deleteMutation.mutateAsync(transactionId);
      toast.success('Operazione eliminata');
    } catch (error) {
      toast.error(describeWriteError(error));
    }
  };

  const openNewTrade = () => {
    if (isLocked) return;
    setEditingTx(null);
    setTxDialogOpen(true);
  };

  const openEditTrade = (transaction: AssetTransaction) => {
    if (isLocked) return;
    setEditingTx(transaction);
    setTxDialogOpen(true);
  };

  const footer = (
    <Button type="button" variant="outline" onClick={onClose}>
      Chiudi
    </Button>
  );

  return (
    <>
      <ResponsiveModal
        open={open}
        onClose={onClose}
        eyebrow={`Registro operazioni · ${asset.ticker ? getAssetDisplayTicker(asset) : asset.name}`}
        title="Movimenti"
        // No reading over a failed read: it would be a sentence about trades that were not reread.
        reading={
          view.read === 'loading'
            ? 'Sto leggendo il registro.'
            : emptiness === 'checking'
              ? 'Sto verificando il registro.'
              : isUnread
                ? null
                : { narrative: reading, tone: 'neutral' }
        }
        width="lg"
        footer={footer}
      >
        <div className="space-y-4">
          {isUnread && (
            <ErrorNotice
              notice={describeReadFailure({
                subject: 'Registro',
                consequence: 'Le operazioni di questo strumento non sono state rilette: cifre e operazioni restano nascoste.',
                untouched: 'Le operazioni salvate non sono state toccate.',
                canRetry: true,
              })}
              onRetry={view.read === 'unreadable' ? () => void ledgerQuery.refetch() : retryFigures}
            />
          )}

          {/* While a saved trade or its payments are being reread the figures' box holds its place, empty. */}
          {isWaiting && <VitalsSkeleton />}

          {view.read === 'ready' && position && figuresState !== 'hidden' && (
            <InstrumentVitals
              realizedPnlEur={position.realizedPnlEur}
              earned={earned}
              onRetry={figuresState === 'failed' ? retryFigures : undefined}
            />
          )}

          <div className="flex items-center justify-between gap-3">
            <p className={TILE_SUB_EYEBROW_CLASS}>Le operazioni</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openNewTrade}
              disabled={isDemo}
              aria-disabled={isLocked || undefined}
              className={LOCKED_CLASS}
              aria-label={isDemo ? 'Non disponibile in modalità demo' : 'Registra operazione'}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Registra operazione
            </Button>
          </div>

          {isUnread ? null : emptiness === 'checking' || (view.read === 'loading' && sortedDesc.length === 0) ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-14 rounded-lg" />
              ))}
            </div>
          ) : emptiness === 'confirmed' ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-10 text-center">
              <ScrollText className="h-8 w-8 text-muted-foreground opacity-40" aria-hidden="true" />
              <p className="max-w-[280px] text-sm text-muted-foreground">
                Nessuna operazione registrata. Registra il primo acquisto per aprire la posizione.
              </p>
            </div>
          ) : (
            <>
              {/* From sm: the ledger is a table — the columns are what make eight figures
                  comparable down a page. Below it the same rows go flat: a table at 390px
                  either scrolls sideways or squeezes every number to an ellipsis. */}
              <table className="hidden w-full border-collapse sm:table">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={cn(TILE_SUB_EYEBROW_CLASS, 'pb-2 text-left')}>Data</th>
                    <th scope="col" className={cn(TILE_SUB_EYEBROW_CLASS, 'pb-2 text-left')}>Tipo</th>
                    <th scope="col" className={cn(TILE_SUB_EYEBROW_CLASS, 'pb-2 text-right')}>Quantità</th>
                    <th scope="col" className={cn(TILE_SUB_EYEBROW_CLASS, 'pb-2 text-right')}>Prezzo</th>
                    <th scope="col" className={cn(TILE_SUB_EYEBROW_CLASS, 'pb-2 text-right')}>Totale</th>
                    <th scope="col" className={cn(TILE_SUB_EYEBROW_CLASS, 'pb-2 text-right')}>P&L</th>
                    <th scope="col" className="pb-2">
                      <span className="sr-only">Azioni</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDesc.map((transaction) => (
                    <MovementTableRow
                      key={transaction.id}
                      transaction={transaction}
                      currency={asset.currency || 'EUR'}
                      effect={effectsById[transaction.id]}
                      isDemo={isDemo}
                      isLocked={isLocked}
                      onEdit={() => openEditTrade(transaction)}
                      onDelete={() => performDelete(transaction.id)}
                    />
                  ))}
                </tbody>
              </table>

              <div className="divide-y divide-border rounded-xl border border-border sm:hidden">
                {sortedDesc.map((transaction) => (
                  <MovementRow
                    key={transaction.id}
                    transaction={transaction}
                    currency={asset.currency || 'EUR'}
                    effect={effectsById[transaction.id]}
                    isDemo={isDemo}
                    isLocked={isLocked}
                    onEdit={() => openEditTrade(transaction)}
                    onDelete={() => performDelete(transaction.id)}
                  />
                ))}
              </div>
            </>
          )}

          <p className="border-t border-border pt-3 text-xs leading-[1.45] text-muted-foreground">
            La posizione iniziale non si elimina: apre il registro e si può solo correggere.
            Eliminando una riga con un conto di regolamento, il saldo viene stornato.
            {isDemo && ' In modalità demo il registro è di sola lettura.'}
          </p>
        </div>
      </ResponsiveModal>

      <TransactionDialog
        open={txDialogOpen}
        onClose={() => {
          setTxDialogOpen(false);
          setEditingTx(null);
        }}
        asset={asset}
        transaction={editingTx}
      />
    </>
  );
}

// ── Locked while the reads are not current ──────────────────────────────────

/**
 * A lock that lasts a reread is `aria-disabled`, never `disabled`: the editor hands the focus back to
 * the button that opened it just as the reread starts, and a disabled button cannot take it.
 */
const LOCKED_CLASS = 'aria-disabled:pointer-events-none aria-disabled:opacity-50';

/** The three vitals' box at its own height, with no figure in it. */
function VitalsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted p-3.5 sm:grid-cols-3" data-testid="vitals-pending">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-4 w-24 bg-background" />
          <Skeleton className="h-[22px] w-28 bg-background" />
          <Skeleton className="h-4 w-20 bg-background" />
        </div>
      ))}
    </div>
  );
}

/**
 * The vitals: a sub-tile on the muted surface, never a card inside a card. «P&L realizzato» is always there; the other two
 * only as figures, never as a «–» beside real ones, which reads as a measured zero (the Narrative Honesty Rule).
 * What is missing is said once, in the line under them.
 *
 * @param onRetry - Given when the total's records could not be read
 */
function InstrumentVitals({
  realizedPnlEur,
  earned,
  onRetry,
}: {
  realizedPnlEur: number;
  earned: InstrumentReturn | null;
  onRetry?: () => void;
}) {
  const total = earned?.total;
  const xirr = earned?.xirr;
  const reasons = onRetry ? UNREAD_FIGURES_TEXT : earned && describeInstrumentReasons(earned);

  return (
    <div className="space-y-3 rounded-xl bg-muted p-3.5">
      <div className={cn('grid grid-cols-1 gap-3', total && (xirr ? 'sm:grid-cols-3' : 'sm:grid-cols-2'))}>
        <Vital label="P&L realizzato" value={formatSignedEur(realizedPnlEur)} tone={signTone(realizedPnlEur)} />
        {total && (
          <Vital
            {...describeInstrumentTotal(total)}
            value={formatSignedEur(total.gainCents / 100)}
            sub={formatSignedPct(total.percentage * 100)}
            tone={signTone(total.gainCents)}
          />
        )}
        {xirr && <Vital {...describeInstrumentXirr(xirr)} value={formatSignedPct(xirr.rate * 100)} tone={signTone(xirr.rate)} />}
      </div>
      {reasons && (
        <p className="text-xs text-muted-foreground">
          {reasons}
          {onRetry && (
            <Button type="button" variant="link" size="sm" className="ml-1 h-auto p-0 text-xs max-sm:min-h-11" onClick={onRetry}>
              Riprova
            </Button>
          )}
        </p>
      )}
    </div>
  );
}

// ── The armed delete ────────────────────────────────────────────────────────

interface DeleteButtonProps {
  transaction: AssetTransaction;
  isDemo: boolean;
  isLocked: boolean;
  onDelete: () => void;
  className?: string;
}

/**
 * Two clicks, no timer, and the armed label names what is about to be reversed — a settlement
 * storno is a second consequence the reader cannot see from the row.
 */
function DeleteButton({ transaction, isDemo, isLocked, onDelete, className }: DeleteButtonProps) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, onDelete);
  // Emptying a live region announces nothing, so the disarm is announced explicitly.
  const [wasArmed, setWasArmed] = useState(false);
  if (armed && !wasArmed) setWasArmed(true);

  const consequence = transaction.linkedCashAssetId
    ? 'eliminare l’operazione e stornare il saldo del conto'
    : 'eliminare l’operazione';

  return (
    <>
      <Button
        ref={ref}
        type="button"
        variant={armed ? 'destructive' : 'ghost'}
        size={armed ? 'sm' : 'icon'}
        className={cn('group', LOCKED_CLASS, armed ? 'h-8 px-2 text-[11px]' : 'h-8 w-8', className)}
        // Also an armed confirm: it was armed on rows that are being reread.
        onClick={isLocked ? undefined : onClick}
        onBlur={onBlur}
        disabled={isDemo}
        aria-disabled={isLocked || undefined}
        aria-pressed={armed}
        aria-label={armed ? `Premi di nuovo per ${consequence}` : 'Elimina operazione'}
      >
        {armed ? (
          transaction.linkedCashAssetId ? 'Di nuovo: storna il saldo' : 'Premi di nuovo'
        ) : (
          <RestingBin />
        )}
      </Button>
      <span className="sr-only" role="status" aria-live="polite">
        {armed
          ? `Premi di nuovo per ${consequence}`
          : wasArmed
            ? 'Eliminazione annullata'
            : ''}
      </span>
    </>
  );
}

// ── Rows ────────────────────────────────────────────────────────────────────

interface MovementRowProps {
  transaction: AssetTransaction;
  currency: string;
  effect: LedgerTransactionEffect | undefined;
  isDemo: boolean;
  isLocked: boolean;
  onEdit: () => void;
  onDelete: () => void;
}

function MovementTableRow({
  transaction,
  currency,
  effect,
  isDemo,
  isLocked,
  onEdit,
  onDelete,
}: MovementRowProps) {
  const isBaseline = transaction.isBaseline === true;
  const realized = transaction.type === 'sell' ? effect?.realizedPnlEur : undefined;

  return (
    <tr data-row="" className="border-b border-border last:border-b-0">
      <th scope="row" className="py-2.5 text-left font-mono text-[13px] font-normal tabular-nums">
        {formatDate(transaction.date)}
      </th>
      <td className="py-2.5">
        <TypeChip type={transaction.type} isBaseline={isBaseline} />
      </td>
      <td className="py-2.5 text-right font-mono text-[13px] tabular-nums">
        {formatQty(transaction.quantity)}
      </td>
      <td className="py-2.5 text-right font-mono text-[13px] tabular-nums">
        {formatCurrency(transaction.pricePerUnit, currency, 4)}
      </td>
      <td className="py-2.5 text-right font-mono text-[13px] tabular-nums">
        {cachedFormatCurrencyEUR(transaction.quantity * transaction.priceEur)}
      </td>
      <td
        className={cn(
          'py-2.5 text-right font-mono text-[13px] tabular-nums',
          realized === undefined ? 'text-muted-foreground' : signToneClass(realized),
        )}
      >
        {realized === undefined ? '—' : formatSignedEur(realized)}
      </td>
      <td className="whitespace-nowrap py-2.5 text-right">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('h-8 w-8', LOCKED_CLASS)}
          onClick={onEdit}
          disabled={isDemo}
          aria-disabled={isLocked || undefined}
          aria-label="Modifica operazione"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Button>
        {/* Baseline cannot be deleted — it is the frozen opening position. */}
        {!isBaseline && (
          <DeleteButton transaction={transaction} isDemo={isDemo} isLocked={isLocked} onDelete={onDelete} className="ml-1" />
        )}
      </td>
    </tr>
  );
}

function MovementRow({ transaction, currency, effect, isDemo, isLocked, onEdit, onDelete }: MovementRowProps) {
  const isBaseline = transaction.isBaseline === true;
  const fees = transaction.fees;
  const gross = transaction.quantity * transaction.priceEur;

  return (
    <div data-row="" className="flex items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatDate(transaction.date)}
          </span>
          <TypeChip type={transaction.type} isBaseline={isBaseline} />
        </div>
        <p className="font-mono text-sm tabular-nums text-foreground">
          {formatQty(transaction.quantity)} × {formatCurrency(transaction.pricePerUnit, currency, 4)}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span>Totale {cachedFormatCurrencyEUR(gross)}</span>
          {fees !== undefined && fees > 0 && <span>Commissioni {cachedFormatCurrencyEUR(fees)}</span>}
          {transaction.type === 'sell' && effect?.realizedPnlEur !== undefined && (
            <span className={cn('font-medium', signToneClass(effect.realizedPnlEur))}>
              P&L {formatSignedEur(effect.realizedPnlEur)}
              {effect.soldCostBasisEur !== undefined && effect.soldCostBasisEur > EPSILON && (
                <> {formatSignedPct((effect.realizedPnlEur / effect.soldCostBasisEur) * 100)}</>
              )}
            </span>
          )}
          {transaction.type === 'sell' && effect?.averageCostEurAtTrade !== undefined && (
            <span>PMC {cachedFormatCurrencyEUR(effect.averageCostEurAtTrade)}</span>
          )}
        </div>
        {transaction.note && (
          <p className="truncate text-xs italic text-muted-foreground">{transaction.note}</p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('h-11 w-11', LOCKED_CLASS)}
          onClick={onEdit}
          disabled={isDemo}
          aria-disabled={isLocked || undefined}
          aria-label="Modifica operazione"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Button>
        {!isBaseline && (
          <DeleteButton transaction={transaction} isDemo={isDemo} isLocked={isLocked} onDelete={onDelete} className="h-11 w-11" />
        )}
      </div>
    </div>
  );
}

function TypeChip({ type, isBaseline }: { type: AssetTransaction['type']; isBaseline: boolean }) {
  if (isBaseline) {
    return (
      <span className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
        Posizione iniziale
      </span>
    );
  }
  const config: Record<AssetTransaction['type'], { label: string; className: string }> = {
    buy: { label: 'Compra', className: 'bg-positive/10 text-positive' },
    sell: { label: 'Vendi', className: 'bg-destructive/10 text-destructive' },
    adjustment: { label: 'Rettifica', className: 'bg-muted text-muted-foreground' },
  };
  const { label, className } = config[type];
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium', className)}>
      {label}
    </span>
  );
}

// ── Vital cell ───────────────────────────────────────────────────────────────

type Tone = 'positive' | 'destructive' | 'neutral';

function Vital({
  label,
  value,
  sub,
  tone,
  info,
}: {
  label: string;
  value: string;
  sub?: string;
  tone: Tone;
  info?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        <span className={cn(TILE_SUB_EYEBROW_CLASS, 'truncate')}>{label}</span>
        {info && (
          <Popover>
            <PopoverTrigger asChild>
              {/* The icon stays 12px; the TARGET is 32px (the dense-list floor), folded into the
                  label row by a negative margin — a naked 12×12 button was the smallest target
                  on the page (2026-09-14). */}
              <button
                type="button"
                className="-my-2.5 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Informazioni su ${label}`}
              >
                <Info className="h-3 w-3" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-64 text-xs leading-relaxed">{info}</PopoverContent>
          </Popover>
        )}
      </div>
      <p
        className={cn(
          'mt-1.5 font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums',
          tone === 'positive'
            ? 'text-positive'
            : tone === 'destructive'
              ? 'text-destructive'
              : 'text-foreground',
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">{sub}</p>}
    </div>
  );
}

// ── Formatting helpers ─────────────────────────────────────────────────────

function signTone(value: number): Tone {
  if (value > 0) return 'positive';
  if (value < 0) return 'destructive';
  return 'neutral';
}

function signToneClass(value: number): string {
  const resolved = signTone(value);
  if (resolved === 'positive') return 'text-positive';
  if (resolved === 'destructive') return 'text-destructive';
  return 'text-muted-foreground';
}

/** Signed EUR through the app's one formatter — nbsp before the € included. */
function formatSignedEur(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${cachedFormatCurrencyEUR(value)}`;
}

/** Signed percentage for it-IT: the comma is the decimal separator (The Comma Rule). */
function formatSignedPct(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatPercentageIt(value, 2)}`;
}

/** Compact quantity display (up to 8 decimals for crypto, trailing zeros trimmed). */
function formatQty(value: number): string {
  return value.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 8 });
}
