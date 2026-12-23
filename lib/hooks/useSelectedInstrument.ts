'use client';

/**
 * The instrument a dialog is about, held by ID and resolved against the live assets on every
 * render, so a refetch after a trade reaches the open dialog (doc/rendimenti-review/fix-movimenti.md).
 */

import { useState } from 'react';
import { resolveSelectedInstrument, type InstrumentSelection } from '@/lib/utils/ledgerViewState';
import type { Asset } from '@/types/assets';

export function useSelectedInstrument(
  ownerId: string | undefined,
  assetsById: ReadonlyMap<string, Asset>,
  assetsRead: boolean
) {
  const [selection, setSelection] = useState<InstrumentSelection | null>(null);
  const { asset, isGone } = resolveSelectedInstrument({ selection, ownerId, assetsById, assetsRead });
  // Dropped during render (React's «adjusting state when a prop changes»): a kept selection would
  // reopen the dialog by itself if the account or the instrument came back.
  if (isGone) setSelection(null);

  const select = (next: Asset) => {
    if (ownerId) setSelection({ ownerId, assetId: next.id });
  };
  const clear = () => setSelection(null);

  return { asset, select, clear };
}
