/**
 * Impostazioni — quello che solo un layout vero può dire, a 1440px.
 *
 * PERCHÉ ESISTE: fino al 2026-09-22 Impostazioni non aveva nessuna spec (doc/guide/impostazioni.md →
 * Per-page blind spots), e la critique di quel giorno ha trovato cinque difetti che né Vitest né
 * `tsc` possono vedere:
 *  1. una lettura fallita degli accessi condivisi diventava «Nessun accesso condiviso»;
 *  2. le modifiche non salvate non dicevano QUALE dei sei tab le teneva, e non si potevano annullare;
 *  3. l'Auto-calcolo in Allocazione restava spento finché non si compilava un campo di un ALTRO tab;
 *  4. «Salva» con un gruppo di sottocategorie che non somma 100 rispondeva con un toast e lasciava lì;
 *     (3 e 4 seguono i target in Allocazione › Strategia dal 2026-11-23, RU8: e2e/allocation.spec.ts)
 *  5. cinque `aria-controls` puntavano a pannelli mai montati.
 *
 * NESSUN test qui SCRIVE: si modifica il modulo e si annulla, o si preme «Salva» su un albero che la
 * validazione rifiuta. Che nulla sia stato scritto si verifica sull'emulatore (l'`updateTime` del
 * documento delle impostazioni), non sull'aspetto della pagina.
 *
 * Account base (`test@example.com`): target 60/30/10 su azioni, obbligazioni e criptovalute, due
 * sotto-target su equity (World 80 / Single Stock 20) con le sottocategorie SPENTE, età impostata e
 * risk-free no.
 *
 * REGRESSION GUARD, visti rossi rompendo una cosa alla volta (2026-09-22): `renderedPanels` tolto da
 * `PageTabs`; la chiamata a `revealTargetProblem` tolta da «Salva» (resta il toast); il ramo
 * `loadFailed` tolto da `AccountSharingSection`; `unsaved` forzato a false nelle definizioni dei tab.
 */

import { test, expect, type Page } from '@playwright/test';

const SETTINGS_DOC =
  'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents/assetAllocationTargets/test-user-1';

/** When the settings document was last written — read from the emulator, not from the page. */
async function settingsUpdateTime(): Promise<string> {
  const res = await fetch(SETTINGS_DOC, { headers: { Authorization: 'Bearer owner' } });
  const doc = (await res.json()) as { updateTime: string };
  return doc.updateTime;
}

async function openSettings(page: Page, tab = 'account') {
  await page.goto(`/dashboard/settings?tab=${tab}`, { waitUntil: 'load' });
  await expect(page.locator('h1:visible')).toContainText('Impostazioni', { timeout: 60_000 });
  // The opened tab's panel, with a tile in it, is the load's positive anchor (Radix unmounts the
  // CONTENT of an inactive panel, so no other tab's tiles exist).
  await expect(page.locator(`#settings-tab-pill-panel-${tab} section`).first()).toBeVisible({ timeout: 30_000 });
}

const unsavedBar = (page: Page) => page.getByRole('region', { name: 'Modifiche non salvate' });
/** A tab of the VISIBLE bar (the other one is `display:none`); a string name matches exactly. */
const visibleTab = (page: Page, name: string | RegExp) =>
  page.locator('[role="tablist"]:visible').getByRole('tab', typeof name === 'string' ? { name, exact: true } : { name });

test('ogni aria-controls dei tab nomina un pannello che esiste', async ({ page }) => {
  await openSettings(page);

  const dangling = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[role="tab"][aria-controls]'))
      .map((tab) => tab.getAttribute('aria-controls')!)
      .filter((id) => !document.getElementById(id))
  );
  expect(dangling).toEqual([]);
});

test('il risk-free sta in Investimenti › Calcolo dei rendimenti; i target non sono più qui', async ({ page }) => {
  await openSettings(page, 'investimenti');

  // RU8 (D-ST4): the rate is a setting, read by Strategia's formula, by Sharpe and Sortino.
  const returns = page.locator('section[aria-label="Calcolo dei rendimenti"]');
  await expect(returns.locator('#riskFreeRate')).toBeVisible();
  // The seed has no typed rate: the field follows the ECB estimate and says so, with no way back to
  // offer yet because nothing was typed.
  await expect(returns).toContainText('Stima: tasso AAA a 10 anni della BCE');
  await expect(returns.getByRole('button', { name: 'Torna alla stima' })).toHaveCount(0);
  await returns.locator('#riskFreeRate').fill('3');
  await expect(returns.getByRole('button', { name: 'Torna alla stima' })).toBeVisible();
  await returns.getByRole('button', { name: 'Torna alla stima' }).click();
  await expect(returns.locator('#riskFreeRate')).toHaveValue('');
  await expect(unsavedBar(page)).toHaveCount(0);
  await expect(visibleTab(page, 'Investimenti, modifiche non salvate')).toHaveCount(0);

  // The Allocazione tab is gone (D-ST1): the targets live in Allocazione › Strategia.
  await expect(visibleTab(page, /^Allocazione/)).toHaveCount(0);
  await expect(page.locator('section[aria-label="Target per classe"]')).toHaveCount(0);
});

test('le modifiche non salvate si vedono per tab e «Annulla modifiche» torna al salvato senza scrivere', async ({ page }) => {
  await openSettings(page, 'funzioni');
  const before = await settingsUpdateTime();
  const costCenters = page.getByRole('switch', { name: 'Centri di Costo' });
  const saved = await costCenters.getAttribute('aria-checked');

  await expect(unsavedBar(page)).toHaveCount(0);
  await costCenters.click();

  await expect(visibleTab(page, 'Funzioni, modifiche non salvate')).toBeVisible();
  await expect(unsavedBar(page)).toContainText('Modifiche non salvate in Funzioni');

  await visibleTab(page, 'Cashflow').click();
  const year = page.getByRole('spinbutton', { name: 'Anno inizio storico cashflow' });
  await year.fill(String(Number(await year.inputValue()) - 1));
  await expect(unsavedBar(page)).toContainText('Modifiche non salvate in Funzioni e Cashflow');
  await expect(visibleTab(page, 'Cashflow, modifiche non salvate')).toBeVisible();

  await unsavedBar(page).getByRole('button', { name: 'Annulla modifiche' }).click();

  await expect(unsavedBar(page)).toHaveCount(0);
  await expect(visibleTab(page, 'Cashflow')).toBeVisible();
  await visibleTab(page, 'Funzioni').click();
  await expect(page.getByRole('switch', { name: 'Centri di Costo' })).toHaveAttribute('aria-checked', saved!);
  expect(await settingsUpdateTime()).toBe(before);
});

/** RU9 (D-RU21, criteria 9, 10, 16): five tabs in this order, and the seven old ids still arrive somewhere. */
test('cinque schede nell\'ordine, e i vecchi ?tab= arrivano alla scheda giusta', async ({ page }) => {
  await openSettings(page);
  await expect(page.locator('[role="tablist"]:visible').getByRole('tab')).toHaveText(['Account', 'Funzioni', 'Cashflow', 'Investimenti', 'Avanzate']);

  const aliases: [string, string][] = [
    ['generale', 'account'],
    ['condivisione', 'account'],
    ['aspetto', 'account'],
    ['spese', 'cashflow'],
    ['dividendi', 'cashflow'],
    ['simulazioni', 'avanzate'],
  ];
  for (const [old, canonical] of aliases) {
    await page.goto(`/dashboard/settings?tab=${old}`, { waitUntil: 'load' });
    await expect(page.locator(`#settings-tab-pill-panel-${canonical} section`).first()).toBeVisible({ timeout: 60_000 });
    await expect(page).toHaveURL(new RegExp(`tab=${canonical}`));
  }

  // The targets moved to Allocazione › Strategia; the back button returns to where the reader was.
  await page.goto('/dashboard/settings?tab=account', { waitUntil: 'load' });
  await page.goto('/dashboard/settings?tab=allocazione', { waitUntil: 'load' });
  await expect(page).toHaveURL(/\/dashboard\/allocation\?tab=strategia#target$/, { timeout: 60_000 });
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard\/settings\?tab=account/);
});

/** RU9 criterion 15: the read-only declarations are gone; what belongs elsewhere is a line with a working link. */
test('niente tile di sola lettura: «Si regola altrove» con il link che apre la destinazione', async ({ page }) => {
  await openSettings(page);
  const gone = ['Parametri del piano', 'Assistente', 'Allocazione target', 'Criteri del modello', 'Dove si usano', 'BTP Italia'];
  for (const tab of ['Account', 'Funzioni', 'Cashflow', 'Investimenti', 'Avanzate']) {
    await visibleTab(page, tab).click();
    await expect(page.locator(`#settings-tab-pill-panel-${tab.toLowerCase()} section`).first()).toBeVisible({ timeout: 30_000 });
    for (const eyebrow of gone) {
      await expect(page.getByRole('region', { name: eyebrow, exact: true }), `${eyebrow} in ${tab}`).toHaveCount(0);
    }
  }

  await openSettings(page, 'investimenti');
  const elsewhere = page.locator('p', { hasText: 'Si regola altrove' });
  await expect(elsewhere).toBeVisible();
  const link = elsewhere.getByRole('link').first();
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^\/dashboard\//);
  await link.click();
  await expect(page).toHaveURL(new RegExp(href!.split('#')[0].replace(/[?]/g, '\\?')));
});

test('una lettura fallita degli accessi non diventa «nessun accesso»', async ({ page }) => {
  // Positive control first: the members read works and the tile reads.
  await openSettings(page, 'account');
  const tile = page.locator('section[aria-label="Condivisione account"]');
  // The count in the aside appears only once the read has come back.
  await expect(tile).toContainText(/\d+ access[oi]/);
  await expect(page.getByText('Condivisione account · lettura fallita')).toHaveCount(0);

  // The same page with the read cut.
  await page.route('**/api/account/members', (route) => route.abort());
  await openSettings(page, 'account');
  const notice = page.getByRole('alert').filter({ hasText: 'Condivisione account · lettura fallita' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('non vuol dire che non ce l');
  await expect(page.getByText('Nessun accesso condiviso')).toHaveCount(0);

  // And it recovers in place once the read works again.
  await page.unroute('**/api/account/members');
  await notice.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.locator('section[aria-label="Condivisione account"]')).toBeVisible();
});

/**
 * Un documento nel formato vecchio (`monteCarloScenarios`) viene convertito in lettura; il primo «Salva» lo
 * riscrive come v2 anche senza che si sia toccato nulla (RQ8). Prima della correzione del 2026-10-11 il tab
 * risultava «pulito», «Salva» non scriveva e l'avviso tornava a ogni apertura. Visto rosso togliendo `marketPending`.
 * Il documento torna com'era alla fine (PATCH senza maschera = sostituzione intera): un «Salva» riscrive tutta la pagina e
 * altrimenti i test che seguono (sottocategorie di Azioni) leggerebbero un albero cambiato.
 */
test('un documento nel formato vecchio si riscrive come v2 al primo «Salva» e l\'avviso sparisce', async ({ page }) => {
  const num = (v: number) => ({ doubleValue: v });
  const scenario = (e: number, ev: number, b: number, bv: number, c: number, cv: number, i: number) => ({
    mapValue: { fields: { equityReturn: num(e), equityVolatility: num(ev), bondsReturn: num(b), bondsVolatility: num(bv), realEstateReturn: num(3), realEstateVolatility: num(12), commoditiesReturn: num(c), commoditiesVolatility: num(cv), inflationRate: num(i) } },
  });
  const patch = (fields: Record<string, unknown>, mask: string[]) =>
    fetch(`${SETTINGS_DOC}?${mask.map((m) => `updateMask.fieldPaths=${m}`).join('&')}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
  const read = async () => ((await (await fetch(SETTINGS_DOC, { headers: { Authorization: 'Bearer owner' } })).json()) as { fields: Record<string, unknown> }).fields;

  // «Salva» writes the WHOLE page (allocation tree included): restore the document as it was, not just the two fields.
  const before = await read();
  await patch(
    { monteCarloScenarios: { mapValue: { fields: { bear: scenario(3, 22, 2, 8, 0, 20, 3), base: scenario(8, 17, 4, 6, 3, 18, 2.5), bull: scenario(11, 15, 5, 5, 5, 16, 2) } } } },
    ['monteCarloScenarios'],
  );
  try {
    await openSettings(page, 'avanzate');
    await expect(page.locator('section[aria-label="Ipotesi di mercato delle simulazioni"]')).toContainText('convertite in termini reali');
    await expect(visibleTab(page, 'Avanzate, modifiche non salvate')).toBeVisible();
    expect((await read()).monteCarloMarket).toBeUndefined();

    await unsavedBar(page).getByRole('button', { name: 'Salva' }).click();
    await expect(unsavedBar(page)).toHaveCount(0);
    const market = (await read()).monteCarloMarket as { mapValue: { fields: { version: { integerValue: string } } } };
    expect(market.mapValue.fields.version.integerValue).toBe('2');

    await openSettings(page, 'avanzate');
    await expect(page.locator('section[aria-label="Ipotesi di mercato delle simulazioni"]')).not.toContainText('convertite in termini reali');
    // The typed values stay tinted, the research's estimates do not.
    await expect(page.locator('[data-written="true"]').getByRole('textbox', { name: 'Volatilità Azioni (%)' })).toHaveCount(1);
    await expect(page.locator('[data-written="true"]').getByRole('textbox', { name: 'Volatilità Oro (%)' })).toHaveCount(0);
  } finally {
    await fetch(SETTINGS_DOC, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: before }) });
  }
});

/**
 * SE1 (doc/sicurezza/README.md § 8, CA4) — «Sincronizza dividendi esistenti» after A1: the request
 * carries the account and the category id only, the server reads the dividends and the category
 * itself. A paid dividend without a row (decoy note «ornitorinco SE1») gets ONE income row in the
 * account, with the STORED category's name; the toast counts it. Everything planted is removed at
 * the end (the dividend, its row, the settings field).
 */
test('«Sincronizza dividendi esistenti» scrive la riga del dividendo pagato nell\'account, con la categoria salvata', async ({ page }) => {
  const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
  const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  const DECOY = 'ornitorinco SE1';
  const DIVIDEND_ID = 'e2e-se1-dividend';
  const paid = '2026-01-15T11:00:00Z';

  type ExpenseDoc = { name: string; fields: Record<string, { stringValue?: string }> };
  // Every page of `expenses`: the emulator answers at most a few hundred documents per call, and a
  // row past the first page would be missed by the count AND left behind by the clean-up.
  const decoyRows = async () => {
    const found: ExpenseDoc[] = [];
    let pageToken = '';
    do {
      const url = `${FIRESTORE}/expenses?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const body = (await (await fetch(url, { headers: HEADERS })).json()) as { documents?: ExpenseDoc[]; nextPageToken?: string };
      found.push(...(body.documents ?? []).filter((d) => d.fields.notes?.stringValue?.includes(DECOY)));
      pageToken = body.nextPageToken ?? '';
    } while (pageToken);
    return found;
  };
  const cleanUp = async () => {
    for (const row of await decoyRows()) await fetch(`${FIRESTORE}/${row.name.split('/documents/')[1]}`, { method: 'DELETE', headers: HEADERS });
    await fetch(`${FIRESTORE}/dividends/${DIVIDEND_ID}`, { method: 'DELETE', headers: HEADERS });
    // No field in the body with the field in the mask = the field is removed.
    await fetch(`${SETTINGS_DOC}?updateMask.fieldPaths=dividendIncomeCategoryId`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: {} }) });
  };

  await cleanUp();
  await fetch(`${SETTINGS_DOC}?updateMask.fieldPaths=dividendIncomeCategoryId`, {
    method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: { dividendIncomeCategoryId: { stringValue: 'seed-cat-income' } } }),
  });
  await fetch(`${FIRESTORE}/dividends?documentId=${DIVIDEND_ID}`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({
      fields: {
        userId: { stringValue: 'test-user-1' },
        assetId: { stringValue: 'seed-vwce' },
        assetTicker: { stringValue: 'VWCE' },
        assetName: { stringValue: 'Vanguard FTSE All-World' },
        exDate: { timestampValue: paid },
        paymentDate: { timestampValue: paid },
        dividendPerShare: { doubleValue: 1 },
        quantity: { doubleValue: 50 },
        grossAmount: { doubleValue: 50 },
        taxAmount: { doubleValue: 0 },
        netAmount: { doubleValue: 50 },
        currency: { stringValue: 'EUR' },
        dividendType: { stringValue: 'ordinary' },
        notes: { stringValue: DECOY },
      },
    }),
  });

  try {
    await openSettings(page, 'cashflow');
    const button = page.getByRole('button', { name: 'Sincronizza dividendi esistenti' });
    await button.click();
    await page.getByRole('button', { name: 'Conferma sincronizzazione' }).click();
    await expect(page.getByText(/Sincronizzazione completata: 1 voci create/)).toBeVisible({ timeout: 30_000 });

    const rows = await decoyRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].fields.userId?.stringValue).toBe('test-user-1');
    expect(rows[0].fields.categoryName?.stringValue).toBe('Stipendio');
  } finally {
    await cleanUp();
  }
});
