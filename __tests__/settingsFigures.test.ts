/**
 * «Salva» and the typed figures of Impostazioni (doc/specs/virgola-importi.md § 4.7, D-VI5): which field stops the
 * save, on which tab, and that only a field still part of the page counts.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));

import { EMPTY_DRAFT, EURO, previewValue, seedDraft, typeDraft, type NumberRule } from '@/lib/utils/numberInput';
import { composeSettingsDocument, findSettingsFigureProblem, isSliceDirty, sliceSettings, type SettingsSlices } from '@/lib/utils/settingsDraft';
import { MARKET_RULES, SETTINGS_PERCENT, marketFieldKey } from '@/lib/utils/settingsFigures';
import { FULL_PAGE_SETTINGS } from './fixtures/storedSettings';

const saved = sliceSettings(FULL_PAGE_SETTINGS);

/** A text written over `figure`, as `TypedNumberField` keeps it. */
function typedOver(figure: number | undefined, text: string, rule: NumberRule) {
  const draft = typeDraft(seedDraft(figure, rule), text, rule);
  return { draft, applied: previewValue(draft) ?? figure };
}

const withRiskFree = (text: string): SettingsSlices => {
  const typed = typedOver(2.5, text, SETTINGS_PERCENT);
  return { ...saved, investimenti: { ...saved.investimenti, riskFreeRate: typed.applied, typed: { riskFreeRate: typed } } };
};

describe('findSettingsFigureProblem', () => {
  it('finds nothing on the slices as read', () => {
    expect(findSettingsFigureProblem(saved)).toBeNull();
  });

  it('names the field and its tab for a rate that cannot be read or is over 100', () => {
    expect(findSettingsFigureProblem(withRiskFree('2,5,1'))).toMatchObject({ tab: 'investimenti', fieldId: 'riskFreeRate' });
    expect(findSettingsFigureProblem(withRiskFree('101'))).toMatchObject({ tab: 'investimenti', fieldId: 'riskFreeRate' });
  });

  it('forgets a text whose figure was replaced («Torna alla stima»)', () => {
    const slices = withRiskFree('2,5,1');
    expect(findSettingsFigureProblem({ ...slices, investimenti: { ...slices.investimenti, riskFreeRate: undefined } })).toBeNull();
  });

  it('points at a member RAL first, the Account tab coming first', () => {
    const slices = withRiskFree('101');
    const member = { id: 'm1', name: 'Persona', grossAnnualIncome: typeDraft(EMPTY_DRAFT, '12,3,4', EURO), isFirstEmploymentPost2007: false, firstEmploymentYear: '' };
    expect(findSettingsFigureProblem({ ...slices, account: { ...slices.account, familyMembers: [member] } })).toMatchObject({ tab: 'account', fieldId: 'family-ral-m1' });
  });

  it('points at a market field by its key', () => {
    const typed = { [marketFieldKey.inflation]: typedOver(2.5, '2,5,0', MARKET_RULES.inflation) };
    expect(findSettingsFigureProblem({ ...saved, avanzate: { ...saved.avanzate, typed } })).toMatchObject({ tab: 'avanzate', fieldId: 'mc-market-field-inflation' });
  });
});

describe('an unreadable field', () => {
  it('marks its tab as edited and stops the save before anything is written', () => {
    const slices = withRiskFree('2,5,1');
    expect(isSliceDirty('investimenti', slices, saved)).toBe(true);
    expect(composeSettingsDocument(slices, null, { ownerId: 'u1' } as never)).toMatchObject({ ok: false, tab: 'investimenti', figureProblem: { fieldId: 'riskFreeRate' } });
  });
});
