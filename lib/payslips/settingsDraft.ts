/**
 * The pure side of the two dialogs of BU2 (doc/buste-paga/README.md § 17.5 U4): the residence form's draft and what it saves,
 * the settings' draft and the ONE patch it writes (the fields that changed). No React, no Firebase: held by `payslipBu2.test.ts`.
 */
import { EMPTY_DRAFT, EURO, PERCENT, isEmptyDraft, readableValue, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';
import { DEFAULT_MONTHLY_PAYMENTS } from '@/lib/payslips/summary/history';
import { presetCodeOf } from '@/lib/payslips/tax/surtaxes';
import type { ExpectedLine, ManualResidence, PayslipSettings, ResidenceYear, TaxBracket } from '@/types/payslip';

export interface BracketDraft {
  upTo: NumberDraft;
  rate: NumberDraft;
}
export interface ResidenceDraft {
  region: string;
  municipality: string;
  regionalBrackets: BracketDraft[];
  municipalRate: NumberDraft;
  threshold: NumberDraft;
}

/** '' = nothing chosen yet, 'manual' = «Altro comune», else a dataset municipality's cadastral code. */
export type ResidenceChoice = '' | 'manual' | string;

export const emptyBracket = (): BracketDraft => ({ upTo: EMPTY_DRAFT, rate: EMPTY_DRAFT });

export const toDraft = (r?: ManualResidence): ResidenceDraft => ({
  region: r?.region ?? '',
  municipality: r?.municipality ?? '',
  regionalBrackets: r ? r.regionalBrackets.map((b) => ({ upTo: seedDraft(b.upTo, EURO), rate: seedDraft(b.rate, PERCENT) })) : [emptyBracket()],
  municipalRate: seedDraft(r?.municipalRate, PERCENT),
  threshold: seedDraft(r?.municipalExemptionThreshold, EURO),
});

export const choiceOf = (r?: ResidenceYear): ResidenceChoice => presetCodeOf(r) ?? (r ? 'manual' : '');

/** Null when something is not a number (the form says which). */
export function residenceFromDraft(d: ResidenceDraft): { value?: ManualResidence; error?: string } {
  if (!d.region.trim() || !d.municipality.trim()) return { error: 'Scrivi la regione e il comune di residenza al 1° gennaio.' };
  const brackets: TaxBracket[] = [];
  for (const b of d.regionalBrackets) {
    const rate = readableValue(b.rate);
    if (rate === null || rate < 0 || rate > 100) return { error: 'Le aliquote regionali sono percentuali, per esempio 1,23.' };
    const upTo = readableValue(b.upTo);
    if (!isEmptyDraft(b.upTo) && (upTo === null || upTo <= 0)) return { error: 'Il limite di uno scaglione è un importo in euro, oppure vuoto per l’ultimo.' };
    brackets.push({ upTo, rate });
  }
  if (brackets.length === 0) return { error: 'Serve almeno uno scaglione regionale.' };
  const finite = brackets.slice(0, -1);
  if (finite.some((b) => b.upTo === null) || brackets[brackets.length - 1].upTo !== null) {
    return { error: 'L’ultimo scaglione non ha limite, gli altri sì.' };
  }
  const municipalRate = readableValue(d.municipalRate);
  if (municipalRate === null || municipalRate < 0 || municipalRate > 100) return { error: 'L’aliquota comunale è una percentuale, per esempio 0,8.' };
  const threshold = readableValue(d.threshold);
  if (!isEmptyDraft(d.threshold) && threshold === null) return { error: 'La soglia di esenzione è un importo in euro, oppure vuota.' };
  return {
    value: {
      region: d.region.trim(),
      municipality: d.municipality.trim(),
      regionalBrackets: brackets,
      municipalRate,
      ...(threshold !== null ? { municipalExemptionThreshold: threshold } : {}),
    },
  };
}

export type SettingsDraft = Pick<PayslipSettings, 'employers' | 'codeMappings'> & { expectedLines: Record<string, ExpectedLine[]> };

export const draftOf = (s: PayslipSettings | null | undefined): SettingsDraft => ({
  employers: (s?.employers ?? []).map((e) => ({ ...e, ...(e.cashflowIncome ? { cashflowIncome: { ...e.cashflowIncome } } : {}) })),
  codeMappings: JSON.parse(JSON.stringify(s?.codeMappings ?? {})),
  expectedLines: JSON.parse(JSON.stringify(s?.expectedLines ?? {})),
});

/** The fields of the draft that differ from the saved document: what ONE update writes (empty = nothing to save). */
export function settingsPatch(saved: PayslipSettings | null | undefined, draft: SettingsDraft): Partial<Omit<PayslipSettings, 'userId'>> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const patch: Partial<Omit<PayslipSettings, 'userId'>> = {};
  const payments = (e: { monthlyPayments?: number }) => e.monthlyPayments ?? DEFAULT_MONTHLY_PAYMENTS;
  const employersChanged = draft.employers.some((e) => {
    const was = saved?.employers?.find((x) => x.id === e.id);
    return !was || payments(was) !== payments(e) || !same(was.cashflowIncome ?? null, e.cashflowIncome ?? null);
  });
  if (employersChanged) patch.employers = draft.employers;
  if (!same(saved?.codeMappings ?? {}, draft.codeMappings)) patch.codeMappings = draft.codeMappings;
  if (!same(saved?.expectedLines ?? {}, draft.expectedLines)) patch.expectedLines = draft.expectedLines;
  return patch;
}

