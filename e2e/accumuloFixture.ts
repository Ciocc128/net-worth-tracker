/**
 * The Accumulo fixture of the base account (2026-10-18), shared by `accumulo.mobile.spec.ts` and
 * `accumulo.tablet.spec.ts`: ONE model portfolio and ONE active plan of 12 installments, written to the
 * Firestore emulator on the wire (the pattern of `allocation.mobile.spec.ts`: `Authorization: Bearer
 * owner`, a REST write in `beforeAll`, the removal in `afterAll`). The suite runs on ONE worker, so the
 * plan exists only while these files run and the Bilanciamento verdict of every other spec (which names
 * an active plan's installment) never sees it.
 *
 * The plan started two months before the day of the run: the open installment is the third whatever
 * the day, the first two executed (no late line), the third with nothing registered — «Rata 3 di 12».
 * Instruments are the base seed's (`seed-vwce`, `seed-aapl`, `seed-btp`, scripts/seedEmulator.ts), at
 * the prices the seed stamps; round invented figures (WORKFLOW.md § 1 rule 7). The spec asserts the
 * STRUCTURE, never a figure: the euro amounts follow the seed's prices.
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import { expect } from '@playwright/test';

export const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
export const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const OWNER = 'test-user-1';
const PLAN_ID = 'e2e-accumulo-plan';

type Json = Record<string, unknown>;

/** A JS value as a Firestore REST value (dates become timestamps). */
function toValue(value: unknown): Json {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  return { mapValue: { fields: toFields(value as Json) } };
}

function toFields(object: Json): Json {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined).map(([key, value]) => [key, toValue(value)]));
}

export async function write(path: string, data: Json): Promise<void> {
  const res = await fetch(`${FIRESTORE}/${path}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: toFields(data) }) });
  expect(res.ok, `${path}: ${res.status}`).toBe(true);
}

export async function remove(path: string): Promise<void> {
  await fetch(`${FIRESTORE}/${path}`, { method: 'DELETE', headers: HEADERS });
}

/** The 'YYYY-MM' key of the month `offset` months from the machine's current one. */
function monthKeyAt(offset: number): string {
  const d = new Date(new Date().getFullYear(), new Date().getMonth() + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const SEED_WEIGHTS = [
  { assetId: 'seed-vwce', targetPercentage: 50, label: 'Vanguard FTSE All-World', price: 110, quantity: 3 },
  { assetId: 'seed-aapl', targetPercentage: 20, label: 'Apple Inc.', price: 175, quantity: 1 },
  { assetId: 'seed-btp', targetPercentage: 30, label: 'BTP Valore 2030', price: 101, quantity: 1 },
];

/** The open installment's tile, by its accessible name (doc/accumulo-semplice § 6). */
export const MONTH_TILE = `Rata di ${new Date().toLocaleDateString('it-IT', { month: 'long' })}`;

const SEED_CASH = 8000;
const RESERVE = 2000;
const MONTHS_LEFT = 10;

/**
 * The installments from the current month on follow today's prices and money, so a shape that wants one share a
 * month of each of its instruments must have exactly the money for it: what is left over goes to the reserve,
 * what is missing comes in from the second month.
 */
function liquidityFor(purchases: number | undefined): { reserveEur: number; monthlyInflowEur: number } {
  if (!purchases) return { reserveEur: RESERVE, monthlyInflowEur: 0 };
  const needed = purchases * TILE_PRICE * MONTHS_LEFT;
  const now = Math.min(SEED_CASH - RESERVE, needed);
  return { reserveEur: SEED_CASH - now, monthlyInflowEur: Math.ceil((needed - now) / (MONTHS_LEFT - 1)) };
}

const TILE_PRICE = 100;
const MAX_PURCHASES = 14;
const MAX_CLOSED_PLANS = 6;
const TILE_CLASSES = ['equity', 'bonds', 'commodity', 'crypto'] as const;
const purchaseId = (n: number) => `e2e-pac-${n}`;
const closedPlanId = (n: number) => `e2e-accumulo-closed-${n}`;

export interface AccumuloShape {
  /** The month's purchases (TB2): the first of `MAX_PURCHASES` invented instruments instead of the seed's three. */
  purchases?: number;
  /** How many finished plans «Piani conclusi» lists. */
  closedPlans?: number;
  /** The last of them stopped after two installments and has a name as long as a person may write one. */
  interrupted?: boolean;
}

/** 55 characters, under the 60 the plan's dialog accepts. */
export const LONG_PLAN_NAME = 'PIANO DI ACCUMULO PER LA CASA E LA PENSIONE INTEGRATIVA';
const INTERRUPTED_AFTER = 2;

/** Writes the model and the active plan (installment 3 of 12 open). */
export async function seedAccumuloFixture({ purchases, closedPlans = 0, interrupted = false }: AccumuloShape = {}): Promise<void> {
  const now = new Date();
  const WEIGHTS = purchases
    ? Array.from({ length: purchases }, (_, i) => ({ assetId: purchaseId(i + 1), targetPercentage: 100 / purchases, label: `Strumento inventato ${i + 1}`, price: TILE_PRICE, quantity: 1 }))
    : SEED_WEIGHTS;
  if (purchases) {
    await Promise.all(
      WEIGHTS.map(({ assetId, label }, i) =>
        write(`assets/${assetId}`, {
          userId: OWNER, ticker: `PAC${i + 1}`, name: label, type: 'etf', assetClass: TILE_CLASSES[i % TILE_CLASSES.length], currency: 'EUR',
          quantity: 10, currentPrice: TILE_PRICE, averageCost: TILE_PRICE, isLiquid: true, autoUpdatePrice: false, createdAt: now, updatedAt: now, lastPriceUpdate: now,
        }),
      ),
    );
  }
  await write(`modelPortfolios/${OWNER}`, {
    userId: OWNER,
    weights: WEIGHTS.map(({ assetId, targetPercentage }) => ({ assetId, targetPercentage })),
    origin: 'manual',
    updatedAt: now,
  });

  const positionId = (assetId: string) => `e2e-pos-${assetId.replace('seed-', '')}`;
  const installments = Array.from({ length: 12 }, (_, k) => {
    const index = k + 1;
    const executed = index <= 2;
    return {
      index,
      month: monthKeyAt(index - 3),
      carryInEur: {},
      ...(executed ? { confirmedAt: now } : {}),
      lines: WEIGHTS.map((weight) => ({
        positionId: positionId(weight.assetId),
        assetId: weight.assetId,
        plannedQuantity: weight.quantity,
        priceEurAtPlan: weight.price,
        plannedAmountEur: weight.quantity * weight.price,
        status: executed ? 'executed' : 'planned',
        ...(executed ? { executedQuantity: weight.quantity, executedAmountEur: weight.quantity * weight.price } : {}),
      })),
    };
  });
  // Two months ago: the seed's portfolio minus the two installments' purchases, the cash back.
  const baselineClasses = { equity: 14940, bonds: 303, crypto: 27500, cash: 9212 };
  const planDocument = {
    userId: OWNER,
    name: 'Piano E2E',
    status: 'active',
    startMonth: monthKeyAt(-2),
    months: 12,
    liquidity: { sourceCashAssetIds: ['seed-cash'], ...liquidityFor(purchases) },
    positions: WEIGHTS.map((weight) => ({
      id: positionId(weight.assetId),
      label: weight.label,
      targetPercentage: weight.targetPercentage,
      memberAssetIds: [weight.assetId],
      buyAssetId: weight.assetId,
    })),
    disposals: [],
    baseline: {
      capturedAt: now,
      positionValuesEur: purchases
        ? Object.fromEntries(WEIGHTS.map(({ assetId }) => [positionId(assetId), 800]))
        : { [positionId('seed-vwce')]: 1540, [positionId('seed-aapl')]: 1400, [positionId('seed-btp')]: 303 },
      sourceCashEur: 9212,
      pricesEur: Object.fromEntries(WEIGHTS.map(({ assetId, price }) => [assetId, price])),
      measurement: { measuredAt: now, classNotionalEur: baselineClasses, marketBaseEur: 51955 },
    },
    installments,
    residualEur: 0,
    createdAt: now,
    updatedAt: now,
    activatedAt: now,
  };
  await write(`accumulationPlans/${PLAN_ID}`, planDocument);
  await Promise.all(
    Array.from({ length: closedPlans }, (_, k) => {
      const stopped = interrupted && k === closedPlans - 1;
      const executed = stopped ? INTERRUPTED_AFTER : installments.length;
      return write(`accumulationPlans/${closedPlanId(k + 1)}`, {
        ...planDocument, name: stopped ? LONG_PLAN_NAME : `Piano concluso ${k + 1}`, status: stopped ? 'cancelled' : 'completed', startMonth: monthKeyAt(-14 - 12 * k), closedAt: now,
        installments: installments.map((installment, i) => ({
          ...installment, month: monthKeyAt(-14 - 12 * k + i),
          ...(i === executed - 1 ? { measurement: planDocument.baseline.measurement } : {}),
          lines: installment.lines.map((line) => (i < executed
            ? { ...line, status: 'executed', executedQuantity: line.plannedQuantity, executedAmountEur: line.plannedAmountEur }
            : { ...line, status: 'planned', executedQuantity: undefined, executedAmountEur: undefined })),
        })),
      });
    }),
  );
}

/** Removes everything a shape may have written; safe to call when it is not there. */
export async function removeAccumuloFixture(): Promise<void> {
  await Promise.all([
    remove(`accumulationPlans/${PLAN_ID}`),
    remove(`modelPortfolios/${OWNER}`),
    ...Array.from({ length: MAX_CLOSED_PLANS }, (_, k) => remove(`accumulationPlans/${closedPlanId(k + 1)}`)),
    ...Array.from({ length: MAX_PURCHASES }, (_, i) => remove(`assets/${purchaseId(i + 1)}`)),
  ]);
}
