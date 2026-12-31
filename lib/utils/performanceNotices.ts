import { MONTH_NAMES } from '@/lib/constants/months';
import type { PerformanceMetrics } from '@/types/performance';

export function estimateNotice(count: number | undefined, total: number): string | null {
  if (!count) return null;
  const subject = count === total ? 'Tutto il periodo è'
    : count === 1 ? `1 mese su ${total} è` : `${count} mesi su ${total} sono`;
  return `${subject} una stima dal Cashflow: manca il dettaglio per strumento.`;
}

export function fxNotice(warnings: PerformanceMetrics['unverifiedFx']): string | null {
  if (!warnings?.length) return null;
  const instruments = new Set(warnings.map(w => w.assetId));
  if (instruments.size > 1) return `Cambio non verificato per ${instruments.size} strumenti: il valore in euro coincide con il prezzo in valuta estera.`;
  const { month, name, currency } = warnings[warnings.length - 1];
  const label = MONTH_NAMES[Number(month.slice(5)) - 1].toLowerCase();
  const unit = currency === 'USD' ? 'dollari' : currency === 'GBp' ? 'sterline' : currency;
  return `Cambio di ${label} non verificato per ${name}: il valore in euro coincide con il prezzo in ${unit}.`;
}
