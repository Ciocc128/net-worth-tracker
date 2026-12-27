'use client';

/**
 * «Scaglioni IRPEF» — the rule of law the FIRE page reads for the state pensions' net (doc/fire-ipotesi/README.md § 15,
 * RP8, D-T6). The brackets ARE the law's file of the tax year, the one Buste paga reads (R3, D-BU3, doc/buste-paga/
 * README.md § 17): by default the tile shows them read-only with their source, and «Simula una riforma» makes them
 * editable — a correction that stops following the law until «Torna alla legge». Saved by the page's ONE «Salva» (The
 * Declaration-Tile Rule: no second button). The draft is the page's (`taxBrackets`, `taxBracketsOverride`).
 */
import { Plus, Trash2 } from 'lucide-react';
import { BRACKET_LIMIT, BRACKET_RATE, createLocalId, createTaxBracketDraft, describeScaglioni, type CoastFireTaxBracketDraft } from '@/lib/utils/coastFireView';
import { Button } from '@/components/ui/button';
import { NumberField } from '@/components/ui/number-field';
import { draftProblem, type NumberDraft } from '@/lib/utils/numberInput';
import { BRACKET_RATE_LIMITS } from '@/lib/utils/settingsFigures';
import { Label } from '@/components/ui/label';
import { Tile } from '@/components/ui/tile';
import { TileMethodNote } from '@/components/ui/tile-method-note';
import { getItalyYear } from '@/lib/utils/dateHelpers';
import { resolveTaxYear } from '@/lib/payslips/tax/params';
import { linkableSources } from '@/lib/payslips/tax/sourceLinks';
import { wholeEuro as formatEuro } from '@/lib/payslips/payslipNarrative';
import { cn } from '@/lib/utils';

const CONTROL_CLASS =
  'mt-1 h-11 desktop:h-9 font-mono tabular-nums transition-[border-color,background-color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none';

interface TaxBracketsTileProps {
  brackets: CoastFireTaxBracketDraft[];
  /** The reader simulates a reform: the list below is theirs. Off = the law, read-only. */
  override: boolean;
  onChange: (brackets: CoastFireTaxBracketDraft[]) => void;
  /** «Simula una riforma» (true, starts from the law) · «Torna alla legge» (false). */
  onOverrideChange: (override: boolean) => void;
  /** «Salva» was refused: every field says what it cannot read. */
  refused?: boolean;
  disabled?: boolean;
  className?: string;
}

export function TaxBracketsTile({ brackets, override, onChange, onOverrideChange, disabled = false, refused, className }: TaxBracketsTileProps) {
  const { params } = resolveTaxYear(getItalyYear());
  const lawLink = linkableSources(params.sources).find((link) => link.path === 'irpefBrackets');
  const update = (id: string, field: keyof Omit<CoastFireTaxBracketDraft, 'id'>, value: NumberDraft) =>
    onChange(brackets.map((bracket) => (bracket.id === id ? { ...bracket, [field]: value } : bracket)));
  // The last bracket is the unlimited one: removing it would leave the top income untaxed.
  const remove = (id: string) => (brackets.length > 1 ? onChange(brackets.filter((bracket) => bracket.id !== id)) : undefined);
  const add = () => onChange([...brackets, createTaxBracketDraft({ id: createLocalId('coast-tax'), upTo: null, rate: 43 })]);

  const reading = describeScaglioni(override ? brackets.length : params.irpefBrackets.length, { override, year: params.year });

  if (!override) {
    return (
      <Tile eyebrow="Scaglioni IRPEF" aside="sul lordo annuo reale" reading={reading} ariaLabel="Scaglioni IRPEF" className={className}>
        <ul className="mt-2.5 flex flex-col divide-y divide-border" data-testid="irpef-law-brackets">
          {params.irpefBrackets.map((bracket, index) => (
            <li key={bracket.upTo ?? 'top'} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
              <span className="text-muted-foreground">
                {bracket.upTo === null ? `Oltre ${formatEuro(params.irpefBrackets[index - 1]?.upTo ?? 0)}` : `Fino a ${formatEuro(bracket.upTo)}`}
              </span>
              <span className="font-mono tabular-nums">{bracket.rate.toLocaleString('it-IT', { useGrouping: 'always' })}%</span>
            </li>
          ))}
        </ul>
        <TileMethodNote
          summary={
            lawLink ? (
              <>
                Fonte: <a href={lawLink.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{lawLink.law}</a>.
              </>
            ) : undefined
          }
          actionLabel="Fonti e calcolo"
          subject="Scaglioni IRPEF"
        >
          <span>Sono i numeri dell&apos;anno fiscale {params.year} che usano anche le Buste paga: una legge, una casa. Per le pensioni di Stato il FIRE ci calcola il netto dal lordo annuo reale.</span>
          <span>Per vedere cosa cambierebbe con una riforma, simulala: la tua correzione resta finché non torni alla legge.</span>
        </TileMethodNote>
        <div className="flex items-center gap-3 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={() => onOverrideChange(true)} disabled={disabled} className="h-11 desktop:h-9">
            Simula una riforma
          </Button>
        </div>
      </Tile>
    );
  }

  return (
    <Tile eyebrow="Scaglioni IRPEF" aside="sul lordo annuo reale" reading={reading} ariaLabel="Scaglioni IRPEF" className={className}>
      <div className="mt-2.5 flex flex-col divide-y divide-border">
        {brackets.map((bracket, index) => {
          const isLast = index === brackets.length - 1;
          return (
            <div key={bracket.id} className="grid grid-cols-[minmax(0,1fr)_96px_44px] items-start gap-3 py-2.5 desktop:grid-cols-[minmax(0,1fr)_110px_36px]">
              <div>
                <Label htmlFor={`coast-tax-limit-${bracket.id}`} className="text-[11px] text-muted-foreground">
                  Fino a (€ annui)
                </Label>
                <NumberField
                  id={`coast-tax-limit-${bracket.id}`}
                  rule={BRACKET_LIMIT}
                  value={bracket.upTo}
                  onChange={(draft) => update(bracket.id, 'upTo', draft)}
                  refused={refused}
                  disabled={disabled}
                  className={CONTROL_CLASS}
                  messageClassName="mt-1 text-[11px] leading-[1.4]"
                  placeholder={isLast ? 'Senza tetto' : 'Es. 28000'}
                />
              </div>
              <div>
                <Label htmlFor={`coast-tax-rate-${bracket.id}`} className="text-[11px] text-muted-foreground">
                  Aliquota %
                </Label>
                <NumberField
                  id={`coast-tax-rate-${bracket.id}`}
                  rule={BRACKET_RATE}
                  value={bracket.rate}
                  onChange={(draft) => update(bracket.id, 'rate', draft)}
                  limitError={draftProblem(bracket.rate, BRACKET_RATE, BRACKET_RATE_LIMITS)}
                  refused={refused}
                  disabled={disabled}
                  className={CONTROL_CLASS}
                  messageClassName="mt-1 text-[11px] leading-[1.4]"
                />
              </div>
              {/* The last bracket is the unlimited one and cannot go: its name says why it is disabled. */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(bracket.id)}
                disabled={disabled || brackets.length === 1}
                aria-label={brackets.length === 1 ? "L'ultimo scaglione, senza tetto, non si rimuove" : `Rimuovi lo scaglione ${index + 1}`}
                className="mt-[22px] h-11 w-11 desktop:h-9 desktop:w-9"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </div>
      <div className={cn('mt-auto flex items-center gap-3 border-t border-border pt-3.5')}>
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={disabled} className="h-11 desktop:h-9">
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Aggiungi scaglione
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => onOverrideChange(false)} disabled={disabled} className="h-11 desktop:h-9">
          Torna alla legge
        </Button>
        <span className="text-[11px] leading-[1.4] text-muted-foreground">Lascia vuoto l&apos;ultimo scaglione se non ha un tetto.</span>
      </div>
    </Tile>
  );
}
