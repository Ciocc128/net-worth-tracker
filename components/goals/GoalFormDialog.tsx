/**
 * Dialog for creating/editing investment goals.
 * Includes preset templates for quick creation and optional recommended allocation.
 */

'use client';

import { useState } from 'react';
import { AssetClass } from '@/types/assets';
import { ASSET_CLASS_LABELS, ASSET_CLASS_SEQUENCE } from '@/lib/utils/allocationUtils';
import {
  InvestmentGoal,
  GoalPriority,
  GOAL_TEMPLATES,
  GOAL_COLORS,
} from '@/types/goals';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { EMPTY_DRAFT, EURO, draftProblem, isUnreadable, isWholeSum, readableValue, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';
import { GOAL_CONTRIBUTION_LIMITS, GOAL_SHARE, GOAL_SHARE_LIMITS, GOAL_TARGET_LIMITS } from '@/lib/utils/allocationFigures';
import { DateField } from '@/components/ui/date-field';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatPercentageIt } from '@/lib/utils/formatters';
import { Check, Loader2 } from 'lucide-react';

interface GoalFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (goal: InvestmentGoal) => Promise<void>;
  goal: InvestmentGoal | null;
  existingGoals: InvestmentGoal[];
}

const PRIORITY_OPTIONS: { value: GoalPriority; label: string }[] = [
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Media' },
  { value: 'bassa', label: 'Bassa' },
];

type AllocationDrafts = Partial<Record<AssetClass, NumberDraft>>;

const seedAllocation = (allocation: Partial<Record<AssetClass, number>> | undefined): AllocationDrafts =>
  Object.fromEntries(Object.entries(allocation ?? {}).map(([cls, value]) => [cls, seedDraft(value, GOAL_SHARE)]));

const shareFieldId = (cls: AssetClass) => `goalShare-${cls}`;

/**
 * Every class, in the app's order and with the app's labels. Derived, not hand-written: the old
 * literal listed six of eight, so a goal could never point at Trend Following or Carry — and it
 * spelled two of the six differently from the rest of the app («Liquidita», «Crypto»).
 */
const ALLOCATION_CLASSES: { value: AssetClass; label: string }[] = ASSET_CLASS_SEQUENCE.map(
  (value) => ({ value, label: ASSET_CLASS_LABELS[value] ?? value })
);

export function GoalFormDialog({
  open,
  onClose,
  onSave,
  goal,
}: GoalFormDialogProps) {
  const isEditing = !!goal;

  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState(EMPTY_DRAFT);
  const [targetDate, setTargetDate] = useState('');
  const [monthlyContribution, setMonthlyContribution] = useState(EMPTY_DRAFT);
  const [priority, setPriority] = useState<GoalPriority>('media');
  const [color, setColor] = useState(GOAL_COLORS[0]);
  const [notes, setNotes] = useState('');
  const [countsInFire, setCountsInFire] = useState(false);
  const [allocation, setAllocation] = useState<AllocationDrafts>({});
  // A save was refused: every field with something wrong says it, left or not.
  const [refused, setRefused] = useState(false);
  const [saving, setSaving] = useState(false);

  // Reset the form on open — and when the edited goal changes while open — during render
  // (React's adjust-state-during-render) rather than in an effect (react-hooks/set-state-in-
  // effect): the seeded form is the one painted, never the previous draft for a frame.
  const [seededFor, setSeededFor] = useState<{ open: boolean; goal: typeof goal }>({
    open: false,
    goal: null,
  });
  if (seededFor.open !== open || seededFor.goal !== goal) {
    setSeededFor({ open, goal });
    if (open) {
      setRefused(false);
      if (goal) {
        setName(goal.name);
        setTargetAmount(seedDraft(goal.targetAmount, EURO));
        setTargetDate(goal.targetDate || '');
        setMonthlyContribution(seedDraft(goal.monthlyContribution, EURO));
        setPriority(goal.priority);
        setColor(goal.color);
        setNotes(goal.notes || '');
        setCountsInFire(goal.countsInFire === true);
        setAllocation(seedAllocation(goal.recommendedAllocation));
      } else {
        setName('');
        setTargetAmount(EMPTY_DRAFT);
        setTargetDate('');
        setMonthlyContribution(EMPTY_DRAFT);
        setPriority('media');
        setColor(GOAL_COLORS[0]);
        setNotes('');
        setCountsInFire(false);
        setAllocation({});
      }
    }
  }

  const handleTemplateSelect = (templateName: string) => {
    const template = GOAL_TEMPLATES.find((t) => t.name === templateName);
    if (!template) return;
    setName(template.name);
    setPriority(template.priority);
    setColor(template.color);
    setAllocation(seedAllocation(template.recommendedAllocation));
    setCountsInFire(template.countsInFire === true);
  };

  const handleAllocationChange = (cls: AssetClass, draft: NumberDraft) => setAllocation((prev) => ({ ...prev, [cls]: draft }));

  // The classes that carry a share: an empty row and a 0 are no class of the goal.
  const shares = Object.entries(allocation).flatMap(([cls, draft]) => {
    const value = readableValue(draft);
    return value !== null && value > 0 ? [[cls, value] as const] : [];
  });
  const unreadShares = Object.values(allocation).some(isUnreadable);
  const allocationTotal = shares.reduce((sum, [, value]) => sum + value, 0);
  const isAllocationValid = !unreadShares && (shares.length === 0 || isWholeSum(allocationTotal));
  const target = readableValue(targetAmount);

  const problems: { id: string; message: string | null }[] = [
    { id: 'goalTarget', message: draftProblem(targetAmount, EURO, GOAL_TARGET_LIMITS) },
    { id: 'goalContribution', message: draftProblem(monthlyContribution, EURO, GOAL_CONTRIBUTION_LIMITS) },
    ...ALLOCATION_CLASSES.map(({ value }) => ({
      id: shareFieldId(value),
      message: draftProblem(allocation[value] ?? EMPTY_DRAFT, GOAL_SHARE, GOAL_SHARE_LIMITS),
    })),
  ];
  const problemOf = (id: string) => (refused ? (problems.find((problem) => problem.id === id)?.message ?? undefined) : undefined);

  const handleSubmit = async () => {
    if (!name.trim()) return;
    const wrong = problems.find((problem) => problem.message !== null);
    if (wrong) {
      setRefused(true);
      document.getElementById(wrong.id)?.focus();
      return;
    }
    if (!isAllocationValid) return;

    setSaving(true);
    // `.finally` on a promise, not a try/finally: the React Compiler cannot lower the statement.
    // A failed save still rejects to the caller, as it did.
    const save = async () => {
      const now = new Date();
      const contribution = readableValue(monthlyContribution);
      const goalData: InvestmentGoal = {
        id: goal?.id || crypto.randomUUID(),
        name: name.trim(),
        targetAmount: target ?? undefined,
        targetDate: targetDate || undefined,
        monthlyContribution: contribution ?? undefined,
        priority,
        color,
        recommendedAllocation: shares.length > 0 ? Object.fromEntries(shares) : undefined,
        notes: notes.trim() || undefined,
        countsInFire,
        createdAt: goal?.createdAt ?? now,
        updatedAt: now,
      };
      await onSave(goalData);
    };
    await save().finally(() => setSaving(false));
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      eyebrow="FIRE · Traguardi"
      title={isEditing ? 'Modifica traguardo' : 'Nuovo traguardo'}
      reading={
        targetDate
          ? 'Con una scadenza il traguardo entra nel verdetto: la pagina dirà se sei in rotta e quanto manca al ritmo attuale.'
          : 'Senza scadenza il traguardo resta fuori dal verdetto: la pagina ne stima l’arrivo, ma non giudica un ritardo che nessuna data definisce.'
      }
      width="md"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={
              saving ||
              !name.trim() ||
              (!unreadShares && !isAllocationValid)
            }
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {saving ? 'Salvataggio...' : isEditing ? 'Salva modifiche' : 'Crea traguardo'}
          </Button>
        </>
      }
    >
        <div className="space-y-4">
          {/* Quick templates (create mode only) */}
          {!isEditing && (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Template rapidi</Label>
              <div className="flex flex-wrap gap-2">
                {GOAL_TEMPLATES.map((t) => (
                  <Button
                    key={t.name}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleTemplateSelect(t.name)}
                    className="text-xs"
                    style={{
                      borderColor: name === t.name ? t.color : undefined,
                      color: name === t.name ? t.color : undefined,
                    }}
                  >
                    {t.name}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Name */}
          <div className="space-y-1">
            <Label htmlFor="goalName">Nome *</Label>
            <Input
              id="goalName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="es. Acquisto Casa"
              maxLength={50}
            />
          </div>

          {/* Target amount */}
          <div className="space-y-1">
            <Label htmlFor="goalTarget">Importo del traguardo (EUR)</Label>
            <NumberField
              id="goalTarget"
              rule={EURO}
              value={targetAmount}
              onChange={setTargetAmount}
              placeholder="es. 200.000"
              refused={refused}
              error={problemOf('goalTarget')}
            />
          </div>

          {/* Target date */}
          <div className="space-y-1">
            <Label htmlFor="goalDate">Data del traguardo (opzionale)</Label>
            <DateField id="goalDate" value={targetDate} onChange={setTargetDate} />
          </div>

          {/* Monthly contribution */}
          <div className="space-y-1">
            <Label htmlFor="goalContribution">Contributo Mensile (opzionale)</Label>
            <NumberField
              id="goalContribution"
              rule={EURO}
              value={monthlyContribution}
              onChange={setMonthlyContribution}
              placeholder="es. 500"
              refused={refused}
              error={problemOf('goalContribution')}
            />
            <p className="text-xs text-muted-foreground">
              Quanto pensi di versare ogni mese: serve a stimare quando raggiungerai
              il traguardo.
            </p>
          </div>

          {/* Counts in the FIRE plan (RO1) */}
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor="goalCountsInFire">Alla scadenza lo spendo</Label>
              <p className="text-xs text-muted-foreground">
                Conta nel piano FIRE come uscita nell&apos;anno della scadenza
                {target !== null && target > 0 && targetDate ? '.' : ': serve un importo e una scadenza.'}
              </p>
            </div>
            <Switch id="goalCountsInFire" checked={countsInFire} onCheckedChange={setCountsInFire} />
          </div>

          {/* Priority */}
          <div className="space-y-1">
            <Label>Priorita</Label>
            <Select
              value={priority}
              onValueChange={(v) => setPriority(v as GoalPriority)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Color picker */}
          <div className="space-y-1">
            <Label>Colore</Label>
            <div className="flex flex-wrap gap-2">
              {GOAL_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className="w-7 h-7 rounded-full border-2 flex items-center justify-center transition-[border-color]"
                  style={{
                    backgroundColor: c,
                    // var(--foreground) adapts to theme; transparent when not active
                    borderColor: color === c ? 'var(--foreground)' : 'transparent',
                  }}
                >
                  {color === c && (
                    <Check className="h-3.5 w-3.5 text-white" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Recommended Allocation */}
          <div className="space-y-2">
            <Label className="text-sm">Allocazione Consigliata (opzionale)</Label>
            <p className="text-xs text-muted-foreground">
              Definisci il mix ideale di asset class per questo traguardo
            </p>
            <div className="grid grid-cols-2 gap-2">
              {ALLOCATION_CLASSES.map((cls) => (
                <div key={cls.value} className="flex items-start gap-2">
                  <div className="w-20 shrink-0">
                    <NumberField
                      id={shareFieldId(cls.value)}
                      rule={GOAL_SHARE}
                      ariaLabel={`Percentuale ${cls.label}`}
                      className="w-full text-sm"
                      messageClassName="mt-1 text-[11px]"
                      value={allocation[cls.value] ?? EMPTY_DRAFT}
                      onChange={(draft) => handleAllocationChange(cls.value, draft)}
                      refused={refused}
                      error={problemOf(shareFieldId(cls.value))}
                      placeholder="0"
                    />
                  </div>
                  <span className="pt-2.5 text-xs text-muted-foreground">% {cls.label}</span>
                </div>
              ))}
            </div>
            {(shares.length > 0 || unreadShares) && (
              <p
                className={`text-xs font-medium ${
                  isAllocationValid ? 'text-positive' : 'text-destructive'
                }`}
              >
                Totale: {unreadShares ? '—' : formatPercentageIt(allocationTotal, 1)}
                {!isAllocationValid && ' (deve essere 100%)'}
              </p>
            )}
          </div>

          {/* Notes */}
          <div className="space-y-1">
            <Label htmlFor="goalNotes">Note (opzionale)</Label>
            <textarea
              id="goalNotes"
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Note sul traguardo..."
            />
            <p
              className={`text-xs ${
                notes.length > 400
                  ? notes.length > 480
                    ? 'text-destructive'
                    : 'text-warning-foreground'
                  : 'text-muted-foreground/60'
              }`}
            >
              {notes.length}/500
            </p>
          </div>
        </div>
    </ResponsiveModal>
  );
}
