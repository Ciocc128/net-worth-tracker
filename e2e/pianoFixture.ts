/**
 * What the «Piano dei budget» specs share: the fixture's clock, its document read and written straight on the emulator,
 * and the way into the window (scripts/seedPianoE2E.mts).
 */

import { expect, type Page } from '@playwright/test';

/** The sketches' day: December plans the next year. */
export const PIANO_NOW = new Date('2026-12-20T11:00:00Z');

const UID = 'test-user-piano';
const DOCUMENTS = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner' };

interface Value {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  mapValue?: { fields?: Fields };
  arrayValue?: { values?: Value[] };
}
type Fields = Record<string, Value>;

const number = (value: Value | undefined) => (value ? Number(value.integerValue ?? value.doubleValue) : null);

async function readFields(path: string): Promise<Fields> {
  const response = await fetch(`${DOCUMENTS}/${path}`, { headers: OWNER });
  return ((await response.json()) as { fields?: Fields }).fields ?? {};
}

async function writeFields(path: string, fields: Fields): Promise<void> {
  const response = await fetch(`${DOCUMENTS}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!response.ok) throw new Error(`The emulator refused ${path}: ${response.status}`);
}

let seededBudgets: Fields | null = null;
let seededAccess: Fields | null = null;

/** Keeps the seeded documents, to put them back between tests. */
export async function planDocument(): Promise<void> {
  seededBudgets = await readFields(`budgets/${UID}`);
  seededAccess = await readFields(`allowed-users/${UID}`);
}

export const restorePlanBudgets = () => writeFields(`budgets/${UID}`, seededBudgets!);

/** A single expense already in the calendar of the planned year; the caller removes it. */
export async function addCommitment(id: string, category: { id: string; name: string }, amount: number, day: string): Promise<void> {
  const at = { timestampValue: `${day}T00:00:00Z` };
  await writeFields(`expenses/${id}`, {
    userId: { stringValue: UID },
    type: { stringValue: 'variable' },
    categoryId: { stringValue: `piano-cat-${category.id}` },
    categoryName: { stringValue: category.name },
    currency: { stringValue: 'EUR' },
    amount: { integerValue: String(-amount) },
    date: at,
    createdAt: at,
    updatedAt: at,
  });
}
export async function removeCommitment(id: string): Promise<void> {
  await fetch(`${DOCUMENTS}/expenses/${id}`, { method: 'DELETE', headers: OWNER });
}

/** Takes the account off the list: from here the rules refuse every write, as they would a removed user. */
export async function blockWrites(): Promise<void> {
  await fetch(`${DOCUMENTS}/allowed-users/${UID}`, { method: 'DELETE', headers: OWNER });
}
export const allowWrites = () => writeFields(`allowed-users/${UID}`, seededAccess!);

/** The saved configuration, read from the emulator: the ceiling, the budgets by name and the plan of 2027. */
export async function savedPlan() {
  const fields = await readFields(`budgets/${UID}`);
  const items = fields.items?.arrayValue?.values ?? [];
  const plan = fields.yearPlans?.mapValue?.fields?.['2027']?.mapValue?.fields;
  return {
    ceiling: number(fields.overallMonthlyAmount),
    budgets: Object.fromEntries(items.map((item) => [item.mapValue!.fields!.categoryName.stringValue!, number(item.mapValue!.fields!.amount)])),
    plan: plan
      ? {
          income: number(plan.income),
          incomeSource: plan.incomeSource.stringValue,
          savingsMode: plan.savingsMode.stringValue,
          savingsValue: number(plan.savingsValue),
        }
      : null,
  };
}

/** Opens Tracciamento and the window from the mosaic's pencil, waiting for the history. */
export async function openPlan(page: Page) {
  await page.goto('/dashboard/cashflow');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  const pencil = page.getByRole('button', { name: 'Modifica il piano dei budget' }).filter({ visible: true }).first();
  // On a phone and a tablet the mosaic is a row to open.
  const row = page.locator('#trk-spese-trigger');
  await expect(pencil.or(row).first()).toBeVisible();
  if (await row.isVisible()) await row.click();
  await pencil.click();
  const dialog = page.getByRole('dialog', { name: /^Piano dei budget/ });
  await expect(dialog.getByRole('heading', { name: 'Categorie di spesa' })).toBeVisible({ timeout: 15_000 });
  return dialog;
}
