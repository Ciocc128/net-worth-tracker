/**
 * Regression tests of the review of PR #361 (D-BP82). Figures are the synthetic scenarios' and the «anno minimo» of § 20.7
 * (invented); each reference value is worked out above its assertion.
 */
import { describe, expect, it } from 'vitest';
import { decemberG, januaryToNovember, variantD } from './fixtures/payslips/closingYear';
import { buildScenarios } from './fixtures/payslips/scenarios';
import { eur } from '@/lib/payslips/payslipNarrative';
import { describeDecemberIrpef, describeDecemberSettlement } from '@/lib/payslips/summary/decemberRow';
import { buildFiscalYear, buildFiscalVerdict, comparedFigures, describeActualYear, describeSettlementAccount } from '@/lib/payslips/summary/fiscalYear';
import { PAYSLIP_ENGINE_VERSION } from '@/lib/payslips/tax/version';
import type { Payslip } from '@/types/payslip';

const ok = (slips: Payslip[]) => {
  const model = buildFiscalYear(slips, 2026);
  if (model.status !== 'ok') throw new Error(model.status);
  return model;
};

describe('before November the account names the engine’s conguaglio', () => {
  it('says what is withheld between the last payslip and December, then the same parts as the headline', () => {
    const upToOctober = buildScenarios()
      .map((s, i) => ({ ...s.expected, id: `p${i}`, employerId: 'e', sequence: 1 }) as unknown as Payslip)
      .filter((p) => p.period < '2026-11');
    const model = ok(upToOctober);
    expect(model.estimate!.december).toBe(-1400.08);
    expect(model.estimate!.conguaglio).toBe(-2386.17);
    // due 4.469,95 − borne 5.492,33 = 1.022,38 in favour; the saldo is 1.400,08, so 377,70 are still to be withheld.
    expect(describeSettlementAccount(model)!.account).toBe(
      `Il conto: IRPEF dovuta sull’anno ${eur(4469.95)} − già trattenuta ${eur(5492.33)} = +${eur(1022.38)} a tuo favore. ` +
        `Fra l’ultimo cedolino e dicembre l’azienda tratterrà ancora ${eur(377.7)}, così il saldo di dicembre è +${eur(1400.08)}: ` +
        `l’IRPEF del mese è −${eur(986.09)} e il conguaglio +${eur(2386.17)}.`,
    );
  });
});

describe('the Esploso tells a zero from a figure that is not there', () => {
  it('no conguaglio inside the cell: the plain figure; a refund that offsets the month: named', () => {
    expect(describeDecemberIrpef(450, 0)).toBeNull();
    expect(describeDecemberIrpef(0, -450)).toEqual({ text: '0,00 · di cui conguaglio +450,00', favour: true });
    expect(describeDecemberIrpef(0, 0)).toBeNull();
  });
  it('a December without a row C has no «di cui conguaglio» row', () => {
    const model = ok([...januaryToNovember(), decemberG()]);
    expect(describeDecemberSettlement(model.actual!, model.comparison!.estimate, model.estimate!.conguaglio)).toBeNull();
  });
});

describe('the comparison with November is on the conguaglio wherever it is shown', () => {
  it('variant D: estimated 898,20 in favour, printed 100,00: gap −798,20', () => {
    expect(comparedFigures(ok(variantD()))).toEqual({ basis: 'conguaglio', estimate: 898.2, real: 100, gap: -798.2 });
  });
  it('an older snapshot, without the estimate’s conguaglio, keeps the saldo: −356,34, −350,00, +6,34', () => {
    const model = ok(variantD());
    const { conguaglio: _c, decemberTax: _t, ...estimate } = model.estimate!;
    void _c;
    void _t;
    expect(comparedFigures({ ...model, estimate })).toEqual({ basis: 'saldo', estimate: -356.34, real: -350, gap: 6.34 });
  });
});

describe('a zero has no side', () => {
  it('«conguaglio 0,00 €», never «a tuo favore»', () => {
    const model = ok(variantD());
    const text = describeActualYear(model.actual!, { ...model.comparison!, estimate: 0 }, 2026, 0).sentence[0].text;
    expect(text).toContain(`La stima di novembre diceva: conguaglio ${eur(0)}, saldo ${eur(0)}.`);
  });
});

describe('the ordinary further deduction is not a conguaglio', () => {
  // decemberG withholds 450,00; a 40,00 /4W7 paid for the first time in December leaves 410,00 withheld and no conguaglio.
  it('/4W7 first seen in December, no row C: no refund in the verdict, no row in the Esploso', () => {
    const december = decemberG();
    december.lines.push({ code: '/4W7', description: 'Ult.detraz', column: 'earning', category: 'furtherDeduction', amount: 40, oneOff: false });
    const model = ok([...januaryToNovember(), december]);
    expect(model.actual!.december).toBe(410);
    expect(model.actual!.hasConguaglio).toBe(false);
    expect(buildFiscalVerdict(model).headline).toBe(`A dicembre ti hanno trattenuto ${eur(410)} di IRPEF, senza conguaglio.`);
    expect(describeDecemberSettlement(model.actual!, model.comparison!.estimate, model.estimate!.conguaglio)).toBeNull();
  });
});

describe('the account gives a zero no side', () => {
  it('due equal to borne: «= 0,00 €.»', () => {
    const model = ok(januaryToNovember());
    const estimate = { ...model.estimate!, borne: model.estimate!.due.net, decemberTax: undefined, conguaglio: undefined };
    expect(describeSettlementAccount({ ...model, estimate })!.account.endsWith(`= ${eur(0)}.`)).toBe(true);
  });
});

describe('D-BP53: D-BP82 moves figures of the Anno fiscale', () => {
  it('a year closed from now on carries a new version of the calculations', () => {
    expect(PAYSLIP_ENGINE_VERSION).not.toBe('2026.12-2');
  });
});
