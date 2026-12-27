'use client';

/**
 * «Da» / «Entro» — a month picked in place of a date, for a spending row with no certain day
 * (doc/impegni-da-pagare § 5.4). Shared by the expense form and «Quando la paghi?» (§ 9.2).
 */
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { addMonthKey, EXPECTED_MONTHS_AHEAD, monthKeyOf, monthNameOf } from '@/lib/utils/expectedPeriod';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

interface MonthSelectProps {
  id: 'expectedFrom' | 'expectedUntil';
  label: string;
  value: string;
  error?: string;
  onChange: (month: string) => void;
}

export function MonthSelect({ id, label, value, error, onChange }: Readonly<MonthSelectProps>) {
  const current = monthKeyOf(getItalyDateIso(new Date()));
  const ahead = Array.from({ length: EXPECTED_MONTHS_AHEAD + 1 }, (_, index) => addMonthKey(current, index));
  // A saved month already past stays on screen: the row still says what it said.
  const months = value && !ahead.includes(value) ? [value, ...ahead] : ahead;
  return (
    <div className="space-y-2 min-w-0">
      <Label htmlFor={id}>{label} *</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full" aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}>
          <SelectValue placeholder="Mese" />
        </SelectTrigger>
        <SelectContent>
          {months.map((month) => (
            <SelectItem key={month} value={month}>
              {monthNameOf(month)} {month.slice(0, 4)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
