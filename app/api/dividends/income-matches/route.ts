import { NextRequest, NextResponse } from 'next/server';
import { getApiAuthErrorResponse, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { IncomeMatchError, saveIncomeMatch } from '@/lib/server/incomeMatches';
import { incomeMatchRequestSchema, parseOr400 } from '@/lib/server/validation';

/**
 * POST /api/dividends/income-matches
 *
 * The owner's answer on a payment of the registry and an income typed by hand: the same money, two payments, or one of
 * the two taken back (doc/rendimenti-review/ren1.md § 3.3). Body: `incomeMatchRequestSchema`.
 *
 * OWNER ONLY, unlike the other dividend routes: a member with access to the account gets 403. The answer decides what is
 * credited and how the owner's returns are measured.
 *
 * Response: { success: true } · 400 malformed · 403 not the owner · 409 with `userMessage` when the documents changed
 */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const parsed = parseOr400(incomeMatchRequestSchema, await request.json().catch(() => null));
    if (!parsed.ok) return parsed.response;
    if (parsed.data.userId !== decodedToken.uid) {
      return NextResponse.json({ error: 'Only the owner can answer' }, { status: 403 });
    }

    await saveIncomeMatch(parsed.data);
    return NextResponse.json({ success: true });
  } catch (error) {
    const authErrorResponse = getApiAuthErrorResponse(error);
    if (authErrorResponse) return authErrorResponse;
    if (error instanceof IncomeMatchError) {
      return NextResponse.json({ error: error.userMessage, userMessage: error.userMessage }, { status: error.status });
    }
    console.error('Error in income-matches API:', error);
    return NextResponse.json({ error: 'Failed to save the answer' }, { status: 500 });
  }
}
