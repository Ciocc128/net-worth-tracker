'use client';

/**
 * «Piano azionario e fuori busta» in a saved payslip (doc/buste-paga/README.md § 16.4 R2, D-BP30, D-BP32): the plan event
 * the payslip carries (assigned = taxable + exempt, the taxes it withheld, the shares kept) and the Sell to Cover refund,
 * typed by hand with its date and the PA10 switch. Its own «Salva il rimborso», apart from «Modifica»: the refund is not a
 * field read from the PDF, so it never wears «corretto a mano» and «Rielabora» never touches it.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { parseAmountInput } from '@/lib/payslips/intake/review';
import { guarded } from '@/lib/utils/guarded';
import { eur } from '@/lib/payslips/payslipNarrative';
import { equityPlanOf, sellToCoverRefund, withSellToCoverRefund } from '@/lib/payslips/summary/equityPlan';
import type { OffPayslipEntry, Payslip } from '@/types/payslip';

interface EquityPlanPanelProps {
  payslip: Payslip;
  disabled: boolean;
  onSave(next: OffPayslipEntry[]): Promise<void>;
}

/** Whether what is typed differs from the saved refund (a helper: the compiler does not take this chain inline). */
function isDirty(saved: OffPayslipEntry | undefined, amount: number | null, date: string, outside: boolean): boolean {
  if ((amount ?? 0) !== (saved?.amount ?? 0)) return true;
  if ((date === '' ? undefined : date) !== saved?.date) return true;
  return outside !== (saved?.soldSharesOutsideAssigned === true);
}

const fmtInput = (n: number | undefined) => (n === undefined ? '' : n.toFixed(2).replace('.', ','));

export function EquityPlanPanel({ payslip, disabled, onSave }: EquityPlanPanelProps) {
  const saved = sellToCoverRefund(payslip);
  const [amount, setAmount] = useState(fmtInput(saved?.amount));
  const [date, setDate] = useState(saved?.date ?? '');
  const [outside, setOutside] = useState(saved?.soldSharesOutsideAssigned === true);
  const [busy, setBusy] = useState(false);

  const parsed = parseAmountInput(amount);
  const invalid = amount.trim() !== '' && (parsed === null || parsed < 0);
  // The plan as it would be with what is typed now: the figures move while the person types.
  const preview = equityPlanOf({
    ...payslip,
    offPayslip: invalid ? payslip.offPayslip : withSellToCoverRefund(payslip.offPayslip, { amount: parsed, date, soldSharesOutsideAssigned: outside }),
  });
  const dirty = isDirty(saved, parsed, date, outside);

  const save = async () => {
    if (invalid) return;
    setBusy(true);
    // The dialog reports a failed write; here only the button comes back (a try/finally would keep the compiler out).
    await guarded(
      () => onSave(withSellToCoverRefund(payslip.offPayslip, { amount: parsed, date, soldSharesOutsideAssigned: outside })),
      () => undefined,
      () => setBusy(false),
    );
  };

  const row = 'flex items-center justify-between gap-3 border-b border-border py-1.5 text-[13px]';
  return (
    <section className="mt-4 rounded-lg border border-border p-3" data-testid="equity-plan-panel" aria-labelledby="equity-plan-title">
      <h3 id="equity-plan-title" className="text-[13px] font-semibold">
        Piano azionario e fuori busta
      </h3>
      <p className="mt-1 text-[12px] text-muted-foreground">
        Il piano paga le sue imposte con le azioni vendute (Sell to Cover): il rimborso arriva fuori dalla busta e conta nell’incassato del mese.
      </p>
      <dl className="mt-2">
        <div className={row}>
          <dt>Valore assegnato</dt>
          <dd className="tabular-nums" data-testid="equity-plan-assigned">
            {eur(preview.assigned / 100)}
          </dd>
        </div>
        <div className={row}>
          <dt>Imposte del piano</dt>
          <dd className="tabular-nums">{eur(preview.taxes / 100)}</dd>
        </div>
        <div className={row}>
          <dt>Azioni tenute</dt>
          <dd className="tabular-nums" data-testid="equity-plan-kept">
            {eur(preview.kept / 100)}
          </dd>
        </div>
      </dl>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-x-3 gap-y-2 text-[13px]">
        <Label htmlFor="stc-amount" className="font-normal">
          Rimborso Sell to Cover
        </Label>
        <Input
          id="stc-amount"
          inputMode="decimal"
          placeholder="es. 1.250,00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className="h-9 text-right tabular-nums max-md:h-11"
        />
        <Label htmlFor="stc-date" className="font-normal">
          Data dell’accredito
        </Label>
        <DateField id="stc-date" value={date} onChange={setDate} disabled={disabled} className="h-9 max-md:h-11" />
      </div>
      <div className="mt-3 flex items-start gap-3">
        <Switch id="stc-outside" checked={outside} onCheckedChange={setOutside} disabled={disabled} />
        <Label htmlFor="stc-outside" className="text-[13px] font-normal leading-snug">
          Le azioni vendute non sono nel valore assegnato
          <span className="block text-[12px] text-muted-foreground">Di solito lo sono: acceso, il rimborso è una fonte a sé e le azioni tenute sono il valore assegnato meno le imposte.</span>
        </Label>
      </div>
      {invalid && (
        <p className="mt-2 text-[12px] text-destructive" role="alert">
          Scrivi un importo in euro, per esempio 1.250,00.
        </p>
      )}
      {!invalid && preview.overRefund > 0 && (
        <p className="mt-2 text-[12px] text-warning-foreground" role="status" data-testid="equity-plan-over">
          Il rimborso supera di {eur(preview.overRefund / 100)} il valore assegnato meno le imposte: controlla l’importo, o accendi l’interruttore se le azioni vendute sono fuori dal valore assegnato.
        </p>
      )}
      <div className="mt-3 flex justify-end">
        <Button type="button" variant="outline" onClick={save} disabled={disabled || busy || invalid || !dirty}>
          Salva il rimborso
        </Button>
      </div>
    </section>
  );
}
