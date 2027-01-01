/**
 * Allocazione — quello che solo un layout vero può dire, a 1440px.
 *
 * PERCHÉ ESISTE: fino al 2026-09-21 questa pagina era l'unica con un verdetto su tessere senza
 * NESSUNA spec (doc/guide/allocazione.md → Per-page blind spots), e la critique di quel giorno ha
 * misurato sul mirror tre difetti che né Vitest né `tsc` possono vedere:
 *  1. «Dettaglio» stava a 41 Tab dall'inizio pagina, perché i tre gruppi di `AsideToggle` e le due
 *     liste erano 27 stop dentro `main`;
 *  2. l'`aria-label` della riga di Per classe SOSTITUIVA il contenuto, quindi un lettore di schermo
 *     sentiva otto nomi di classe e nessuna cifra — e la tessera È la tabella dati della pagina;
 *  3. le sotto-righe stampavano una percentuale della CLASSE nella stessa colonna in cui la riga di
 *     classe stampa una percentuale del portafoglio, sotto un'unica intestazione.
 *
 * …e un quarto, che il modo aperto di default non nominava mai uno strumento: «vendi N € di azioni»
 * non è un ordine che qualcuno possa portare a un broker.
 *
 * REGRESSION GUARD, tutti visti rossi rompendo una cosa alla volta (roving focus tolto da
 * `AsideToggle` e da `RankedRows`; `tabIndex` esplicito tolto; `aria-label` rimesso sulla riga; il
 * sotto-occhiello tolto; la discesa tolta dal `PlanView`). Il 2026-10-16: `useCompactLayout` forzato a
 * vero (le righe chiuse e la striscia a 1440) per il test della pagina di oggi.
 *
 * Account base (`test@example.com`): target 60/30/10 su azioni, obbligazioni e criptovalute, due
 * sotto-target su equity (World 80 / Single Stock 20, aggiunti al seed il 2026-09-21 perché senza
 * di essi nessuna classe si apre e i piani non hanno un livello sotto la classe), più un conto e
 * una casa che nessun target nomina. Gli importi dipendono dai prezzi del seed e dal mese in cui
 * gira la suite, quindi si asserisce la STRUTTURA e l'aritmetica di ciò che è stampato, mai una cifra.
 *
 * NON copre la ritenuta sulle vendite: la sua stima richiede basi di costo in euro e un'aliquota
 * per strumento, che il fixture base non porta. Quella è coperta da Vitest (`allocazioneSummary` →
 * «estimatePlanSaleTax») e, il 2026-09-21, dall'evidenza sul mirror.
 */

import { editRule, editTargets } from './strategiaEdit';
import { test, expect, type Page } from '@playwright/test';

async function openAllocazione(page: Page) {
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('section[aria-label="Allocazione per classe"]')).toBeVisible({ timeout: 30_000 });
}

/** La scheda «Accumulo» (A1, doc/pac-ottimizzatore § RV1): il piano e il suo mese (RU8: il modello e i criteri sono in Strategia). */
async function openAccumulo(page: Page) {
  await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: 'Verdetto sul piano di accumulo' })).toBeVisible({ timeout: 60_000 });
}

/** La scheda «Strategia» (RU8, doc/allocazione-strategia/README.md): Target per classe, Portafoglio modello, Criteri del modello. */
async function openStrategia(page: Page, hash = '') {
  await page.goto(`/dashboard/allocation?tab=strategia${hash}`, { waitUntil: 'load' });
  await expect(page.locator('section[aria-label="Target per classe"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('section[aria-label="Portafoglio modello"]')).toBeVisible({ timeout: 30_000 });
}

/** Ogni nodo interattivo raggiungibile con Tab, in ordine, fino a un tetto. */
async function tabWalk(page: Page, limit = 80): Promise<string[]> {
  const walk: string[] = [];
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      return `${el.tagName}:${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}`;
    });
    if (stop === null) break;
    walk.push(stop);
  }
  return walk;
}

test('una lista di controlli dello stesso tipo è UNO stop di Tab, non N', async ({ page }) => {
  await openAllocazione(page);

  // Nessun click prima del giro: un click su `body` sposta l'inizio della sequenza oltre il salta-contenuto.
  const walk = await tabWalk(page);

  // I quattro pulsanti della banda e i tre modi del Piano sono due gruppi `AsideToggle`: dentro
  // ciascuno si entra una volta sola e ci si muove con le frecce. Le quattro celle della catena sono
  // quattro link, uno stop ciascuno.
  const bandStops = walk.filter((stop) => /±2%|±5%|5\/25|Personalizza/.test(stop));
  const planStops = walk.filter((stop) => /Revisione|Versa|Preleva/.test(stop));
  const chainStops = walk.filter((stop) => /^A:(Target per classe|Portafoglio modello|Piano di accumulo|Rata (di|del) .+):/.test(stop));
  expect(bandStops, 'la banda deve essere uno stop solo').toHaveLength(1);
  expect(planStops, 'i modi del Piano devono essere uno stop solo').toHaveLength(1);
  expect(chainStops, 'le quattro celle della catena').toHaveLength(4);

  // …e il giro deve comunque ARRIVARE in fondo alla pagina: una lista che sparisce dall'ordine di
  // focus supererebbe le asserzioni di sopra senza essere raggiungibile. L'Esposizione è una riga
  // chiusa anche a 1440 (D-ST7): il suo bottone è nel giro, le sue viste no finché non si apre.
  expect(walk.some((stop) => /Dettaglio/i.test(stop)), '«Dettaglio» deve restare raggiungibile').toBe(true);
  expect(walk.filter((stop) => /Titoli|Settori|Emittenti/.test(stop)), 'le viste di una riga chiusa').toHaveLength(0);

  // Aperta, le tre viste dell'Esposizione sono UNO stop dopo il suo bottone.
  await page.locator('#alloc-esposizione-trigger').click();
  await expect(page.getByRole('radiogroup', { name: "Vista dell'esposizione" })).toBeVisible({ timeout: 30_000 });
  const opened = await tabWalk(page, 12);
  expect(opened.filter((stop) => /Titoli|Settori|Emittenti/.test(stop)), "le viste dell'Esposizione devono essere uno stop solo").toHaveLength(1);
});

test('le frecce muovono dentro un gruppo, e il Tab successivo lo lascia', async ({ page }) => {
  await openAllocazione(page);

  const band = page.getByRole('radiogroup', { name: 'Soglia di ribilanciamento' });
  await band.getByRole('radio', { name: '±2%', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(band.getByRole('radio', { name: '±5%', exact: true })).toBeFocused();
  await page.keyboard.press('End');
  await expect(band.getByRole('radio', { name: 'Personalizza', exact: true })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(band.getByRole('radio', { name: '±2%', exact: true })).toBeFocused();

  // Uscire dal gruppo costa un Tab, non quattro.
  await page.keyboard.press('Tab');
  await expect(band.getByRole('radio', { name: '±5%', exact: true })).not.toBeFocused();
  await expect(band.getByRole('radio', { name: '5/25', exact: true })).not.toBeFocused();
});

test('la riga di Per classe annuncia le sue cifre, non solo il nome della classe', async ({ page }) => {
  await openAllocazione(page);

  const row = page.locator('section[aria-label="Allocazione per classe"] [role="button"]').first();
  await expect(row).toBeVisible();

  // Il nome accessibile di un `role="button"` SOSTITUISCE il contenuto quando è un `aria-label`:
  // qui non deve essercene uno, così quello che il lettore sente è la riga stessa.
  expect(await row.getAttribute('aria-label'), 'un aria-label qui cancella percentuali e gap').toBeNull();
  const name = await row.evaluate((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
  expect(name, 'la riga deve portare una percentuale').toMatch(/\d+,\d%/);
  expect(name, "la riga deve portare l'euro del gap").toMatch(/€/);
  // …e il verso dell'apertura resta annunciato, sul chevron.
  expect(name).toMatch(/Espandi|Comprimi/);
});

test('aprire una classe dichiara che le sotto-righe sono percentuali della CLASSE', async ({ page }) => {
  await openAllocazione(page);

  const tile = page.locator('section[aria-label="Allocazione per classe"]');
  const subHeader = tile.getByText('% della classe · target · gap');
  const expandable = tile.locator('[role="button"][aria-expanded]');
  test.skip((await expandable.count()) === 0, 'il fixture non ha classi con sottocategorie');

  await expandable.first().click();
  await expect(subHeader.first()).toBeVisible();
});

test('la pagina non scorre di lato, misurato sugli elementi e non sul contenitore', async ({ page }) => {
  await openAllocazione(page);

  const overflow = await page.evaluate(() => {
    // `main` è lo scroller orizzontale (la shell clippa a `SidebarInset`), quindi il documento
    // misura sempre 0: doc/guide/convenzioni.md → Tailwind Breakpoints.
    const main = document.querySelector('main')!;
    const right = main.getBoundingClientRect().left + main.clientWidth;
    const offenders: string[] = [];
    for (const el of Array.from(main.querySelectorAll<HTMLElement>('*'))) {
      // Una tabella `sr-only` è clippata a 1px ma le sue celle tengono i rettangoli: 69 falsi
      // colpevoli su Storico prima che fossero escluse.
      if (el.closest('.sr-only')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.right > right + 1) offenders.push(el.className?.toString().slice(0, 60) || el.tagName);
    }
    return { scrollWidth: main.scrollWidth, clientWidth: main.clientWidth, offenders };
  });

  expect(overflow.scrollWidth).toBe(overflow.clientWidth);
  expect(overflow.offenders).toEqual([]);
});

test('a 1440 la pagina è quella di oggi: Esposizione e Previdenza chiuse, nessuna striscia del verdetto, il verdetto in due frasi', async ({ page }) => {
  await openAllocazione(page);
  // Solo Esposizione (e Previdenza, se c'è un fondo) sono righe chiuse anche a 1440 (D-ST7): Bilanciamento,
  // Per classe e Ordini restano tessere aperte; nessuna riga si ricorda a desktop.
  const triggers = await page.locator('main [id$="-trigger"]').evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(triggers.filter((id) => id !== 'alloc-esposizione-trigger' && id !== 'alloc-previdenza-trigger')).toEqual([]);
  await expect(page.locator('#alloc-esposizione-trigger')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('list', { name: 'Le cifre del verdetto' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: 'Il resto della pagina' })).toBeHidden();
  // Dal 2026-10-15 la deriva è una frase e i prossimi soldi la seguono con un punto, anche a 1440
  // (il taglio del telefono vuole un punto fermo, 2026-09-27): «…meno. Con 1000 € in più compreresti…».
  const verdict = page.getByRole('region', { name: "Verdetto sull'allocazione" });
  await expect(verdict).toContainText(/\. Con 1\.?000[\s ]*€ in più compreresti/);
  await expect(verdict).not.toContainText(/; con 1000/);
  // Il valore del KPI «Fuori posizione» è intero a 1440: nulla è sollevato.
  const bilanciamento = page.getByRole('region', { name: "Bilanciamento dell'allocazione" });
  await expect(bilanciamento.getByText('Fuori posizione', { exact: true }).locator('xpath=following-sibling::p[1]')).toBeVisible();
  // RB1 (D-RB6): nessun punteggio; l'anello conta le classi in banda e il KPI dice «Fuori banda».
  // Two checks, not `heading.or(verdict)`: the band's sr-only <h1> and the verdict are both there, and a locator
  // that resolves to two elements fails strict mode before it reads any text.
  await expect(verdict).not.toContainText(/Allineato al/);
  await expect(page.getByRole('heading', { level: 1 }).first()).not.toContainText(/Allineato al/);
  await expect(bilanciamento.getByTestId('band-ring').getByRole('img').first()).toHaveAccessibleName(/in banda/);
  await expect(bilanciamento.getByText('Fuori banda', { exact: true })).toBeVisible();
});

test('a 1440 Accumulo è il piano e basta: nessuna riga chiusa, il verdetto intero, niente modello né criteri', async ({ page }) => {
  await openAccumulo(page);
  // Il fixture base non ha un piano: lo stato vuoto ha il suo verdetto, senza taglio («Il perché») né celle.
  await expect(page.locator('main [id$="-trigger"]')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Le cifre del verdetto' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: 'Il resto della pagina' })).toBeHidden();
  await expect(page.getByRole('button', { name: /^Il perché/ })).toHaveCount(0);
  // Il modello e i criteri sono passati a Strategia (D-ST8).
  await expect(page.locator('section[aria-label="Portafoglio modello"]')).toHaveCount(0);
  await expect(page.locator('section[aria-label="Criteri del modello"]')).toHaveCount(0);
  // «Apri il portafoglio modello» porta al blocco 2 di Strategia.
  await page.getByRole('link', { name: 'Apri il portafoglio modello' }).click();
  await expect(page).toHaveURL(/tab=strategia#portafoglio-modello$/);
  await expect(page.locator('section[aria-label="Portafoglio modello"]')).toBeInViewport({ timeout: 30_000 });
});

test.describe('Strategia e la catena dei pesi (RU8)', () => {
  test('la catena è sotto le schede su tutte e tre, tinge le celle della scheda, porta dove si cambia', async ({ page }) => {
    await openAllocazione(page);
    const chain = page.getByRole('navigation', { name: 'La catena dei pesi' });
    await expect(chain.getByRole('link')).toHaveCount(4);
    // Su Bilanciamento nessun link porta alla scheda aperta.
    await expect(chain.locator('a[aria-current="page"]')).toHaveCount(0);
    await expect(chain.getByRole('link', { name: /^Target per classe: .*Apri Strategia$/ })).toBeVisible();

    await chain.getByRole('link', { name: /^Target per classe/ }).click();
    await expect(page).toHaveURL(/tab=strategia#target$/);
    await expect(page.locator('section[aria-label="Target per classe"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('navigation', { name: 'La catena dei pesi' }).locator('a[aria-current="page"]')).toHaveCount(2);

    await page.getByRole('navigation', { name: 'La catena dei pesi' }).getByRole('link', { name: /^Piano di accumulo/ }).click();
    await expect(page.getByRole('region', { name: 'Verdetto sul piano di accumulo' })).toBeVisible({ timeout: 30_000 });
  });

  test('AR2: schede Bilanciamento · Strategia · Accumulo, catena senza numeri e bassa', async ({ page }) => {
    await openAllocazione(page);
    const tabs = page.getByRole('tab');
    await expect(tabs.filter({ hasText: /^(Bilanciamento|Strategia|Accumulo)$/ })).toHaveText(['Bilanciamento', 'Strategia', 'Accumulo']);
    const chain = page.getByRole('navigation', { name: 'La catena dei pesi' });
    await expect(chain).not.toContainText(/passo/i);
    const height = await chain.locator('li').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(height).toBeLessThanOrEqual(68);
  });

  test('Bilanciamento non ha più «Modifica target»: la matita di Per classe porta a Strategia', async ({ page }) => {
    await openAllocazione(page);
    await expect(page.getByRole('link', { name: 'Modifica target', exact: true })).toHaveCount(0);
    await page.locator('section[aria-label="Allocazione per classe"]').getByRole('link', { name: 'Modifica i target per classe' }).click();
    await expect(page).toHaveURL(/tab=strategia#target$/);
    await expect(page.locator('section[aria-label="Target per classe"]')).toBeVisible({ timeout: 30_000 });
  });

  test('cambiare un target accende il pallino e la barra; «Annulla» rilegge e non scrive', async ({ page }) => {
    await openStrategia(page);
    await editTargets(page);
    const tile = page.locator('section[aria-label="Target per classe"]');
    await expect(page.getByRole('region', { name: 'Target non salvati' })).toHaveCount(0);
    const crypto = tile.getByRole('textbox', { name: 'Target Criptovalute' });
    const before = await crypto.inputValue();
    await crypto.fill(String(Number(before) + 5));
    const bar = page.getByRole('region', { name: 'Target non salvati' });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Salva i target' })).toBeVisible();
    // AR1: la barra è centrata nella pagina (centro della barra = centro di <main> ± 1 px).
    const barBox = await bar.boundingBox();
    const mainBox = await page.locator('#page-main').boundingBox();
    expect(Math.abs(barBox!.x + barBox!.width / 2 - (mainBox!.x + mainBox!.width / 2))).toBeLessThanOrEqual(1);
    // Passare a Bilanciamento e tornare non perde la bozza: la bozza è della pagina.
    await page.getByRole('tab', { name: /Bilanciamento/ }).click();
    await page.getByRole('tab', { name: /Strategia/ }).click();
    await expect(page.locator('section[aria-label="Target per classe"]').getByRole('textbox', { name: 'Target Criptovalute' })).toHaveValue(String(Number(before) + 5));
    await page.getByRole('region', { name: 'Target non salvati' }).getByRole('button', { name: 'Annulla' }).click();
    await editTargets(page);
    await expect(page.locator('section[aria-label="Target per classe"]').getByRole('textbox', { name: 'Target Criptovalute' })).toHaveValue(before);
    await expect(page.getByRole('region', { name: 'Target non salvati' })).toHaveCount(0);
  });

  test('D-SP5: Strategia si legge; «Modifica» mostra i campi e l’effetto, «Chiudi» li toglie', async ({ page }) => {
    await openStrategia(page);
    const tile = page.locator('section[aria-label="Target per classe"]');
    await expect(tile.getByRole('columnheader')).toHaveText(['Classe', 'Target', 'Banda', 'Oggi', 'Modello']);
    await expect(page.getByTestId('strategia-grid').getByRole('textbox')).toHaveCount(0);
    await expect(page.locator('section[aria-label="Effetto dei target"]')).toHaveCount(0);
    await editRule(page);
    await expect(tile.getByRole('textbox', { name: 'Target Azioni' })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Come ribilanci' })).toBeVisible();
    await expect(page.locator('section[aria-label="Effetto dei target"]')).toBeVisible();
    await tile.getByRole('button', { name: 'Chiudi', exact: true }).click();
    await expect(page.getByTestId('strategia-grid').getByRole('textbox')).toHaveCount(0);
    await expect(tile.getByRole('button', { name: 'Modifica i target' })).toBeFocused();
  });

  test('AR1: il bottone dei criteri è attivo anche senza criteri salvati', async ({ page }) => {
    await openStrategia(page);
    const tile = page.locator('section[aria-label="Criteri del modello"]');
    await expect(tile.getByRole('button', { name: /^(Accendi|Modifica) i criteri$/ })).toBeEnabled();
  });

  test('«Salva i target» con un totale sotto 100 non scrive e dice dove', async ({ page }) => {
    await openStrategia(page);
    await editTargets(page);
    const tile = page.locator('section[aria-label="Target per classe"]');
    // La fonte «A mano»: Azioni e Obbligazioni scrivibili.
    await tile.getByRole('radio', { name: 'A mano' }).click();
    await tile.getByRole('textbox', { name: 'Target Azioni' }).fill('0');
    await tile.getByRole('textbox', { name: 'Target Obbligazioni' }).fill('0');
    await expect(tile).toContainText('Le classi sommano');
    await page.getByRole('region', { name: 'Target non salvati' }).getByRole('button', { name: 'Salva i target' }).click();
    await expect(page.getByRole('region', { name: 'Target non salvati' })).toContainText('mancano');
    await page.getByRole('region', { name: 'Target non salvati' }).getByRole('button', { name: 'Annulla' }).click();
  });

  test('«Salva i target» con un gruppo che non somma 100 non scrive e porta il fuoco sul campo', async ({ page }) => {
    // Moved from e2e/settings.spec.ts with the targets (RU8): the same guard, now on Strategia's bar.
    await openStrategia(page);
    await editTargets(page);
    const tile = page.locator('section[aria-label="Target per classe"]');

    // Switch Azioni's subcategories on (80 + 20, valid), break the sum inside the group, then CLOSE it.
    await tile.getByRole('button', { name: /^Apri sottocategorie di Azioni/ }).click();
    await page.locator('#toggle-equity').click();
    const firstSubPct = page.locator('input[id^="target-equity-sub-"][id$="-pct"]').first();
    await firstSubPct.fill(String(Number(await firstSubPct.inputValue()) - 10));
    await tile.getByRole('button', { name: /^Chiudi sottocategorie di Azioni/ }).click();

    // Closed, the class row still says it: the sum is ON the row and in its name.
    await expect(tile.getByRole('button', { name: /^Apri sottocategorie di Azioni \(sommano 90/ })).toBeVisible();
    await expect(tile).toContainText(/Le sottocategorie di Azioni sommano 90\s?% invece del 100\s?%/);

    const bar = page.getByRole('region', { name: 'Target non salvati' });
    await bar.getByRole('button', { name: 'Salva i target' }).click();
    await expect(tile.getByRole('button', { name: /^Chiudi sottocategorie di Azioni/ })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id ?? ''))
      .toMatch(/^target-equity-sub-\d+-pct$/);

    await bar.getByRole('button', { name: 'Annulla' }).click();
    await expect(bar).toHaveCount(0);
  });

  test('il vecchio indirizzo di Impostazioni porta a Strategia', async ({ page }) => {
    await page.goto('/dashboard/settings?tab=allocazione', { waitUntil: 'load' });
    await expect(page).toHaveURL(/\/dashboard\/allocation\?tab=strategia#target$/, { timeout: 60_000 });
    await expect(page.locator('section[aria-label="Target per classe"]')).toBeVisible({ timeout: 60_000 });
  });
});

/**
 * «Calcola il modello dai criteri» › «Vendere poco» (fork, 2026-09-27, doc/weight-optimizer-targeted-ate.md
 * §11.2). The base account has no ideal allocation, so this block turns one on for the duration —
 * classes only, no geography — and removes the field afterwards. With targets 60/30/10 against a
 * portfolio that is mostly Bitcoin (bought at 38.000, now 55.000), «Partire da zero» sells Bitcoin and pays
 * tax: the mode must sell nothing at cap 0, and a «Non vendere» tick must take Bitcoin out of sale.
 * Apple is in dollars with no EUR cost basis: its box is ticked and disabled (§3, `null` = unknown).
 *
 * REGRESSION GUARD, seen red once each: the lock ignored (`applyTargetedLocks` returning every
 * candidate as sellable — Bitcoin stays in sale), and the tax column dropped from the table.
 */
test.describe('Calcola il modello dai criteri › Vendere poco', () => {
  const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
  const SETTINGS_URL = `${FIRESTORE}/assetAllocationTargets/test-user-1?updateMask.fieldPaths=idealAllocation`;
  const PROFILES_ROUTE = '**/api/portfolio/instrument-profiles?*';
  const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

  test.beforeAll(async () => {
    const idealAllocation = {
      mapValue: {
        fields: {
          enabled: { booleanValue: true },
          classPriority: { stringValue: 'essential' },
          leveragePriority: { stringValue: 'off' },
          factorObjectives: { arrayValue: {} },
          geography: { nullValue: null },
          instrumentLimits: { arrayValue: {} },
          groupLimits: { arrayValue: {} },
        },
      },
    };
    const res = await fetch(SETTINGS_URL, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: { idealAllocation } }) });
    expect(res.ok).toBe(true);
  });

  test.afterAll(async () => {
    // An update mask naming a field the body omits deletes that field.
    await fetch(SETTINGS_URL, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: {} }) });
  });

  test('cap 0 sells nothing taxed; «Non vendere» takes a row out of sale', async ({ page }) => {
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(PROFILES_ROUTE, async (route) => {
      await released;
      await route.continue();
    });
    await openStrategia(page);
    const tile = page.locator('section[aria-label="Portafoglio modello"]');
    await tile.getByRole('button', { name: 'Calcola dai criteri' }).click();
    const dialog = page.getByRole('dialog', { name: 'Calcola il modello dai criteri' });
    await expect(dialog).toBeVisible();

    // D-SP6: two ways, no amount, and the result is there without asking.
    await expect(dialog.getByRole('radio')).toHaveText(['Partire da zero', 'Vendere poco']);
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    // The rows are there while the first read is still held back (§9.3), and nothing can be saved on them.
    await expect(dialog.locator('tbody tr', { has: page.getByText('Bitcoin', { exact: true }) })).toBeVisible();
    await expect(dialog.getByText('Carico i profili degli strumenti…')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Salva il modello' })).toBeDisabled();
    release();
    await expect(dialog.getByRole('region', { name: 'Risultato' })).toContainText(/Classi in banda\s*\d+ su \d+/, { timeout: 60_000 });

    await dialog.getByRole('radio', { name: 'Vendere poco' }).click();
    await expect(dialog.getByLabel('Tasse massime (€)')).toBeVisible();

    // Each row has its box; Apple's is forced.
    const row = (name: string) => dialog.locator('tbody tr', { has: page.getByText(name, { exact: true }) });
    await expect(row('Bitcoin')).toBeVisible();
    await expect(row('Apple Inc.').getByRole('checkbox')).toBeDisabled();
    await expect(row('Apple Inc.').getByRole('checkbox')).toBeChecked();
    await expect(row('Bitcoin').getByRole('checkbox')).not.toBeChecked();

    const taxCell = (name: string) => row(name).locator('td').last();

    // Cap empty = 0: no taxed sale — every tax cell is «—» or «0,00 €», and the total says so.
    await expect(dialog.getByText(/^(Nessuna vendita|Vendi .*paghi circa 0\s€)/)).toBeVisible({ timeout: 60_000 });
    for (const cell of await dialog.locator('tbody tr td:last-child').allTextContents()) {
      expect(cell.replace(/\s/g, ' ')).toMatch(/^(—|0,00 €)$/);
    }

    // A cap no sale reaches: Bitcoin is sold, with its tax on the row.
    await dialog.getByLabel('Tasse massime (€)').fill('100000');
    await expect(dialog.getByText(/il tetto di 100\.000\s€ non limita le vendite/)).toBeVisible();
    await expect(taxCell('Bitcoin')).not.toHaveText('—');
    await expect(taxCell('Bitcoin')).not.toHaveText(/^0,00/);

    // «Non vendere» on Bitcoin: the row is no longer in sale.
    await row('Bitcoin').getByRole('checkbox').click();
    await expect(row('Bitcoin').getByRole('checkbox')).toBeChecked();
    await expect(taxCell('Bitcoin')).toHaveText('—');
  });

  test('a failed read of the profiles offers no weights to save, and a retry does', async ({ page }) => {
    let failing = true;
    await page.route(PROFILES_ROUTE, (route) => (failing ? route.fulfill({ status: 500, body: '{}' }) : route.continue()));
    await openStrategia(page);
    await page.locator('section[aria-label="Portafoglio modello"]').getByRole('button', { name: 'Calcola dai criteri' }).click();
    const dialog = page.getByRole('dialog', { name: 'Calcola il modello dai criteri' });
    await expect(dialog.getByText('Profili strumenti · lettura fallita')).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByRole('button', { name: 'Salva il modello' })).toBeDisabled();
    failing = false;
    // Offline the read is held, not running: the window says so and goes on by itself.
    await page.context().setOffline(true);
    await dialog.getByRole('button', { name: 'Riprova' }).click();
    await expect(dialog.getByText('Nessuna connessione: il calcolo riparte da solo quando torna.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Salva il modello' })).toBeDisabled();
    await page.context().setOffline(false);
    await expect(dialog.getByRole('region', { name: 'Risultato' })).toContainText(/Classi in banda/, { timeout: 60_000 });
    await expect(dialog.getByRole('button', { name: 'Salva il modello' })).toBeEnabled();
  });

  test('«Modifica i criteri» gives way to the criteria; saving writes the weights it announces', async ({ page }) => {
    await openStrategia(page);
    const tile = page.locator('section[aria-label="Portafoglio modello"]');
    const open = () => tile.getByRole('button', { name: 'Calcola dai criteri' }).click();
    const dialog = page.getByRole('dialog', { name: 'Calcola il modello dai criteri' });

    await open();
    await dialog.getByRole('link', { name: 'Modifica i criteri' }).click();
    await expect(page.getByRole('dialog', { name: 'Criteri del modello' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.getByRole('dialog').getByRole('button', { name: 'Annulla' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const MODEL_URL = `${FIRESTORE}/modelPortfolios/test-user-1`;
    const before = await fetch(MODEL_URL, { headers: HEADERS });
    const saved = before.ok ? ((await before.json()) as { fields: unknown }).fields : null;
    try {
      await open();
      await expect(dialog.getByRole('region', { name: 'Risultato' })).toContainText(/Classi in banda/, { timeout: 60_000 });
      // One instrument of the fixture is frozen: it stays out, the others are saved rescaled to 100, and the window says both.
      const note = await dialog.getByText(/resta fuori: .*Nel modello gli altri pesi si salvano riportati a 100%\./).textContent();
      const rows = await dialog.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => ({ name: tr.children[0].textContent!.trim(), pct: tr.children[2].textContent!.trim() })));
      const shown = new Map(rows.map((row) => [row.name, Number(row.pct.replace('%', '').replace(',', '.'))]));
      const kept = [...shown].filter(([name]) => !note!.includes(`${name} resta fuori`));
      expect(kept).toHaveLength(rows.length - 1);
      const keptTotal = kept.reduce((sum, [, pct]) => sum + pct, 0);
      await dialog.getByRole('button', { name: 'Salva il modello' }).click();
      await expect(dialog).toHaveCount(0);
      type Weight = { mapValue: { fields: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number }> } };
      const after = (await (await fetch(MODEL_URL, { headers: HEADERS })).json()) as {
        fields: { origin: { stringValue: string }; weights: { arrayValue: { values: Weight[] } }; optimizerSnapshot: { mapValue: { fields: { mode: { stringValue: string }; weights: { arrayValue: { values: Weight[] } } } } } };
      };
      const snapshot = after.fields.optimizerSnapshot.mapValue.fields;
      expect(after.fields.origin.stringValue).toBe('optimizer');
      expect(snapshot.mode.stringValue).toBe('ideal');
      // By instrument, never by size alone: two weights swapped would add up the same.
      const byName = async (weights: Weight[], idField: string, pctField: string) =>
        new Map(
          await Promise.all(
            weights.map(async ({ mapValue: { fields } }) => {
              const asset = (await (await fetch(`${FIRESTORE}/assets/${fields[idField].stringValue}`, { headers: HEADERS })).json()) as { fields: { name: { stringValue: string } } };
              return [asset.fields.name.stringValue, Number(fields[pctField].integerValue ?? fields[pctField].doubleValue)] as const;
            }),
          ),
        );
      const written = await byName(after.fields.weights.arrayValue.values, 'assetId', 'targetPercentage');
      for (const [name, pct] of kept) expect(Math.abs((written.get(name) ?? 0) - (pct / keptTotal) * 100), name).toBeLessThanOrEqual(0.05);
      expect([...written.keys()].filter((name) => !kept.some(([keptName]) => keptName === name))).toEqual([]);
      // The snapshot keeps the calculation as it was shown, the frozen instrument included.
      const calculated = await byName(snapshot.weights.arrayValue.values, 'key', 'proposedPct');
      expect([...calculated.keys()].sort()).toEqual([...shown.keys()].sort());
      for (const [name, pct] of shown) expect(Math.abs(calculated.get(name)! - pct), name).toBeLessThanOrEqual(0.05);
    } finally {
      await fetch(MODEL_URL, saved ? { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: saved }) } : { method: 'DELETE', headers: HEADERS });
    }
  });
});
