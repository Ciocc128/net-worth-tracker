import { adminDb } from '@/lib/firebase/admin';
import { parseEcbSeries } from '@/lib/utils/ecbCsv';
import type { HicpItaly } from '@/lib/payslips/summary/history';

/**
 * HICP Italy, annual average rate of change (doc/buste-paga/README.md D-BP27): the series `HICP/A.IT.N.000000.4D0.AVR` of the
 * ECB Data API (CSV, no key; the dataset `ICP` was replaced by `HICP` on 2026-02-04), read by the evening cron and stored in
 * `ecb-rate-cache/hicp-italy` as `{ years: { '2025': 1.6 }, fetchedAt }` (global, Admin SDK write only). Only observations with
 * an `OBS_STATUS` are kept. A failed read leaves the stored document untouched.
 */
const CACHE_COLLECTION = 'ecb-rate-cache';
const CACHE_DOC = 'hicp-italy';
const REFRESH_AFTER_MS = 20 * 60 * 60 * 1000;
const ECB_API = 'https://data-api.ecb.europa.eu/service/data';
export const HICP_ITALY_SERIES = 'HICP/A.IT.N.000000.4D0.AVR';
const FIRST_YEAR = 2019;

/** The annual series as `year → percent`; null on any failure. */
export async function fetchHicpItalyYears(): Promise<Record<string, number> | null> {
  try {
    const res = await fetch(`${ECB_API}/${HICP_ITALY_SERIES}?startPeriod=${FIRST_YEAR}&format=csvdata`, { headers: { Accept: 'text/csv' } });
    if (!res.ok) {
      console.warn(`[hicp-italy] ${HICP_ITALY_SERIES}: HTTP ${res.status}`);
      return null;
    }
    const rows = parseEcbSeries(await res.text()).filter((r) => /^\d{4}$/.test(r.period) && r.status !== '');
    return rows.length > 0 ? Object.fromEntries(rows.map((r) => [r.period, r.value])) : null;
  } catch (error) {
    console.warn(`[hicp-italy] ${HICP_ITALY_SERIES} failed:`, error);
    return null;
  }
}

/** Skips when the document is younger than 20 hours. Returns whether it wrote. */
export async function refreshHicpItalyIfStale(now: Date = new Date()): Promise<boolean> {
  const ref = adminDb.collection(CACHE_COLLECTION).doc(CACHE_DOC);
  const snap = await ref.get();
  const stored = snap.exists ? (snap.data() as HicpItaly) : null;
  const fetchedAt = stored?.fetchedAt ? Date.parse(stored.fetchedAt) : NaN;
  if (Number.isFinite(fetchedAt) && now.getTime() - fetchedAt < REFRESH_AFTER_MS) return false;
  const years = await fetchHicpItalyYears();
  if (!years) return false;
  await ref.set({ years: { ...(stored?.years ?? {}), ...years }, fetchedAt: now.toISOString() });
  return true;
}
