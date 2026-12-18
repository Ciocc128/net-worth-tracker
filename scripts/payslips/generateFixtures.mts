/**
 * Writes the synthetic payslips: `cedolino_YYYY-MM.pdf` and `cedolino_YYYY-MM.json` (the expected parse), from the
 * scenarios and the layout skeleton (doc/buste-paga/README.md § 13 BP1). Deterministic: two runs, equal bytes.
 *   npx tsx scripts/payslips/generateFixtures.mts [outDir]   (default: __tests__/fixtures/payslips/generated)
 * The PDF generator lives in `__tests__/fixtures/payslips/renderPayslipPdf.ts`, shared with the tests.
 */
import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { buildAllScenarios } from '../../__tests__/fixtures/payslips/scenarios';
import { renderPayslipPdf } from '../../__tests__/fixtures/payslips/renderPayslipPdf';

const outDir = path.resolve(process.argv[2] ?? '__tests__/fixtures/payslips/generated');
mkdirSync(outDir, { recursive: true });
for (const s of buildAllScenarios()) {
  const { bytes } = await renderPayslipPdf(s.expected);
  writeFileSync(path.join(outDir, `cedolino_${s.period}.pdf`), bytes);
  writeFileSync(path.join(outDir, `cedolino_${s.period}.json`), JSON.stringify(s.expected, null, 1) + '\n');
}
console.log(`${outDir}: ${buildAllScenarios().length} PDFs and JSONs`);
