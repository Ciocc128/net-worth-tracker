/**
 * The incomes a registry payment may be, read by the browser, and the owner's answer sent to the server
 * (doc/rendimenti-review/ren1.md § 3.3). Nothing is written from here: a dividend is writable by the server only.
 */
import { collection, documentId, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { expenseFromData } from '@/lib/services/expenseTotalsClient';
import type { IncomeMatchRequest } from '@/lib/server/validation';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import type { Expense } from '@/types/expenses';

/** The most values Firestore takes in one `in`. */
const IN_LIMIT = 30;

/**
 * The rows of the dividend category, plus the linked ones that left it. A linked id that comes back in neither is an
 * income that no longer exists.
 */
export async function getDividendIncomes(ownerId: string, categoryId: string, linkedIds: string[]): Promise<Expense[]> {
  const mine = where('userId', '==', ownerId);
  const rows = collection(db, 'expenses');
  const ofCategory = await getDocs(query(rows, mine, where('categoryId', '==', categoryId)));
  const found = new Map(ofCategory.docs.map((doc) => [doc.id, expenseFromData(doc.id, doc.data())]));
  const missing = linkedIds.filter((id) => !found.has(id));
  const chunks = Array.from({ length: Math.ceil(missing.length / IN_LIMIT) }, (_, i) => missing.slice(i * IN_LIMIT, (i + 1) * IN_LIMIT));
  for (const snapshot of await Promise.all(chunks.map((ids) => getDocs(query(rows, mine, where(documentId(), 'in', ids)))))) {
    for (const doc of snapshot.docs) found.set(doc.id, expenseFromData(doc.id, doc.data()));
  }
  return [...found.values()];
}

/** @throws a user-facing error with the route's Italian sentence when the documents no longer allow the answer */
export async function sendIncomeMatch(request: IncomeMatchRequest): Promise<void> {
  const response = await authenticatedFetch('/api/dividends/income-matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { userMessage?: string; error?: string };
  throw body.userMessage ? userFacingError(body.userMessage) : new Error(body.error ?? 'Income match not saved');
}
