/**
 * Runs ONCE (Mac, or the cloud with the Library's zip unpacked in a temp folder):
 *   npx tsx scripts/payslips/extractLayout.mts <folder-with-real-pdfs> [--out __tests__/fixtures/payslips/intesa-layout.json]
 * Reads the anonymised real Intesa Sanpaolo payslips and writes the SKELETON of the layout (doc/buste-paga/README.md § 13 BP1):
 * static labels (text + position) and the «boxes» where amounts sit (right edge, y, section, row, column).
 * NEVER written: any header value (tax code, names, dates, IBAN, registration number, INPS/INAIL positions, C.I.D., barcode)
 * and any amount. Labels come from an allow-list for the header and a deny-list for the rest; the final scan throws
 * if a value-looking string survives. The real PDFs never enter the repository (D-BP0).
 */
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { extractPdfText, type PdfTextItem } from '../../lib/payslips/pdfText';

const AMOUNT = /^-?(\d{1,3}(\.\d{3})*|\d+),\d+$/;
const DATE = /^\d{2}\.\d{2}\.\d{4}$/;
const REF_MONTH = /^\d{2}\/\d{2}$/;
const PERIOD = /^\d{2}\/\d{4}$/;

/** Printed headings of the page's header block (the rest of that block is data about the person). */
const HEADER_LABELS = new Set([
  'INTESA SANPAOLO SpA', 'Sede', 'Legale', 'Codice Fiscale', 'CODICE FISCALE', 'POS.INPS', 'DATA', 'ASS.SOC',
  'DATA ASS.GR.', 'CESS', 'NR.', 'DATA PR.SC', 'QUAL', 'CONTR', 'QUAL ECO', 'PERIODO', 'C.I.D.', 'NUMERO', 'MATRICOLA:',
  'C.C.N.L.', 'POS', 'INAIL-COD RISCHIO', 'A.N.F.TAB.', 'A.N.F.NR. A.N.F.REDD.NUCLEO', 'IMPONIBILE INAIL', 'PART', 'TIME',
  'FPC', 'MASSIMALE IVS', 'TIPO', 'CONTRATTO', 'RETRIBUZIONE MENSILE', 'PAG',
]);
const HEADER_TOP_Y = 633.5; // the voci table header row (checked below)

/** Strings that must never reach the output. */
const DENY = [/^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/, /^IT\d{2}[A-Z]\d{10,}/, /^LBI\d+/, /^\d{6,}/, /BH\d{5,}/];

const HEADER_ROWS: Record<string, string> = {
  inps: 'Contributi', fondo1: 'C/Az Fdo', fondo2: 'Tot ctr', cassa: 'Contr.Az.', fiscale: 'Imp.Det.',
  addizionali: 'Add.Reg.AP', detrazioni: 'Giorni', tfr: 'Imp.TFR',
};

type Item = PdfTextItem;
const eq = (a: number, b: number, t = 1) => Math.abs(a - b) <= t;
const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error('usage: extractLayout.mts <folder-with-real-pdfs> [--out file]');
  const outIdx = process.argv.indexOf('--out');
  const out = outIdx > 0 ? process.argv[outIdx + 1] : '__tests__/fixtures/payslips/intesa-layout.json';
  const files = readdirSync(dir).filter((f) => f.endsWith('.pdf')).sort();
  if (files.length === 0) throw new Error(`no PDF in ${dir}`);
  const pages = await Promise.all(files.map(async (f) => (await extractPdfText(new Uint8Array(readFileSync(path.join(dir, f)))))[0]));
  const ref = pages[0];
  const byText = (items: Item[], s: string) => items.find((i) => i.str === s);

  // --- voci table ---------------------------------------------------------------------------------
  const head = byText(ref.items, 'COD.');
  if (!head || !eq(head.y, HEADER_TOP_Y)) throw new Error('voci header not where expected');
  const colRight = (s: string) => {
    const it = byText(ref.items, s);
    if (!it) throw new Error(`voci header ${s} missing`);
    return it.right;
  };
  const totals = ref.items.find((i) => i.str === 'TOTALI')!;
  const voci = {
    headerY: head.y,
    firstRowY: Math.round((head.y - 15.6) * 10) / 10,
    rowPitch: 7.8,
    totalsY: totals.y,
    codeX: head.x,
    descriptionX: byText(ref.items, 'VOCI RETRIBUTIVE')!.x,
    // Column anchors: right edge of the amounts (header right edges are 0–5 pt off, like the real ones).
    columns: { quantity: 321.1, unitAmount: 378.7, figurative: 441.1, deduction: 513.1, earning: 580.2 },
    headerRights: {
      quantity: colRight("Q.TA'"), unitAmount: colRight('IMP.UNIT.'), figurative: colRight('FIGURATIVO'),
      deduction: colRight('TRATTENUTE'), earning: colRight('COMPETENZE'),
    },
    referenceMonthX: 239.5,
    flagXs: [268.3, 277.9],
  };

  // Observed right edges of the voci amounts must sit close to the declared anchors.
  const vociAmounts = pages.flatMap((p) => p.items.filter((i) => AMOUNT.test(i.str) && i.y < voci.headerY && i.y > voci.totalsY + 1 && !eq(i.y, voci.totalsY)));
  for (const a of vociAmounts) {
    const best = Math.min(...Object.values(voci.columns).map((r) => Math.abs(r - a.right)));
    if (best > 6) throw new Error(`voci amount off every column anchor (right ${a.right}, y ${a.y})`);
  }

  // --- boxes of the lower sections ---------------------------------------------------------------
  const headerY: Record<string, number> = {};
  for (const [section, label] of Object.entries(HEADER_ROWS)) {
    const hit = ref.items.filter((i) => i.str === label && i.y < voci.totalsY).sort((a, b) => b.y - a.y);
    const pick = section === 'fondo2' ? hit[hit.length - 1] : hit[0];
    if (!pick) throw new Error(`section header ${label} missing`);
    headerY[section] = pick.y;
  }
  const sections = Object.entries(headerY).sort((a, b) => b[1] - a[1]);
  const sectionOf = (y: number) => sections.filter(([, hy]) => hy >= y - 0.5).pop()?.[0];

  interface Box { id: string; section: string; row: string; column: string; right: number; y: number }
  const boxes = new Map<string, Box>();
  const rowLabelAt = (items: Item[], y: number) => items.find((i) => eq(i.y, y, 0.5) && i.x > 25 && i.x < 40 && /^(M|A|C|%)$/.test(i.str))?.str ?? '';
  const rightBlockLabels = ref.items.filter((i) => i.x > 450 && i.y < voci.totalsY && !AMOUNT.test(i.str));

  for (const p of pages) {
    for (const a of p.items) {
      if (!AMOUNT.test(a.str) || a.y >= voci.totalsY - 0.5) continue;
      let section: string | undefined;
      let row = '';
      let column = '';
      if (a.right > 455) {
        // Right-hand column: the value sits under its label.
        section = 'right';
        const above = rightBlockLabels.filter((l) => l.y > a.y && l.y - a.y < 18 && Math.abs(l.right - a.right) < 45).sort((x, y) => x.y - y.y)[0];
        column = above ? above.str : 'unlabelled';
        if (a.y < 100) column = 'unlabelled';
      } else {
        section = sectionOf(a.y);
        if (!section) continue;
        row = rowLabelAt(p.items, a.y);
        const header = ref.items.filter((i) => eq(i.y, headerY[section!], 0.5) && !AMOUNT.test(i.str));
        const nearest = header.sort((x, y) => Math.abs(x.right - a.right) - Math.abs(y.right - a.right))[0];
        column = nearest?.str ?? 'unlabelled';
      }
      const id = [section, row || '-', slug(column)].join('.');
      const prev = boxes.get(id);
      if (!prev) boxes.set(id, { id, section, row: row || '-', column, right: a.right, y: a.y });
      else if (!eq(prev.right, a.right, 6) || !eq(prev.y, a.y, 0.5)) {
        // Same label, two places: keep both, told apart by their right edge.
        const alt = `${id}@${Math.round(a.right)}`;
        if (!boxes.has(alt)) boxes.set(alt, { id: alt, section, row: row || '-', column, right: a.right, y: a.y });
      }
    }
  }

  // --- semantic fields: the data model's amounts mapped onto the observed boxes ------------------------
  // right/y as printed by the template; `derived` = no observed amount in the 9 PDFs, taken from the header's right edge.
  const ROWS = { inps: { M: 274.7, A: 266.9, C: 259.1 }, fiscal: { M: 149.9, A: 142.1, C: 134.3 }, deductions: { M: 87.5, A: 79.7, C: 71.9 } };
  const FIELD_SPECS: [string, number, number][] = [
    ...(['M', 'A', 'C'] as const).flatMap((r): [string, number, number][] => [
      [`inps.${r}.taxable`, 90.6, ROWS.inps[r]], [`inps.${r}.contributions`, 148.2, ROWS.inps[r]], [`inps.${r}.ivs1pct`, 201.1, ROWS.inps[r]],
      [`fiscal.${r}.taxable`, 90.6, ROWS.fiscal[r]], [`fiscal.${r}.deductionsTaxable`, 133.8, ROWS.fiscal[r]],
      [`fiscal.${r}.separateTaxable`, 292.3, ROWS.fiscal[r]], [`fiscal.${r}.grossTax`, 321.1, ROWS.fiscal[r]],
      [`fiscal.${r}.totalDeductions`, 378.7, ROWS.fiscal[r]], [`fiscal.${r}.netTax`, 436.3, ROWS.fiscal[r]],
      [`deductions.${r}.days`, 90.6, ROWS.deductions[r]], [`deductions.${r}.employment`, 148.2, ROWS.deductions[r]],
      [`deductions.${r}.spouse`, 191.5, ROWS.deductions[r]], [`deductions.${r}.children`, 263.5, ROWS.deductions[r]],
      [`deductions.${r}.charges`, 383.5, ROWS.deductions[r]], [`deductions.${r}.notEnjoyed`, 436.3, ROWS.deductions[r]],
    ]),
    ['surtaxes.M.regionalPrev', 85.9, 110.9], ['surtaxes.M.regionalCurr', 143.4, 110.9], ['surtaxes.M.municipalPrev', 201.1, 110.9],
    ['surtaxes.M.municipalCurr', 258.7, 110.9], ['surtaxes.M.municipalAdvance', 321.1, 110.9],
    ['pensionFund.taxable', 90.6, 220.1], ['pensionFund.employer', 143.4, 220.1], ['pensionFund.employee', 205.9, 220.1],
    ['pensionFund.extra', 316.3, 220.1], ['pensionFund.exemptTotal', 378.7, 204.5], ['pensionFund.subjectTotal', 441.1, 204.5],
    ['healthFund.taxable', 90.6, 181.1], ['healthFund.employer', 143.4, 181.1], ['healthFund.employee', 201.1, 181.1],
    ['healthFund.percent', 201.1, 173.3],
    ['tfr.taxable', 71.5, 48.5], ['tfr.month', 124.2, 48.5], ['tfr.monthToFund', 181.9, 48.5], ['tfr.monthToTreasury', 244.3, 48.5],
    ['tfr.year', 297.1, 48.5], ['tfr.yearToFund', 354.7, 48.5], ['tfr.yearToTreasury', 402.7, 48.5], ['tfr.rate', 445.9, 48.5],
    ['tfr.gross', 513.1, 48.5], ['tfr.net', 580.2, 48.5],
    ['totals.socialSecurity', 513.1, 282.5], ['totals.fundsAndHealth', 513.1, 251.3], ['totals.fiscal', 513.1, 220.1],
    ['totals.deductions', 513.1, 188.9], ['totals.earnings', 580.2, 188.9], ['totals.netIncapacity', 580.3, 157.7],
    ['totals.netPay', 546.7, 118.7],
    ['linesTotals.deductions', 513.1, voci.totalsY], ['linesTotals.earnings', 580.3, voci.totalsY],
  ];
  const observed = [...boxes.values()];
  const hits = (f: [string, number, number], b: Box) => eq(f[1], b.right, 0.5) && eq(f[2], b.y, 0.5);
  const orphans = observed.filter((b) => !FIELD_SPECS.some((f) => hits(f, b)));
  if (orphans.length) throw new Error(`observed amounts with no field: ${orphans.map((b) => `${b.id}@${b.right},${b.y}`).join(' ')}`);
  const fields = Object.fromEntries(FIELD_SPECS.map((f) => [f[0], { right: f[1], y: f[2], derived: !observed.some((b) => hits(f, b)) }]));
  // The «totali voci» row amounts are the only ones at that y: not part of `boxes` (they sit at totalsY).

  // --- header-block boxes (left-aligned text, positions only) ---------------------------------------
  const headerBoxes = [
    ['period', 'PERIODO'], ['hireDate', 'DATA'], ['groupDate', 'DATA ASS.GR.'], ['qualificationContract', 'QUAL'],
    ['qualificationEconomic', 'QUAL ECO'],
  ].map(([id, label]) => {
    const l = ref.items.find((i) => i.str === label && i.y > 780 && (id !== 'hireDate' || i.x < 200))!;
    return { id, x: l.x, y: Math.round((l.y - 7.8) * 10) / 10, label };
  });
  const salary = ref.items.find((i) => i.str === 'RETRIBUZIONE MENSILE')!;
  const salaryBox = { id: 'monthlySalary', y: salary.y, right: ref.items.find((i) => eq(i.y, salary.y) && AMOUNT.test(i.str))!.right };
  const label = (s: string) => ref.items.find((i) => i.str === s);
  const contractLabel = label('CONTRATTO')!;
  const ccnlLabel = label('C.C.N.L.')!;
  headerBoxes.push({ id: 'contractType', x: label('TIPO')!.x, y: Math.round((contractLabel.y - 7.8) * 10) / 10, label: 'TIPO CONTRATTO' });
  headerBoxes.push({ id: 'ccnl', x: ccnlLabel.x, y: Math.round((ccnlLabel.y - 7.8) * 10) / 10, label: 'C.C.N.L.' });

  // Value-date and IBAN sit in the right-hand column under their labels (the IBAN is printed smaller, 7 pt).
  const ibanLabel = label('IBAN')!;
  const valutaLabel = label('valuta')!;
  headerBoxes.push({ id: 'iban', x: 455.4, y: Math.round((ibanLabel.y - 8.2) * 10) / 10, label: 'IBAN' });
  headerBoxes.push({ id: 'valueDate', x: 489.1, y: Math.round((valutaLabel.y - 7.8) * 10) / 10, label: 'Data valuta' });

  // --- static labels ----------------------------------------------------------------------------
  const labels = ref.items
    .filter((i) => {
      if (AMOUNT.test(i.str) || DATE.test(i.str) || REF_MONTH.test(i.str) || PERIOD.test(i.str)) return false;
      if (i.y > voci.headerY + 0.5) return HEADER_LABELS.has(i.str);
      if (eq(i.y, voci.headerY, 0.5)) return true; // the voci table header itself
      if (i.y < voci.headerY && i.y > voci.totalsY + 0.5) return false; // voci body: codes and descriptions
      return !DENY.some((d) => d.test(i.str)) && !/^\d+$/.test(i.str) && !['X'].includes(i.str);
    })
    .map((i) => ({ str: i.str, x: i.x, y: i.y }));

  const result = {
    source: 'intesa-sanpaolo',
    note: 'Skeleton of the layout: labels and boxes only. No amount, no header value (doc/buste-paga/README.md D-BP0).',
    page: { width: ref.width, height: ref.height },
    font: { name: 'Courier', size: 8, charWidth: 4.8 },
    labels,
    voci,
    headerBoxes,
    salaryBox,
    fields,
  };

  // Last line of defence: nothing value-shaped in the output.
  const text = JSON.stringify(result);
  for (const d of DENY) {
    for (const l of labels) if (d.test(l.str)) throw new Error(`denied string in labels: ${l.str}`);
  }
  if (/\d{2}\.\d{2}\.\d{4}/.test(text)) throw new Error('a date survived');
  writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
  console.log(`${out}: ${labels.length} labels, ${Object.keys(fields).length} fields, from ${files.length} PDFs`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
