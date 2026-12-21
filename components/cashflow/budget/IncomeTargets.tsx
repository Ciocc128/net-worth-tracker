'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BudgetDeleteButton } from '@/components/cashflow/budget/BudgetDeleteButton';
import { PlanAmountField } from '@/components/cashflow/budget/PlanAmountField';
import { budgetRowLabel, buildBudgetItem, listBudgetChoices, orderSectionRows } from '@/lib/utils/budgetDraft';
import { itemsOf, parsePlanAmount, plainAmountText, type BudgetDraft } from '@/lib/utils/budgetPlanDraft';
import { describeBudgetDeleteConsequence } from '@/lib/utils/budgetNarrative';
import type { ExpenseCategory } from '@/types/expenses';

interface IncomeTargetsProps {
  drafts: BudgetDraft[];
  onChange: (drafts: BudgetDraft[]) => void;
  categories: ExpenseCategory[];
  disabled: boolean;
  announce: (text: string) => void;
}

/** «Obiettivi di entrata» as they were in «Tetto e budget» (D-PB12): the page does not show them, the emails read them. */
export function IncomeTargets({ drafts, onChange, categories, disabled, announce }: IncomeTargetsProps) {
  const [adding, setAdding] = useState(false);
  const [choiceKey, setChoiceKey] = useState('');
  const [amountText, setAmountText] = useState('');
  const [armedId, setArmedId] = useState<string | null>(null);

  const targets = orderSectionRows(drafts.map((draft) => draft.item), 'income', categories);
  const choices = adding ? listBudgetChoices('income', categories, drafts.map((draft) => draft.item)) : [];
  const amount = parsePlanAmount(amountText);

  const close = () => {
    setAdding(false);
    setChoiceKey('');
    setAmountText('');
  };
  const add = () => {
    const choice = choices.find((candidate) => candidate.key === choiceKey);
    if (!choice || amount === null) return;
    const item = buildBudgetItem(choice, 'income', amount, itemsOf(drafts), crypto.randomUUID());
    onChange([...drafts, { item, text: plainAmountText(amount), saved: false }]);
    close();
  };

  return (
    <>
      <p className="text-[12px] text-muted-foreground">Al mese, per categoria: qui e nelle email, la pagina non li mostra.</p>
      {targets.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {targets.map((item) => {
            const label = budgetRowLabel(item);
            const draft = drafts.find((candidate) => candidate.item.id === item.id)!;
            return (
              <li key={item.id} data-row className="flex flex-col gap-1 py-1.5">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px]">{label}</span>
                  <PlanAmountField
                    column
                    className="h-11 w-32 shrink-0 pointer-fine:h-8"
                    value={draft.text}
                    disabled={disabled}
                    ariaLabel={`Importo atteso di ${label}`}
                    onChange={(text) =>
                      onChange(
                        drafts.map((d) => (d === draft ? { ...d, text, item: { ...d.item, amount: parsePlanAmount(text) ?? d.item.amount } } : d)),
                      )
                    }
                  />
                  <BudgetDeleteButton
                    label={label}
                    kind="income"
                    disabled={disabled}
                    onDelete={() => onChange(drafts.filter((d) => d !== draft))}
                    announce={announce}
                    onArmedChange={(armed) => setArmedId((current) => (armed ? item.id : current === item.id ? null : current))}
                    variant="icon"
                  />
                </div>
                {armedId === item.id && <p className="text-[11px] text-destructive">{describeBudgetDeleteConsequence('income', label)}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <div className="flex flex-col gap-2" role="group" aria-label="Nuovo obiettivo di entrata">
          <Label htmlFor="new-income-target" className="text-[13px]">
            Categoria di entrata
          </Label>
          <Select value={choiceKey} onValueChange={setChoiceKey}>
            <SelectTrigger id="new-income-target" className="data-[size=default]:h-11 pointer-fine:data-[size=default]:h-9">
              <SelectValue placeholder="Scegli una categoria" />
            </SelectTrigger>
            <SelectContent>
              {choices.length === 0 && <div className="px-2 py-1.5 text-sm text-muted-foreground">Ogni voce ha già un obiettivo.</div>}
              {(['Categorie', 'Sottocategorie'] as const).map((group) => {
                const inGroup = choices.filter((choice) => choice.group === group);
                return inGroup.length === 0 ? null : (
                  <SelectGroup key={group}>
                    <SelectLabel>{group}</SelectLabel>
                    {inGroup.map((choice) => (
                      <SelectItem key={choice.key} value={choice.key}>
                        {choice.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                );
              })}
            </SelectContent>
          </Select>
          <div className="flex flex-wrap items-center gap-2">
            <PlanAmountField className="h-11 w-36 pointer-fine:h-9" value={amountText} onChange={setAmountText} ariaLabel="Importo atteso al mese" placeholder="al mese" />
            <Button variant="outline" className="h-11 pointer-fine:h-9" onClick={add} disabled={choiceKey === '' || amount === null}>
              Aggiungi
            </Button>
            <Button variant="ghost" className="h-11 pointer-fine:h-9" onClick={close}>
              Chiudi
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" className="h-11 self-start pointer-fine:h-9" onClick={() => setAdding(true)} disabled={disabled}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Aggiungi un obiettivo
        </Button>
      )}
    </>
  );
}
