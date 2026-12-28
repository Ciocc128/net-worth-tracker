import { NextResponse } from 'next/server';
import { getApiAuthErrorResponse } from '@/lib/server/apiAuth';
import { PensionContributionError } from '@/lib/server/pensionContributionUseCase';

/** The HTTP answer of a failed contribution write. `userMessage` marks a sentence written for the reader. */
export function getPensionErrorResponse(error: unknown, operation: string): NextResponse {
  const authResponse = getApiAuthErrorResponse(error);
  if (authResponse) return authResponse;

  if (error instanceof PensionContributionError) {
    return NextResponse.json({ error: error.userMessage, userMessage: error.userMessage }, { status: error.status });
  }

  console.error(`[${operation}] Unexpected error:`, error);
  return NextResponse.json({ error: 'Failed to save the pension contribution' }, { status: 500 });
}
