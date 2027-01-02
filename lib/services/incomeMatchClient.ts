/**
 * The incomes a registry payment may be, read by the browser, and the owner's answer sent to the server
 * (doc/rendimenti-review/ren1.md § 3.3). Nothing is written from here: a dividend is writable by the server only.
 */
import { collection, doc, getDoc, getDocs, query, where, type DocumentSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { expenseFromData } from '@/lib/services/expenseTotalsClient';
import type { IncomeMatchRequest } from '@/lib/server/validation';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import type { Expense } from '@/types/expenses';

/**
 * A linked income outside the category, or null when it no longer exists. The rules answer «denied» for a document that
 * is not there (`resource` is null), and an `in` on the ids fails whole for one of them: each is asked alone, and a
 * refusal means gone. The link only names rows of the same owner, whose registry was just read with the same access.
 */
async function readLinkedIncome(id: string): Promise<Expense | null> {
  try {
    const snap = await getDoc(doc(db, 'expenses', id));
    return expenseOrNull(snap);
  } catch (error) {
    return nullWhenDenied(error);
  }
}

const expenseOrNull = (snap: DocumentSnapshot): Expense | null => {
  const data = snap.data();
  return data ? expenseFromData(snap.id, data) : null;
};

function nullWhenDenied(error: unknown): null {
  if ((error as { code?: string } | null)?.code === 'permission-denied') return null;
  throw error;
}

async function readCategory(ownerId: string, categoryId: string): Promise<Expense[]> {
  const ofCategory = await getDocs(query(collection(db, 'expenses'), where('userId', '==', ownerId), where('categoryId', '==', categoryId)));
  return ofCategory.docs.map((snap) => expenseFromData(snap.id, snap.data()));
}

/**
 * The rows of the dividend category, plus the linked ones that left it. A linked id that comes back in neither is an
 * income that no longer exists. Without a category in the settings the linked ones are read all the same.
 */
export async function getDividendIncomes(ownerId: string, categoryId: string | undefined, linkedIds: string[]): Promise<Expense[]> {
  const rows = categoryId ? await readCategory(ownerId, categoryId) : [];
  const found = new Set(rows.map((row) => row.id));
  const others = await Promise.all(linkedIds.filter((id) => !found.has(id)).map(readLinkedIncome));
  return [...rows, ...others.filter((row) => row !== null)];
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
