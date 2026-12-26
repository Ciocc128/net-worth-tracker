'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import type { LazyLoadState } from '@/components/ui/lazy-component';

/**
 * What a lazy window shows while it is not there: nothing while the chunk travels, a toast with «Riprova» when it did
 * not arrive (offline, or a page left open across a deploy). Without it the button the reader pressed would do nothing.
 * The short wait skips a failed preload that this very opening is already retrying.
 */
function WindowLoadNotice({ failed, retry }: LazyLoadState) {
  useEffect(() => {
    if (!failed) return;
    const id = window.setTimeout(() => {
      toast.error('La finestra non si è aperta', { id: 'window-load', action: { label: 'Riprova', onClick: retry } });
    }, 100);
    return () => window.clearTimeout(id);
  }, [failed, retry]);
  return null;
}

/** The `fallback` of a `lazyComponent` window: one stable function for every caller. */
export const windowLoadFallback = (state: LazyLoadState) => <WindowLoadNotice {...state} />;
