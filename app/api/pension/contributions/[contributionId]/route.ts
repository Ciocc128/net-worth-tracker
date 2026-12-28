import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import {
  deletePensionContribution,
  getPensionContributionOwner,
  PensionContributionError,
} from '@/lib/server/pensionContributionUseCase';
import { getPensionErrorResponse } from '../errorResponse';

/**
 * DELETE /api/pension/contributions/[contributionId]
 *
 * Delete a contribution and give back what it moved, in one transaction. The account is the stored contribution's.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ contributionId: string }> }
) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { contributionId } = await params;

    const ownerId = await getPensionContributionOwner(contributionId);
    if (!ownerId) throw new PensionContributionError(404, 'Il versamento è già stato eliminato.');
    await assertCanAccessAccount(decodedToken, ownerId);

    await deletePensionContribution(ownerId, contributionId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return getPensionErrorResponse(error, 'DELETE /api/pension/contributions/[contributionId]');
  }
}
