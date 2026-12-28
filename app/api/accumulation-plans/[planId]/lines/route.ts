import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { parseOr400, planLineActionSchema } from '@/lib/server/validation';
import { confirmPlanTrades, unlinkPlanTrades } from '@/lib/server/accumulationPlanLines';
import { getTradeErrorResponse } from '@/app/api/asset-transactions/errorResponse';

/**
 * POST /api/accumulation-plans/[planId]/lines
 *
 * Link ledger trades to a line of an accumulation plan (`action: 'confirm'`) or take them off it (`'unlink'`).
 * Body: { userId, action, target, expectedRevision, calendar?, trades? }. The plan and the trades change
 * together or not at all: a trade or a plan that is no longer the one on screen answers 409.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ planId: string }> }) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { planId } = await params;

    const body = (await request.json().catch(() => ({}))) as { userId?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);

    const parsed = parseOr400(planLineActionSchema, body);
    if (!parsed.ok) return parsed.response;

    const { target, expectedRevision, calendar } = parsed.data;
    const link = { planId, target, expectedRevision, calendar };
    if (parsed.data.action === 'confirm') await confirmPlanTrades(ownerId as string, link, parsed.data.trades);
    else await unlinkPlanTrades(ownerId as string, link);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return getTradeErrorResponse(error, 'POST /api/accumulation-plans/[planId]/lines');
  }
}
