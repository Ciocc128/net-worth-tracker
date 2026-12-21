/**
 * The yearly budget plan's fixture account for the Playwright suite (PB2; doc/pianificazione-budget/README.md § 10.3).
 *
 * Run via `npm run e2e:seed:piano`, and from Playwright's global setup before `auth.piano.setup.ts` parks its session.
 * The ledger of the sketches, invented and round (WORKFLOW.md § 1 rule 7), on FIXED dates: the specs set the browser's
 * clock at 20/12/2026, so the 12 closed months are December 2025 → November 2026.
 *
 *   income    3.000 € a month (36.000); 2025 as a whole 34.800
 *   spending  28.200 in 13 categories + 600 «fuori dal budget» (Ristoranti, June) → 7.200 saved, 20%
 *   the Corso is an open series from September 2026 to August 2027: 300 € spent, 1.200 € expected
 *   budgets   monthly Affitto 800, Spesa alimentare 350, Ristoranti 150, Trasporti 120, Bollette 110, Abbonamenti 30;
 *             annual Viaggi 2.400, Regali 600. No ceiling and no plan: the specs write them through the window
 *
 * With 9.000 € of savings the plan is 2.700 € over 26.400; «Adatta le variabili» brings it to 0 (§ 10.4, 17).
 *
 * Two more ledgers, for the renders only (`npm run e2e:seed:piano -- marzo`):
 *   vuoto   the same history without budgets: the first opening
 *   marzo   § 10.3 16c, for a clock at 15/03/2027: January and February spent, the plan of December saved
 *
 * A separate account: thirteen categories and a year of rows on the base account would move every Cashflow spec.
 */

import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { allowUser } from './lib/allowUser';
import { rebuildExpenseTotalsFor } from './lib/rebuildExpenseTotals';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Refusing to seed: FIRESTORE_EMULATOR_HOST is not set. Run this via `npm run e2e:seed:piano`.');
  process.exit(1);
}

const SCENARIOS = ['piano', 'vuoto', 'marzo'] as const;
type Scenario = (typeof SCENARIOS)[number];
const scenario = (process.argv[2] ?? 'piano') as Scenario;
if (!SCENARIOS.includes(scenario)) {
  console.error(`Unknown scenario «${scenario}»: one of ${SCENARIOS.join(', ')}.`);
  process.exit(1);
}

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-net-worth';
const UID = 'test-user-piano';
const EMAIL = 'piano@example.com';
const PASSWORD = 'test1234';

if (getApps().length === 0) initializeApp({ projectId: PROJECT_ID });
const db = getFirestore();
const auth = getAuth();
const now = new Date();

type CategoryType = 'income' | 'fixed' | 'variable';
/** `closed` = what each of the 12 closed months holds, first to last; `march` = the same for March 2026 → February 2027. */
interface SeedCategory {
  id: string;
  name: string;
  type: CategoryType;
  subs?: string[];
  closed: number[];
  march: number[];
}

const flat = (amount: number) => Array.from({ length: 12 }, () => amount);
/** The year's total with `last` in the final two months: the averages stay those of December (16c). */
const until = (total: number, last: number) => [...Array.from({ length: 10 }, () => (total - last) / 10), last / 2, last / 2];

const CATEGORIES: SeedCategory[] = [
  { id: 'stipendio', name: 'Stipendio', type: 'income', closed: flat(3000), march: flat(3000) },
  { id: 'affitto', name: 'Affitto', type: 'fixed', closed: flat(800), march: until(9600, 1600) },
  { id: 'spesa', name: 'Spesa alimentare', type: 'variable', subs: ['Supermercato', 'Extra'], closed: flat(350), march: until(4200, 560) },
  { id: 'svago', name: 'Svago', type: 'variable', closed: flat(250), march: until(3000, 500) },
  { id: 'viaggi', name: 'Viaggi', type: 'variable', closed: [600, 0, 0, 0, 600, 0, 0, 0, 600, 600, 0, 0], march: [0, 600, 0, 0, 600, 600, 0, 0, 0, 600, 0, 0] },
  { id: 'ristoranti', name: 'Ristoranti', type: 'variable', closed: flat(150), march: until(1800, 260) },
  { id: 'casa', name: 'Casa', type: 'variable', closed: flat(150), march: until(1800, 300) },
  { id: 'trasporti', name: 'Trasporti', type: 'variable', closed: flat(120), march: until(1440, 180) },
  { id: 'bollette', name: 'Bollette', type: 'fixed', closed: flat(110), march: until(1320, 220) },
  { id: 'abbigliamento', name: 'Abbigliamento', type: 'variable', closed: [150, 150, 0, 0, 150, 0, 150, 0, 0, 150, 0, 150], march: [0, 200, 0, 200, 0, 0, 200, 0, 200, 0, 100, 0] },
  { id: 'regali', name: 'Regali', type: 'variable', closed: [300, 0, 0, 0, 0, 100, 0, 0, 100, 0, 100, 0], march: [0, 0, 100, 0, 0, 100, 0, 100, 0, 300, 0, 0] },
  { id: 'salute', name: 'Salute', type: 'variable', closed: [30, 30, 30, 0, 240, 30, 30, 0, 30, 30, 30, 0], march: [30, 240, 30, 0, 30, 0, 30, 0, 40, 0, 40, 40] },
  { id: 'abbonamenti', name: 'Abbonamenti', type: 'fixed', closed: flat(30), march: until(360, 60) },
  // Its rows are the series below, on both clocks.
  { id: 'corso', name: 'Corso di inglese', type: 'fixed', closed: flat(0), march: flat(0) },
];

const BUDGETS: Array<[string, number, 'monthly' | 'annual']> = [
  ['affitto', 800, 'monthly'],
  ['spesa', 350, 'monthly'],
  ['ristoranti', 150, 'monthly'],
  ['trasporti', 120, 'monthly'],
  ['bollette', 110, 'monthly'],
  ['abbonamenti', 30, 'monthly'],
  ['viaggi', 2400, 'annual'],
  ['regali', 600, 'annual'],
];
/** The budgets «Adatta le variabili» left in December (§ 10.4, 17). */
const FITTED: Record<string, number> = { spesa: 260, ristoranti: 110, trasporti: 90, viaggi: 1780, regali: 440 };

interface SeedRow {
  id: string;
  categoryId: string;
  /** UTC midnight, the way the expense form writes a date. */
  date: Date;
  amount: number;
  extra?: Record<string, unknown>;
}

const day = (year: number, month: number, date = 10) => new Date(Date.UTC(year, month - 1, date));

function buildRows(): SeedRow[] {
  const march = scenario === 'marzo';
  const [firstYear, firstMonth] = march ? [2026, 3] : [2025, 12];
  const rows: SeedRow[] = [];
  for (const category of CATEGORIES) {
    (march ? category.march : category.closed).forEach((amount, index) => {
      if (amount === 0) return;
      rows.push({ id: `piano-${category.id}-${index}`, categoryId: category.id, date: day(firstYear, firstMonth + index), amount });
    });
  }
  for (let index = 0; index < 12; index++) {
    rows.push({
      id: `piano-corso-serie-${index}`,
      categoryId: 'corso',
      date: day(2026, 9 + index, 5),
      amount: 100,
      extra: { isRecurring: true, recurringParentId: 'piano-corso-serie-0', recurringFrequency: 'monthly', recurringDay: 5 },
    });
  }
  rows.push({ id: 'piano-fuori', categoryId: 'ristoranti', date: day(2026, 6, 20), amount: 600, extra: { excludeFromBudget: true } });
  // The rest of 2025's income: 3.000 of December are in the window above → 34.800.
  if (!march) for (let month = 1; month <= 11; month++) rows.push({ id: `piano-2025-${month}`, categoryId: 'stipendio', date: day(2025, month), amount: month === 11 ? 2800 : 2900 });
  return rows;
}

async function seedAccount(): Promise<void> {
  try {
    await auth.updateUser(UID, { email: EMAIL, password: PASSWORD, emailVerified: true });
  } catch {
    await auth.createUser({ uid: UID, email: EMAIL, password: PASSWORD, emailVerified: true });
  }
  await allowUser(db, UID, EMAIL, 'seed');
  console.info(`  ✓ account ${EMAIL}`);
}

async function clearPreviousRun(): Promise<void> {
  const previous = await db.collection('expenses').where('userId', '==', UID).get();
  await Promise.all(previous.docs.map((doc) => doc.ref.delete()));
  await db.collection('budgets').doc(UID).delete();
}

async function seedLedger(): Promise<void> {
  await Promise.all(
    CATEGORIES.map(({ id, name, type, subs = [] }) =>
      db.collection('expenseCategories').doc(`piano-cat-${id}`).set({
        userId: UID,
        name,
        type,
        subCategories: subs.map((sub) => ({ id: `piano-sub-${sub.toLowerCase()}`, name: sub })),
        createdAt: now,
        updatedAt: now,
      }),
    ),
  );
  const byId = new Map(CATEGORIES.map((category) => [category.id, category]));
  const rows = buildRows();
  const batch = db.batch();
  for (const { id, categoryId, date, amount, extra } of rows) {
    const category = byId.get(categoryId)!;
    batch.set(db.collection('expenses').doc(id), {
      userId: UID,
      type: category.type,
      categoryId: `piano-cat-${categoryId}`,
      categoryName: category.name,
      currency: 'EUR',
      amount: category.type === 'income' ? amount : -amount,
      date,
      ...extra,
      createdAt: now,
      updatedAt: now,
    });
  }
  await batch.commit();
  console.info(`  ✓ ${CATEGORIES.length} categories, ${rows.length} rows`);
}

async function seedBudgets(): Promise<void> {
  if (scenario === 'vuoto') return;
  const march = scenario === 'marzo';
  const orders = { monthly: 0, annual: 0 };
  await db.collection('budgets').doc(UID).set({
    userId: UID,
    items: BUDGETS.map(([id, amount, period]) => ({
      id: `piano-b-${id}`,
      kind: 'expense',
      scope: 'category',
      categoryId: `piano-cat-${id}`,
      categoryName: CATEGORIES.find((category) => category.id === id)!.name,
      amount: march ? (FITTED[id] ?? amount) : amount,
      period,
      order: orders[period]++,
    })),
    alertsEnabled: true,
    alertThresholds: [50, 75, 90, 100],
    ...(march && {
      overallMonthlyAmount: 2200,
      yearPlans: {
        '2027': { income: 36000, incomeSource: 'history', savingsMode: 'amount', savingsValue: 9000, incomeProposedAt: day(2026, 12, 20), savedAt: day(2026, 12, 20) },
      },
    }),
    updatedAt: now,
  });
  console.info(`  ✓ ${BUDGETS.length} budgets${march ? ', ceiling and plan' : ''}`);
}

console.info(`Seeding the budget plan fixture «${scenario}» (${EMAIL}) on ${PROJECT_ID}…`);
await seedAccount();
await clearPreviousRun();
await seedLedger();
await rebuildExpenseTotalsFor(db, [UID]);
await seedBudgets();
console.info('Done.');
