'use client';

/**
 * The amber box of a payment that may count twice, over the figures of Rendimenti and over the payments of Dividendi
 * (doc/rendimenti-review/ren1.md §§ 4.1, 4.5, variant A). One title, one detail, one way out.
 */
import { CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { IncomeReviewNotice as Notice } from '@/lib/utils/performanceNotices';
import { cn } from '@/lib/utils';

interface IncomeReviewNoticeProps {
  notice: Notice;
  onReview: (opener: HTMLElement) => void;
  /** Under a verdict: below desktop the title and the button alone, the detail is what the button opens. */
  compact?: boolean;
}

export function IncomeReviewNotice({ notice, onReview, compact = false }: IncomeReviewNoticeProps) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning p-3.5">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground" aria-hidden="true" />
      <div className={cn('flex min-w-0 flex-1 justify-between', compact ? 'items-center gap-3' : 'flex-col gap-2 tablet:flex-row tablet:items-center tablet:gap-4')}>
        <div className="space-y-0.5 text-warning-foreground">
          <p className="text-[13px] font-semibold leading-[1.4]">{notice.title}</p>
          <p className={cn('text-[12px] leading-[1.45] opacity-90', compact && 'hidden desktop:block')}>{notice.detail}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={(event) => onReview(event.currentTarget)}
          className="h-11 w-fit shrink-0 border-warning-border bg-transparent text-warning-foreground hover:bg-warning-border/30 desktop:h-8"
        >
          Controlla
        </Button>
      </div>
    </div>
  );
}
