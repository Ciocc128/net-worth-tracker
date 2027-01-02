'use client';

/**
 * «Accredito» in a payment's details: the income the owner linked, and the way to undo it
 * (doc/rendimenti-review/ren1.md § 4.5). Nothing is undone by the first press: it says what undoing allows.
 */
import { useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { describeUnlinkConsequence, type LinkedCredit } from '@/lib/utils/incomeReviewNarrative';
import type { MatchableReceipt } from '@/lib/utils/incomeMatching';
import { cn } from '@/lib/utils';

interface LinkedIncomeCreditProps {
  credit: LinkedCredit;
  /** Every payment the same income covers: they are released together. */
  group: MatchableReceipt[];
  /** Why the owner's answer cannot be given here, or null. */
  blockedReason: string | null;
  onUnlink: () => Promise<void>;
  onReview: () => void;
  /** Read the income again, after a reading that failed. */
  onRetry: () => Promise<unknown>;
}

export function LinkedIncomeCredit({ credit, group, blockedReason, onUnlink, onReview, onRetry }: LinkedIncomeCreditProps) {
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const { armed, onClick, onBlur: disarm } = useArmedDelete(actionsRef, async () => {
    setBusy(true);
    await onUnlink();
    setBusy(false);
  });
  const retry = async () => {
    setBusy(true);
    await onRetry();
    setBusy(false);
  };
  const isChanged = credit.state === 'changed';
  const isRead = isChanged || credit.state === 'linked';
  const note = armed ? describeUnlinkConsequence(group) : credit.detail;
  const isBlocked = busy || blockedReason !== null;

  return (
    <div className={cn('mb-4 rounded-lg p-4', isChanged ? 'border border-warning-border bg-warning text-warning-foreground' : 'bg-muted')}>
      <p className={cn(TILE_SUB_EYEBROW_CLASS, isChanged && 'text-warning-foreground')}>Accredito</p>
      <div className="mt-1.5 flex flex-col gap-3 tablet:flex-row tablet:items-center tablet:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {credit.title}
          </p>
          <p role="status" className={cn('mt-0.5 text-[12px] leading-[1.45]', armed ? 'text-destructive' : isChanged ? 'opacity-90' : 'text-muted-foreground')}>
            {note}
          </p>
          {blockedReason && isRead && <p className={cn('mt-0.5 text-[12px] leading-[1.45]', isChanged ? 'opacity-90' : 'text-muted-foreground')}>{blockedReason}</p>}
        </div>
        <div ref={actionsRef} className="flex shrink-0 gap-2">
          {isChanged ? (
            <Button size="sm" variant="outline" onClick={onReview} className="h-11 border-warning-border bg-transparent text-warning-foreground hover:bg-warning-border/30 desktop:h-8">
              Controlla
            </Button>
          ) : credit.state === 'failed' ? (
            <Button size="sm" variant="outline" onClick={() => void retry()} disabled={busy} className="h-11 desktop:h-8">
              Riprova
            </Button>
          ) : isRead && (
            <>
              {armed && (
                <Button size="sm" variant="outline" onClick={disarm} className="h-11 desktop:h-8">
                  Mantieni
                </Button>
              )}
              <Button key="unlink" size="sm" variant={armed ? 'destructive' : 'outline'} onClick={onClick} disabled={isBlocked} className="h-11 desktop:h-8">
                Scollega
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
