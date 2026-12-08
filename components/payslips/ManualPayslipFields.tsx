'use client';

/** The manual entry (D5, doc/buste-paga/README.md § 6.6): the minimum the tax engine needs, as text fields. */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { parseAmountInput } from '@/lib/payslips/intake/review';
import type { ManualPayslipForm } from '@/lib/payslips/manualEntry';

export type ManualValues = Record<ManualKey | 'period' | 'employerName', string>;

const MANUAL_FIELDS = [
  ['earnings', 'Totale competenze', true],
  ['inpsContributions', 'Contributi INPS', true],
  ['irpefTaxable', 'Imponibile IRPEF', true],
  ['grossTax', 'IRPEF lorda', true],
  ['employmentDeduction', 'Detrazione lavoro dipendente', true],
  ['furtherDeduction', 'Ulteriore detrazione del mese', false],
  ['netTax', 'IRPEF netta', true],
  ['surtaxesWithheld', 'Addizionali trattenute', true],
  ['netPay', 'Netto a pagare', true],
  ['netIncapacity', 'Incapienza', false],
] as const;

type ManualKey = (typeof MANUAL_FIELDS)[number][0];

export const EMPTY_MANUAL_VALUES: ManualValues = {
  period: '',
  employerName: '',
  earnings: '',
  inpsContributions: '',
  irpefTaxable: '',
  grossTax: '',
  employmentDeduction: '',
  furtherDeduction: '',
  netTax: '',
  surtaxesWithheld: '',
  netPay: '',
  netIncapacity: '',
};

/** The form as `buildManualPayslip` wants it; a blank or unreadable required field is `NaN` so the validation names it. */
export function toManualForm(values: ManualValues): Partial<ManualPayslipForm> {
  const num = (k: ManualKey, required: boolean): number | undefined => {
    const n = parseAmountInput(values[k]);
    return n === null ? (required ? Number.NaN : undefined) : n;
  };
  return {
    period: values.period,
    earnings: num('earnings', true),
    inpsContributions: num('inpsContributions', true),
    irpefTaxable: num('irpefTaxable', true),
    grossTax: num('grossTax', true),
    employmentDeduction: num('employmentDeduction', true),
    furtherDeduction: num('furtherDeduction', false),
    netTax: num('netTax', true),
    surtaxesWithheld: num('surtaxesWithheld', true),
    netPay: num('netPay', true),
    netIncapacity: num('netIncapacity', false),
  };
}

interface ManualPayslipFieldsProps {
  values: ManualValues;
  onChange(key: keyof ManualValues, value: string): void;
}

export function ManualPayslipFields({ values, onChange }: ManualPayslipFieldsProps) {
  return (
    <div className="min-w-0" data-testid="manual-fields">
      <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-x-3 border-b border-border py-1.5 text-[13px]">
        <Label htmlFor="mp-employer" className="font-normal">Datore di lavoro</Label>
        <Input id="mp-employer" value={values.employerName} onChange={(e) => onChange('employerName', e.target.value)} className="h-9 max-md:h-11" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-x-3 border-b border-border py-1.5 text-[13px]">
        <Label htmlFor="mp-period" className="font-normal">Periodo</Label>
        <Input id="mp-period" type="month" placeholder="AAAA-MM" value={values.period} onChange={(e) => onChange('period', e.target.value)} className="h-9 max-md:h-11" />
      </div>
      {MANUAL_FIELDS.map(([key, label, required]) => (
        <div key={key} className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-x-3 border-b border-border py-1.5 text-[13px] last:border-b-0">
          <Label htmlFor={`mp-${key}`} className="font-normal">
            {label}
            {!required && <span className="ml-1 text-[11px] text-muted-foreground">(opzionale)</span>}
          </Label>
          <Input id={`mp-${key}`} inputMode="decimal" value={values[key]} onChange={(e) => onChange(key, e.target.value)} className="h-9 text-right tabular-nums max-md:h-11" />
        </div>
      ))}
    </div>
  );
}
