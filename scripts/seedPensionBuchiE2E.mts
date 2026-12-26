/**
 * Fixture of the «no holes» probe of Previdenza (e2e/pension.senza-buchi.spec.ts, doc/previdenza-desktop/README.md § 8.6):
 * one account of its own, rewritten per scenario, so no other spec's figures move. Emulators only.
 *
 * The browser of the spec reads the clock at 15/12/2026, so every date here is fixed. Figures are invented and round:
 * the fund opens at 3.000 € and grows by 350 € of contributions (200 TFR, 150 employer) plus a small market step a month.
 *
 * `npm run e2e:seed:pensione-buchi -- <scenario>`; `user` creates the account only (global setup, before its session
 * is parked: updating a password later would revoke it).
 */

import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { allowUser } from './lib/allowUser';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Refusing to seed: FIRESTORE_EMULATOR_HOST is not set. Run this via `npm run e2e:seed:pensione-buchi`.');
  process.exit(1);
}

const UID = 'test-user-pensione-buchi';
const EMAIL = 'pensione-buchi@example.com';
const PASSWORD = 'test1234';
const FUND_ID = 'e2e-buchi-fund';
const FUND_NAME = 'Fondo Ornitorinco';
const MEMBER_ID = 'e2e-buchi-member';
const SECOND_FUND_ID = 'e2e-buchi-fund-2';
const SECOND_FUND_NAME = 'Fondo Fenicottero';
const SECOND_MEMBER_ID = 'e2e-buchi-member-2';
const YEAR = 2026;
/** The last month with a snapshot: November, one before the spec's «today». */
const LAST_MONTH = 11;

type Nature = 'voluntary' | 'tfr' | 'employer';

interface Scenario {
  /** How many months, ending in November, carry contributions. */
  months: number;
  natures: Nature[];
  /** Eligible for the extra deductibility: the tile gains its plafond rows. */
  plafond?: boolean;
  /** No monthly snapshot at all: no curve (D-PD10). */
  noHistory?: boolean;
  /** The value outgrows the contributions: the return is not a measure. */
  wild?: boolean;
  /** The fund is linked to no member. */
  unassigned?: boolean;
  /** One contribution of the year before, alone in its year. */
  pastYear?: boolean;
  /** A second contributor with a fund of their own, on the same months (PD3). */
  two?: boolean;
  /** With `two`: the second contributor's first recorded month, later than the first's (PD2, D-PD11). */
  secondFrom?: number;
  /** The first contributor pays one large voluntary sum on top, past the ceiling. */
  overCeiling?: boolean;
}

const BOTH: Nature[] = ['tfr', 'employer'];

const SCENARIOS: Record<string, Scenario> = {
  '1-mese': { months: 1, natures: BOTH },
  '2-mesi': { months: 2, natures: BOTH },
  '7-mesi': { months: 7, natures: BOTH },
  '7-mesi-plafond': { months: 7, natures: BOTH, plafond: true },
  '11-mesi': { months: 11, natures: ['voluntary', 'tfr', 'employer'] },
  'solo-tfr': { months: 7, natures: ['tfr'] },
  'senza-grafico': { months: 1, natures: BOTH, noHistory: true },
  'non-misurabile': { months: 7, natures: BOTH, wild: true },
  'non-assegnato': { months: 7, natures: BOTH, unassigned: true },
  'anno-passato': { months: 1, natures: BOTH, pastYear: true },
  'due-fondi': { months: 11, natures: ['voluntary', 'tfr', 'employer'], two: true },
  'due-fondi-date': { months: 11, natures: ['voluntary', 'tfr', 'employer'], two: true, secondFrom: 8 },
  'due-fondi-oltre': { months: 11, natures: ['voluntary', 'tfr', 'employer'], two: true, overCeiling: true },
  'due-fondi-plafond': { months: 11, natures: ['voluntary', 'tfr', 'employer'], two: true, plafond: true },
};

const AMOUNTS: Record<Nature, number> = { voluntary: 100, tfr: 200, employer: 150 };

const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-net-worth' });
const db = getFirestore(app);
const auth = getAuth(app);

async function seedUser(): Promise<void> {
  try {
    await auth.createUser({ uid: UID, email: EMAIL, password: PASSWORD });
  } catch (error: unknown) {
    const code = (error as { code?: string }).code;
    if (code !== 'auth/uid-already-exists' && code !== 'auth/email-already-exists') throw error;
    await auth.updateUser(UID, { email: EMAIL, password: PASSWORD });
  }
  await allowUser(db, UID, EMAIL, 'seed');
}

async function reset(): Promise<void> {
  const [snapshots, contributions] = await Promise.all([
    db.collection('monthly-snapshots').where('userId', '==', UID).get(),
    db.collection('pensionContributions').where('userId', '==', UID).get(),
  ]);
  const batch = db.batch();
  for (const doc of [...snapshots.docs, ...contributions.docs]) batch.delete(doc.ref);
  batch.delete(db.collection('assets').doc(SECOND_FUND_ID));
  await batch.commit();
}

async function seedScenario(scenario: Scenario): Promise<void> {
  await reset();
  const first = LAST_MONTH - scenario.months + 1;
  const monthly = scenario.natures.reduce((sum, nature) => sum + AMOUNTS[nature], 0);
  /** The value at the end of a month: the month before the first contribution opens at 3.000 €. */
  const valueAt = (month: number) => {
    const steps = month - first + 1;
    return 3_000 + steps * (scenario.wild ? monthly * 4 : monthly + 15);
  };
  const value = valueAt(LAST_MONTH);
  const writes: Promise<unknown>[] = [];
  const noon = (month: number, day: number) => new Date(Date.UTC(YEAR, month - 1, day, 11));

  writes.push(
    db.collection('assets').doc(FUND_ID).set({
      userId: UID,
      name: FUND_NAME,
      ticker: '',
      type: 'pensionFund',
      assetClass: 'equity',
      quantity: value,
      currentPrice: 1,
      currency: 'EUR',
      isLiquid: false,
      allocationRole: 'frozen',
      pensionFundDetails: scenario.unassigned ? {} : { familyMemberId: MEMBER_ID },
      lastPriceUpdate: noon(12, 1),
      createdAt: noon(1, 1),
      updatedAt: noon(12, 1),
    }),
    db.collection('assetAllocationTargets').doc(UID).set({
      userId: UID,
      familyMembers: [
        { id: MEMBER_ID, name: 'Anna', grossAnnualIncome: 35_000, isFirstEmploymentPost2007: scenario.plafond ?? false, firstEmploymentYear: 2015 },
        ...(scenario.two ? [{ id: SECOND_MEMBER_ID, name: 'Marco', grossAnnualIncome: 45_000 }] : []),
      ],
    }),
  );

  if (scenario.two) {
    writes.push(
      db.collection('assets').doc(SECOND_FUND_ID).set({
        userId: UID,
        name: SECOND_FUND_NAME,
        ticker: '',
        type: 'pensionFund',
        assetClass: 'equity',
        quantity: value,
        currentPrice: 1,
        currency: 'EUR',
        isLiquid: false,
        allocationRole: 'frozen',
        pensionFundDetails: { familyMemberId: SECOND_MEMBER_ID },
        lastPriceUpdate: noon(12, 1),
        createdAt: noon(1, 1),
        updatedAt: noon(12, 1),
      }),
    );
    for (let month = scenario.secondFrom ?? first; month <= LAST_MONTH; month++) {
      for (const source of scenario.natures) {
        writes.push(
          db.collection('pensionContributions').doc(`e2e-buchi-2-${month}-${source}`).set({
            userId: UID,
            assetId: SECOND_FUND_ID,
            source,
            amount: AMOUNTS[source],
            date: noon(month, 10),
            taxYear: YEAR,
            deductible: source !== 'tfr',
            createdAt: noon(month, 10),
          }),
        );
      }
    }
  }

  for (let month = first; month <= LAST_MONTH; month++) {
    for (const source of scenario.natures) {
      writes.push(
        db.collection('pensionContributions').doc(`e2e-buchi-${month}-${source}`).set({
          userId: UID,
          assetId: FUND_ID,
          source,
          amount: AMOUNTS[source],
          date: noon(month, 10),
          taxYear: YEAR,
          deductible: source !== 'tfr',
          createdAt: noon(month, 10),
        }),
      );
    }
  }

  if (scenario.overCeiling) {
    const date = noon(LAST_MONTH, 20);
    writes.push(
      db.collection('pensionContributions').doc('e2e-buchi-over').set({
        userId: UID, assetId: FUND_ID, source: 'voluntary', amount: 4_000, date, taxYear: YEAR, deductible: true, createdAt: date,
      }),
    );
  }

  if (scenario.pastYear) {
    const date = new Date(Date.UTC(YEAR - 1, 10, 10, 11));
    writes.push(
      db.collection('pensionContributions').doc('e2e-buchi-past').set({
        userId: UID, assetId: FUND_ID, source: 'voluntary', amount: 1_000, date, taxYear: YEAR - 1, deductible: true, createdAt: date,
      }),
    );
  }

  if (!scenario.noHistory) {
    // One month before the first contribution: the opening value of the window. January's is December 2025.
    for (let month = first - 1; month <= LAST_MONTH; month++) {
      const [year, calendarMonth] = month === 0 ? [YEAR - 1, 12] : [YEAR, month];
      writes.push(
        db.collection('monthly-snapshots').doc(`${UID}-${year}-${calendarMonth}`).set({
          userId: UID,
          year,
          month: calendarMonth,
          totalNetWorth: valueAt(month) * (scenario.two ? 2 : 1),
          liquidNetWorth: 0,
          illiquidNetWorth: valueAt(month) * (scenario.two ? 2 : 1),
          byAssetClass: { equity: valueAt(month) * (scenario.two ? 2 : 1) },
          byAsset: [
            { assetId: FUND_ID, ticker: '', name: FUND_NAME, quantity: valueAt(month), price: 1, totalValue: valueAt(month) },
            ...(scenario.two
              ? [{ assetId: SECOND_FUND_ID, ticker: '', name: SECOND_FUND_NAME, quantity: valueAt(month), price: 1, totalValue: valueAt(month) }]
              : []),
          ],
          assetAllocation: {},
          createdAt: new Date(Date.UTC(year, calendarMonth - 1, 28)),
        }),
      );
    }
  }

  await Promise.all(writes);
}

async function main(): Promise<void> {
  const name = process.argv[2] ?? 'user';
  if (name === 'user') {
    await seedUser();
  } else {
    const scenario = SCENARIOS[name];
    if (!scenario) {
      console.error(`Scenario sconosciuto: «${name}». Attesi: user, ${Object.keys(SCENARIOS).join(', ')}.`);
      process.exit(1);
    }
    await seedScenario(scenario);
  }
  console.info(`  ✓ pensione-buchi: ${name}`);
}

main().catch((error) => {
  console.error('Pension «no holes» seed failed:', error);
  process.exit(1);
});
