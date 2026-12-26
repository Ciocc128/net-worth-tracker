/**
 * What the two ledger windows (Movimenti and the trade editor) may show and do, from the state of
 * the two reads they stand on: the owner's assets and the instrument's trades.
 * Contract: doc/rendimenti-review/fix-movimenti.md § 3. Movimenti's figures have a verdict of their own
 * beside it (`resolveFiguresState`).
 *
 * Pure: React Query's flags come in, a verdict comes out.
 */

import type { FetchStatus } from '@tanstack/react-query';

/** The three flags of a React Query result the verdict needs. */
export interface ReadStatus {
  isSuccess: boolean;
  isError: boolean;
  fetchStatus: FetchStatus;
}

export type LedgerReadState = 'loading' | 'unreadable' | 'ready';

export interface LedgerViewState {
  read: LedgerReadState;
  /** Trade actions (register, edit, delete, submit) are allowed. */
  canWrite: boolean;
  /** The rows read are none. Whether the window may SAY so is `resolveEmptyLedger`. */
  isEmpty: boolean;
}

function resolveRead(assets: ReadStatus, ledger: ReadStatus, isInstrumentHeld: boolean): LedgerReadState {
  // A ledger read that has already failed is said at once, with its «Riprova»: it does not wait
  // for the assets read, which may stay paused as long as the reader is offline. (A failed assets
  // read is the page's own error, decision D1.)
  if (ledger.isError && ledger.fetchStatus === 'idle') return 'unreadable';
  // Then a read in flight or paused (offline) comes first, cached data or not: the figures join both
  // reads, and after a trade either one alone is still the old world. Matching quantities would
  // not prove the pair current (a price edit moves no quantity).
  if (assets.fetchStatus !== 'idle' || ledger.fetchStatus !== 'idle') return 'loading';
  if (assets.isError || ledger.isError) return 'unreadable';
  // Idle is not enough: a disabled query is idle and has read nothing.
  if (!assets.isSuccess || !ledger.isSuccess) return 'loading';
  // A read that no longer holds the instrument authorizes nothing: the caller drops its selection on
  // its next render, and until then the window has only the caller's old copy to compute with.
  return isInstrumentHeld ? 'ready' : 'loading';
}

export function resolveLedgerViewState(input: {
  assets: ReadStatus;
  ledger: ReadStatus;
  /** The assets read holds the instrument this window is about (`resolveLiveInstrument`). */
  isInstrumentHeld: boolean;
  /** Trade writes of this account still in flight, whichever dialog started them. */
  pendingWrites: number;
  tradeCount: number;
}): LedgerViewState {
  const read = resolveRead(input.assets, input.ledger, input.isInstrumentHeld);
  return {
    read,
    canWrite: read === 'ready' && input.pendingWrites === 0,
    isEmpty: read === 'ready' && input.tradeCount === 0,
  };
}

export type FiguresState = 'hidden' | 'failed' | 'current';

/**
 * The second verdict of Movimenti (REN5, doc/rendimenti-review/ren5.md § 3): total and XIRR stand on a read of their
 * own, made after the ledger's. It never touches the rows or the trade actions, which `resolveLedgerViewState`
 * decides alone.
 *
 *  - `hidden`: the read is on its way (or paused), and the three figures wait together;
 *  - `failed`: «P&L realizzato» shows, the line under it offers «Riprova»;
 *  - `current`: the three together.
 */
export function resolveFiguresState(input: {
  ledgerRead: LedgerReadState;
  figures: ReadStatus;
  /** The read brought other trades than the rows on screen. */
  isMismatched: boolean;
  /** The one reread of the rows a mismatch is worth has already landed. */
  isRereadSpent: boolean;
}): FiguresState {
  const { ledgerRead, figures } = input;
  if (ledgerRead !== 'ready' || figures.fetchStatus !== 'idle') return 'hidden';
  if (figures.isError) return 'failed';
  if (!figures.isSuccess) return 'hidden';
  if (input.isMismatched) return input.isRereadSpent ? 'failed' : 'hidden';
  return 'current';
}

/**
 * May Movimenti say «Nessuna operazione registrata» of a ledger read as empty (`isEmpty`)? An empty ledger can be a cached one, read before another device
 * registered the first purchase, so the claim waits for the figures' read, which comes from the server (REN5 review, B3).
 *
 *  - `checking` / `unverified`: the server has not answered yet / did not answer, or still disagrees after the reread;
 *  - `confirmed`: the server holds no trade either.
 */
export function resolveEmptyLedger(figures: FiguresState): 'checking' | 'unverified' | 'confirmed' {
  if (figures === 'hidden') return 'checking';
  return figures === 'failed' ? 'unverified' : 'confirmed';
}

/** Two reads of one ledger hold the same trades, in the same version of each. */
export function isSameLedger(a: readonly TradeVersion[], b: readonly TradeVersion[]): boolean {
  const versions = new Map(a.map((trade) => [trade.id, trade.updatedAt.getTime()]));
  return a.length === b.length && b.every((trade) => versions.get(trade.id) === trade.updatedAt.getTime());
}

type TradeVersion = { id: string; updatedAt: Date };

/**
 * «Vendi tutto» is an intent, but the form keeps a number. When the position changes under an open
 * editor, that number is no longer «everything», and saving it would be a partial sale nobody
 * asked for. `sellAllQuantity` is what the shortcut wrote, null once the reader types their own.
 */
export function isSellAllOutdated(input: {
  type: string;
  sellAllQuantity: number | null;
  heldQuantity: number;
}): boolean {
  const { type, sellAllQuantity, heldQuantity } = input;
  return type === 'sell' && sellAllQuantity !== null && Math.abs(heldQuantity - sellAllQuantity) > 1e-9;
}

/**
 * The instrument a ledger window computes with: the one in the SAME assets read its verdict judges.
 * The caller's copy only names it: the page renders on its own schedule, so for a frame its copy can
 * still be the old holding while both of the window's reads are already new. When the read does not
 * hold it (`isHeld` false), the copy stands in for the window's labels only: no figure or action.
 */
export function resolveLiveInstrument<T extends { id: string }>(read: readonly T[] | undefined, named: T): { asset: T; isHeld: boolean } {
  const live = read?.find((asset) => asset.id === named.id);
  return { asset: live ?? named, isHeld: live !== undefined };
}

/** A dialog keeps WHICH instrument it is about, never a copy of it. */
export interface InstrumentSelection {
  ownerId: string;
  assetId: string;
}

/**
 * The live instrument behind a selection. `isGone` says the selection must be dropped: the active
 * account changed, or a successful read no longer holds the instrument. A zero quantity is a
 * position like any other, not a disappearance.
 */
export function resolveSelectedInstrument<T>(input: {
  selection: InstrumentSelection | null;
  ownerId: string | undefined;
  assetsById: ReadonlyMap<string, T>;
  assetsRead: boolean;
}): { asset: T | null; isGone: boolean } {
  const { selection, ownerId, assetsById, assetsRead } = input;
  if (!selection) return { asset: null, isGone: false };
  if (selection.ownerId !== ownerId) return { asset: null, isGone: true };
  const asset = assetsById.get(selection.assetId) ?? null;
  return { asset, isGone: asset === null && assetsRead };
}
