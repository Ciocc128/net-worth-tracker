/**
 * planDialogView — what the plan's one window prints (doc/accumulo-semplice/README.md § 6, D-SP3): the instrument rows,
 * «Cosa cambia» and their sentences. Pure: every figure comes from a `DraftPreview`, the one the calendar is saved from.
 */
import type { Asset, AssetClass } from '@/types/assets';
import type { MonthKey, PlanDisposal, PlanPosition } from '@/types/accumulationPlan';
import { DELETED_INSTRUMENT_LABEL, monthLabelLong } from './accumulationNarrative';
import type { LineMatch } from './accumulationPlanMatching';
import { isBought, liveClassEntries, monthIndexOf, planBaseEur, proceedsOfDisposal, type ClassTrajectoryPoint, type DraftPreview, type PlanDeps } from './accumulationPlanUtils';
import type { UsableLiquidity } from './accumulationPlanUtils';
import { getAssetDisplayTicker } from './assetDisplay';
import { cachedFormatCurrencyEUR, formatNumberIt } from './formatters';

// ─── Titles and labels ───────────────────────────────────────────────────────

export const PLAN_TITLE_NEW = 'Crea il piano';
export const PLAN_TITLE_DRAFT = 'Modifica la bozza';
export const PLAN_TITLE_REVISE = 'Cambia il piano';

export const PLAN_FIELD_NAME = 'Nome';
export const PLAN_FIELD_RESERVE = 'Riserva';
export const PLAN_FIELD_INFLOW = 'Entrata al mese';
export const PLAN_FIELD_MONTHS = 'Durata in mesi';
export const PLAN_FIELD_MONTHS_LEFT = 'Mesi restanti';
export const PLAN_FIELD_ACCOUNTS = 'Conti';
export const PLAN_FIELD_START = 'Prima rata';

export const PLAN_WEIGHTS_TITLE = 'Pesi degli strumenti';
export const PLAN_WEIGHTS_MODEL = 'Dal portafoglio modello';
export const PLAN_WEIGHTS_OWN = 'Quelli di adesso';
/** One source only: said in words, there is nothing to choose (D-SP13). */
export const PLAN_WEIGHTS_ONLY: Record<'model' | 'plan' | 'seed' | 'today', string> = {
  model: 'Dal portafoglio modello.',
  plan: 'Quelli di adesso: non hai ancora un portafoglio modello.',
  seed: 'Quelli appena calcolati.',
  today: 'I pesi di oggi, perché non hai ancora un portafoglio modello.',
};
export const PLAN_NEEDS_MODEL = 'Non hai ancora strumenti con un valore, quindi non ci sono pesi da cui partire. Scegli prima cosa comprare nel portafoglio modello.';
export const PLAN_NEEDS_MODEL_READING = 'Prima crea il portafoglio modello: dice al piano cosa comprare.';
export const PLAN_NEEDS_MODEL_ACTION = 'Vai al portafoglio modello';
export const PLAN_NOTHING_TO_BUY = 'Vendi tutti gli strumenti che il piano compra: tienine almeno uno.';
export const PLAN_READING_NEW_ASSET = 'Sto leggendo il nuovo strumento…';
export const PLAN_PENDING_ASSET = 'Nuovo strumento';

export const PLAN_ACTION_REPLACE = 'Sostituisci…';
export const PLAN_ACTION_SPLIT = 'Separa';
export const PLAN_ACTION_SELL_PART = 'Vendi una parte…';
export const PLAN_ACTION_SELL_ALL = 'Vendi tutto';
export const PLAN_ACTION_KEEP = 'Tieni';
export const PLAN_ACTION_NEW_ASSET = '+ Nuovo asset';
export const PLAN_ACTION_CLOSE_PANEL = 'Chiudi';
export const PLAN_ACTION_SAVE = 'Salva il piano';
export const PLAN_ACTION_ACTIVATE = 'Attiva il piano';

export const PLAN_REPLACE_HINT = 'Da qui in poi il piano compra il nuovo strumento. Quello di prima resta con le sue quote.';
export const PLAN_REPLACE_MERGES = 'già nel piano, i pesi si sommano';
export const PLAN_SELL_FIELD = 'Quote da vendere';
export const PLAN_SALE_MONTH = 'Mese della vendita';
export const PLAN_MODEL_CHANGES_NOTE = 'Salvando cambi anche il portafoglio modello.';

export const PLAN_CHANGE_TITLE = 'Cosa cambia';
export const PLAN_EFFECT_TITLE = 'Cosa fa il piano';
export const PLAN_COL_NOW = 'Adesso';
export const PLAN_COL_AFTER = 'Dopo';
export const PLAN_COL_TODAY = 'Oggi';
export const PLAN_COL_END = 'A fine piano';
export const PLAN_IN_BAND = 'Classi in banda a fine piano';
export const PLAN_IN_BAND_NEW = 'Classi in banda';
export const PLAN_MONTHS_TITLE = 'Mese per mese';

export const describeInstallmentOf = (month: MonthKey): string => `Rata di ${monthLabelLong(month, false)}`;
export const describeAccountsChosen = (chosen: number, total: number): string => (total === 0 ? 'Nessuno' : `${chosen} su ${total}`);
export const describeInBand = ({ inBand, total }: { inBand: number; total: number }): string => `${inBand} su ${total}`;
export const describeShares = (quantity: number): string => (quantity === 1 ? '1 quota' : `${formatNumberIt(quantity, Number.isInteger(quantity) ? 0 : 2)} quote`);

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`);
/** «febbraio», with its year when it is a year or more away from `from`. */
const monthFrom = (month: MonthKey, from: MonthKey) => monthLabelLong(month, monthIndexOf({ startMonth: from, months: 60 }, month) > 12);

// ─── The reading under the title ─────────────────────────────────────────────

/** At most this many untouched months are named; more are counted. */
const NAMED_MONTHS = 3;

/** «Riscrive le rate da dicembre 2026 a marzo 2028. Ottobre e novembre restano come sono.» */
export function describeRewrite(rewritten: MonthKey[], kept: MonthKey[]): string {
  if (rewritten.length === 0) return '';
  const [first] = rewritten;
  const last = rewritten[rewritten.length - 1];
  const change = rewritten.length === 1 ? `Riscrive la rata di ${monthLabelLong(first)}.` : `Riscrive le rate da ${monthLabelLong(first)} a ${monthLabelLong(last)}.`;
  if (kept.length === 0) return change;
  if (kept.length > NAMED_MONTHS) return `${change} Le altre ${kept.length} restano come sono.`;
  return `${change} ${capitalize(list(kept.map((month) => monthLabelLong(month, false))))} ${kept.length === 1 ? 'resta com’è' : 'restano come sono'}.`;
}

/** «12 rate, da gennaio 2027 a dicembre 2027.» */
export function describeNewPlan(months: MonthKey[]): string {
  if (months.length === 0) return '';
  if (months.length === 1) return `Una rata, a ${monthLabelLong(months[0])}.`;
  return `${months.length} rate, da ${monthLabelLong(months[0])} a ${monthLabelLong(months[months.length - 1])}.`;
}

// ─── The instruments ─────────────────────────────────────────────────────────

export interface SaleView {
  assetId: string;
  ticker: string;
  /** Absent = every share. */
  quantity?: number;
  amountEur: number;
  /** Already in Movimenti: it cannot change here. */
  locked: boolean;
}

export interface InstrumentRow {
  /** The position's id, or the instrument's for one sold whole. */
  key: string;
  positionId: string | null;
  assetId: string;
  name: string;
  ticker: string;
  /** The other members of its group: held, never bought. */
  groupTickers: string[];
  todayPct: number | null;
  finalPct: number | null;
  /** Its sale, or that of a member of its group. */
  sale: SaleView | null;
  /** Its sale is settled (`lockedSales`): the plan has one per instrument, so no other is offered. */
  saleSettled: boolean;
  /** What this window's first installment buys: shares, a later month, or nothing. */
  purchase: { kind: 'now'; quantity: number; amountEur: number } | { kind: 'later'; month: MonthKey } | { kind: 'none' } | { kind: 'unpriced' };
}

interface RowsInput {
  positions: PlanPosition[];
  disposals: PlanDisposal[];
  preview: DraftPreview | null;
  assetsById: ReadonlyMap<string, Asset>;
  lockedSaleIds: ReadonlySet<string>;
  /** The sales already in Movimenti (`salesToConfirm`): shares and proceeds are the trade's. */
  toConfirm?: ReadonlyMap<string, Pick<LineMatch, 'quantity' | 'amountEur'>>;
  deps: PlanDeps;
}

/**
 * The instruments the plan buys, by weight, and the others: those it only keeps and those sold whole. Both weights
 * are shares of what the plan buys (D-SP30), so a column adds up to 100 and one it only keeps has none.
 */
export function selectInstrumentRows({ positions, disposals, preview, assetsById, lockedSaleIds, toConfirm, deps }: RowsInput): { bought: InstrumentRow[]; still: InstrumentRow[] } {
  const saleOf = (assetId: string): SaleView | null => {
    const disposal = disposals.find((d) => d.assetId === assetId);
    if (!disposal) return null;
    const made = toConfirm?.get(assetId);
    const quantity = made ? made.quantity : disposal.quantity;
    const amountEur = made ? made.amountEur : proceedsOfDisposal(disposal, assetsById.get(assetId), deps);
    return { assetId, ticker: identity(assetId).ticker, quantity, amountEur, locked: lockedSaleIds.has(assetId) };
  };
  // A deleted instrument keeps the name the plan saved; one created here has none until the portfolio is read again.
  const identity = (assetId: string, saved: string = DELETED_INSTRUMENT_LABEL) => {
    const asset = assetsById.get(assetId);
    return { assetId, name: asset?.name ?? (saved === assetId ? PLAN_PENDING_ASSET : saved), ticker: asset ? getAssetDisplayTicker(asset) : '' };
  };
  const today = new Map(preview?.todayStates.map((state) => [state.positionId, state.currentValueEur]));
  const todayTotal = preview ? planBaseEur(preview.todayStates, 0) : 0;
  const final = new Map(preview?.outcome.positions.map((position) => [position.positionId, position.finalWeightPct]));
  const installments = preview?.schedule.installments ?? [];

  const purchaseOf = (positionId: string): InstrumentRow['purchase'] => {
    if (preview?.unpricedPositionIds.includes(positionId)) return { kind: 'unpriced' };
    const at = installments.findIndex((i) => i.lines.some((line) => line.positionId === positionId && line.plannedQuantity > 0));
    if (at === -1) return { kind: 'none' };
    if (at > 0) return { kind: 'later', month: installments[at].month };
    const line = installments[0].lines.find((candidate) => candidate.positionId === positionId)!;
    return { kind: 'now', quantity: line.plannedQuantity, amountEur: line.plannedAmountEur };
  };

  const rows = positions.map((position) => ({
    weight: position.targetPercentage,
    row: {
      key: position.id,
      positionId: position.id,
      ...identity(position.buyAssetId, position.label),
      groupTickers: position.memberAssetIds.filter((id) => id !== position.buyAssetId).map((id) => identity(id).ticker || identity(id).name),
      todayPct: isBought(position) && todayTotal > 0 ? ((today.get(position.id) ?? 0) / todayTotal) * 100 : null,
      finalPct: final.get(position.id) ?? null,
      purchase: purchaseOf(position.id),
      saleSettled: lockedSaleIds.has(position.buyAssetId),
      sale: position.memberAssetIds.map(saleOf).find((sale) => sale !== null) ?? null,
    } satisfies InstrumentRow,
  }));
  const inPlan = new Set(positions.flatMap((position) => position.memberAssetIds));
  const soldWhole = disposals
    .filter((disposal) => !inPlan.has(disposal.assetId))
    .map((disposal): InstrumentRow => ({
      key: disposal.assetId, positionId: null, ...identity(disposal.assetId), groupTickers: [], todayPct: null, finalPct: null, purchase: { kind: 'none' }, saleSettled: lockedSaleIds.has(disposal.assetId), sale: saleOf(disposal.assetId),
    }));
  return {
    bought: rows.filter(({ weight }) => weight > 0).sort((a, b) => b.weight - a.weight).map(({ row }) => row),
    still: [...rows.filter(({ weight }) => weight <= 0).map(({ row }) => row), ...soldWhole],
  };
}

/** «da febbraio», «senza prezzo», «nessun acquisto»; null when this month buys it. */
export function describePurchaseNote(purchase: InstrumentRow['purchase'], from: MonthKey): string | null {
  if (purchase.kind === 'now') return null;
  if (purchase.kind === 'later') return `da ${monthFrom(purchase.month, from)}`;
  return purchase.kind === 'unpriced' ? 'senza prezzo' : 'nessun acquisto';
}

/** «vendi 100 quote, 2.000 €» · «vendi tutto, 2.000 €» · the same, already in Movimenti. */
export function describeSale(sale: SaleView): string {
  const what = sale.quantity === undefined ? 'vendi tutto' : `vendi ${describeShares(sale.quantity)}`;
  return `${what}, ${cachedFormatCurrencyEUR(sale.amountEur, true)}${sale.locked ? ', già in Movimenti' : ''}`;
}

const PLAN_WEIGHTS_SCOPE = 'I pesi riguardano solo gli strumenti che il piano compra; gli altri contano nelle classi.';

/** «EMG e SCV: tieni quello che hai, il piano non ne compra. VEC: vendi 100 quote, 2.000 €.», then whose weights these are. */
export function describeStillRows(rows: InstrumentRow[]): string {
  const label = (row: InstrumentRow) => row.ticker || row.name;
  const kept = rows.filter((row) => !row.sale);
  return [
    ...(kept.length > 0 ? [`${list(kept.map(label))}: tieni quello che hai, il piano non ne compra.`] : []),
    ...rows.flatMap((row) => (row.sale ? [`${label(row)}: ${describeSale(row.sale)}.`] : [])),
    // Something stays that the plan does not buy (D-SP33); one sold whole has no position left.
    ...(rows.some((row) => row.positionId !== null) ? [PLAN_WEIGHTS_SCOPE] : []),
  ].join(' ');
}

// ─── «Cosa cambia» ───────────────────────────────────────────────────────────

export interface ClassChange {
  assetClass: AssetClass;
  targetPct: number;
  before: { pct: number; outOfBand: boolean } | null;
  after: { pct: number; outOfBand: boolean } | null;
}

export interface PlanChange {
  month: MonthKey | null;
  installmentBeforeEur: number | null;
  installmentAfterEur: number;
  /** Classes with a target above zero in band (§ 5.6): the plan's end, or today for a new plan's left column. */
  inBandBefore: { inBand: number; total: number };
  inBandAfter: { inBand: number; total: number };
  classes: ClassChange[];
}

const totalOf = (preview: DraftPreview) => (preview.schedule.installments[0]?.lines ?? []).reduce((sum, line) => sum + line.plannedAmountEur, 0);
const lastPoint = (preview: DraftPreview): ClassTrajectoryPoint => preview.trajectory[preview.trajectory.length - 1];

export function countInBand(point: ClassTrajectoryPoint): { inBand: number; total: number } {
  const withTarget = Object.values(point.byClass).filter((entry) => entry && entry.targetPct > 0);
  return { inBand: withTarget.filter((entry) => !entry!.outOfBand).length, total: withTarget.length };
}

/** `now` is the plan as it stands; without one (a new plan, a draft) the left column is today. */
export function summarizePlanChange(now: DraftPreview | null, after: DraftPreview): PlanChange {
  const left = now ? lastPoint(now) : after.trajectory[0];
  const right = lastPoint(after);
  const entries = new Map([...liveClassEntries(left), ...liveClassEntries(right)]);
  const read = (entry: { currentPct: number; outOfBand: boolean } | undefined) => (entry ? { pct: entry.currentPct, outOfBand: entry.outOfBand } : null);
  return {
    month: after.schedule.installments[0]?.month ?? null,
    installmentBeforeEur: now ? totalOf(now) : null,
    installmentAfterEur: totalOf(after),
    inBandBefore: countInBand(left),
    inBandAfter: countInBand(right),
    classes: [...entries]
      .map(([assetClass, entry]) => ({ assetClass, targetPct: entry.targetPct, before: read(left.byClass[assetClass]), after: read(right.byClass[assetClass]) }))
      .sort((a, b) => b.targetPct - a.targetPct || (b.after?.pct ?? 0) - (a.after?.pct ?? 0)),
  };
}

/**
 * «Da investire 60.000 €: 34.000 dai conti, 2.000 dalle vendite, 24.000 dalle entrate.» The parts add up to the total;
 * under the reserve the accounts give nothing and what is missing is rebuilt first.
 */
export function describeMoneyToInvest(liquidity: UsableLiquidity): string {
  const figure = (value: number) => formatNumberIt(value, 0);
  const parts = [
    [liquidity.availableNowEur, 'dai conti'],
    [liquidity.disposalProceedsEur, 'dalle vendite'],
    [liquidity.inflowTotalEur, 'dalle entrate'],
  ] as const;
  const less = [
    [liquidity.reserveGapEur, 'per completare la riserva'],
    [liquidity.committedEur, 'per acquisti già in sospeso'],
  ] as const;
  const said = [
    ...parts.filter(([value]) => value >= 0.5).map(([value, from]) => `${figure(value)} ${from}`),
    ...less.filter(([value]) => value >= 0.5).map(([value, why]) => `meno ${figure(value)} ${why}`),
  ];
  return `Da investire ${cachedFormatCurrencyEUR(liquidity.L, true)}${said.length > 0 ? `: ${said.join(', ')}` : ''}.`;
}

/** «Leva a fine piano 1,27×, target 1,30×.», or nothing for a plan without leverage. */
export function describeFinalLeverage(leverageRatio: number, targetLeverageRatio: number): string {
  if (leverageRatio <= 1.01 && targetLeverageRatio <= 1.01) return '';
  return `Leva a fine piano ${formatNumberIt(leverageRatio, 2)}×, target ${formatNumberIt(targetLeverageRatio, 2)}×.`;
}

/**
 * How much of what the weights ask for the money covers, in percent; null when it covers all of it. The calendar
 * always spends L, so the shortfall only shows against the positions' own deficits.
 */
export function planCoveragePct({ states, liquidity }: Pick<DraftPreview, 'states' | 'liquidity'>): number | null {
  const base = planBaseEur(states, liquidity.L);
  const deficit = states.filter((state) => !state.unpriced).reduce((sum, state) => sum + Math.max(0, (state.targetPercentage / 100) * base - state.currentValueEur), 0);
  if (deficit <= 0.5) return null;
  const pct = Math.min(100, (liquidity.L / deficit) * 100);
  return pct >= 99.5 ? null : pct;
}

/** «Mese per mese»: what each installment buys, in one line that can wrap. */
export function selectMonthRows(preview: DraftPreview, assetsById: ReadonlyMap<string, Asset>): Array<{ month: MonthKey; purchases: string; totalEur: number }> {
  return preview.schedule.installments.map(({ month, lines }) => {
    const bought = lines.filter((line) => line.plannedQuantity > 0);
    const label = (assetId: string) => {
      const asset = assetsById.get(assetId);
      return asset ? getAssetDisplayTicker(asset) : PLAN_PENDING_ASSET;
    };
    return {
      month,
      purchases: bought.length > 0 ? bought.map((line) => `${formatNumberIt(line.plannedQuantity, 0)} ${label(line.assetId)}`).join(' · ') : 'nessun acquisto',
      totalEur: lines.reduce((sum, line) => sum + line.plannedAmountEur, 0),
    };
  });
}
