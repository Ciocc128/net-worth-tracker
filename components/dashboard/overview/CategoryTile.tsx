import type { ReactNode } from 'react';
import type { DashboardOverviewCategoryAmount } from '@/types/dashboardOverview';
import type { Narrative } from '@/lib/utils/narrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { NarrativeText } from '@/components/ui/narrative-text';
import type { TileCollapse } from '@/components/ui/tile';
import type { WrapRows } from '@/components/ui/breathing-rows';
import { OverviewTile } from './OverviewTile';
import { RankedRows } from './RankedRows';
import { CategoryIconSquare } from '@/components/ui/category-icon-square';

const plainRows: WrapRows = (rows) => rows;

interface CategoryTileProps {
  eyebrow: string;
  /** The period total the rows are a share of — shown beside the eyebrow and used for the residual. */
  total: number;
  categories: DashboardOverviewCategoryAmount[];
  /** The one-line reading over the rows (Tracciamento names the concentration); the Panoramica has none. */
  reading?: Narrative | null;
  /**
   * «di cui 350 € già in calendario, entro il 30» under the reading, when `total` holds rows dated
   * after today (`describeScheduledCaption`; The Scheduled-Is-Not-Spent Rule, at every width).
   */
  scheduledCaption?: Narrative | null;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow (`describeOverviewAsides`). */
  asideWhenClosed?: string;
  /** Bar colour, a theme chart slot. */
  color: string;
  emptyCopy: string;
  /** Minimum width of the label column (`RankedRows` lets it grow before the bar does). */
  labelClassName?: string;
  /** Pinned under the rows (a link to the full breakdown). */
  footer?: ReactNode;
  /**
   * Makes every category row a button that hands back its category — on the Panoramica the row
   * opens the category's Scheda on Analisi. The residual row («Altre categorie») is never a
   * button: it is not a category.
   */
  onSelectCategory?: (category: DashboardOverviewCategoryAmount) => void;
  /** The category whose rows filter the list elsewhere (Tracciamento's Movimenti): its row is lit and wears a ×. */
  activeCategoryKey?: string | null;
  /** The icon name a category carries (`Category.icon`), drawn on a neutral square before its name. */
  iconOf?: (categoryKey: string) => string | undefined;
  /** `breathingRows` on a page whose columns end on the same line (The No-Holes Rule). */
  wrapRows?: WrapRows;
  className?: string;
}

/** What the rows leave of the total; under one euro it takes no row. */
function remainderOf(categories: DashboardOverviewCategoryAmount[], total: number): number {
  return Math.max(0, total - categories.reduce((sum, c) => sum + c.amount, 0));
}

/** The rows the tile draws, «Altre categorie» included. */
export function categoryRowCount(categories: DashboardOverviewCategoryAmount[], total: number): number {
  return categories.length + (categories.length > 0 && remainderOf(categories, total) >= 1 ? 1 : 0);
}

/**
 * "Dove vanno / da dove arrivano i soldi?" — the period's top categories as ranked rows, on
 * the Panoramica (the overview payload's top 5) and on Tracciamento (`rankCategories`). Only
 * the top 5 are carried, so the list closes with the residual ("Altre categorie") — a list
 * titled "per categoria" that does not add up to the total reads as missing data.
 */
export function CategoryTile({
  eyebrow,
  total,
  categories,
  reading,
  scheduledCaption,
  collapse,
  asideWhenClosed,
  color,
  emptyCopy,
  labelClassName,
  footer,
  onSelectCategory,
  activeCategoryKey,
  iconOf,
  wrapRows = plainRows,
  className,
}: CategoryTileProps) {
  const remainderAmount = remainderOf(categories, total);
  const rowKey = (c: DashboardOverviewCategoryAmount) => c.categoryKey ?? c.category;
  const handleRowClick = onSelectCategory
    ? (row: { key: string }) => {
        const category = categories.find((c) => rowKey(c) === row.key);
        if (category) onSelectCategory(category);
      }
    : undefined;

  return (
    <OverviewTile
      eyebrow={eyebrow}
      aside={<span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(total, true)}</span>}
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={reading}
      className={className}
    >
      {/* The total in the aside holds the rows still in the calendar: said here, under the reading. */}
      {scheduledCaption && (
        <NarrativeText segments={scheduledCaption} figureClassName="" className="mt-1 text-[11px] leading-[1.35] text-muted-foreground" />
      )}
      {categories.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">{emptyCopy}</p>
      ) : (
        <div className="mt-2 flex flex-1 flex-col">
          {wrapRows(<RankedRows
            rows={categories.map((c) => ({
              key: rowKey(c),
              label: c.category,
              amount: c.amount,
              percentage: c.percentage,
              subline: c.detail,
              leading: iconOf ? <CategoryIconSquare iconName={iconOf(rowKey(c))} /> : undefined,
            }))}
            activeKey={activeCategoryKey}
            activeIsFilter={activeCategoryKey !== undefined}
            color={color}
            labelClassName={labelClassName}
            onRowClick={handleRowClick}
            ariaLabel={eyebrow}
            remainders={
              remainderAmount >= 1
                ? [
                    {
                      label: 'Altre categorie',
                      amount: remainderAmount,
                      percentage: total > 0 ? (remainderAmount / total) * 100 : 0,
                    },
                  ]
                : null
            }
          />, categoryRowCount(categories, total))}
        </div>
      )}
      {footer && <div className="mt-auto border-t border-border pt-3.5 text-[11px] text-muted-foreground">{footer}</div>}
    </OverviewTile>
  );
}
