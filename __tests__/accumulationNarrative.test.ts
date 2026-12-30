/**
 * Tests for the PAC (Accumulo) narrative (lib/utils/accumulationNarrative.ts, doc/pac-ate.md §10.5/§11).
 *
 * One reading per tile state (none/draft/active/done/read-failure), the Comma Rule on every
 * currency and percentage figure (Italian comma decimals, never `toFixed`'s dot), and
 * `describeWeightsTotal` above and below 100.
 *
 * Currency substrings are built through `cachedFormatCurrencyEUR` itself, never hand-typed: the
 * Italian `Intl` formatter pads the € with a NON-BREAKING space (not `' '`) and prints a 4-digit
 * amount ungrouped but a 5-digit one grouped (doc/guide/convenzioni.md → Italian Localization) — a literal
 * `'1.234,50 €'` silently never matches either quirk.
 */
import { countInBand, type ClassStripRow } from '@/lib/utils/accumulationPlanUtils';
import { describe, it, expect } from 'vitest';
import { narrativeToText } from '@/lib/utils/narrative';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import {
  describeAccumulationNone,
  describeBandReentry,
  describeDriftReading,
  describeAccumulationDraft,
  describeAccumulationActive,
  describeReserveWarning,
  describeAccumulationDone,
  describeAccumulationReadFailure,
  describeClassStripItem,
  describeModelOutcome,
  describePlanModelDifference,
  describePlanDestination,
  describeAccumulationOutcomeFooter,
  describeMonthsBarCaption,
  describeMeasuredOn,
  describeAccumuloModalEyebrow,
  describeInsufficientLiquidityWarning,
  describeUnpricedWarning,
  monthLabelShort,
  monthLabelLong,
  trajectoryPointLabel,
  formatSignedPp,
  formatSignedCurrency,
} from '@/lib/utils/accumulationNarrative';

const eur = cachedFormatCurrencyEUR;

describe('month labels', () => {
  it('formats the short (chart/bar) and long (reading) registers', () => {
    expect(monthLabelShort('2026-10')).toBe('ott 2026');
    expect(monthLabelLong('2026-10')).toBe('ottobre 2026');
    expect(monthLabelLong('2026-10', false)).toBe('ottobre');
    expect(monthLabelShort('2027-01')).toBe('gen 2027');
  });

  it('names the baseline point «Oggi», everything else its short label', () => {
    expect(trajectoryPointLabel('baseline')).toBe('Oggi');
    expect(trajectoryPointLabel('2026-12')).toBe('dic 2026');
  });

  it('names the baseline of a started plan after its start month (AR1)', () => {
    // Plan started in October 2026: the baseline is that month's start, not «Oggi».
    expect(trajectoryPointLabel('baseline', '2026-10')).toBe('ott 2026 · avvio');
    expect(trajectoryPointLabel('2026-12', '2026-10')).toBe('dic 2026');
  });
});

describe('signed figures', () => {
  it('carries the typographic minus, never the ASCII hyphen', () => {
    expect(formatSignedPp(3.4)).toBe('+3,4 pp');
    expect(formatSignedPp(-1.3)).toBe('−1,3 pp');
    expect(formatSignedPp(-1.3)).not.toContain('-1,3');
    expect(formatSignedCurrency(19)).toBe(`+${eur(19)}`);
    expect(formatSignedCurrency(-19)).toBe(`−${eur(19)}`);
  });
});

describe('describeAccumulationNone', () => {
  it('names the idle cash when there is some', () => {
    const text = narrativeToText(describeAccumulationNone(38500));
    expect(text).toBe(
      `Nessun piano di accumulo. Nei conti di liquidità ci sono ${eur(38500)}: un piano li ripartisce in rate mensili verso i pesi che scegli, senza vendere ciò che tieni.`,
    );
  });

  it('never prints «0,00 €» when there is no idle cash', () => {
    const text = narrativeToText(describeAccumulationNone(0));
    expect(text).not.toContain(eur(0));
    expect(text).toContain('Non hai liquidità nei conti');
  });
});

describe('describeAccumulationDraft', () => {
  it('names the total, the calendar and the monthly instalment', () => {
    const text = narrativeToText(
      describeAccumulationDraft({ totalEur: 47050, months: 12, startMonth: '2026-10' }),
    );
    expect(text).toBe(
      `Bozza: ${eur(47050)} in 12 rate da ottobre 2026, ${eur(47050 / 12)} al mese. Non è ancora attivo: nessuna rata viene proposta finché non lo attivi.`,
    );
  });

  it('uses the singular «rata» for a one-month plan', () => {
    const text = narrativeToText(describeAccumulationDraft({ totalEur: 1000, months: 1, startMonth: '2026-01' }));
    expect(text).toContain('1 rata da');
    expect(text).not.toContain('1 rate');
  });
});

describe('describeAccumulationActive', () => {
  it('names the month, the total, the split of executed/todo and the furthest drift', () => {
    const text = narrativeToText(
      describeAccumulationActive({
        monthKey: '2026-12',
        installmentTotalEur: 3868.1,
        lineCount: 5,
        executedCount: 1,
        todoCount: 4,
        furthestDrift: { label: 'CL2', deltaPp: 0.3 },
      }),
    );
    expect(text).toBe(
      `Rata di dicembre: ${eur(3868.1)} in 5 acquisti, 1 già eseguito e 4 da eseguire. Sei in linea col calendario.`,
    );
  });

  it('drops the split clause when nothing is executed or pending, and states a real gap', () => {
    const text = narrativeToText(
      describeAccumulationActive({
        monthKey: '2026-01',
        installmentTotalEur: 500,
        lineCount: 1,
        executedCount: 0,
        todoCount: 0,
        furthestDrift: { label: 'Obbligazioni', deltaPp: -2.1 },
      }),
    );
    expect(text).toBe(`Rata di gennaio: ${eur(500)} in 1 acquisto. Sei a −2,1 pp dal previsto su Obbligazioni.`);
  });

  it('drops the drift clause entirely when it is unknown, never prints a false zero', () => {
    const text = narrativeToText(
      describeAccumulationActive({
        monthKey: '2026-06',
        installmentTotalEur: 0,
        lineCount: 0,
        executedCount: 0,
        todoCount: 0,
        furthestDrift: null,
      }),
    );
    expect(text).toBe(`Rata di giugno: ${eur(0)} in 0 acquisti.`);
  });
});

describe('describeReserveWarning', () => {
  it('returns null when nothing is below reserve and nothing is reduced', () => {
    expect(describeReserveWarning({ sourceCashEur: 20000, reserveEur: 10000, belowReserve: false })).toBeNull();
  });

  it('names the reduced instalment when the recalibration shrinks it', () => {
    const text = narrativeToText(
      describeReserveWarning({
        sourceCashEur: 18900,
        reserveEur: 10000,
        belowReserve: true,
        reducedInstallment: { monthKey: '2027-01', suggestedTotalEur: 2100 },
      })!,
    );
    expect(text).toBe(
      `Liquidità nei conti sorgente ${eur(18900)} contro ${eur(10000)} di riserva: la riserva non si tocca, quindi la rata di gennaio 2027 è ridotta a ${eur(2100)}.`,
    );
  });

  it('states the shortfall alone when no instalment figure is known yet', () => {
    const text = narrativeToText(
      describeReserveWarning({ sourceCashEur: 5000, reserveEur: 10000, belowReserve: true })!,
    );
    expect(text).toBe(`Liquidità nei conti sorgente ${eur(5000)} contro ${eur(10000)} di riserva: la riserva non si tocca.`);
  });
});

describe('describeAccumulationDone', () => {
  it('names the closed instalments, what was invested and the worst drift', () => {
    const text = narrativeToText(
      describeAccumulationDone({
        closedCount: 12,
        totalInstallments: 12,
        investedEur: 46836,
        totalEur: 47050,
        maxDrift: { label: 'CL2', deltaPp: 0.6 },
      }),
    );
    expect(text).toBe(
      `Piano concluso: 12 rate su 12, ${eur(46836)} investiti su ${eur(47050)}. Il peso più lontano dal target è CL2, a +0,6 pp.`,
    );
  });

  it('drops the drift clause when every position landed exactly on target', () => {
    const text = narrativeToText(
      describeAccumulationDone({ closedCount: 1, totalInstallments: 1, investedEur: 500, totalEur: 500, maxDrift: null }),
    );
    expect(text).toBe(`Piano concluso: 1 rata su 1, ${eur(500)} investiti su ${eur(500)}.`);
  });
});

describe('describeAccumulationReadFailure', () => {
  it('is a fixed sentence that never claims the rest of the page is affected', () => {
    const text = describeAccumulationReadFailure();
    expect(text).toContain('Non riesco a leggere il piano di accumulo');
    expect(text).toContain('non dipendono da questo');
  });
});

/** A class today and at the end of the plan, on a ±5 band. */
const stripRow = (assetClass: ClassStripRow['assetClass'], today: number, final: number, targetPct: number): ClassStripRow => ({
  assetClass, currentPct: today, finalPct: final, targetPct, counted: targetPct > 0, bandPp: 5, currentDriftPp: today - targetPct,
  outOfBandNow: Math.abs(today - targetPct) > 5, endState: final > targetPct + 5 ? 'above' : final < targetPct - 5 ? 'below' : 'in',
});

describe('describeClassStripItem', () => {
  it('case 6: today, the end of the plan, the target, and amber for a class in band today that ends above', () => {
    const item = describeClassStripItem(stripRow('equity', 72, 78.7, 70));
    expect(item).toMatchObject({ label: 'Azioni', today: '72,0%', final: '78,7%', target: 'target 70%', endWord: 'sopra banda', endsOut: true });
    expect(item.spoken).toBe('Azioni: oggi 72,0%, a fine piano 78,7%, target 70%, sopra banda');
  });

  it('a class out of band today that ends inside is not marked, and a target with decimals keeps one', () => {
    expect(describeClassStripItem(stripRow('bonds', 30, 24, 22.5))).toMatchObject({ target: 'target 22,5%', endWord: 'in banda', endsOut: false });
  });
});

describe('describePlanDestination (D-SP4)', () => {
  const read = (rows: ClassStripRow[], inBand: number, total: number) => narrativeToText(describePlanDestination(rows, { inBand, total }));

  it('a class ends out of the band, or stays out of it on the side it is on today', () => {
    const rows = [stripRow('equity', 72, 78.7, 70), stripRow('bonds', 22, 19, 20), stripRow('trendFollowing', 12.9, 12.7, 20), stripRow('commodity', 8, 7.6, 10), stripRow('carry', 4, 4.5, 10)];
    expect(read(rows, 2, 5)).toBe('A fine piano 2 classi su 5 sono in banda: Azioni finisce sopra, Trend Following e Carry restano sotto.');
  });

  it('case 20: above today and under at the end «finisce sotto»', () => {
    expect(read([stripRow('equity', 78, 64, 70), stripRow('bonds', 22, 24, 25)], 1, 2)).toBe('A fine piano 1 classe su 2 è in banda: Azioni finisce sotto.');
  });

  it('counts only the classes with a target, and names one held without', () => {
    const rows = [stripRow('equity', 70, 70, 70), stripRow('crypto', 9, 8, 0)];
    const end = { index: 1, month: '2027-01' as const, source: 'projected' as const, byClass: Object.fromEntries(rows.map((row) => [row.assetClass, { currentPct: row.finalPct, targetPct: row.targetPct, driftPp: row.finalPct - row.targetPct, outOfBand: row.endState !== 'in' }])) };
    const { inBand, total } = countInBand(end, ['equity']);
    expect(read(rows, inBand, total)).toBe('A fine piano 1 classe su 1 è in banda. Criptovalute non ha un target.');
  });
});

describe('describePlanModelDifference (D-SP34)', () => {
  it('says weights only when a weight differs', () => {
    expect(describePlanModelDifference(true)).toBe('Il portafoglio modello ha pesi diversi dal piano.');
    expect(describePlanModelDifference(false)).toBe('Il portafoglio modello ha gli stessi pesi del piano, ma altri gruppi o altri strumenti da comprare.');
  });
});

describe('describeModelOutcome (§ 5.6)', () => {
  const at = (inBand: number) => ({ inBand, total: 5 });
  it('more, as many and fewer classes in band with the model’s weights', () => {
    expect(describeModelOutcome(at(2), at(4))).toBe('Con i suoi pesi, a fine piano 4 classi su 5 sono in banda.');
    expect(describeModelOutcome(at(2), at(2))).toBe('Con i suoi pesi le classi in banda a fine piano restano 2 su 5.');
    expect(describeModelOutcome(at(3), at(1))).toBe('Con i suoi pesi le classi in banda a fine piano scendono da 3 a 1.');
  });
});

describe('describeDriftReading', () => {
  it('the start of a running plan is «avvio», never «oggi»', () => {
    const start = { index: 0, month: 'baseline' as const, source: 'measured' as const, byClass: {} };
    expect(describeDriftReading(start, { type: 'rule525' }, true).when).toBe('avvio');
    expect(describeDriftReading(start, { type: 'rule525' }).when).toBe('oggi');
  });
});

describe('describeAccumulationOutcomeFooter', () => {
  it('names the worst drift and the residual', () => {
    const text = narrativeToText(
      describeAccumulationOutcomeFooter({ maxDrift: { label: 'CL2', deltaPp: 0.8 }, residualEur: 214 }),
    );
    expect(text).toBe(`A fine piano: scostamento massimo +0,8 pp su CL2 · liquidità residua ${eur(214)}`);
  });

  it('case 40: one that ends below its weight reads with a minus', () => {
    const text = narrativeToText(describeAccumulationOutcomeFooter({ maxDrift: { label: 'A', deltaPp: -40.91 }, residualEur: 0 }));
    expect(text).toMatch(/scostamento massimo [−-]40,9 pp su A/);
  });

  it('states plainly when nothing is measurably off', () => {
    const text = narrativeToText(describeAccumulationOutcomeFooter({ maxDrift: null, residualEur: 0 }));
    expect(text).toContain('nessuno scostamento misurabile');
  });
});

describe('describeMonthsBarCaption', () => {
  it('names the start, the progress and the end month', () => {
    expect(
      describeMonthsBarCaption({ startMonth: '2026-10', endMonth: '2027-09', closedCount: 2, totalMonths: 12 }),
    ).toBe('ott 2026 · 2 di 12 rate chiuse · set 2027');
  });
});

describe('describeMeasuredOn', () => {
  it('formats a DD/MM/YYYY date', () => {
    expect(describeMeasuredOn(new Date(2027, 0, 10))).toBe('misurato il 10/01/2027');
  });
});

describe('the secondary modals’ eyebrow', () => {
  it('names the plan for a secondary modal', () => {
    expect(describeAccumuloModalEyebrow('Il mio piano')).toBe('Accumulo · Il mio piano');
  });

});

describe('editor warnings — the Italian singular/plural agreement', () => {
  it('names a single unpriced position with singular agreement', () => {
    expect(describeUnpricedWarning(['NTSG'])).toBe(
      'NTSG non ha un prezzo disponibile: non riceve acquisti finché non lo aggiorni.',
    );
  });

  it('names several unpriced positions with plural agreement and the Italian serial list', () => {
    expect(describeUnpricedWarning(['NTSG', 'VWCE', 'CL2'])).toBe(
      'NTSG, VWCE e CL2 non hanno un prezzo disponibile: non ricevono acquisti finché non li aggiorni.',
    );
  });

  it('states the coverage share of an underfunded plan', () => {
    expect(describeInsufficientLiquidityWarning(62)).toContain('copre il 62%');
    expect(describeInsufficientLiquidityWarning(82.6)).toContain('copre l’83%');
  });
});

describe('Comma Rule — every currency and percentage figure is Italian, never toFixed', () => {
  it('never prints a toFixed-style dot decimal right before a "%" or "pp" unit', () => {
    // The Italian THOUSANDS dot ("1.234,56 €") is always followed by three more digits, never
    // directly by a unit — so this targets only the `toFixed` shape a stray `.toFixed()` would
    // produce ("12.34%", "1.2 pp"), without false-positiving on legitimate grouping.
    const samples = [
      narrativeToText(describeAccumulationDraft({ totalEur: 1234567.5, months: 4, startMonth: '2026-03' })),
      narrativeToText(
        describeAccumulationActive({
          monthKey: '2026-04',
          installmentTotalEur: 1234.56,
          lineCount: 2,
          executedCount: 1,
          todoCount: 1,
          furthestDrift: { label: 'X', deltaPp: 1.23 },
        }),
      ),
      (() => {
        return describeClassStripItem(stripRow('equity', 58.25, 55.05, 55.5)).spoken;
      })(),
      formatSignedPp(1.23),
    ];
    for (const text of samples) {
      expect(text).not.toMatch(/\d\.\d{1,2}(%| pp)/);
    }
  });

  it('formats a percentage figure with comma decimals via formatPercentageIt, never toFixed', () => {
    const item = describeClassStripItem(stripRow('equity', 58.25, 55.5, 55.5));
    expect(item.today).toBe(formatPercentageIt(58.25, 1));
    expect(item.target).toContain(formatPercentageIt(55.5, 1));
  });

  it('formats a currency figure through cachedFormatCurrencyEUR, never a hand-rolled dot decimal', () => {
    const text = narrativeToText(describeAccumulationDraft({ totalEur: 1234.5, months: 4, startMonth: '2026-03' }));
    expect(text).toContain(eur(1234.5));
    expect(text).not.toContain('1234.50');
  });
});

// ─── RV5: rientro in banda (PT5) ───────────────────────────────────────────
describe('describeBandReentry', () => {
  const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07'];
  const bonds = [-5.0, -4.2, -3.5, -2.9, ...Array.from({ length: 9 }, (_, k) => -2.9 + ((k + 1) * 2.0) / 9)];
  const cash = [12.4, 10.1, 7.8, 5.6, 4.3, 3.0, 1.9, ...Array.from({ length: 6 }, (_, k) => 1.9 - ((k + 1) * 1.4) / 6)];
  const entry = (driftPp: number) => ({ currentPct: 0, targetPct: 20, driftPp, outOfBand: Math.abs(driftPp) > 2 });
  const trajectory = MONTHS.map((month, index) => ({
    index,
    month: month as `${number}-${number}`,
    source: 'projected' as const,
    byClass: {
      equity: entry(0),
      bonds: entry(bonds[index]),
      commodity: entry(0),
      carry: entry(0),
      cash: entry(cash[index]),
    },
  }));
  const band = { type: 'fixed', pp: 2 } as const;

  it('names each class re-entering and the month the whole plan is in band', () => {
    expect(describeBandReentry(trajectory, 4, trajectory[3].byClass)).toBe(
      'Nella banda: Liquidità da gennaio, Obbligazioni da marzo. Da marzo tutto il piano è in banda, se i prezzi restano quelli di oggi.',
    );
  });

  it('counts months for a draft', () => {
    expect(describeBandReentry(trajectory, 4, trajectory[3].byClass, { draft: true })).toBe(
      'Nella banda: Liquidità dal mese 6, Obbligazioni dal mese 8. Dal mese 8 tutto il piano è in banda, se i prezzi restano quelli di oggi.',
    );
  });

  it('says so when every class is already in band, and when one never comes back', () => {
    expect(describeBandReentry(trajectory, 12, trajectory[12].byClass)).toBe('Tutte le classi sono già in banda.');
    const stuck = trajectory.map((point) => ({ ...point, byClass: { ...point.byClass, bonds: entry(-3) } }));
    expect(describeBandReentry(stuck, 4, stuck[3].byClass)).toContain('resta fuori banda fino alla fine del piano.');
  });

  it('reads one point as «quando · classe ±pp»', () => {
    const reading = describeDriftReading(trajectory[3], band);
    expect(reading.when).toBe('ottobre 2026 · previsto');
    expect(reading.items.find((item) => item.label === 'Liquidità')).toEqual({ label: 'Liquidità', text: 'Liquidità +5,6 pp', outOfBand: true });
  });
});
