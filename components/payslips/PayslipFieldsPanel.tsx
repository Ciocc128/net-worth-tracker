'use client';

/**
 * The right half of the review window (D-BP20): the quadrature as chips Q1…Q9 on top, what the reader could not read, the
 * fields by section — each editable, a corrected one saying «corretto a mano · letto X» — and a category choice for every
 * code nobody classified yet. The same panel reads a saved payslip (`editable` off) and edits it («Modifica»).
 */
import { cn } from '@/lib/utils';
import { DateField } from '@/components/ui/date-field';
import { Label } from '@/components/ui/label';
import { TypedNumberField } from '@/components/ui/typed-number-field';
import type { TypedFigure } from '@/lib/utils/numberInput';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import {
  REVIEW_SECTIONS,
  fieldRule,
  fieldState,
  formatAmountInput,
  unclassifiedCodes,
  visibleFields,
  type ReviewField,
} from '@/lib/payslips/intake/review';
import { getPath } from '@/lib/payslips/intake/review';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import type { ParseIssue } from '@/lib/payslips/templates';
import type { CheckResult, PayslipCategoryId, PayslipData, Payslip } from '@/types/payslip';

type DraftLike = PayslipData & { manualEdits?: Payslip['manualEdits'] };

interface PayslipFieldsPanelProps {
  draft: DraftLike;
  checks: readonly CheckResult[];
  issues?: readonly ParseIssue[];
  editable: boolean;
  /** Only the quadrature (the manual entry has its own fields). */
  compact?: boolean;
  onEdit(path: string, value: number | string): void;
  /** The texts written over the amounts, kept by the dialog that saves (`unreadableFields`). */
  typed?: Record<string, TypedFigure | undefined>;
  onTyped?(path: string, typed: TypedFigure | undefined): void;
  /** The field the reader is on, for the PDF's box. */
  onSelect?(path: string | null): void;
  onClassify(code: string, category: PayslipCategoryId): void;
}

const CATEGORY_OPTIONS = (Object.entries(PAYSLIP_CATEGORIES) as [PayslipCategoryId, { label: string }][])
  .filter(([id]) => id !== 'unclassified')
  .map(([id, def]) => ({ id, label: def.label }));

function displayValue(field: ReviewField, value: number | string | undefined): string {
  if (value === undefined) return '';
  return field.kind === 'amount' && typeof value === 'number' ? formatAmountInput(value) : String(value);
}

interface FieldRowProps {
  field: ReviewField;
  draft: DraftLike;
  editable: boolean;
  typed: TypedFigure | undefined;
  onTyped(path: string, typed: TypedFigure | undefined): void;
  onEdit(path: string, v: number | string): void;
  onSelect?(path: string | null): void;
}

function FieldRow({ field, draft, editable, typed, onTyped, onEdit, onSelect }: FieldRowProps) {
  const value = getPath(draft, field.path);
  const state = fieldState(draft, field.path);
  const figure = typeof value === 'number' ? value : undefined;
  const id = `pf-${field.path.replace(/\./g, '-')}`;
  const rule = fieldRule(field.kind);
  const box = cn('h-9 text-right tabular-nums max-md:h-11', state.corrected && 'border-foreground');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-x-3 gap-y-0.5 border-b border-border py-1.5 text-[13px] last:border-b-0" data-field={field.path}>
      <Label htmlFor={id} className="min-w-0 font-normal">
        {field.label}
        {state.corrected && (
          <span className="block text-[11px] text-muted-foreground" data-testid={`corrected-${field.path}`}>
            corretto a mano · letto {state.extracted === null ? '—' : displayValue(field, state.extracted)}
          </span>
        )}
      </Label>
      {editable && field.kind === 'period' ? (
        // U9: the period is a month field («07/2026» with a mouse, the native month wheel on touch), never a typed AAAA-MM.
        <DateField
          id={id}
          mode="month"
          value={typeof value === 'string' ? value : ''}
          onChange={(iso) => iso && onEdit(field.path, iso)}
          onBlur={() => onSelect?.(null)}
          className={box}
          containerClassName="w-full"
        />
      ) : editable ? (
        <div className="min-w-0" onFocus={() => onSelect?.(field.path)}>
          <TypedNumberField
            id={id}
            rule={rule}
            figure={figure}
            typed={typed}
            onTyped={(entry, next) => {
              onTyped(field.path, entry);
              if (entry.draft.reading.status === 'value' && next !== undefined && next !== figure) onEdit(field.path, next);
            }}
            emptyFigure={figure}
            limitError={typed?.draft.reading.status === 'empty' ? 'Scrivi l’importo.' : null}
            className={box}
            messageClassName="mt-1 text-[11px] leading-[1.4]"
            onBlur={() => onSelect?.(null)}
          />
        </div>
      ) : (
        <button
          type="button"
          id={id}
          className="h-9 rounded-md border border-border px-3 text-right tabular-nums"
          onFocus={() => onSelect?.(field.path)}
          onBlur={() => onSelect?.(null)}
        >
          {field.kind === 'period' && typeof value === 'string' && value ? periodLabel(value) : displayValue(field, value) || '—'}
        </button>
      )}
    </div>
  );
}

function CheckChip({ check: c }: { check: CheckResult }) {
  return (
    <li
      data-check={c.id}
      data-ok={c.ok}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px]',
        c.ok ? 'border-border' : c.severity === 'error' ? 'border-destructive text-destructive' : 'border-warning-border bg-warning text-warning-foreground',
      )}
    >
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', c.ok ? 'bg-positive' : c.severity === 'error' ? 'bg-destructive' : 'bg-warning-foreground')} />
      {c.id}
      <span className="sr-only">{c.ok ? ' torna' : ' non torna'}</span>
    </li>
  );
}

export function PayslipFieldsPanel({ draft, checks, issues = [], editable, compact = false, typed, onTyped, onEdit, onSelect, onClassify }: PayslipFieldsPanelProps) {
  const fields = visibleFields(draft);
  const toClassify = unclassifiedCodes(draft);
  const failed = checks.filter((c) => !c.ok);
  const unreadable = issues.filter((i) => i.severity === 'error' || i.severity === 'warning');
  const okCount = checks.filter((c) => c.ok).length;

  return (
    <div className="min-w-0">
      <section aria-label="Quadrature">
        <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px] font-semibold">
          <span>Quadrature</span>
          <span className="text-[12px] font-normal text-muted-foreground">
            {failed.length === 0 ? `${checks.length} controlli su ${checks.length} tornano` : `${failed.length} su ${checks.length} non tornano`}
          </span>
        </div>
        {failed.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {failed.map((c) => (
              <CheckChip key={c.id} check={c} />
            ))}
          </ul>
        )}
        {failed.length > 0 && (
          <ul className="mt-2 space-y-1 text-[12px]" role="list">
            {failed.map((c) => (
              <li key={c.id} className={c.severity === 'error' ? 'text-destructive' : 'text-warning-foreground'}>
                <span className="font-medium">{c.id}</span> · {c.message}
              </li>
            ))}
          </ul>
        )}
        {okCount > 0 && (
          // The ones that hold are one line with the detail on request (U9): chips only for what does not hold.
          <details className="mt-1.5 text-[12px] text-muted-foreground">
            <summary className="inline-flex min-h-8 cursor-pointer items-center max-md:min-h-11">
              {failed.length === 0 ? 'Quali controlli' : `Gli altri ${okCount} tornano`}
            </summary>
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {checks
                .filter((c) => c.ok)
                .map((c) => (
                  <CheckChip key={c.id} check={c} />
                ))}
            </ul>
          </details>
        )}
        {unreadable.length > 0 && (
          <ul className="mt-2 space-y-1 text-[12px] text-warning-foreground">
            {unreadable.map((i, k) => (
              <li key={`${i.field ?? 'x'}-${k}`}>{i.message}</li>
            ))}
          </ul>
        )}
      </section>

      {!compact && REVIEW_SECTIONS.map((section) => {
        const inSection = fields.filter((f) => f.section === section.id);
        if (inSection.length === 0) return null;
        return (
          <section key={section.id} aria-label={section.label} className="mt-4">
            <h4 className="mb-0.5 text-[13px] font-semibold">{section.label}</h4>
            {section.id === 'fiscale' && (
              <p className="mb-1 text-[12px] text-muted-foreground">
                Il cedolino stampa l’ulteriore detrazione fra le competenze: nell’Esploso è fra le detrazioni e abbassa l’IRPEF.
              </p>
            )}
            {section.id.endsWith('C') && (
              <p className="mb-1 text-[12px] text-muted-foreground">C = conguaglio: si somma alla riga A.</p>
            )}
            {inSection.map((f) => (
              <FieldRow key={f.path} field={f} draft={draft} editable={editable} typed={typed?.[f.path]} onTyped={(path, entry) => onTyped?.(path, entry)} onEdit={onEdit} onSelect={onSelect} />
            ))}
          </section>
        );
      })}

      {!compact && toClassify.length > 0 && (
        <section aria-label="Voci da classificare" className="mt-4" data-testid="classify">
          <h4 className="mb-0.5 text-[13px] font-semibold">Voci da classificare</h4>
          <p className="mb-1 text-[12px] text-muted-foreground">La scelta vale anche per i prossimi cedolini con lo stesso codice.</p>
          {toClassify.map(({ code, description }) => (
            <div key={code} className="grid grid-cols-[minmax(0,1fr)_11rem] items-center gap-x-3 border-b border-border py-1.5 text-[13px] last:border-b-0">
              <span className="min-w-0 truncate">
                <span className="font-medium">{code}</span> · {description}
              </span>
              <Select onValueChange={(v) => onClassify(code, v as PayslipCategoryId)}>
                <SelectTrigger aria-label={`Categoria della voce ${code}`} className="h-9 w-full max-md:h-11">
                  <SelectValue placeholder="Scegli…" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </section>
      )}

      {!compact && (
      <section aria-label="Voci" className="mt-4">
        <h4 className="mb-0.5 text-[13px] font-semibold">Voci ({draft.lines.length})</h4>
        <ul className="text-[12px] text-muted-foreground">
          {draft.lines.map((l, i) => (
            <li key={`${l.code}-${i}`} className="flex justify-between gap-3 border-b border-border py-1 last:border-b-0">
              <span className="min-w-0 truncate">
                {l.code} · {l.description}
                {l.category !== 'unclassified' && <span> · {PAYSLIP_CATEGORIES[l.category].label}</span>}
              </span>
              <span className="whitespace-nowrap tabular-nums">{l.amount === undefined ? (l.quantity !== undefined ? `${l.quantity} × ${l.unitAmount ?? ''}` : '') : formatAmountInput(l.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
      )}
    </div>
  );
}
