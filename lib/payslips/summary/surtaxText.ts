/**
 * The surtax rates of a dataset row in words, for Parametri and the Addizionali tile (§ 16.4 R7). Pure.
 */
import type { TaxBracket } from '@/types/payslip';
import type { MunicipalitySurtaxEntry, RegionSurtaxEntry } from '../tax/surtaxes';

const pct = (n: number) => `${new Intl.NumberFormat('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}%`;
const euro = (n: number) => `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' }).format(n)} €`;

/** «1,62% fino a 15.000 €, 2,68% fino a 28.000 €, … 3,33% oltre»; one bracket alone is «1,23% su tutto il reddito». */
export function describeBrackets(brackets: readonly TaxBracket[]): string {
  if (brackets.length === 1) return `${pct(brackets[0].rate)} su tutto il reddito`;
  return brackets.map((b) => (b.upTo === null ? `${pct(b.rate)} oltre` : `${pct(b.rate)} fino a ${euro(b.upTo)}`)).join(', ');
}

export function describeRegionalRates(r: Pick<RegionSurtaxEntry, 'brackets' | 'rules'>): string {
  const parts = [describeBrackets(r.brackets)];
  for (const rule of r.rules ?? []) {
    if (rule.kind === 'flatBelow') parts.push(`con un reddito fino a ${euro(rule.upTo)} il ${pct(rule.rate)} su tutto`);
    else parts.push(`oltre ${euro(rule.from)} e fino a ${euro(rule.to)} una detrazione di ${euro(rule.amount)} l’anno`);
  }
  return parts.join('; ');
}

export function describeMunicipalRates(m: Pick<MunicipalitySurtaxEntry, 'rate' | 'brackets' | 'exemptionThreshold'>): string {
  const rates = m.brackets ? `a scaglioni, ${describeBrackets(m.brackets)}` : pct(m.rate ?? 0);
  return m.exemptionThreshold
    ? `${rates}; esente fino a ${euro(m.exemptionThreshold)}, oltre si paga su tutto il reddito`
    : rates;
}

/** '2026-12-09' → '09/12/2026'. */
export const isoToItalian = (iso: string) => iso.split('-').reverse().join('/');
