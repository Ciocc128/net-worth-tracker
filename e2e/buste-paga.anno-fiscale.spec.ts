/**
 * Buste paga, BP7 (doc/buste-paga/README.md § 13): Anno fiscale and the history tiles on the nine synthetic scenarios
 * (March–November 2026, invented figures). One serial test: it uploads the nine PDFs through the review window, then
 * pins down what the tiles say and deletes what it saved.
 *
 * What it pins down (the engine's results on these nine payslips, worked out in `__tests__/payslipSummaries.test.ts`):
 *   - Anno fiscale: the saldo of December is a refund of 1385,32 € computed by `settlement` on the same data, the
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
  // U7: December's IRPEF from the person's side, not the engine's «−1.385,32».
  await expect(page.getByTestId('december-irpef')).toHaveText(/\+1\.?385,32 · conguaglio a tuo favore/);
  // The gross, the retribuzione alone (D-BP29): 9 × 2.500,00; the Sankey names it on the left.
  await expect(flow).toContainText(/22\.?500,00/);
  // The employer's benefits (R4): 1.000,00 + 675,00 + 1.305,00 + TFR 9 × 185,19 = 4.646,71 (the left node of the last source).
  await expect(flow).toContainText(/4\.?646,71/);
  // D-BP28 with D-BP29, one «netto su lordo dello stipendio»: 16.333,51 over 22.500,00 = 72,59% → 72,6%.
  await expect(page.getByTestId('gross-flow-net-share')).toContainText('72,6%');
  // «Con dicembre (stima)»: the pill appears (an estimate exists) and the figure grows by December's gross.
  await page.getByRole('radio', { name: 'Con dicembre (stima)' }).click();
  await expect(flow).toContainText(/27\.?083,33|27083,33/); // 22.500,00 + 2.500,00 + 2.083,33
  await page.getByRole('radio', { name: 'Da inizio anno' }).click();
  // Netto mese per mese, «Ordinario»: July is −682,83 collected and 1817,17 ordinary.
  const net = page.getByRole('region', { name: 'Netto mese per mese' });
  await expect(net).toContainText('lug');
  await net.getByRole('radio', { name: 'Incassato' }).click();
  await expect(net).toContainText('-683');
  await net.getByRole('radio', { name: 'Ordinario' }).click();
  await expect(net).not.toContainText('-683');
  // Benefit (R4): the salary's net 16.333,51 + benefits 7.646,71 (with the TFR 1.666,71 and the plan's net 3.000,00).
  const benefits = page.getByRole('region', { name: 'Benefit dell’azienda' });
  await expect(benefits).toContainText(/1\.?666,71/);
  await expect(benefits).toContainText(/3\.?000,00/);
  await expect(benefits).toContainText(/23\.?980,22/);
  // With the estimated December the fund and the TFR grow on the thirteenth: 7.646,71 + 229,17 + 75 + 145 + 339,51.
  await expect(benefits).toContainText(/8\.?435,39/);

  // ── BP11 (D-BP30): the Sell to Cover refund typed on July ─────────────────────────────────────────────────────
  // The July plan: 923D 5.000,00 + 9252 500,00 = 5.500,00 assigned, 9260 2.500,00 of taxes → 3.000,00 of shares kept.
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-07"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  const julyDialog = page.getByRole('dialog');
  const planPanel = julyDialog.getByTestId('equity-plan-panel');
  await expect(planPanel.getByTestId('equity-plan-assigned')).toHaveText(/5\.?500,00/);
  await expect(planPanel.getByTestId('equity-plan-kept')).toHaveText(/3\.?000,00/);
  await planPanel.getByLabel('Rimborso Sell to Cover').fill('2400');
  // 5.500,00 − 2.500,00 − 2.400,00 = 600,00, while typing.
  await expect(planPanel.getByTestId('equity-plan-kept')).toHaveText(/600,00/);
  await planPanel.getByRole('button', { name: 'Salva il rimborso' }).click();
  await expect(page.getByText('Rimborso salvato')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The Esploso: «Fuori busta» 2.400,00 and Incassato −682,83 + 2.400,00 = 1.717,17.
  const julyRow = page.locator('[data-testid="esploso-wide"] tr[data-row="2026-07"]');
  await expect(julyRow).toContainText(/2\.?400,00/);
  await expect(julyRow).toContainText(/1\.?717,17/);
  // The Sankey: the plan is a source of its own, 5.500,00 → taxes 2.500,00, cash 2.400,00, shares 600,00.
  await expect(flow).toContainText('Piano azionario');
  await expect(flow).toContainText(/5\.?500,00/);
  await expect(flow).toContainText('Azioni tenute');
  await expect(flow).toContainText('Contanti dal Sell to Cover');

  // ── Anno fiscale ──────────────────────────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Anno fiscale' }).first().click();
  await expect(page).toHaveURL(/tab=anno/);
  await expect(page.getByRole('heading', { name: /A dicembre il conguaglio ti rimborserà circa 1\.?385/ })).toBeVisible({ timeout: 30_000 });
  const saldo = page.getByTestId('settlement-saldo');
  await expect(saldo).toContainText(/\+1\.?385,32/);
  // BU1 (AF2): the account in two sentences, and no rounding row when it prints zero (D-BU18).
  await expect(page.getByTestId('settlement-account')).toContainText(/Il conto: IRPEF dovuta sull’anno 4\.?483,42\s€\s−\sgià trattenuta 5\.?868,74\s€\s=\s\+1\.?385,32\s€\sa tuo favore\./);
  await expect(page.getByTestId('settlement-causes')).not.toContainText('Arrotondamenti e altro');
  // The four rows add up to the saldo (D-BP31): plan, deductions recovered, December and the thirteenth, the residual.
  const causes = page.getByTestId('settlement-causes');
  await expect(causes).toContainText('Piano azionario');
  await expect(causes).toContainText(/\+892,63/); // plan taxes withheld above its cost with the lost deductions
  await expect(causes).toContainText(/\+1\.?299,54/);
  await expect(causes).toContainText(/−806,85/); // to pay: ink, with the minus sign
  await expect(causes).not.toContainText('Anno incompleto');
  await expect(page.getByTestId('income-gap')).toContainText(/sovrastimando il tuo reddito/);

  // BP13 (§ 16.4 R5, D-BP34): the Marginale lists the jumps of 2026 as points, and without a residence the surtaxes are
  // «non calcolate», never 0,00.
  const marginal = page.getByTestId('marginal');
  await expect(marginal.getByTestId('marginal-jump')).toHaveCount(3);
  // BU1 (AF4): the jumps in words sit behind «Come si calcola», and the rows end in what goes away of 100 €.
  await expect(marginal.getByTestId('marginal-gone')).toContainText('Vanno via');
  await marginal.getByRole('button', { name: 'Come si calcola: La marginale' }).click();
  await expect(page.getByTestId('marginal-jumps')).toContainText(/Oltre 20\.?000\s€: \+1\.?000\s€/);
  await expect(page.getByTestId('marginal-jumps')).toContainText(/Oltre 35\.?000\s€: −65\s€/);
  await page.keyboard.press('Escape');
  await expect(marginal.getByTestId('marginal-surtax-missing')).toContainText('non calcolate: indica la residenza');

  // BP14 — no residence: the surtax tile asks for it (D-BP36): a dataset municipality from the list, saved by reference.
  await expect(page.getByTestId('surtax-no-residence')).toBeVisible();
  await page.getByTestId('surtax-no-residence').getByRole('button', { name: 'Indica la residenza' }).click();
  const params = page.getByTestId('payslip-parameters');
  await expect(params).toBeVisible();
  // BU1 (U10): the municipality is a searchable combobox («tor» finds Torino).
  await params.getByLabel('Comune di residenza').fill('tor');
  await page.getByRole('button', { name: /^Torino/ }).click();
  const preset = params.getByTestId('surtax-preset');
  await expect(preset).toContainText('Torino · Piemonte');
  await expect(preset).toContainText('2,68% fino a 28.000');
  await expect(preset.getByTestId('surtax-presumed')).toHaveText('presunto');
  await expect(preset).toContainText('Aliquote aggiornate al 09/12/2026');
  await params.getByRole('button', { name: 'Salva la residenza' }).click();
  await expect(params.getByRole('status')).toHaveText('Salvata', { timeout: 30_000 });
  const plan = page.getByTestId('surtax-plan');
  await expect(plan).toBeVisible({ timeout: 30_000 });
  // R = 29.334,375. Piemonte: 15.000 × 1,62% + 13.000 × 2,68% + 1.334,375 × 3,31% = 243,00 + 348,40 + 44,17 = 635,57.
  // Torino (above 11.790, progressive on all): 28.000 × 0,8% + 1.334,375 × 1,1% = 224,00 + 14,68 = 238,68; acconto × 30% = 71,60.
  await expect(plan).toContainText(/635,57/);
  await expect(plan).toContainText(/238,68/);
  await expect(plan).toContainText(/71,60/);
  await expect(plan.getByTestId('surtax-source')).toContainText('presunto');

  // «Altro comune»: the rates typed by hand, as before BP14.
  await params.getByLabel('Comune di residenza').click();
  await page.getByRole('button', { name: 'Altro comune: scrivo le aliquote' }).click();
  await params.getByLabel('Regione').fill('Regione X');
  await params.getByLabel('Nome del comune').fill('Comune Y');
  await params.getByLabel('Aliquota %').first().fill('1,5');
  await params.getByLabel('Aliquota comunale %').fill('0,8');
  await params.getByLabel('Soglia di esenzione comunale €').fill('10000');
  await params.getByRole('button', { name: 'Salva la residenza' }).click();
  // 29.334,375 × 1,5% = 440,02 · × 0,8% = 234,68 · acconto 234,68 × 30% = 70,40
  await expect(plan).toContainText(/440,02/, { timeout: 30_000 });
  await expect(plan).toContainText(/234,68/);
  await expect(plan).toContainText(/70,40/);
  await expect(plan).toContainText('Aliquote scritte da te');
  // With the residence the Marginale counts the surtaxes: 1,5% + 0,8% of what is left after INPS → no «non calcolate».
  await expect(marginal.getByTestId('marginal-surtax-missing')).toHaveCount(0);

  // ── cleanup: payslips and the residence ──────────────────────────────────────────────────────────────────
  await page.goto('/dashboard/buste-paga');
  await expect(page.locator('[data-testid="esploso-wide"] tr[data-row]').first()).toBeVisible({ timeout: 30_000 });
  await deleteAll(page);
});
