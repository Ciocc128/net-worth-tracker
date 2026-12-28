'use client';

import { useState } from 'react';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { CategorySquare, ExpenseAmount } from '@/components/cashflow/tiles/expenseRowParts';
import { rowTitle } from '@/lib/utils/expenseRowSubtitle';
import {
  COMMITMENTS_PREVIEW_ROWS,
  describeCommitmentDetail,
  describeCommitmentWhen,
  describeCommitmentsReading,
  describeShowMore,
} from '@/lib/utils/commitments';
import type { Expense } from '@/types/expenses';

interface ImpegniTileProps {
  id: string;
  /** `selectCommitments`' rows, already in order; never empty. */
  rows: Expense[];
  todayIso: string;
  categoryIcons: ReadonlyMap<string, string | undefined>;
  accountNames: ReadonlyMap<string, string>;
  /** The demo: a row does not open. */
  disabled: boolean;
  onOpenExpense: (expense: Expense) => void;
  /** The closed row below `desktop:`. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
}

/**
 * «Impegni da pagare» (doc/impegni-da-pagare §§ 5.2, 6): the single expenses already decided and not yet
 * paid, and the ones whose period passed without a day. A row opens the expense and there is no other control; five rows, then the rest on request.
 */
export function ImpegniTile({ id, rows, todayIso, categoryIcons, accountNames, disabled, onOpenExpense, collapse, asideWhenClosed }: ImpegniTileProps) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rows : rows.slice(0, COMMITMENTS_PREVIEW_ROWS);
  const showMore = showAll ? null : describeShowMore(rows.length);

  return (
    <Tile
      eyebrow="Impegni da pagare"
      aside={`${rows.length} ${rows.length === 1 ? 'voce' : 'voci'}`}
      reading={describeCommitmentsReading(rows, todayIso)}
      asideWhenClosed={asideWhenClosed}
      {...(collapse ? { collapse } : { id })}
    >
      <ul className="mt-3 divide-y divide-border/60" data-commitments="">
        {visible.map((expense) => {
          const accountName = expense.linkedCashAssetId ? accountNames.get(expense.linkedCashAssetId) : undefined;
          const when = describeCommitmentWhen(expense, todayIso);
          const whenClass = when.overdue ? 'text-warning-foreground' : undefined;
          const detail = describeCommitmentDetail(expense, { accountName, todayIso });
          const compactDetail = describeCommitmentDetail(expense, { compact: true, todayIso });
          return (
            <li key={expense.id} data-row="" data-commitment-id={expense.id}>
              <button
                type="button"
                onClick={() => onOpenExpense(expense)}
                disabled={disabled}
                title={disabled ? 'Non disponibile nella demo' : undefined}
                className="flex min-h-11 w-full items-center gap-3 rounded-md py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CategorySquare icon={categoryIcons.get(expense.categoryId)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium leading-snug text-foreground">{rowTitle(expense)}</span>
                  <span className="hidden text-xs text-muted-foreground desktop:block">
                    <span className={whenClass}>{when.text}</span>
                    {detail && ` · ${detail}`}
                  </span>
                  <span className="block text-xs text-muted-foreground desktop:hidden">
                    <span className={whenClass}>{when.text}</span>
                    {compactDetail && ` · ${compactDetail}`}
                  </span>
                </span>
                <ExpenseAmount value={expense.amount} />
              </button>
            </li>
          );
        })}
      </ul>
      {showMore && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="inline-flex min-h-11 items-center self-start rounded-md text-xs font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {showMore}
        </button>
      )}
    </Tile>
  );
}
