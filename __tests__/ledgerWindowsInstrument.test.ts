/**
 * The two ledger windows compute with the instrument of the SAME assets read their verdict judges
 * (components/assets/AssetMovementsDialog.tsx, TransactionDialog.tsx; FIX Movimenti, D-REN32).
 *
 * The page hands each window the instrument as of ITS last render. React Query notifies page and
 * window separately, so for a frame the window's reads can both be new while that copy is still the
 * old holding: the new ledger painted against the old quantity (−350,00 € instead of +250,00 €).
 * The browser spec saw it only now and then; here the two are simply made to differ.
 *
 * Seen red on 2026-12-22 with the windows computing from the prop. Rendered to a string with
 * react-dom/server, the reads pre-seeded in the query cache.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
vi.mock('@/contexts/ActiveAccountContext', () => ({ useActiveAccount: () => ({ ownerId: 'owner' }) }));
vi.mock('@/lib/hooks/useDemoMode', () => ({ useDemoMode: () => false }));
// The modal is a portal, which renders nothing on a server: its body is what is read here.
vi.mock('@/components/ui/responsive-modal', () => ({
  ResponsiveModal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}));

import { AssetMovementsDialog } from '@/components/assets/AssetMovementsDialog';
import { TransactionDialog } from '@/components/assets/TransactionDialog';
import { queryKeys } from '@/lib/query/queryKeys';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';

const instrument = (quantity: number, averageCost: number): Asset =>
  ({
    id: 'a1', userId: 'owner', name: 'Pangolino ETF', ticker: 'PANGOLINO', type: 'etf', assetClass: 'equity', currency: 'EUR',
    quantity, averageCost, averageCostEur: averageCost, currentPrice: 120, currentPriceEur: 120,
    lastPriceUpdate: new Date('2026-12-22T00:00:00Z'), createdAt: new Date('2026-10-01T00:00:00Z'), updatedAt: new Date('2026-10-01T00:00:00Z'),
  }) as Asset;

const buy = (id: string, date: string, quantity: number, price: number): AssetTransaction =>
  ({
    id, userId: 'owner', assetId: 'a1', type: 'buy', date: new Date(date), quantity, pricePerUnit: price, priceEur: price,
    createdAt: new Date(date), updatedAt: new Date(date),
  }) as AssetTransaction;

/** A window whose two reads have both landed with `asset` and `trades`, opened on the caller's `copy`. */
function render(Window: typeof AssetMovementsDialog | typeof TransactionDialog, copy: Asset, asset: Asset, trades: AssetTransaction[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(queryKeys.assets.all('owner'), [asset]);
  client.setQueryData(queryKeys.assetTransactions.byAsset('owner', 'a1'), trades);
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(Window, { open: true, onClose: () => {}, asset: copy }))
  ).replace(/\s/g, ' ');
}

beforeAll(() => vi.useFakeTimers({ now: new Date('2026-12-22T00:00:00Z'), toFake: ['Date'] }));
afterAll(() => vi.useRealTimers());

describe('a ledger window opened on a copy that is a render behind', () => {
  it('should value the new ledger with the new holding in Movimenti', () => {
    // 10 × 100 + 5 × 110 = 1550 paid, 15 × 120 = 1800 held: +250,00 €, +16,13%.
    const html = render(AssetMovementsDialog, instrument(10, 100), instrument(15, 1550 / 15), [
      buy('t1', '2026-10-01T00:00:00Z', 10, 100),
      buy('t2', '2026-11-02T00:00:00Z', 5, 110),
    ]);
    expect(html).toContain('+250,00');
    expect(html).toContain('+16,13%');
    expect(html).not.toContain('350,00');
  });

  it('should decide the opening position of an empty ledger from the holding just read, in the editor', () => {
    // 10 units held and no trade: the first one must carry the opening; the copy still says none.
    expect(render(TransactionDialog, instrument(0, 100), instrument(10, 100), [])).toContain('trade-opening');
    expect(render(TransactionDialog, instrument(10, 100), instrument(0, 100), [])).not.toContain('trade-opening');
  });
});
