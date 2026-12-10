/**
 * BU3 (doc/buste-paga/README.md § 17, U9, DF5): the words of the payslip window. Reference values are worked out by hand.
 */
import { describe, expect, it } from 'vitest';
import { templateLabel } from '@/lib/payslips/templates';
import { REVIEW_SECTIONS } from '@/lib/payslips/intake/review';

describe('templateLabel (DF5)', () => {
  it('names the template by its registry label, never the id@version tag', () => {
    // The registry's one template is `intesa-sanpaolo` with the label «Intesa Sanpaolo»; the tag is `intesa-sanpaolo@1`.
    expect(templateLabel('intesa-sanpaolo@1')).toBe('Intesa Sanpaolo');
    expect(templateLabel('intesa-sanpaolo@7')).toBe('Intesa Sanpaolo');
    expect(templateLabel('intesa-sanpaolo@1')).not.toContain('@');
  });

  it('says a typed payslip was typed, and an unknown template without printing its id', () => {
    expect(templateLabel('manual')).toBe('inserito a mano');
    expect(templateLabel('banca-x@2')).toBe('un modello non più in elenco');
    expect(templateLabel('banca-x@2')).not.toMatch(/banca-x|@/);
  });
});

describe('review sections (U9)', () => {
  it('titles the fiscal section as printed, with the further deduction among the earnings', () => {
    expect(REVIEW_SECTIONS.find((s) => s.id === 'fiscale')?.label).toBe('Fiscale, riga M (come stampata)');
  });
});
