/**
 * Allocazione › Strategia as it is read (doc/accumulo-semplice § 6, D-SP5): the class table, the line of
 * the classes without a target and the rule's four rows.
 */
import { describe, it, expect } from 'vitest';
import { buildStrategiaClassTable, describeRuleSummary, isModelCoherent, listRuleRows } from '@/lib/utils/strategiaRead';
import type { AllocationData } from '@/types/assets';
import { narrativeToText } from '@/lib/utils/narrative';

const flat = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

function data(currentPercentage: number, targetPercentage: number): AllocationData {
  return { currentPercentage, currentValue: 0, targetPercentage, targetValue: 0, difference: currentPercentage - targetPercentage, differenceValue: 0, action: 'OK' };
}

describe('the class table', () => {
  const table = buildStrategiaClassTable({
    targets: { equity: { targetPercentage: 70 }, bonds: { targetPercentage: 20 }, commodity: { targetPercentage: 10 } },
    byAssetClass: { equity: data(72, 70), bonds: data(22.4, 20), commodity: data(5, 10) },
    band: { type: 'rule525' },
    modelMix: { equity: 70, bonds: 20 },
  });

  it('has a row per class with a target, with the band of the saved rule and the model mix', () => {
    expect(table.rows.map((row) => [row.label, row.target, row.band, row.modelPct])).toEqual([
      ['Azioni', '70%', '65–75', 70],
      ['Obbligazioni', '20%', '15–25', 20],
      ['Materie Prime', '10%', '7,5–12,5', 0],
    ]);
  });

  it('marks only the class outside its band today', () => {
    expect(table.rows.map((row) => row.outOfBand)).toEqual([false, false, true]);
  });

  it('names the classes without a target in one line', () => {
    expect(table.withoutTarget).toBe('Immobili, Liquidità, Criptovalute, Trend Following e Carry sono senza target.');
  });

  it('shows a fixed amount of cash as euros, with no band', () => {
    const fixed = buildStrategiaClassTable({
      targets: { cash: { targetPercentage: 0, useFixedAmount: true, fixedAmount: 2500 } },
      byAssetClass: { cash: data(5, 5) },
      band: { type: 'fixed', pp: 2 },
      modelMix: null,
    });
    expect(flat(fixed.rows[0].target)).toBe('2.500 € fissi');
    expect(fixed.rows[0]).toMatchObject({ band: null, modelPct: null });
  });
});

describe('the rule, read', () => {
  it('says when a class is outside the band', () => {
    expect(narrativeToText(describeRuleSummary({ band: { type: 'rule525' }, method: 'trade' }))).toBe(
      'Una classe è fuori banda quando si sposta di 5 punti o di un quarto del suo target.',
    );
    expect(narrativeToText(describeRuleSummary({ band: { type: 'fixed', pp: 2 }, method: 'trade' }, true))).toBe(
      'Una classe è fuori banda quando si sposta di più di 2 punti (regola predefinita).',
    );
  });

  it('lists threshold, what happens above and below, and the cadence', () => {
    const rows = listRuleRows({ band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 });
    expect(rows.map((row) => [row.label, flat(row.value)])).toEqual([
      ['Soglia', '5/25'],
      ['Se una classe è sopra', 'vendi fino a metà banda, da 1.000 € in su'],
      ['Se una classe è sotto', 'la correggono i versamenti'],
      ['Ogni quanto rivedi', 'ogni trimestre'],
    ]);
  });

  it('does not promise a sale with contributions only', () => {
    expect(listRuleRows({ band: { type: 'fixed', pp: 5 }, method: 'contributionsOnly' })[1].value).toBe('non vendi');
  });
});

describe('the model reading', () => {
  it('is coherent only with rows that are all within half the band', () => {
    expect(isModelCoherent(null)).toBe(false);
    expect(isModelCoherent({ rows: [], state: 'coherent' })).toBe(false);
  });
});
