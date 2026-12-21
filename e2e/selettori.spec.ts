/**
 * AR3 «selettori in tutta l'app» (doc/allocazione-revisione/README.md § 5.3, criteri 8–10; DESIGN.md → The
 * Selector-By-Role Rule), con il mouse a 1440.
 *
 * Una scelta fra 2 e 5 voci dentro un tile è `SegmentedPill size="sm"`: un `radiogroup` col suo nome, il
 * segmento DIPINTO alto 28 px e un'area di tocco di 32 px (uno pseudo-elemento, D-AR3: 28 px non è mai un
 * bersaglio, doc/guide/convenzioni.md → Accessibility). `AsideToggle` non esiste più: i pulsanti `aria-pressed` della banda
 * sono `radio`.
 *
 * Account base (`test@example.com`). Si misura la banda di Bilanciamento («Soglia di ribilanciamento»), presente
 * in ogni fixture; il mobile è in `selettori.mobile.spec.ts`.
 */

import { test, expect, type Page } from '@playwright/test';

async function openAllocazione(page: Page) {
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
}

test('la banda è un radiogroup `sm`: 28 px dipinti, 32 px colpibili col mouse', async ({ page }) => {
  await openAllocazione(page);

  const band = page.getByRole('radiogroup', { name: 'Soglia di ribilanciamento' });
  await expect(band).toBeVisible({ timeout: 30_000 });
  // Il vecchio gruppo di pulsanti `aria-pressed` non c'è più.
  await expect(page.getByRole('group', { name: 'Soglia di ribilanciamento' })).toHaveCount(0);
  await expect(band.getByRole('radio', { checked: true })).toHaveCount(1);

  const segment = band.getByRole('radio', { name: '±5%', exact: true });
  const box = (await segment.boundingBox())!;
  expect(Math.round(box.height), 'segmento dipinto').toBe(28);

  // L'area di tocco: a 2 px sopra il bordo dipinto il punto colpisce ancora il segmento (e sotto, dove la pseudo-area arriva a 2 px).
  const hit = (offset: 'top' | 'bottom', dy: number) =>
    segment.evaluate(
      (el, { offset: edge, dy: delta }) => {
        const r = el.getBoundingClientRect();
        const y = (edge === 'top' ? r.top : r.bottom) + delta;
        const target = document.elementFromPoint(r.left + r.width / 2, y);
        return target === el || el.contains(target);
      },
      { offset, dy },
    );
  expect(await hit('top', -2), '2 px sopra il bordo').toBe(true);
  expect(await hit('bottom', 1), '1 px sotto il bordo').toBe(true);
});
