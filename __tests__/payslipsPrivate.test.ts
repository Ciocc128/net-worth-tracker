/**
 * Real, anonymised Intesa payslips (D-BP0): read only when `.private/fixture_buste_paga/` exists (the owner's Mac).
 * BP1 checks the layout skeleton against them: every amount outside the voci table sits on a field of the skeleton and
 * every voci amount on one of its column anchors. The field-by-field comparison with `expected/*.json` is BP2's.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import layout from './fixtures/payslips/intesa-layout.json';
import { extractPdfText } from '@/lib/payslips/pdfText';
import { parseItalianAmount } from '@/lib/payslips/italianNumber';

const DIR = path.resolve(__dirname, '../.private/fixture_buste_paga/pdf');

describe.skipIf(!existsSync(DIR))('real payslips match the layout skeleton', () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.pdf')).sort() : [];
  it.each(files)('%s', async (file) => {
    const [page] = await extractPdfText(new Uint8Array(readFileSync(path.join(DIR, file))));
    const amounts = page.items.filter((i) => parseItalianAmount(i.str) !== null);
    expect(amounts.length).toBeGreaterThan(20);
    const fields = Object.values(layout.fields) as { right: number; y: number }[];
    const cols = Object.values(layout.voci.columns);
    for (const a of amounts) {
      const inVoci = a.y < layout.voci.headerY && a.y > layout.voci.totalsY + 1;
      const onField = fields.some((f) => Math.abs(f.right - a.right) <= 0.6 && Math.abs(f.y - a.y) <= 0.6);
      const onColumn = cols.some((r) => Math.abs(r - a.right) <= 6);
      // The header block holds amounts too (monthly salary, INAIL base); they are outside the skeleton's fields.
      const inHeader = a.y > layout.voci.headerY;
      expect(inHeader || (inVoci ? onColumn : onField), `amount at right ${a.right}, y ${a.y}`).toBe(true);
    }
  });
});
