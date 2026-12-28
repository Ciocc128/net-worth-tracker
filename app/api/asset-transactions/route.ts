import { NextRequest, NextResponse } from 'next/server';
import {
  assertCanAccessAccount,
  requireFirebaseAuth,
} from '@/lib/server/apiAuth';
import { assetTransactionDataSchema, parseOr400, planLinkSchema } from '@/lib/server/validation';
import { createAssetTransaction } from '@/lib/server/assetTransactionUseCase';
import { getTradeErrorResponse } from './errorResponse';

/**
 * POST /api/asset-transactions
 *
 * Create one trade in the asset ledger. Body: { userId, transaction: AssetTransactionFormData, withOpening?: true }.
 * `withOpening` also registers the asset's already-tracked quantity as its opening position, when
 * the asset has no trade yet (the first-trade guard's remedy). `planLink` closes a line of the accumulation
 * plan in the same transaction: if the plan refuses, no trade is registered (doc/accumulo-semplice § 5.4).
 * Writes are Admin-API-only because a trade must atomically rewrite the asset's derived fields from
 * a full replay of its trades.
 */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);

    // Empty/invalid JSON must not throw before the auth+validation checks run.
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; transaction?: unknown; withOpening?: unknown; planLink?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;

    // Delegation-aware: a shared-account member can register trades for the owner.
    await assertCanAccessAccount(decodedToken, ownerId);

    const parsed = parseOr400(assetTransactionDataSchema, body.transaction);
    if (!parsed.ok) return parsed.response;

    const planLink = body.planLink === undefined ? undefined : parseOr400(planLinkSchema, body.planLink);
    if (planLink && !planLink.ok) return planLink.response;

    const result = await createAssetTransaction(ownerId as string, parsed.data, {
      withOpening: body.withOpening === true,
      planLink: planLink?.data,
    });
    return NextResponse.json(result);
  } catch (error) {
    return getTradeErrorResponse(error, 'POST /api/asset-transactions');
  }
}
