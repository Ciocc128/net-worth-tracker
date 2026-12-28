/**
 * «Piano dei budget» on a phone (doc/pianificazione-budget/README.md § 10.6, 25): the strip with the three figures stays
 * in view over the categories, and every control is a 44px target. Fixture and clock as in cashflow.piano.spec.ts.
 */

import { test, expect } from '@playwright/test';
import { PIANO_NOW, addCommitment, openPlan, removeCommitment } from './pianoFixture';

test('the strip stays in view over the categories, and every target is 44px tall', async ({ page }) => {
  await page.clock.setFixedTime(PIANO_NOW);
  const dialog = await openPlan(page);
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  const strip = dialog.locator('[data-plan-strip]');
  await expect(strip).toContainText(/Entrate\s*36\.000/);
  await expect(strip).toContainText(/Oltre\s*2\.700/);

  await dialog.locator('[data-voice="Corso di inglese"]').scrollIntoViewIfNeeded();
  await expect(strip).toBeInViewport({ ratio: 1 });

  // Nothing paints over the strip at any scroll position: the pills' labels, `z-10` like it, did.
  const covered = await strip.evaluate((el) => {
    let scroller = el.parentElement!;
    while (!/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement!;
    const found = new Set<string>();
    for (let top = 0; top <= scroller.scrollHeight - scroller.clientHeight; top += 8) {
      scroller.scrollTop = top;
      const box = el.getBoundingClientRect();
      for (let x = box.left + 20; x < box.right - 20; x += 10) {
        for (let y = box.top + 2; y < box.bottom - 2; y += 4) {
          const hit = document.elementFromPoint(x, y);
          if (hit && !el.contains(hit)) found.add(hit.textContent?.slice(0, 20) || hit.tagName);
        }
      }
    }
    return [...found];
  });
  expect(covered).toEqual([]);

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

test('the note of the rows now in a series opens in its card, on a 44px target (PB3)', async ({ page }) => {
  await page.clock.setFixedTime(PIANO_NOW);
  try {
    await addCommitment('piano-pb3-8', { id: 'corso', name: 'Corso di inglese' }, 100, '2026-08-05');
    const dialog = await openPlan(page);
    const course = dialog.locator('[data-voice="Corso di inglese"]');
    const note = course.getByRole('button', { name: '1 voce a mano ora è in serie: contata una volta' });
    expect(Math.round((await note.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    await note.click();
    await expect(course).toContainText(/5 agosto 2026, 100\s*€\. Resta nella media, non nella previsione\./);
  } finally {
    await removeCommitment('piano-pb3-8');
  }
});
