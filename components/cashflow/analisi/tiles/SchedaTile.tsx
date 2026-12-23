'use client';

import { useRef } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { EXPENSE_TYPE_LABELS, type Expense, type ExpenseType } from '@/types/expenses';
import type { Narrative } from '@/lib/utils/narrative';
import type { EntityScope } from '@/lib/utils/expenseEntityStats';
import type { CompositionSlice } from '@/lib/utils/cashflowComposition';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { DrillBreadcrumb } from '@/components/ui/drill-breadcrumb';
import { ErrorNotice } from '@/components/ui/error-notice';
import { lazyComponent } from '@/components/ui/lazy-component';
import { Skeleton } from '@/components/ui/skeleton';
import { DrillSlide } from '@/components/ui/drill-slide';

/**
 * The body is a chunk of its own (TB4, doc/guide/velocita.md): it exists only with a focus. The tile around it is not, so
 * the breadcrumb, «Chiudi» and the place the focus lands on are there at once, whether the code is late or never comes.
 */
const SchedaBody = lazyComponent(() => import('./SchedaBody').then((m) => m.SchedaBody));
/** The dossier's own lazy plots, after it. */
const DOSSIER_CHARTS = {
  preload: () => import('@/components/cashflow/EntityDossier').then(async (m) => void (await Promise.all(m.ENTITY_DOSSIER_LAZY_CHARTS.map((chart) => chart.preload())))),
};
/** For `usePreloadWhenIdle`, once the page has its data. */
export const SCHEDA_LAZY_CHUNKS = [SchedaBody, DOSSIER_CHARTS];

function BodyFallback({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return <Skeleton className="h-[320px] w-full rounded-lg" />;
  return (
    <ErrorNotice
      notice={{ eyebrow: 'Dettaglio non caricato', message: 'Non è stato possibile caricare il dettaglio di questa voce.', reassurance: 'I tuoi dati non sono stati toccati.', retryLabel: 'Riprova' }}
      onRetry={onRetry}
      // Inside a tile already: the words and the button, no second surface.
      className="flex flex-col gap-3 border-0 bg-transparent p-0 shadow-none"
    />
  );
}

export interface SchedaFocus {
  level: 'subcategory' | 'expenseList';
  kind: 'expenses' | 'income';
  category: { expenseType: ExpenseType; key: string; label: string };
  subCategory: { key: string; label: string } | null;
}

interface SchedaTileProps {
  focus: SchedaFocus;
  scope: EntityScope;
  reading: Narrative;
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
  onBack: () => void;
  onClose: () => void;
  /** A crumb click: the root closes the focus, the category step returns to it. */
  onCategoryCrumb: () => void;
  onSubcategorySelect: (slice: CompositionSlice) => void;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow, in words (The Closed-Row Rule). */
  asideWhenClosed?: string;
  className?: string;
}

/** 44px below `desktop:`, the 32px dense floor at 1440 — `h-7` (28px) is never a target (doc/guide/convenzioni.md → Accessibility). */
const ACTION_CLASS =
  'inline-flex h-11 items-center justify-center gap-1 rounded-md border border-border px-3 text-[12px] text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring desktop:h-8 desktop:border-0 desktop:px-2';

/**
 * «Cosa succede in questa voce?» — the one place every entity entry point lands (the
 * category rows, the anomalies, the top expenses, the Sankey, the search, the Confronto):
 * a full-width tile with the breadcrumb, the reading and the dossier in two columns, plus the
 * period's subcategory ranking (category level) or its transactions (subcategory level).
 * The tile is a grid cell like the others; the page scrolls to it on focus.
 */
export function SchedaTile({ focus, scope, reading, allExpenses, color, period, periodLabel, historyStartYear, subcategoryRows, transactions, onBack, onClose, onCategoryCrumb, onSubcategorySelect, collapse, asideWhenClosed, className }: SchedaTileProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const isIncome = focus.kind === 'income';
  const title = focus.subCategory?.label ?? focus.category.label;
  const levelKey = `${focus.category.expenseType}:${focus.category.key}:${focus.subCategory?.key ?? ''}`;
  const scopeKey = `${levelKey}:${periodLabel}`;

  return (
      <Tile
        eyebrow={`Scheda · ${title}`}
        ariaLabel={`Scheda di ${title}`}
        collapse={collapse}
        asideWhenClosed={asideWhenClosed}
        aside={
          <div className="flex w-full flex-wrap items-center justify-end gap-x-2 gap-y-2 desktop:w-auto">
            <span>
              {EXPENSE_TYPE_LABELS[focus.category.expenseType]} · storico dal <span className="font-mono tabular-nums">{historyStartYear}</span>
            </span>
            {/* Below desktop the two exits take a full-width row of 44px targets; from desktop they are the aside's 32px ghost buttons. */}
            <div className="flex w-full gap-2 [&>button]:flex-1 desktop:w-auto desktop:[&>button]:flex-none">
              <button type="button" onClick={onBack} className={ACTION_CLASS}>
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Indietro
              </button>
              <button type="button" onClick={onClose} className={ACTION_CLASS} aria-label="Chiudi la scheda">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Chiudi
              </button>
            </div>
          </div>
        }
        reading={reading}
        className={className}
      >
        <div className="mt-2">
          <DrillBreadcrumb
            ariaLabel="Posizione nel drill-down"
            steps={[
              { label: isIncome ? 'Entrate' : 'Spese', onClick: onClose },
              focus.subCategory ? { label: focus.category.label, onClick: onCategoryCrumb } : { label: focus.category.label },
              ...(focus.subCategory ? [{ label: focus.subCategory.label }] : []),
            ]}
          />
        </div>
        {/* The level slides the way the reader went: down from the right, up from the left
            (doc/animazioni/README.md § 5.5); the breadcrumb above says where at once. */}
        <DrillSlide className="mt-4" levelKey={levelKey} depth={focus.subCategory ? 2 : 1}>
          {/* Holds the focus while the body is tried again, inside the panel, so Escape still closes the Scheda. */}
          <div ref={bodyRef} tabIndex={-1} role="group" aria-label={`Dettaglio di ${title}`} className="outline-none">
          <SchedaBody
            fallback={({ failed, retry }) => (
              <BodyFallback
                failed={failed}
                onRetry={() => {
                  // Before the button goes: the focus it holds must have a place.
                  bodyRef.current?.focus({ preventScroll: true });
                  retry();
                }}
              />
            )}
            focus={focus}
            scope={scope}
            allExpenses={allExpenses}
            color={color}
            period={period}
            periodLabel={periodLabel}
            historyStartYear={historyStartYear}
            subcategoryRows={subcategoryRows}
            transactions={transactions}
            onSubcategorySelect={onSubcategorySelect}
            scopeKey={scopeKey}
          />
          </div>
        </DrillSlide>
      </Tile>
  );
}
