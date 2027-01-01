/**
 * The email's Allocazione through its real reads (`buildPeriodEmailData` on an in-memory Firestore), review of Codex,
 * 1 January 2027 (doc/specs/vendite-bilanciamento.md § 7): a read that fails must never turn into a sale.
 * Portfolios of 20.000 € on a December 2026 snapshot, targets 50/50, band ±5, «Taglia il sovrappeso» unless said.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
import { adminDb, fake } from './helpers/adminFake';
import { buildEmailPortfolioSections, buildPeriodEmailData } from '@/lib/server/monthlyEmailService';
import { describeClasses } from '@/lib/utils/allocazioneNarrative';
import { narrativeToText } from '@/lib/utils/narrative';

interface Holding {
  id: string;
  assetClass: 'equity' | 'bonds';
  euro: number;
  /** The period-end price of a share, in euro. */
  price: number;
  asset?: Record<string, unknown>;
}

const E = (euro: number): Holding => ({ id: 'A', assetClass: 'equity', euro, price: 100 });
const O = (euro: number): Holding => ({ id: 'O', assetClass: 'bonds', euro, price: 100 });

function seed(holdings: Holding[], settings: Record<string, unknown> = {}) {
  for (const { id, assetClass, euro, price, asset } of holdings) {
    fake.set(`assets/${id}`, { userId: 'u1', ticker: id, name: id, type: 'etf', assetClass, currency: 'EUR', quantity: euro / price, currentPrice: price, ...asset });
  }
  const total = holdings.reduce((sum, { euro }) => sum + euro, 0);
  fake.set('monthly-snapshots/dec', {
    userId: 'u1', year: 2026, month: 12, totalNetWorth: total, liquidNetWorth: total, byAssetClass: {},
    byAsset: holdings.map(({ id, euro, price }) => ({ assetId: id, ticker: id, name: id, quantity: euro / price, price, totalValue: euro })),
  });
  fake.set('assetAllocationTargets/u1', {
    targets: { equity: { targetPercentage: 50 }, bonds: { targetPercentage: 50 } },
    rebalanceRule: { band: { type: 'fixed', pp: 5 }, method: 'excessOnly' },
    ...settings,
  });
}

const openReview = { userId: 'u1', date: '2026-12-20', status: 'open', orders: [{ seq: 1, side: 'sell', assetId: 'A', quantity: 20, priceEur: 100, amountEur: 2000, status: 'todo', reason: { kind: 'sellToHalfBand', assetClass: 'equity', fromPct: 65, toPct: 55 } }] };

/** The reading of the tile and the allocation block of the prompt. `failing`: the collections whose read fails. */
async function email(...failing: string[]) {
  const collection = adminDb.collection;
  vi.spyOn(adminDb, 'collection').mockImplementation(((name: string) => {
    if (failing.includes(name)) throw new Error(`UNAVAILABLE: ${name}`);
    return collection(name);
  }) as typeof collection);
  const data = (await buildPeriodEmailData('u1', 2026, 12))!;
  const clean = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
  const prompt = clean(buildEmailPortfolioSections(data).join('\n'));
  return { allocation: data.allocation, reviewDue: data.reviewDue, reading: clean(narrativeToText((data.allocation && describeClasses(data.allocation.bandRows, data.allocation.untargeted)) ?? [])), prompt };
}

const UNVERIFIED = 'Azioni è sopra la banda: se c\'è da vendere lo dice Ordini.';

beforeEach(() => {
  fake.reset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the reads that succeed', () => {
  it('announces the sale of the engine: (65 − 50 − 2,5)% × 20.000 = 2.500 €, 25 shares', async () => {
    seed([E(13000), O(7000)]);
    const { reading, prompt } = await email();
    expect(reading).toContain('Azioni è sopra la banda: alla revisione si vende fino a metà banda.');
    expect(prompt).toContain('alla revisione: 2.500 € di esposizione');
  });

  it('announces the order of the confirmed review', async () => {
    seed([E(13000), O(7000)]);
    fake.set('rebalanceReviews/r1', openReview);
    expect((await email()).reading).toContain('la revisione confermata vende 2.000 €, da registrare');
  });
});

describe('B1: a cost in dollars', () => {
  it('is not read as euro: an unknown cost does not make the instrument a loss', async () => {
    // B: one share worth 3.000 €, native cost 3.400 USD and no euro cost. Read as 3.400 €, B was «in loss», went first, and
    // one share is over the 2.500 € to cut: no sale. With its cost unknown A (cost 90 €) goes first: 25 shares.
    seed([
      { ...E(10000), asset: { averageCost: 90, averageCostEur: 90, taxRate: 26 } },
      { id: 'B', assetClass: 'equity', euro: 3000, price: 3000, asset: { currency: 'USD', currentPrice: 3600, currentPriceEur: 3000, averageCost: 3400, taxRate: 26 } },
      O(7000),
    ]);
    const { reading, prompt } = await email();
    expect(reading).toContain('Azioni è sopra la banda: alla revisione si vende fino a metà banda.');
    expect(prompt).toContain('alla revisione: 2.500 € di esposizione');
  });
});

describe('B2: the model portfolio', () => {
  const holdings = [E(10000), { id: 'B', assetClass: 'equity' as const, euro: 3000, price: 3000 }, O(7000)];
  beforeEach(() => {
    seed(holdings);
    // B is outside the model: it goes first, and one share (3.000 €) is over the 2.500 € to cut.
    fake.set('modelPortfolios/u1', { userId: 'u1', weights: [{ assetId: 'A', targetPercentage: 50 }, { assetId: 'O', targetPercentage: 50 }] });
  });

  it('decides whether there is a sale', async () => {
    expect((await email()).reading).toContain('nessuna vendita');
  });

  it('read badly, leaves the sale unsaid', async () => {
    const { reading, prompt } = await email('modelPortfolios');
    expect(reading).toContain(UNVERIFIED);
    expect(prompt).not.toContain('2.500 €');
  });

  it('read badly, does not hide a confirmed order', async () => {
    fake.set('rebalanceReviews/r1', openReview);
    expect((await email('modelPortfolios')).reading).toContain('la revisione confermata vende 2.000 €, da registrare');
  });
});

describe('B3: the reviews', () => {
  it('read badly, leave the sale unsaid instead of proposing a new one', async () => {
    seed([E(13000), O(7000)]);
    fake.set('rebalanceReviews/r1', openReview);
    const { reading, prompt } = await email('rebalanceReviews');
    expect(reading).toContain(UNVERIFIED);
    expect(prompt).not.toContain('2.500 €');
  });
});

describe('B4: the settings', () => {
  const contributionsOnly = { rebalanceRule: { band: { type: 'fixed', pp: 5 }, method: 'contributionsOnly' } };

  it('read badly, leave the allocation out: neither the targets nor the rule are known', async () => {
    seed([E(14000), O(6000)], contributionsOnly);
    const { allocation, reviewDue, prompt } = await email('assetAllocationTargets');
    expect(allocation).toBeNull();
    expect(reviewDue).toBeNull();
    expect(prompt).toContain('Non calcolabile per questo periodo');
  });

  it('with targets from the goals, unread goals leave it out too', async () => {
    seed([E(14000), O(6000)], { goalBasedInvestingEnabled: true, goalDrivenAllocationEnabled: true });
    expect((await email('goalBasedInvesting')).allocation).toBeNull();
  });

  it('with targets written by hand, unread goals change nothing', async () => {
    seed([E(14000), O(6000)], contributionsOnly);
    expect((await email('goalBasedInvesting')).reading).toContain('la diluiscono i versamenti');
  });
});
