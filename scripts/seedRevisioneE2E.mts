/**
 * The review's fixture account for the Playwright suite (RC3; doc/ribilanciamento-2027/revisione-trimestrale.md § 9.3).
 *
 * Run via `npm run e2e:seed:revisione`, and from Playwright's global setup before `auth.revisione.setup.ts` parks its
 * session. The portfolio of the sketches (P-C1), invented and round (WORKFLOW.md § 1 rule 7): 120.000 € in six
 * instruments, targets 70 · 20 · 20 · 10 · 10 (leveraged, Σ 130), rule 5/25 «Taglia il sovrappeso», minimum order
 * 1.000 €, a model portfolio with the targets' weights, 3.000 € on the «Conto broker» (excluded from the allocation:
 * the review's money comes in by its field, never from the base) and a carry-forward of 300 € from 2023.
 *
 *   AZ  equity 1×      144 × 100 €  = 14.400   (PMC 80)
 *   AZ2 equity 2×      180 × 200 €  = 36.000   (PMC 150) → equity exposure 14.400 + 72.000 = 86.400 = 72%
 *   OBB bonds          240 × 100 €  = 24.000   = 20%
 *   TRD trendFollowing 540 ×  40 €  = 21.600   = 18%
 *   ORO commodity ETC  312 ×  50 €  = 15.600   = 13%  (PMC 40; saved as an ETF, `taxTreatment: 'other'` confirmed)
 *   CRY carry          336 ×  25 €  =  8.400   =  7%
 *
 * What the review proposes on it with 3.000 € in (worked out in `__tests__/rebalanceReview.test.ts`): sell 42 ORO
 * (2.100 €, tax 31,20 € after the 300 € carry-forward), buy 155 CRY (3.875 €) and 29 TRD (1.160 €); 33,80 € stay.
 *
 * A separate account: these targets and a leveraged portfolio on the base account would move every other spec.
 * Every run wipes the account's assets, trades and reviews first, so a «Registra» of an earlier run never leaks.
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { allowUser } from './lib/allowUser';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Refusing to seed: FIRESTORE_EMULATOR_HOST is not set. Run this via `npm run e2e:seed:revisione`.');
  process.exit(1);
}

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-net-worth';
export const REVISIONE_UID = 'test-user-revisione';
export const REVISIONE_EMAIL = 'revisione@example.com';
const PASSWORD = 'test1234';

const app = initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(app);
const auth = getAuth(app);
const now = new Date();

async function seedAuthUser(): Promise<void> {
  try {
    await auth.createUser({ uid: REVISIONE_UID, email: REVISIONE_EMAIL, password: PASSWORD, emailVerified: true });
    console.info(`  ✓ created Auth user ${REVISIONE_EMAIL}`);
  } catch (error: unknown) {
    const code = (error as { code?: string }).code;
    if (code === 'auth/uid-already-exists') {
      await auth.updateUser(REVISIONE_UID, { email: REVISIONE_EMAIL, password: PASSWORD });
      console.info(`  ✓ updated Auth user ${REVISIONE_EMAIL}`);
    } else if (code === 'auth/email-already-exists') {
      const other = await auth.getUserByEmail(REVISIONE_EMAIL);
      await auth.deleteUser(other.uid);
      await auth.createUser({ uid: REVISIONE_UID, email: REVISIONE_EMAIL, password: PASSWORD, emailVerified: true });
      console.info(`  ✓ replaced Auth user ${REVISIONE_EMAIL} (was uid ${other.uid})`);
    } else {
      throw error;
    }
  }
  await allowUser(db, REVISIONE_UID, REVISIONE_EMAIL, 'seed');
}

async function clearPreviousRun(): Promise<void> {
  for (const name of ['assets', 'assetTransactions', 'rebalanceReviews', 'accumulationPlans']) {
    const snap = await db.collection(name).where('userId', '==', REVISIONE_UID).get();
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
}

function asset(id: string, data: Record<string, unknown>) {
  return {
    id: `rev-${id.toLowerCase()}`,
    data: {
      userId: REVISIONE_UID,
      ticker: id,
      currency: 'EUR',
      taxRate: 26,
      lastPriceUpdate: now,
      createdAt: now,
      updatedAt: now,
      ...data,
    },
  };
}

const ASSETS = [
  asset('AZ', { name: 'ETF Azioni mondo', type: 'etf', assetClass: 'equity', quantity: 144, currentPrice: 100, averageCost: 80 }),
  asset('AZ2', { name: 'ETF Azioni 2x', type: 'etf', assetClass: 'equity', quantity: 180, currentPrice: 200, averageCost: 150, leverageRatio: 2 }),
  asset('OBB', { name: 'ETF Obbligazioni', type: 'etf', assetClass: 'bonds', quantity: 240, currentPrice: 100, averageCost: 100 }),
  asset('TRD', { name: 'ETF Trend', type: 'etf', assetClass: 'trendFollowing', quantity: 540, currentPrice: 40, averageCost: 40 }),
  asset('ORO', { name: 'ETC Oro fisico', type: 'etf', assetClass: 'commodity', quantity: 312, currentPrice: 50, averageCost: 40, taxTreatment: 'other' }),
  asset('CRY', { name: 'ETF Carry', type: 'etf', assetClass: 'carry', quantity: 336, currentPrice: 25, averageCost: 25 }),
  asset('CASH', { name: 'Conto broker', type: 'cash', assetClass: 'cash', quantity: 3000, currentPrice: 1, taxRate: 0, allocationRole: 'excluded', subCategory: 'Conto Corrente' }),
];

const MODEL: Array<[string, number]> = [
  ['AZ', 10],
  ['AZ2', 30],
  ['OBB', 20],
  ['TRD', 20],
  ['ORO', 10],
  ['CRY', 10],
];

async function seedData(): Promise<void> {
  const batch = db.batch();
  for (const entry of ASSETS) batch.set(db.collection('assets').doc(entry.id), entry.data);
  await batch.commit();

  const today = now.toISOString().slice(0, 10);
  await db.collection('assetAllocationTargets').doc(REVISIONE_UID).set({
    userId: REVISIONE_UID,
    targets: {
      equity: { targetPercentage: 70 },
      bonds: { targetPercentage: 20 },
      trendFollowing: { targetPercentage: 20 },
      commodity: { targetPercentage: 10 },
      carry: { targetPercentage: 10 },
    },
    rebalanceRule: { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 },
    taxLosses: { rows: [{ id: 'rev-2023', year: 2023, amountEur: 300 }], asOf: today },
    dividendCashAssetId: 'rev-cash',
  });
  await db.collection('modelPortfolios').doc(REVISIONE_UID).set({
    userId: REVISIONE_UID,
    weights: MODEL.map(([ticker, targetPercentage]) => ({ assetId: `rev-${ticker.toLowerCase()}`, targetPercentage })),
    origin: 'manual',
    updatedAt: now,
  });
  // The ledger as an account that opened Patrimonio once (its migration writes this doc): the review's «Registra»
  // goes through the trade route, which refuses an account without it. No baseline trades: the dialog's first-trade
  // guard («Registra anche la posizione iniziale») covers them, as on a real account.
  await db.collection('assetTransactionsMeta').doc(REVISIONE_UID).set({
    userId: REVISIONE_UID,
    migratedAt: now,
    baselineDate: now,
    migratedAssetCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  console.info('  ✓ portfolio, targets, rule, carry-forward, model and ledger of the review');
}

async function main(): Promise<void> {
  console.info(`Seeding the review fixture (${REVISIONE_EMAIL}) on ${PROJECT_ID}…`);
  await seedAuthUser();
  await clearPreviousRun();
  await seedData();
  console.info('Done.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
