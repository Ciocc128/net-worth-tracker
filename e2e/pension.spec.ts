/**
 * Previdenza — desktop regressions that only a real browser can catch.
 *
 * Every figure asserted here comes from `scripts/seedPensionE2E.mts`, which the global setup writes
 * before the suite runs; when a number below looks arbitrary, that file explains why it was chosen.
 *
 * Deliberately NOT covered: anything a Vitest file already proves. `pensionSummary` decides the
 * numbers and `pensionNarrative` the words — those have unit tests. What is tested here is that the
 * page puts them in the right place, at the right size, under the right control: the verdict over
 * the tile grid, the two-row hero, the year axis beside the verdict, the ledger's months, «Come si calcola».
 *
 * The 1440 test of today's page (no closed row, no strip, the whole sentence) was seen red on
 * 2026-10-16 with `useCompactLayout` forced true.
 */

import { test, expect, type Page, type Locator } from '@playwright/test';

/**
 * Match an exact euro amount as the app prints it.
 *
 * Two traps this exists for: `Intl` separates the amount from the € with a NON-BREAKING space, and
 * a plain substring match for "821,01" also matches "1821,01". Anchored regex solves both.
 */
function euro(amount: string): RegExp {
  return new RegExp(`^${amount.replace(/[.]/g, '\\.')}[\\s\\u00a0]*€$`);
}

/** Last point of the fixture's value series — the hero figure. */
const FUND_VALUE = euro('29.800,00');
/** `valueGrowth (1.800) − contributions recorded in July (821,01)`, signed as the Dettaglio prints it. */
const MARKET_GAIN = /^\+978,99[\s ]*€$/;
/** The cumulative TWR of the fixture: Italian comma, explicit sign. */
const TWR = '+3,48%';

/** The Rendimento tile's KPI paragraph — the reading above it carries the same figure as a span. */
function twrKpi(page: Page): Locator {
  return page.getByRole('region', { name: 'Rendimento del fondo' }).getByRole('paragraph').filter({ hasText: /^\+3,48%$/ });
}

function heroValue(page: Page): Locator {
  return page.getByRole('region', { name: 'Il fondo oggi' }).getByText(FUND_VALUE);
}

async function gotoPension(page: Page): Promise<void> {
  await page.goto('/dashboard/pension');
  // The hero value is the last thing to settle; waiting on it makes every later assertion stable.
  await expect(heroValue(page)).toBeVisible({ timeout: 30_000 });
}

/** Computed pixel size of an element's font — the only way to verify the type scale really applied. */
async function fontSizePx(locator: Locator): Promise<number> {
  const raw = await locator.first().evaluate((el) => getComputedStyle(el).fontSize);
  return parseFloat(raw);
}

/**
 * Nessun frame del caricamento afferma qualcosa che la pagina non ha ancora letto.
 *
 * Polling after the fact would race the render. A MutationObserver installed before the first
 * script runs records the offending state even if it flashes for one frame. Two markers: the empty
 * state, and the reading a fund gets when the contributions have not been read («Nessun versamento
 * registrato.») — on a page that refuses to print «+0,00%» as a measure, a zero is a statement.
 */
test('never states, at any point in the load, something it has not read', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { __violations: [] as string[] });
    const record = (violation: string) => {
      const seen = (window as unknown as { __violations: string[] }).__violations;
      if (!seen.includes(violation)) seen.push(violation);
    };

    const check = () => {
      // `innerText` applies `text-transform`; both markers are sentence-case prose, so it is safe.
      const text = document.body?.innerText ?? '';
      if (text.includes('Nessun fondo pensione ancora tracciato')) record('empty-state');
      if (text.includes('Nessun versamento registrato.')) record('versamenti-non-letti');
    };

    // `document`, NOT `document.documentElement`: when `addInitScript` runs the document has just
    // been created and `documentElement` is still null — observing it throws and the observer never
    // attaches, leaving the test green because it observed nothing.
    new MutationObserver(check).observe(document, { subtree: true, childList: true, characterData: true });
  });

  await gotoPension(page);

  const violations = await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations);
  expect(violations).toEqual([]);
});

test('opens with the verdict: three causes, three numbers, the year axis beside it', async ({ page }) => {
  await gotoPension(page);

  const verdict = page.getByRole('region', { name: 'Verdetto sul fondo pensione' });
  await expect(verdict.getByRole('heading', { name: 'Il fondo sta lavorando' })).toBeVisible();
  const sentence = (await verdict.textContent())?.replace(/ /g, ' ') ?? '';
  expect(sentence).toMatch(/Il fondo di Marco vale 29\.800[\s\u00a0]*€/);
  expect(sentence).toContain(`il mercato ha reso ${TWR} (TWR)`);
  expect(sentence).toMatch(/nel 2026 il datore ha aggiunto 134[\s\u00a0]*€/);
  // The deductible 2026 contributions are 152,02 + 134,11 = 286,13 € (the TFR does not count); RAL
  // 35.000 puts them entirely in the 33% bracket (IRPEF 2026 defaults 23/28.000 · 33/50.000 · 43, F10
  // FC-IR; the 35% bracket was the 2025 one): 94,43 → «circa 94 €».
  expect(sentence).toMatch(/il fisco restituisce circa 94[\s\u00a0]*€/);

  // The verdict is the page's headline: 30px on desktop, above every tile.
  expect(await fontSizePx(verdict.getByRole('heading'))).toBe(30);
  const verdictBox = (await verdict.boundingBox())!;
  const heroBox = (await page.getByRole('region', { name: 'Il fondo oggi' }).boundingBox())!;
  expect(verdictBox.y).toBeLessThan(heroBox.y);

  // The axis sits on the verdict's row, to the right.
  const axisBox = (await page.getByRole('radiogroup', { name: 'Anno fiscale' }).boundingBox())!;
  expect(axisBox.x).toBeGreaterThan(verdictBox.x + verdictBox.width - 1);
  expect(Math.abs(axisBox.y - verdictBox.y)).toBeLessThan(40);
});

test('lays the grid out at 1440px: the hero spans two rows, Versamenti closes the second', async ({ page }) => {
  await gotoPension(page);

  const rect = async (name: string | RegExp) => (await page.getByRole('region', { name, exact: true }).boundingBox())!;
  const hero = await rect('Il fondo oggi');
  const rendimento = await rect('Rendimento del fondo');
  const annoFiscale = await rect(/^Anno fiscale 20[0-9][0-9]$/);
  const versamenti = await rect(/^Versamenti 20[0-9][0-9]$/);

  // Row 1: hero | Rendimento | Anno fiscale, on one line.
  expect(rendimento.x).toBeGreaterThan(hero.x + hero.width - 1);
  expect(annoFiscale.x).toBeGreaterThan(rendimento.x + rendimento.width - 1);
  expect(Math.abs(rendimento.y - hero.y)).toBeLessThan(2);
  expect(Math.abs(annoFiscale.y - hero.y)).toBeLessThan(2);

  // Row 2: Versamenti beside the hero's second row — the hero is as tall as both rows.
  expect(versamenti.x).toBeGreaterThan(hero.x + hero.width - 1);
  expect(versamenti.y).toBeGreaterThan(rendimento.y + rendimento.height - 1);
  expect(Math.abs(hero.y + hero.height - (versamenti.y + versamenti.height))).toBeLessThan(2);
  expect(versamenti.width).toBeGreaterThan(rendimento.width + annoFiscale.width);

  // The hero figure steps up to 54px on desktop (DESIGN.md §3); the TWR is a 22px tile KPI.
  expect(await fontSizePx(heroValue(page))).toBe(40);
  expect(await fontSizePx(twrKpi(page))).toBe(22);
});

test('the year axis governs the annual tiles and the annual clauses, and leaves the fund alone', async ({ page }) => {
  await gotoPension(page);

  const yearAxis = page.getByRole('radiogroup', { name: 'Anno fiscale' });
  await expect(yearAxis.getByRole('radio')).toHaveText(['2026', '2025']);

  // Opens on the current year.
  const annoFiscale = page.getByRole('region', { name: /^Anno fiscale 20[0-9][0-9]$/ });
  await expect(annoFiscale.getByText('Anno fiscale 2026')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Versamenti 20[0-9][0-9]$/ }).getByText('Versamenti 2026')).toBeVisible();

  await yearAxis.getByRole('radio', { name: '2025' }).click();

  await expect(annoFiscale.getByText('Anno fiscale 2025')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Versamenti 20[0-9][0-9]$/ }).getByText('Versamenti 2025')).toBeVisible();
  // The single 2025 contribution: 1.000 € voluntary, one month, the totals row of the table.
  const ledger = page.getByRole('region', { name: /^Versamenti 20[0-9][0-9]$/ });
  await expect(ledger.getByText('Un mese versato: novembre.')).toBeVisible();
  await expect(ledger.getByRole('row', { name: /^Totale 2025/ })).toContainText(/1\.000,00[\s\u00a0]*€/);

  // The verdict follows the axis for its annual clauses only: a closed year is said in the past.
  const sentence = (await page.getByRole('region', { name: 'Verdetto sul fondo pensione' }).textContent())?.replace(/ /g, ' ') ?? '';
  expect(sentence).toMatch(/nel 2025 il fisco ha restituito circa 330[\s\u00a0]*€/);
  expect(sentence).not.toContain('il datore');
  expect(sentence).toContain(`il mercato ha reso ${TWR} (TWR)`);

  // The fund's value and its return are not annual quantities — the axis must not touch them.
  await expect(heroValue(page)).toBeVisible();
  await expect(twrKpi(page)).toBeVisible();
});

test('states the return as a percentage and keeps its account behind «Come si calcola»', async ({ page }) => {
  await gotoPension(page);

  // The fixture's series sits well inside the plausible band, so a percentage is shown rather than
  // the missing-contributions warning or the idle-window note.
  const rendimento = page.getByRole('region', { name: 'Rendimento del fondo' });
  await expect(twrKpi(page)).toBeVisible();
  await expect(rendimento.getByText('non si è ancora mosso')).toBeHidden();
  // The Rendimento tile names the window it is measured on (off the axis).
  await expect(rendimento.getByText('gen 2026 →')).toBeVisible();

  // The account of the growth is one press away and nowhere else: the Dettaglio is gone (D-PD4).
  await expect(page.getByRole('button', { name: /^Dettaglio/ })).toHaveCount(0);
  await expect(page.getByText('Valore iniziale').filter({ hasText: /^Valore iniziale$/ }).and(page.locator('[role="dialog"] *'))).toHaveCount(0);

  await rendimento.getByRole('button', { name: 'Come si calcola: Rendimento' }).click();

  const account = page.getByRole('dialog').filter({ hasText: 'Valore finale' });
  await expect(account.getByText('Guadagno di mercato')).toBeVisible();
  // July's value jump is exactly the contributions recorded that month, so the market gain must
  // exclude them — the whole point of keeping the three causes apart.
  await expect(account.getByText(MARKET_GAIN)).toBeVisible();
});

test('one row per month, opened and closed from the keyboard, the delete inside it', async ({ page }) => {
  await gotoPension(page);
  const ledger = page.getByRole('region', { name: /^Versamenti 20[0-9][0-9]$/ });
  // The three June contributions are one row; the deletes are inside it.
  await expect(ledger.getByRole('button', { name: /^Elimina versamento/ })).toHaveCount(0);
  const arrow = ledger.getByRole('button', { name: 'Apri giugno 2026' });
  await expect(arrow).toHaveAttribute('aria-expanded', 'false');
  await arrow.press('Enter');
  await expect(arrow).toHaveAttribute('aria-expanded', 'true');
  await expect(ledger.getByRole('button', { name: /^Elimina versamento/ })).toHaveCount(3);

  // Armed from the keyboard, the row says the consequence; closing the month cancels it.
  const voluntary = ledger.getByRole('button', { name: /^Elimina versamento volontario/i });
  await voluntary.press('Enter');
  await expect(ledger.getByText('eliminando, il conto verrà riaccreditato')).toBeVisible();
  await arrow.press('Enter');
  await arrow.press('Enter');
  await expect(ledger.getByText('eliminando, il conto verrà riaccreditato')).toBeHidden();
});

test('keeps the primary action in the page header, above the verdict, and never scrolls sideways', async ({ page }) => {
  await gotoPension(page);

  const action = page.getByRole('button', { name: 'Registra versamento' });
  await expect(action).toBeVisible();
  const actionBox = (await action.boundingBox())!;
  const verdictBox = (await page.getByRole('region', { name: 'Verdetto sul fondo pensione' }).boundingBox())!;
  expect(actionBox.y).toBeLessThan(verdictBox.y);

  // `main` is the horizontal scroll container of the shell, not the document (doc/guide/convenzioni.md).
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    return { scrollWidth: main.scrollWidth, clientWidth: main.clientWidth };
  });
  expect(scrollWidth).toBe(clientWidth);
});

test('«Aggiorna valore» overwrites the fund from the statement, on the page, and says the trap first', async ({ page }) => {
  await gotoPension(page);

  // Two actions in the header: the overwrite is the outline one, beside the filled «Registra versamento».
  const action = page.getByRole('button', { name: 'Aggiorna valore del fondo' });
  await expect(action).toBeVisible();
  await action.click();

  const dialog = page.getByRole('dialog', { name: 'Aggiorna il valore del fondo' });
  await expect(dialog).toBeVisible();
  // The reading states the act and the trap before the field: the statement already holds the month.
  await expect(dialog).toContainText('scrivi il valore');
  await expect(dialog).toContainText('estratto');
  const field = dialog.getByLabel('Valore dall’estratto conto (€)');
  await expect(field).toHaveValue('29800');

  // Overwrite, then restore in the same test: the fixture's hero figure is what every other spec waits on.
  await field.fill('29900');
  await dialog.getByRole('button', { name: 'Aggiorna' }).click();
  await expect(dialog).toBeHidden();
  // The focus comes back to the opener although the page passes no `returnFocusTo`: the modal
  // remembers what was focused when it opened (ResponsiveModal, 2026-10-08). Seen red with the
  // fallback removed — the focus sat on `body`.
  await expect(action).toBeFocused();
  await expect(page.getByRole('region', { name: 'Il fondo oggi' }).getByText(euro('29.900,00'))).toBeVisible({ timeout: 15_000 });
  // It is a value change, never a contribution: the month keeps its three rows.
  const ledger = page.getByRole('region', { name: /^Versamenti 20[0-9][0-9]$/ });
  await ledger.getByRole('button', { name: 'Apri giugno 2026' }).click();
  await expect(ledger.getByRole('button', { name: /^Elimina versamento/ })).toHaveCount(3);

  // From desktop the header's band is the one home of the button (D-PD7): none in the tile.
  await expect(page.getByRole('region', { name: 'Il fondo oggi' }).getByRole('button', { name: 'Aggiorna valore' })).toBeHidden();
  await action.click();
  const again = page.getByRole('dialog', { name: 'Aggiorna il valore del fondo' });
  await again.getByLabel('Valore dall’estratto conto (€)').fill('29800');
  await again.getByRole('button', { name: 'Aggiorna' }).click();
  await expect(again).toBeHidden();
  await expect(heroValue(page)).toBeVisible({ timeout: 15_000 });
});

test('at 1440 the page is the page of today: no closed row, no strip, the whole sentence, one axis beside the verdict', async ({ page }) => {
  await gotoPension(page);
  await expect(page.locator('main [id$="-trigger"]')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Le cifre del verdetto' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: 'Il resto della pagina' })).toBeHidden();
  const verdict = page.getByRole('region', { name: 'Verdetto sul fondo pensione' });
  await expect(verdict.getByText(/Il fondo di Marco vale/)).toBeVisible();
  await expect(verdict.getByRole('button', { name: /^Il perché/ })).toHaveCount(0);
  // The axis is mounted twice (DESIGN.md → Page Verdict); one is visible, and it is the one beside the verdict.
  await expect(page.getByRole('radiogroup', { name: 'Anno fiscale' })).toHaveCount(1);
});
