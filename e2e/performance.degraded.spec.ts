/**
 * Rendimenti — the pension funds in the measured base, and «Da dove viene il rendimento».
 *
 * Runs on the degraded account with its own fixture (`npm run e2e:seed -- performance`,
 * `scripts/seedPensionE2E.mts` → PERFORMANCE_SERIES): an ETF that gains 2%, 1,5% and 2%, a pension fund
 * marked «escluso dall'allocazione» (the role that used to veto the toggle), one TFR recorded in
 * July. Every euro asserted below is derived there; when a figure looks arbitrary, that file says why.
 *
 * Deliberately NOT covered: the arithmetic — `resolvePerformanceBase`, `calculatePerformanceForPeriod`
 * and `attributePeriodReturn` have their Vitest suites. What only a browser can prove is the WIRING:
 * that the page resolves the same base as the service, that the toggle reaches the caption, the
 * Contributi tile and the attribution, and that the figures on screen are the ones in Firestore.
 * The two data checks read the emulator directly (the snapshot the entry flow comes from, and the
 * cache key the service wrote), so a green run is not a look at the page alone.
 *
 * The last test (2026-09-20, the critique's two P1s) is what only a browser knows about the page's
 * CONTROLS: the axis is a radiogroup, the heatmap is read by keyboard and by tap, a dialog hands
 * focus back to its opener, the Contributi tile gives one answer. Each assertion was seen red on
 * the code it replaced.
 */

import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';
import { persistedQueryKeys, readPersistedRecord, readRecording, recordLoad } from './freshnessProbe';

const UID = 'test-user-degraded';
const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
/** Without this header the emulator answers as an anonymous client and every read is silently empty. */
const OWNER_HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

/** Rewrites the scenario; synchronous because the suite runs with `workers: 1`. */
function seedPerformanceScenario(): void {
  const result = spawnSync('npm', ['run', 'e2e:seed', '--', 'performance'], { stdio: 'pipe', shell: true });
  if (result.status !== 0) {
    throw new Error(`Seed dello scenario «performance» fallito:\n${result.stderr?.toString() ?? ''}`);
  }
}

/** Flip «Includi i fondi pensione» on the settings document, the way Impostazioni would save it. */
async function setPensionToggle(on: boolean): Promise<void> {
  const response = await fetch(`${FIRESTORE}/assetAllocationTargets/${UID}?updateMask.fieldPaths=performanceIncludesPensionFunds`, {
    method: 'PATCH',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ fields: { performanceIncludesPensionFunds: { booleanValue: on } } }),
  });
  if (!response.ok) throw new Error(`PATCH settings failed: ${response.status}`);
}

type FirestoreValue = { doubleValue?: number; integerValue?: string; stringValue?: string; arrayValue?: { values?: FirestoreValue[] }; mapValue?: { fields?: Record<string, FirestoreValue> } };

async function readDoc(path: string): Promise<Record<string, FirestoreValue> | null> {
  const response = await fetch(`${FIRESTORE}/${path}`, { headers: OWNER_HEADERS });
  if (response.status === 404) return null;
  const json = (await response.json()) as { fields?: Record<string, FirestoreValue> };
  return json.fields ?? null;
}

const numberOf = (value: FirestoreValue | undefined): number => Number(value?.doubleValue ?? value?.integerValue ?? NaN);

/** The euro figure as the tiles print it (0 decimals), with either no-break space before €. */
function euro(digits: string): RegExp {
  return new RegExp(`^${digits.replace(/[.]/g, '\\.')}[\\s\\u00a0]*€$`);
}

function attribution(page: Page) {
  return page.getByRole('region', { name: 'Da dove viene il rendimento', exact: true });
}

function contributi(page: Page) {
  return page.getByRole('region', { name: 'Contributi', exact: true });
}

/** The measured base is the verdict's `scope` since 2026-10-14, rendered once per width: the visible copy. */
function baseCaption(page: Page) {
  return page.getByText(/^Base: /).locator('visible=true');
}

async function gotoPerformance(page: Page): Promise<void> {
  await page.goto('/dashboard/performance');
  await expect(baseCaption(page)).toBeVisible({ timeout: 30_000 });
  await expect(attribution(page)).toBeVisible();
}

/** The «Mercato» closing row of the attribution list, i.e. the gain the rows add up to. */
function marketRow(page: Page) {
  return attribution(page).getByRole('listitem').filter({ hasText: /^Mercato/ });
}

test.beforeAll(() => {
  seedPerformanceScenario();
});

test.afterAll(async () => {
  await setPensionToggle(false);
});

test('toggle OFF: the fund stays out, the attribution lists the ETF alone and its rows add up to the market', async ({ page }) => {
  await setPensionToggle(false);
  await gotoPerformance(page);

  await expect(baseCaption(page)).toContainText("Base: portafoglio gestito, al netto dei fondi pensione e degli asset esclusi dall'allocazione.");

  // +2%, +1,5%, +2% on 10.000 € over three measured months: 200 + 153 + 207 — the ETF is the whole market.
  await expect(attribution(page)).toContainText(/Il mercato ha reso \+560[\s\u00a0]*€: ETF Mondo E2E ne ha portati \+560[\s\u00a0]*€\./);
  await expect(marketRow(page).getByText(euro('\\+560'))).toBeVisible();
  // Rows, not text: the footer explains what «Non attribuito» would be, and must not count as one.
  await expect(attribution(page).getByRole('listitem').filter({ hasText: /^Non attribuito/ })).toHaveCount(0);
  await expect(attribution(page).getByRole('listitem').filter({ hasText: /al netto dei versamenti/ })).toHaveCount(0);

  // No pension channel: the Contributi tile shows only the cashflow figure.
  await expect(contributi(page).getByText('Fondi pensione', { exact: true })).toHaveCount(0);

  // The Dettaglio carries the full table with the months attributed.
  // The trigger's name is its visible text now («Dettaglio: Tutte le metriche…»), no longer a one-word `aria-label`.
  await page.getByRole('button', { name: /^Dettaglio/ }).click();
  const detail = page.getByRole('region', { name: 'Contributo per strumento', exact: true });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('1 strumento attribuito su 3 mesi (da giugno a agosto 2026).');
  await expect(detail.getByRole('row').filter({ hasText: 'ETF Mondo E2E' })).toContainText('3');
});

test('toggle ON wins over the fund\'s «escluso» role: the fund enters in June as a flow, its TFR is a flow, its market effect joins the attribution', async ({ page }) => {
  await setPensionToggle(true);
  await gotoPerformance(page);

  // The caption names the entry month — June, the first contribution's accounting month — and what a contribution is from then on.
  await expect(baseCaption(page)).toContainText(
    "Base: portafoglio gestito più i fondi pensione da giugno 2026 (i versamenti sono flussi, non rendimento), al netto degli asset esclusi dall'allocazione."
  );

  // The pension channel apart from the savings: entry 20.100 + TFR 900, the entry named as such.
  const tile = contributi(page);
  await expect(tile.getByText('Fondi pensione', { exact: true })).toBeVisible();
  // 20.100 of entry + 900 of TFR, unsigned like every flow. TWO paragraphs carry it: the tile's one
  // answer and the «Fondi pensione» row under it — on this fixture nothing else crossed the boundary,
  // so the channel IS the total, and the rows add up to the figure above them.
  await expect(tile.getByRole('paragraph').filter({ hasText: euro('21.000') })).toHaveCount(2);
  await expect(tile.getByText(/di cui ingresso nella base/)).toContainText('20.100');

  // DATA CHECK 1 — the entry figure on screen is the fund's value frozen in the June snapshot.
  const juneSnapshot = await readDoc(`monthly-snapshots/${UID}-2026-6`);
  const juneRows = juneSnapshot?.byAsset?.arrayValue?.values ?? [];
  const fundInJune = juneRows.map((row) => row.mapValue?.fields).find((fields) => fields?.assetId?.stringValue === 'e2e-degraded-fund');
  expect(numberOf(fundInJune?.totalValue)).toBe(20_100);
  const printedEntry = ((await tile.getByText(/di cui ingresso nella base/).textContent()) ?? '').replace(/\D/g, '');
  expect(printedEntry).toBe('20100');

  // The attribution: the ETF's +560 plus the fund's own market effect (July +100, August +100), reconciled.
  await expect(attribution(page)).toContainText(/Il mercato ha reso \+760[\s ]*€: ETF Mondo E2E ne ha portati \+560[\s ]*€, .+ \+200[\s ]*€\./);
  await expect(attribution(page).getByRole('listitem').filter({ hasText: /al netto dei versamenti/ })).toHaveCount(1);
  await expect(marketRow(page).getByText(euro('\\+760'))).toBeVisible();

  // DATA CHECK 2 — the service resolved the same base: its cache key carries the entry month.
  await expect
    .poll(async () => (await readDoc(`performance-cache/${UID}`))?.cacheKey?.stringValue ?? '', { timeout: 20_000 })
    .toContain('-pe2026-06-');
  const cache = await readDoc(`performance-cache/${UID}`);
  const ytd = cache?.data?.mapValue?.fields?.ytd?.mapValue?.fields;
  expect(numberOf(ytd?.pensionFlow)).toBe(21_000);
  expect(numberOf(ytd?.pensionEntryFlow)).toBe(20_100);
});

test('the controls answer to keyboard and touch: the axis is a radiogroup, a month is read without a mouse, a dialog returns focus, Contributi gives one answer', async ({ page }) => {
  await setPensionToggle(false);
  await gotoPerformance(page);

  // The period picks a VALUE the whole page reads: a radiogroup, never a tablist with no panel.
  // `visible=true`: the picker is mounted twice (beside the verdict from desktop, under it below).
  const axis = page.getByRole('radiogroup', { name: 'Periodo di misura' }).locator('visible=true');
  await expect(axis).toHaveCount(1);
  await expect(axis.getByRole('radio')).toHaveCount(5);
  await expect(page.locator('main [role="tab"]')).toHaveCount(0);

  // The heatmap: three measured months (June–August), ONE Tab stop, the figure on a line under the grid.
  const consistenza = page.getByRole('region', { name: 'Consistenza', exact: true });
  const months = consistenza.locator('tbody button');
  const reading = consistenza.locator('[data-heatmap-reading]');
  await expect(months).toHaveCount(3);
  await expect(consistenza.locator('tbody button[tabindex="0"]')).toHaveCount(1);
  await expect(reading).toHaveText('Scegli un mese per leggerne il rendimento.');

  // Keyboard only — no pointer near the grid, or the hovered month would win over the focused one.
  await months.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(months.nth(1)).toBeFocused();
  await expect(reading).toContainText('Luglio 2026 ·');
  await page.keyboard.press('Enter');
  await expect(months.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(months.nth(1)).toHaveAttribute('aria-pressed', 'false');

  // The legend states the thresholds the fills are cut on (it said «−5% … 0 … +5%» over steps at 1 and 2,5).
  await expect(consistenza).toContainText('<1%');
  await expect(consistenza).toContainText('≥2,5%');
  // The table fits its container (it was 6px wider at both widths).
  const fit = await consistenza.locator('table').evaluate((table) => table.getBoundingClientRect().width - (table.parentElement as HTMLElement).getBoundingClientRect().width);
  expect(fit).toBeLessThanOrEqual(0.5);

  // A dialog opened from the header hands focus back to the button that opened it (it went to `body`).
  const opener = page.getByRole('button', { name: 'Periodo personalizzato' }).locator('visible=true');
  await opener.click();
  await expect(page.getByRole('dialog', { name: 'Periodo personalizzato' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();

  // Contributi: ONE answer — the capital that entered the base — and the ledger only as a term of
  // comparison. The fixture's ETF is a migration baseline with no trade: «Hai investito» must be gone.
  const tile = contributi(page);
  await expect(tile).toContainText(/^.*Nella base sono entrati /);
  await expect(tile.getByText('entrati nella base misurata', { exact: true })).toBeVisible();
  await expect(tile).not.toContainText('Hai investito');
  await expect(tile.getByRole('button', { name: 'Come si calcola: Contributi' })).toBeVisible();
  // The four «?» became one «Come si calcola» per tile: no 20px help target is left on the grid.
  await expect(page.locator('main section button[aria-label^="Mostra definizione"]')).toHaveCount(0);
});

// ─── One read of everything (2026-10-04) ─────────────────────────────────────
//
// What only a browser knows about the page's READS: how many calls leave for `/api/performance/*`
// when it mounts (it was ten — two routes per period — and is one), and what a reload paints
// before the fresh reads land. Both seen red: the count with a second `fetchPerformanceYields`
// planted in the yields query (two calls counted), the reload with the two `performance` prefixes
// taken off the persisted allowlist (nothing of Rendimenti on disk: red at the anchor that both
// payloads are persisted, before the reload is even taken).

test('the dividend yields of every period leave in ONE call, beside one fingerprint and at most one read of the expenses', async ({ page }) => {
  await setPensionToggle(false);
  const performanceCalls: string[] = [];
  const expenseModes: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === '/api/performance/expenses') expenseModes.push((request.postDataJSON() as { mode: string }).mode);
    else if (pathname.startsWith('/api/performance/')) performanceCalls.push(`${request.method()} ${pathname}`);
  });
  const yieldsAnswer = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/performance/yields');

  await gotoPerformance(page);

  // Positive anchor: the call IS made, it is answered, and it carries the periods the page shows.
  const response = await yieldsAnswer;
  expect(response.status()).toBe(200);
  const asked = (response.request().postDataJSON() as { userId: string; periods: Array<{ key: string }> });
  expect(asked.userId).toBe(UID);
  expect(asked.periods.length).toBeGreaterThan(0);
  expect(Object.keys(await response.json())).toEqual(asked.periods.map((period) => period.key));

  // The figures are on screen (the caption waits for every query, the yields included): a second
  // call would have left by now. An absence has no event to wait for, hence the one fixed wait.
  await page.waitForTimeout(1_000);
  expect(performanceCalls).toEqual(['POST /api/performance/yields']);
  // REN12a: the fingerprint once, the rows only if no payload is stored under it.
  expect(expenseModes.filter((mode) => mode === 'fingerprint')).toHaveLength(1);
  expect(expenseModes.filter((mode) => mode === 'flows').length).toBeLessThanOrEqual(1);
});

test('a reload paints the last known figures — no page skeleton, the header says it is rereading, then falls silent', async ({ page }) => {
  await setPensionToggle(false);
  await recordLoad(page);

  // ── The positive anchor: a first visit, with nothing persisted, DOES show the page skeleton.
  await page.goto('/dashboard/performance', { waitUntil: 'load' });
  await expect(baseCaption(page)).toBeVisible({ timeout: 30_000 });
  const firstVisit = await readRecording(page);
  expect(firstVisit.pageSkeletonSeen, 'the first visit is the anchor: its skeleton must have been seen').toBe(true);
  // The title and the paragraph, not the whole region (since 2026-10-14 it also holds the phone's
  // axis, strip and scope, hidden at 1440 but in the DOM — and the strip's gap cell changes with
  // the benchmark series, which are not persisted). `textContent`, what `toHaveText` compares
  // below (`innerText` would add the line breaks). At 1440 the paragraph is the one `<p>`.
  const region = page.getByRole('region', { name: 'Verdetto sui rendimenti' });
  const headline = (await region.locator('h2').textContent()) ?? '';
  const paragraph = (await region.locator('p').first().textContent()) ?? '';
  expect(paragraph).toContain('%');

  // The metrics and the yields of THIS account are on disk (the persister writes on a throttle).
  await expect
    .poll(
      async () =>
        persistedQueryKeys(await readPersistedRecord(page))
          .filter((queryKey) => queryKey[0] === 'performance' && queryKey[2] === UID)
          .map((queryKey) => queryKey[1])
          .sort(),
      { timeout: 5_000 },
    )
    .toEqual(['data', 'yields']);

  await page.reload({ waitUntil: 'load' });
  await expect(baseCaption(page)).toBeVisible({ timeout: 30_000 });

  const reload = await readRecording(page);
  expect(reload.pageSkeletonSeen, 'the reload must paint the restored figures, not a skeleton').toBe(false);
  expect(reload.freshnessTexts.some((text) => text.includes('Aggiornato alle')), `texts seen: ${JSON.stringify(reload.freshnessTexts)}`).toBe(true);
  // The same verdict, and the header silent once the fresh reads have landed (both copies emptied, never removed).
  await expect(region.locator('h2')).toHaveText(headline);
  await expect(region.locator('p').first()).toHaveText(paragraph);
  await expect(page.locator('[data-freshness]')).toHaveText(['', '']);
});

// ─── A corrected expense (REN12a, doc/rendimenti-review/ren12a.md § 5) ───────────
//
// The cases and their arithmetic are the emulator suite's (`__tests__/ren12aEmulator.test.ts`). What only a
// browser knows is that the PAGE follows: it asks the fingerprint at every opening, and the figures
// move without «Aggiorna». This fixture's return is measured on the holdings, so an expense shows in
// «Risparmio del cashflow» alone. The row is written straight to Firestore: its month's total is
// never rebuilt (case A2).

const CORRECTED = `expenses/${UID}-ren12a`;

async function writeJulyIncome(amount: number): Promise<void> {
  const timestampValue = (iso: string) => ({ timestampValue: iso });
  const july = timestampValue('2026-07-15T10:00:00Z');
  const response = await fetch(`${FIRESTORE}/${CORRECTED}`, {
    method: 'PATCH',
    headers: OWNER_HEADERS,
    body: JSON.stringify({
      fields: {
        userId: { stringValue: UID }, type: { stringValue: 'income' }, categoryId: { stringValue: 'e2e' }, categoryName: { stringValue: 'E2E' },
        amount: { doubleValue: amount }, currency: { stringValue: 'EUR' }, date: july, createdAt: july, updatedAt: timestampValue(new Date().toISOString()),
      },
    }),
  });
  if (!response.ok) throw new Error(`PATCH expense failed: ${response.status}`);
}

async function deleteJulyIncome(): Promise<void> {
  await fetch(`${FIRESTORE}/${CORRECTED}`, { method: 'DELETE', headers: OWNER_HEADERS });
}

/** Leave Rendimenti and come back inside the app: the same React Query cache, a new opening. */
async function reopenPerformance(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Patrimonio', exact: true }).first().click();
  await page.waitForURL('**/dashboard/assets');
  await page.getByRole('link', { name: 'Rendimenti', exact: true }).first().click();
  await expect(baseCaption(page)).toBeVisible({ timeout: 30_000 });
}

test('a corrected expense of a closed month reaches the page, a custom range and a deletion without «Aggiorna»', async ({ page }) => {
  await setPensionToggle(false);
  const income = (amount: number) => contributi(page).getByText(new RegExp(`entrate ${amount}[\\s\\u00a0]*€`));
  try {
    await writeJulyIncome(200);
    await gotoPerformance(page);
    await expect(income(200)).toBeVisible();

    await writeJulyIncome(300);
    await reopenPerformance(page);
    await expect(income(300)).toBeVisible();

    await page.getByRole('button', { name: 'Periodo personalizzato' }).locator('visible=true').click();
    const dialog = page.getByRole('dialog', { name: 'Periodo personalizzato' });
    await dialog.getByLabel('Data di inizio *').fill('01/07/2026');
    await dialog.getByLabel('Data di fine *').fill('31/07/2026');
    await dialog.getByRole('button', { name: 'Calcola' }).click();
    await expect(page.getByText(/0?1\/0?7\/2026 – 31\/0?7\/2026/).locator('visible=true')).toBeVisible();
    await expect(income(300)).toBeVisible();

    await deleteJulyIncome();
    await reopenPerformance(page);
    await expect(income(0)).toBeVisible();
  } finally {
    await deleteJulyIncome();
  }
});

// ─── «Analizza con AI» when the model declines (2026-10-12) ──────────────────
//
// The route's refusal events are Vitest's (`__tests__/analyzePerformanceRoute.test.ts`); what only
// a browser knows is what the dialog does with them. The route is answered by the browser itself,
// so nothing reaches Anthropic (a probe never opens a control that spends: WORKFLOW.md § 3).

const REFUSAL_EMPTY = 'Il modello ha rifiutato di scrivere questo report. Clicca «Rigenera» per riprovare.';
const REFUSAL_PARTIAL =
  'Il modello ha interrotto il report rifiutandosi di continuare: il testo qui sotto è incompleto. Clicca «Rigenera» per riprovare.';

/** An SSE body as the route writes it: one `data:` line per payload, `[DONE]` as the bare string. */
function sseBody(...payloads: unknown[]): string {
  return payloads.map((payload) => `data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`).join('');
}

test('a refused report says so, with «Rigenera» beside it even when no text was written', async ({ page }) => {
  await setPensionToggle(false);
  const answers = [
    sseBody({ error: REFUSAL_EMPTY }, '[DONE]'),
    sseBody({ text: 'Il fenicottero ha reso.' }, { error: REFUSAL_PARTIAL }, '[DONE]'),
  ];
  let calls = 0;
  await page.route('**/api/ai/analyze-performance', (route) => {
    const payload = route.request().postDataJSON().metrics;
    // The ETF grows from 10,000 to 10,560 at constant units. F = 0 and G = 560.
    expect(payload).toMatchObject({ externalCapital: 0, investmentGain: 560, estimatedMonths: 0 });
    expect(payload).not.toHaveProperty('cashFlows');
    expect(payload).not.toHaveProperty('unverifiedFx');
    const body = answers[Math.min(calls, answers.length - 1)];
    calls += 1;
    return route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body });
  });
  await gotoPerformance(page);

  await page.getByRole('button', { name: 'Analizza con AI', exact: true }).locator('visible=true').click();
  const dialog = page.getByRole('dialog');

  // Refused before any text: the reading says why the report is empty, and «Rigenera» is there
  // (it stood only beside a written report); «Copia» has nothing to copy.
  await expect(dialog).toContainText(REFUSAL_EMPTY);
  await expect(dialog.getByRole('button', { name: 'Rigenera', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Copia il report' })).toHaveCount(0);

  // Refused halfway: the text stays, the reading says it is incomplete, both actions stand.
  await dialog.getByRole('button', { name: 'Rigenera', exact: true }).click();
  await expect(dialog).toContainText(REFUSAL_PARTIAL);
  await expect(dialog).toContainText('Il fenicottero ha reso.');
  await expect(dialog.getByRole('button', { name: 'Copia il report' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Rigenera', exact: true })).toBeVisible();
  expect(calls).toBe(2);
});

// REN15b § 4.2 rule 6 and C22: a page left open across the last midnight of a month, with the AI report open. Codex
// saw both on PR 421: August kept the value the list held before the evening snapshot, and the dialog, mounted again
// after the wait, asked (and paid) for a second report by itself. The month is the server's, so its answer is put on
// the browser's clock here.
test('open across the month end: the closed month is read again, and the AI report is not asked twice', async ({ browser, page, baseURL }) => {
  await setPensionToggle(false);
  const context = await browser.newContext({ baseURL, storageState: await page.context().storageState({ indexedDB: true }), timezoneId: 'Europe/Rome', viewport: { width: 1440, height: 900 } });
  const august = `monthly-snapshots/${UID}-2026-8`;
  try {
    const view = await context.newPage();
    let capture: Record<string, unknown> = { year: 2026, month: 8, state: 'withheld', reason: 'no-copy', captureKey: 'e2e-agosto' };
    await view.route('**/api/performance/expenses', async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...(await answer.json()), capture } });
    });
    let reports = 0;
    await view.route('**/api/ai/analyze-performance', (route) => {
      reports += 1;
      return route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body: sseBody({ text: `Report numero ${reports}.` }, '[DONE]') });
    });
    await view.clock.setFixedTime(new Date('2026-08-31T21:58:00Z'));
    await gotoPerformance(view);
    // August is left out: 200 + 153, up to July.
    await expect(attribution(view)).toContainText(/Il mercato ha reso \+353[\s\u00a0]*€/);
    await view.getByRole('button', { name: 'Analizza con AI', exact: true }).locator('visible=true').click();
    const dialog = view.getByRole('dialog');
    await expect(dialog).toContainText('Report numero 1.');

    // The evening snapshot: 100 pieces at 110 instead of 105,60, written by another session.
    const stored = (await readDoc(august))!;
    const etf = stored.byAsset.arrayValue!.values!.find((value) => value.mapValue!.fields!.ticker?.stringValue === 'E2EW')!.mapValue!.fields!;
    const total = numberOf(stored.totalNetWorth) - numberOf(etf.totalValue) + 11_000;
    Object.assign(etf, { price: { doubleValue: 110 }, totalValue: { doubleValue: 11_000 } });
    Object.assign(stored, { totalNetWorth: { doubleValue: total } });
    const written = await fetch(`${FIRESTORE}/${august}`, { method: 'PATCH', headers: OWNER_HEADERS, body: JSON.stringify({ fields: stored }) });
    expect(written.ok).toBe(true);

    capture = { year: 2026, month: 9, state: 'none', captureKey: 'e2e-settembre' };
    await view.clock.setFixedTime(new Date('2026-08-31T22:00:30Z'));
    await view.evaluate(() => window.dispatchEvent(new Event('focus')));

    // 11.000 − 10.000 on the value of the evening, never the 560 of the list read before it.
    await expect(view.locator('section', { hasText: 'Da dove viene il rendimento' }).last()).toContainText(/Il mercato ha reso \+1\.000[\s\u00a0]*€/, { timeout: 30_000 });
    await expect(dialog).toContainText('I numeri sono cambiati: il report di prima non vale più.');
    await expect(dialog).not.toContainText('Report numero');
    // An absence has no event to wait for, hence the one fixed wait.
    await view.waitForTimeout(1_000);
    expect(reports).toBe(1);
    await dialog.getByRole('button', { name: 'Rigenera', exact: true }).click();
    await expect(dialog).toContainText('Report numero 2.');
    expect(reports).toBe(2);
  } finally {
    await context.close();
    seedPerformanceScenario();
  }
});

// REN11 C8: a mounted browser must change its year and cache key at midnight in Italy,
// including when the host still sees 31 December. The fixture has no snapshots in 2027.
test('Italian year rollover on a mounted Rendimenti invalidates the warm YTD reading', async ({ browser, page, baseURL }) => {
  await setPensionToggle(false);
  const context = await browser.newContext({ baseURL, storageState: await page.context().storageState({ indexedDB: true }), timezoneId: 'America/New_York', viewport: { width: 1440, height: 900 } });
  try {
    const view = await context.newPage();
    await view.clock.setFixedTime(new Date('2026-12-31T22:58:00Z'));
    await gotoPerformance(view);
    await expect.poll(async () => (await readDoc(`performance-cache/${UID}`))?.cacheKey?.stringValue ?? '').toContain('-2026-12-');
    await view.clock.setFixedTime(new Date('2026-12-31T23:00:00Z'));
    await view.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(view.getByText('Servono almeno due snapshot mensili per misurare un rendimento.').locator('visible=true')).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await readDoc(`performance-cache/${UID}`))?.cacheKey?.stringValue ?? '').toContain('-2027-01-');
  } finally {
    await context.close();
  }
});

test('Tokyo CUSTOM picker passes August as a civil month, with an Italian measurement window', async ({ browser, page, baseURL }) => {
  await setPensionToggle(false);
  const context = await browser.newContext({ baseURL, storageState: await page.context().storageState({ indexedDB: true }), timezoneId: 'Asia/Tokyo', viewport: { width: 1440, height: 900 } });
  try {
    const view = await context.newPage();
    await gotoPerformance(view);
    await view.getByRole('button', { name: 'Periodo personalizzato' }).locator('visible=true').click();
    const dialog = view.getByRole('dialog', { name: 'Periodo personalizzato' });
    await dialog.getByLabel('Data di inizio *').fill('01/08/2026');
    await dialog.getByLabel('Data di fine *').fill('31/08/2026');
    const yields = view.waitForRequest(request => new URL(request.url()).pathname === '/api/performance/yields' &&
      (request.postDataJSON() as { periods: { key: string }[] }).periods.some(period => period.key === 'custom'));
    await dialog.getByRole('button', { name: 'Calcola' }).click();
    const body = (await yields).postDataJSON() as { periods: { key: string; startDate: string; numberOfMonths: number }[] };
    expect(body.periods.find(period => period.key === 'custom')).toMatchObject({ startDate: '2026-07-31T22:00:00.000Z', numberOfMonths: 1 });
    await expect(view.getByText(/0?1\/0?8\/2026 – 31\/0?8\/2026/).locator('visible=true')).toBeVisible();
  } finally {
    await context.close();
  }
});

// C9: the real IndexedDB record (which the unit-level cross-process test exercises with
// the exact 1000/1200/200 numbers) must be usable by React Query in a different browser zone.
test('Rendimenti restores its Italian monthly cash flows from IndexedDB in UTC and New York', async ({ browser, page, baseURL }) => {
  await setPensionToggle(true);
  const rome = await browser.newContext({ baseURL, storageState: await page.context().storageState({ indexedDB: true }), timezoneId: 'Europe/Rome', viewport: { width: 1440, height: 900 } });
  try {
    const writer = await rome.newPage();
    await gotoPerformance(writer);
    const readFlowMonths = async (target: Page): Promise<string[]> => {
      const record = await readPersistedRecord(target);
      if (!record) return [];
      const parsed = JSON.parse(record) as { clientState: { queries: Array<{ queryKey: unknown[]; state: { data?: { ytd?: { cashFlows?: { month: string }[] } } } }> } };
      const entry = parsed.clientState.queries.find(q => q.queryKey[0] === 'performance' && q.queryKey[1] === 'data' && q.queryKey[2] === UID);
      return entry?.state.data?.ytd?.cashFlows?.map(flow => flow.month) ?? [];
    };
    await expect.poll(() => readFlowMonths(writer)).toContain('2026-07');
    const expected = await readFlowMonths(writer);
    expect(expected).toContain('2026-06');
    const savedState = await rome.storageState({ indexedDB: true });
    const title = await writer.getByRole('region', { name: 'Verdetto sui rendimenti' }).locator('h2').textContent();
    for (const timezoneId of ['UTC', 'America/New_York']) {
      const restored = await browser.newContext({ baseURL, storageState: savedState, timezoneId, viewport: { width: 1440, height: 900 } });
      try {
        const reader = await restored.newPage();
        await recordLoad(reader);
        await gotoPerformance(reader);
        await expect(reader.getByRole('region', { name: 'Verdetto sui rendimenti' }).locator('h2')).toHaveText(title ?? '');
        expect((await readRecording(reader)).pageSkeletonSeen).toBe(false);
        expect(await readFlowMonths(reader)).toEqual(expected);
      } finally {
        await restored.close();
      }
    }
  } finally {
    await rome.close();
    await setPensionToggle(false);
  }
});

test('REN1 keeps the estimate and exchange-rate warning visible at 390 and 1440', async ({ page }) => {
  seedPerformanceScenario();
  const patch = async (path: string, field: string, value: FirestoreValue) => {
    const response = await fetch(`${FIRESTORE}/${path}?updateMask.fieldPaths=${field}`, {
      method: 'PATCH', headers: OWNER_HEADERS, body: JSON.stringify({ fields: { [field]: value } }),
    });
    expect(response.ok).toBe(true);
  };
  try {
    await setPensionToggle(false);
    // Missing May detail makes June an estimate. August has one more unit whose EUR
    // value is exactly its USD quote. The other two months remain measured.
    await patch(`monthly-snapshots/${UID}-2026-5`, 'byAsset', { arrayValue: { values: [] } });
    await patch('assets/e2e-degraded-perf-etf', 'currency', { stringValue: 'USD' });
    const august = `monthly-snapshots/${UID}-2026-8`;
    const rows = (await readDoc(august))!.byAsset;
    const etf = rows.arrayValue!.values![0].mapValue!.fields!;
    const quantity = numberOf(etf.quantity) + 1;
    etf.quantity = { doubleValue: quantity };
    etf.totalValue = { doubleValue: quantity * numberOf(etf.price) };
    await patch(august, 'byAsset', rows);
    await page.goto('/dashboard/performance');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByText('1 mese su 3 è una stima dal Cashflow:', { exact: true }).locator('visible=true')).toBeVisible();
      await expect(page.getByText('Cambio di agosto non verificato per ETF Mondo E2E:', { exact: true }).locator('visible=true')).toBeVisible();
      expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      // Both warnings stay readable before scrolling. Only the phone compresses the lead tile.
      const lead = page.getByRole('region', { name: 'Rendimento', exact: true });
      await expect(lead).toHaveCSS('padding-top', width === 390 ? '12px' : '20px');
      await expect(page.getByText('Cambio di agosto non verificato per ETF Mondo E2E:', { exact: true }).locator('visible=true')).toBeInViewport({ ratio: 1 });
    }
    await expect(contributi(page)).toContainText('entrati nella base · in parte stimati');
    await expect.poll(async () => {
      const cache = await readDoc(`performance-cache/${UID}`);
      return numberOf(cache?.data?.mapValue?.fields?.ytd?.mapValue?.fields?.estimatedMonths);
    }).toBe(1);
  } finally {
    seedPerformanceScenario();
  }
});
