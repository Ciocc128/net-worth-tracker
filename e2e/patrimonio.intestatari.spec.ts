/**
 * La terza riga di Patrimonio con «Intestatari» (doc/tile-senza-buchi/README.md § 5, D-TL24): a 1440 e a 1920 ogni persona elenca
 * ciò che possiede di più grande, quanto ce ne sta accanto a Classi e Guadagno, e nessuno dei tre tile resta mezzo vuoto. Le righe
 * mostrate più «e altri N» sono tutto quello che la persona ha.
 *
 * Account base: la famiglia di due persone, i loro asset e quelli in più si scrivono qui e si tolgono alla fine, mai con una
 * nuova semina. Nomi e importi inventati e tondi.
 */
import { test, expect, type Page } from '@playwright/test';
import { remove, write } from './accumuloFixture';
import { expectNoHoles } from './noHoles';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const GRID = 'patrimonio-grid';
const LIST = 'Patrimonio per intestatario';
const MEMBERS = [{ id: 'e2e-own-ornitorinco', name: 'Ornitorinco' }, { id: 'e2e-own-fenicottero', name: 'Fenicottero' }];
/** Conti e Operazioni stanno nella prima riga e hanno la loro prova (`patrimonio.senza-buchi.spec.ts`). */
const FIRST_ROW = ['Conti', 'Operazioni del mese'];
const CLASSES = ['commodity', 'trendFollowing', 'carry'] as const;
const MAX_ASSETS = 9;
const assetId = (n: number) => `e2e-own-asset-${n}`;

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return { db: getFirestore(app), FieldValue };
}

/** `extra` strumenti in più di quelli del seme, a turno di Ornitorinco, di Fenicottero e in comune. */
async function seedAssets(extra: number) {
  const now = new Date();
  await clearAssets();
  await Promise.all(
    Array.from({ length: extra }, (_, n) =>
      write(`assets/${assetId(n)}`, {
        userId: UID, ticker: `OWN${n}`, name: `Strumento inventato ${n + 1}`, type: 'etf', assetClass: CLASSES[n % CLASSES.length], currency: 'EUR', quantity: 10,
        currentPrice: 500 + n * 100, averageCost: 400, isLiquid: true, autoUpdatePrice: false, ownerMemberId: MEMBERS[n % 3]?.id, createdAt: now, updatedAt: now, lastPriceUpdate: now,
      }),
    ),
  );
  // Classi e Guadagno leggono il riepilogo salvato: senza, si ricalcola sugli asset scritti qui.
  await remove(`dashboardOverviewSummaries/${UID}`);
}
const clearAssets = () => Promise.all(Array.from({ length: MAX_ASSETS }, (_, n) => remove(`assets/${assetId(n)}`)));

let restore: () => Promise<unknown> = async () => {};

test.setTimeout(120_000);
test.beforeAll(async () => {
  const { db, FieldValue } = await admin();
  const settings = db.collection('assetAllocationTargets').doc(UID);
  const btc = db.collection('assets').doc('seed-btc');
  const before = (await settings.get()).data() ?? {};
  await settings.set({ familyMembers: MEMBERS }, { merge: true });
  await btc.update({ ownerMemberId: MEMBERS[0].id });
  restore = () => Promise.all([
    settings.set({ familyMembers: 'familyMembers' in before ? before.familyMembers : FieldValue.delete() }, { merge: true }),
    btc.update({ ownerMemberId: FieldValue.delete() }),
  ]);
});
test.afterAll(async () => {
  await restore();
  await clearAssets();
  await remove(`dashboardOverviewSummaries/${UID}`);
});

async function visit(page: Page, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: 'Verdetto del patrimonio' })).toBeVisible({ timeout: 90_000 });
}

/** Per persona: quante righe si vedono e quante ne dichiara la riga di chiusura. */
async function groups(page: Page) {
  const list = page.getByRole('list', { name: LIST }).filter({ visible: true });
  return list.getByRole('listitem').evaluateAll((items) =>
    items.map((item) => {
      const closing = (item as HTMLElement).innerText.match(/^(?:(\d+) asset|e altri (\d+)|(e un altro))$/m);
      return { listed: item.querySelectorAll('[data-fill-row]').length, left: closing ? Number(closing[1] ?? closing[2] ?? 1) : 0 };
    }),
  );
}

for (const extra of [0, 1, 9]) {
  test(`nessun buco nella terza riga con ${extra} strumenti in più, e i conti tornano`, async ({ page }) => {
    await seedAssets(extra);
    const { db } = await admin();
    const held = (await db.collection('assets').where('userId', '==', UID).get()).docs.filter((doc) => doc.data().quantity !== 0).length;
    for (const width of [1440, 1920]) {
      await visit(page, width);
      const tiles = await expectNoHoles(page, GRID, `${extra} in più a ${width}`, { columns: 4, outOfRows: extra === 0 ? [...FIRST_ROW, 'Classi'] : FIRST_ROW });
      const row = ['Classi', 'Guadagno sul costo', 'Intestatari'].map((label) => tiles.find((tile) => tile.label === label)!);
      expect(new Set(row.map((tile) => tile.height)).size).toBe(1);
      // Con i soli asset del seme le classi sono cinque, tutte a schermo: Classi ha finito le righe (D-TL9).
      if (extra === 0) await expect(page.getByRole('region', { name: 'Classi', exact: true }).locator('.divide-y > div')).toHaveCount(5);
      const people = await groups(page);
      expect(people.reduce((sum, person) => sum + person.listed, 0)).toBeGreaterThan(0);
      // Un nome tagliato si legge per intero passandoci sopra.
      const names = await page.getByRole('list', { name: LIST }).filter({ visible: true }).locator('[data-fill-row] > span:first-child').evaluateAll((spans) => spans.map((span) => [span.getAttribute('title'), span.textContent]));
      for (const [title, text] of names) expect(title).toBe(text);
      // Nessun asset è diviso: ognuno sta in un gruppo solo.
      expect(people.reduce((sum, person) => sum + person.listed + person.left, 0)).toBe(held);
    }
  });
}

test('sotto desktop restano le righe con la barra; allargando, la riga è quella di chi apre la pagina larga', async ({ page }) => {
  await seedAssets(3);
  await visit(page, 1440);
  const options = { columns: 4, outOfRows: FIRST_ROW };
  const direct = await expectNoHoles(page, GRID, 'aperta a 1440', options);
  const people = await groups(page);

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.locator('#patrimonio-intestatari-trigger').click();
  const panel = page.locator('#patrimonio-intestatari-panel');
  await expect(panel.getByText('Ornitorinco', { exact: true })).toBeVisible();
  await expect(panel.locator('[data-fill-row]')).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await expectNoHoles(page, GRID, 'stretta e riallargata', options)).toEqual(direct);
  expect(await groups(page)).toEqual(people);
});
