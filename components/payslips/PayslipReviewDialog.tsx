'use client';

/**
 * The review window (doc/buste-paga/README.md § 11.2, D-BP20): one per uploaded PDF, «2 di 9». On the left page 1 of the
 * PDF with a box on the selected field, on the right the quadrature and the fields; below `lg` a centred pill passes from
 * Campi to PDF. A PDF no template recognises opens the same window in manual mode (§ 6.6), the reason on top.
 *
 * Mounted with `key` per file (the guide's reset rule): the state below is born with the file.
 */
import { guarded } from '@/lib/utils/guarded';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { useDeletePayslip, useSavePayslip, useUpdatePayslipSettings } from '@/lib/hooks/usePayslips';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import { buildManualDraft, buildParsedDraft } from '@/lib/payslips/intake/draft';
import type { PreparedUpload } from '@/lib/payslips/intake/prepare';
import {
  applyFieldEdit,
  classifyCode,
  findPrevious,
  recomputeChecks, unreadableFields,
  resolveDuplicate,
  resolveEmployer,
  type DuplicateChoice,
} from '@/lib/payslips/intake/review';
import { validateManualForm } from '@/lib/payslips/manualEntry';
import { MONTH_NAMES, periodLabel } from '@/lib/payslips/payslipNarrative';
import { MAX_PAYSLIP_FILE_BYTES, type PayslipDraft } from '@/lib/services/payslipService';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import type { Payslip, PayslipCategoryId, PayslipSettings } from '@/types/payslip';
import { EMPTY_MANUAL_VALUES, ManualPayslipFields, hasUnreadableManualValue, toManualForm, type ManualValues } from './ManualPayslipFields';
import { PayslipFieldsPanel } from './PayslipFieldsPanel';
import type { TypedFigure } from '@/lib/utils/numberInput';
import { PdfPagePreview } from './PdfPagePreview';
import { SettlementYearChoice, type SettlementChoice } from './SettlementYearChoice';
import { proposeSettlementYear } from '@/lib/payslips/tax/settlement';
import { useApplyPayslipIncome, usePayslipIncomePlan } from '@/lib/hooks/usePayslipIncome';
import { incomeWriteOf, type PayslipIncomeSource, freedRowFor, type FreedIncomeRow } from '@/lib/utils/payslipIncome';
import { describeIncomeFailure, PayslipCashflowBox } from './PayslipCashflowBox';

export type ReviewInput = PreparedUpload | { mode: 'blank'; fileName?: undefined; bytes?: undefined; hash?: undefined; reason?: undefined; period?: undefined };

interface PayslipReviewDialogProps {
  open: boolean;
  prepared: ReviewInput;
  position?: { index: number; total: number };
  uid: string;
  accountId: string;
  settings: PayslipSettings | null | undefined;
  saved: readonly Payslip[];
  isDemo: boolean;
  onSaved(): void;
  onSkip?(): void;
  onCancel(): void;
  /** The closing animation is over: the parent may unmount the window. */
  onExitComplete?(): void;
}

const DUPLICATE_LABEL: Record<DuplicateChoice, string> = {
  replace: 'Sostituisci',
  supplementary: 'Aggiungi come cedolino aggiuntivo',
};

export function PayslipReviewDialog({ open, prepared, position, uid, accountId, settings, saved, isDemo, onSaved, onSkip, onCancel, onExitComplete }: PayslipReviewDialogProps) {
  const wide = useMediaQuery('(min-width: 1024px)');
  const manual = prepared.mode !== 'parsed';
  const bytes = prepared.bytes;
  const ctx = useMemo(() => ({ accountId, settings, saved }), [accountId, settings, saved]);

  const parsed = useMemo(() => (prepared.mode === 'parsed' ? buildParsedDraft(prepared, ctx) : null), [prepared, ctx]);
  const [draft, setDraft] = useState<PayslipDraft | null>(parsed?.draft ?? null);
  const [classified, setClassified] = useState<Record<string, PayslipCategoryId>>({});
  const [values, setValues] = useState<ManualValues>(() => ({ ...EMPTY_MANUAL_VALUES, employerName: settings?.employers?.[0]?.name ?? '' }));
  const [typed, setTyped] = useState<Record<string, TypedFigure | undefined>>({});
  const [choice, setChoice] = useState<DuplicateChoice | null>(null);
  // § 20.4 R1: the proposed year of the row C starts chosen; only a confirmed «Del {N}» is written.
  const [settlementChoice, setSettlementChoice] = useState<SettlementChoice>('previous');
  const [selected, setSelected] = useState<string | null>(null);
  const [pane, setPane] = useState<'campi' | 'pdf'>('campi');
  const [phase, setPhase] = useState<'idle' | 'saving'>('idle');
  const [error, setError] = useState<string | null>(null);
  // DB3 (§ 21.6 C-R4): the income row in Cashflow, ticked from the start (D-BP71). Once the payslip is saved and the income
  // write fails, `savedId` holds the payslip: «Riprova» writes the income alone, the payslip is not saved twice.
  const [incomeChecked, setIncomeChecked] = useState(true);
  const [incomeChosen, setIncomeChosen] = useState<string | null>(null);
  const [incomeError, setIncomeError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  // The row the delete of a replaced payslip unlinked: after it, that payslip is gone from `saved` and cannot name it.
  const [freedRow, setFreedRow] = useState<FreedIncomeRow>();
  const incomeMutation = useApplyPayslipIncome(uid);

  const saveMutation = useSavePayslip(uid);
  const deleteMutation = useDeletePayslip(uid);
  const settingsMutation = useUpdatePayslipSettings(uid);

  const employer = useMemo(
    () => (parsed ? resolveEmployer(parsed.employer, settings) : resolveEmployer({ name: values.employerName.trim() || 'Datore' }, settings)),
    [parsed, settings, values.employerName],
  );
  const manualForm = useMemo(() => toManualForm(values), [values]);
  const manualErrors = useMemo(() => (manual ? validateManualForm(manualForm) : []), [manual, manualForm]);
  const manualDraft = useMemo(() => {
    if (!manual || manualErrors.length > 0 || values.employerName.trim() === '') return null;
    return buildManualDraft(manualForm as Parameters<typeof buildManualDraft>[0], employer, ctx);
  }, [manual, manualErrors, manualForm, employer, ctx, values.employerName]);

  const current: PayslipDraft | null = manual ? manualDraft : draft;
  const previous = current ? findPrevious(saved, employer.id, current.period) : undefined;
  const checks = useMemo(() => (current ? recomputeChecks(current, previous, manual) : []), [current, previous, manual]);
  const samePeriod = current ? saved.filter((p) => p.employerId === employer.id && p.period === current.period) : [];
  const dup = resolveDuplicate(samePeriod, choice);
  const replacedPayslip = samePeriod.find((p) => p.id === dup.replaceId);
  const replacedExpenseId = replacedPayslip?.linkedExpenseId ?? freedRowFor(freedRow, employer.id, current?.period);
  const settlementProposal = current ? proposeSettlementYear({ period: current.period, fiscal: current.fiscal, employerId: employer.id }, saved) : null;
  const incomeSource = useMemo<PayslipIncomeSource | null>(
    () => (current ? { id: savedId ?? undefined, employerId: employer.id, period: current.period, sequence: dup.sequence, valueDate: current.valueDate, replacedExpenseId, totals: current.totals } : null),
    [current, employer.id, dup.sequence, savedId, replacedExpenseId],
  );
  const income = usePayslipIncomePlan(accountId, settings, incomeSource, dup.replaceId ? [dup.replaceId] : []);
  const incomeWrite = incomeWriteOf(income.match, incomeChosen);
  const writesIncome = incomeChecked && !isDemo && incomeWrite !== null;
  const incomeUndecided = incomeChecked && !isDemo && income.match.kind === 'choose' && incomeWrite === null;
  const hasError = checks.some((c) => !c.ok && c.severity === 'error');
  // A figure that cannot be read stays where it was written and stops the save (D-VI5).
  const unread = manual ? hasUnreadableManualValue(values) : draft !== null && unreadableFields(draft, typed).length > 0;
  const tooBig = bytes !== undefined && bytes.byteLength > MAX_PAYSLIP_FILE_BYTES;

  const periodName = current ? periodLabel(current.period) : null;
  const title = periodName ? `Revisione del cedolino di ${periodName}` : manual && prepared.mode === 'blank' ? 'Nuovo cedolino a mano' : 'Revisione del cedolino';
  const eyebrow = position && position.total > 1 ? `Cedolino · ${position.index + 1} di ${position.total}` : 'Cedolino';

  const reading = error
    ? { narrative: [{ text: error }], tone: 'negative' as const }
    : prepared.mode === 'manual'
      ? `${prepared.reason} Inserisci i dati a mano, guardando il PDF.`
      : prepared.mode === 'blank'
        ? 'Inserisci i dati del cedolino: le voci sono facoltative.'
        : `Letto sul tuo dispositivo con il modello ${prepared.templateLabel}. Controlla i campi e correggi quelli sbagliati.`;

  const blocked =
    isDemo || unread || phase === 'saving' || savedId !== null || income.loading || incomeUndecided || current === null || dup.needsChoice || (!manual && draft !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.period));
  const saveLabel = phase === 'saving' ? 'Salvo…' : hasError ? 'Salva comunque' : 'Salva';

  const onEdit = (path: string, value: number | string) => setDraft((d) => (d ? (applyFieldEdit(d, path, value) as PayslipDraft) : d));
  const onClassify = (code: string, category: PayslipCategoryId) => {
    setClassified((c) => ({ ...c, [code]: category }));
    setDraft((d) => (d ? (classifyCode(d, code, category, PAYSLIP_CATEGORIES[category].oneOff) as PayslipDraft) : d));
  };

  const writeIncome = async (payslipId: string, unlinkedExpenseId?: string) => {
    if (!incomeSource || !income.link || !incomeWrite) return;
    await incomeMutation.mutateAsync({
      ownerId: accountId,
      payslip: { ...incomeSource, id: payslipId },
      link: income.link,
      write: incomeWrite,
      unlinkedExpenseId,
      categoryName: income.categoryName,
      subCategoryName: income.subCategoryName,
    });
  };

  // C-R4: the payslip first, then the income. A failed income write leaves the payslip saved and says so, with «Riprova».
  const afterPayslipSaved = async (payslipId: string, label: string, unlinkedExpenseId?: string) => {
    if (!writesIncome) {
      toast.success(`Cedolino di ${label} salvato`);
      onSaved();
      return;
    }
    try {
      await writeIncome(payslipId, unlinkedExpenseId);
      toast.success(`Cedolino di ${label} salvato, entrata aggiornata in Cashflow`);
      onSaved();
    } catch (e) {
      console.error('Error writing the payslip income:', e);
      setSavedId(payslipId);
      setIncomeError(`Il cedolino è salvato, ma l’entrata in Cashflow no. ${describeIncomeFailure(e)}`);
      setPhase('idle');
    }
  };

  const retryIncome = async () => {
    // After a refusal the month may hold more than one row: nothing is written until one is picked.
    if (!savedId || !incomeWrite || income.loading) return;
    setIncomeError(null);
    await guarded(async () => {
      await writeIncome(savedId);
      toast.success('Entrata aggiornata in Cashflow');
      onSaved();
    }, (e) => {
      console.error('Error writing the payslip income:', e);
      setIncomeError(`Il cedolino è salvato, ma l’entrata in Cashflow no. ${describeIncomeFailure(e)}`);
    });
  };

  const handleSave = async () => {
    if (!current) return;
    setPhase('saving');
    setError(null);
    await guarded(async () => {
      const settlementYear = settlementProposal !== null && settlementChoice === 'previous' ? settlementProposal : undefined;
      const toSave: PayslipDraft = { ...current, sequence: dup.sequence, settlementYear };
      const unlinkedExpenseId = replacedPayslip ? await deleteMutation.mutateAsync(replacedPayslip) : undefined;
      if (unlinkedExpenseId) setFreedRow({ expenseId: unlinkedExpenseId, employerId: employer.id, period: current.period });
      const upload = bytes && prepared.hash && !tooBig ? { bytes, hash: prepared.hash } : undefined;
      const payslipId = await saveMutation.mutateAsync({
        draft: toSave,
        upload,
        employer: employer.isNew
          ? { id: employer.id, name: employer.name, taxCode: employer.taxCode, templateId: prepared.mode === 'parsed' ? prepared.parser.split('@')[0] : undefined }
          : undefined,
      });
      const codes = Object.entries(classified);
      if (codes.length > 0) {
        const existing = settings?.codeMappings ?? {};
        await settingsMutation.mutateAsync({
          codeMappings: {
            ...existing,
            [employer.id]: {
              ...(existing[employer.id] ?? {}),
              ...Object.fromEntries(codes.map(([code, category]) => [code, { category, oneOff: PAYSLIP_CATEGORIES[category].oneOff }])),
            },
          },
        });
      }
      const [, m] = toSave.period.split('-');
      await afterPayslipSaved(payslipId, `${MONTH_NAMES[Number(m) - 1]} ${toSave.period.slice(0, 4)}`, unlinkedExpenseId);
    }, (e) => {
      console.error('Error saving payslip:', e);
      setError(describeWriteError(e));
      setPhase('idle');
    });
  };

  const showPdf = bytes !== undefined;
  const fieldsPane = (
    <div className={showPdf && !wide && pane === 'pdf' ? 'hidden' : 'block'}>
      {samePeriod.length > 0 && current && (
        <section aria-label="Cedolino già presente" className="mb-4 rounded-lg border border-warning-border bg-warning p-3 text-[13px] text-warning-foreground" data-testid="duplicate-choice">
          <p className="font-medium">Per questo datore c’è già un cedolino di {periodLabel(current.period)}.</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Che cosa fare">
            {(['replace', 'supplementary'] as const).map((c) => (
              <Chip key={c} label={DUPLICATE_LABEL[c]} active={choice === c} onClick={() => setChoice(c)} className="min-h-9 max-md:min-h-11" />
            ))}
          </div>
        </section>
      )}
      {incomeSource && (
        <PayslipCashflowBox
          mode="review"
          plan={income}
          source={incomeSource}
          checked={incomeChecked}
          onCheckedChange={setIncomeChecked}
          chosenId={incomeChosen}
          onChoose={setIncomeChosen}
          disabled={isDemo || phase === 'saving' || savedId !== null}
          error={incomeError}
          onRetry={savedId ? retryIncome : undefined}
          retrying={incomeMutation.isPending}
        />
      )}
      {settlementProposal !== null && current && (
        <SettlementYearChoice year={settlementProposal} settlement={current.fiscal.C?.netTax ?? 0} value={settlementChoice} onChange={setSettlementChoice} />
      )}
      {tooBig && <p className="mb-3 rounded-lg bg-muted p-3 text-[12px]">Il PDF supera i 900 KB: salvo il cedolino senza il PDF.</p>}
      {manual ? (
        <>
          <ManualPayslipFields values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
          {manualErrors.length > 0 && <p className="mt-2 text-[12px] text-muted-foreground">{manualErrors[0]}</p>}
          {current && (
            <div className="mt-4">
              <PayslipFieldsPanel draft={current} checks={checks} editable={false} compact onEdit={onEdit} onClassify={onClassify} />
            </div>
          )}
        </>
      ) : (
        draft && (
          <PayslipFieldsPanel
            draft={draft}
            checks={checks}
            issues={prepared.mode === 'parsed' ? prepared.issues : []}
            editable
            typed={typed}
            onTyped={(path, entry) => setTyped((t) => ({ ...t, [path]: entry }))}
            onEdit={onEdit}
            onSelect={setSelected}
            onClassify={onClassify}
          />
        )
      )}
    </div>
  );

  const pdfPane = showPdf ? (
    // Sticky: a long field list scrolls under the focus, the page must stay where the reader is looking.
    <div className={!wide && pane !== 'pdf' ? 'hidden' : 'sticky top-0 self-start'}>
      <PdfPagePreview bytes={bytes} source={selected && draft ? draft.fieldSources[selected] : undefined} width={wide ? 500 : 340} />
    </div>
  ) : null;

  return (
    <ResponsiveModal
      open={open}
      onClose={savedId ? onSaved : onCancel}
      onExitComplete={onExitComplete}
      eyebrow={eyebrow}
      title={title}
      reading={reading}
      dialogClassName={showPdf ? 'sm:max-w-[1180px]' : 'sm:max-w-[620px]'}
      footer={
        <>
          {onSkip && (
            <Button type="button" variant="outline" onClick={onSkip} disabled={phase === 'saving'}>
              Salta questo file
            </Button>
          )}
          <Button type="button" variant="outline" onClick={savedId ? onSaved : onCancel} disabled={phase === 'saving'}>
            {savedId ? 'Chiudi' : 'Annulla'}
          </Button>
          <Button type="button" onClick={handleSave} disabled={blocked}>
            {saveLabel}
          </Button>
        </>
      }
      footerNote={isDemo ? 'Nella demo non si salva.' : unread ? 'Correggi le cifre che non si leggono.' : undefined}
    >
      {showPdf && !wide && (
        <div className="mb-3 flex justify-center">
          <SegmentedPill size="sm"
            options={[
              { value: 'campi', label: 'Campi' },
              { value: 'pdf', label: 'PDF' },
            ]}
            value={pane}
            onChange={setPane}
            layoutId="payslip-review-pane"
            ariaLabel="Che cosa vedere"
            semantics="radio"
          />
        </div>
      )}
      <div className={showPdf && wide ? 'grid grid-cols-[500px_minmax(0,1fr)] gap-6' : ''}>
        {pdfPane}
        {fieldsPane}
      </div>
    </ResponsiveModal>
  );
}
