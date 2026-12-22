/**
 * Strategia with a FULL page on the base account (doc/tile-senza-buchi/README.md § 6): six classes with a
 * target, the optimizer's criteria on, twenty invented
 * instruments of value 100 each, and a model of the first N (the others stay outside it, as in a real portfolio). Written to
 * the Firestore emulator on the wire (the pattern of `accumuloFixture.ts`) and undone by `restoreStrategia`,
 * which puts the account's own settings back: the suite runs on ONE worker, so no other spec sees it.
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import { expect } from '@playwright/test';

const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const OWNER = 'test-user-1';
const SETTINGS = `assetAllocationTargets/${OWNER}`;
const MODEL = `modelPortfolios/${OWNER}`;
const MAX_INSTRUMENTS = 20;

type Json = Record<string, unknown>;

function toValue(value: unknown): Json {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  return { mapValue: { fields: toFields(value as Json) } };
}
const toFields = (object: Json): Json => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, toValue(v)]));

async function patch(path: string, fields: Json): Promise<void> {
  const res = await fetch(`${FIRESTORE}/${path}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields }) });
  expect(res.ok, `${path}: ${res.status}`).toBe(true);
}
const remove = (path: string) => fetch(`${FIRESTORE}/${path}`, { method: 'DELETE', headers: HEADERS });

const instrumentId = (i: number) => `e2e-tile-${i}`;
const CLASSES = ['equity', 'bonds', 'commodity', 'crypto', 'realestate'] as const;

const objective = (id: string, kind: string, label: string, targetValue: number, achievedValue: number): Json => ({
  id, kind, label, priority: 'medium', targetValue, achievedValue, gapPp: achievedValue - targetValue,
});

let savedSettings: Json | null = null;

export interface StrategiaShape {
  /** How many instruments of the model are one group of equivalents (AL16): the last ones, or from `groupAt`. */
  grouped?: number;
  /** The row of the tile the group starts on, from 1. */
  groupAt?: number;
  /** A small portfolio: no invented instruments, the model holds the base account's four. */
  small?: boolean;
}

const SMALL_PORTFOLIO = ['seed-vwce', 'seed-aapl', 'seed-btp', 'seed-btc'];

export async function writeStrategia(instruments: number, { grouped = 0, groupAt, small = false }: StrategiaShape = {}): Promise<void> {
  const ids = small ? SMALL_PORTFOLIO : Array.from({ length: instruments }, (_, i) => instrumentId(i));
  // Equal weights keep this order in the tile.
  const start = grouped > 1 ? (groupAt ?? ids.length - grouped + 1) - 1 : ids.length;
  const group = ids.slice(start, start + grouped);
  const units = [...ids.slice(0, start).map((id) => [id]), ...(group.length > 0 ? [group] : []), ...ids.slice(start + group.length).map((id) => [id])];
  if (!savedSettings) savedSettings = ((await (await fetch(`${FIRESTORE}/${SETTINGS}`, { headers: HEADERS })).json()) as { fields: Json }).fields;
  await patch(SETTINGS, {
    ...savedSettings,
    ...toFields({
      targets: {
        equity: { targetPercentage: 50 },
        bonds: { targetPercentage: 20 },
        commodity: { targetPercentage: 10 },
        crypto: { targetPercentage: 5 },
        realestate: { targetPercentage: 5 },
        cash: { targetPercentage: 10 },
      },
      idealAllocation: { enabled: true, classPriority: 'essential', leveragePriority: 'off', factorObjectives: [], geography: null, instrumentLimits: [], groupLimits: [] },
    }),
  });
  await Promise.all(
    Array.from({ length: MAX_INSTRUMENTS }, (_, i) =>
      small ? remove(`assets/${instrumentId(i)}`) : patch(`assets/${instrumentId(i)}`, toFields({
        userId: OWNER, ticker: `INV${i + 1}`, name: `Strumento inventato ${i + 1}`, type: 'etf', assetClass: CLASSES[i % CLASSES.length],
        currency: 'EUR', quantity: 1, currentPrice: 100, averageCost: 100, isLiquid: true, autoUpdatePrice: false,
        createdAt: new Date(), updatedAt: new Date(), lastPriceUpdate: new Date(),
      })),
    ),
  );
  await patch(MODEL, toFields({
    userId: OWNER,
    weights: units.map((unit) => ({ assetId: unit[0], ...(unit.length > 1 ? { memberAssetIds: unit } : {}), targetPercentage: 100 / units.length })),
    origin: 'optimizer',
    updatedAt: new Date(),
    optimizerSnapshot: {
      computedAt: new Date(),
      mode: 'ideal',
      settingsUsed: { enabled: true, classPriority: 'essential', leveragePriority: 'off', factorObjectives: [], geography: null, instrumentLimits: [], groupLimits: [] },
      weights: [],
      objectives: [
        objective('class:equity', 'class', 'Azioni', 50, 48),
        objective('factor:equity:Momentum', 'factor', 'Momentum', 20, 18),
        objective('factor:equity:Value', 'factor', 'Value', 20, 22),
        objective('factor:equity:Quality', 'factor', 'Quality', 10, 10),
        objective('geo:us', 'geo', 'Stati Uniti', 60, 55),
        objective('geo:europe', 'geo', 'Europa', 20, 25),
        objective('geo:em', 'geo', 'Emergenti', 20, 20),
      ],
    },
  }));
}

export async function restoreStrategia(): Promise<void> {
  if (savedSettings) await patch(SETTINGS, savedSettings);
  savedSettings = null;
  await Promise.all([remove(MODEL), ...Array.from({ length: MAX_INSTRUMENTS }, (_, i) => remove(`assets/${instrumentId(i)}`))]);
}
