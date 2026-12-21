/**
 * «Piano dei budget» on a phone (doc/pianificazione-budget/README.md § 10.6, 25): the strip with the three figures stays
 * in view over the categories, and every control is a 44px target. Fixture and clock as in cashflow.piano.spec.ts.
 */

import { test, expect } from '@playwright/test';
import { PIANO_NOW, openPlan } from './pianoFixture';

test('the strip stays in view over the categories, and every target is 44px tall', async ({ page }) => {
  await page.clock.setFixedTime(PIANO_NOW);
  const dialog = await openPlan(page);
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  const strip = dialog.locator('[data-plan-strip]');
  await expect(strip).toContainText(/Entrate\s*36\.000/);
  await expect(strip).toContainText(/Oltre\s*2\.700/);

  await dialog.locator('[data-voice="Corso di inglese"]').scrollIntoViewIfNeeded();
  await expect(strip).toBeInViewport({ ratio: 1 });

  const small = await dialog.locator('button, [role="radio"], input').evaluateAll((nodes) =>
    nodes
      // An input inside a bordered field is measured by its field, a drawn control by itself.
      .map((node) => ({
        name: node.getAttribute('aria-label') ?? node.textContent,
        height: (node instanceof HTMLInputElement ? node.parentElement! : node).getBoundingClientRect().height,
      }))
      .filter(({ height }) => height > 0 && Math.round(height) < 44),
  );
  expect(small).toEqual([]);
});
