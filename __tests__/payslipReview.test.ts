/**
 * The review window's rules (doc/buste-paga/README.md § 11.2). Figures are invented and round.
 */
import { describe, expect, it } from 'vitest';
import {
  applyFieldEdit,
  applyUserMappings,
  classifyCode,
  findPrevious,
  formatAmountInput,
  parseAmountInput,
  resolveDuplicate,
  resolveEmployer,
  setPath,
  unclassifiedCodes,
  visibleFields,
} from '@/lib/payslips/intake/review';
import { buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip, PayslipData } from '@/types/payslip';

const [march, april] = buildScenarios().map((s) => s.expected);

const saved = (data: PayslipData, id: string, employerId = 'e', sequence = 1): Payslip => ({
  ...data,
  id,
  userId: 'u',
  accountId: 'u',
  employerId,
  sequence,
  parser: 'intesa-sanpaolo@1',
  fieldSources: {},
  manualEdits: {},
  checks: [],
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe('amount input', () => {
  it('reads the spellings a person types', () => {
    expect(parseAmountInput('2500')).toBe(2500);
    expect(parseAmountInput('2.500,00')).toBe(2500);
    expect(parseAmountInput('2500,5')).toBe(2500.5);
    expect(parseAmountInput('2500.50 €')).toBe(2500.5);
    expect(parseAmountInput('-100,25')).toBe(-100.25);
    expect(parseAmountInput('abc')).toBeNull();
    expect(parseAmountInput('')).toBeNull();
    expect(parseAmountInput('30', 'integer')).toBe(30);
    expect(parseAmountInput('30,5', 'integer')).toBeNull();
  });
  it('writes with the Italian comma', () => {
    expect(formatAmountInput(2500)).toBe('2500,00');
  });
});

describe('applyFieldEdit', () => {
  it('records what was read and keeps the FIRST extracted value across corrections', () => {
    const when = new Date('2026-12-08T10:00:00Z');
    const a = applyFieldEdit({ ...march, manualEdits: {} as Payslip['manualEdits'] }, 'fiscal.M.totalDeductions', 100, when);
    // March reads 103,33; the first correction says so.
    expect(a.fiscal.M?.totalDeductions).toBe(100);
    expect(a.manualEdits['fiscal.M.totalDeductions']).toEqual({ extracted: 103.33, value: 100, at: when });
    const b = applyFieldEdit(a, 'fiscal.M.totalDeductions', 101, when);
    expect(b.manualEdits['fiscal.M.totalDeductions'].extracted).toBe(103.33);
    expect(b.manualEdits['fiscal.M.totalDeductions'].value).toBe(101);
  });
  it('drops the mark when the value goes back to the extracted one, and never mutates its input', () => {
    const a = applyFieldEdit({ ...march, manualEdits: {} as Payslip['manualEdits'] }, 'fiscal.M.netTax', 400);
    const back = applyFieldEdit(a, 'fiscal.M.netTax', march.fiscal.M!.netTax);
    expect(back.manualEdits).toEqual({});
    expect(march.fiscal.M!.netTax).toBe(418.83);
  });
});

describe('setPath', () => {
  it('copies the branch it changes', () => {
    const next = setPath(march, 'totals.netPay', 1);
    expect(next.totals.netPay).toBe(1);
    expect(next.totals.earnings).toBe(march.totals.earnings);
    expect(march.totals.netPay).toBe(1836.42);
  });
});

describe('visibleFields', () => {
  it('always shows the required fields and only the optional ones the payslip carries', () => {
    const paths = visibleFields(march).map((f) => f.path);
    expect(paths).toContain('totals.netPay');
    expect(paths).toContain('surtaxes.M.regionalPrev');
    expect(paths).not.toContain('surtaxes.M.municipalAdvance');
  });
});

describe('findPrevious', () => {
  it('is the latest payslip of the same employer before the period', () => {
    const list = [saved(march, 'm'), saved(april, 'a'), saved(march, 'other', 'x')];
    expect(findPrevious(list, 'e', '2026-05')?.id).toBe('a');
    expect(findPrevious(list, 'e', '2026-03')).toBeUndefined();
    expect(findPrevious(list, 'e', '2026-04')?.id).toBe('m');
  });
});

describe('resolveEmployer', () => {
  const settings = { employers: [{ id: 'intesa', name: 'Intesa Sanpaolo SpA', taxCode: '00799960158' }] };
  it('reuses a known employer by tax code or by name', () => {
    expect(resolveEmployer({ name: 'altro nome', taxCode: '00799960158' }, settings)).toMatchObject({ id: 'intesa', isNew: false });
    expect(resolveEmployer({ name: 'INTESA SANPAOLO SPA' }, settings)).toMatchObject({ id: 'intesa', isNew: false });
  });
  it('makes a new one keyed by its tax code, else by the slug of its name', () => {
    expect(resolveEmployer({ name: 'Acme S.r.l.', taxCode: '01234567890' }, settings)).toMatchObject({ id: '01234567890', isNew: true });
    expect(resolveEmployer({ name: 'Società Èsempio' }, null)).toMatchObject({ id: 'societa-esempio', isNew: true });
  });
});

describe('classification', () => {
  const withNew: PayslipData = {
    ...march,
    lines: [...march.lines, { code: 'ZZ99', description: 'Voce nuova', category: 'unclassified', oneOff: false, amount: 10, column: 'earning' }],
  };
  it('lists a code once and applies the user mapping only to unclassified lines', () => {
    expect(unclassifiedCodes(withNew)).toEqual([{ code: 'ZZ99', description: 'Voce nuova' }]);
    const mapped = applyUserMappings(withNew, 'e', { codeMappings: { e: { ZZ99: { category: 'bonus' } } } });
    const line = mapped.lines.find((l) => l.code === 'ZZ99')!;
    expect(line.category).toBe('bonus');
    expect(line.oneOff).toBe(true); // the category's default
    expect(mapped.lines.find((l) => l.code === '0RLM')!.category).toBe('baseSalary');
  });
  it('classifyCode changes every line with the code', () => {
    const next = classifyCode(withNew, 'ZZ99', 'leave', false);
    expect(next.lines.find((l) => l.code === 'ZZ99')!.category).toBe('leave');
    expect(unclassifiedCodes(next)).toEqual([]);
  });
});

describe('resolveDuplicate', () => {
  const one = saved(march, 'm');
  it('needs no choice without a same-period payslip', () => {
    expect(resolveDuplicate([], null)).toEqual({ needsChoice: false, sequence: 1 });
  });
  it('asks, then replaces (keeping the sequence) or adds a supplementary one (D-BP14)', () => {
    expect(resolveDuplicate([one], null).needsChoice).toBe(true);
    expect(resolveDuplicate([one], 'replace')).toEqual({ needsChoice: false, sequence: 1, replaceId: 'm' });
    expect(resolveDuplicate([one, { ...one, id: 'm2', sequence: 2 }], 'supplementary')).toEqual({ needsChoice: false, sequence: 3 });
  });
});
