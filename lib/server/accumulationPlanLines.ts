import 'server-only';
import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { ACCUMULATION_PLANS_COLLECTION, docToAccumulationPlan } from '@/lib/utils/accumulationPlanDoc';
import { collectLinkedIds } from '@/lib/utils/accumulationPlanMatching';
import {
  PlanWriteRefusal,
  TRADE_CHANGED_MESSAGE,
  applyLineWrite,
  assertTradeAsShown,
  assertTradeFitsLine,
  executedByTrades,
  lineWriteFields,
  linkedTradeIds,
  readSourceCash,
  samePlanRef,
  type PlanLineWrite,
  type ShownTrade,
} from '@/lib/utils/accumulationPlanWrites';
import { docToAssetTransaction } from '@/lib/server/assetTransactionUseCase';
import { ASSET_TRANSACTIONS_COLLECTION, type AssetTransaction } from '@/types/assetTransactions';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { Asset } from '@/types/assets';

/**
 * The plan's side of a ledger trade (doc/accumulo-semplice/README.md § 5.4): «Registra» closes the line in the
 * trade's own transaction (`commitTradeMutation`), «Conferma» and «Scollega» have a transaction of their own.
 * On the server because `assetTransactions` cannot be written from the client.
 */

export type PlanLink = PlanLineWrite & { planId: string };

interface PlanForLineWrite {
  ref: DocumentReference;
  plan: AccumulationPlan;
  sourceCashEur: number;
}

/** The plan and the balance of its source accounts, as the transaction sees them. Reads only. */
export async function readPlanForLineWrite(tx: Transaction, ownerId: string, link: PlanLink): Promise<PlanForLineWrite> {
  const ref = adminDb.collection(ACCUMULATION_PLANS_COLLECTION).doc(link.planId);
  const snap = await tx.get(ref);
  const data = snap.data();
  if (!snap.exists || data?.userId !== ownerId) throw new PlanWriteRefusal();
  const plan = docToAccumulationPlan(snap.id, data);
  const accounts: Asset[] = [];
  if (link.calendar) {
    for (const id of plan.liquidity.sourceCashAssetIds) {
      const account = await tx.get(adminDb.collection('assets').doc(id));
      if (account.exists) accounts.push({ ...(account.data() as Asset), id });
    }
  }
  return { ref, plan, sourceCashEur: readSourceCash(plan, accounts) };
}

/** The plan with the line executed by `trades`; throws `PlanWriteRefusal` when it is not that line's to close. */
export function closeLineWithTrades({ plan, sourceCashEur }: PlanForLineWrite, link: PlanLink, trades: AssetTransaction[]): AccumulationPlan {
  const updated = applyLineWrite(plan, link, executedByTrades(trades, link.target), { sourceCashEur, now: new Date() });
  for (const trade of trades) assertTradeFitsLine(updated, link.target, trade);
  return updated;
}

const tradeRef = (id: string) => adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(id);

/**
 * «Conferma»: every trade is re-read and must still be the one shown, and nobody else's; the line takes the
 * quantities just READ. One failed check refuses the whole confirmation.
 */
export async function confirmPlanTrades(ownerId: string, link: PlanLink, shown: ShownTrade[]): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const target = await readPlanForLineWrite(tx, ownerId, link);
    const trades: AssetTransaction[] = [];
    for (const item of shown) {
      const snap = await tx.get(tradeRef(item.id));
      const trade = snap.exists && snap.data()?.userId === ownerId ? docToAssetTransaction(snap.id, snap.data()!) : undefined;
      assertTradeAsShown(trade, item);
      if (trade.planRef && !samePlanRef(trade.planRef, link.planId, link.target)) throw new PlanWriteRefusal(TRADE_CHANGED_MESSAGE);
      trades.push(trade);
    }
    // A plan confirmed before `planRef` existed holds its trades only in its own lines.
    const plans = await tx.get(adminDb.collection(ACCUMULATION_PLANS_COLLECTION).where('userId', '==', ownerId));
    const taken = new Set(plans.docs.flatMap((doc) => [...collectLinkedIds(docToAccumulationPlan(doc.id, doc.data()))]));
    if (trades.some((trade) => taken.has(trade.id))) throw new PlanWriteRefusal(TRADE_CHANGED_MESSAGE);

    const updated = closeLineWithTrades(target, link, trades);
    for (const trade of trades) tx.update(tradeRef(trade.id), { planRef: { ...link.target, planId: link.planId } });
    tx.update(target.ref, removeUndefinedDeep(lineWriteFields(updated)));
  });
}

/** «Scollega»: the line is to do again and its trades, which stay in the ledger, name no line. */
export async function unlinkPlanTrades(ownerId: string, link: PlanLink): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const target = await readPlanForLineWrite(tx, ownerId, link);
    const linked: DocumentReference[] = [];
    for (const id of linkedTradeIds(target.plan, link.target)) {
      const snap = await tx.get(tradeRef(id));
      const trade = snap.exists ? docToAssetTransaction(snap.id, snap.data()!) : undefined;
      if (trade?.userId === ownerId && samePlanRef(trade.planRef, link.planId, link.target)) linked.push(tradeRef(id));
    }
    const updated = applyLineWrite(target.plan, link, { status: 'planned' }, { sourceCashEur: target.sourceCashEur, now: new Date() });
    for (const ref of linked) tx.update(ref, { planRef: FieldValue.delete() });
    tx.update(target.ref, removeUndefinedDeep(lineWriteFields(updated)));
  });
}
