'use client';

/**
 * The records behind Movimenti's total and XIRR, and whether they may be painted (REN5,
 * doc/rendimenti-review/ren5.md § 3). One read per opening of the window, per read of its ledger and per Italian day;
 * the verdict is `resolveFiguresState`.
 */

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { useItalyToday } from '@/lib/hooks/useItalyToday';
import { readInstrumentRecords, type InstrumentRecords } from '@/lib/services/instrumentFiguresService';
import { isSameLedger, resolveFiguresState, type FiguresState, type LedgerReadState } from '@/lib/utils/ledgerViewState';
import type { AssetTransaction } from '@/types/assetTransactions';

let lastId = 0;
/** Unique in this document, across windows too: a key is never met twice. */
const nextId = () => (lastId += 1);

export interface InstrumentFigures {
  state: FiguresState;
  /** Only with state `current`. */
  records: InstrumentRecords | null;
  todayIso: string;
  retry: () => void;
}

export function useInstrumentFigures(input: {
  open: boolean;
  ownerId: string | undefined;
  assetId: string;
  /** The rows on screen, and the verdict on their read. */
  rows: AssetTransaction[];
  ledgerRead: LedgerReadState;
  /** `dataUpdatedAt` of that read. */
  ledgerUpdatedAt: number;
}): InstrumentFigures {
  const { open, assetId, rows, ledgerRead } = input;
  const ownerId = input.ownerId ?? '';
  const queryClient = useQueryClient();
  const todayIso = useItalyToday();

  // A new reading at every opening and every time the ledger's verdict comes back to `ready`, beside the ledger's own
  // time: two reads can share a millisecond (and a test's clock never moves).
  const isReady = ledgerRead === 'ready';
  const [session, setSession] = useState(() => ({ open, isReady, opening: nextId(), reading: nextId() }));
  if (session.open !== open || session.isReady !== isReady) {
    setSession({ open, isReady, opening: session.open === open ? session.opening : nextId(), reading: nextId() });
  }
  const reading = `${session.reading}:${input.ledgerUpdatedAt}`;

  const query = useQuery({
    queryKey: queryKeys.instrumentFigures.reading(ownerId, assetId, reading, todayIso),
    queryFn: () => readInstrumentRecords(ownerId, assetId),
    enabled: open && ownerId !== '' && isReady && rows.length > 0,
    // A new reading is a new key, so an answer is never read again in place, nor kept.
    staleTime: Infinity,
    gcTime: 0,
  });

  // The server holds other trades than the rows on screen: those are old, and are reread ONCE per opening.
  const [reread, setReread] = useState<{ opening: number; reading: string } | null>(null);
  const isMismatched = query.data !== undefined && !isSameLedger(query.data.transactions, rows);
  const hasReread = reread?.opening === session.opening;
  if (isReady && isMismatched && !hasReread) setReread({ opening: session.opening, reading });
  const isRereadSpent = hasReread && reread.reading !== reading;
  useEffect(() => {
    if (!reread) return;
    queryClient.invalidateQueries({ queryKey: queryKeys.assetTransactions.all(ownerId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
  }, [reread, ownerId, queryClient]);

  const state = resolveFiguresState({ ledgerRead, figures: query, isMismatched, isRereadSpent });
  return {
    state,
    records: state === 'current' ? (query.data ?? null) : null,
    todayIso,
    retry: () => {
      if (isMismatched) setReread({ opening: session.opening, reading });
      else void query.refetch();
    },
  };
}
