'use client';

/**
 * PlanMoneyFields — the money of the plan's window (doc/accumulo-semplice/README.md § 6): reserve, monthly inflow,
 * months and source accounts; a new plan or a draft also has its name and first month.
 */
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Asset } from '@/types/assets';
import type { AccumulationPlanDraft } from '@/types/accumulationPlan';
import { calculateAssetValue } from '@/lib/services/assetService';
import { addMonths, toMonthKey } from '@/lib/utils/accumulationPlanUtils';
import { EURO, type TypedFigure } from '@/lib/utils/numberInput';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import {
  ACCUMULO_STEP1_NO_CASH_ACCOUNTS,
  ACCUMULO_STEP1_SELECT_ALL,
  ACCUMULO_STEP1_SELECT_NONE,
  ACCUMULO_USE_SUGGESTED_INFLOW,
  monthLabelLong,
} from '@/lib/utils/accumulationNarrative';
import {
  PLAN_FIELD_ACCOUNTS,
  PLAN_FIELD_INFLOW,
  PLAN_FIELD_MONTHS,
  PLAN_FIELD_MONTHS_LEFT,
  PLAN_FIELD_NAME,
  PLAN_FIELD_RESERVE,
  PLAN_FIELD_START,
  describeAccountsChosen,
} from '@/lib/utils/planDialogView';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TypedNumberField } from '@/components/ui/typed-number-field';

export const DEFAULT_PLAN_NAME = 'Piano di accumulo';
const LABEL_CLASS = 'mb-1 block text-xs font-medium text-muted-foreground';
const EURO_UNIT = <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-muted-foreground">€</span>;
/** How many months from now the first installment may be. */
const START_MONTHS = 12;

interface PlanMoneyFieldsProps {
  draft: AccumulationPlanDraft;
  onChange: (change: Partial<AccumulationPlanDraft>) => void;
  typed: Record<string, TypedFigure>;
  onTyped: (key: string, next: TypedFigure) => void;
  cashAccounts: Asset[];
  /** A plan already running: its months left, and neither name nor first month. */
  revising: boolean;
  /** The Cashflow's average saving (RP7): offered, never filled in by itself. */
  suggestion: { monthlyEur: number; text: string } | null;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className={LABEL_CLASS}>{label}</span>
      {children}
    </label>
  );
}

export function PlanMoneyFields({ draft, onChange, typed, onTyped, cashAccounts, revising, suggestion }: PlanMoneyFieldsProps) {
  const startLabelId = useId();
  const accountsLabelId = useId();
  const accountsValueId = useId();
  const setLiquidity = (change: Partial<AccumulationPlanDraft['liquidity']>) => onChange({ liquidity: { ...draft.liquidity, ...change } });

  const current = toMonthKey(new Date());
  const months = Array.from({ length: START_MONTHS }, (_, i) => addMonths(current, i));
  const startMonths = months.includes(draft.startMonth) ? months : [draft.startMonth, ...months];

  const chosen = new Set(draft.liquidity.sourceCashAssetIds);
  const chosenHere = cashAccounts.filter((account) => chosen.has(account.id)).length;
  const allChosen = cashAccounts.length > 0 && chosenHere === cashAccounts.length;

  return (
    <div>
      <div className={`grid grid-cols-2 gap-3 ${revising ? '@[560px]:grid-cols-4' : '@[560px]:grid-cols-3'}`}>
        {!revising && (
          <>
            <Field label={PLAN_FIELD_NAME}>
              <Input
                value={draft.name}
                maxLength={60}
                onChange={(event) => onChange({ name: event.target.value })}
                onBlur={() => draft.name.trim() === '' && onChange({ name: DEFAULT_PLAN_NAME })}
              />
            </Field>
            <div className="min-w-0">
              <span id={startLabelId} className={LABEL_CLASS}>{PLAN_FIELD_START}</span>
              <Select value={draft.startMonth} onValueChange={(startMonth) => onChange({ startMonth })}>
                <SelectTrigger className="w-full" aria-labelledby={startLabelId}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {startMonths.map((month) => (
                    <SelectItem key={month} value={month}>{monthLabelLong(month)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
        <Field label={PLAN_FIELD_RESERVE}>
          <TypedNumberField
            rule={EURO}
            figure={draft.liquidity.reserveEur}
            typed={typed.reserve}
            emptyFigure={0}
            zeroOnBlur
            onTyped={(next, reserveEur) => {
              onTyped('reserve', next);
              setLiquidity({ reserveEur: reserveEur ?? 0 });
            }}
            className="pr-7 font-mono"
            messageClassName="mt-1 text-[12px]"
          >
            {EURO_UNIT}
          </TypedNumberField>
        </Field>
        <Field label={PLAN_FIELD_INFLOW}>
          <TypedNumberField
            rule={EURO}
            figure={draft.liquidity.monthlyInflowEur}
            typed={typed.inflow}
            emptyFigure={0}
            zeroOnBlur
            onTyped={(next, monthlyInflowEur) => {
              onTyped('inflow', next);
              setLiquidity({ monthlyInflowEur: monthlyInflowEur ?? 0 });
            }}
            className="pr-7 font-mono"
            messageClassName="mt-1 text-[12px]"
          >
            {EURO_UNIT}
          </TypedNumberField>
        </Field>
        <Field label={revising ? PLAN_FIELD_MONTHS_LEFT : PLAN_FIELD_MONTHS}>
          <MonthsInput value={draft.months} onValue={(value) => onChange({ months: value })} className="font-mono" />
        </Field>
        <div className="min-w-0">
          <span id={accountsLabelId} className={LABEL_CLASS}>{PLAN_FIELD_ACCOUNTS}</span>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="w-full justify-between px-3 font-normal" aria-labelledby={`${accountsLabelId} ${accountsValueId}`}>
                <span id={accountsValueId}>{describeAccountsChosen(chosenHere, cashAccounts.length)}</span>
                <ChevronDown className="h-4 w-4 opacity-50" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" collisionPadding={12} className="w-[min(22rem,calc(100vw-2rem))] p-2">
              {cashAccounts.length === 0 ? (
                <p className="p-2 text-[13px] text-muted-foreground">{ACCUMULO_STEP1_NO_CASH_ACCOUNTS}</p>
              ) : (
                <ul className="max-h-72 overflow-y-auto">
                  {cashAccounts.map((account) => (
                    <li key={account.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-muted desktop:min-h-9">
                        <Checkbox
                          checked={chosen.has(account.id)}
                          onCheckedChange={(checked) =>
                            setLiquidity({
                              sourceCashAssetIds: checked
                                ? [...draft.liquidity.sourceCashAssetIds, account.id]
                                : draft.liquidity.sourceCashAssetIds.filter((id) => id !== account.id),
                            })
                          }
                        />
                        <span className="min-w-0 flex-1 text-[13px] text-foreground">{account.name}</span>
                        <span className="font-mono text-[12px] tabular-nums text-muted-foreground">{cachedFormatCurrencyEUR(calculateAssetValue(account), true)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {cashAccounts.length > 1 && (
                <Button
                  variant="ghost"
                  className="mt-1 h-11 w-full text-[12px] desktop:h-8"
                  onClick={() => setLiquidity({ sourceCashAssetIds: allChosen ? [] : cashAccounts.map((account) => account.id) })}
                >
                  {allChosen ? ACCUMULO_STEP1_SELECT_NONE : ACCUMULO_STEP1_SELECT_ALL}
                </Button>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {suggestion && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
          <span>{suggestion.text}</span>
          <Button variant="outline" className="h-11 px-2.5 text-[12px] desktop:h-7" onClick={() => setLiquidity({ monthlyInflowEur: suggestion.monthlyEur })}>
            {ACCUMULO_USE_SUGGESTED_INFLOW}
          </Button>
        </p>
      )}
    </div>
  );
}

/** A count of months that can be emptied while typing: left blank, it shows the plan's value again. */
function MonthsInput({ value, onValue, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & { value: number; onValue: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <Input
      {...props}
      // eslint-disable-next-line no-restricted-syntax -- count of months
      type="number"
      min={1}
      max={60}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onValue(Math.round(Number(event.target.value)) || 1);
      }}
      onFocus={(event) => event.target.select()}
      onBlur={() => setText(String(value))}
    />
  );
}
