import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { allowUser } from './lib/allowUser';
import { rebuildExpenseTotalsFor } from './lib/rebuildExpenseTotals';
if (!process.env.FIRESTORE_EMULATOR_HOST) process.exit(1);
const db = getFirestore(initializeApp({ projectId: 'demo-net-worth' }));
const auth = getAuth();
const now = new Date();
// id, name, type, class, qty, price, pmc, owner
type A = [string, string, string, string, number, number, number | null, string?];
const ALL: A[] = [
  ['VWCE.DE', 'Vanguard FTSE All-World', 'etf', 'equity', 320, 125, 96],
  ['CASA', 'Casa di via Roma', 'realestate', 'realestate', 1, 180000, null],
  ['FONDO', 'Fondo Pensione Aperto', 'pensionFund', 'equity', 14500, 1, null, 'm1'],
  ['BTP', 'BTP Valore 2030', 'bond', 'bonds', 150, 101, 98, 'm2'],
  ['SGLD.MI', 'Invesco Physical Gold', 'etf', 'commodity', 40, 310, 205],
  ['BTC', 'Bitcoin', 'crypto', 'crypto', 0.1, 78000, 41000, 'm1'],
  ['AGGH.MI', 'iShares Global Aggregate Bond', 'etf', 'bonds', 2400, 5, 5.2],
  ['EIMI.MI', 'iShares Core MSCI EM IMI', 'etf', 'equity', 260, 36, 30],
  ['DBMFE.PA', 'iMGP DBi Managed Futures', 'etf', 'trendFollowing', 420, 24, 25.5],
  ['CARRY.MI', 'ETF Carry multi-asset', 'etf', 'carry', 300, 21, 20],
  ['ZPRV.DE', 'SPDR MSCI USA Small Cap Value', 'etf', 'equity', 120, 62, 54],
  ['AAPL', 'Apple Inc.', 'stock', 'equity', 25, 190, 140, 'm1'],
  ['ENEL.MI', 'Enel', 'stock', 'equity', 600, 7.5, 6, 'm2'],
  ['BTPI', 'BTP Italia 2028', 'bond', 'bonds', 80, 100, 99, 'm2'],
  ['XEON.MI', 'Xtrackers Overnight Rate', 'etf', 'bonds', 60, 145, 141],
];
const CASH: [string, number, string?][] = [
  ['Conto Corrente', 6400], ['Conto deposito', 12000], ['Conto broker', 1850, 'm1'], ['Conto cointestato', 3200], ['Carta prepagata', 260, 'm2'], ['Buoni pasto', 140, 'm1'], ['Contanti', 180],
];
// asset index sets, cash count, trades [ticker, monthsAgo, day, buy, qty, price]
type T = [string, number, number, boolean, number, number];
const BASE_T: T[] = [
  ['VWCE.DE', 0, 21, true, 6, 125], ['BTP', 0, 11, true, 10, 101], ['VWCE.DE', 1, 20, true, 6, 122], ['BTP', 1, 9, true, 10, 100.5], ['VWCE.DE', 2, 21, true, 6, 119], ['VWCE.DE', 3, 21, true, 6, 117], ['BTP', 4, 10, true, 10, 99], ['VWCE.DE', 4, 20, true, 6, 115],
];
const MANY_T: T[] = [...BASE_T, ['SGLD.MI', 0, 18, true, 2, 308], ['AGGH.MI', 0, 18, true, 100, 5], ['EIMI.MI', 0, 15, true, 14, 36], ['AAPL', 0, 9, false, 5, 189], ['DBMFE.PA', 0, 4, true, 20, 24], ['BTC', 0, 2, false, 0.01, 77000]];
const P: Record<string, { a: string[]; cash: number; t: T[] }> = {
  pochi: { a: ['VWCE.DE', 'BTP', 'FONDO'], cash: 2, t: BASE_T },
  medi: { a: ['VWCE.DE', 'CASA', 'FONDO', 'BTP', 'SGLD.MI', 'BTC', 'AGGH.MI', 'EIMI.MI'], cash: 4, t: MANY_T.filter((t) => !['AAPL', 'DBMFE.PA'].includes(t[0])) },
  molti: { a: ALL.map((x) => x[0]), cash: 7, t: MANY_T },
};
async function one(p: string, members: number) {
  const uid = `patr-${p}${members}`, email = `${uid}@example.com`;
  try { await auth.createUser({ uid, email, password: 'test1234', emailVerified: true }); } catch { await auth.updateUser(uid, { password: 'test1234' }); }
  await allowUser(db, uid, email, 'seed');
  for (const c of ['assets', 'assetTransactions', 'monthly-snapshots', 'expenses', 'expenseCategories']) { const s = await db.collection(c).where('userId', '==', uid).get(); await Promise.all(s.docs.map((d) => d.ref.delete())); }
  const b = db.batch();
  const base = { userId: uid, currency: 'EUR', lastPriceUpdate: now, createdAt: now, updatedAt: now };
  const cfg = P[p]; const vals: { id: string; ticker: string; name: string; cls: string; v: number; q: number; price: number }[] = [];
  for (const [ticker, name, type, cls, q, price, pmc, owner] of ALL.filter((x) => cfg.a.includes(x[0]))) {
    const id = `${uid}-${ticker}`;
    b.set(db.collection('assets').doc(id), { ...base, ticker: type === 'pensionFund' ? '' : ticker, name, type, assetClass: cls, quantity: q, currentPrice: price, ...(pmc ? { averageCost: pmc, averageCostEur: pmc, totalExpenseRatio: type === 'etf' ? 0.2 : undefined } : {}), ...(members === 2 && owner && type !== 'pensionFund' ? { ownerMemberId: owner } : {}), ...(type === 'pensionFund' ? { isLiquid: false, pensionFundDetails: { familyMemberId: 'm1' } } : {}), ...(type === 'realestate' ? { isLiquid: false, isPrimaryResidence: true } : {}) });
    vals.push({ id, ticker, name, cls, v: q * price, q, price });
  }
  CASH.slice(0, cfg.cash).forEach(([name, v, owner], i) => {
    const id = `${uid}-cash${i}`;
    b.set(db.collection('assets').doc(id), { ...base, ticker: 'CASH', name, type: 'cash', assetClass: 'cash', quantity: v, currentPrice: 1, ...(members === 2 && owner ? { ownerMemberId: owner } : {}) });
    vals.push({ id, ticker: 'CASH', name, cls: 'cash', v, q: v, price: 1 });
  });
  cfg.t.forEach(([ticker, ago, day, buy, q, price], i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - ago, Math.min(day, ago ? 28 : now.getDate()), 11);
    b.set(db.collection('assetTransactions').doc(`${uid}-t${i}`), { userId: uid, assetId: `${uid}-${ticker}`, type: buy ? 'buy' : 'sell', date, quantity: q, pricePerUnit: price, priceEur: price, createdAt: date, updatedAt: date });
  });
  b.set(db.collection('assetTransactionsMeta').doc(uid), { userId: uid, migratedAt: now, baselineDate: new Date(2025, 0, 1), migratedAssetCount: 0, averageCostEurBackfilledAt: now, createdAt: now, updatedAt: now });
  b.set(db.collection('users').doc(uid), { userId: uid, email, displayName: 'Marco', createdAt: now });
  b.set(db.collection('assetAllocationTargets').doc(uid), { userId: uid, targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } }, laborIncomeCategoryIds: [`${uid}-c1`], familyMembers: [{ id: 'm1', name: 'Marco' }, { id: 'm2', name: 'Giulia' }].slice(0, members) });
  b.set(db.collection('expenseCategories').doc(`${uid}-c1`), { userId: uid, name: 'Stipendio', type: 'income', subCategories: [], createdAt: now, updatedAt: now });
  b.set(db.collection('expenseCategories').doc(`${uid}-c2`), { userId: uid, name: 'Spese', type: 'variable', subCategories: [], createdAt: now, updatedAt: now });
  b.set(db.collection('expenses').doc(`${uid}-e1`), { userId: uid, type: 'income', categoryId: `${uid}-c1`, categoryName: 'Stipendio', amount: 2500, currency: 'EUR', date: new Date(now.getFullYear(), now.getMonth(), 5), createdAt: now, updatedAt: now });
  b.set(db.collection('expenses').doc(`${uid}-e2`), { userId: uid, type: 'variable', categoryId: `${uid}-c2`, categoryName: 'Spese', amount: -1120, currency: 'EUR', date: new Date(now.getFullYear(), now.getMonth(), 5), createdAt: now, updatedAt: now });
  const W = [0, 0.012, 0.004, 0.021, 0.03, 0.026, 0.041, 0.052, 0.048, 0.063, 0.071, 0.086, 0.082, 0.097, 0.11, 0.118];
  for (let k = 1; k < W.length; k++) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 28);
    const by = vals.map((x) => { const f = x.cls === 'realestate' ? 1 : 1 - W[k]; return { assetId: x.id, ticker: x.ticker, name: x.name, quantity: x.q, price: +(x.price * f).toFixed(4), totalValue: Math.round(x.v * f), cls: x.cls }; });
    const cls: Record<string, number> = {}; by.forEach((x) => { cls[x.cls] = (cls[x.cls] ?? 0) + x.totalValue; });
    const tot = by.reduce((s, x) => s + x.totalValue, 0); const ill = cls.realestate ?? 0;
    b.set(db.collection('monthly-snapshots').doc(`${uid}-${d.getFullYear()}-${d.getMonth() + 1}`), { userId: uid, year: d.getFullYear(), month: d.getMonth() + 1, totalNetWorth: tot, liquidNetWorth: tot - ill, illiquidNetWorth: ill, byAssetClass: cls, byAsset: by.map(({ cls: _c, ...x }) => x), assetAllocation: cls, createdAt: d });
  }
  await b.commit();
  await rebuildExpenseTotalsFor(db, [uid]);
  console.log('ok', email);
}
db.settings({ ignoreUndefinedProperties: true });
for (const p of Object.keys(P)) for (const m of [1, 2]) await one(p, m);
process.exit(0);
