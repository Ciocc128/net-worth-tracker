'use client';

/**
 * A saved payslip (doc/buste-paga/README.md § 11.3: a row of the Esploso opens it): the same quadrature and fields as the
 * review window, read-only, with «Apri PDF» (the file is read only now, D-BP6), «Modifica» and «Elimina» (two clicks, in
 * the footer). A month with a supplementary payslip lists both.
 */
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { useDeletePayslip, useSetSettlementYear, useUpdatePayslip, useUpdatePayslipSettings } from '@/lib/hooks/usePayslips';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import { applyFieldEdit, classifyCode, findPrevious, recomputeChecks, unreadableFields } from '@/lib/payslips/intake/review';
import { applyReprocess, defaultAccepted, diffReprocess, needsReprocess, type ReprocessDiff } from '@/lib/payslips/intake/reprocess';
import { rereadPayslip } from '@/lib/payslips/intake/reread';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import { templateLabel } from '@/lib/payslips/templates';
import { getPayslipFile } from '@/lib/services/payslipService';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import type { Payslip, PayslipCategoryId, PayslipSettings } from '@/types/payslip';
import { guarded } from '@/lib/utils/guarded';
import { PayslipFieldsPanel } from './PayslipFieldsPanel';
import type { TypedFigure } from '@/lib/utils/numberInput';
import { PayslipReprocessPanel } from './PayslipReprocessPanel';
import { EquityPlanPanel } from './EquityPlanPanel';
import { SettlementYearChoice, type SettlementChoice } from './SettlementYearChoice';
import { carriesPriorSettlement, proposeSettlementYear } from '@/lib/payslips/tax/settlement';
import { hasEquityPlan, offPayslipCents } from '@/lib/payslips/summary/equityPlan';
import { buildPlanCost } from '@/lib/payslips/summary/planCost';
import type { OffPayslipEntry } from '@/types/payslip';
import { useApplyPayslipIncome, usePayslipIncomePlan } from '@/lib/hooks/usePayslipIncome';
import { incomeWriteOf, type PayslipIncomeSource } from '@/lib/utils/payslipIncome';
import { describeIncomeFailure, PayslipCashflowBox } from './PayslipCashflowBox';

interface PayslipDetailDialogProps {
  open: boolean;
  /** The payslips of the month (more than one with a supplementary one). */
  payslips: readonly Payslip[];
  saved: readonly Payslip[];
  settings: PayslipSettings | null | undefined;
  uid: string;
  isDemo: boolean;
  onClose(): void;
  onExitComplete?(): void;
}

function DeleteButton({ onConfirm, disabled }: { onConfirm(): Promise<unknown>; disabled: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, onConfirm);
  return (
    <Button ref={ref} type="button" variant="outline" disabled={disabled} onClick={onClick} onBlur={onBlur} className={armed ? 'border-destructive text-destructive' : undefined}>
      {armed ? 'Conferma: elimina' : 'Elimina'}
    </Button>
  );
}

export function PayslipDetailDialog({ open, payslips, saved, settings, uid, isDemo, onClose, onExitComplete }: PayslipDetailDialogProps) {
  const [index, setIndex] = useState(0);
  const base = payslips[Math.min(index, payslips.length - 1)];
  const [edited, setEdited] = useState<Payslip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [classified, setClassified] = useState<Record<string, PayslipCategoryId>>({});
  const [reprocess, setReprocess] = useState<{ diffs: ReprocessDiff[]; accepted: Record<string, boolean>; fresh: Awaited<ReturnType<typeof rereadPayslip>> & { ok: true } } | null>(null);
  const settingsMutation = useUpdatePayslipSettings(uid);
  const updateMutation = useUpdatePayslip(uid);
  const deleteMutation = useDeletePayslip(uid);
  const settlementMutation = useSetSettlementYear(uid);
  // The texts written over the amounts while editing; emptied whenever an edit starts or ends.
  const [typed, setTyped] = useState<Record<string, TypedFigure | undefined>>({});

  const editing = edited !== null;
  const shown = edited ?? base;
  const previous = useMemo(() => (shown ? findPrevious(saved, shown.employerId, shown.period) : undefined), [saved, shown]);
  // The plan's cost in tax comes from the year's model on the saved payslips (an estimate that moves with the payslips loaded).
  const planCost = useMemo(() => (base && hasEquityPlan(base) ? buildPlanCost(saved, Number(base.period.slice(0, 4)), settings ?? undefined) : null), [saved, base, settings]);
  const otherRefundCents = useMemo(
    () => (base ? saved.filter((p) => p.period.startsWith(base.period.slice(0, 4)) && p.id !== base.id).reduce((s, p) => s + offPayslipCents(p), 0) : 0),
    [saved, base],
  );
  // § 20.4 R1: the year of the row C, shown when it is proposed or already confirmed.
  const settlementProposal = useMemo(() => (base ? proposeSettlementYear(base, saved) : null), [base, saved]);
  // DB3 (§ 21.6 C-R4): the income row of the month, read from the account the payslip belongs to.
  const incomeSource = useMemo<PayslipIncomeSource | null>(
    () =>
      base
        ? { id: base.id, employerId: base.employerId, period: base.period, sequence: base.sequence, valueDate: base.valueDate, linkedExpenseId: base.linkedExpenseId, totals: base.totals }
        : null,
    [base],
  );
  const income = usePayslipIncomePlan(base?.accountId, settings, incomeSource);
  const [incomeChosen, setIncomeChosen] = useState<string | null>(null);
  const incomeMutation = useApplyPayslipIncome(uid);
  const checks = useMemo(() => (edited ? recomputeChecks(edited, previous, edited.parser === 'manual') : (base?.checks ?? [])), [edited, previous, base]);

  const unread = edited !== null && unreadableFields(edited, typed).length > 0;

  if (!base) return null;

  const openPdf = async () => {
    const fileId = base.fileId;
    if (!fileId) return;
    setBusy(true);
    // The window opens on the click, before the read: a pop-up opened after an await is blocked.
    const win = window.open('', '_blank');
    await guarded(async () => {
      const file = await getPayslipFile(fileId);
      if (!file) throw new Error('missing');
      const blob = new Blob([file.bytes.toUint8Array() as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else window.open(url, '_blank');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }, (e) => {
      win?.close();
      setError(describeWriteError(e));
    }, () => setBusy(false));
  };

  const startReprocess = async () => {
    const fileId = base.fileId;
    if (!fileId) return;
    setBusy(true);
    setError(null);
    await guarded(async () => {
      const file = await getPayslipFile(fileId);
      if (!file) throw new Error('missing');
      const read = await rereadPayslip(file.bytes.toUint8Array(), base.parser, base.employerId, settings);
      if (!read.ok) {
        setError(read.message);
        return;
      }
      const diffs = diffReprocess(base, read.result.data);
      setReprocess({ diffs, accepted: defaultAccepted(diffs), fresh: read });
    }, (e) => {
      console.error('Error re-reading payslip:', e);
      setError(describeWriteError(e));
    }, () => setBusy(false));
  };

  const confirmReprocess = async () => {
    if (!reprocess) return;
    setBusy(true);
    setError(null);
    await guarded(async () => {
      const { fresh } = reprocess;
      const { patch } = applyReprocess({
        saved: base,
        fresh: fresh.result.data,
        freshSources: fresh.result.sources,
        freshParser: fresh.parser,
        diffs: reprocess.diffs,
        accepted: reprocess.accepted,
        all: saved,
      });
      await updateMutation.mutateAsync({ id: base.id, patch });
      toast.success('Cedolino rielaborato');
      setReprocess(null);
    }, (e) => {
      console.error('Error reprocessing payslip:', e);
      setError(describeWriteError(e));
    }, () => setBusy(false));
  };

  const save = async () => {
    if (!edited) return;
    setBusy(true);
    setError(null);
    await guarded(async () => {
      const { id, userId: _u, createdAt: _c, updatedAt: _t, ...patch } = edited;
      void _u; void _c; void _t;
      await updateMutation.mutateAsync({ id, patch: { ...patch, checks } });
      const codes = Object.entries(classified);
      if (codes.length > 0) {
        const existing = settings?.codeMappings ?? {};
        await settingsMutation.mutateAsync({
          codeMappings: {
            ...existing,
            [edited.employerId]: {
              ...(existing[edited.employerId] ?? {}),
              ...Object.fromEntries(codes.map(([code, category]) => [code, { category, oneOff: PAYSLIP_CATEGORIES[category].oneOff }])),
            },
          },
        });
        setClassified({});
      }
      toast.success('Modifiche salvate');
      setEdited(null);
      setTyped({});
    }, (e) => {
      console.error('Error updating payslip:', e);
      setError(describeWriteError(e));
    }, () => setBusy(false));
  };

  // D-BP30: the refund is written on its own (a whole field), never through «Modifica»: no `manualEdits`, no checks rerun.
  const saveOffPayslip = async (next: OffPayslipEntry[]) => {
    setError(null);
    await guarded(async () => {
      await updateMutation.mutateAsync({ id: base.id, patch: { offPayslip: next } });
      toast.success(next.length > 0 ? 'Rimborso salvato' : 'Rimborso tolto');
    }, (e) => {
      console.error('Error saving off-payslip entry:', e);
      setError(describeWriteError(e));
    });
  };

  const saveSettlementYear = async (next: SettlementChoice) => {
    setError(null);
    const year = Number(base.period.slice(0, 4)) - 1;
    await guarded(async () => {
      await settlementMutation.mutateAsync({ id: base.id, year: next === 'previous' ? year : null });
      toast.success(next === 'previous' ? `Conguaglio contato nel ${year}` : `Conguaglio contato nel ${year + 1}`);
    }, (e) => {
      console.error('Error saving settlement year:', e);
      setError(describeWriteError(e));
    });
  };

  const applyIncome = async () => {
    const write = incomeWriteOf(income.match, incomeChosen);
    if (!incomeSource?.id || !income.link || !write) return;
    setError(null);
    await guarded(async () => {
      await incomeMutation.mutateAsync({
        ownerId: base.accountId,
        payslip: { ...incomeSource, id: base.id },
        link: income.link!,
        write,
        categoryName: income.categoryName,
        subCategoryName: income.subCategoryName,
      });
      toast.success('Entrata aggiornata in Cashflow');
    }, (e) => {
      console.error('Error writing the payslip income:', e);
      setError(`L’entrata in Cashflow non è stata aggiornata. ${describeIncomeFailure(e)}`);
    });
  };

  const remove = async () => {
    await guarded(async () => {
      await deleteMutation.mutateAsync(base.id);
      toast.success(`Cedolino di ${periodLabel(base.period)} eliminato`);
      onClose();
    }, (e) => {
      console.error('Error deleting payslip:', e);
      setError(describeWriteError(e));
    });
  };

  const reading = error
    ? { narrative: [{ text: error }], tone: 'negative' as const }
    : reprocess
      ? 'Ecco cosa cambia con il nuovo modello. Nulla è scritto finché non confermi.'
    : editing
      ? 'Correggi i campi: ogni modifica porta il segno «corretto a mano» e conserva il valore letto.'
      : `${base.parser === 'manual' ? 'Inserito a mano' : `Letto con il modello ${templateLabel(base.parser)}`}. Le cifre mostrate sono quelle del cedolino.${needsReprocess(base) ? ' Il modello di lettura è stato aggiornato: «Rielabora» rilegge il PDF e ti mostra le differenze.' : ''}`;

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      onExitComplete={onExitComplete}
      eyebrow={payslips.length > 1 ? `Cedolino · ${index + 1} di ${payslips.length}` : 'Cedolino'}
      title={`Cedolino di ${periodLabel(base.period)}`}
      reading={reading}
      width="lg"
      footer={
        <>
          {reprocess ? (
            <>
              <Button type="button" variant="outline" onClick={() => setReprocess(null)} disabled={busy}>
                Annulla
              </Button>
              <Button type="button" onClick={confirmReprocess} disabled={busy || isDemo}>
                Applica la rielaborazione
              </Button>
            </>
          ) : null}
          {!editing && !reprocess && <DeleteButton onConfirm={remove} disabled={isDemo || busy} />}
          {!editing && !reprocess && needsReprocess(base) && (
            <Button type="button" variant="outline" onClick={startReprocess} disabled={busy || isDemo}>
              Rielabora
            </Button>
          )}
          {!editing && !reprocess && base.fileId && (
            <Button type="button" variant="outline" onClick={openPdf} disabled={busy}>
              Apri PDF
            </Button>
          )}
          {reprocess ? null : editing ? (
            <>
              <Button type="button" variant="outline" onClick={() => { setEdited(null); setTyped({}); }} disabled={busy}>
                Annulla modifiche
              </Button>
              <Button type="button" onClick={save} disabled={busy || isDemo || unread}>
                Salva modifiche
              </Button>
            </>
          ) : (
            <Button type="button" variant="outline" onClick={() => { setTyped({}); setEdited(base); }} disabled={isDemo}>
              Modifica
            </Button>
          )}
        </>
      }
    >
      {payslips.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Cedolini del mese">
          {payslips.map((p, i) => (
            <Chip key={p.id} label={`Cedolino ${p.sequence}`} active={i === index} onClick={() => { setIndex(i); setEdited(null); setTyped({}); }} />
          ))}
        </div>
      )}
      {!editing && !reprocess && (settlementProposal !== null || carriesPriorSettlement(base)) && (
        <SettlementYearChoice
          year={Number(base.period.slice(0, 4)) - 1}
          settlement={base.fiscal.C?.netTax ?? 0}
          value={carriesPriorSettlement(base) ? 'previous' : 'own'}
          onChange={saveSettlementYear}
          disabled={isDemo || settlementMutation.isPending}
          note={!carriesPriorSettlement(base) ? `Ora conta nel ${base.period.slice(0, 4)}: ti propongo il ${Number(base.period.slice(0, 4)) - 1}.` : undefined}
        />
      )}
      {!editing && !reprocess && incomeSource && (
        <PayslipCashflowBox
          mode="detail"
          plan={income}
          source={incomeSource}
          chosenId={incomeChosen}
          onChoose={setIncomeChosen}
          onApply={() => void applyIncome()}
          busy={incomeMutation.isPending}
          disabled={isDemo}
        />
      )}
      {reprocess ? (
        <PayslipReprocessPanel
          diffs={reprocess.diffs}
          accepted={reprocess.accepted}
          onToggle={(path, value) => setReprocess((r) => (r ? { ...r, accepted: { ...r.accepted, [path]: value } } : r))}
          fromTag={base.parser}
          toTag={reprocess.fresh.parser}
        />
      ) : (
      <PayslipFieldsPanel
        draft={shown}
        checks={checks}
        editable={editing}
        typed={typed}
        onTyped={(path, entry) => setTyped((t) => ({ ...t, [path]: entry }))}
        onEdit={(path, value) => setEdited((d) => (d ? (applyFieldEdit(d, path, value) as Payslip) : d))}
        onClassify={(code: string, category: PayslipCategoryId) => {
          // Classifying a code opens the edit: the lines of THIS payslip change, the mapping is written on save.
          setClassified((c) => ({ ...c, [code]: category }));
          setEdited((d) => classifyCode(d ?? base, code, category, PAYSLIP_CATEGORIES[category].oneOff) as Payslip);
        }}
      />
      )}
      {!editing && !reprocess && hasEquityPlan(base) && (
        // Keyed on the payslip and its saved refund, so a save or a switch of payslip re-reads the fields.
        <EquityPlanPanel key={`${base.id}:${JSON.stringify(base.offPayslip ?? [])}`} payslip={base} disabled={isDemo} planCost={planCost} otherRefundCents={otherRefundCents} onSave={saveOffPayslip} />
      )}
    </ResponsiveModal>
  );
}
