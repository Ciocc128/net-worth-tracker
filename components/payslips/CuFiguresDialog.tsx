'use client';

/**
 * «Cifre della Certificazione Unica» (doc/buste-paga/README.md § 20.4 R9, D-BP50, D-BP57): one optional field per point of the
 * CU SINTETICA that the app can compare, named as the CU prints it, with its number. «Salva» writes only
 * `closedYears.{N}.cu` and `cuTypedAt`; an emptied field drops its figure.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { NumberField } from '@/components/ui/number-field';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { EURO } from '@/lib/utils/numberInput';
import { useWriteCuFigures } from '@/lib/hooks/usePayslips';
import { CU_FIELDS, CU_MODEL_YEAR, cuDraftOf, cuFiguresOf, type CuDraft, type CuField, type CuFigures } from '@/lib/payslips/summary/cuFigures';

interface Props {
  open: boolean;
  onClose(): void;
  uid: string;
  year: number;
  saved: CuFigures | undefined;
  isDemo: boolean;
}

const GROUPS: { group: 'summary' | 'rates'; title: (year: number) => string }[] = [
  { group: 'summary', title: () => 'Redditi e IRPEF' },
  { group: 'rates', title: (y) => `Addizionali da trattenere nel ${y + 1}` },
];

export function CuFiguresDialog({ open, onClose, uid, year, saved, isDemo }: Props) {
  const write = useWriteCuFigures(uid);
  const [draft, setDraft] = useState<CuDraft>(() => cuDraftOf(saved));
  const [invalid, setInvalid] = useState<CuField[]>([]);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const { figures, errors } = cuFiguresOf(draft);
    setInvalid(errors);
    if (errors.length > 0) {
      setError('Alcune cifre non si leggono: scrivile come sulla CU, per esempio 29.402,16.');
      return;
    }
    setError(null);
    try {
      await write.mutateAsync({ year, cu: figures });
      onClose();
    } catch {
      setError('Le cifre non sono state salvate. Riprova tra poco: quelle di prima sono rimaste.');
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="md"
      eyebrow={`Anno fiscale ${year}`}
      title="Cifre della Certificazione Unica"
      reading={
        error
          ? { tone: 'negative', narrative: [{ text: error }] }
          : `Scrivi le cifre della CU che il datore ti ha dato per i redditi del ${year}. Sono facoltative: la pagina confronta solo quelle che scrivi.`
      }
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" disabled={isDemo || write.isPending} onClick={() => void save()} data-testid="cu-save">
            Salva
          </Button>
        </>
      }
    >
      <div className="space-y-6 text-[13.5px]" data-testid="cu-dialog">
        {GROUPS.map(({ group, title }) => (
          <fieldset key={group} className="border-0 p-0">
            <legend className="mb-2 p-0 text-[12.5px] text-muted-foreground">{title(year)}</legend>
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              {CU_FIELDS.filter((s) => s.group === group).map((s) => {
                const id = `cu-${s.field}`;
                return (
                  <div key={s.field} className="flex flex-col gap-1.5">
                    <Label htmlFor={id} className="flex flex-col items-start gap-0.5">
                      <span>{s.label(year)}</span>
                      <span className="text-[12px] font-normal text-muted-foreground">{s.points}</span>
                    </Label>
                    <div className="mt-auto">
                      <NumberField
                        id={id}
                        rule={EURO}
                        value={draft[s.field]}
                        onChange={(next) => setDraft({ ...draft, [s.field]: next })}
                        refused={invalid.includes(s.field)}
                        messageClassName="mt-1 text-[11px] leading-[1.4]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}
        <p className="m-0 text-[12px] text-muted-foreground">
          Nomi e numeri dei punti della CU {CU_MODEL_YEAR}, la copia che ricevi dal datore. La trattenuta nei mesi e il conguaglio non hanno un punto sulla CU.
        </p>
      </div>
    </ResponsiveModal>
  );
}
