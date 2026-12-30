/**
 * Bilanciamento beside an active plan (doc/accumulo-semplice/README.md § 6, D-SP7): the title says whether the plan is
 * enough, Per classe where it leaves each class. Band 5/25; Azioni 70 (65–75), Trend 20 (15–25), Carry 10 (7,5–12,5).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import type { AssetClass } from '@/types/assets';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';
import { buildClassBandRows, isActingCure, type ClassGap, type PlanEnd } from '@/lib/utils/allocazioneSummary';
import { buildAllocazioneVerdict, describeClassCure, describeClasses, describePerClasseFooter, describePlanBuys, type AllocazioneVerdictInput } from '@/lib/utils/allocazioneNarrative';
import { describeIdleReviewHead } from '@/lib/utils/reviewNarrative';
import type { ReviewResult } from '@/lib/utils/rebalanceReview';
import { narrativeToText, type Narrative } from '@/lib/utils/narrative';

const RULE: RebalanceRule = { band: { type: 'rule525' }, method: 'excessOnly' };
const CLASSES = { equity: ['Azioni', 70], trendFollowing: ['Trend Following', 20], carry: ['Carry', 10] } as const;
type Key = keyof typeof CLASSES;
const plain = (narrative: Narrative | null) => narrativeToText(narrative ?? []).replace(/[\u00a0\u202f]/g, ' ');

/** Each class today and at the end of the plan (March 2028); `end` absent = no active plan. */
function rowsOf(today: Record<Key, number>, end?: Record<Key, number>, effect: { reentries?: Partial<Record<Key, '2027-03' | '2027-05'>>; endsBelow?: Key[] } = {}, rule = RULE) {
  const gaps = (Object.keys(CLASSES) as Key[]).map((key): ClassGap => {
    const [label, target] = CLASSES[key];
    return { assetClass: key, label, currentPercentage: today[key], targetPercentage: target, differencePp: today[key] - target, differenceValue: 0, currentValue: today[key] * 1000, action: 'OK', dormant: false };
  });
  const byClass: PlanEnd['byClass'] = {};
  if (end) for (const key of Object.keys(CLASSES) as Key[]) byClass[key as AssetClass] = { currentPct: end[key], targetPct: CLASSES[key][1], driftPp: end[key] - CLASSES[key][1], outOfBand: false };
  return buildClassBandRows({ gaps, band: rule.band, rule, marketValue: 100000, ...effect, ...(end ? { end: { month: '2028-03', byClass } } : {}) });
}
const verdict = (bandRows: ReturnType<typeof rowsOf>, extra: Partial<AllocazioneVerdictInput> = {}) =>
  buildAllocazioneVerdict({ hasAssets: true, excludedValue: 0, bandRows, rule: RULE, leverage: null, nextMoney: null, orphans: [], ...extra });

describe('the title beside an active plan', () => {
  const LOW = { equity: 72, trendFollowing: 12.9, carry: 5 };

  it('the plan is not enough: where it leaves the classes, then what the model would do', () => {
    const v = verdict(rowsOf(LOW, { equity: 74, trendFollowing: 12.7, carry: 6.5 }), { withModel: { plan: { inBand: 1, total: 3 }, model: { inBand: 3, total: 3 } } });
    expect(v.headline).toBe('Carry e Trend Following sotto la banda: il piano non basta.');
    expect(v.tone).toBe('warning');
    expect(plain(v.sentence)).toBe(
      'Con le rate di oggi, a marzo 2028 il Carry è al 6,5% (target 10%) e il Trend Following al 12,7% (target 20%). Con i pesi del portafoglio modello, a fine piano 3 classi su 3 sono in banda.',
    );
    expect(plain(v.sentence.slice(0, v.leadLength))).toMatch(/target 20%\)\.$/);
  });

  it('the plan is enough: the month is the last class’s', () => {
    const v = verdict(rowsOf(LOW, { equity: 70, trendFollowing: 20, carry: 10 }, { reentries: { trendFollowing: '2027-05', carry: '2027-03' } }));
    expect(v.headline).toBe('Carry e Trend Following sotto la banda: il piano le riporta in banda da maggio 2027.');
    expect(v.tone).toBe('neutral');
    expect(plain(v.sentence)).toContain('rientra in banda con il piano da marzo 2027');
  });

  it('one comes back and one does not: it is not enough, and both are said', () => {
    const v = verdict(rowsOf(LOW, { equity: 70, trendFollowing: 12.7, carry: 10 }, { reentries: { carry: '2027-03' } }));
    expect(v.headline).toContain('il piano non basta');
    expect(plain(v.sentence)).toContain('il Trend Following è al 12,7% (target 20%).');
    expect(plain(v.sentence)).toContain('rientra in banda con il piano da marzo 2027');
  });

  it('case 6: in band today and above at the end, the title names it', () => {
    const v = verdict(rowsOf({ equity: 72, trendFollowing: 18, carry: 10 }, { equity: 78.7, trendFollowing: 16, carry: 8 }));
    expect(v.headline).toBe('Tutte le classi sono in banda, ma il piano porta Azioni sopra.');
    expect(plain(v.sentence)).toBe('Con le rate di oggi, a marzo 2028 le azioni sono al 78,7% (target 70%).');
  });

  it('above today and still above at the end: the sale of the review stays in the sentence', () => {
    const v = verdict(rowsOf({ equity: 80, trendFollowing: 16, carry: 8 }, { equity: 77, trendFollowing: 17, carry: 8 }));
    expect(v.headline).toBe('Azioni sopra la banda: il piano non basta.');
    // 80 − (70 + 2,5) = 7,5 points of 100.000 €.
    expect(plain(v.sentence)).toContain('alla revisione si vende fino a metà banda, 7.500 € di esposizione');
  });

  it('case 20: above today and under at the end, never a sale', () => {
    const rows = rowsOf({ equity: 78, trendFollowing: 16, carry: 8 }, { equity: 64, trendFollowing: 24, carry: 12 }, { endsBelow: ['equity'] });
    expect(plain(verdict(rows).sentence)).toContain('conviene cambiare il piano, non vendere');
    expect(describeClassCure(rows[0], RULE)).toBe('non si vende, si cambia il piano · con il piano: 64,0% a marzo 2028, sotto la banda');
  });

  it('without a plan nothing changes', () => {
    const v = verdict(rowsOf(LOW));
    expect(v.headline).toBe('Carry e Trend Following sotto la banda: le correggono i versamenti.');
    expect(plain(describeClasses(rowsOf(LOW)))).toContain('la correggono i versamenti');
  });
});

describe('Per classe beside an active plan', () => {
  it('counts the classes out of band and writes under each the weight at the end of the plan', () => {
    const rows = rowsOf({ equity: 72, trendFollowing: 12.9, carry: 5 }, { equity: 74, trendFollowing: 12.7, carry: 10 }, { reentries: { carry: '2027-03' } });
    expect(plain(describeClasses(rows))).toBe('Due classi su tre sono fuori banda. Sotto ognuna trovi dove la porta il piano.');
    const cure = (key: Key) => describeClassCure(rows.find((row) => row.assetClass === key)!, RULE);
    expect(cure('trendFollowing')).toBe('con il piano: 12,7% a marzo 2028');
    expect(cure('carry')).toBe('rientra con il piano da marzo 2027, 10,0% a fine piano');
    expect(cure('equity')).toBe('');
  });

  it('a class below the band is the plan’s to buy, whatever the saved method', () => {
    const [row] = rowsOf({ equity: 72, trendFollowing: 12.9, carry: 9 }, { equity: 74, trendFollowing: 12.7, carry: 9 }, {}, { band: { type: 'rule525' }, method: 'trade' });
    expect(row.cure).toBe('planShort');
    expect(isActingCure(row.cure)).toBe(false);
  });

  it('names a class in band today that the plan takes out', () => {
    const rows = rowsOf({ equity: 72, trendFollowing: 18, carry: 10 }, { equity: 78.7, trendFollowing: 16, carry: 8 });
    expect(plain(describeClasses(rows))).toBe('Oggi nessuna classe è fuori banda. Azioni è in banda oggi, ma il piano la porta fuori.');
    expect(describeClassCure(rows.find((row) => row.assetClass === 'equity')!, RULE)).toBe('con il piano: 78,7% a marzo 2028, sopra la banda');
  });

  it('the footer', () => {
    expect(describePerClasseFooter(RULE.band, 'excessOnly', true)).toContain('quelle sotto si correggono comprando.');
    expect(describePerClasseFooter(RULE.band, 'excessOnly')).toContain('quelle sotto le correggono i versamenti.');
  });
});

describe('Ordini beside an active plan', () => {
  const review = (skipped: ReviewResult['skipped']) => ({ orders: [], skipped }) as unknown as ReviewResult;

  it('says when the review is, and why nothing is for sale', () => {
    expect(plain(describeIdleReviewHead(review([]), '2026-12-31', RULE))).toBe("Prossima revisione 31 dicembre. Oggi non c'è niente da vendere: nessuna classe è sopra la banda.");
    // N5: while another band is being tried, the band meant is the rule's.
    expect(plain(describeIdleReviewHead(review([]), '2026-12-31', RULE, { onTrial: true }))).toContain('nessuna classe è sopra la banda della tua regola.');
    expect(plain(describeIdleReviewHead(review([{ assetClass: 'equity', why: 'reenter' }]), '2026-12-31', RULE))).toBe(
      "Prossima revisione 31 dicembre. Oggi non c'è niente da vendere. Azioni rientrano con il piano di accumulo: nessuna vendita.",
    );
  });

  it('the purchases are the installment’s', () => {
    const pac = { monthTotalEur: 2500, instrumentCount: 4, monthLabel: 'dicembre', allClosed: false };
    expect(plain(describePlanBuys(pac))).toBe('Agli acquisti pensa il piano, con la rata di dicembre da 2.500 €. «Soldi in più» serve solo per una somma che il piano non conosce.');
    expect(plain(describePlanBuys({ ...pac, allClosed: true }))).toContain('la rata di dicembre è chiusa.');
  });
});
