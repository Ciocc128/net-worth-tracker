import { describe, expect, it } from 'vitest';
import { anchorsFromHeaders, assignColumn } from '@/lib/payslips/columns';
import type { PdfTextItem } from '@/lib/payslips/pdfText';

const item = (str: string, right: number, y = 100): PdfTextItem => ({ str, x: right - str.length * 4.8, y, width: str.length * 4.8, height: 8, right });

describe('anchorsFromHeaders', () => {
  const row = [item('FIGURATIVO', 441.1, 633.5), item('TRATTENUTE', 508.3, 633.5), item('COMPETENZE', 575.5, 633.5), item('ALTRO', 300, 600)];
  it('takes the right edge of each header on the row, ignoring other rows', () => {
    const anchors = anchorsFromHeaders(row, { figurative: 'FIGURATIVO', deduction: 'TRATTENUTE', earning: 'COMPETENZE', other: 'ALTRO' }, 633.5);
    expect(anchors).toEqual([
      { key: 'figurative', right: 441.1 },
      { key: 'deduction', right: 508.3 },
      { key: 'earning', right: 575.5 },
    ]);
  });
  it('allows a small vertical drift, not a different row', () => {
    expect(anchorsFromHeaders(row, { earning: 'COMPETENZE' }, 634.8)).toHaveLength(1);
    expect(anchorsFromHeaders(row, { earning: 'COMPETENZE' }, 640)).toHaveLength(0);
  });
});

describe('assignColumn', () => {
  const anchors = [
    { key: 'figurative', right: 441.1 },
    { key: 'deduction', right: 508.3 },
    { key: 'earning', right: 575.5 },
  ];
  it('picks the nearest right edge whatever the length of the number', () => {
    // 5 pt off the deduction header (as on the real pages) and a long number: the right edge still decides.
    const hit = assignColumn(item('1.234,56', 513.1), anchors);
    expect(hit?.key).toBe('deduction');
    expect(hit?.distance).toBeCloseTo(4.8, 6);
    expect(assignColumn(item('9,99', 513.1), anchors)?.key).toBe('deduction');
  });
  it('refuses an amount farther than the tolerance from every column', () => {
    // Right edge 545: 36.7 from the deduction anchor, 30.5 from the earning one — both beyond the 20 pt tolerance.
    expect(assignColumn(item('5,00', 545), anchors)).toBeNull();
    expect(assignColumn(item('5,00', 545), anchors, 40)?.key).toBe('earning');
  });
  it('is null without anchors', () => {
    expect(assignColumn(item('5,00', 500), [])).toBeNull();
  });
});
