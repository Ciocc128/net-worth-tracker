'use client';

import { Suspense } from 'react';
import { LAZY_CATEGORY_ICONS } from '@/components/expenses/IconPickerPopover';

/**
 * A category's icon on a NEUTRAL square (D-CF13, D-CF15): the colour of a category belongs to the
 * mosaic, a list of rows in forty colours is noise. The icon is a LOOKUP in the shared map, never a
 * call (`react-hooks/static-components`); without an icon the square holds a small dot.
 */
export function CategoryIconSquare({ iconName }: { iconName?: string }) {
  const Icon = iconName ? LAZY_CATEGORY_ICONS[iconName] : undefined;
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted" data-category-icon="" aria-hidden="true">
      {Icon ? (
        <Suspense fallback={<span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />}>
          <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        </Suspense>
      ) : (
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
      )}
    </span>
  );
}
