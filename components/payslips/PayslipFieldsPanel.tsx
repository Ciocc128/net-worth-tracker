'use client';

/**
 * The right half of the review window (D-BP20): the quadrature as chips Q1…Q9 on top, what the reader could not read, the
 * fields by section — each editable, a corrected one saying «corretto a mano · letto X» — and a category choice for every
 * code nobody classified yet. The same panel reads a saved payslip (`editable` off) and edits it («Modifica»).
 */
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import {
  REVIEW_SECTIONS,
  fieldState,
  formatAmountInput,
  parseAmountInput,
  unclassifiedCodes,
  visibleFields,
  type ReviewField,
} from '@/lib/payslips/intake/review';
import { getPath } from '@/lib/payslips/intake/review';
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

function FieldRow({ field, draft, editable, onEdit, onSelect }: { field: ReviewField; draft: DraftLike; editable: boolean; onEdit(path: string, v: number | string): void; onSelect?(path: string | null): void }) {
  const value = getPath(draft, field.path);
  const state = fieldState(draft, field.path);
  const [text, setText] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const shown = text ?? displayValue(field, value);
  const id = `pf-${field.path.replace(/\./g, '-')}`;

  const commit = (raw: string) => {
    if (field.kind === 'period') {
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) {
        setInvalid(false);
        onEdit(field.path, raw);
      } else setInvalid(true);
      return;
    }
    const n = parseAmountInput(raw, field.kind);
    if (n === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onEdit(field.path, n);
  };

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
      {editable ? (
        <Input
          id={id}
          inputMode={field.kind === 'period' ? 'numeric' : 'decimal'}
          value={shown}
          aria-invalid={invalid || undefined}
          placeholder={field.kind === 'period' ? 'AAAA-MM' : undefined}
          className={cn('h-9 text-right tabular-nums max-md:h-11', state.corrected && 'border-foreground')}
          onFocus={() => onSelect?.(field.path)}
          onChange={(e) => {
            setText(e.target.value);
            setInvalid(false);
          }}
          onBlur={(e) => {
            commit(e.target.value);
            setText(null);
            onSelect?.(null);
          }}
        />
      ) : (
        <button
          type="button"
          id={id}
          className="h-9 rounded-md border border-border px-3 text-right tabular-nums"
          onFocus={() => onSelect?.(field.path)}
          onBlur={() => onSelect?.(null)}
        >
          {shown || '—'}
        </button>
      )}
    </div>
  );
}

export function PayslipFieldsPanel({ draft, checks, issues = [], editable, compact = false, onEdit, onSelect, onClassify }: PayslipFieldsPanelProps) {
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
            {failed.length === 0 ? `${okCount} su ${checks.length} tornano` : `${failed.length} su ${checks.length} non tornano`}
          </span>
        </div>
        <ul className="flex flex-wrap gap-1.5">
          {checks.map((c) => (
            <li
              key={c.id}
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
          ))}
        </ul>
        {failed.length > 0 && (
          <ul className="mt-2 space-y-1 text-[12px]" role="list">
            {failed.map((c) => (
              <li key={c.id} className={c.severity === 'error' ? 'text-destructive' : 'text-warning-foreground'}>
                <span className="font-medium">{c.id}</span> · {c.message}
              </li>
            ))}
          </ul>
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
            {inSection.map((f) => (
              <FieldRow key={f.path} field={f} draft={draft} editable={editable} onEdit={onEdit} onSelect={onSelect} />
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
