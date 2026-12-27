'use client';

/**
 * EVENTO — «cosa succede?»: the page's input as a tile. The four events as a 2×2 group of
 * pressed buttons, then the inputs of the active one — the months and the income sources that
 * stop for a job loss (with the hit decomposed under them), a one-off amount for a purchase or a
 * windfall, two yearly deltas for a cashflow change. Every edit is applied at once and nothing is
 * saved: the tile's footer says so.
 *
 * WHY the form is a tile and not a disclosure (the canvas's proposal, chosen 2026-08-25): on
 * this tab the event IS the question — the verdict is about what is typed here — so it sits in
 * the grid and, since FEAT FIRE 2026-10-05, it comes FIRST on every width, before the verdict.
 * The job-loss decomposition (a result, not an input) lives in the Delta tile.
 *
 * The income picker is UI-only: the pure layer receives the SUM of the ticked sources
 * (`incomeSelection.ts`), never the categories.
 */

import { useState, type ElementType } from 'react';
import { ArrowDownUp, Briefcase, Gift, ShoppingBag } from 'lucide-react';
import type { IncomeSourceCategory } from '@/lib/services/fireService';
import type { Narrative } from '@/lib/utils/narrative';
import type { WhatIfEvent } from '@/lib/utils/whatIfSummary';
import type { WhatIfEventType } from '@/types/whatIf';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberField } from '@/components/ui/number-field';
import { EURO, type NumberDraft, type NumberRule } from '@/lib/utils/numberInput';
import { SIGNED_EURO } from '@/lib/utils/fireFigures';
import { Tile, TILE_FILL_LIST_CLASS, TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { categoryLeafKeys, closeIncomeList, isSingleLeafCategory } from '@/components/fire-simulations/whatif/incomeSelection';

const CONTROL_CLASS =
  'mt-1 h-9 font-mono tabular-nums transition-[border-color,background-color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none';

const EVENTS: { type: WhatIfEventType; label: string; icon: ElementType }[] = [
  { type: 'jobLoss', label: 'Perdita di lavoro', icon: Briefcase },
  { type: 'majorPurchase', label: 'Acquisto importante', icon: ShoppingBag },
  { type: 'cashflowChange', label: 'Risparmio e spese', icon: ArrowDownUp },
  { type: 'windfall', label: 'Entrata straordinaria', icon: Gift },
];

const compact = (value: number) => cachedFormatCurrencyEUR(Math.round(value), true);

/** The typed values, one per input, kept across event switches so nothing is lost. */
export interface WhatIfEventForm {
  monthsWithoutIncome: string;
  purchaseAmount: NumberDraft;
  savingsDelta: NumberDraft;
  expensesDelta: NumberDraft;
  windfallAmount: NumberDraft;
  /** «Quando»: a calendar year as typed; blank = today (RF11). */
  whenYear: string;
}

export interface IncomeSelectionProps {
  sources: IncomeSourceCategory[];
  selected: Set<string>;
  onToggleLeaf: (key: string) => void;
  onToggleCategory: (category: IncomeSourceCategory) => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
}

interface EventoTileProps {
  /** `describeEvent(event)`. */
  reading: Narrative;
  event: WhatIfEvent;
  eventType: WhatIfEventType;
  onEventTypeChange: (type: WhatIfEventType) => void;
  form: WhatIfEventForm;
  onFormChange: (patch: Partial<WhatIfEventForm>) => void;
  /** The job-loss picker; absent when the cashflow has no categorised income. */
  incomeSelection: IncomeSelectionProps | null;
  /** The running calendar year: the «Quando» default and floor. */
  currentYear: number;
  /** The last year an event can be placed in (the walk's horizon). */
  maxYear: number;
  /** The baseline figures the cashflow inputs are applied to. */
  annualSavings: number;
  annualExpenses: number;
  /** `describeEventFooter(...)`. */
  footer: Narrative;
  /** «Aggiungi al piano» (§ 22): absent outside the FIRE page (no plan to write to). */
  addToPlan?: { onAdd: () => void; disabledReason: string | null };
  className?: string;
}

/** A name is cut on a phone, where the row is one line; at `desktop:` it wraps, so it is always read whole. */
const NAME_CLASS = 'truncate desktop:overflow-visible desktop:whitespace-normal';

/** «altre 9 voci», and how many of them count in the event though they are not on screen. */
function describeHiddenIncome(hidden: number, ticked: number): string {
  const rest = hidden === 1 ? "un'altra voce" : `altre ${hidden} voci`;
  if (ticked === 0) return rest;
  return `${rest}, ${ticked === hidden ? (hidden === 1 ? 'scelta' : 'tutte scelte') : ticked === 1 ? '1 scelta' : `${ticked} scelte`}`;
}

// Category → subcategory checkbox tree. A category with a single (unnamed) subcategory collapses
// to one row, so users with simple income tagging don't see a redundant «Generale» sub-line.
// At `desktop:` a long list stops at `MAX_INCOME_LINES` with «Mostra tutte» (D-TL8). Which lines stay is decided on what
// is ticked when the list closes («Mostra meno», or a narrow page made wide), never at a tick: a row must not leave from
// under the pointer.
function IncomeSourcePicker({ sources, selected, onToggleLeaf, onToggleCategory, onSelectAll, onSelectNone }: IncomeSelectionProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(selected);
  // While the whole list is drawn the pins follow the ticks, so whatever closes it finds the current ones.
  if ((!isDesktop || expanded) && pinned !== selected) setPinned(selected);
  const closed = isDesktop ? closeIncomeList(sources, pinned) : null;
  const hasMore = closed !== null && closed.hiddenKeys.length > 0;
  const shown = hasMore && !expanded ? closed.sources : sources;
  const shownSubs = new Map(shown.map((category) => [category.categoryId, category.subCategories]));
  const hiddenTicked = hasMore ? closed.hiddenKeys.filter((key) => selected.has(key)).length : 0;
  return (
    <div style={isDesktop ? { flexGrow: shown.length } : undefined} className="mt-4 flex flex-col">
      <div className="flex items-baseline justify-between gap-3">
        <p className={TILE_SUB_EYEBROW_CLASS}>Entrate che vengono a mancare</p>
        <span className="flex items-center gap-2 text-[11px]">
          <button type="button" onClick={onSelectAll} className="text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Tutte
          </button>
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <button type="button" onClick={onSelectNone} className="text-muted-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Nessuna
          </button>
        </span>
      </div>
      <ul id="whatif-income-sources" className={cn(TILE_FILL_LIST_CLASS, 'mt-1 divide-y divide-border')} aria-label="Fonti di reddito">
        {sources.filter((category) => shownSubs.has(category.categoryId)).map((category) => {
          const leafKeys = categoryLeafKeys(category);
          const selectedCount = leafKeys.filter((key) => selected.has(key)).length;
          const categoryState = selectedCount === 0 ? false : selectedCount === leafKeys.length ? true : 'indeterminate';
          const isSingleLeaf = isSingleLeafCategory(category);
          return (
            <li key={category.categoryId} className="py-2">
              <label className="flex min-h-[30px] cursor-pointer items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2.5">
                  <Checkbox checked={categoryState} onCheckedChange={() => onToggleCategory(category)} />
                  <span className={cn(NAME_CLASS, 'text-[13px]', categoryState ? 'text-foreground' : 'text-muted-foreground')}>{category.categoryName}</span>
                </span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted-foreground">{compact(category.annualAmount)}/anno</span>
              </label>
              {!isSingleLeaf && (
                <div className="mt-1.5 flex flex-col gap-1.5 pl-7">
                  {(shownSubs.get(category.categoryId) ?? []).map((sub) => {
                    const key = `${category.categoryId}::${sub.subCategoryId}`;
                    return (
                      <label key={key} className="flex min-h-[28px] cursor-pointer items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Checkbox checked={selected.has(key)} onCheckedChange={() => onToggleLeaf(key)} />
                          <span className={cn(NAME_CLASS, 'text-[13px] text-muted-foreground')}>{sub.subCategoryName}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted-foreground/70">{compact(sub.annualAmount)}/anno</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <p className="border-t border-border pt-3 text-[11px] text-muted-foreground">
          <button type="button" className={cn(TILE_FOOTER_ACTION_CLASS, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')} aria-expanded={expanded} aria-controls="whatif-income-sources" onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Mostra meno' : 'Mostra tutte'}
          </button>
          {!expanded && ` · ${describeHiddenIncome(closed.hiddenKeys.length, hiddenTicked)}`}
        </p>
      )}
    </div>
  );
}

function AmountField({ id, label, value, onChange, placeholder, hint, rule = EURO }: { id: string; label: string; value: NumberDraft; onChange: (value: NumberDraft) => void; placeholder: string; hint: string; rule?: NumberRule }) {
  return (
    <div>
      <Label htmlFor={id} className="text-[13px]">
        {label}
      </Label>
      <NumberField id={id} rule={rule} value={value} onChange={onChange} placeholder={placeholder} className={CONTROL_CLASS} messageClassName="mt-1 text-[11px] leading-[1.4]" />
      <p className="mt-1 text-[11px] leading-[1.4] text-muted-foreground">{hint}</p>
    </div>
  );
}

export function EventoTile({ reading, event, eventType, onEventTypeChange, form, onFormChange, incomeSelection, currentYear, maxYear, annualSavings, annualExpenses, footer, addToPlan, className }: EventoTileProps) {
  const later = event.calendarYear !== null;
  const typedYear = Number.parseInt(form.whenYear, 10);
  const whenHint =
    form.whenYear.trim() !== '' && Number.isFinite(typedYear) && typedYear > maxYear
      ? `Oltre l'orizzonte del piano: l'evento è messo nel ${maxYear}.`
      : form.whenYear.trim() !== '' && (!Number.isFinite(typedYear) || typedYear < currentYear)
        ? `Un anno passato non vale: l'evento resta oggi, nel ${currentYear}.`
        : later
          ? "Fino ad allora il piano non cambia; gli importi sono euro di oggi, rivalutati con l'inflazione."
          : "Se lo lasci vuoto, l'evento accade quest'anno. Con un anno futuro l'evento si sposta in avanti e il piano di prima resta com'è.";
  return (
    <Tile eyebrow="Evento" aside={later ? `applicato nel ${event.calendarYear}` : "applicato oggi, all'anno 0"} reading={reading} ariaLabel="Evento simulato" className={className}>
      <div role="group" aria-label="Tipo di evento" className="mt-3.5 grid grid-cols-2 gap-2">
        {EVENTS.map(({ type, label, icon: Icon }) => {
          const active = type === eventType;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onEventTypeChange(type)}
              aria-pressed={active}
              className={cn(
                'flex min-h-11 items-center gap-2 rounded-md border px-3 text-left text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring desktop:min-h-10',
                active
                  ? 'border-foreground bg-aside-toggle-on text-aside-toggle-on-foreground'
                  : 'border-border bg-outline-surface text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="leading-tight">{label}</span>
            </button>
          );
        })}
      </div>

      {/* At `desktop:` a tile beside a taller column spreads the difference over its fields and its rows, one share each (D-TL5). */}
      <div className="mt-4 max-w-[160px] desktop:grow">
        <Label htmlFor="whatIfWhenYear" className="text-[13px]">
          Quando (anno)
        </Label>
        <Input
          id="whatIfWhenYear"
          // eslint-disable-next-line no-restricted-syntax -- months or year
          type="number"
          step="1"
          min={currentYear}
          max={maxYear}
          inputMode="numeric"
          value={form.whenYear}
          onChange={(e) => onFormChange({ whenYear: e.target.value })}
          placeholder={`Oggi, ${currentYear}`}
          className={CONTROL_CLASS}
        />
        <p className="mt-1 text-[11px] leading-[1.4] text-muted-foreground">{whenHint}</p>
      </div>

      {eventType === 'jobLoss' && (
        <>
          <div className="mt-4 max-w-[160px] desktop:grow">
            <Label htmlFor="whatIfMonthsWithoutIncome" className="text-[13px]">
              Mesi senza reddito
            </Label>
            <Input
              id="whatIfMonthsWithoutIncome"
              // eslint-disable-next-line no-restricted-syntax -- months or year
              type="number"
              step="1"
              min="0"
              inputMode="numeric"
              value={form.monthsWithoutIncome}
              onChange={(e) => onFormChange({ monthsWithoutIncome: e.target.value })}
              placeholder="Es. 6"
              className={CONTROL_CLASS}
            />
          </div>
          {incomeSelection && <IncomeSourcePicker {...incomeSelection} />}
        </>
      )}

      {eventType === 'majorPurchase' && (
        <div className="mt-4 flex flex-col gap-4">
          <AmountField
            id="whatIfPurchaseAmount"
            label="Importo dell'acquisto (€)"
            value={form.purchaseAmount}
            onChange={(value) => onFormChange({ purchaseAmount: value })}
            placeholder="Es. 30000"
            hint="Esborso una tantum (anticipo casa, auto)."
          />
        </div>
      )}

      {eventType === 'cashflowChange' && (
        <div className="mt-4 flex flex-col gap-4">
          <AmountField
            id="whatIfSavingsDelta"
            label="Variazione del risparmio annuo (€)"
            value={form.savingsDelta}
            onChange={(value) => onFormChange({ savingsDelta: value })}
            placeholder="Es. -6000"
            rule={SIGNED_EURO}
            hint={`Negativo = risparmi di meno. Oggi ${compact(annualSavings)} l'anno${event.savingsDelta !== 0 ? `, diventa ${compact(event.savingsAfter)}` : ''}.`}
          />
          <AmountField
            id="whatIfExpensesDelta"
            label="Variazione delle spese annue (€)"
            value={form.expensesDelta}
            onChange={(value) => onFormChange({ expensesDelta: value })}
            placeholder="Es. 3000"
            rule={SIGNED_EURO}
            hint={`Positivo = nuova spesa ricorrente, alza anche il numero FIRE. Oggi ${compact(annualExpenses)} l'anno${event.expensesDelta !== 0 ? `, diventa ${compact(event.expensesAfter)}` : ''}.`}
          />
        </div>
      )}

      {eventType === 'windfall' && (
        <div className="mt-4">
          <AmountField
            id="whatIfWindfallAmount"
            label="Importo dell'entrata (€)"
            value={form.windfallAmount}
            onChange={(value) => onFormChange({ windfallAmount: value })}
            placeholder="Es. 50000"
            hint="Entrata una tantum (eredità, bonus, vendita)."
          />
        </div>
      )}

      {addToPlan && (
        <div className="mt-4 desktop:grow">
          <Button type="button" variant="outline" size="sm" onClick={addToPlan.onAdd} disabled={event.isEmpty || addToPlan.disabledReason !== null} aria-describedby="whatif-add-to-plan-hint">
            Aggiungi al piano
          </Button>
          <p id="whatif-add-to-plan-hint" className="mt-1.5 text-[11px] leading-[1.45] text-muted-foreground">
            {addToPlan.disabledReason ?? 'Lo scrive in «Flussi nel tempo» di Il mio piano; resta da salvare lì.'}
          </p>
        </div>
      )}
      <div className="mt-auto desktop:pt-3.5">
        <p className="border-t border-border pt-3.5 text-[11px] leading-[1.45] text-muted-foreground">{footer.map((segment) => segment.text).join('')}</p>
      </div>
    </Tile>
  );
}
