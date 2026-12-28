import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { recordPensionContribution } from '@/lib/server/pensionContributionUseCase';
import { parseOr400, pensionContributionSchema } from '@/lib/server/validation';
import { getPensionErrorResponse } from './errorResponse';

/**
 * POST /api/pension/contributions
 *
 * Record a contribution to a pension fund and move its money, in one transaction (doc/rendimenti-review/ren15b.md § 3.4).
 * Body: { userId, contribution: PensionContributionInput }. Owner or delegate.
 */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; contribution?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);

    const parsed = parseOr400(pensionContributionSchema, body.contribution);
    if (!parsed.ok) return parsed.response;

    const contributionId = await recordPensionContribution(ownerId as string, parsed.data);
    return NextResponse.json({ contributionId });
  } catch (error) {
    return getPensionErrorResponse(error, 'POST /api/pension/contributions');
  }
}
