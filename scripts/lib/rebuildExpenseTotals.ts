/**
 * The seeds' last step (doc/totali-mensili/README.md § 7.3): rebuild the monthly expense totals of
 * the accounts they wrote, so the E2E specs run on the totals path as production does. Same code as
 * the app (`rebuildAllExpenseTotalsIn`), on the seed's own Firestore.
 *
 * It stamps `lastVerifiedAt` as the nightly check does (every month has just been rebuilt from its
 * rows): without it Rendimenti's fingerprint is «unverified» and the page never writes its cache
 * (doc/rendimenti-review/ren12a.md § 2).
 */
import type { Firestore } from 'firebase-admin/firestore';
import { rebuildAllExpenseTotalsIn } from '../../lib/server/expenseTotalsRebuildAll';
import { EXPENSE_TOTALS_META_COLLECTION } from '../../types/expenseTotals';

export async function rebuildExpenseTotalsFor(db: Firestore, uids: string[]): Promise<void> {
  for (const uid of uids) {
    const startedAt = new Date();
    const result = await rebuildAllExpenseTotalsIn(db, uid, startedAt);
    await db.collection(EXPENSE_TOTALS_META_COLLECTION).doc(uid).set({ userId: uid, lastVerifiedAt: startedAt });
    console.log(`  expense totals for ${uid}: ${result.rowsRead} rows → years ${result.years.join(', ') || '—'}`);
  }
}
