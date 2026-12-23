/**
 * The Panoramica with a chosen amount of data (TB5, doc/tile-senza-buchi/README.md § 5): the overview response patched on
 * the wire by `patchOverview`, so nothing is written. Every name and figure is invented and round.
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import type { Page } from '@playwright/test';
import { BASE_EXPENSE_STATS, patchOverview } from './overviewFixture';

const CLASSES = [
  ['equity', 'Azioni'],
  ['bonds', 'Obbligazioni'],
  ['cash', 'Liquidità'],
  ['realestate', 'Immobili'],
  ['commodity', 'Materie prime'],
  ['crypto', 'Criptovalute'],
  ['trendFollowing', 'Trend following'],
  ['carry', 'Carry'],
] as const;

export interface PanoramicaShape {
  classes?: number;
  /** Held assets; the payload carries at most fifteen of them, as the server does. */
  assets?: number;
  /** Categories of the month; the payload carries at most five, the rest is «Altre categorie». */
  expenses?: number;
  incomes?: number;
  /** Instruments under «Pesano di più»; null: no Costi tile. */
  drivers?: number | null;
  goals?: number;
  /** Of the first assets, how many are a house net of its mortgage (a second line under the name). */
  mortgages?: number;
  longNames?: boolean;
  costBasis?: boolean;
  /** Entries of the «Mercato:» digest. */
  movers?: number;
  ownership?: boolean;
  /** No expenses this month (`expenseStats: null`). */
  noCashflow?: boolean;
  /** Points of the curve; under two there is no curve. */
  points?: number;
}

const categories = (count: number, total: number, name: string, type: string) =>
  Array.from({ length: Math.min(count, 5) }, (_, i) => {
    const amount = count > 5 ? total * [0.3, 0.2, 0.15, 0.1, 0.05][i] : total / count;
    return { category: `${name} ${i + 1}`, categoryKey: `${type}-${i + 1}`, expenseType: type, amount, percentage: (amount / total) * 100 };
  });

export async function patchPanoramica(page: Page, shape: PanoramicaShape = {}): Promise<void> {
  const { classes = 7, assets = 24, expenses = 12, incomes = 6, drivers = 3, goals = 0, mortgages = 0, longNames = false, costBasis = true, movers = 4, ownership = false, noCashflow = false, points = 12 } = shape;
  const year = new Date().getFullYear();
  await patchOverview(page, {
    metrics: {
      cashNetWorth: 30000, liquidInvestmentsNetWorth: 110000, liquidNetWorth: 140000, illiquidNetWorth: 50000,
      netTotal: 185000, unrealizedGains: 20000, estimatedTaxes: 5000, portfolioTER: 0.2, annualPortfolioCost: 250, annualStampDuty: 300,
    },
    flags: { assetCount: assets, hasCostBasisTracking: costBasis, hasTERTracking: drivers !== null, hasStampDuty: drivers !== null },
    charts: {
      assetClassData: CLASSES.slice(0, classes).map(([assetClass, name]) => ({ name, assetClass, value: 190000 / classes, percentage: 100 / classes, color: '#888888' })),
      assetData: [], liquidityData: [],
    },
    topAssets: Array.from({ length: Math.min(assets, 15) }, (_, i) => ({
      id: `asset-${i + 1}`,
      name: longNames ? `Fenicottero Globale Accumulazione Copertura Euro ${i + 1}` : `Fenicottero ${i + 1}`,
      assetType: 'etf', assetClass: 'equity', totalValue: 30000 - i * 1500, portfolioPercent: 15 - i * 0.8, returnPercent: i % 4 === 3 ? null : 12 - i * 2,
      ...(i < mortgages ? { debtNetted: 50000 } : {}),
    })),
    costDrivers: Array.from({ length: drivers ?? 0 }, (_, i) => ({ id: `cost-${i + 1}`, name: `Ornitorinco ${i + 1}`, totalExpenseRatio: 0.2, annualCost: Math.max(10, 100 - i * 20) })),
    topMovers: CLASSES.slice(0, movers).map(([assetClass, label], i) => ({ assetClass, label, delta: 1500 - i * 500 })),
    goalProgressList: Array.from({ length: goals }, (_, i) => ({ goalId: `goal-${i + 1}`, goalName: `Traguardo ${i + 1}`, goalColor: '#888888', currentValue: 5000, targetAmount: 20000, progressPercentage: 25 })),
    sparklineData: Array.from({ length: points }, (_, i) => {
      const at = new Date(year, new Date().getMonth() - (points - 1 - i), 1);
      return { year: at.getFullYear(), month: at.getMonth() + 1, totalNetWorth: 165000 + i * 2000 };
    }),
    expenseStats: noCashflow ? null : {
      ...BASE_EXPENSE_STATS,
      topExpenseCategories: categories(expenses, 2000, longNames ? 'Manutenzione straordinaria della casa' : 'Spesa', 'variable'),
      topIncomeCategories: categories(incomes, 4000, longNames ? 'Rimborsi e indennità di trasferta' : 'Entrata', 'income'),
    },
    ownership: ownership
      ? { rows: [{ key: 'common', kind: 'common', memberId: null, label: 'In comune', value: 190000, sharePct: 100, assetCount: assets }], total: 190000, assetCount: assets, hasOwners: true, reassign: [] }
      : null,
  });
}
