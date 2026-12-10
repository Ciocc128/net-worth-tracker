/**
 * «Dove va il lordo» below 608px (PA1 P5, D-PA8; PA-K7): no chart, a share bar and ranked rows with the CENTS (the chart
 * itself prints whole euros, D-PA5). Rendered to a string with react-dom/server: the cell is not measured there, so the
 * tile draws what it draws before it knows its width — the narrow drawing, and no chunk is asked for. Figures from the nine
 * synthetic payslips (invented and round): July's plan assigned 5.500,00, taxes 2.500,00, the refund 2.400,00 typed.
 */
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildGrossFlow } from '@/lib/payslips/summary/grossFlow';
import { SCENARIO_MONTHS, SCENARIO_YEAR, buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip } from '@/types/payslip';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
// chartService pulls in the client Firebase SDK; the bar only needs its it-IT percentage.
vi.mock('@/lib/services/chartService', async () => {
  const { formatPercentageIt } = await import('@/lib/utils/formatters');
  return { formatPercentage: (value: number, decimals = 2) => formatPercentageIt(value, decimals), formatCurrencyForSankey: (v: number) => String(v) };
});

import { GrossFlowTile } from '@/components/payslips/GrossFlowTile';

function payslips(): Payslip[] {
  const julyIndex = SCENARIO_MONTHS.indexOf(7);
  return buildScenarios().map((s, i) => ({
    ...s.expected,
    id: `p${i}`,
    userId: 'u',
    accountId: 'u',
    employerId: 'e',
    sequence: 1,
    parser: 'intesa-sanpaolo@1',
    fieldSources: {},
    manualEdits: {},
    checks: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...(i === julyIndex ? { offPayslip: [{ kind: 'sellToCoverRefund' as const, amount: 2400 }] } : {}),
  }));
}

describe('GrossFlowTile narrow drawing (PA-K7)', () => {
  const html = renderToStaticMarkup(createElement(GrossFlowTile, { flow: buildGrossFlow(payslips(), SCENARIO_YEAR) }));
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('is a bar and rows, never an svg chart', () => {
    expect(html).toContain('data-testid="gross-flow-bars"');
    expect(html).not.toContain('<svg');
  });

  it('writes the cents on the rows: the net on the payslips 13.833,51 without the refund, the plan’s taxes 2.500,00 beside it', () => {
    // July's refund 2.400,00 is off the payslip: the net on the payslips is the nine collected 13.833,51 (the Esploso column
    // «Incassato» of the scenarios, July −682,83) — the refund is not in it (D-PA1).
    expect(text).toContain('Netto in busta');
    expect(text).toMatch(/13\.?833,51/);
    expect(text).toContain('Imposte del piano');
    expect(text).toMatch(/2\.?500,00/);
  });

  it('the plan reads «Resta nel piano» with its note, and the cash from the Sell to Cover (2.400,00 + 3.100,00)', () => {
    expect(text).toContain('Il piano azionario ti ha assegnato');
    expect(text).toContain('Contanti dal Sell to Cover');
    expect(text).toMatch(/2\.?400,00/);
    expect(text).toContain('Resta nel piano');
    expect(text).toContain('valore all’assegnazione');
    expect(text).toMatch(/3\.?100,00/);
    expect(text).not.toContain('Azioni tenute');
  });
});
