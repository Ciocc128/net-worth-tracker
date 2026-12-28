import { randomUUID } from 'node:crypto';
import type { Timestamp } from 'firebase-admin/firestore';
import type { Asset, SnapshotPriceRecord } from '@/types/assets';
import {
  calculateAssetValue,
  calculateTotalValue,
  calculateLiquidNetWorth,
  calculateIlliquidNetWorth,
  calculateFIRENetWorth,
} from '@/lib/services/assetService';
import { calculateCurrentAllocation } from '@/lib/services/assetAllocationService';
import { updateUserAssetPrices, type PriceUpdateResult } from '@/lib/helpers/priceUpdater';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { settleDueBalances } from '@/lib/server/cashSettlement';
import { calendarDate, publishAlone, publishPair, readAccount, readMonthAtOneInstant, type AccountReading, type MonthReading } from '@/lib/server/snapshotCapture';
import { getItalyDateIso, getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { buildSnapshotCapture, type SnapshotCapture } from '@/lib/utils/runningMonthCapture';
import {
  buildSnapshotDocument,
  buildSnapshotPriceRecord,
  snapshotHasFigures,
  type SnapshotFigures,
} from '@/lib/utils/snapshotDocument';

/** After the first try, how many times a photo is taken again because somebody else wrote the month (§ 3.2 step 5), with or without its copy. */
const RETRIES_WHEN_MOVED = 2;

/**
 * What became of the copy of the month's movements (REN15b § 3.2):
 * - `saved`: published with the snapshot; `oversize`: published without its rows, too many to fit;
 * - `failed`: the snapshot is saved, its copy is not;
 * - `superseded`: another writer's snapshot, or a later copy, was left in place.
 */
export type CaptureOutcome = 'saved' | 'oversize' | 'failed' | 'superseded';

export type PortfolioSnapshotResult =
  | { status: 'no-assets'; snapshotId: null }
  | {
      status: 'created' | 'updated';
      snapshotId: string;
      capture: CaptureOutcome;
      data: {
        year: number;
        month: number;
        totalNetWorth: number;
        liquidNetWorth: number;
        assetsCount: number;
        /** Absent when a snapshot entered by hand meanwhile was left in place. */
        prices?: SnapshotPriceRecord;
      };
    };

export interface PortfolioSnapshotOptions {
  /** Who is writing: the daily cron or a person pressing the button (F07 RI2). */
  writtenBy: 'cron' | 'button';
  /** The uid of the person, for `button`. */
  writtenByUid?: string;
  now?: Date;
}

function buildByAssetBreakdown(assets: Asset[]) {
  return assets.map((asset) => ({
    assetId: asset.id,
    ticker: asset.ticker,
    name: asset.name,
    quantity: asset.quantity,
    price: asset.currentPrice,
    totalValue: calculateAssetValue(asset),
  }));
}

function figuresOf(userId: string, { assets, month }: AccountReading): SnapshotFigures {
  const allocation = calculateCurrentAllocation(assets);
  // Freeze what the pension funds contributed to `byAssetClass`: the same function over just the
  // funds, so `pension.byAssetClass[c]` is always a subset of `allocation.byAssetClass[c]` and Storico
  // subtracts it exactly. Written unconditionally (a measured zero differs from an old snapshot's silence).
  const pensionAllocation = calculateCurrentAllocation(
    assets.filter((asset) => asset.type === 'pensionFund')
  );
  return {
    userId,
    year: month.year,
    month: month.month,
    totalNetWorth: calculateTotalValue(assets),
    liquidNetWorth: calculateLiquidNetWorth(assets),
    illiquidNetWorth: calculateIlliquidNetWorth(assets),
    fireNetWorth: calculateFIRENetWorth(assets, false),
    byAssetClass: allocation.byAssetClass,
    byAsset: buildByAssetBreakdown(assets),
    pension: {
      totalValue: pensionAllocation.totalValue,
      byAssetClass: pensionAllocation.byAssetClass,
    },
  };
}

/** What has to happen before the reading. Neither step stops the snapshot. */
async function prepareAccount(userId: string, now: Date): Promise<PriceUpdateResult | null> {
  // Settle the rows whose date has come BEFORE the assets are read: the photo of the month must see
  // today's instalments already out of the account. A failure is logged and the snapshot goes on —
  // the rows stay pending and the next run settles them.
  try {
    const { settled } = await settleDueBalances(userId, now);
    if (settled > 0) console.log(`Settled ${settled} scheduled cashflow rows for user ${userId}`);
  } catch (error) {
    console.error('Error settling scheduled cashflow rows:', error);
  }

  // Fresh prices, non-blocking: a stale price beats no snapshot. What the update did goes into the
  // snapshot's `prices` record (RI13), so a month built on a stale or jumped price says so for good (C4).
  console.log(`Updating prices for user ${userId}...`);
  try {
    const result = await updateUserAssetPrices(userId);
    console.log(`Price update result: ${result.message}`);
    return result;
  } catch (error) {
    console.error('Error updating prices:', error);
    return null;
  }
}

type DayChanged = { dayChanged: Timestamp };

/**
 * Creates or updates the CURRENT Italian month's snapshot of one account (C7, doc/cron-serale § 5.2), together with
 * the copy of that month's movements (doc/rendimenti-review/ren15b.md § 3.2).
 *
 * The body of `POST /api/portfolio/snapshot`, moved here so the cron calls it directly instead of
 * fetching its own route with the cron secret in the body. Authorisation is the caller's job: the
 * route checks the token and the account; the cron reads the admitted users.
 *
 * The target is ALWAYS the current month (doc/snapshot-integri § 5.3), and «current» is Firestore's time of the reading,
 * not the clock of this process: past midnight everything starts again, once, so April is never written under March.
 */
export async function createPortfolioSnapshot(
  userId: string,
  { writtenBy, writtenByUid, now = new Date() }: PortfolioSnapshotOptions
): Promise<PortfolioSnapshotResult> {
  let settledFor = now;
  for (let pass = 0; pass < 2; pass++) {
    const prices = await prepareAccount(userId, settledFor);
    const result = await photographMonth(userId, settledFor, prices, { writtenBy, writtenByUid });
    if (!('dayChanged' in result)) return result;
    settledFor = calendarDate(result.dayChanged);
  }
  throw new Error('The Italian day changed twice while the snapshot was being taken');
}

type Author = Pick<PortfolioSnapshotOptions, 'writtenBy' | 'writtenByUid'>;

async function photographMonth(userId: string, settledFor: Date, priceUpdate: PriceUpdateResult | null, author: Author): Promise<PortfolioSnapshotResult | DayChanged> {
  const day = getItalyDateIso(settledFor);
  const expectedMonth = getItalyMonthYear(settledFor);

  /** The document of a reading: the note, the first `createdAt` and `previous` ride across from `existing` (RI1–RI3). */
  const documentOf = (reading: AccountReading, figures: SnapshotFigures, prices: SnapshotPriceRecord) =>
    (existing: Record<string, unknown> | undefined, captureId?: string) => ({
      ...buildSnapshotDocument({ figures, ...author, now: reading.readAt, prices, existing, captureId }),
    });

  /** The answer. `kept` is the document of another writer that was left in place: its figures are the month's. */
  const finish = async (reading: AccountReading, capture: CaptureOutcome, existing: Record<string, unknown> | undefined, figures: SnapshotFigures, prices: SnapshotPriceRecord, kept?: Record<string, unknown>): Promise<PortfolioSnapshotResult> => {
    const existed = !!kept || snapshotHasFigures(existing);
    if (!kept) await invalidateDashboardOverviewSummaryServer(userId, existed ? 'snapshot_overwritten' : 'snapshot_created');
    const shown = (kept && snapshotHasFigures(kept) ? kept : { ...figures, prices }) as Pick<SnapshotFigures, 'totalNetWorth' | 'liquidNetWorth'> & { prices?: SnapshotPriceRecord };
    return {
      status: existed ? 'updated' : 'created',
      snapshotId: reading.snapshotRef.id,
      capture,
      data: {
        ...reading.month,
        totalNetWorth: shown.totalNetWorth,
        liquidNetWorth: shown.liquidNetWorth,
        assetsCount: reading.assets.length,
        ...(shown.prices ? { prices: shown.prices } : {}),
      },
    };
  };

  /**
   * The snapshot without its copy: a copy that fails never costs the month its value. It goes on from `firstAttempt`: the
   * tries already spent on the pair count, or a fourth publication could replace the figures of somebody else.
   */
  const saveAlone = async (firstAttempt: number, first: AccountReading | null, attemptedId: string | null, attempted: CaptureOutcome): Promise<PortfolioSnapshotResult | DayChanged> => {
    for (let attempt = firstAttempt; ; attempt++) {
      const reading = attempt === firstAttempt && first ? first : await readAccount(userId, day, expectedMonth);
      if ('dayChanged' in reading) return reading;
      if (reading.assets.length === 0) return { status: 'no-assets', snapshotId: null };
      const figures = figuresOf(userId, reading);
      const prices = buildSnapshotPriceRecord(reading.assets, priceUpdate);
      const outcome = await publishAlone(reading, attemptedId, documentOf(reading, figures, prices));
      if (outcome.kind === 'pair-found') return finish(reading, attempted, outcome.existing, figures, prices);
      if (outcome.kind === 'written') return finish(reading, 'failed', outcome.existing, figures, prices);
      if (attempt === RETRIES_WHEN_MOVED) return finish(reading, 'superseded', outcome.existing, figures, prices, outcome.existing ?? {});
    }
  };

  for (let attempt = 0; ; attempt++) {
    let reading: MonthReading | DayChanged;
    try {
      reading = await readMonthAtOneInstant(userId, day, expectedMonth);
    } catch (error) {
      console.error(`Error reading the month at one instant for user ${userId}:`, error);
      return saveAlone(attempt, null, null, 'failed');
    }
    if ('dayChanged' in reading) return reading;
    if (reading.assets.length === 0) return { status: 'no-assets', snapshotId: null };

    const figures = figuresOf(userId, reading);
    const prices = buildSnapshotPriceRecord(reading.assets, priceUpdate);
    const captureId = randomUUID();
    let built: { capture: SnapshotCapture<Timestamp>; bytes: number } | null = null;
    try {
      if ('error' in reading.sources) throw reading.sources.error;
      const { sources } = reading;
      built = buildSnapshotCapture({ userId, captureId, ...reading.month, capturedAt: reading.readAt, captureDay: reading.day, sources });
      const outcome = await publishPair(userId, reading, built.capture, documentOf(reading, figures, prices));
      const saved = built.capture.oversize ? 'oversize' : 'saved';
      if (outcome.kind !== 'moved') {
        const rows = Object.values(sources).reduce((sum, list) => sum + list.length, 0);
        const line = outcome.kind === 'written' ? 'Movements copied with the snapshot' : 'Snapshot saved without its movements, the stored copy is later,';
        console.log(`${line} for user ${userId}`, { rows, bytes: built.bytes, oversize: built.capture.oversize, attempt });
        return finish(reading, outcome.kind === 'written' ? saved : 'superseded', outcome.existing, figures, prices);
      }
      if (attempt === RETRIES_WHEN_MOVED) return finish(reading, 'superseded', outcome.existing, figures, prices, outcome.existing ?? {});
    } catch (error) {
      console.error(`Error copying the month's movements for user ${userId}:`, error);
      return saveAlone(attempt, reading, built && captureId, built?.capture.oversize ? 'oversize' : 'saved');
    }
  }
}
