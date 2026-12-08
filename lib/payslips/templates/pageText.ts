/** Row helpers shared by the templates: items grouped by baseline, words joined by a space. */
import type { PdfTextItem } from '../pdfText';

export interface TextRow {
  y: number;
  items: PdfTextItem[];
  text: string;
}

/** Groups items whose baselines differ by at most `tol` points; rows from the top of the page down. */
export function groupRows(items: PdfTextItem[], tol = 2): TextRow[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: TextRow[] = [];
  for (const it of sorted) {
    const row = rows.find((r) => Math.abs(r.y - it.y) <= tol);
    if (row) row.items.push(it);
    else rows.push({ y: it.y, items: [it], text: '' });
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    r.text = r.items.map((i) => i.str).join(' ');
  }
  return rows;
}

/** Words of one baseline between two left edges, joined by single spaces. */
export function textBetween(items: PdfTextItem[], y: number, fromX: number, toX: number, tol = 2): string {
  return items
    .filter((i) => Math.abs(i.y - y) <= tol && i.x >= fromX && i.x < toX)
    .sort((a, b) => a.x - b.x)
    .map((i) => i.str.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `dd.mm.yyyy` → `yyyy-mm-dd`; `null` when it is not a date. */
export function dotDateToIso(s: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
