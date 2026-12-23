/**
 * The MEF list reader and the update proposal of the preset surtaxes (D-BP39 K1, doc/buste-paga/README.md § 19). The rows are
 * public lines of the MEF's 2025 and 2026 lists (the five preset cities); every expected figure is the one in the line, read
 * by hand in the comment beside it.
 */
import { describe, expect, it } from 'vitest';
import { MefFormatError, mefRatesOf, parseItalianNumber, parseMefCsv } from '@/lib/payslips/tax/surtaxes/mefCsv';
import { applyChangesToSource, planMunicipalityUpdates, renderMunicipalityBlock } from '@/lib/payslips/tax/surtaxes/mefUpdate';
import { SURTAX_DATASETS } from '@/lib/payslips/tax/surtaxes/dataset';
import { readFileSync } from 'node:fs';

const HEADER =
  'CODICE_CATASTALE;COMUNE;PR;NUMERO_DELIBERA;DATA_DELIBERA;DATA_PUBBLICAZIONE;NOTE;MULTIALIQ;ALIQUOTA;FASCIA;ALIQUOTA_2;FASCIA_2;ALIQUOTA_3;FASCIA_3;ALIQUOTA_4;FASCIA_4;ALIQUOTA_5;FASCIA_5;ALIQUOTA_6;FASCIA_6;ALIQUOTA_7;FASCIA_7;ALIQUOTA_8;FASCIA_8;ALIQUOTA_9;FASCIA_9;ALIQUOTA_10;FASCIA_10;ALIQUOTA_11;FASCIA_11;ALIQUOTA_12;FASCIA_12;FLAG_NUOVA;IMPORTO_ESENTE';
const csv = (...lines: string[]) => [HEADER, ...lines].join('\r\n');
const parse = (...lines: string[]) => parseMefCsv(csv(...lines), 1);

const BARI_25 = 'A662;BARI;BA;42;31/07/2012;20/12/2025;CONFERMA;SI;0;Esenzione per redditi imponibili fino a euro 15.000,00;,8;Aliquota unica;;;;;;;;;;;;;;;;;;;;;2;15000';
const BARI_26_EMPTY = 'A662;BARI;BA;;;;;NO;0*;;;;;;;;;;;;;;;;;;;;;;;;;0';
const PADOVA_26 =
  'G224;PADOVA;PD;91;20/10/2025;02/02/2026;MODIFICA;SI;0;Esenzione per redditi imponibili fino a euro 15.000,00;,78;Applicabile a scaglione di reddito fino a euro 28.000,00;,79;Applicabile a scaglione di reddito da euro 28.000,01 fino a euro 50.000,00;,8;Applicabile a scaglione di reddito oltre euro 50.000,00;;;;;;;;;;;;;;;;;4;15000';
const TORINO_25 =
  'L219;TORINO;TO;195;29/03/2022;20/12/2025;DELIBERA ADOTTATA EX ART. 1, COMMA 751, L. 207/2024;SI;0,8;Applicabile a scaglione di reddito fino a euro 15.000,00;,8;Applicabile a scaglione di reddito da euro 15.000,01 fino a euro 28.000,00;1,1;Applicabile a scaglione di reddito da euro 28.000,01 fino a euro 50.000,00;1,2;Applicabile a scaglione di reddito oltre euro 50.000,00;0;Esenzione per redditi imponibili fino a euro 11.790,00;;;;;;;;;;;;;;;0;0';

describe('the MEF list reader', () => {
  it('reads the decimal comma and the thousands dot', () => {
    expect(parseItalianNumber(',8')).toBe(0.8);
    expect(parseItalianNumber('1,1')).toBe(1.1);
    expect(parseItalianNumber('15.000,01')).toBe(15000.01);
    expect(() => parseItalianNumber('0*')).toThrow(MefFormatError);
  });

  it('reads a flat rate with an exemption (Bari: 0,8% above 15.000)', () => {
    expect(mefRatesOf(parse(BARI_25).get('A662')!)).toEqual({ rate: 0.8, exemptionThreshold: 15000 });
  });

  it('merges adjacent bands at the same rate (Torino: 0,8 to 15.000 and 0,8 to 28.000 are one band to 28.000)', () => {
    expect(mefRatesOf(parse(TORINO_25).get('L219')!)).toEqual({
      brackets: [
        { upTo: 28000, rate: 0.8 },
        { upTo: 50000, rate: 1.1 },
        { upTo: null, rate: 1.2 },
      ],
      exemptionThreshold: 11790,
    });
  });

  it('says «no rates» for 0* and throws on a phrase it does not know', () => {
    expect(mefRatesOf(parse(BARI_26_EMPTY).get('A662')!)).toBeUndefined();
    const odd = BARI_25.replace('Aliquota unica', 'Aliquota speciale');
    expect(() => mefRatesOf(parse(odd).get('A662')!)).toThrow(/unknown band text/);
  });

  it('refuses a list with another header or too few rows', () => {
    expect(() => parseMefCsv(csv(BARI_25).replace('NUMERO_DELIBERA', 'N_DELIBERA'), 1)).toThrow(/column 4/);
    expect(() => parseMefCsv(csv(BARI_25))).toThrow(/expected about 7.900/);
  });
});

describe('the update proposal', () => {
  const d = SURTAX_DATASETS[2026];
  // Bari as the file had it before the MEF's confirmation of 2026 (2025 rates, presumed): the state the update starts from.
  const bariBefore = { ...d.municipalities.A662, dataYear: 2025, status: 'presumed' as const, collectedOn: '2026-12-09' };
  const only = (...codes: string[]) => Object.fromEntries(codes.map((c) => [c, c === 'A662' ? bariBefore : d.municipalities[c]]));

  it('proposes nothing when the lists say what the file says (Padova 2026 verified; Bari 2026 at 0* with 2025 rates, presumed)', () => {
    const plan = planMunicipalityUpdates(2026, only('G224', 'A662'), parse(PADOVA_26, BARI_26_EMPTY), parse(BARI_25), '2027-01-10');
    expect(plan.changes).toEqual([]);
    expect(plan.warnings).toEqual([]);
  });

  it('turns a presumed row into a verified one when the year gets its rates (after 20 December)', () => {
    // Bari's 2026 line now carries the MEF's own confirmation: same 0,8% above 15.000, act 42 of 31/07/2012.
    const bari26 = BARI_25.replace('20/12/2025', '20/12/2026');
    const plan = planMunicipalityUpdates(2026, only('A662'), parse(bari26), parse(BARI_25), '2026-12-22');
    expect(plan.changes).toHaveLength(1);
    const c = plan.changes[0];
    expect(c.what).toEqual(['anno dell\'atto 2025 → 2026', 'stato presumed → verified']);
    expect(c.after).toMatchObject({ dataYear: 2026, status: 'verified', rate: 0.8, exemptionThreshold: 15000, collectedOn: '2026-12-22', act: 'Delibera n. 42 del 31/07/2012, confermata' });
    expect(c.after.sources).toEqual(d.municipalities.A662.sources); // what a person wrote stays
  });

  it('proposes the new rate when a municipality changes it (Bari to 0,9% with the same exemption)', () => {
    const plan = planMunicipalityUpdates(2026, only('A662'), parse('A662;BARI;BA;7;15/12/2026;16/12/2026;MODIFICA;SI;0;Esenzione per redditi imponibili fino a euro 15.000,00;,9;Aliquota unica;;;;;;;;;;;;;;;;;;;;;2;15000'), parse(BARI_25), '2026-12-22');
    expect(plan.changes[0].what).toContain('aliquote: 0.8% unica, esenzione fino a 15000 → 0.9% unica, esenzione fino a 15000');
    expect(plan.changes[0].after.act).toBe('Delibera n. 7 del 15/12/2026');
  });

  it('keeps the row and warns when a phrase cannot be read', () => {
    const odd = PADOVA_26.replace('Applicabile a scaglione di reddito oltre euro 50.000,00', 'Reddito molto alto');
    const plan = planMunicipalityUpdates(2026, only('G224'), parse(odd), undefined, '2026-12-22');
    expect(plan.changes).toEqual([]);
    expect(plan.warnings[0]).toMatch(/Padova \(G224\).*unknown band text/);
  });

  it('writes a block back in the file\'s own layout, and only the changed one', () => {
    const file = readFileSync('lib/payslips/tax/surtaxes/2026.ts', 'utf8');
    const same = renderMunicipalityBlock(d.municipalities.L219);
    // Rendering an unchanged entry reproduces the file's block byte for byte (so a diff shows only real changes).
    for (const code of ['A662', 'F205', 'G224', 'L219']) expect(file).toContain(renderMunicipalityBlock(d.municipalities[code]));
    expect(same).toContain("sources: [MEF('TO', 'L219')],");
    const bari26 = BARI_25.replace('20/12/2025', '20/12/2026');
    const plan = planMunicipalityUpdates(2026, only('A662'), parse(bari26), parse(BARI_25), '2026-12-22');
    const next = applyChangesToSource(file, plan.changes, '2026-12-22');
    expect(next).toContain("updatedOn: '2026-12-22',");
    expect(next).toContain("status: 'verified',\n    },\n    F205");
    expect(next.replace(/updatedOn: '[^']+'/, '').length).toBeLessThan(file.length + 200);
    // Roma keeps its hand-written note untouched.
    expect(next).toContain('Il taglio annunciato a novembre 2026 non è deliberato.');
  });
});
