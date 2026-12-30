/**
 * AR3 «selettori in tutta l'app» a 390 px (doc/allocazione-revisione/README.md § 5.3, criteri 9 e 11).
 *
 * Al tocco ogni segmento di una pillola `sm` è alto almeno 44 px, e nessuna pillola fa scorrere la pagina
 * in orizzontale. Allocazione non ha pillole `md` (l'asse della pagina), quindi ogni `radio` visibile qui
 * è `sm`: la banda, il tipo di piano, la vista dell'Esposizione e, in Strategia, la fonte dei target.
 *
 * Account base (`test@example.com`). Si asserisce la STRUTTURA (altezza, scorrimento), mai una cifra.
 */

import { editTargets } from './strategiaEdit';
import { test, expect, type Page } from '@playwright/test';

const TOUCH_FLOOR = 44;

async function expectTouchPills(page: Page) {
  const radios = page.locator('main [role="radiogroup"] [role="radio"]:visible');
  const count = await radios.count();
  expect(count, 'almeno una pillola visibile').toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const box = (await radios.nth(i).boundingBox())!;
    expect(box.height, `segmento ${i}`).toBeGreaterThanOrEqual(TOUCH_FLOOR);
  }
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('main') as HTMLElement;
    const root = document.scrollingElement as HTMLElement;
    return { root: root.scrollWidth - root.clientWidth, main: main.scrollWidth - main.clientWidth };
  });
  expect(overflow.root, 'la pagina non scorre in orizzontale').toBeLessThanOrEqual(0);
  expect(overflow.main, '`main` non scorre in orizzontale').toBeLessThanOrEqual(0);
}

test('Allocazione › Bilanciamento: ogni pillola `sm` è da 44 px e non sfora', async ({ page }) => {
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
  await expectTouchPills(page);
});

test('Allocazione › Strategia: la fonte dei target sta nel tile ed è da 44 px', async ({ page }) => {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await editTargets(page);
  await expect(page.getByRole('radiogroup', { name: 'Da dove vengono i target' })).toBeVisible();
  await expectTouchPills(page);
  // SP5: a 390 le pillole della regola vanno a capo, nessuna opzione finisce fuori dalla vista.
  for (const name of ['Soglia della regola di ribilanciamento', 'Come ribilanci', 'Ogni quanto rivedi']) {
    const hidden = await page.getByRole('radiogroup', { name }).evaluate((group) => group.scrollWidth - group.clientWidth);
    expect(hidden, name).toBeLessThanOrEqual(1);
  }
});
