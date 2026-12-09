/**
 * «Effetto dei target» (AR6, doc/allocazione-revisione/README.md § 5.5, criteri 22–23).
 *
 * Fixture del dossier, cifre inventate e tonde: 100.000 € = Azioni 70.000 + Obbligazioni 30.000, tutto
 * negoziabile, regola 5/25. Valori attesi calcolati a mano, non copiati dal codice:
 *  - bozza 70/30: nessuno scarto → niente da muovere, bought = sold = 0;
 *  - bozza 50/50: Azioni oggi 70%, target 50% → scarto +20; banda 5/25 sul target 50 = min(5; 12,5) = 5 → VENDI
 *    20% × 100.000 = 20.000 €; Obbligazioni oggi 30%, target 50% → scarto −20 → COMPRA 20.000 €;
 *  - modello con Azioni 60% contro bozza 50: scarto 10 punti > 1 → una riga «10 punti sopra il nuovo target»;
 *  - bozza 50/45 (totale 95%): il problema, nessuna riga.
 */
import { describe, expect, it, vi } from 'vitest';

// Some module in the narrative's graph reaches the client SDK at load: same convention as compareAllocations.test.ts.
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import { compareAllocations } from '@/lib/utils/allocationComparison';
import { findSliceTargetProblem, sliceTargets, composeTargets } from '@/lib/utils/targetsDraft';
import { buildTargetsEffect, modelWeightByClass } from '@/lib/utils/targetsEffect';
import { describeModelGap, describeTargetsEffect, describeTargetsEffectAnswer, describeTargetsEffectProblem } from '@/lib/utils/allocazioneNarrative';
import { DEFAULT_REBALANCE_RULE } from '@/lib/utils/allocationUtils';
import { narrativeToText } from '@/lib/utils/narrative';

const asset = (id: string, assetClass: Asset['assetClass'], value: number): Asset =>
  ({
    id,
    userId: 'u1',
    ticker: id.toUpperCase(),
    name: id,
    type: 'etf',
    assetClass,
    currency: 'EUR',
    quantity: 1,
    currentPrice: value,
    lastPriceUpdate: new Date(0),
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }) as Asset;

const ASSETS = [asset('azioni', 'equity', 70_000), asset('obblig', 'bonds', 30_000)];
const targets = (equity: number, bonds: number): AssetAllocationTarget => ({
  equity: { targetPercentage: equity },
  bonds: { targetPercentage: bonds },
});
const band = DEFAULT_REBALANCE_RULE.band;
const run = (draftTargets: AssetAllocationTarget, model: Parameters<typeof buildTargetsEffect>[0]['model'] = null) => {
  const result = buildTargetsEffect({ inAllocation: ASSETS, draftTargets, band, model, compare: compareAllocations, tradableByClass: { equity: 70_000, bonds: 30_000 } });
  if ('problem' in result) throw new Error('unexpected problem');
  return result;
};

describe('buildTargetsEffect', () => {
  it('70/30: niente da muovere', () => {
    const effect = run(targets(70, 30));
    expect(effect.bought).toBe(0);
    expect(effect.sold).toBe(0);
    expect(narrativeToText(describeTargetsEffect(effect, band))).toBe('Con questi target, con la regola 5/25, Bilanciamento non muoverebbe nulla.');
    expect(narrativeToText(describeTargetsEffectAnswer(effect)!)).toContain('niente da muovere');
  });

  it('50/50: vende 20.000 € di azioni e compra 20.000 € di obbligazioni', () => {
    const effect = run(targets(50, 50));
    expect(effect.sold).toBe(20_000);
    expect(effect.bought).toBe(20_000);
    const equity = effect.rows.find((row) => row.assetClass === 'equity')!;
    expect([equity.action, equity.currentPct, equity.targetPct, equity.amount]).toEqual(['VENDI', 70, 50, 20_000]);
    const text = narrativeToText(describeTargetsEffect(effect, band)).replace(/ /g, ' ');
    expect(text).toBe('Con questi target, con la regola 5/25, Bilanciamento venderebbe 20.000 € di azioni e comprerebbe 20.000 € di obbligazioni.');
    // Parole e cifre senza spazio nell'etichetta di riga: la distanza la disegna la riga (`RowAnswerText`).
    expect(describeTargetsEffectAnswer(effect)!.map((segment) => segment.text.replace(/\u00a0/g, ' '))).toEqual(['compri', '20.000 €', '·', 'vendi', '20.000 €']);
  });

  it('la banda della bozza decide: con ±25 lo scarto di 20 punti è in linea', () => {
    const effect = buildTargetsEffect({
      inAllocation: ASSETS,
      draftTargets: targets(50, 50),
      band: { type: 'fixed', pp: 25 },
      model: null,
      compare: compareAllocations,
    });
    if ('problem' in effect) throw new Error('unexpected problem');
    expect(effect.sold + effect.bought).toBe(0);
  });

  it('con un modello ad Azioni 60% contro un target 50: una riga «10 punti sopra»', () => {
    const model = { weights: [{ assetId: 'azioni', targetPercentage: 60 }, { assetId: 'obblig', targetPercentage: 40 }] };
    expect(modelWeightByClass(model, ASSETS)).toEqual({ equity: 60, bonds: 40 });
    const effect = run(targets(50, 50), model);
    expect(effect.modelGaps).toEqual([
      { assetClass: 'equity', label: 'Azioni', modelPct: 60, targetPct: 50 },
      { assetClass: 'bonds', label: 'Obbligazioni', modelPct: 40, targetPct: 50 },
    ]);
    expect(narrativeToText(describeModelGap(effect.modelGaps[0]))).toBe(
      'Il portafoglio modello pesa Azioni 60%, 10 punti sopra il nuovo target: ricalcolalo dopo il salvataggio.',
    );
  });

  it('un modello entro 1 punto dal target non fa rumore', () => {
    const model = { weights: [{ assetId: 'azioni', targetPercentage: 70.5 }, { assetId: 'obblig', targetPercentage: 29.5 }] };
    expect(run(targets(70, 30), model).modelGaps).toEqual([]);
  });

  it('bozza 50/45: il problema del totale, nessuna riga', () => {
    const slice = sliceTargets(null, targets(50, 45));
    const problem = findSliceTargetProblem(slice);
    expect(problem).toEqual({ kind: 'total-below-100', total: 95 });
    const result = buildTargetsEffect({ inAllocation: ASSETS, draftTargets: composeTargets(slice), band, model: null, compare: compareAllocations, problem });
    expect(result).toEqual({ problem: { kind: 'total-below-100', total: 95 } });
    expect(narrativeToText(describeTargetsEffectProblem(problem!))).toBe("Il totale è 95%: l'effetto si calcola quando arriva a 100.");
  });

  it('è una lettura: non chiama nulla fuori dagli argomenti (compare iniettata, nessuna scrittura)', () => {
    let calls = 0;
    buildTargetsEffect({ inAllocation: ASSETS, draftTargets: targets(70, 30), band, model: null, compare: (a, t) => { calls += 1; return compareAllocations(a, t); } });
    expect(calls).toBe(1);
  });
});
