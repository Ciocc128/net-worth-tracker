'use client';

/**
 * The «Cashflow» box of a payslip (doc/buste-paga/README.md § 21.6 C-R4, DB3; sketch «riesame-proposta»): which income row of
 * the month the payslip writes, and what changes in it. In the review a checkbox, ticked from the start (D-BP71); in the detail
 * of a saved payslip a sentence — the row matches, or what differs — and «Aggiorna l'entrata». Nothing without a link.
 */
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { PayslipIncomePlan } from '@/lib/hooks/usePayslipIncome';
import { formatCurrency } from '@/lib/utils/formatters';
import { dayMonth, describeIncomeAction, describeIncomeState, incomeTarget, incomeWriteOf, type PayslipIncomeSource } from '@/lib/utils/payslipIncome';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { StaleExpenseError } from '@/lib/services/expenseService';

interface BaseProps {
  plan: PayslipIncomePlan;
  source: PayslipIncomeSource;
  /** The picked row when the month has more than one (C-R2). */
  chosenId: string | null;
  onChoose(id: string): void;
  disabled?: boolean;
}

type Props =
  | (BaseProps & { mode: 'review'; checked: boolean; onCheckedChange(checked: boolean): void; error?: string | null; onRetry?(): void; retrying?: boolean })
  | (BaseProps & { mode: 'detail'; onApply(): void; busy?: boolean });

/** Why the income was not written: a row that changed meanwhile is not a fault to report, it is one to look at again. */
export function describeIncomeFailure(error: unknown): string {
  return error instanceof StaleExpenseError ? 'È cambiata nel frattempo: controlla qui e riprova.' : describeWriteError(error);
}

export function PayslipCashflowBox(props: Props) {
  const { plan, source, chosenId, onChoose, disabled } = props;
  const { match, link } = plan;
  if (match.kind === 'none' || !link) return null;

  const write = incomeWriteOf(match, chosenId);
  const row = write?.kind === 'update' ? write.row : null;
  // «Riprova» comes after the payslip is saved: the checkbox is settled, but the rows were read again and may be two now.
  const choiceDisabled = props.mode === 'review' && props.onRetry ? props.retrying : disabled;
  const target = incomeTarget(source, link, row ?? undefined);
  const where = [plan.subCategoryName ? `${plan.categoryName} › ${plan.subCategoryName}` : plan.categoryName, plan.accountName(target.cashAssetId)]
    .filter(Boolean)
    .join(' · ');
  const dateText = source.valueDate ? `data valuta ${dayMonth(target.date)}` : dayMonth(target.date);
  const change =
    row ? (
      <>
        {where} · {dayMonth(row.date)} → <strong className="font-semibold text-foreground">{dateText}</strong> · {formatCurrency(Math.abs(row.amount))} →{' '}
        <strong className="font-semibold text-foreground">{formatCurrency(target.amount)}</strong>
      </>
    ) : match.kind === 'create' ? (
      <>
        {where} · <strong className="font-semibold text-foreground">{dateText}</strong> · <strong className="font-semibold text-foreground">{formatCurrency(target.amount)}</strong>
      </>
    ) : null;

  const choices =
    match.kind === 'choose' ? (
      <RadioGroup value={chosenId ?? ''} onValueChange={onChoose} className="mt-2 gap-1" aria-label="Quale entrata aggiornare">
        {match.rows.map((r) => (
          <div key={r.id} className="flex items-center gap-2">
            <RadioGroupItem value={r.id} id={`payslip-income-${r.id}`} disabled={choiceDisabled} />
            <Label htmlFor={`payslip-income-${r.id}`} className="min-h-9 text-[13px] font-normal max-md:min-h-11">
              {dayMonth(r.date)} · {formatCurrency(Math.abs(r.amount))}
              {r.notes ? <span className="ml-1 text-muted-foreground">· {r.notes}</span> : null}
            </Label>
          </div>
        ))}
      </RadioGroup>
    ) : null;

  let body: React.ReactNode;
  if (plan.loading) {
    body = <p className="text-[13px] text-muted-foreground">Cerco l’entrata del mese…</p>;
  } else if (match.kind === 'skip') {
    body = <p className="text-[13px]">{describeIncomeAction(match, source.period)}</p>;
  } else if (props.mode === 'review') {
    body = (
      <>
        <div className="flex items-start gap-2">
          <Checkbox
            id="payslip-income"
            checked={props.checked}
            disabled={disabled}
            onCheckedChange={(v) => props.onCheckedChange(v === true)}
            className="mt-0.5"
          />
          <div className="min-w-0">
            <Label htmlFor="payslip-income" className="text-[13.5px] font-normal">
              {describeIncomeAction(match, source.period)}
            </Label>
            {change && <p className="mt-0.5 text-[12.5px] tabular-nums text-muted-foreground">{change}</p>}
          </div>
        </div>
        {choices}
        {props.error && (
          <div className="mt-2 flex flex-wrap items-center gap-2" role="alert">
            <p className="text-[12.5px] text-destructive">{props.error}</p>
            {props.onRetry && (
              <Button type="button" size="sm" variant="outline" onClick={props.onRetry} disabled={props.retrying || write === null}>
                Riprova
              </Button>
            )}
          </div>
        )}
      </>
    );
  } else {
    const state = row ? describeIncomeState(row, target, source.period) : null;
    const label = match.kind === 'create' ? 'Crea l’entrata' : 'Aggiorna l’entrata';
    body = (
      <>
        <p className="text-[13px]" data-testid="payslip-income-state">
          {state ? state.text : match.kind === 'create' ? `${describeIncomeAction(match, source.period)}: nel mese non c’è un’entrata della categoria collegata.` : 'Nel mese ci sono più entrate della categoria collegata: scegli quale aggiornare.'}
        </p>
        {change && !state?.same && <p className="mt-0.5 text-[12.5px] tabular-nums text-muted-foreground">{change}</p>}
        {choices}
        {!state?.same && (
          <div className="mt-2">
            <Button type="button" size="sm" variant="outline" onClick={props.onApply} disabled={disabled || props.busy || (match.kind === 'choose' && !row)}>
              {props.busy ? 'Aggiorno…' : label}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <section aria-label="Cashflow" data-testid="payslip-cashflow" className="mb-4 rounded-xl border border-border p-4">
      <h4 className="mb-2 text-[13.5px] font-semibold">Cashflow</h4>
      {body}
    </section>
  );
}
