/**
 * «Rielabora» (doc/buste-paga/README.md § 13 BP8). Figures are invented and round; the new reading is a hand-made change of
 * the March scenario, so every expected value below is worked out from the numbers written in the test.
 */
import { describe, expect, it } from 'vitest';
import { applyReprocess, defaultAccepted, diffReprocess, needsReprocess } from '@/lib/payslips/intake/reprocess';
import { applyFieldEdit } from '@/lib/payslips/intake/review';
import { buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip, PayslipData } from '@/types/payslip';

const march = buildScenarios()[0].expected;

const savedAt0 = (data: PayslipData): Payslip => ({
  ...data,
  id: 'p1',
  userId: 'u',
  accountId: 'u',
  employerId: 'e',
  sequence: 1,
  parser: 'intesa-sanpaolo@0',
  fileId: 'f1',
  fieldSources: {},
  manualEdits: {},
  checks: [],
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe('needsReprocess', () => {
  it('is true only for an older tag of a known template with a PDF', () => {
    expect(needsReprocess({ parser: 'intesa-sanpaolo@0', fileId: 'f' })).toBe(true);
    expect(needsReprocess({ parser: 'intesa-sanpaolo@1', fileId: 'f' })).toBe(true); // DB1 raised the template to v2
    expect(needsReprocess({ parser: 'intesa-sanpaolo@2', fileId: 'f' })).toBe(false);
    expect(needsReprocess({ parser: 'intesa-sanpaolo@0' })).toBe(false);
    expect(needsReprocess({ parser: 'manual', fileId: 'f' })).toBe(false);
    expect(needsReprocess({ parser: 'altro@0', fileId: 'f' })).toBe(false);
  });
});

describe('reprocess', () => {
  // The old parser read the monthly salary 2500 and the IRPEF netta from the scenario; the person corrected the salary to 2600.
  // The new parser reads fiscal.M.grossTax 100 higher and the salary still 2500.
  const freshData: PayslipData = {
    ...march,
    fiscal: { ...march.fiscal, M: { ...march.fiscal.M!, grossTax: march.fiscal.M!.grossTax + 100 } },
  };
  const corrected = applyFieldEdit(savedAt0(march), 'monthlySalary', 2600) as Payslip;

  it('proposes the new reading of a field, and leaves out the hand-corrected one that reads as before', () => {
    const diffs = diffReprocess(corrected, freshData);
    // Only grossTax moved: the salary reads 2500 now as then (the mark's «letto»), so nothing is proposed for it.
    expect(diffs.map((d) => d.path)).toEqual(['fiscal.M.grossTax']);
    expect(diffs[0]).toMatchObject({ saved: march.fiscal.M!.grossTax, fresh: march.fiscal.M!.grossTax + 100, manual: false });
  });

  it('keeps a corrected field unless confirmed, and the mark follows the new reading', () => {
    const newReading: PayslipData = { ...freshData, monthlySalary: 2550 };
    const diffs = diffReprocess(corrected, newReading);
    const salary = diffs.find((d) => d.path === 'monthlySalary')!;
    expect(salary).toMatchObject({ manual: true, saved: 2600, fresh: 2550 });
    expect(defaultAccepted(diffs)).toEqual({ monthlySalary: false, 'fiscal.M.grossTax': true });

    const kept = applyReprocess({ saved: corrected, fresh: newReading, freshSources: {}, freshParser: 'intesa-sanpaolo@1', diffs, accepted: defaultAccepted(diffs), all: [] }).patch;
    expect(kept.parser).toBe('intesa-sanpaolo@1');
    expect(kept.monthlySalary).toBe(2600);
    expect(kept.manualEdits.monthlySalary).toMatchObject({ extracted: 2550, value: 2600 });
    expect(kept.fiscal.M!.grossTax).toBe(march.fiscal.M!.grossTax + 100);

    const confirmed = applyReprocess({ saved: corrected, fresh: newReading, freshSources: {}, freshParser: 'intesa-sanpaolo@1', diffs, accepted: { ...defaultAccepted(diffs), monthlySalary: true }, all: [] }).patch;
    expect(confirmed.monthlySalary).toBe(2550);
    expect(confirmed.manualEdits.monthlySalary).toBeUndefined();
  });

  it('refusing a plain difference keeps the saved value', () => {
    const diffs = diffReprocess(corrected, freshData);
    const patch = applyReprocess({ saved: corrected, fresh: freshData, freshSources: {}, freshParser: 'intesa-sanpaolo@1', diffs, accepted: { 'fiscal.M.grossTax': false }, all: [] }).patch;
    expect(patch.fiscal.M!.grossTax).toBe(march.fiscal.M!.grossTax);
    expect(patch.monthlySalary).toBe(2600);
    expect(patch.manualEdits.monthlySalary).toMatchObject({ extracted: 2500, value: 2600 });
  });

  it('diffs lines per occurrence: changed, added, removed', () => {
    const [first, ...rest] = march.lines;
    const changed = { ...first, amount: (first.amount ?? 0) + 10 };
    const extra = { ...first, code: 'ZZZZ', description: 'Voce nuova', amount: 5 };
    const fresh: PayslipData = { ...march, lines: [changed, ...rest.slice(1), extra] };
    const diffs = diffReprocess(savedAt0(march), fresh);
    const byChange = Object.fromEntries(diffs.filter((d) => d.kind === 'line').map((d) => [d.path, (d as { change: string }).change]));
    expect(byChange[`lines.${first.code}#1`]).toBe('changed');
    expect(byChange[`lines.${rest[0].code}#1`]).toBe('removed');
    expect(byChange['lines.ZZZZ#1']).toBe('added');
    const patch = applyReprocess({ saved: savedAt0(march), fresh, freshSources: {}, freshParser: 'intesa-sanpaolo@1', diffs, accepted: defaultAccepted(diffs), all: [] }).patch;
    expect(patch.lines.length).toBe(march.lines.length); // one removed, one added
    expect(patch.lines[0].amount).toBe((first.amount ?? 0) + 10);
    // Refusing the removal keeps the old line at the end.
    const kept = applyReprocess({ saved: savedAt0(march), fresh, freshSources: {}, freshParser: 'intesa-sanpaolo@1', diffs, accepted: { ...defaultAccepted(diffs), [`lines.${rest[0].code}#1`]: false }, all: [] }).patch;
    expect(kept.lines.some((l) => l.code === rest[0].code)).toBe(true);
  });

  it('never moves the period', () => {
    const diffs = diffReprocess(corrected, { ...freshData, period: '2026-09' });
    expect(diffs.some((d) => d.path === 'period')).toBe(false);
    expect(applyReprocess({ saved: corrected, fresh: { ...freshData, period: '2026-09' }, freshSources: {}, freshParser: 'x@1', diffs, accepted: defaultAccepted(diffs), all: [] }).patch.period).toBe(march.period);
  });
});
