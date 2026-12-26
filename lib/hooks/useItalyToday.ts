'use client';

import { useEffect, useState } from 'react';
import { getItalyDateIso, getItalyDayBoundsUtc } from '@/lib/utils/dateHelpers';

/**
 * Today's Italian date, 'YYYY-MM-DD', as state: it changes at Italian midnight under an open window, and on return to
 * a tab the browser had suspended (its timer sleeps with it).
 */
export function useItalyToday(): string {
  const [today, setToday] = useState(() => getItalyDateIso());
  useEffect(() => {
    const update = () => setToday(getItalyDateIso());
    const nextDay = getItalyDayBoundsUtc(new Date()).end.getTime() + 1;
    const timer = window.setTimeout(update, Math.max(0, nextDay - Date.now()));
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [today]);
  return today;
}
