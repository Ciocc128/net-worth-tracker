/**
 * Generate dummy/test data for portfolio testing
 *
 * Use Cases:
 * - Testing Hall of Fame rankings
 * - Testing FIRE calculator with historical data
 * - Visualizing chart patterns without real data
 *
 * Features:
 * - Configurable growth rate and months
 * - Optional expense/income data generation
 * - Cross-validation (expenses < income)
 */
'use client';

import { useState } from 'react';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { describeDummySnapshotResult, generateDummySnapshots } from '@/lib/services/dummySnapshotGenerator';
import { EURO, draftProblem, readableValue, seedDraft, type NumberDraft, type NumberRule } from '@/lib/utils/numberInput';
import { toast } from 'sonner';

interface CreateDummySnapshotModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
}

/** Monthly growth: a fall too, never below −100%. */
const GROWTH: NumberRule = { kind: 'percent', signed: true, min: -100 };

const seedNetWorth = () => seedDraft(50000, EURO);
const seedGrowth = () => seedDraft(0.8, GROWTH);
const seedIncome = () => seedDraft(3000, EURO);
const seedExpenses = () => seedDraft(2500, EURO);

export function CreateDummySnapshotModal({
  open,
  onOpenChange,
  userId,
}: CreateDummySnapshotModalProps) {
  const [initialNetWorth, setInitialNetWorth] = useState<NumberDraft>(seedNetWorth);
  const [monthlyGrowthRate, setMonthlyGrowthRate] = useState<NumberDraft>(seedGrowth);
  const [numberOfMonths, setNumberOfMonths] = useState<string>('24');
  const [averageMonthlyIncome, setAverageMonthlyIncome] = useState<NumberDraft>(seedIncome);
  const [averageMonthlyExpenses, setAverageMonthlyExpenses] = useState<NumberDraft>(seedExpenses);
  const [generateExpenses, setGenerateExpenses] = useState(true);
  // After a refused submit every field says what is wrong with it.
  const [isRefused, setIsRefused] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const netWorth = readableValue(initialNetWorth) ?? 0;
  const growthRate = readableValue(monthlyGrowthRate) ?? 0;
  const income = readableValue(averageMonthlyIncome) ?? 0;
  const expenses = readableValue(averageMonthlyExpenses) ?? 0;

  const incomeProblem = generateExpenses
    ? draftProblem(averageMonthlyIncome, EURO, { required: 'Inserisci le entrate mensili', positive: 'Le entrate devono essere maggiori di zero' })
    : null;
  const expensesProblem = generateExpenses
    ? (draftProblem(averageMonthlyExpenses, EURO, { required: 'Inserisci le spese mensili, anche 0' }) ??
      (incomeProblem === null && expenses >= income ? 'Le spese devono essere minori delle entrate' : null))
    : null;
  const problems = {
    'initial-net-worth': draftProblem(initialNetWorth, EURO, {
      required: 'Inserisci il patrimonio iniziale',
      positive: 'Il patrimonio iniziale deve essere maggiore di zero',
    }),
    'growth-rate': draftProblem(monthlyGrowthRate, GROWTH, {
      required: 'Inserisci la crescita mensile, anche 0',
      min: { value: -100, message: 'La crescita non può essere sotto −100%' },
    }),
    'average-income': incomeProblem,
    'average-expenses': expensesProblem,
  };
  const errorOf = (field: keyof typeof problems) => (isRefused ? (problems[field] ?? undefined) : undefined);

  /**
   * The figures first, each said under its own field, then the months (1-120, prevents infinite loops).
   */
  const handleGenerate = async () => {
    const months = parseInt(numberOfMonths);

    const refused = Object.entries(problems).find(([, problem]) => problem !== null);
    if (refused) {
      setIsRefused(true);
      document.getElementById(refused[0])?.focus();
      return;
    }

    if (isNaN(months) || months <= 0 || months > 120) {
      toast.error('Inserisci un numero di mesi valido (1-120)');
      return;
    }

    setIsGenerating(true);

    // Computed before the try, and `setIsGenerating(false)` after the catch rather than in a
    // `finally`: the React Compiler cannot lower conditionals in a try block, nor try/finally.
    const incomeToSeed = generateExpenses ? income : undefined;
    const expensesToSeed = generateExpenses ? expenses : undefined;
    try {
      const result = await generateDummySnapshots({
        userId,
        initialNetWorth: netWorth,
        monthlyGrowthRate: growthRate,
        numberOfMonths: months,
        averageMonthlyIncome: incomeToSeed,
        averageMonthlyExpenses: expensesToSeed,
      });

      toast.success(describeDummySnapshotResult(result, generateExpenses));
      onOpenChange(false);

      // Reset form
      setIsRefused(false);
      setInitialNetWorth(seedNetWorth());
      setMonthlyGrowthRate(seedGrowth());
      setNumberOfMonths('24');
      setAverageMonthlyIncome(seedIncome());
      setAverageMonthlyExpenses(seedExpenses());
    } catch (error) {
      console.error('Error generating dummy snapshots:', error);
      toast.error('Errore durante la creazione degli snapshot');
    }
    setIsGenerating(false);
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={() => onOpenChange(false)}
      eyebrow="Impostazioni · Dati di test"
      title="Genera dati di test"
      reading="I dati finiscono nelle stesse collezioni di quelli veri, indietro nel tempo a partire da oggi: li riconosci solo dal pulsante che li elimina tutti."
      width="sm"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isGenerating}>
            Annulla
          </Button>
          <Button onClick={handleGenerate} disabled={isGenerating}>
            {isGenerating ? 'Generazione...' : generateExpenses ? 'Genera dati di test' : 'Genera snapshot'}
          </Button>
        </>
      }
    >
        <div className="grid gap-4">
          {/* Net Worth Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">Dati patrimonio</h3>

            <div className="grid gap-2">
              <Label htmlFor="initial-net-worth">
                Net Worth Iniziale (€)
              </Label>
              <NumberField
                id="initial-net-worth"
                rule={EURO}
                value={initialNetWorth}
                onChange={setInitialNetWorth}
                error={errorOf('initial-net-worth')}
                placeholder="50.000"
              />
              <p className="text-xs text-muted-foreground">
                Valore di partenza del patrimonio
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="growth-rate">
                Crescita Mensile (%)
              </Label>
              <NumberField
                id="growth-rate"
                rule={GROWTH}
                value={monthlyGrowthRate}
                onChange={setMonthlyGrowthRate}
                error={errorOf('growth-rate')}
                placeholder="0,8"
              />
              <p className="text-xs text-muted-foreground">
                Percentuale di crescita mensile media del portfolio (0,5-1,0% realistico → 6-12% annuo)
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="number-of-months">
                Numero di Mesi
              </Label>
              <Input
                id="number-of-months"
                // eslint-disable-next-line no-restricted-syntax -- months
                type="number"
                value={numberOfMonths}
                onChange={(e) => setNumberOfMonths(e.target.value)}
                placeholder="24"
                min="1"
                max="120"
              />
              <p className="text-xs text-muted-foreground">
                Quanti mesi di storico generare (max 120)
              </p>
            </div>
          </div>

          {/* Expenses Section */}
          <div className="space-y-4 border-t pt-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Genera Spese ed Entrate</h3>
                <p className="text-xs text-muted-foreground">
                  Crea anche dati fittizi per testare Hall of Fame e FIRE
                </p>
              </div>
              <Switch
                id="generate-expenses"
                checked={generateExpenses}
                onCheckedChange={setGenerateExpenses}
              />
            </div>

            {generateExpenses && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="average-income">
                    Entrate Mensili Medie (€)
                  </Label>
                  <NumberField
                    id="average-income"
                    rule={EURO}
                    value={averageMonthlyIncome}
                    onChange={setAverageMonthlyIncome}
                    error={errorOf('average-income')}
                    placeholder="3.000"
                  />
                  <p className="text-xs text-muted-foreground">
                    Media delle entrate mensili (con variabilità ±8%)
                  </p>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="average-expenses">
                    Spese Mensili Medie (€)
                  </Label>
                  <NumberField
                    id="average-expenses"
                    rule={EURO}
                    value={averageMonthlyExpenses}
                    onChange={setAverageMonthlyExpenses}
                    error={errorOf('average-expenses')}
                    placeholder="2.500"
                  />
                  <p className="text-xs text-muted-foreground">
                    Media delle spese mensili (distribuite tra fisse, variabili e debiti)
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="rounded-lg bg-warning p-3 border border-warning-border">
            <p className="text-xs text-warning-foreground">
              <strong>Attenzione:</strong> I dati verranno salvati nelle stesse collection
              dei dati reali. Puoi eliminarli usando il pulsante &quot;Elimina Tutti i Dati Dummy&quot;
              in questa pagina o manualmente da Firebase Console.
            </p>
          </div>
        </div>
    </ResponsiveModal>
  );
}
