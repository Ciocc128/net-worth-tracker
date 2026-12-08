'use client';

/**
 * «Rielabora» (doc/buste-paga/README.md § 13 BP8): the new reading against the saved payslip, field by field. Each
 * difference has a switch-off checkbox; a field the person corrected by hand starts OFF and says so.
 */
import { Checkbox } from '@/components/ui/checkbox';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import { formatAmountInput } from '@/lib/payslips/intake/review';
import type { ReprocessDiff } from '@/lib/payslips/intake/reprocess';
import type { PayslipLine } from '@/types/payslip';

const show = (v: number | string | boolean | undefined) => (v === undefined ? '—' : typeof v === 'number' ? formatAmountInput(v) : String(v));

const lineText = (l: PayslipLine | undefined) =>
  l === undefined
    ? '—'
    : `${l.amount === undefined ? '' : formatAmountInput(l.amount)}${l.category !== 'unclassified' ? ` · ${PAYSLIP_CATEGORIES[l.category].label}` : ' · da classificare'}`.replace(/^ · /, '');

interface Props {
  diffs: readonly ReprocessDiff[];
  accepted: Record<string, boolean>;
  onToggle(path: string, value: boolean): void;
  fromTag: string;
  toTag: string;
}

export function PayslipReprocessPanel({ diffs, accepted, onToggle, fromTag, toTag }: Props) {
  if (diffs.length === 0) {
    return (
      <p className="text-[13px]" data-testid="reprocess-empty">
        Il nuovo modello legge questo cedolino come il vecchio: nessuna differenza. Confermando, il cedolino passa da {fromTag} a {toTag}.
      </p>
    );
  }
  const fields = diffs.filter((d) => d.kind === 'field');
  const lines = diffs.filter((d) => d.kind === 'line');
  const row = (d: ReprocessDiff) => {
    const id = `rp-${d.path.replace(/[^a-z0-9]/gi, '-')}`;
    const detail =
      d.kind === 'field'
        ? `${show(d.saved)} → ${show(d.fresh)}`
        : d.change === 'added'
          ? `nuova · ${lineText(d.fresh)}`
          : d.change === 'removed'
            ? `non c’è più · era ${lineText(d.saved)}`
            : `${lineText(d.saved)} → ${lineText(d.fresh)}`;
    return (
      <li key={d.path} data-diff={d.path} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 border-b border-border py-2 text-[13px] last:border-b-0">
        <Checkbox id={id} checked={accepted[d.path] === true} onCheckedChange={(v) => onToggle(d.path, v === true)} aria-label={`Applica la nuova lettura di ${d.label}`} className="mt-0.5" />
        <label htmlFor={id} className="min-w-0">
          <span className="block">{d.label}</span>
          <span className="block tabular-nums text-[12px] text-muted-foreground">{detail}</span>
          {d.manual && (
            <span className="block text-[11px] text-muted-foreground" data-testid={`reprocess-manual-${d.path}`}>
              corretto a mano: resta com’è se non lo confermi
            </span>
          )}
        </label>
      </li>
    );
  };
  return (
    <div data-testid="reprocess">
      <p className="mb-2 text-[13px]">
        Il modello è passato da {fromTag} a {toTag}. {diffs.length === 1 ? 'Una differenza' : `${diffs.length} differenze`}: togli la spunta a quelle che vuoi lasciare come sono.
      </p>
      {fields.length > 0 && (
        <section aria-label="Campi">
          <h4 className="mb-0.5 text-[13px] font-semibold">Campi</h4>
          <ul>{fields.map(row)}</ul>
        </section>
      )}
      {lines.length > 0 && (
        <section aria-label="Voci" className="mt-4">
          <h4 className="mb-0.5 text-[13px] font-semibold">Voci</h4>
          <ul>{lines.map(row)}</ul>
        </section>
      )}
    </div>
  );
}
