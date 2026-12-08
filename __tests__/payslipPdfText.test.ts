import { describe, expect, it } from 'vitest';
import { buildScenarios } from './fixtures/payslips/scenarios';
import { renderPayslipPdf } from './fixtures/payslips/renderPayslipPdf';
import layout from './fixtures/payslips/intesa-layout.json';
import { extractPdfText } from '@/lib/payslips/pdfText';
import { anchorsFromHeaders, assignColumn } from '@/lib/payslips/columns';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { parseItalianAmount } from '@/lib/payslips/italianNumber';

const scenarios = buildScenarios();

describe('extractPdfText on the synthetic payslips', () => {
  it.each(scenarios.map((s) => [s.period, s.expected] as const))('%s: every amount sits in its box (right edge ≤ 0,5 pt, y ≤ 0,5 pt)', async (_p, expected) => {
    const { bytes, placements } = await renderPayslipPdf(expected);
    const pages = await extractPdfText(bytes);
    expect(pages).toHaveLength(1);
    expect(pages[0].width).toBe(595);
    const items = pages[0].items;
    const amounts = placements.filter((p) => p.kind === 'amount');
    expect(amounts.length).toBeGreaterThan(30);
    for (const p of amounts) {
      const hit = items.find((it) => it.str === p.text && Math.abs(it.right - p.edge) <= 0.5 && Math.abs(it.y - p.y) <= 0.5);
      expect(hit, `${p.key} «${p.text}» at right ${p.edge}, y ${p.y}`).toBeDefined();
    }
  });

  it.each(scenarios.map((s) => [s.period, s.expected] as const))('%s: assignColumn gives the scenario\'s column to every voci amount', async (_p, expected) => {
    const { bytes, placements } = await renderPayslipPdf(expected);
    const [page] = await extractPdfText(bytes);
    const anchors = anchorsFromHeaders(
      page.items,
      { quantity: "Q.TA'", unitAmount: 'IMP.UNIT.', figurative: 'FIGURATIVO', deduction: 'TRATTENUTE', earning: 'COMPETENZE' },
      layout.voci.headerY,
    );
    expect(anchors).toHaveLength(5);
    const vociAmounts = placements.filter((p) => p.kind === 'amount' && p.column);
    expect(vociAmounts.length).toBeGreaterThanOrEqual(8);
    for (const p of vociAmounts) {
      const it = page.items.find((i) => i.str === p.text && Math.abs(i.y - p.y) <= 0.5 && Math.abs(i.right - p.edge) <= 0.5)!;
      expect(it, p.key).toBeDefined();
      // The unit column is read as the unit; the three money columns by their own header.
      expect(assignColumn(it, anchors)?.key, `${p.key} «${p.text}»`).toBe(p.column);
    }
  });

  it('round-trips the amounts: the text read back parses to the number drawn', async () => {
    const d = scenarios[3].expected; // June
    const { bytes } = await renderPayslipPdf(d);
    const [page] = await extractPdfText(bytes);
    const net = page.items.find((i) => Math.abs(i.right - layout.fields['totals.netPay'].right) <= 0.5 && Math.abs(i.y - layout.fields['totals.netPay'].y) <= 0.5)!;
    expect(parseItalianAmount(net.str)).toBe(d.totals.netPay);
  });

  it('does not detach the caller\'s buffer', async () => {
    const { bytes } = await renderPayslipPdf(scenarios[0].expected);
    const before = bytes.byteLength;
    await extractPdfText(bytes);
    expect(bytes.byteLength).toBe(before);
  });

  // Safari up to 26.3 has no `ReadableStream[Symbol.asyncIterator]`: pdfjs opened and painted the payslip, then its
  // `getTextContent()` (`for await` over a stream) threw, and every upload fell back to the manual fields (2026-12-08).
  it('reads the text in an engine whose streams are not async-iterable (Safari 26.3)', async () => {
    const { bytes } = await renderPayslipPdf(scenarios[0].expected);
    const withIterator = await extractPdfText(bytes);
    const proto = ReadableStream.prototype;
    const saved = Object.getOwnPropertyDescriptor(proto, Symbol.asyncIterator)!;
    Reflect.deleteProperty(proto, Symbol.asyncIterator);
    try {
      const pages = await extractPdfText(bytes);
      expect(pages[0].items.length).toBeGreaterThan(30);
      expect(pages).toEqual(withIterator);
    } finally {
      Object.defineProperty(proto, Symbol.asyncIterator, saved);
    }
  });

  it('a PDF with no text layer gives pages with no items (the caller says «il PDF non contiene testo»)', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const pages = await extractPdfText(await doc.save());
    expect(pages).toHaveLength(1);
    expect(pages[0].items).toHaveLength(0);
  });
});

describe('the generator is deterministic', () => {
  it('two renders of every scenario are byte-equal', async () => {
    for (const s of scenarios) {
      const a = await renderPayslipPdf(s.expected);
      const b = await renderPayslipPdf(s.expected);
      expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    }
  });
});

describe('the committed fixtures are what the generator writes', () => {
  // `npx tsx scripts/payslips/generateFixtures.mts` rewrites them; a change to the scenarios or the layout must be committed with them.
  const dir = path.join(__dirname, 'fixtures/payslips/generated');
  it.each(scenarios.map((s) => [s.period, s.expected] as const))('%s: PDF and JSON', async (period, expected) => {
    expect(existsSync(path.join(dir, `cedolino_${period}.pdf`))).toBe(true);
    const { bytes } = await renderPayslipPdf(expected);
    expect(Buffer.from(bytes).equals(readFileSync(path.join(dir, `cedolino_${period}.pdf`)))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir, `cedolino_${period}.json`), 'utf8'))).toEqual(expected);
  });
});
