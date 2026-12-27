import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { parseStoredDepositRates, type StoredDepositRates } from '@/lib/utils/depositRate';

/**
 * `ecb-rate-cache/deposit-facility` as the daily cron wrote it; null when it does not exist. A failed read THROWS:
 * unlike the market anchors there is no frozen value to fall back on, and REN19 must tell `unread` from `no-data`
 * (doc/rendimenti-review/ren18.md § 6).
 */
export async function getStoredDepositRates(): Promise<StoredDepositRates | null> {
  const snap = await getDoc(doc(db, 'ecb-rate-cache', 'deposit-facility'));
  return snap.exists() ? parseStoredDepositRates(snap.data()) : null;
}
