/**
 * The pure side of the two dialogs of BU2 (doc/buste-paga/README.md § 17.5 U4): the residence form's draft and what it saves,
 * the settings' draft and the ONE patch it writes (the fields that changed). No React, no Firebase: held by `payslipBu2.test.ts`.
 */
import { parseAmountInput } from '@/lib/payslips/intake/review';
import { DEFAULT_MONTHLY_PAYMENTS } from '@/lib/payslips/summary/history';
import { presetCodeOf } from '@/lib/payslips/tax/surtaxes';
import type { ExpectedLine, ManualResidence, PayslipSettings, ResidenceYear, TaxBracket } from '@/types/payslip';

export interface BracketDraft {
  upTo: string;
  rate: string;
}
export interface ResidenceDraft {
  region: string;
  municipality: string;
  regionalBrackets: BracketDraft[];
  municipalRate: string;
  threshold: string;
}

/** '' = nothing chosen yet, 'manual' = «Altro comune», else a dataset municipality's cadastral code. */
export type ResidenceChoice = '' | 'manual' | string;

const EMPTY_DRAFT: ResidenceDraft = { region: '', municipality: '', regionalBrackets: [{ upTo: '', rate: '' }], municipalRate: '', threshold: '' };

export const toDraft = (r?: ManualResidence): ResidenceDraft =>
  r
    ? {
        region: r.region,
        municipality: r.municipality,
        regionalBrackets: r.regionalBrackets.map((b) => ({ upTo: b.upTo === null ? '' : String(b.upTo).replace('.', ','), rate: String(b.rate).replace('.', ',') })),
        municipalRate: String(r.municipalRate).replace('.', ','),
        threshold: r.municipalExemptionThreshold === undefined ? '' : String(r.municipalExemptionThreshold).replace('.', ','),
      }
    : EMPTY_DRAFT;

export const choiceOf = (r?: ResidenceYear): ResidenceChoice => presetCodeOf(r) ?? (r ? 'manual' : '');

/** Null when something is not a number (the form says which). */
export function residenceFromDraft(d: ResidenceDraft): { value?: ManualResidence; error?: string } {
  if (!d.region.trim() || !d.municipality.trim()) return { error: 'Scrivi la regione e il comune di residenza al 1° gennaio.' };
  const brackets: TaxBracket[] = [];
  for (const b of d.regionalBrackets) {
    const rate = parseAmountInput(b.rate);
    if (rate === null || rate < 0 || rate > 100) return { error: 'Le aliquote regionali sono percentuali, per esempio 1,23.' };
    const upTo = b.upTo.trim() === '' ? null : parseAmountInput(b.upTo);
    if (b.upTo.trim() !== '' && (upTo === null || upTo <= 0)) return { error: 'Il limite di uno scaglione è un importo in euro, oppure vuoto per l’ultimo.' };
    brackets.push({ upTo, rate });
  }
  if (brackets.length === 0) return { error: 'Serve almeno uno scaglione regionale.' };
  const finite = brackets.slice(0, -1);
  if (finite.some((b) => b.upTo === null) || brackets[brackets.length - 1].upTo !== null) {
    return { error: 'L’ultimo scaglione non ha limite, gli altri sì.' };
  }
  const municipalRate = parseAmountInput(d.municipalRate);
  if (municipalRate === null || municipalRate < 0 || municipalRate > 100) return { error: 'L’aliquota comunale è una percentuale, per esempio 0,8.' };
  const threshold = d.threshold.trim() === '' ? undefined : parseAmountInput(d.threshold);
  if (d.threshold.trim() !== '' && threshold === null) return { error: 'La soglia di esenzione è un importo in euro, oppure vuota.' };
  return {
    value: {
      region: d.region.trim(),
      municipality: d.municipality.trim(),
      regionalBrackets: brackets,
      municipalRate,
      ...(threshold !== undefined && threshold !== null ? { municipalExemptionThreshold: threshold } : {}),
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

