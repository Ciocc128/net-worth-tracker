import { expect, it } from 'vitest';
import { estimateNotice, fxNotice } from '@/lib/utils/performanceNotices';

it('C1 labels only legacy subset coverage', () => {
  expect(estimateNotice(0, 12)).toBeNull();
  expect(estimateNotice(3, 12)).toBe('3 mesi su 12 sono una stima dal Cashflow: manca il dettaglio per strumento.');
  expect(estimateNotice(1, 12)).toContain('1 mese su 12 è');
  expect(estimateNotice(12, 12)).toContain('Tutto il periodo');
});

it('B4 distinguishes foreign quotes and keeps repeated instruments on one line', () => {
  const usd = { assetId: 'one', name: 'Nibbio USA', month: '2026-06', currency: 'USD' };
  // Two distinct IDs, despite the identical display name. A repeated first ID still counts once.
  const second = { ...usd, assetId: 'two' };
  expect(fxNotice([usd, usd, second])).toContain('2 strumenti');
  expect(fxNotice([])).toBeNull();
  expect(fxNotice([usd, usd])).toBe('Cambio di giugno non verificato per Nibbio USA: il valore in euro coincide con il prezzo in dollari.');
  expect(fxNotice([{ ...usd, currency: 'GBP' }])).not.toContain('dollari');
});
