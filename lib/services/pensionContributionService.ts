/**
 * PENSION CONTRIBUTION SERVICE (client)
 *
 * Contributions to a fondo pensione live in their own `pensionContributions` collection, NEVER as an `Expense` of
 * consumption: a contribution must not enter the savings-rate / budget / Analisi metrics (invariant #1).
 *
 * Reads use the client SDK. Recording and deleting go through the server (`/api/pension/contributions`), which moves the
 * fund, the account, the transfer row and the contribution in one transaction with its own time
 * (lib/server/pensionContributionUseCase.ts; doc/rendimenti-review/ren15b.md § 3.4).
 *
 * The periodic statement update (`updatePensionFundValue`) is NOT a contribution: it overwrites the value of the fund.
 *
 * Editing a contribution is out of scope: delete and re-enter (the delete gives back exactly what it moved).
 *
 * QUERY SHAPE — no composite index. Reads use equality filters only (`userId`, optionally `assetId`)
 * with NO `orderBy`; the ordering is applied in memory: a profile records ~12–24 contributions a year.
 */

import { collection, doc, getDocs, updateDoc, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { getAssetById } from '@/lib/services/assetService';
import { invalidateDashboardOverviewSummary } from '@/lib/services/dashboardOverviewInvalidation';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { toDate } from '@/lib/utils/dateHelpers';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import type { ContributionSource, PensionContribution, PensionContributionInput } from '@/types/pension';

export const PENSION_CONTRIBUTIONS_COLLECTION = 'pensionContributions';
/** The fund's own document: the statement overwrite writes `quantity` there (price 1). */
const ASSETS_COLLECTION = 'assets';

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Convert a Firestore contribution doc into the domain shape (Timestamp → Date at the boundary). */
function docToPensionContribution(id: string, data: Record<string, unknown>): PensionContribution {
  return {
    id,
    userId: data.userId as string,
    assetId: data.assetId as string,
    source: data.source as ContributionSource,
    amount: data.amount as number,
    date: toDate(data.date as never),
    taxYear: data.taxYear as number,
    deductible: data.deductible as boolean,
    notes: data.notes as string | undefined,
    linkedExpenseId: data.linkedExpenseId as string | undefined,
    sourceCashAssetId: data.sourceCashAssetId as string | undefined,
    createdAt: data.createdAt ? toDate(data.createdAt as never) : undefined,
  };
}

/**
 * All pension contributions for an owner, newest first, optionally scoped to one fund asset.
 *
 * Sorting happens in memory (see the module note on the query shape). Ties on `date` fall back to
 * `createdAt` so two contributions entered for the same day keep a stable, insertion-ordered display.
 */
export async function getPensionContributions(
  ownerId: string,
  assetId?: string
): Promise<PensionContribution[]> {
  const constraints = [where('userId', '==', ownerId)];
  if (assetId) constraints.push(where('assetId', '==', assetId));

  const snapshot = await getDocs(
    query(collection(db, PENSION_CONTRIBUTIONS_COLLECTION), ...constraints)
  );

  return snapshot.docs
    .map((snap) => docToPensionContribution(snap.id, snap.data() as Record<string, unknown>))
    .sort(
      (a, b) => b.date.getTime() - a.date.getTime() || (b.createdAt ?? b.date).getTime() - (a.createdAt ?? a.date).getTime()
    );
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** A refused write, with the server's Italian sentence when it wrote one for the reader. */
async function assertSaved(response: Response): Promise<void> {
  if (response.ok) return;
  const body = (await response.json().catch(() => null)) as { userMessage?: string } | null;
  throw body?.userMessage ? userFacingError(body.userMessage) : new Error(`Pension contribution write failed (${response.status})`);
}

/** Record a contribution and move its money. Returns its id. */
export async function recordPensionContribution(userId: string, contribution: PensionContributionInput): Promise<string> {
  const response = await authenticatedFetch('/api/pension/contributions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, contribution }),
  });
  await assertSaved(response);
  return ((await response.json()) as { contributionId: string }).contributionId;
}

/** Delete a contribution and give back what it moved. */
export async function deletePensionContribution(contributionId: string): Promise<void> {
  await assertSaved(await authenticatedFetch(`/api/pension/contributions/${contributionId}`, { method: 'DELETE' }));
}

/**
 * The statement overwrite writes the whole value in `quantity`, which is the fund's value only at price 1. On a fund
 * priced otherwise (a type change in the asset form can leave one so) it would multiply it.
 */
async function assertFundValueLivesInQuantity(assetId: string): Promise<void> {
  const fund = await getAssetById(assetId);
  if (!fund) {
    throw new Error(`Il fondo pensione ${assetId} non è stato trovato`);
  }
  if (fund.type !== 'pensionFund') {
    throw new Error('Il valore si aggiorna solo su un asset di tipo «Fondo Pensione»');
  }
  if (fund.currentPrice !== 1) {
    throw new Error(
      `Il fondo «${fund.name}» ha un prezzo unitario di ${fund.currentPrice} invece di 1, quindi il ` +
        'suo valore non è tutto nel campo «Valore attuale»: correggi il fondo in Patrimonio prima di continuare.'
    );
  }
}

/**
 * Overwrite a fund's value from the statement — the «Aggiorna valore» action of Previdenza.
 *
 * NOT a contribution: no record, no transfer, no cash movement (doc/guide/previdenza.md § The
 * periodic statement (NAV overwrite) is NOT a contribution). The value lives in `quantity` at price 1, so the
 * same guard as a contribution refuses a fund whose value would not all be in that field, and
 * `lastPriceUpdate` is stamped so «Il fondo oggi» reads the update's date. The Panoramica's
 * summary is invalidated like any asset update; the caller invalidates the React Query caches.
 *
 * @throws When the asset is not a `pensionFund` priced at 1, or the value is not a finite number ≥ 0
 */
export async function updatePensionFundValue(assetId: string, value: number): Promise<void> {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Il valore del fondo deve essere un numero maggiore o uguale a zero');
  }
  await assertFundValueLivesInQuantity(assetId);
  const fund = await getAssetById(assetId);
  const now = new Date();
  await updateDoc(doc(db, ASSETS_COLLECTION, assetId), { quantity: value, lastPriceUpdate: now, updatedAt: now });
  if (fund?.userId) await invalidateDashboardOverviewSummary(fund.userId, 'pension_value_updated');
}
