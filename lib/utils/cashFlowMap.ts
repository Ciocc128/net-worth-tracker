/**
 * cashFlowMap — l'unico modo di indicizzare i cash flow per mese, in tutta la pipeline di Rendimenti.
 *
 * PERCHÉ ESISTE
 * Ogni formula che neutralizza i flussi (TWR, volatilità, indice dei drawdown, grafico Evoluzione)
 * ha bisogno della stessa cosa: dato un mese, quanto denaro è entrato o uscito. La costruzione della
 * mappa era ricopiata quattro volte, identica riga per riga, in `performanceService.ts` (tre punti)
 * e in `drawdownSeries.ts`. Quattro copie della stessa regola sono quattro occasioni perché una
 * cambi e le altre no — e siccome quelle quattro funzioni devono per forza leggere la STESSA serie
 * (è l'invariante di riconciliazione fra heatmap, Underwater e Max Drawdown), una divergenza qui si
 * manifesterebbe come due grafici che raccontano storie diverse, non come un errore.
 *
 * L'INVARIANTE CHE NESSUNO DICHIARAVA: UN FLUSSO PER MESE
 * Le quattro copie davano per scontato che ci fosse al massimo un `CashFlowData` per mese — vero
 * oggi, perché `getCashFlowsFromExpenses` aggrega per mese a monte — ma nessuna lo verificava: con
 * due elementi sullo stesso mese, `map.set` avrebbe tenuto in silenzio solo l'ultimo, buttando via
 * l'altro senza che niente lo segnalasse. Qui i flussi dello stesso mese si **sommano**, che è
 * l'unica lettura sensata e non può perdere denaro. Sui dati attuali non cambia nulla: cambia solo
 * ciò che succederebbe se l'assunzione a monte venisse meno.
 *
 * IL SECONDO CANALE: I FLUSSI DEI FONDI PENSIONE (2026-09-06)
 * Il denaro che entra o esce dalla base misurata attraverso i fondi pensione (TFR, datoriale, un
 * volontario da busta paga, l'ingresso del fondo nella base, o un volontario da conto quando il
 * fondo è fuori) non passa dal cashflow: non è in `netCashFlow` e non deve esserlo, perché quel
 * numero è «quanto hai messo da parte» nella tessera Contributi. Viaggia in `pensionFlow`, e
 * `externalFlowOf` è l'UNICA somma dei due canali — la mappa la usa, e così ogni formula che
 * neutralizza i flussi la vede senza saperlo. `mergePensionFlows` è dove i flussi entrano nella
 * serie, mese per mese, una volta sola.
 *
 * IL TERZO CANALE: I FLUSSI MISURATI SUL CONFINE DELLA BASE (2026-09-07)
 * Quando la base è un sottoinsieme del patrimonio, il risparmio del Cashflow non è il capitale che
 * l'ha attraversata: un acquisto pagato da un conto fuori dalla base è denaro che entra, e il
 * Cashflow salta i trasferimenti per costruzione (issue/PR #319). Per i mesi in cui il confine si
 * può misurare — registro operazioni e Δquantità del `byAsset`, `lib/utils/portfolioFlows.ts` —
 * `portfolioFlow` SOSTITUISCE `netCashFlow` in `externalFlowOf`; dove non si può (`null`/assente)
 * si torna al risparmio del Cashflow. `netCashFlow` non cambia mai significato: resta ciò che la
 * tessera Contributi stampa come «messi da parte».
 *
 * LE DUE CORREZIONI (2026-11-15, F08 passo 1, doc/rendimenti-misura/README.md § 5.2)
 * Il rendimento è lordo d'imposta e netto delle commissioni, nei due rami. Ogni ramo porta la sua
 * correzione su un campo proprio: `cashflowAdjustment` (commissioni delle operazioni restituite,
 * tasse trattenute come prelievo) si somma a `netCashFlow`, `measuredAdjustment` (le distribuzioni
 * pagate dentro la base, che il saldo leggerebbe come versamento) a `portfolioFlow`. Le calcola
 * `lib/utils/returnFlows.ts`; `externalFlowOf` sceglie quella del ramo del mese.
 */

import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { italyMonthStart, italyMonthLabel, monthIndex, monthFromIndex } from '@/lib/utils/expenseTotals';
import type { CashFlowData, PensionBoundaryFlow, PortfolioBoundaryFlow } from '@/types/performance';

/**
 * La chiave `YYYY-MM` di un mese.
 *
 * Un'unica funzione per i due lati della ricerca: chi costruisce la mappa parte da una `Date`, chi
 * la interroga parte dai campi `year`/`month` di uno snapshot. Erano due format string separate, e
 * bastava che una perdesse il padding perché la ricerca fallisse in silenzio restituendo 0 — cioè
 * "nessun cash flow questo mese", il valore più difficile da distinguere da un dato corretto.
 *
 * @param year - Anno completo (es. 2026)
 * @param month - Mese 1-based (1 = gennaio)
 */
export function monthKey(year: number, month: number): string {
  return italyMonthLabel({ year, month });
}

/** La chiave `YYYY-MM` del mese in cui cade una data. */
export function monthKeyOf(date: Date): string {
  const { year, month } = getItalyMonthYear(date);
  return monthKey(year, month);
}

/**
 * Tutto il capitale esterno che ha attraversato la base in un mese: il flusso misurato sul confine
 * quando il mese lo ha (`portfolioFlow`), altrimenti il risparmio del cashflow, più il canale dei
 * fondi pensione. È il numero che ogni formula di rendimento sottrae — mai `netCashFlow` da solo,
 * che è la metà stampata dalla tessera Contributi.
 */
export function externalFlowOf(cashFlow: CashFlowData): number {
  // Each branch carries its own correction (lib/utils/returnFlows.ts, doc/rendimenti-misura § 5.2):
  // the return is gross of tax and net of trading fees, and a distribution paid inside the base is
  // return — whichever branch measured the month.
  const own =
    cashFlow.portfolioFlow !== undefined && cashFlow.portfolioFlow !== null
      ? cashFlow.portfolioFlow + (cashFlow.measuredAdjustment ?? 0)
      : cashFlow.netCashFlow + (cashFlow.cashflowAdjustment ?? 0);
  return own + (cashFlow.pensionFlow ?? 0);
}

/**
 * Indicizza i cash flow esterni per mese.
 *
 * @param cashFlows - Flussi mensili (contributi/prelievi esterni; i dividendi sono già esclusi da
 *   `netCashFlow` a monte, perché sono rendimento del portafoglio e non capitale che entra)
 * @returns Mappa `YYYY-MM` → flusso esterno del mese (`externalFlowOf`), sommato se più elementi
 *   cadono nello stesso
 */
export function buildCashFlowMap(cashFlows: CashFlowData[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const cashFlow of cashFlows) {
    const key = cashFlow.month;
    map.set(key, (map.get(key) ?? 0) + externalFlowOf(cashFlow));
  }
  return map;
}

/**
 * Innesta i flussi dei fondi pensione nella serie mensile dei cash flow, dentro una finestra.
 *
 * Un flusso che cade in un mese già presente si somma al suo `pensionFlow`; un mese che il cashflow
 * non conosce (nessuna spesa registrata, ma un TFR accreditato) nasce come riga a zero con il solo
 * `pensionFlow`, così la mappa lo vede. `netCashFlow`, `income` ed `expenses` non vengono toccati.
 * La finestra è per mese, estremi inclusi: la stessa che `getCashFlowsFromExpenses` applica alle
 * spese, letta sui mesi perché un flusso pensionistico ha un mese e non un giorno.
 *
 * @param cashFlows - La serie costruita dalle spese (qualsiasi ordine; non viene mutata)
 * @param pensionFlows - I flussi da `resolvePerformanceBase`, di qualsiasi periodo
 * @param startDate - Primo giorno della finestra (il suo mese è il primo incluso)
 * @param endDate - Ultimo istante della finestra (il suo mese è l'ultimo incluso)
 * @returns Una nuova serie, ordinata per data
 */
export function mergePensionFlows(
  cashFlows: CashFlowData[],
  pensionFlows: PensionBoundaryFlow[],
  startDate: Date,
  endDate: Date
): CashFlowData[] {
  const firstKey = monthKeyOf(startDate);
  const lastKey = monthKeyOf(endDate);
  const inWindow = pensionFlows.filter((flow) => flow.month >= firstKey && flow.month <= lastKey);
  if (inWindow.length === 0) return cashFlows;

  const byMonth = new Map<string, CashFlowData>(
    cashFlows.map((cashFlow) => [cashFlow.month, { ...cashFlow }])
  );
  for (const flow of inWindow) {
    const existing = byMonth.get(flow.month);
    const entry = flow.kind === 'entry' ? flow.amount : 0;
    if (existing) {
      existing.pensionFlow = (existing.pensionFlow ?? 0) + flow.amount;
      if (entry !== 0) existing.pensionEntryFlow = (existing.pensionEntryFlow ?? 0) + entry;
      continue;
    }
    const [year, month] = flow.month.split('-').map(Number);
    byMonth.set(flow.month, {
      month: flow.month,
      date: italyMonthStart({ year, month }),
      income: 0,
      expenses: 0,
      dividendIncome: 0,
      netCashFlow: 0,
      pensionFlow: flow.amount,
      ...(entry !== 0 ? { pensionEntryFlow: entry } : {}),
    });
  }

  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Innesta i flussi misurati sul confine della base nella serie mensile, dentro una finestra.
 *
 * Stessa forma di `mergePensionFlows`: un mese già presente riceve il suo `portfolioFlow`, un mese
 * che il cashflow non conosce nasce come riga a zero con il solo flusso misurato. Un mese della
 * finestra SENZA flusso misurato resta com'è, con `portfolioFlow` assente: è `externalFlowOf` a
 * ricadere sul risparmio del cashflow, e la distinzione fra «misurato a zero» e «non misurabile»
 * sopravvive fino alla formula. `netCashFlow`, `income` ed `expenses` non vengono toccati.
 *
 * @param cashFlows - La serie costruita dalle spese (qualsiasi ordine; non viene mutata)
 * @param portfolioFlows - I flussi da `resolvePerformanceBase`, di qualsiasi periodo
 * @param startDate - Primo giorno della finestra (il suo mese è il primo incluso)
 * @param endDate - Ultimo istante della finestra (il suo mese è l'ultimo incluso)
 * @returns Una nuova serie, ordinata per data
 */
export function mergePortfolioFlows(
  cashFlows: CashFlowData[],
  portfolioFlows: PortfolioBoundaryFlow[],
  startDate: Date,
  endDate: Date
): CashFlowData[] {
  const firstKey = monthKeyOf(startDate);
  const lastKey = monthKeyOf(endDate);
  const inWindow = portfolioFlows.filter((flow) => flow.month >= firstKey && flow.month <= lastKey);
  if (inWindow.length === 0) return cashFlows;

  const byMonth = new Map<string, CashFlowData>(
    cashFlows.map((cashFlow) => [cashFlow.month, { ...cashFlow }])
  );
  for (const flow of inWindow) {
    const existing = byMonth.get(flow.month);
    if (existing) {
      existing.portfolioFlow = (existing.portfolioFlow ?? 0) + flow.amount;
      continue;
    }
    const [year, month] = flow.month.split('-').map(Number);
    byMonth.set(flow.month, {
      month: flow.month,
      date: italyMonthStart({ year, month }),
      income: 0,
      expenses: 0,
      dividendIncome: 0,
      netCashFlow: 0,
      portfolioFlow: flow.amount,
    });
  }

  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** What crossed the base in one month or sub-period: the whole flow, and the part that is the pension funds' entry. */
export interface PeriodFlow {
  /** Every external flow (`externalFlowOf`), the entry included. */
  flow: number;
  /** The funds' entry into the base (`PensionBoundaryFlow.kind === 'entry'`): at the end-of-month value, it never worked in the month. */
  entry: number;
}

/**
 * Index the series by month, flow and entry apart — the input of `subPeriodFlow`.
 *
 * @param cashFlows - The monthly series (any order; months that repeat are summed)
 */
export function buildFlowIndex(cashFlows: CashFlowData[]): Map<string, PeriodFlow> {
  const index = new Map<string, PeriodFlow>();
  for (const cashFlow of cashFlows) {
    const key = cashFlow.month;
    const current = index.get(key) ?? { flow: 0, entry: 0 };
    current.flow += externalFlowOf(cashFlow);
    current.entry += cashFlow.pensionEntryFlow ?? 0;
    index.set(key, current);
  }
  return index;
}

/** A snapshot's month, as the two sides of a sub-period name it. */
export interface MonthRef {
  year: number;
  month: number;
}

/** Months from `from` to `to` (0 when equal, negative when `to` comes first). */
export function monthsBetween(from: MonthRef, to: MonthRef): number {
  return monthIndex(to) - monthIndex(from);
}

/**
 * The flow of a SUB-PERIOD — from one snapshot to the next of the series, consecutive or not
 * (doc/rendimenti-misura § 5.5, B4): every month after `from` up to `to`, both of a gap's months
 * and the closing one. Before 2026-11-15 the four formulas read only the closing month's flow, and
 * the deposits of the months without a snapshot became return (snapshots in December and March,
 * 1.000 € a month: +20% where the truth is 0%).
 *
 * @param index - From `buildFlowIndex`
 * @param from - The snapshot that opens the sub-period (its own month is NOT in it)
 * @param to - The snapshot that closes it
 * @returns The summed flow and entry, and the number of months the sub-period spans
 */
export function subPeriodFlow(index: Map<string, PeriodFlow>, from: MonthRef, to: MonthRef): PeriodFlow & { months: number } {
  const months = monthsBetween(from, to);
  let flow = 0;
  let entry = 0;
  for (let step = 1; step <= months; step++) {
    const found = index.get(italyMonthLabel(monthFromIndex(monthIndex(from) + step)));
    if (!found) continue;
    flow += found.flow;
    entry += found.entry;
  }
  return { flow, entry, months };
}

/**
 * The return of one sub-period — the ONE formula TWR, volatility, the heatmap, the drawdown index
 * and Attribuzione read (doc/rendimenti-misura § 5.6, B9, D-RM6): modified Dietz with the flow at
 * MID-period,
 *
 *     r = (V1 − V0 − F) / (V0 + W)        W = (F − F_entry) / 2
 *
 * The pension funds' entry weighs 0: it arrives at its end-of-month value and never worked in the
 * month, so the entry month stays neutral. `W = 0` is the end-of-period formula the pipeline used
 * until 2026-11-15, which let a large deposit on a small capital read as −1.100%.
 *
 * Guards, in order (§ 5.6): `V0 ≤ 0` → null (no return from a non-positive start); `V0 + W ≤ 0` →
 * null (a weighted capital that is not positive has no return). The third — `1 + r ≤ 0`, more than
 * the weighted capital lost — is the CALLER's: the heatmap shows `r`, every chained figure becomes
 * «non misurabile».
 *
 * @returns `r` as a fraction (0.01 = +1%), or null when the sub-period cannot be measured
 */
export function subPeriodReturn(startValue: number, endValue: number, flow: number, entry = 0): number | null {
  if (!(startValue > 0)) return null;
  const weighted = startValue + (flow - entry) / 2;
  if (!(weighted > 0)) return null;
  return (endValue - startValue - flow) / weighted;
}

/**
 * The monthly equivalent of a sub-period's return over `months` months: `(1 + r)^(1/k) − 1`. One
 * observation for the volatility and the Sortino, never k invented ones (§ 5.5, D-RM5). With one
 * month it is `r` itself, whatever its sign; over a gap with `1 + r ≤ 0` there is no real root: null.
 */
export function monthlyEquivalentReturn(r: number, months: number): number | null {
  if (months <= 1) return r;
  if (1 + r <= 0) return null;
  return Math.pow(1 + r, 1 / months) - 1;
}
