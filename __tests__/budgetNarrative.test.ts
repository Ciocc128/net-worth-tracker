/**
 * Tests for lib/utils/budgetNarrative.ts — the words of Cashflow › Budget: the verdict that
 * answers «sto rispettando il budget?» and the reading line of every tile. Pure; chartService's
 * Firebase chain is mocked exactly like __tests__/cashflowNarrative.test.ts does. Expectations
 * are written the way the screen prints them (nbsp flattened, four-digit amounts ungrouped).
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({
  invalidateDashboardOverviewSummary: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(),
}));

import { narrativeToText, type Narrative } from '@/lib/utils/narrative';

import {
  describeBudgetAmountRefusal,
  describeBudgetDeleteConsequence,
  describeBudgetDuplicateRefusal,
  describeBudgetItemCopy,
  dayRef,
} from '@/lib/utils/budgetNarrative';

const plain = (n: Narrative | null) => (n ? narrativeToText(n).replace(/ /g, ' ') : null);

describe('dayRef', () => {
  it('elides before otto and undici, marks the first as ordinal', () => {
    const text = (n: Narrative) => plain(n);
    expect(text(dayRef('il', 13))).toBe('il 13');
    expect(text(dayRef('il', 8))).toBe("l'8");
    expect(text(dayRef('il', 11))).toBe("l'11");
    expect(text(dayRef('il', 1))).toBe('il 1°');
    expect(text(dayRef('dal', 8))).toBe("dall'8");
    expect(text(dayRef('dal', 21))).toBe('dal 21');
  });
});

describe('the budget dialog speaks through its reading line', () => {
  it('idle: what the form wants, per kind, period and mode', () => {
    expect(plain(describeBudgetItemCopy({ kind: 'expense', period: 'monthly', editingLabel: null }).idle)).toBe('Scegli una categoria e il suo importo mensile: la traccia lo legge contro il giorno di oggi.');
    expect(plain(describeBudgetItemCopy({ kind: 'expense', period: 'annual', editingLabel: null }).idle)).toBe('Scegli una categoria e il suo importo annuale: la traccia lo legge contro il giorno di oggi.');
    expect(plain(describeBudgetItemCopy({ kind: 'income', period: 'monthly', editingLabel: null }).idle)).toBe("Scegli la categoria di entrata e l'importo atteso sul mese: un obiettivo si raggiunge, non si consuma.");
    expect(plain(describeBudgetItemCopy({ kind: 'expense', period: 'annual', editingLabel: 'Vacanze' }).idle)).toBe("Cambia l'importo annuale di Vacanze; la categoria non si sposta.");
    expect(describeBudgetItemCopy({ kind: 'expense', period: 'monthly', editingLabel: null }).submitting).toBe('Salvataggio…');
  });

  it('refusals: the allocation rule and the duplicate, in Italian, with the figure', () => {
    expect(describeBudgetAmountRefusal(2330)).toMatch(/^L'importo supera i 2\.330[\s\u00a0\u202f]€ disponibili sotto il tetto\.$/);
    expect(describeBudgetAmountRefusal(-40)).toMatch(/^L'importo supera i 0[\s\u00a0\u202f]€ disponibili sotto il tetto\.$/);
    expect(describeBudgetDuplicateRefusal('Abbonamenti')).toBe('Esiste già un budget per Abbonamenti.');
  });

  it('the armed delete prints what the second press does: the limit goes, the rows stay', () => {
    expect(describeBudgetDeleteConsequence('expense', 'Cibo')).toBe('Eliminando, il budget di Cibo sparisce; le spese restano.');
    expect(describeBudgetDeleteConsequence('income', 'Stipendio')).toBe("Eliminando, l'obiettivo di Stipendio sparisce; le entrate restano.");
  });
});
