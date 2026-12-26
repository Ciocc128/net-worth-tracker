import { Suspense } from 'react';
import { LAZY_CATEGORY_ICONS } from '@/components/expenses/IconPickerPopover';
import { cachedFormatCurrencyEUR, splitEuroCents } from '@/lib/utils/formatters';

/** The category's icon in a muted square, beside a row of «Da controllare» or «Impegni da pagare». */
export function CategorySquare({ icon }: { icon: string | undefined }) {
  const Icon = icon ? LAZY_CATEGORY_ICONS[icon] : undefined;
  return (
    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-muted" data-movement-icon="">
      {Icon ? (
        <Suspense fallback={<span className="h-2 w-2 rounded-full bg-muted-foreground" />}>
          <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </Suspense>
      ) : (
        <span className="h-2 w-2 rounded-full bg-muted-foreground" />
      )}
    </div>
  );
}

/** What the row will take, with the cents small. */
export function ExpenseAmount({ value }: { value: number }) {
  const { whole, cents } = splitEuroCents(`−${cachedFormatCurrencyEUR(Math.abs(value))}`);
  return (
    <span className="shrink-0 font-mono text-[15px] font-medium tabular-nums text-foreground">
      {whole}
      {cents && <span className="text-[11px] text-muted-foreground">{cents}</span>}
    </span>
  );
}
