'use client';

/**
 * TaxLossesDialog — the tax-loss carry-forward («zainetto fiscale»), typed from the broker's tax position
 * (RC1, D-RC3/D-RC4; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.3). One row per year of realisation:
 * the year, what is still usable, the expiry computed (year + 4).
 *
 * The form is a local DRAFT of strings; «Salva lo zainetto» writes `taxLosses` and nothing else (`setSettings`
 * without `targets` is a merge write: every other setting stays as it is). No rows = nothing saved (the key is
 * removed). A demo account reads it, never writes it. The app never changes the figure on its own.
 */
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import type { AssetAllocationSettings, TaxLossRow, TaxLosses } from '@/types/assets';
import { setSettings } from '@/lib/services/assetAllocationService';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { runGuarded } from '@/lib/utils/runGuarded';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import {
  TAX_LOSSES_DIALOG_NOTE,
  TAX_LOSSES_DIALOG_READING,
  describeTaxLossExpiry,
  parseTaxLosses,
} from '@/lib/utils/taxLosses';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberField } from '@/components/ui/number-field';
import { EMPTY_DRAFT, EURO, draftProblem, isUnreadable, readableValue, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';
import { TAX_LOSS_AMOUNT_LIMITS } from '@/lib/utils/allocationFigures';
import { DateField } from '@/components/ui/date-field';
import { TILE_FOOTER_ACTION_CLASS } from '@/components/ui/tile';

interface DraftRow {
  id: string;
  year: string;
  amount: NumberDraft;
}

interface TaxLossesDialogProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  /** The saved carry-forward (already parsed), or none. */
  saved: TaxLosses | undefined;
  /**
   * RC3 (D-RC4): «Aggiorna» after the review's sales opens the dialog on the rows the estimate expects (dated today),
   * never written on its own: the reader checks them against the broker and saves.
   */
  proposed?: TaxLossRow[];
  /** After a successful save: the page re-reads the settings. */
  onSaved?: () => void;
  returnFocusTo?: React.RefObject<HTMLElement | null>;
}

const toDraft = (rows: TaxLossRow[]): DraftRow[] => rows.map((row) => ({ id: row.id, year: String(row.year), amount: seedDraft(row.amountEur, EURO) }));

export function TaxLossesDialog({ open, onClose, ownerId, saved, proposed, onSaved, returnFocusTo }: TaxLossesDialogProps) {
  const isDemo = useDemoMode();
  const queryClient = useQueryClient();
  const idBase = useId();
  const today = getItalyDateIso();
  const [asOf, setAsOf] = useState(proposed ? today : (saved?.asOf ?? today));
  const [rows, setRows] = useState<DraftRow[]>(toDraft(proposed ?? saved?.rows ?? []));
  const [nextId, setNextId] = useState(1);
  // Ids of new rows carry the opening's time, so they never collide with a saved `new-1` of an earlier opening.
  const [openedAt] = useState(() => Date.now().toString(36));
  const [saving, setSaving] = useState(false);

  // `null` while a row cannot be read: a total without it would pass for the whole one.
  const total = rows.some((row) => isUnreadable(row.amount))
    ? null
    : rows.reduce((sum, row) => sum + Math.max(0, readableValue(row.amount) ?? 0), 0);
  const [refused, setRefused] = useState(false);
  const amountProblem = (row: DraftRow) => draftProblem(row.amount, EURO, TAX_LOSS_AMOUNT_LIMITS);
  const amountId = (row: DraftRow) => `${idBase}-amount-${row.id}`;

  const updateRow = (id: string, patch: Partial<DraftRow>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const handleSave = async () => {
    const wrong = rows.find((row) => amountProblem(row) !== null);
    if (wrong) {
      setRefused(true);
      document.getElementById(amountId(wrong))?.focus();
      return;
    }
    const candidate = { asOf, rows: rows.map((row) => ({ id: row.id, year: Number(row.year), amountEur: readableValue(row.amount) ?? 0 })) };
    const parsed = parseTaxLosses(candidate);
    if (rows.length > 0 && (!parsed || parsed.rows.length !== rows.length)) {
      toast.error('Ogni riga vuole un anno tra 2000 e 2100 e un residuo maggiore di zero, e serve la data della posizione fiscale.');
      return;
    }
    setSaving(true);
    await runGuarded(
      async () => {
        // No `targets` in the payload: the merge write touches `taxLosses` and nothing else (undefined = none, removes the key).
        await setSettings(ownerId, { taxLosses: parsed } as AssetAllocationSettings);
        // Re-read first, then say it: the page reads the saved figure at the moment the dialog closes.
        await queryClient.invalidateQueries({ queryKey: queryKeys.settings.all(ownerId) });
        toast.success(parsed ? 'Zainetto fiscale salvato.' : 'Zainetto fiscale tolto.');
        onSaved?.();
        onClose();
      },
      (error) => toast.error(describeWriteError(error)),
      () => setSaving(false),
    );
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="lg"
      eyebrow="Allocazione · Ordini"
      title="Zainetto fiscale"
      reading={proposed ? 'Le righe che la stima si aspetta dopo le vendite della revisione: confrontale con la posizione fiscale del broker prima di salvare.' : 'Una riga per anno di realizzo, come nella posizione fiscale del broker.'}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <Button variant="outline" className="h-11 text-[12px] desktop:h-8" onClick={onClose} disabled={saving}>
            Annulla
          </Button>
          <Button className="h-11 text-[12px] desktop:h-8" onClick={() => void handleSave()} disabled={isDemo || saving}>
            Salva lo zainetto
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-[1.5] text-foreground">{TAX_LOSSES_DIALOG_READING}</p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Label htmlFor={`${idBase}-asof`}>Posizione fiscale al</Label>
          <DateField id={`${idBase}-asof`} value={asOf} onChange={setAsOf} max={today} className="h-11 desktop:h-9" containerClassName="w-44" />
        </div>

        {rows.length > 0 && (
          <div role="group" aria-label="Righe dello zainetto" className="divide-y divide-border">
            <div className="grid grid-cols-[5.5rem_8rem_1fr_auto] gap-3 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground max-sm:hidden">
              <span>Anno</span>
              <span>Residuo</span>
              <span>Scadenza</span>
              <span className="sr-only">Azioni</span>
            </div>
            {rows.map((row, index) => {
              const year = Number(row.year);
              const validYear = Number.isInteger(year) && year >= 2000 && year <= 2100;
              return (
                <div key={row.id} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 py-2 sm:grid-cols-[5.5rem_8rem_1fr_auto]">
                  <Input
                    inputMode="numeric"
                    aria-label={`Anno di realizzo, riga ${index + 1}`}
                    value={row.year}
                    onChange={(event) => updateRow(row.id, { year: event.target.value })}
                    className="h-11 font-mono tabular-nums desktop:h-9"
                  />
                  <div className="min-w-0">
                    <NumberField
                      id={amountId(row)}
                      rule={EURO}
                      ariaLabel={`Residuo in euro, riga ${index + 1}`}
                      value={row.amount}
                      onChange={(amount) => updateRow(row.id, { amount })}
                      refused={refused}
                      error={refused ? (amountProblem(row) ?? undefined) : undefined}
                      className="h-11 font-mono tabular-nums desktop:h-9"
                      messageClassName="mt-1 text-[12px]"
                    />
                  </div>
                  <span className="text-[12px] text-muted-foreground max-sm:order-last max-sm:col-span-3">
                    {validYear ? describeTaxLossExpiry(year, asOf || today) : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))}
                    aria-label={`Togli la riga ${index + 1}`}
                    className={`${TILE_FOOTER_ACTION_CLASS} min-h-11 desktop:min-h-8`}
                  >
                    Togli
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setRows((current) => [...current, { id: `new-${openedAt}-${nextId}`, year: String(Number((asOf || today).slice(0, 4))), amount: EMPTY_DRAFT }]);
            setNextId((value) => value + 1);
          }}
          className={`${TILE_FOOTER_ACTION_CLASS} min-h-11 desktop:min-h-8`}
        >
          Aggiungi una riga
        </button>

        <p className="text-[12px] leading-[1.5] text-muted-foreground">
          {rows.length > 0 ? <>Totale <span className="font-mono tabular-nums text-foreground">{total === null ? '—' : cachedFormatCurrencyEUR(total)}</span>. </> : 'Nessuna riga: lo zainetto è vuoto. '}
          {TAX_LOSSES_DIALOG_NOTE}
        </p>
      </div>
    </ResponsiveModal>
  );
}
