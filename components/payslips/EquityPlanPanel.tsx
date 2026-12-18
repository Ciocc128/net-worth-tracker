'use client';

/**
 * «Piano azionario e fuori busta» in a saved payslip (doc/buste-paga/README.md § 16.4 R2, § 18 P1, D-BP30, D-PA2): only what
 * the payslip and the typed refund say (assigned, taxes withheld, the refund, the month's cash balance, no shares and no
 * certificates), then, as an estimate, what the plan really costs in tax and what the refund leaves (`planCost`, from the
 * year's tax model). The Sell to Cover refund is typed by hand with its date and the PA10 switch. Its own «Salva il rimborso», apart from «Modifica»: the refund is not a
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
import type { PlanActual, PlanCostEstimate } from '@/lib/payslips/summary/planCost';
import { cn } from '@/lib/utils';
import { equityPlanOf, sellToCoverRefund, withSellToCoverRefund } from '@/lib/payslips/summary/equityPlan';
import type { OffPayslipEntry, Payslip } from '@/types/payslip';

interface EquityPlanPanelProps {
  payslip: Payslip;
  disabled: boolean;
  /** The plan's cost in tax from the year's model; null when the year has no estimate yet. */
  planCost: PlanCostEstimate | null;
  /** Cents of Sell to Cover refund typed on the year's OTHER payslips. */
  otherRefundCents: number;
  onSave(next: OffPayslipEntry[]): Promise<void>;
}

/** Whether what is typed differs from the saved refund (a helper: the compiler does not take this chain inline). */
function isDirty(saved: OffPayslipEntry | undefined, amount: number | null, date: string, outside: boolean): boolean {
  if ((amount ?? 0) !== (saved?.amount ?? 0)) return true;
  if ((date === '' ? undefined : date) !== saved?.date) return true;
  return outside !== (saved?.soldSharesOutsideAssigned === true);
}

const fmtInput = (n: number | undefined) => (n === undefined ? '' : n.toFixed(2).replace('.', ','));

/** «+1.216,57» / «−100,00»: a signed figure for the cash and the saldo rows. */
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${eur(Math.abs(n))}`;

/**
 * § 21.5 R12 (D-BP68): the plan once December is in. Printed figures, or the law's formulas on printed figures; «stima» only on the
 * share at the person's charge, which waits for the surtaxes of the year after. Without a residence that share is not said.
 */
function PlanActualRows({ actual, year, row }: { actual: PlanActual; year: number; row: string }) {
  const minus = (n: number) => (Math.round(n * 100) === 0 ? eur(0) : `−${eur(n)}`);
  return (
    <dl className="mt-1" data-testid="equity-plan-actual">
      <p className="pt-2 text-[12px] text-muted-foreground">
        Il piano a fine anno
        <span className="ml-1.5 rounded border border-muted-foreground px-1 align-[1px] text-[11px] font-medium">consuntivo</span>
      </p>
      <div className={row}>
        <dt>Rimborso Sell to Cover</dt>
        <dd className="tabular-nums" data-testid="equity-plan-refund-gross">{eur(actual.refundGross)}</dd>
      </div>
      <div className={row}>
        <dt>Ricalcolo di dicembre</dt>
        <dd className="tabular-nums" data-testid="equity-plan-recalc">{minus(actual.recalc)}</dd>
      </div>
      <div className={row}>
        <dt>Rimborso netto</dt>
        <dd className="tabular-nums font-semibold" data-testid="equity-plan-refund-net">{eur(actual.refundNet)}</dd>
      </div>
      <div className={row}>
        <dt>Costo fiscale reale</dt>
        <dd className="text-right tabular-nums" data-testid="equity-plan-actual-cost">
          {minus(actual.irpefMore + actual.lostDeductions)}
          <span className="block text-[12px] text-muted-foreground">
            IRPEF in più {eur(actual.irpefMore)} + detrazioni perse {eur(actual.lostDeductions)}
          </span>
        </dd>
      </div>
      <div className={row}>
        <dt>Saldo del piano</dt>
        <dd className={cn('tabular-nums font-semibold', actual.saldo > 0 && 'text-positive')} data-testid="equity-plan-saldo">
          {signed(actual.saldo)}
        </dd>
      </div>
      {actual.charge !== null && actual.surtaxes !== null && (
        <div className={row}>
          <dt>
            {actual.charge < 0 ? 'A tuo carico' : 'Ti resta'}
            <span className="ml-1.5 rounded border border-dashed border-muted-foreground px-1 align-[1px] text-[11px] font-medium text-muted-foreground">stima</span>
          </dt>
          <dd className="text-right tabular-nums" data-testid="equity-plan-charge">
            {eur(Math.abs(actual.charge))}
            <span className="block text-[12px] text-muted-foreground">dopo circa {eur(actual.surtaxes)} di addizionali {year + 1}</span>
          </dd>
        </div>
      )}
    </dl>
  );
}

export function EquityPlanPanel({ payslip, disabled, planCost, otherRefundCents, onSave }: EquityPlanPanelProps) {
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
  const planCostYear = Number(payslip.period.slice(0, 4));
  // Refund of the year (this payslip as typed + the others) against the plan's cost; none typed, nothing to compare.
  const yearRefund = (preview.refund + otherRefundCents) / 100;
  const covered = planCost && yearRefund > 0 ? Math.round((yearRefund - planCost.cost) * 100) / 100 : null;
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
        La busta trattiene le imposte del piano; le azioni vendute (Sell to Cover) le coprono con un rimborso fuori busta, che conta nell’incassato del mese.
      </p>
      <dl className="mt-2">
        <div className={row}>
          <dt>Valore assegnato</dt>
          <dd className="text-right tabular-nums" data-testid="equity-plan-assigned">
            {eur(preview.assigned / 100)}
            <span className="block text-[12px] text-muted-foreground">
              esente {eur(preview.exempt / 100)} · imponibile {eur(preview.taxable / 100)}
            </span>
          </dd>
        </div>
        <div className={row}>
          <dt>Imposte trattenute in busta</dt>
          <dd className="tabular-nums" data-testid="equity-plan-taxes">
            {eur(preview.taxes / 100)}
          </dd>
        </div>
        <div className={row}>
          <dt>Rimborso Sell to Cover</dt>
          <dd className="tabular-nums" data-testid="equity-plan-refund">
            {eur(preview.refund / 100)}
          </dd>
        </div>
        <div className={row}>
          <dt>Saldo di cassa del mese</dt>
          <dd className="tabular-nums" data-testid="equity-plan-cash">
            {signed(preview.cashBalance / 100)}
          </dd>
        </div>
      </dl>
      {planCost?.actual && <PlanActualRows actual={planCost.actual} year={planCostYear} row={row} />}
      {planCost && !planCost.actual && (
        <dl className="mt-1" data-testid="equity-plan-cost">
          <p className="pt-2 text-[12px] text-muted-foreground">
            Quanto costa davvero il piano
            <span className="ml-1.5 rounded border border-dashed border-muted-foreground px-1 align-[1px] text-[11px] font-medium">stima</span>
          </p>
          <div className={row}>
            <dt>Costo fiscale reale del piano</dt>
            <dd className="text-right tabular-nums" data-testid="equity-plan-cost-real">
              {eur(planCost.cost)}
              <span className="block text-[12px] text-muted-foreground">
                IRPEF {eur(planCost.bracketTax)} + detrazioni perse {eur(planCost.lostDeductions)}
              </span>
            </dd>
          </div>
          {covered !== null && (
            <div className={row}>
              <dt>Coperto dal rimborso</dt>
              <dd className="text-right tabular-nums" data-testid="equity-plan-covered">
                {covered < 0 ? `a tuo carico ${eur(-covered)}` : `ti restano ${eur(covered)}`}
                <span className="block text-[12px] text-muted-foreground">
                  {planCost.surtaxes === null ? 'addizionali non calcolate: indica la residenza' : `+ circa ${eur(planCost.surtaxes)} di addizionali ${planCostYear + 1}`}
                </span>
              </dd>
            </div>
          )}
          <div className={row}>
            <dt>Imposte del piano restituite a dicembre</dt>
            <dd className="tabular-nums" data-testid="equity-plan-returned">
              {signed(planCost.returnedInDecember)}
            </dd>
          </div>
        </dl>
      )}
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
          <span className="block text-[12px] text-muted-foreground">Di solito lo sono: acceso, il rimborso è una fonte a sé e ciò che resta nel piano è tutto il valore assegnato.</span>
        </Label>
      </div>
      {invalid && (
        <p className="mt-2 text-[12px] text-destructive" role="alert">
          Scrivi un importo in euro, per esempio 1.250,00.
        </p>
      )}
      {!invalid && preview.overRefund > 0 && (
        <p className="mt-2 text-[12px] text-warning-foreground" role="status" data-testid="equity-plan-over">
          Il rimborso supera di {eur(preview.overRefund / 100)} il valore assegnato: controlla l’importo, o accendi l’interruttore se le azioni vendute sono fuori dal valore assegnato.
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
