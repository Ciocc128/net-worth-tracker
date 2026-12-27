import 'server-only';
import { adminDb } from '@/lib/firebase/admin';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import {
  DEPOSIT_SERIES_KEY,
  acceptDepositAnswer,
  parseStoredDepositRates,
  type StoredDepositRates,
} from '@/lib/utils/depositRate';
import { parseDepositCsv } from '@/lib/utils/ecbCsv';

/**
 * The daily history of the ECB deposit facility rate (doc/rendimenti-review/ren18.md § 3, D-REN85/86), read from the
 * ECB Data API (CSV, no key) by the daily cron and stored in `ecb-rate-cache/deposit-facility` (global, Admin SDK
 * write only: the collection's rule already says so). The older `deposit-rate` document, FRED's, is left alone so
 * that a rollback finds it untouched.
 */
const CACHE_COLLECTION = 'ecb-rate-cache';
const CACHE_DOC = 'deposit-facility';
/** Short of a day, so the nightly run always downloads: a decision of the ECB reaches the last month at once. */
const REFRESH_AFTER_MS = 20 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;
const SERIES_URL =
  'https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?format=csvdata&detail=dataonly';

export async function readStoredDepositRates(): Promise<StoredDepositRates | null> {
  const snap = await adminDb.collection(CACHE_COLLECTION).doc(CACHE_DOC).get();
  return snap.exists ? parseStoredDepositRates(snap.data()) : null;
}

/**
 * Skips when the stored answer is younger than 20 hours; returns whether it wrote one. A refused answer THROWS: the
 * stored copy and its `fetchedAt` stay, the cron logs the phase as failed and the next night tries again.
 */
export async function refreshEcbRatesIfStale(now: Date = new Date()): Promise<boolean> {
  const stored = await readStoredDepositRates();
  const fetchedAt = stored ? Date.parse(stored.fetchedAt) : NaN;
  if (Number.isFinite(fetchedAt) && now.getTime() - fetchedAt < REFRESH_AFTER_MS) return false;

  const res = await fetch(SERIES_URL, { headers: { Accept: 'text/csv' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`ECB deposit rate: HTTP ${res.status}`);

  const rows = parseDepositCsv(await res.text(), DEPOSIT_SERIES_KEY);
  const accepted = acceptDepositAnswer(rows, stored, getItalyDateIso(now), now.toISOString());
  await adminDb.collection(CACHE_COLLECTION).doc(CACHE_DOC).set(accepted.document);
  console.log(
    `[ecb-rates] accepted: last observed ${accepted.lastObservedDay}, ${accepted.changedDays} changed days, ` +
      `${accepted.withdrawnDays} withdrawn, downloaded ${accepted.document.fetchedAt}`,
  );
  return true;
}
