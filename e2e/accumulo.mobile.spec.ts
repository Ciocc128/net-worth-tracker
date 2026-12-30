/**
 * Allocazione › Accumulo a 390px — la composizione per il telefono (2026-10-18; le regole in
 * doc/guide/accumulo.md § Composizione mobile e in DESIGN.md → Small-Screen Composition; le specifiche in
 * doc/contributi-upstream/composizione-mobile.md § 3).
 *
 * PERCHÉ ESISTE: la pagina era una pila di sei tessere aperte; ora ha il verdetto tagliato dopo la prima
 * frase («Il perché · il rientro nella banda»), una striscia di celle da pollice, LA tessera della rata del mese
 * aperta e quattro righe chiuse nell'ordine del DOM. Il solo browser può provare che le celle sono un
 * bersaglio da pollice, che aprono ciò che dicono, che i pannelli chiusi sono vuoti e `inert`, che la
 * memoria sopravvive al reload e ha la chiave DELLA SCHEDA (non quella di Bilanciamento), che nessun
 * `order-*` resta e nulla sfora `main`. Parole e aritmetica sono di Vitest
 * (`__tests__/accumulo{Summary,Narrative}.test.ts`, `accumulationNarrative.test.ts`).
 *
 * Account base (`test@example.com`) con il fixture di `e2e/accumuloFixture.ts`: un portafoglio modello e
 * UN piano attivo, la terza rata aperta. Si asserisce la STRUTTURA, mai una cifra: gli importi seguono i
 * prezzi del seed. La terza cella dipende dal fixture (una classe fuori banda o «tutte in soglia»): si
 * asserisce che dica l'una o l'altra cosa.
 */

import { test, expect, type Page } from '@playwright/test';
import { MONTH_TILE, removeAccumuloFixture, seedAccumuloFixture } from './accumuloFixture';

const TOUCH_FLOOR = 44;
const STORAGE_KEY = 'mobile-sections:allocation:accumulo';
/** Le righe con un piano attivo: Dove porta il piano sola (RU8: il modello e i criteri sono passati a Strategia, D-ST8). */
const ROW_IDS = ['acc-classi'] as const;

const trigger = (page: Page, id: string) => page.locator(`#${id}-trigger`);
const panel = (page: Page, id: string) => page.locator(`#${id}-panel`);
const stripOf = (page: Page) => page.getByRole('list', { name: 'Le cifre del verdetto' });

test.beforeAll(() => seedAccumuloFixture());
test.afterAll(removeAccumuloFixture);

async function openAccumulo(page: Page): Promise<void> {
  await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: 'Verdetto sul piano di accumulo' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('region', { name: MONTH_TILE })).toBeVisible({ timeout: 30_000 });
}

/** Elementi oltre il bordo destro di `main`, nominati (doc/guide/convenzioni.md → Tailwind Breakpoints). */
async function measureOverflow(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) throw new Error('nessun <main> nella shell della dashboard');
    const limit = main.getBoundingClientRect().left + main.clientWidth + 1;
    const offenders = Array.from(main.querySelectorAll<HTMLElement>('*'))
      .filter((el) => el.offsetWidth > 0 && !el.closest('.sr-only') && !el.closest('.overflow-x-auto') && el.getBoundingClientRect().right > limit)
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} → ${Math.round(el.getBoundingClientRect().right - limit)}px`);
    return { scrollWidth: main.scrollWidth, clientWidth: main.clientWidth, offenders };
  });
}

test.describe('Accumulo, composto per un telefono', () => {
  test('la prima schermata: tre celle da pollice, la rata del mese aperta, una riga chiusa e vuota', async ({ page }) => {
    await openAccumulo(page);

    // Le tre celle: la rata, l'investito e la classe più lontana dalla banda (o «tutte in soglia»).
    const cells = stripOf(page).getByRole('button');
    await expect(cells).toHaveCount(3);
    await expect(cells.nth(0)).toContainText(/^Rata di /);
    await expect(cells.nth(0)).toHaveAccessibleName(/, apre la rata del mese$/);
    await expect(cells.nth(1)).toContainText(/^Investito/);
    await expect(cells.nth(1)).toHaveAccessibleName(/, apre Dove porta il piano$/);
    await expect(cells.nth(2)).toContainText(/(sopra|sotto|tutte in soglia)/);
    await expect(cells.nth(2)).toHaveAccessibleName(/, apre il perché$/);
    for (let i = 0; i < 3; i++) {
      const box = (await cells.nth(i).boundingBox())!;
      expect(box.height, `cella ${i}`).toBeGreaterThanOrEqual(TOUCH_FLOOR);
    }

    // Il verdetto è tagliato: «Il perché · il rientro nella banda» chiuso, il testo del rientro nascosto.
    const why = page.getByRole('button', { name: /^Il perché · il rientro nella banda/ });
    await expect(why).toHaveAttribute('aria-expanded', 'false');

    // «Calendario», «Cambia il piano» e «Interrompi il piano» restano bersagli da pollice in LA tessera.
    const month = page.getByRole('region', { name: MONTH_TILE });
    for (const name of ['Calendario', 'Cambia il piano', 'Interrompi il piano']) {
      const box = (await month.getByRole('button', { name }).boundingBox())!;
      expect(box.height, name).toBeGreaterThanOrEqual(TOUCH_FLOOR);
    }

    // «Il resto della pagina», poi la riga chiusa: Dove porta il piano.
    await expect(page.getByRole('heading', { level: 2, name: 'Il resto della pagina' })).toBeVisible();
    const triggers = page.locator('main [id$="-trigger"]');
    await expect(triggers).toHaveCount(ROW_IDS.length);
    expect(await triggers.evaluateAll((els) => els.map((el) => el.id))).toEqual(ROW_IDS.map((id) => `${id}-trigger`));
    for (const id of ROW_IDS) {
      await expect(trigger(page, id)).toHaveAttribute('aria-expanded', 'false');
      await expect(trigger(page, id)).toHaveAttribute('aria-controls', `${id}-panel`);
      expect(await panel(page, id).evaluate((el) => ({ inert: el.hasAttribute('inert'), children: el.children.length })), id).toEqual({ inert: true, children: 0 });
    }
  });

  test('«Investito» apre Dove porta il piano e gli dà il fuoco; la terza cella apre «Il perché»', async ({ page }) => {
    await openAccumulo(page);
    await stripOf(page).getByRole('button', { name: /^Investito/ }).click();
    await expect(trigger(page, 'acc-classi')).toHaveAttribute('aria-expanded', 'true');
    await expect(trigger(page, 'acc-classi')).toBeFocused();
    await expect(page.getByRole('region', { name: 'Dove porta il piano' })).toContainText('A fine piano');
    // Sotto i 440 px il target sta sotto il nome della classe: il testo esteso è solo per chi ascolta (§ 6).
    await expect(page.locator('[data-class-row] [aria-hidden] span', { hasText: /^target \d/ }).filter({ visible: true }).first()).toBeVisible();

    await stripOf(page).getByRole('button').nth(2).click();
    await expect(page.getByRole('button', { name: /^Il perché · il rientro nella banda/ })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/tutto il piano è in banda|già in banda|fuori banda/).first()).toBeVisible();
  });

  test('la catena nomina ogni cifra, e con un piano attivo gli Ordini si aprono su Revisione (SP4)', async ({ page }) => {
    await openAccumulo(page);
    const chain = page.getByRole('navigation', { name: 'La catena dei pesi' }).getByRole('link');
    const labels = ['Target', 'Modello', 'Piano', 'Rata'];
    for (let i = 0; i < labels.length; i++) await expect(chain.nth(i).getByText(labels[i], { exact: true })).toBeVisible();

    await page.goto('/dashboard/allocation', { waitUntil: 'load' });
    await page.locator('#alloc-piano-trigger').click({ timeout: 60_000 });
    const modes = page.getByRole('radiogroup', { name: 'Tipo di piano' });
    await expect(modes.getByRole('radio', { checked: true })).toHaveText('Revisione');
    await expect(modes.getByRole('radio', { name: 'Soldi in più' })).toBeVisible();
  });

  test('«Rata di …» porta alla rata del mese, che non si chiude mai', async ({ page }) => {
    await openAccumulo(page);
    await stripOf(page).getByRole('button', { name: /^Rata di / }).click();
    const month = page.getByRole('region', { name: MONTH_TILE });
    await expect(month).toBeInViewport();
    await expect(page.locator('#acc-mese button:focus')).toHaveCount(1);
    // LA tessera non è una riga: nessun trigger dentro.
    await expect(month.locator('[id$="-trigger"]')).toHaveCount(0);
  });

  test('la riga si ricorda dopo un reload, e le chiavi delle righe passate a Strategia si ignorano', async ({ page }) => {
    await openAccumulo(page);
    // Una memoria scritta prima di RU8, con il modello e i criteri aperti.
    await page.evaluate((key) => localStorage.setItem(key, '["acc-criteri","acc-modello"]'), STORAGE_KEY);
    await page.reload({ waitUntil: 'load' });
    await expect(page.getByRole('region', { name: MONTH_TILE })).toBeVisible({ timeout: 60_000 });
    await expect(trigger(page, 'acc-classi')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#acc-modello-trigger, #acc-criteri-trigger')).toHaveCount(0);

    await trigger(page, 'acc-classi').click();
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toContain('acc-classi');
    // La memoria di Bilanciamento non si muove.
    expect(await page.evaluate(() => localStorage.getItem('mobile-sections:allocation'))).toBeNull();
    await page.reload({ waitUntil: 'load' });
    await expect(page.getByRole('region', { name: MONTH_TILE })).toBeVisible({ timeout: 60_000 });
    await expect(trigger(page, 'acc-classi')).toHaveAttribute('aria-expanded', 'true');
  });

  test('nessun order-* resta, nulla sfora main, e a 1440 le righe spariscono', async ({ page }) => {
    await openAccumulo(page);
    // Un'utility `order-*`, con o senza variante — `border-*` non lo è (letto dalla `classList`).
    const orderClasses = () =>
      page.evaluate(() =>
        [...document.querySelector('main')!.querySelectorAll('*')]
          .flatMap((el) => [...el.classList])
          .filter((name) => /^(?:[a-z-]+:)*order-/.test(name)),
      );
    expect(await orderClasses()).toEqual([]);

    // L'ordine verticale è quello del DOM: la rata del mese, poi Dove porta il piano.
    const names = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      return [...main.querySelectorAll<HTMLElement>('section.rounded-2xl')]
        .filter((el) => el.checkVisibility())
        .map((el) => ({ name: el.getAttribute('aria-label'), top: Math.round(el.getBoundingClientRect().top) }));
    });
    expect(names.map((s) => s.name)).toEqual([MONTH_TILE, 'Dove porta il piano']);
    expect(names.every((s, i) => i === 0 || s.top >= names[i - 1].top - 1), JSON.stringify(names)).toBe(true);

    await page.getByRole('button', { name: 'Apri tutte' }).click();
    await page.waitForTimeout(600);
    const open = await measureOverflow(page);
    expect(open.offenders, `elementi oltre il bordo destro di main (${open.clientWidth}px)`).toEqual([]);
    expect(open.scrollWidth).toBe(open.clientWidth);

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('main [id$="-trigger"]')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Le cifre del verdetto' })).toBeHidden();
    // A 1440 la rata del mese (7) e Dove porta il piano (5) sulla stessa riga.
    const desktop = await page.evaluate((tile) => {
      const rect = (label: string) => document.querySelector(`section[aria-label="${label}"]`)!.getBoundingClientRect();
      return { mese: rect(tile), classi: rect('Dove porta il piano') };
    }, MONTH_TILE);
    expect(desktop.classi.left, 'Dove porta il piano nella colonna destra').toBeGreaterThan(desktop.mese.right - 1);
    expect(Math.abs(desktop.classi.top - desktop.mese.top), 'Dove porta il piano alla quota della rata del mese').toBeLessThanOrEqual(1);
  });
});
