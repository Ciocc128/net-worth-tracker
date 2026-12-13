'use client';

/**
 * «Chiudi il {N}» (doc/buste-paga/README.md § 20.4 R5, D-BP44, D-BP56): says once, before closing, what is fixed and with
 * which rules, and that the year can be reopened. The snapshot is built at the click from the model the tab draws, so what
 * is saved is what the person sees. Writes `payslipSettings/{uid}.closedYears.{N}` and nothing else.
 */
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { useCloseYear } from '@/lib/hooks/usePayslips';
import { buildClosedYear, describeWhatIsFixed, type OkFiscalYear } from '@/lib/payslips/summary/closedYear';
import { buildYearSummary } from '@/lib/payslips/summary/yearSummary';
import type { Payslip } from '@/types/payslip';

interface Props {
  open: boolean;
  onClose(): void;
  uid: string;
  model: OkFiscalYear;
  payslips: readonly Payslip[];
  isDemo: boolean;
}

export function CloseYearDialog({ open, onClose, uid, model, payslips, isDemo }: Props) {
  const close = useCloseYear(uid);
  const [error, setError] = useState<string | null>(null);
  const year = model.year;
  const summary = useMemo(() => buildYearSummary(payslips, year), [payslips, year]);
  const fixed = summary ? describeWhatIsFixed(model, summary) : [];

  const confirm = async () => {
    const snapshot = buildClosedYear(model, payslips, year);
    if (!snapshot) {
      setError(`Il ${year} non si può chiudere: serve il cedolino di dicembre, di un solo datore di lavoro.`);
      return;
    }
    setError(null);
    try {
      await close.mutateAsync({ year, snapshot });
      onClose();
    } catch {
      setError('La chiusura non è stata salvata. Riprova tra poco: l’anno resta aperto com’era.');
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="md"
      eyebrow="Anno fiscale"
      title={`Chiudi il ${year}`}
      reading={error ? { tone: 'negative', narrative: [{ text: error }] } : `Fisso le cifre del ${year} come le vedi oggi. Da qui in poi la scheda le legge dalla chiusura, non le ricalcola.`}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" disabled={isDemo || close.isPending || !summary} onClick={() => void confirm()} data-testid="close-year-confirm">
            Chiudi il {year}
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[13.5px]" data-testid="close-year-dialog">
        <p className="text-[12.5px] text-muted-foreground">Che cosa fisso</p>
        <ul className="m-0 list-disc space-y-1.5 pl-5">
          {fixed.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="pt-1 text-[12.5px] text-muted-foreground">Puoi riaprire l’anno quando vuoi: la chiusura si cancella e le cifre si ricalcolano con le regole di quel giorno.</p>
      </div>
    </ResponsiveModal>
  );
}
