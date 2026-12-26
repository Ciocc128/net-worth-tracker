/**
 * `authenticatedFetch` answered by the REAL `POST /api/performance/expenses`, in process: the client reader,
 * the wire and the server run together, without a Next server. The test file mocks `@/lib/server/apiAuth`
 * (the authorization is the route table's: `routeAuthorization.table.ts`) and
 * `@/lib/utils/authFetch` with this.
 */

import { NextRequest } from 'next/server';

export async function answerPerformanceExpenses(url: string, init?: { body?: unknown }): Promise<Response> {
  if (url !== '/api/performance/expenses') throw new Error(`Unexpected call: ${url}`);
  const { POST } = await import('@/app/api/performance/expenses/route');
  return POST(new NextRequest(`http://localhost${url}`, { method: 'POST', body: String(init?.body) }));
}
