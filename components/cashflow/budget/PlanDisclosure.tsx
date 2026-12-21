'use client';

import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A closed row of the window with its answer on the right; it opens in place. */
export function PlanDisclosure({ title, answer, children }: { title: string; answer: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section aria-label={title} className="rounded-xl border border-border">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((current) => !current)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{title}</span>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {answer}
            <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden="true" />
          </span>
        </button>
      </h3>
      {open && (
        <div id={id} className="flex flex-col gap-2.5 px-4 pb-4 pt-1">
          {children}
        </div>
      )}
    </section>
  );
}
