/**
 * What Movimenti's total and XIRR stand on (REN5, doc/rendimenti-review/ren5.md § 3): the instrument, its trades and
 * its payments, read TOGETHER and from the SERVER.
 *
 * Not the shared queries. They keep an answer fresh for five minutes and reuse a request that is still pending, and
 * `getDocs` succeeds with the documents on disk when the server is unreachable: after a trade that changed a payment
 * each of these paints the old amount beside the new ledger. Here no server means a failure, which the window
 * says with its «Riprova».
 *
 * Equality filters only, so no composite index; `userId` is the constraint the rules require.
 */

import { collection, doc, getDocFromServer, getDocsFromServer, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { docToAssetTransaction } from '@/lib/services/assetTransactionService';
import { dividendReceiptsFromDocs } from '@/lib/services/dividendReceiptsService';
import type { InstrumentPrice } from '@/lib/utils/instrumentReturn';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import { ASSET_TRANSACTIONS_COLLECTION, type AssetTransaction } from '@/types/assetTransactions';

export interface InstrumentRecords {
  price: InstrumentPrice;
  transactions: AssetTransaction[];
  receipts: DividendReceipt[];
}

export async function readInstrumentRecords(ownerId: string, assetId: string): Promise<InstrumentRecords> {
  const ofInstrument = (name: string) =>
    query(collection(db, name), where('userId', '==', ownerId), where('assetId', '==', assetId));
  const [asset, trades, dividends] = await Promise.all([
    getDocFromServer(doc(db, 'assets', assetId)),
    getDocsFromServer(ofInstrument(ASSET_TRANSACTIONS_COLLECTION)),
    getDocsFromServer(ofInstrument('dividends')),
  ]);
  const data = asset.data();
  if (!data) throw new Error('The instrument no longer exists');

  return {
    price: { currency: data.currency, currentPrice: data.currentPrice, currentPriceEur: data.currentPriceEur },
    transactions: trades.docs.map((trade) => docToAssetTransaction(trade.id, trade.data())),
    receipts: dividendReceiptsFromDocs(dividends.docs),
  };
}
