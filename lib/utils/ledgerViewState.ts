/**
 * What the two ledger windows (Movimenti and the trade editor) may show and do, from the state of
 * the two reads they stand on: the owner's assets and the instrument's trades.
 * Contract: doc/rendimenti-review/fix-movimenti.md § 3.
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
  /** «Nessuna operazione» is a claim only a successful read can make. */
  isEmpty: boolean;
}

function resolveRead(assets: ReadStatus, ledger: ReadStatus): LedgerReadState {
  // A read in flight or paused (offline) comes first, cached data or not: the figures join both
  // reads, and after a trade either one alone is still the old world. Matching quantities would
  // not prove the pair current (a price edit moves no quantity).
  if (assets.fetchStatus !== 'idle' || ledger.fetchStatus !== 'idle') return 'loading';
  if (assets.isError || ledger.isError) return 'unreadable';
  // Idle is not enough: a disabled query is idle and has read nothing.
  if (!assets.isSuccess || !ledger.isSuccess) return 'loading';
  return 'ready';
}

export function resolveLedgerViewState(input: {
  assets: ReadStatus;
  ledger: ReadStatus;
  /** Trade writes of this account still in flight, whichever dialog started them. */
  pendingWrites: number;
  tradeCount: number;
}): LedgerViewState {
  const read = resolveRead(input.assets, input.ledger);
  return {
    read,
    canWrite: read === 'ready' && input.pendingWrites === 0,
    isEmpty: read === 'ready' && input.tradeCount === 0,
  };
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
