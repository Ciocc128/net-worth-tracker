import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, getApiAuthErrorResponse, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { readPerformanceExpenses, readPerformanceReading } from '@/lib/server/performanceExpenses';
import { parseOr400, performanceExpensesSchema } from '@/lib/server/validation';
import { PERFORMANCE_WIRE_VERSION, toPerformanceExpenseWire, type PerformanceExpensesAnswer } from '@/lib/utils/performanceExpenses';

/**
 * POST /api/performance/expenses (doc/rendimenti-review/ren12a.md § 2)
 *
 * The expenses as Rendimenti reads them, and the fingerprint its cache key carries. A route and not
 * a client read because the two must come from ONE instant, and only the Admin SDK can run the
 * queries and the counts of a read-only transaction. It writes nothing.
 *
 * Body: `{ ownerId, mode, from?, dividendCategoryId? }`.
 *   - `fingerprint` → `{ fingerprint, capture }`: what the page asks at every opening;
 *   - `flows` → `{ fingerprint, capture, rows }`: on a cache miss, for a custom range and for the PDF.
 *
 * `capture` is the running month as it can be measured: its snapshot with the copy of its movements, or
 * the reason it is left out (doc/rendimenti-review/ren15b.md § 4).
 *
 * `fingerprint: null` means «unverified»: the rows are right, but nothing computed from them may be
 * cached. The caller that gets no answer at all reads the rows itself (`readPerformanceFlows`).
 */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const parsed = parseOr400(performanceExpensesSchema, await request.json().catch(() => null));
    if (!parsed.ok) return parsed.response;
    const { ownerId, mode, from, dividendCategoryId, transferIds } = parsed.data;
    await assertCanAccessAccount(decodedToken, ownerId);

    if (mode === 'fingerprint') {
      const answer: PerformanceExpensesAnswer = await readPerformanceReading(ownerId);
      return NextResponse.json(answer);
    }
    const { fingerprint, capture, rows, transfers } = await readPerformanceExpenses(ownerId, { from, dividendCategoryId, dated: true, transferIds });
    const answer: PerformanceExpensesAnswer = { version: PERFORMANCE_WIRE_VERSION, fingerprint, capture, rows: rows.map(toPerformanceExpenseWire), transfers: transfers?.map(toPerformanceExpenseWire) };
    return NextResponse.json(answer);
  } catch (error) {
    const authErrorResponse = getApiAuthErrorResponse(error);
    if (authErrorResponse) return authErrorResponse;
    console.error('Failed to read the performance expenses', { operation: 'POST /api/performance/expenses', error });
    return NextResponse.json({ error: 'Failed to read the performance expenses' }, { status: 500 });
  }
}
