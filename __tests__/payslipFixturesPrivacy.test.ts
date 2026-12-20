/**
 * The fork is public (D-BP0): no real payslip datum may enter the repository (WORKFLOW.md rule 7).
 * Always on: the layout skeleton and the generated fixtures carry only labels, positions and invented figures.
 * With `.private/` present (the Mac): the forbidden strings listed in `.private/forbidden.txt`, and the real salary
 * figures read from the real PDFs, must appear in no tracked file.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { extractPdfText } from '@/lib/payslips/pdfText';
import { SYNTHETIC_HEADER } from './fixtures/payslips/scenarios';

const ROOT = path.resolve(__dirname, '..');
const PRIVATE = path.join(ROOT, '.private');
const SCANNED_DIRS = ['__tests__', 'e2e', 'scripts', 'lib', 'types', 'app', 'components', 'doc'];
const SKIP = new Set(['node_modules', '.next', 'generated']);

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|json|md|txt|csv)$/.test(name) && st.size < 2_000_000) out.push(p);
  }
  return out;
}

const layoutText = readFileSync(path.join(__dirname, 'fixtures/payslips/intesa-layout.json'), 'utf8');

describe('the layout skeleton is a skeleton', () => {
  const layout = JSON.parse(layoutText);
  it('has no date, no amount, no identifier-shaped string among its labels', () => {
    for (const l of layout.labels as { str: string }[]) {
      expect(l.str).not.toMatch(/^\d{2}\.\d{2}\.\d{4}$/); // a date
      expect(l.str).not.toMatch(/^-?(\d{1,3}(\.\d{3})*|\d+),\d+$/); // an amount
      expect(l.str).not.toMatch(/^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/); // a tax code
      expect(l.str).not.toMatch(/^IT\d{2}[A-Z]\d{10,}/); // an IBAN
      expect(l.str).not.toMatch(/\d{6,}/); // a registration number, a barcode
    }
  });
  it('carries positions, never values', () => {
    expect(layoutText).not.toMatch(/\d{2}\.\d{2}\.\d{4}/);
    expect(Object.keys(layout)).toEqual(['source', 'note', 'page', 'font', 'labels', 'voci', 'headerBoxes', 'salaryBox', 'salaryComponents', 'fields']);
  });
});

describe('the synthetic header is the invented one', () => {
  it('uses the placeholder identity of the dossier', () => {
    expect(SYNTHETIC_HEADER.taxCode).toBe('RSSMRA80A01H501U');
    expect(SYNTHETIC_HEADER.iban).toMatch(/^IT00X0+$/);
  });
});

describe.skipIf(!existsSync(path.join(PRIVATE, 'forbidden.txt')))('forbidden strings (`.private/forbidden.txt`)', () => {
  const forbidden = existsSync(path.join(PRIVATE, 'forbidden.txt'))
    ? readFileSync(path.join(PRIVATE, 'forbidden.txt'), 'utf8').split('\n').map((s) => s.trim()).filter((s) => s.length >= 4 && !s.startsWith('#'))
    : [];
  it('appear in no tracked source, fixture or document', () => {
    const files = SCANNED_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
    const hits: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const s of forbidden) if (text.includes(s)) hits.push(`${path.relative(ROOT, f)} contains a forbidden string`);
    }
    expect(hits).toEqual([]);
  });
});

describe.skipIf(!existsSync(path.join(PRIVATE, 'fixture_buste_paga', 'pdf')))('real salary figures (`.private/fixture_buste_paga/pdf`)', () => {
  it('«RETRIBUZIONE MENSILE» of the real PDFs appears in no tracked file', async () => {
    const dir = path.join(PRIVATE, 'fixture_buste_paga', 'pdf');
    const figures = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.pdf'))) {
      const [page] = await extractPdfText(new Uint8Array(readFileSync(path.join(dir, f))));
      const label = page.items.find((i) => i.str === 'RETRIBUZIONE MENSILE')!;
      const v = page.items.find((i) => Math.abs(i.y - label.y) <= 0.5 && /^\d{1,3}(\.\d{3})*,\d{2}$/.test(i.str));
      if (v) figures.add(v.str);
    }
    expect(figures.size).toBeGreaterThan(0);
    const files = SCANNED_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
    const hits: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const s of figures) {
        const n = s.replace(/\./g, '').replace(',', '.'); // 2.500,00 → 2500.00
        if (text.includes(s) || text.includes(n)) hits.push(path.relative(ROOT, f));
      }
    }
    expect([...new Set(hits)]).toEqual([]);
  });
});
