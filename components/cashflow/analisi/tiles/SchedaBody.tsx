import type { Expense } from '@/types/expenses';
import type { EntityScope } from '@/lib/utils/expenseEntityStats';
import type { CompositionSlice } from '@/lib/utils/cashflowComposition';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { RankedRows } from '@/components/ui/ranked-rows';
import { EntityDossier } from '@/components/cashflow/EntityDossier';
import { FocusTransactions } from '@/components/cashflow/analisi/FocusTransactions';
import type { SchedaFocus } from './SchedaTile';

export interface SchedaBodyProps {
  focus: SchedaFocus;
  scope: EntityScope;
  allExpenses: Expense[];
  /** Series colour for the trend, from useChartColors. */
  color: string;
  period: { year: number | null; month: number | null };
  periodLabel: string;
  historyStartYear: number;
  /** The category's subcategories in the period (category level only). */
  subcategoryRows: CompositionSlice[];
  /** The focused subcategory's rows in the period (subcategory level only). */
  transactions: Expense[];
  onSubcategorySelect: (slice: CompositionSlice) => void;
  /** Changes with the subject and the period. */
  scopeKey: string;
}

/** What the Scheda shows of its subject: the dossier, beside the subcategories or the transactions. A chunk of its own (`SchedaTile`). */
export function SchedaBody({ focus, scope, allExpenses, color, period, periodLabel, historyStartYear, subcategoryRows, transactions, onSubcategorySelect, scopeKey }: SchedaBodyProps) {
  const isIncome = focus.kind === 'income';
  return (
    <EntityDossier
      allExpenses={allExpenses}
      scope={scope}
      color={color}
      period={period}
      periodLabel={periodLabel}
      historyStartYear={historyStartYear}
      isIncome={isIncome}
      columns
      aside={
        focus.level === 'subcategory' ? (
          subcategoryRows.length > 0 ? (
            <div>
              <p className={TILE_SUB_EYEBROW_CLASS}>Sottocategorie · {periodLabel}</p>
              <div className="mt-1">
                <RankedRows
                  rows={subcategoryRows.map((slice) => ({ key: slice.key, label: slice.name, amount: slice.value, percentage: slice.percentage }))}
                  color={isIncome ? 'var(--flow-in)' : 'var(--flow-out)'}
                  labelClassName="w-[38%] min-w-[110px]"
                  ariaLabel={`Sottocategorie di ${focus.category.label}`}
                  onRowClick={(row) => {
                    const slice = subcategoryRows.find((candidate) => candidate.key === row.key);
                    if (slice) onSubcategorySelect(slice);
                  }}
                />
              </div>
            </div>
          ) : null
        ) : (
          // Keyed on the subject: the «Mostra altre» window belongs to the entity it was opened on.
          <FocusTransactions key={scopeKey} expenses={transactions} isIncome={isIncome} periodLabel={periodLabel} />
        )
      }
    />
  );
}
