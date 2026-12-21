import { Label } from '@/components/ui/label';
import { NarrativeText } from '@/components/ui/narrative-text';
import { Switch } from '@/components/ui/switch';
import { ALERTS_SETTING_FOOTER, ALERTS_SETTING_READING } from '@/lib/utils/budgetNarrative';
import { DEFAULT_ALERT_THRESHOLDS } from '@/types/budget';
import { cn } from '@/lib/utils';

interface AlertThresholdsProps {
  enabled: boolean;
  thresholds: number[];
  onEnabledChange: (enabled: boolean) => void;
  onThresholdsChange: (thresholds: number[]) => void;
  disabled: boolean;
}

/** «Avvisi soglia»: here and in the monthly email. */
export function AlertThresholds({ enabled, thresholds, onEnabledChange, onThresholdsChange, disabled }: AlertThresholdsProps) {
  const toggle = (threshold: number) =>
    onThresholdsChange(
      thresholds.includes(threshold) ? thresholds.filter((t) => t !== threshold) : [...thresholds, threshold].sort((a, b) => a - b),
    );

  return (
    <>
      <NarrativeText segments={ALERTS_SETTING_READING} className="text-[13px] leading-[1.45] text-foreground" />
      {/* The label is the switch's 44px target on touch: it toggles through `htmlFor`. */}
      <div className="flex min-h-11 items-center justify-between gap-3 pointer-fine:min-h-0">
        <Label htmlFor="alerts-enabled" className="flex min-h-11 flex-1 cursor-pointer items-center text-[13px] pointer-fine:min-h-0">
          Avvisi attivi
        </Label>
        <Switch id="alerts-enabled" checked={enabled} disabled={disabled} onCheckedChange={onEnabledChange} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Soglie di avviso">
        {DEFAULT_ALERT_THRESHOLDS.map((threshold) => {
          const active = thresholds.includes(threshold);
          return (
            <button
              key={threshold}
              type="button"
              aria-pressed={active}
              disabled={disabled || !enabled}
              onClick={() => toggle(threshold)}
              className={cn(
                'h-11 min-w-11 rounded-full border px-3.5 font-mono text-[12px] tabular-nums transition-colors disabled:opacity-50 pointer-fine:h-8 pointer-fine:min-w-0 pointer-fine:px-3',
                active ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground',
              )}
            >
              {threshold}%
            </button>
          );
        })}
      </div>
      <NarrativeText segments={ALERTS_SETTING_FOOTER} className="text-[11px] leading-[1.45] text-muted-foreground" />
    </>
  );
}
