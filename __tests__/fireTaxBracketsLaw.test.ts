/**
 * R3 (doc/buste-paga/README.md § 17, D-BU3): the FIRE's IRPEF brackets are the law's file of the tax year, the one Buste
 * paga reads; a saved list is a CORRECTION only when it differs from every law. Reference values worked out by hand
 * (invented round incomes, WORKFLOW rule 7 and 9), never copied from the code's own output.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(() => ({ __deleteField: true })),
}));
vi.mock('@/lib/services/dashboardOverviewService', () => ({ invalidateDashboardOverviewSummary: vi.fn() }));

import { deleteField, getDoc, setDoc } from 'firebase/firestore';
import {
  calculateProgressiveTax,
  getDefaultCoastFireTaxBrackets,
  isCoastFireTaxBracketsOverride,
  normalizeCoastFireTaxBrackets,
} from '@/lib/services/fireService';
import { setSettings } from '@/lib/services/assetAllocationService';
import { composeSettingsDocument, isSliceDirty, settingsDraftReducer, sliceSettings } from '@/lib/utils/settingsDraft';
import { TAX_YEAR_2026 } from '@/lib/payslips/tax/years/2026';
import type { AssetAllocationSettings } from '@/types/assets';
import { STORED_SETTINGS } from './fixtures/storedSettings';
import { EMPTY_DRAFT, EURO, typeDraft } from '@/lib/utils/numberInput';

/** A field as it is after the user has written `text`. */
const fig = (text: string) => typeDraft(EMPTY_DRAFT, text, EURO);

const LAW_COPY = [
  { id: 'old-1', upTo: 28_000, rate: 23 },
  { id: 'old-2', upTo: 50_000, rate: 33 },
  { id: 'old-3', upTo: null, rate: 43 },
];
// A reform the reader simulates: the middle bracket at 35%.
const REFORM = [
  { id: 'r1', upTo: 28_000, rate: 23 },
  { id: 'r2', upTo: 50_000, rate: 35 },
  { id: 'r3', upTo: null, rate: 43 },
];

describe('R3 — the default brackets are the law file', () => {
  it('equal the brackets of lib/payslips/tax/years, number for number', () => {
    expect(getDefaultCoastFireTaxBrackets(2026).map(({ upTo, rate }) => ({ upTo, rate }))).toEqual(TAX_YEAR_2026.irpefBrackets);
  });

  it('a year with no file reads the latest one', () => {
    expect(getDefaultCoastFireTaxBrackets(2031).map(({ upTo, rate }) => ({ upTo, rate }))).toEqual(TAX_YEAR_2026.irpefBrackets);
  });

  // 40.000: 28.000 · 23% = 6.440 + 12.000 · 33% = 3.960 → 10.400.
  // 60.000: 6.440 + 22.000 · 33% = 7.260 + 10.000 · 43% = 4.300 → 18.000.
  it('give the IRPEF of 40.000 € as 10.400 and of 60.000 € as 18.000', () => {
    expect(calculateProgressiveTax(40_000, getDefaultCoastFireTaxBrackets())).toBeCloseTo(10_400, 2);
    expect(calculateProgressiveTax(60_000, getDefaultCoastFireTaxBrackets())).toBeCloseTo(18_000, 2);
  });
});

describe('R3 — a saved list is a correction only when it differs from the law', () => {
  it('a copy of the law (any ids) is no correction and reads as the law', () => {
    expect(isCoastFireTaxBracketsOverride(LAW_COPY)).toBe(false);
    expect(normalizeCoastFireTaxBrackets(LAW_COPY)).toEqual(getDefaultCoastFireTaxBrackets());
  });

  it('nothing saved, and the pre-2026 defaults, are no correction', () => {
    expect(isCoastFireTaxBracketsOverride(undefined)).toBe(false);
    expect(isCoastFireTaxBracketsOverride([{ id: 'a', upTo: 15_000, rate: 23 }, { id: 'b', upTo: 28_000, rate: 25 }, { id: 'c', upTo: 50_000, rate: 35 }, { id: 'd', upTo: null, rate: 43 }])).toBe(false);
  });

  // 60.000 with the middle bracket at 35%: 6.440 + 22.000 · 35% = 7.700 + 4.300 → 18.440.
  it('a reform wins over the law: 60.000 € taxed 18.440 instead of 18.000', () => {
    expect(isCoastFireTaxBracketsOverride(REFORM)).toBe(true);
    expect(calculateProgressiveTax(60_000, normalizeCoastFireTaxBrackets(REFORM))).toBeCloseTo(18_440, 2);
  });
});

describe('R3 — Impostazioni › Avanzate', () => {
  const docWith = (brackets: unknown) => ({ ...STORED_SETTINGS, coastFireTaxBrackets: brackets }) as AssetAllocationSettings;
  const compose = (slices: ReturnType<typeof sliceSettings>, current: AssetAllocationSettings, saved: ReturnType<typeof sliceSettings>) => {
    const result = composeSettingsDocument(slices, current, { saved, effectiveGoldSubCategory: null });
    if (!result.ok) throw new Error('compose refused');
    return result;
  };

  it('loads the law as «no correction», a reform as a correction', () => {
    expect(sliceSettings(docWith(undefined)).avanzate.taxBracketsOverride).toBe(false);
    expect(sliceSettings(docWith(LAW_COPY)).avanzate.taxBracketsOverride).toBe(false);
    expect(sliceSettings(docWith(REFORM)).avanzate.taxBracketsOverride).toBe(true);
  });

  it('«Torna alla legge» writes null, so the correction leaves the document', () => {
    const current = docWith(REFORM);
    const saved = sliceSettings(current);
    const edited = settingsDraftReducer({ slices: saved, saved, loaded: true }, { type: 'avanzate/set', patch: { taxBracketsOverride: false, taxBrackets: sliceSettings(docWith(undefined)).avanzate.taxBrackets } });

    expect(isSliceDirty('avanzate', edited.slices, saved)).toBe(true);
    expect(compose(edited.slices, current, saved).document.coastFireTaxBrackets).toBeNull();
  });

  it('«Simula una riforma» opened and left as the law is clean and writes nothing', () => {
    const current = docWith(undefined);
    const saved = sliceSettings(current);
    const opened = settingsDraftReducer({ slices: saved, saved, loaded: true }, { type: 'avanzate/set', patch: { taxBracketsOverride: true } });

    expect(isSliceDirty('avanzate', opened.slices, saved)).toBe(false);
    expect('coastFireTaxBrackets' in compose(opened.slices, current, saved).document).toBe(false);
  });

  it('a reform typed on the law is written as the list', () => {
    const current = docWith(undefined);
    const saved = sliceSettings(current);
    const brackets = saved.avanzate.taxBrackets.map((bracket, index) => (index === 1 ? { ...bracket, rate: fig('35') } : bracket));
    const edited = settingsDraftReducer({ slices: saved, saved, loaded: true }, { type: 'avanzate/set', patch: { taxBracketsOverride: true, taxBrackets: brackets } });

    expect(compose(edited.slices, current, saved).document.coastFireTaxBrackets?.map((bracket) => [bracket.upTo, bracket.rate])).toEqual([[28_000, 23], [50_000, 35], [null, 43]]);
  });

  it('a reform typed back to the law is saved as «la legge»', () => {
    const saved = sliceSettings(docWith(REFORM));
    const back = settingsDraftReducer({ slices: saved, saved, loaded: true }, { type: 'avanzate/set', patch: { taxBrackets: saved.avanzate.taxBrackets.map((bracket, index) => (index === 1 ? { ...bracket, rate: fig('33') } : bracket)) } });

    // Differs from the saved reform and equals the law: the save removes the correction.
    expect(isSliceDirty('avanzate', back.slices, saved)).toBe(true);
    expect(compose(back.slices, docWith(REFORM), saved).document.coastFireTaxBrackets).toBeNull();
  });
});

describe('R3 — setSettings removes the correction', () => {
  beforeEach(() => {
    vi.mocked(setDoc).mockClear();
    vi.mocked(deleteField).mockClear();
    vi.mocked(getDoc).mockResolvedValue({ exists: () => true, data: () => ({ coastFireTaxBrackets: REFORM }) } as never);
  });

  it('merge branch: null becomes deleteField()', async () => {
    await setSettings('user-1', { coastFireTaxBrackets: null } as never);
    expect(vi.mocked(setDoc).mock.calls.at(-1)?.[1]).toMatchObject({ coastFireTaxBrackets: { __deleteField: true } });
  });

  it('replace branch (targets given): null drops the key from the re-written document', async () => {
    await setSettings('user-1', { targets: { equity: { targetPercentage: 100 } }, coastFireTaxBrackets: null } as never);
    expect(vi.mocked(setDoc).mock.calls.at(-1)?.[1]).not.toHaveProperty('coastFireTaxBrackets');
  });

  it('a list is written as given in both branches', async () => {
    await setSettings('user-1', { coastFireTaxBrackets: REFORM } as never);
    expect(vi.mocked(setDoc).mock.calls.at(-1)?.[1]).toMatchObject({ coastFireTaxBrackets: REFORM });
  });
});
