import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, getApiAuthErrorResponse, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { readExpenseFingerprint, readPerformanceExpenses } from '@/lib/server/performanceExpenses';
import { parseOr400, performanceExpensesSchema } from '@/lib/server/validation';
import { toPerformanceExpenseWire, type PerformanceExpensesAnswer } from '@/lib/utils/performanceExpenses';

/**
 * POST /api/performance/expenses (doc/rendimenti-review/ren12a.md § 2)
 *
 * The expenses as Rendimenti reads them, and the fingerprint its cache key carries. A route and not
 * a client read because the two must come from ONE instant, and only the Admin SDK can run the
 * queries and the counts of a read-only transaction. It writes nothing.
 *
 * Body: `{ ownerId, mode, from?, dividendCategoryId? }`.
 *   - `fingerprint` → `{ fingerprint }`: what the page asks at every opening;
 *   - `flows` → `{ fingerprint, rows }`: on a cache miss, for a custom range and for the PDF.
 *
 * `fingerprint: null` means «unverified»: the rows are right, but nothing computed from them may be
 * cached. The caller that gets no answer at all reads the rows itself (`readPerformanceFlows`).
 */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const parsed = parseOr400(performanceExpensesSchema, await request.json().catch(() => null));
    if (!parsed.ok) return parsed.response;
    const { ownerId, mode, from, dividendCategoryId } = parsed.data;
    await assertCanAccessAccount(decodedToken, ownerId);

    if (mode === 'fingerprint') {
      const answer: PerformanceExpensesAnswer = { fingerprint: await readExpenseFingerprint(ownerId) };
      return NextResponse.json(answer);
    }
    const { fingerprint, rows } = await readPerformanceExpenses(ownerId, { from, dividendCategoryId });
    const answer: PerformanceExpensesAnswer = { fingerprint, rows: rows.map(toPerformanceExpenseWire) };
    return NextResponse.json(answer);
  } catch (error) {
    const authErrorResponse = getApiAuthErrorResponse(error);
    if (authErrorResponse) return authErrorResponse;
    console.error('Failed to read the performance expenses', { operation: 'POST /api/performance/expenses', error });
    return NextResponse.json({ error: 'Failed to read the performance expenses' }, { status: 500 });
  }
}
