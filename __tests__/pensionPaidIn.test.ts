import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));

import { getMetricValueColor } from '@/lib/utils/metricColors';
import { PensionPairTable } from '@/components/pension/tiles/PensionPairTable';
import { summarizeFundToday, summarizePensionMembers, type PensionSummaryInput } from '@/lib/utils/pensionSummary';
import { summarizePaidInCapital } from '@/lib/utils/pensionPaidIn';
import type { Asset, MonthlySnapshot } from '@/types/assets';
import type { PensionContribution } from '@/types/pension';

/**
 * The paid-in line of Previdenza's chart: the cases of doc/previdenza-desktop/README.md § 8.3, worked out by
 * hand and approved by the owner before the code (26/12/2026). Every figure is invented.
 */

const noon = (month: number, day = 10) => new Date(Date.UTC(2026, month - 1, day, 11));

let sequence = 0;
function paid(assetId: string, amount: number, month: number, recordedMonth = month): PensionContribution {
  sequence += 1;
  return {
    id: `c-${sequence}`,
    userId: 'user-1',
    assetId,
    source: 'tfr',
    amount,
    date: noon(month, 28),
    taxYear: 2026,
    deductible: false,
    createdAt: noon(recordedMonth, 28),
  } as PensionContribution;
}

/** The same amount every month, both ends included. */
const monthly = (assetId: string, amount: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => paid(assetId, amount, from + i));

interface Case {
  /** The month the page is read in; `live` is each fund's value then. */
  now: number;
  live: Record<string, number>;
  /** Month → fund → value of the closed snapshots. */
  history: Record<number, Record<string, number>>;
  contributions: PensionContribution[];
  start?: string;
}

function read({ now, live, history, contributions, start }: Case) {
  const funds = Object.entries(live).map(
    ([id, quantity]) => ({ id, name: id, type: 'pensionFund', assetClass: 'equity', quantity, currentPrice: 1, lastPriceUpdate: noon(now) }) as Asset,
  );
  const snapshots = Object.entries(history).map(
    ([month, values]) =>
      ({ year: 2026, month: Number(month), byAsset: Object.entries(values).map(([assetId, totalValue]) => ({ assetId, totalValue })) }) as MonthlySnapshot,
  );
  const input: PensionSummaryInput = {
    funds,
    assets: funds,
    familyMembers: [],
    contributions,
    snapshots,
    now: noon(now, 29),
    configuredStartMonth: start,
    taxYear: 2026,
    taxOf: () => 0,
    valueOf: (asset) => asset.quantity,
  };
  const today = summarizeFundToday(input);
  const blocks = summarizePensionMembers(input);
  return { today, blocks, line: summarizePaidInCapital(input, blocks, today.series) };
}

describe('summarizePaidInCapital — one contributor', () => {
  it('reference case of D-PD5: 3.018 + 7 × 350 = 5.468, market 5.575 − 5.468 = 107', () => {
    const { line, blocks } = read({
      now: 12,
      live: { A: 5_575 },
      history: { 5: { A: 3_018 }, 6: { A: 3_380 }, 7: { A: 3_740 }, 8: { A: 4_100 }, 9: { A: 4_465 }, 10: { A: 4_830 }, 11: { A: 5_200 } },
      // May's 350 are already inside the opening value; seven months follow.
      contributions: [...monthly('A', 200, 5, 12), ...monthly('A', 150, 5, 12)],
    });
    expect(line?.capital).toEqual([3_018, 3_368, 3_718, 4_068, 4_418, 4_768, 5_118, 5_468]);
    expect(line?.paidIn).toBe(5_468);
    expect(line?.marketGain).toBe(107);
    expect(blocks[0].return?.marketGain).toBe(107);
  });

  it('a contribution recorded the month after enters in the month its value moved', () => {
    const { line } = read({
      now: 7,
      live: { A: 4_240 },
      history: { 4: { A: 4_000 }, 5: { A: 4_110 }, 6: { A: 4_120 } },
      contributions: [paid('A', 100, 4), paid('A', 100, 5), paid('A', 100, 6, 7)],
    });
    // On its own date June would read 4.200 against a value of 4.120: a loss of 80 that never was.
    expect(line?.capital).toEqual([4_000, 4_100, 4_100, 4_200]);
    expect(line?.marketGain).toBe(40);
  });

  it('a month with no snapshot has no point, and its contribution is in the next one', () => {
    const { line, today } = read({
      now: 7,
      live: { A: 4_330 },
      history: { 4: { A: 4_000 }, 6: { A: 4_220 } },
      contributions: monthly('A', 100, 4, 7),
    });
    expect(today.series.map((point) => point.month)).toEqual([4, 6, 7]);
    expect(line?.capital).toEqual([4_000, 4_200, 4_300]);
    expect(line?.marketGain).toBe(30);
  });

  it('a market loss puts the line above the curve', () => {
    const { line, today } = read({
      now: 7,
      live: { A: 4_180 },
      history: { 4: { A: 4_000 }, 5: { A: 4_060 }, 6: { A: 4_110 } },
      contributions: monthly('A', 100, 4, 7),
    });
    expect(line?.capital).toEqual([4_000, 4_100, 4_200, 4_300]);
    expect(line?.marketGain).toBe(-120);
    expect(today.series.at(-1)!.value).toBeLessThan(line!.paidIn);
  });

  it('starts where the measured window does, not where the curve does', () => {
    const { line } = read({
      now: 7,
      live: { A: 4_330 },
      history: { 3: { A: 3_900 }, 4: { A: 4_000 }, 5: { A: 4_110 }, 6: { A: 4_220 } },
      contributions: monthly('A', 100, 4, 7),
    });
    expect(line?.capital).toEqual([null, 4_000, 4_100, 4_200, 4_300]);
  });

  it('is absent when the return is not a measure', () => {
    // 1.000 € of growth against 100 € recorded: missing contributions, not market.
    const { line, blocks } = read({
      now: 7,
      live: { A: 5_000 },
      history: { 4: { A: 4_000 }, 5: { A: 4_300 }, 6: { A: 4_600 } },
      contributions: [paid('A', 100, 4), paid('A', 100, 5)],
    });
    expect(blocks[0].returnState).toBe('suspicious');
    expect(line).toBeNull();
  });
});

describe('summarizePaidInCapital — two contributors (D-PD11)', () => {
  const MARCO_AND_ANNA: Case = {
    now: 8,
    live: { marco: 6_560, anna: 3_480 },
    history: {
      1: { marco: 5_000, anna: 2_800 },
      2: { marco: 5_220, anna: 2_850 },
      3: { marco: 5_440, anna: 2_950 },
      4: { marco: 5_630, anna: 3_000 },
      5: { marco: 5_870, anna: 3_120 },
      6: { marco: 6_100, anna: 3_240 },
      7: { marco: 6_330, anna: 3_360 },
    },
    contributions: [...monthly('marco', 200, 1, 8), ...monthly('anna', 100, 4, 8)],
  };

  it('starts when the last window opens, each capital counted from its own', () => {
    const { line, blocks } = read(MARCO_AND_ANNA);
    // April: 5.000 + 3 × 200 + 3.000 = 8.600 against 8.630, Marco's 30 until then. Then 300 a month.
    expect(line?.capital).toEqual([null, null, null, 8_600, 8_900, 9_200, 9_500, 9_800]);
    // 10.040 − 9.800 = 240 = Marco's 160 + Anna's 80, the two figures of Rendimento.
    expect(line?.marketGain).toBe(240);
    expect(blocks.map((block) => block.return?.marketGain)).toEqual([160, 80]);
  });

  it('is absent when one of the two emptied the fund: the windows end in different months', () => {
    const { line, blocks } = read({
      now: 7,
      live: { A: 5_340, B: 0 },
      history: { 4: { A: 5_000, B: 2_000 }, 5: { A: 5_110, B: 2_060 }, 6: { A: 5_220, B: 2_070 } },
      contributions: [...monthly('A', 100, 4, 7), ...monthly('B', 50, 4, 5)],
    });
    expect(blocks.map((block) => block.returnState)).toEqual(['measured', 'measured']);
    expect(blocks.map((block) => block.return?.windowEnd)).toEqual(['2026-07', '2026-06']);
    expect(line).toBeNull();
  });

  it('is absent the day a fund is emptied, with this month’s snapshot already written', () => {
    // The case above, plus the snapshot the evening job wrote in July before the fund was emptied: B's window
    // ends in July on that old 2.080, while the curve closes on the live 5.340 of A alone. The capital would
    // read 5.000 + 300 + 2.000 + 50 = 7.350, a loss of 2.010 that never was.
    const { line, blocks } = read({
      now: 7,
      live: { A: 5_340, B: 0 },
      history: { 4: { A: 5_000, B: 2_000 }, 5: { A: 5_110, B: 2_060 }, 6: { A: 5_220, B: 2_070 }, 7: { A: 5_330, B: 2_080 } },
      contributions: [...monthly('A', 100, 4, 7), ...monthly('B', 50, 4, 5)],
    });
    expect(blocks.map((block) => block.return?.windowEnd)).toEqual(['2026-07', '2026-07']);
    expect(line).toBeNull();
  });

  it('is absent when one of the two is not measured, but a fund never in the curve does not count', () => {
    const withB = (value: number) =>
      read({ now: 7, live: { A: 4_330, B: value }, history: { 4: { A: 4_000 }, 5: { A: 4_110 }, 6: { A: 4_220 } }, contributions: monthly('A', 100, 4, 7) });
    // 500 € and no contribution recorded: part of the curve, with no capital to draw.
    expect(withB(500).line).toBeNull();
    expect(withB(0).line?.capital).toEqual([4_000, 4_100, 4_200, 4_300]);
  });
});

describe('a gain under fifty cents prints «0 €» with no colour', () => {
  it('in the line, and in the columns of the two contributors', () => {
    const { line } = read({
      now: 7,
      live: { A: 4_300.3 },
      history: { 4: { A: 4_000 }, 5: { A: 4_100 }, 6: { A: 4_200 } },
      contributions: monthly('A', 100, 4, 7),
    });
    expect(line?.marketGain).toBeCloseTo(0.3, 2);

    const green = getMetricValueColor(1, 'percentage');
    const table = (gain: number) =>
      renderToStaticMarkup(
        createElement(PensionPairTable, {
          model: { names: ['Anna', 'Marco'], rows: [{ key: 'gain', label: 'Guadagno', format: 'signed-euro', values: [gain, gain] }], extraRows: [] },
          extraRows: 0,
          caption: 'Prova',
        }),
      );
    expect(table(30)).toContain(green);
    expect(table(0.3)).not.toContain(green);
  });
});
