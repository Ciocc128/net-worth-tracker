/**
 * Buste paga, BP7 (doc/buste-paga/README.md § 13): Anno fiscale and the history tiles on the nine synthetic scenarios
 * (March–November 2026, invented figures). One serial test: it uploads the nine PDFs through the review window, then
 * pins down what the tiles say and deletes what it saved.
 *
 * What it pins down (the engine's results on these nine payslips, worked out in `__tests__/payslipSummaries.test.ts`):
 *   - Anno fiscale: the saldo of December is a refund of 1398,79 € computed by `settlement` on the same data, the
 *     causes add up to it, and without a residence the surtax tile asks for it;
 *   - writing a residence makes the installments appear (regional 1,50%, municipal 0,80% over 10.000 €: 440,02 + 234,68);
 *   - Cedolini: the gross flow adds up (22860,00 in the payslips), the benefits are 2980,00, the net «Ordinario» of July
 *     is 1817,17 against −682,83 collected.
 * The browser may print thousands with or without the dot, so the regexes allow both.
 */
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

const MONTHS = ['03', '04', '05', '06', '07', '08', '09', '10', '11'];
const PDF = (month: string) => path.resolve(__dirname, `../__tests__/fixtures/payslips/generated/cedolino_2026-${month}.pdf`);

async function deleteAll(page: Page): Promise<void> {
  for (;;) {
    const first = page.locator('[data-testid="esploso-wide"] tr[data-row]').first();
    if ((await first.count()) === 0) break;
    await first.getByRole('button', { name: /Apri il cedolino/ }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('button', { name: 'Elimina', exact: true }).click();
    await d.getByRole('button', { name: /Conferma: elimina/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  }
}


test.describe.configure({ mode: 'serial' });

test('Buste paga: Anno fiscale e tile dello storico sui nove scenari', async ({ page, request }) => {
  test.setTimeout(240_000);
  // The residence of an earlier run would hide the «Indica la residenza» step: the settings document is the feature's own,
  // and the emulator's REST door (owner token) deletes it.
  await request.delete('http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents/payslipSettings/test-user-1', {
    headers: { Authorization: 'Bearer owner' },
  });
  await page.goto('/dashboard/buste-paga');
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato|ti sono arrivati/ })).toBeVisible({ timeout: 30_000 });
  await deleteAll(page);

  // ── the nine PDFs, saved one after the other ─────────────────────────────────────────────────────────────
  await page.getByTestId('payslip-file-input').first().setInputFiles(MONTHS.map(PDF));
  const dialog = page.getByRole('dialog');
  for (let i = 1; i <= MONTHS.length; i++) {
    await expect(dialog.getByText(`Cedolino · ${i} di ${MONTHS.length}`)).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole('button', { name: /^Salva( comunque)?$/ }).click();
  }
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('[data-testid="esploso-wide"] tr[data-row]')).toHaveCount(9, { timeout: 30_000 });

  // ── Cedolini: the new tiles ───────────────────────────────────────────────────────────────────────────────
  const flow = page.getByTestId('gross-flow');
  await expect(flow).toBeVisible();
  // BU1 (U1): the verdict names its two nets; the strip under it is for phones and tablets, not for 1440 (D-BU5).
  // Collected 13.833,51 + the plan's 2.500,00 of taxes = 16.333,51 yielded by the salary on 22.500,00 of gross (72,6%).
  await expect(page.locator('[aria-label="Verdetto sui cedolini"]')).toContainText(/hai incassato 13\.?833,51\s?€; lo stipendio ha reso 16\.?333,51\s?€ netti su 22\.?500,00\s?€ lordi, il 72,6%/);
  await expect(page.getByLabel('Le cifre del verdetto')).toBeHidden();
  // U7: December's IRPEF from the person's side, not the engine's «−1.398,79».
  await expect(page.getByTestId('december-irpef')).toHaveText(/\+1\.?398,79 · di cui conguaglio \+2\.?383,54/);
  // The gross, the retribuzione alone (D-BP29): 9 × 2.500,00; the Sankey names it on the left.
  // PA1 (D-PA5): the chart is Analisi's thin Sankey, in whole euros and whole shares.
  await expect(flow.locator('svg').first()).toBeVisible();
  await expect(flow).toContainText(/22\.?500\s?€/);
  // The employer's benefits (R4): 1.000,00 + 675,00 + 1.305,00 + TFR 9 × 185,19 = 4.646,71 (the left node of the last source).
  await expect(flow).toContainText(/4\.?647\s?€/);
  // PA-K3: the payslip pays the plan's taxes — Netto in busta 13.833,51 and Imposte del piano 2.500,00 beside it; the plan 5.500 stays.
  await expect(flow).toContainText('Netto in busta');
  await expect(flow).toContainText('Imposte del piano');
  await expect(flow).toContainText('Resta nel piano');
  await expect(flow).not.toContainText('Azioni tenute');
  // D-BP28 with D-BP29, one «netto su lordo dello stipendio»: 16.333,51 over 22.500,00 = 72,59% → 72,6%.
  await expect(page.getByTestId('gross-flow-net-share')).toContainText('72,6%');
  // «Con dicembre (stima)»: the pill appears (an estimate exists) and the figure grows by December's gross.
  await page.getByRole('radio', { name: 'Con dicembre (stima)' }).click();
  await expect(flow).toContainText(/27\.?075\s?€/); // 22.500,00 + 2.500,00 + 2.075,00 (DB2 R3: the thirteenth on 2.490,00, no tram)
  await page.getByRole('radio', { name: 'Da inizio anno' }).click();
  // BU3 (D-BU7): Netto mese per mese opens on «Incassato», where July is −682,83; «Ordinario» is 1817,17.
  const net = page.getByRole('region', { name: 'Netto mese per mese' });
  await expect(net).toContainText('lug');
  await expect(net.getByRole('radio', { name: 'Incassato' })).toBeChecked();
  await expect(net).toContainText('-683');
  await net.getByRole('radio', { name: 'Ordinario' }).click();
  await expect(net).not.toContainText('-683');
  await net.getByRole('radio', { name: 'Incassato' }).click();
  // BU3 (D-BU6): no Straordinari tile; the row of Cumulati carries the 2 hours in the bank of the fixture, with «per mese».
  await expect(page.getByRole('region', { name: 'Straordinari' })).toHaveCount(0);
  const cumulative = page.getByRole('region', { name: 'Cumulati' });
  await expect(cumulative).toContainText(/Straordinari2 ore in banca/);
  await cumulative.getByRole('button', { name: 'Straordinari per mese' }).click();
  await expect(page.getByText('Straordinari, mese per mese')).toBeVisible();
  await expect(page.getByText(/2 ore in banca/).last()).toBeVisible();
  await page.keyboard.press('Escape');
  // BU3 (D-BU6): Netto mese per mese 8 + Benefit 4 on the same row (1440).
  const netBox = await net.boundingBox();
  const benBox = await page.getByRole('region', { name: 'Benefit dell’azienda' }).boundingBox();
  expect(Math.abs((netBox?.y ?? -1) - (benBox?.y ?? -2))).toBeLessThan(2);
  expect((netBox?.width ?? 0) / (benBox?.width ?? 1)).toBeGreaterThan(1.7);
  // Benefit (R4): the salary's net 16.333,51 + benefits 7.646,71 (with the TFR 1.666,71 and the plan's net 3.000,00).
  const benefits = page.getByRole('region', { name: 'Benefit dell’azienda' });
  await expect(benefits).toContainText(/1\.?666,71/);
  await expect(benefits).toContainText(/3\.?000,00/);
  await expect(benefits).toContainText(/23\.?980,22/);
  // With the estimated December the fund and the TFR grow on the thirteenth (2.075,00 since DB2 R3): 7.646,71 + 228,75 + 75 + 145 + 338,90.
  await expect(benefits).toContainText(/8\.?434,36/);

  // ── BP11 (D-BP30): the Sell to Cover refund typed on July ─────────────────────────────────────────────────────
  // The July plan: 923D 5.000,00 + 9252 500,00 = 5.500,00 assigned, 9260 2.500,00 of taxes withheld by the payslip (PA1).
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-07"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  const julyDialog = page.getByRole('dialog');
  const planPanel = julyDialog.getByTestId('equity-plan-panel');
  // BU3 (U9, DF5): the origin by name, never the tag; the period as a month; the eleven checks as one line.
  await expect(julyDialog).toContainText('Letto con il modello Intesa Sanpaolo');
  await expect(julyDialog).not.toContainText('@1');
  await expect(julyDialog).toContainText('11 controlli su 11 tornano');
  await expect(julyDialog.locator('[data-check]:visible')).toHaveCount(0);
  await expect(julyDialog.getByRole('heading', { name: 'Fiscale, riga M (come stampata)' })).toBeVisible();
  await expect(julyDialog).toContainText('Il cedolino stampa l’ulteriore detrazione fra le competenze');
  await expect(julyDialog.getByLabel('Periodo')).toHaveText('luglio 2026');
  await expect(planPanel.getByTestId('equity-plan-assigned')).toHaveText(/5\.?500,00/);
  await expect(planPanel.getByTestId('equity-plan-assigned')).toContainText(/esente 500,00.*imponibile 5\.?000,00/);
  await expect(planPanel.getByTestId('equity-plan-taxes')).toHaveText(/2\.?500,00/);
  await expect(planPanel).not.toContainText('Azioni tenute');
  // PA-K1: the estimate rows, one «stima» chip, the cost 1.596,23 = IRPEF 1.282,68 + lost deductions 313,55, 1.217,32 back in December (DB2 R6, R7).
  await expect(planPanel.getByTestId('equity-plan-cost-real')).toContainText(/1\.?596,23/);
  await expect(planPanel.getByTestId('equity-plan-cost-real')).toContainText(/IRPEF 1\.?282,68\s€\s\+ detrazioni perse 313,55/);
  await expect(planPanel.getByTestId('equity-plan-returned')).toHaveText(/\+1\.?217,32/);
  await expect(planPanel.getByText('stima', { exact: true })).toHaveCount(1);
  await planPanel.getByLabel('Rimborso Sell to Cover').fill('2400');
  // The cash balance of the month while typing: 2.400,00 − 2.500,00 = −100,00; 2.400,00 − 1.596,23 = 803,77 left.
  await expect(planPanel.getByTestId('equity-plan-cash')).toHaveText(/−100,00/);
  await expect(planPanel.getByTestId('equity-plan-covered')).toContainText(/ti restano 803,77/);
  await planPanel.getByRole('button', { name: 'Salva il rimborso' }).click();
  await expect(page.getByText('Rimborso salvato')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The Esploso: «Fuori busta» 2.400,00 and Incassato −682,83 + 2.400,00 = 1.717,17.
  const julyRow = page.locator('[data-testid="esploso-wide"] tr[data-row="2026-07"]');
  await expect(julyRow).toContainText(/2\.?400,00/);
  await expect(julyRow).toContainText(/1\.?717,17/);
  // The Sankey: the plan is a source of its own, 5.500 → cash 2.400 + stays in the plan 3.100 (PA-K3).
  await expect(flow).toContainText('Piano azionario');
  await expect(flow).toContainText(/5\.?500\s?€/);
  await expect(flow).toContainText(/3\.?100\s?€/);
  await expect(flow).toContainText('Contanti dal Sell to Cover');

  // ── Anno fiscale ──────────────────────────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Anno fiscale' }).first().click();
  await expect(page).toHaveURL(/tab=anno/);
  await expect(page.getByRole('heading', { name: /A dicembre il conguaglio ti rimborserà circa 2\.?385/ })).toBeVisible({ timeout: 30_000 });
  const saldo = page.getByTestId('settlement-saldo');
  await expect(saldo).toContainText(/\+1\.?398,79/);
  // BU1 (AF2): the account in two sentences, and no rounding row when it prints zero (D-BU18).
  await expect(page.getByTestId('settlement-account')).toContainText(/Il conto: IRPEF dovuta sull’anno 4\.?469,95\s€\s−\sgià trattenuta 5\.?868,74\s€\s=\s\+1\.?398,79\s€\sa tuo favore\./);
  await expect(page.getByTestId('settlement-causes')).not.toContainText('Arrotondamenti e altro');
  // D-BP82: the causes add up to the conguaglio; December’s IRPEF is apart and makes the saldo.
  await expect(page.getByTestId('settlement-conguaglio')).toContainText(/\+2\.?383,54/);
  await expect(page.getByTestId('settlement-month')).toContainText(/−984,75/);
  // The rows of the conguaglio (D-BP31, D-BP82): plan, deductions recovered, the brackets of the whole year, the residual.
  const causes = page.getByTestId('settlement-causes');
  await expect(causes).toContainText('Piano azionario');
  await expect(causes).toContainText(/\+1\.?217,32/); // PA1: plan taxes withheld 2.500,00 minus the extra IRPEF by brackets 1.282,68
  await expect(causes).toContainText(/\+986,58/); // the deductions received against those due WITH the plan
  await expect(causes).toContainText(/\+179,64/); // the brackets row, from the person’s side
  await expect(causes).not.toContainText('Anno incompleto');
  // BU2 (D-BU8): Reddito and the implied income are ONE tile, the gap tied to the Conguaglio's row of the deductions.
  await expect(page.getByTestId('income-gap')).toContainText(/Per questo ricevi meno detrazioni: le recuperi a dicembre, \+986,58\s€ nella riga Detrazioni recuperate/);
  await expect(page.getByTestId('income-tile')).toContainText(/Proiettato\s*29\.?327\s€/);
  await expect(page.getByTestId('income-tile')).toContainText(/Visto dal sistema paghe\s*circa 36\.?100\s€/);
  await expect(page.getByTestId('income-tile')).toContainText(/\+6\.?800\s€ di troppo/);
  await expect(page.getByText('Reddito implicito contro proiezione')).toHaveCount(0);
  // BU2 (D-BU1): no «Parametri» tile any more, the sources are «Fonti e calcolo» on the tiles that use the law (D-BU2): three now, the fourth (Addizionali) with the residence.
  await expect(page.getByText('Parametri', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Fonti e calcolo:/ })).toHaveCount(3);
  // BU2 (D-BU9): the money first, Conguaglio 8 + Addizionali 4, then Reddito 8 + Marginale 4 (same top edge, 1440).
  const top = async (testId: string | RegExp) => (await page.getByRole('region', { name: testId }).first().boundingBox())?.y ?? -1;
  expect(Math.abs((await top('Conguaglio di dicembre')) - (await top(/Addizionali dell’anno dopo/)))).toBeLessThan(4);
  expect(Math.abs((await top(/Reddito: come ti vede/)) - (await top('Marginale')))).toBeLessThan(4);

  // BP13 (§ 16.4 R5, D-BP34): the Marginale lists the jumps of 2026 as points, and without a residence the surtaxes are
  // «non calcolate», never 0,00.
  const marginal = page.getByTestId('marginal');
  await expect(marginal.getByTestId('marginal-jump')).toHaveCount(3);
  // BU1 (AF4): the jumps in words sit behind «Come si calcola», and the rows end in what goes away of 100 €.
  await expect(marginal.getByTestId('marginal-gone')).toContainText('Vanno via');
  await marginal.getByRole('button', { name: 'Fonti e calcolo: La marginale' }).click();
  await expect(page.getByTestId('marginal-jumps')).toContainText(/Oltre 20\.?000\s€: \+1\.?000\s€/);
  await expect(page.getByTestId('marginal-jumps')).toContainText(/Oltre 35\.?000\s€: −65\s€/);
  await page.keyboard.press('Escape');
  await expect(marginal.getByTestId('marginal-surtax-missing')).toContainText('non calcolate: indica la residenza');

  // BP14 — no residence: the surtax tile asks for it (D-BP36). BU2 (U4): the button opens ONE dialog «Residenza al 1° gennaio 2026».
  await expect(page.getByTestId('surtax-no-residence')).toBeVisible();
  await page.getByTestId('surtax-no-residence').getByRole('button', { name: 'Indica la residenza' }).click();
  const residence = page.getByRole('dialog', { name: 'Residenza al 1° gennaio 2026' });
  await expect(residence).toBeVisible();
  // A dataset municipality from the list, saved by reference; BU1 (U10): the combobox («tor» finds Torino).
  await residence.getByLabel('Comune di residenza').fill('tor');
  await page.getByRole('button', { name: /^Torino/ }).click();
  const preset = residence.getByTestId('surtax-preset');
  await expect(preset).toContainText('Torino · Piemonte');
  await expect(preset).toContainText('2,68% fino a 28.000');
  await expect(preset.getByTestId('surtax-presumed')).toHaveText('presunto');
  await expect(preset).toContainText('Aliquote aggiornate al 09/12/2026');
  await residence.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(residence).toHaveCount(0, { timeout: 30_000 });
  const plan = page.getByTestId('surtax-plan');
  await expect(plan).toBeVisible({ timeout: 30_000 });
  // R = 29.326,8075 (DB2). Piemonte: 15.000 × 1,62% + 13.000 × 2,68% + 1.326,8075 × 3,31% = 243,00 + 348,40 + 43,92 = 635,32.
  // Torino (above 11.790, progressive on all): 28.000 × 0,8% + 1.326,8075 × 1,1% = 224,00 + 14,59 = 238,59; acconto × 30% = 71,58.
  await expect(plan).toContainText(/635,32/);
  await expect(plan).toContainText(/238,59/);
  await expect(plan).toContainText(/71,58/);
  await expect(plan.getByTestId('surtax-source')).toContainText('presunto');
  await expect(page.getByRole('button', { name: /^Fonti e calcolo:/ })).toHaveCount(4);

  // «Altro comune»: the pencil of the tile reopens the dialog, the rates typed by hand, as before BP14.
  await page.getByRole('button', { name: 'Cambia la residenza al 1° gennaio 2026' }).click();
  await expect(residence).toBeVisible();
  await residence.getByLabel('Comune di residenza').click();
  await page.getByRole('button', { name: 'Altro comune: scrivo le aliquote' }).click();
  await residence.getByLabel('Regione').fill('Regione X');
  await residence.getByLabel('Nome del comune').fill('Comune Y');
  await residence.getByLabel('Aliquota %').first().fill('1,5');
  await residence.getByLabel('Aliquota comunale %').fill('0,8');
  await residence.getByLabel('Soglia di esenzione comunale €').fill('10000');
  await residence.getByRole('button', { name: 'Salva', exact: true }).click();
  // 29.326,8075 × 1,5% = 439,90 · × 0,8% = 234,61 · acconto 234,61 × 30% = 70,38; the year after: 439,90 + 234,61 + 70,38 = 744,89
  await expect(plan).toContainText(/439,90/, { timeout: 30_000 });
  await expect(plan).toContainText(/234,61/);
  await expect(plan).toContainText(/70,38/);
  await expect(page.getByTestId('surtax-sentence')).toContainText(/Nel 2027 ti tratterranno 744,89\s€: le addizionali del 2026 in 11 rate da gennaio e l’acconto comunale in 9 rate da marzo\./);
  await expect(plan.getByTestId('surtax-source')).toContainText('Aliquote scritte da te');
  // With the residence the Marginale counts the surtaxes: 1,5% + 0,8% of what is left after INPS → no «non calcolate».
  await expect(marginal.getByTestId('marginal-surtax-missing')).toHaveCount(0);

  // BU2 (U4, K12): the gear of the header opens «Impostazioni delle buste paga»: ONE draft, ONE «Salva».
  const SETTINGS_DOC = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents/payslipSettings/test-user-1';
  const AUTH = { Authorization: 'Bearer owner' };
  const read = async () => JSON.stringify(await (await request.get(SETTINGS_DOC, { headers: AUTH })).json());
  await page.getByRole('button', { name: 'Impostazioni delle buste paga' }).click();
  const settings = page.getByRole('dialog', { name: 'Impostazioni delle buste paga' });
  await expect(settings).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Salva', exact: true })).toBeDisabled(); // nothing changed yet
  await expect(settings).toContainText('Comune Y · Regione X'); // the residences, read-only
  // Cancel: nothing written.
  const before = await read();
  await settings.getByRole('radio', { name: '14' }).click();
  await settings.getByRole('button', { name: 'Annulla' }).click();
  await expect(settings).toHaveCount(0);
  expect(await read()).toBe(before);
  // Save: the payments and an expected line in one go.
  await page.getByRole('button', { name: 'Impostazioni delle buste paga' }).click();
  await settings.getByRole('radio', { name: '14' }).click();
  await settings.getByLabel('Descrizione contiene').fill('festività');
  await settings.getByRole('button', { name: 'Aggiungi voce attesa' }).click();
  await settings.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(settings).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(read, { timeout: 30_000 }).toMatch(/"monthlyPayments":\{"integerValue":"14"\}/);
  expect(await read()).toContain('festività');

  // ── cleanup: payslips and the residence ──────────────────────────────────────────────────────────────────
  await page.goto('/dashboard/buste-paga');
  await expect(page.locator('[data-testid="esploso-wide"] tr[data-row]').first()).toBeVisible({ timeout: 30_000 });
  await deleteAll(page);
  // The expected line typed in the settings would raise a notice in the other specs: the feature's own document goes too.
  await request.delete(SETTINGS_DOC, { headers: AUTH });
});
