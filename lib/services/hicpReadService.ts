import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import type { HicpItaly } from '@/lib/payslips/summary/history';

/**
 * `ecb-rate-cache/hicp-italy` (doc/buste-paga/README.md § 5, D-BP27): the annual average HICP inflation of Italy, year → percent,
 * written by the evening cron with the Admin SDK (the collection's rule is read-only for the client). The page reads Firestore
 * and nothing else (RNF-02). Null when the document does not exist yet: the RAL tile then says the year's inflation is not
 * published, it never invents a figure.
 */
export async function getHicpItaly(): Promise<HicpItaly | null> {
  try {
    const snap = await getDoc(doc(db, 'ecb-rate-cache', 'hicp-italy'));
    return snap.exists() ? (snap.data() as HicpItaly) : null;
  } catch (error) {
    console.warn('[hicp-italy] read failed:', error);
    return null;
  }
}
