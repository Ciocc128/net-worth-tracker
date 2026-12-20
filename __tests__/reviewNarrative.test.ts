/**
 * RC2 — the words of the review and the verdict with the calendar (doc/ribilanciamento-2027/revisione-trimestrale.md
 * § 5.9, sketches P-C1). The portfolio is the sketches' (see rebalanceReview.test.ts), invented.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import { compareAllocations } from '@/lib/utils/allocationComparison';
import { buildRebalanceReview } from '@/lib/utils/rebalanceReview';
import {
  describeCashLeft,
  describeDueReview,
  describeDueReviewSentence,
  describeEmailReviewDue,
  describeLossesAfterSales,
  describeReviewCadence,
  describeReviewCashLine,
  describeReviewLossesRow,
  describeSavedOrderState,
  describeSavedReviewHead,
  describeNextReview,
  describeReviewHead,
  describeReviewOrder,
  describeReviewOrdersBrief,
  needsExecutionOrderNote,
} from '@/lib/utils/reviewNarrative';
import { reviewStatus } from '@/lib/utils/reviewCalendar';
import { buildClassBandRows, type ClassGap } from '@/lib/utils/allocazioneSummary';
import { buildAllocazioneVerdict, describeRebalanceRule } from '@/lib/utils/allocazioneNarrative';
import { narrativeToText } from '@/lib/utils/narrative';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';
import type { Asset, AssetAllocationTarget } from '@/types/assets';

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

function makeAsset(id: string, overrides: Partial<Asset>): Asset {
  return {
    id, userId: 'u1', ticker: id, name: id, type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: 1, currentPrice: 100,
    averageCost: 100, taxRate: 26, lastPriceUpdate: new Date(0), createdAt: new Date(0), updatedAt: new Date(0), ...overrides,
  };
}

const RULE: RebalanceRule = { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 };
const ASSETS = [
  makeAsset('AZ', { quantity: 144, currentPrice: 100, averageCost: 80 }),
  makeAsset('AZ2', { quantity: 180, currentPrice: 200, averageCost: 150, leverageRatio: 2 }),
  makeAsset('OBB', { assetClass: 'bonds', quantity: 240 }),
  makeAsset('TRD', { assetClass: 'trendFollowing', quantity: 540, currentPrice: 40, averageCost: 40 }),
  makeAsset('ORO', { assetClass: 'commodity', quantity: 312, currentPrice: 50, averageCost: 40, taxTreatment: 'other' }),
  makeAsset('CRY', { assetClass: 'carry', quantity: 336, currentPrice: 25, averageCost: 25 }),
];
const TARGETS: AssetAllocationTarget = {
  equity: { targetPercentage: 70 }, bonds: { targetPercentage: 20 }, trendFollowing: { targetPercentage: 20 }, commodity: { targetPercentage: 10 }, carry: { targetPercentage: 10 },
};
const allocation = compareAllocations(ASSETS, TARGETS);
const result = buildRebalanceReview({
  date: '2027-03-31',
  cashInEur: 3000,
  rule: RULE,
  allocation,
  assets: ASSETS,
  model: { weights: [['AZ', 10], ['AZ2', 30], ['OBB', 20], ['TRD', 20], ['ORO', 10], ['CRY', 10]].map(([assetId, targetPercentage]) => ({ assetId: assetId as string, targetPercentage: targetPercentage as number })) },
  losses: [{ id: 'r2023', year: 2023, amountEur: 300 }],
  activePlan: null,
  deps: { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice },
});
const ctx = { date: '2027-03-31', rule: RULE, labelOf: (id: string) => id };

describe('the words of the review', () => {
  it('reads the head as the sketch does', () => {
    expect(plain(narrativeToText(describeReviewHead(result, ctx)))).toBe(
      'Revisione del 31 marzo con la regola 5/25, «Taglia il sovrappeso»: vendi 2.100 € di ORO per riportare le materie prime a metà banda, con 31 € di imposte stimate dopo 300 € di zainetto; poi compri CRY e TRD con 5.069 €. Nessun\'altra classe è sopra la banda.',
    );
  });

  it('reads each order with its quantity, its reason and its tax', () => {
    const [sell, first, second] = result.orders;
    const sellWords = describeReviewOrder(sell, ctx);
    expect(plain(sellWords.quantityLine)).toBe('42 quote × 50 € · ETC, azione, obbligazione');
    expect(plain(sellWords.reasonLine)).toBe('Materie Prime 13,0% → 11,3% · imposte stimate 31,20 € (zainetto usato 300 €)');
    expect(sellWords.accessibleName).toBe('vendi 42 quote di ORO');
    expect(plain(describeReviewOrder(first, ctx, 0).reasonLine)).toBe('il più sotto il suo peso: 7,0% → 10,0% (modello 10%)');
    expect(plain(describeReviewOrder(second, ctx, 1).reasonLine)).toBe('secondo più sotto: 18,0% → 18,5% (modello 20%)');
  });

  it('asks to execute in order when the carry-forward is used, and says what stays on the account', () => {
    expect(needsExecutionOrderNote(result)).toBe(true);
    expect(plain(describeCashLeft(result) ?? '')).toBe('Restano 33,80 € sul conto: vanno alla prossima revisione.');
    expect(describeReviewOrdersBrief(result, (id) => id)).toBe('vendi ORO, compra CRY e TRD');
  });
});

describe('the verdict with the calendar (criterion 12)', () => {
  // Materie prime 13% on 10 ± 2,5: above, «Taglia il sovrappeso».
  const gaps: ClassGap[] = [
    { assetClass: 'commodity', label: 'Materie prime', currentPercentage: 13, targetPercentage: 10, differencePp: 3, differenceValue: 3600, currentValue: 15600, action: 'VENDI', dormant: false },
  ];
  const bandRows = buildClassBandRows({ gaps, band: RULE.band, rule: RULE, marketValue: 120000 });
  const base = { hasAssets: true, excludedValue: 0, bandRows, rule: RULE, leverage: null, nextMoney: null, orphans: [] };

  it('names the month of the next review: on 10 May, the end of June', () => {
    const status = reviewStatus('2027-05-10', 'quarter', null);
    expect(describeNextReview(status)).toBe('fine giugno');
    expect(buildAllocazioneVerdict({ ...base, review: { status } }).headline).toBe('Materie prime sopra la banda: vendita alla revisione di fine giugno.');
  });

  it('yearly: on 10 May, the end of December', () => {
    const status = reviewStatus('2027-05-10', 'year', null);
    expect(buildAllocazioneVerdict({ ...base, review: { status } }).headline).toBe('Materie prime sopra la banda: vendita alla revisione di fine dicembre.');
  });

  it('a due review takes the headline, with its orders', () => {
    const status = reviewStatus('2027-03-31', 'quarter', null);
    expect(describeDueReview(status)).toBe('Revisione di marzo da fare');
    const verdict = buildAllocazioneVerdict({ ...base, review: { status, ordersBrief: 'vendi ORO, compra CRY e TRD' } });
    expect(verdict.headline).toBe('Revisione di marzo da fare: vendi ORO, compra CRY e TRD.');
    expect(verdict.tone).toBe('warning');
  });

  it('without the calendar the headline is RB1\'s', () => {
    expect(buildAllocazioneVerdict(base).headline).toBe('Materie prime sopra la banda: vendita alla prossima revisione.');
  });
});

describe('RC3 — the review on screen', () => {
  it('the carry-forward row of the proposal: total, the broker\'s date, what expires this year, who uses it', () => {
    // Zainetto 300 € del 2023, scade il 31/12/2027 (2023 + 4); la vendita di ORO ne usa 300 € = tutto.
    const row = describeReviewLossesRow({ rows: [{ year: 2023, amountEur: 300 }], asOf: '2027-03-28', date: '2027-03-31', users: [{ label: 'ORO', usedEur: 300 }] });
    expect(plain(narrativeToText(row.title))).toBe('Zainetto fiscale 300 €');
    expect(plain(narrativeToText(row.detail))).toBe('dal broker il 28/03/2027 · 300 € scadono il 31/12/2027 · la vendita di ORO li usa tutti');
  });

  it('the carry-forward row: a partial use names the euro, an empty one says it is not entered', () => {
    const partial = describeReviewLossesRow({ rows: [{ year: 2025, amountEur: 500 }], asOf: null, date: '2027-03-31', users: [{ label: 'ORO', usedEur: 200 }] });
    expect(plain(narrativeToText(partial.detail))).toBe('la vendita di ORO ne usa 200 €');
    const none = describeReviewLossesRow({ rows: [], asOf: null, date: '2027-03-31', users: [] });
    expect(narrativeToText(none.title)).toBe('Zainetto fiscale: non inserito');
  });

  it('the account line and the confirmed head', () => {
    expect(plain(narrativeToText(describeReviewCashLine('Conto broker', 3000)))).toBe('Sul Conto broker ci sono 3.000 €');
    const orders = [{ status: 'executed' }, { status: 'todo' }, { status: 'todo' }];
    expect(narrativeToText(describeSavedReviewHead({ date: '2027-03-31', orders }))).toBe(
      "Revisione del 31 marzo confermata: 1 ordine su 3 eseguito. Registra gli altri nell'ordine della lista.",
    );
    expect(narrativeToText(describeSavedReviewHead({ date: '2027-03-31', orders: [{ status: 'todo' }, { status: 'todo' }] }))).toBe(
      "Revisione del 31 marzo confermata: 0 ordini su 2 eseguiti. Registrali nell'ordine della lista, uno alla volta.",
    );
    expect(describeSavedOrderState({ side: 'sell', status: 'executed', executedAt: '2027-03-31' })).toBe('eseguita il 31/03');
    expect(describeSavedOrderState({ side: 'buy', status: 'skipped', executedAt: '2027-04-02' })).toBe('saltato il 02/04');
    expect(describeSavedOrderState({ side: 'buy', status: 'todo' })).toBeNull();
  });

  it('after the sales the carry-forward proposes the estimate: «dopo la vendita di ORO dovrebbe essere 0 €»', () => {
    expect(plain(narrativeToText(describeLossesAfterSales(['ORO'], 0)))).toBe('dopo la vendita di ORO dovrebbe essere 0 €: controlla sul broker');
    expect(plain(narrativeToText(describeLossesAfterSales(['Y', 'G'], 80)))).toBe('dopo le vendite di Y e G dovrebbe essere 80 €: controlla sul broker');
  });

  it('the due verdict says what the review does, with the money of the account (sketch «revisione dovuta»)', () => {
    // 42 ORO a 50 € = 2.100 €; liquidità 3.000 € dal Conto broker.
    expect(plain(narrativeToText(describeDueReviewSentence(result, { labelOf: (id) => id, accountName: 'Conto broker' })))).toBe(
      'La revisione vende 42 quote di ORO (2.100 €) e investe il ricavato con i 3.000 € del Conto broker. Apri la revisione negli Ordini.',
    );
    const status = reviewStatus('2027-03-31', 'quarter', null);
    const gaps: ClassGap[] = [
      { assetClass: 'commodity', label: 'Materie prime', currentPercentage: 13, targetPercentage: 10, differencePp: 3, differenceValue: 3600, currentValue: 15600, action: 'VENDI', dormant: false },
    ];
    const bandRows = buildClassBandRows({ gaps, band: RULE.band, rule: RULE, marketValue: 120000 });
    const verdict = buildAllocazioneVerdict({
      hasAssets: true, excludedValue: 0, bandRows, rule: RULE, leverage: null, nextMoney: null, orphans: [],
      review: { status, ordersBrief: 'vendi ORO, compra CRY e TRD', dueSentence: describeDueReviewSentence(result, { labelOf: (id) => id, accountName: 'Conto broker' }) },
    });
    expect(plain(narrativeToText(verdict.sentence))).toContain('Apri la revisione negli Ordini.');
    // The due sentence rides in the lead: the phone's first screen carries it.
    expect(plain(narrativeToText(verdict.sentence.slice(0, verdict.leadLength ?? verdict.sentence.length)))).toContain('La revisione vende 42 quote di ORO');
  });

  it('the cadence under the pill and the rule\'s last clause (D-RC14)', () => {
    expect(plain(narrativeToText(describeReviewCadence('quarter', reviewStatus('2027-01-10', 'quarter', '2026-12-31'))))).toBe(
      'Rivedi a fine marzo, giugno, settembre e dicembre. Prossima revisione: 31 marzo 2027.',
    );
    expect(plain(narrativeToText(describeReviewCadence('year', reviewStatus('2027-05-10', 'year', null))))).toBe('Rivedi a fine dicembre. Prossima revisione: 31 dicembre 2027.');
    expect(narrativeToText(describeRebalanceRule(RULE))).toMatch(/Rivedi ogni trimestre\.$/);
    expect(narrativeToText(describeRebalanceRule({ ...RULE, reviewEvery: 'month' }))).toMatch(/Rivedi ogni mese\.$/);
  });

  it('the monthly email says it in the month of the due period only (§ 5.9)', () => {
    // March's email, built on 1 April 2027 (grace days of Q1), no review confirmed → due.
    expect(describeEmailReviewDue(reviewStatus('2027-04-01', 'quarter', null), 2027, 3)).toBe('Revisione di marzo: da fare');
    // February's email, built on 1 March: Q1 not due yet.
    expect(describeEmailReviewDue(reviewStatus('2027-03-01', 'quarter', null), 2027, 2)).toBeNull();
    // A review confirmed on 31 March covers Q1.
    expect(describeEmailReviewDue(reviewStatus('2027-04-01', 'quarter', '2027-03-31'), 2027, 3)).toBeNull();
  });
});
