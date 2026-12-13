/**
 * «Fonti e calcolo» of the Anno fiscale tiles (doc/buste-paga/README.md § 17.5 U3, D-BU2, D-BU15): the 3–4 rules THAT tile
 * calculates with, in words, each with the link named by the norm. Pure: the numbers come from the year's parameters (never
 * written twice), every key it cites is checked against `params.sources` by a test, and no code identifier reaches the text.
 */
import type { TaxYearParams } from '@/types/payslip';
import { MONTH_NAMES, wholeEuro } from '../payslipNarrative';
import { linkableSources, type SourceLink } from '../tax/sourceLinks';
import type { ResolvedResidence } from '../tax/surtaxes';
import { describeMunicipalRates, describeRegionalRates, isoToItalian } from './surtaxText';

export type SourceTile = 'settlement' | 'income' | 'marginal' | 'surtaxes';

export interface SourceRule {
  text: string;
  /** The keys of `params.sources` the rule stands on (checked by a test). */
  keys: string[];
  links: { label: string; url: string }[];
}

export interface TileSources {
  /** The ONE line that stays on the tile. */
  summary: string;
  rules: SourceRule[];
}

interface Context {
  params: TaxYearParams;
  year: number;
  fallbackFrom?: number;
  residence?: ResolvedResidence;
}

const euro = (n: number) => wholeEuro(n);
const pct = (n: number) => `${n.toLocaleString('it-IT', { useGrouping: 'always' })}%`;

/** The link of a rule: the norm's name, with the clause, from the FIRST key it cites for that law. */
function linksOf(params: TaxYearParams, keys: readonly string[]): { label: string; url: string }[] {
  const byPath = new Map<string, SourceLink>(linkableSources(params.sources).map((l) => [l.path, l]));
  const seen = new Set<string>();
  const out: { label: string; url: string }[] = [];
  for (const key of keys) {
    const link = byPath.get(key);
    if (!link || seen.has(link.url)) continue;
    seen.add(link.url);
    out.push({ label: link.law, url: link.url });
  }
  return out;
}

const rule = (params: TaxYearParams, text: string, keys: string[]): SourceRule => ({ text, keys, links: linksOf(params, keys) });

function bracketsRule({ params }: Context): SourceRule {
  const b = params.irpefBrackets;
  const parts = b.map((x, i) => (x.upTo === null ? `${x.rate}% oltre ${euro(b[i - 1]?.upTo ?? 0)}` : `${x.rate}% fino a ${euro(x.upTo)}`));
  return rule(params, `Scaglioni IRPEF: ${parts.join(', ')}.`, ['irpefBrackets']);
}

function employmentRule({ params }: Context): SourceRule {
  const e = params.employment;
  return rule(
    params,
    `Detrazione per lavoro dipendente: ${euro(e.base15k)} fino a 15.000 € di reddito (non meno di ${euro(e.floor)}, ${euro(e.floorFixedTerm)} a tempo determinato); da 15.000 a ${euro(e.mid.top)} ${euro(e.mid.base)} più una quota fino a ${euro(e.mid.extra)} che cala col reddito; da ${euro(e.mid.top)} a ${euro(e.high.top)} ${euro(e.high.base)} che calano fino a zero; in più ${euro(e.bonus.amount)} fra ${euro(e.bonus.from)} e ${euro(e.bonus.to)}.`,
    ['employment.base15k', 'employment.mid.base', 'employment.high.base', 'employment.bonus.amount'],
  );
}

function furtherRule({ params }: Context): SourceRule {
  const f = params.further;
  return rule(
    params,
    `Ulteriore detrazione: ${euro(f.full)} per un reddito fra ${euro(f.from)} e ${euro(f.fullUpTo)}, poi cala fino a zero a ${euro(f.zeroAt)}${f.prorated ? '; è rapportata al periodo di lavoro' : ''}.`,
    ['further.full', 'further.fullUpTo', 'further.zeroAt', ...(f.prorated ? ['further.prorated'] : [])],
  );
}

function summaryOf({ params, year, fallbackFrom }: Context): string {
  return fallbackFrom !== undefined
    ? `Parametri ${year} non ancora verificati: uso quelli del ${fallbackFrom}.`
    : `Stima con i parametri IRPEF ${params.year}, verificati il ${isoToItalian(params.verifiedOn)}.`;
}

function surtaxRules(ctx: Context): SourceRule[] {
  const { params, year, residence } = ctx;
  const out: SourceRule[] = [];
  const preset = residence?.preset;
  if (preset) {
    const p = preset;
    const regionLinks = p.region.sources.map((url) => ({ label: `Fonte ${p.region.name}`, url }));
    const municipalLinks = p.municipality.sources.map((url) => ({ label: `Fonte ${p.municipality.name} (MEF)`, url }));
    out.push({ text: `Regionale (${p.region.name}): ${describeRegionalRates(p.region)}. ${p.region.act}.`, keys: [], links: regionLinks });
    out.push({ text: `Comunale (${p.municipality.name}): ${describeMunicipalRates(p.municipality)}. ${p.municipality.act}.`, keys: [], links: municipalLinks });
    const notes = [p.region.note, p.municipality.note].filter(Boolean);
    if (notes.length > 0) out.push({ text: notes.join(' '), keys: [], links: [] });
    if (p.presumed) out.push({ text: `Presunto: il comune non ha ancora una delibera per il ${year}, vale l’ultima (${p.municipality.dataYear}).`, keys: [], links: [] });
    if (p.fallbackFrom !== undefined) out.push({ text: `Aliquote del ${year} non ancora raccolte: uso quelle del ${p.fallbackFrom}.`, keys: [], links: [] });
  } else if (residence) {
    out.push({ text: 'Le aliquote le hai scritte tu: regionali a scaglioni, comunale con la sua soglia di esenzione.', keys: [], links: [] });
  }
  const { balanceMax, advanceMax, advanceFromMonth } = params.installments;
  out.push(
    rule(
      params,
      `Il saldo delle addizionali dell’anno si trattiene in al massimo ${balanceMax} rate da gennaio; l’acconto comunale è il ${pct(params.municipalAdvanceRate * 100)} dell’addizionale comunale, in al massimo ${advanceMax} rate da ${MONTH_NAMES[advanceFromMonth - 1]}.`,
      ['installments.balanceMax', 'installments.advanceMax', 'municipalAdvanceRate', 'installments.advanceFromMonth'],
    ),
  );
  return out;
}

export function describeTileSources(tile: SourceTile, ctx: Context): TileSources {
  const { params } = ctx;
  switch (tile) {
    case 'settlement':
      return { summary: summaryOf(ctx), rules: [bracketsRule(ctx), employmentRule(ctx), furtherRule(ctx)] };
    case 'income':
      return {
        summary: summaryOf(ctx),
        rules: [
          rule(params, 'Il reddito proiettato è l’imponibile fino all’ultimo cedolino, più i mesi che restano a una media dei mesi recenti, più la tredicesima netta.', []),
          rule(
            params,
            'Il reddito visto dal sistema paghe si legge a ritroso: dalla detrazione per lavoro dipendente e dall’ulteriore detrazione che ti dà ogni mese si risale al reddito per cui varrebbero quelle cifre.',
            ['employment.mid.base', 'further.zeroAt'],
          ),
        ],
      };
    case 'marginal':
      return {
        summary: summaryOf(ctx),
        rules: [
          bracketsRule(ctx),
          employmentRule(ctx),
          furtherRule(ctx),
          rule(params, 'I contributi (INPS e cassa sanitaria) si tolgono dal reddito prima dell’IRPEF; le addizionali regionale e comunale si calcolano con le aliquote della tua residenza.', []),
        ],
      };
    case 'surtaxes': {
      const preset = ctx.residence?.preset;
      const summary = preset
        ? `Aliquote aggiornate al ${isoToItalian(preset.updatedOn)}${preset.fallbackFrom !== undefined ? `, quelle del ${preset.fallbackFrom}` : ''}.`
        : ctx.residence
          ? 'Aliquote scritte da te.'
          : '';
      return { summary, rules: surtaxRules(ctx) };
    }
  }
}
