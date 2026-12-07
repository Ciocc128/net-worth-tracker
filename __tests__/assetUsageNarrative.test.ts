import { describe, expect, it } from 'vitest';
import { describeDeletion } from '@/lib/utils/assetUsageNarrative';

describe('describeDeletion', () => {
  it('counts the operations and the shares of a traded instrument', () => {
    expect(describeDeletion('Fondo ETF Mondo', 3, 20)).toBe('Elimini Fondo ETF Mondo (3 operazioni, 20 quote). Ecco dove è usato.');
    expect(describeDeletion('Fondo ETF Mondo', 1, 1)).toBe('Elimini Fondo ETF Mondo (1 operazione, 1 quota). Ecco dove è usato.');
  });

  it('says nothing about shares once they are all sold', () => {
    expect(describeDeletion('Fondo ETF Mondo', 2, 0)).toBe('Elimini Fondo ETF Mondo (2 operazioni). Ecco dove è usato.');
  });

  // A pension fund worth 12.000 € is stored as quantity 12000 × price 1: 12000 euro, zero shares.
  it('never calls a hand-valued asset\'s euro value «quote»', () => {
    expect(describeDeletion('Fondo Pensione Fenicottero', 0, null)).toBe('Elimini Fondo Pensione Fenicottero. Ecco dove è usato.');
  });
});
