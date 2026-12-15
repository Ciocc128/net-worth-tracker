/**
 * PeriodPicker — rendering component
 *
 * All state/logic lives in usePeriodPicker (lib/hooks/usePeriodPicker.ts).
 * All types/helpers live in lib/utils/period.ts.
 *
 * Responsive:
 *   - Mobile  (< 640px): vaul Drawer bottom sheet, single-month calendar
 *   - Desktop (≥ 640px): Popover, two-month side-by-side calendar
 */
'use client';

import * as React from 'react';
import { addMonths, subMonths, format } from 'date-fns';
import { it as itLocale } from 'date-fns/locale';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  Drawer, DrawerTrigger, DrawerContent, DrawerHeader, DrawerTitle,
  DrawerDescription, DrawerFooter,
} from '@/components/ui/drawer';
import { Calendar } from '@/components/ui/calendar';
import { Button, buttonVariants } from '@/components/ui/button';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { usePeriodPicker } from '@/lib/hooks/usePeriodPicker';
import { type Period, currentMonthPeriod, currentYtdPeriod, MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { cn } from '@/lib/utils';
import { Chip } from '@/components/ui/chip';

// ─── Props ────────────────────────────────────────────────────────────────────

interface PeriodPickerProps {
  readonly value: Period;
  readonly onChange: (period: Period) => void;
  /** The oldest and newest row of the account (`useExpenseBounds`): the grid's months are on between them. */
  readonly bounds?: { oldest: Date; newest: Date } | null;
  readonly className?: string;
  /**
   * The accessible name's prefix («Periodo selezionato» by default). A page that mounts a SECOND
   * picker on the same axis (Tracciamento's Movimenti tile) names it differently, or a screen
   * reader hears two identical controls.
   */
  readonly ariaLabelPrefix?: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function PeriodPicker({ value, onChange, bounds, className, ariaLabelPrefix = 'Periodo selezionato' }: PeriodPickerProps) {
  const isMobile = useMediaQuery('(max-width: 639px)');
  // Stable reference: preset labels are relative to «today» and don't change mid-session.
  const now = React.useMemo(() => new Date(), []);
  const [customOpen, setCustomOpen] = React.useState(false);

  const {
    open, setOpen,
    calendarRange, calendarMonth, setCalendarMonth,
    fromText, toText,
    canApply, label, isCustom, rangeLabel,
    gridYear, prevGridYear, nextGridYear, setGridYear, isMonthEnabled,
    isCurrentMonthActive, isPrevMonthActive, isCurrentYtdActive,
    handlePreset, handleRangeSelect, handleApply,
    handleFromTextChange, handleToTextChange,
  } = usePeriodPicker({ value, onChange, bounds });

  // ── Shared: trigger button ─────────────────────────────────────────────────

  const triggerButton = (
    <Button
      variant="outline"
      role="combobox"
      aria-expanded={open}
      aria-label={`${ariaLabelPrefix}: ${label}`}
      className={cn(
        // 44px under a coarse pointer, the dense 36 from `desktop:` — the `h-11 → desktop:h-*`
        // idiom. It shipped at the Button default of 36px everywhere, and on this surface it is
        // the ONLY control a phone has (measured 190×36 at 390 on 2026-09-21).
        'h-11 desktop:h-9 justify-between gap-2 min-w-[190px] font-normal',
        isCustom && 'text-primary border-primary/40',
        className,
      )}
    >
      <span className="flex items-center gap-2 min-w-0">
        <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{label}</span>
      </span>
      <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
    </Button>
  );

  // ── Shared: the month grid (CF3, D-CF2) ─────────────────────────────────────
  // One year with ‹ ›, its twelve months, then «Tutto il {anno}». A month is on between the first
  // and the last month with a row (or today's month, if later): a month with something scheduled
  // opens, the rest is greyed. The period's month is highlighted; the arrows only move the grid.

  const monthGrid = (layout: 'desktop' | 'mobile') => {
    const isMobileLayout = layout === 'mobile';
    const yearActive = value.kind === 'year' && value.year === gridYear;
    return (
      <div className="flex flex-col gap-2" data-testid="period-month-grid">
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Anno precedente"
            disabled={prevGridYear === null}
            onClick={() => prevGridYear !== null && setGridYear(prevGridYear)}
            className={cn(buttonVariants({ variant: 'outline' }), 'bg-transparent p-0 opacity-50 hover:opacity-100 disabled:opacity-30', isMobileLayout ? 'h-11 w-11' : 'h-7 w-7')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-medium tabular-nums" aria-live="polite">{gridYear}</span>
          <button
            type="button"
            aria-label="Anno successivo"
            disabled={nextGridYear === null}
            onClick={() => nextGridYear !== null && setGridYear(nextGridYear)}
            className={cn(buttonVariants({ variant: 'outline' }), 'bg-transparent p-0 opacity-50 hover:opacity-100 disabled:opacity-30', isMobileLayout ? 'h-11 w-11' : 'h-7 w-7')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className={cn('grid gap-1.5', isMobileLayout ? 'grid-cols-4' : 'grid-cols-3 gap-1')} role="group" aria-label={`Mesi del ${gridYear}`}>
          {MONTH_NAMES_SHORT.map((name, i) => {
            const month = i + 1;
            const enabled = isMonthEnabled(month);
            const active = value.kind === 'month' && value.year === gridYear && value.month === month;
            return (
              <button
                key={month}
                type="button"
                disabled={!enabled}
                aria-pressed={active}
                onClick={() => handlePreset({ kind: 'month', year: gridYear, month })}
                className={cn(
                  'text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isMobileLayout ? 'h-11 rounded-full border border-border' : 'h-8 rounded-md',
                  enabled && 'hover:bg-accent hover:text-accent-foreground',
                  !enabled && 'text-muted-foreground/40 cursor-not-allowed',
                  active && 'bg-toggle-on text-toggle-on-foreground border-transparent hover:bg-toggle-on-hover hover:text-toggle-on-foreground',
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-pressed={yearActive}
          onClick={() => handlePreset({ kind: 'year', year: gridYear })}
          className={cn(
            'text-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isMobileLayout ? 'h-11 rounded-full border border-border w-full' : 'w-full text-left px-3 py-1.5 rounded-md',
            yearActive && 'bg-toggle-on text-toggle-on-foreground border-transparent hover:bg-toggle-on-hover hover:text-toggle-on-foreground',
          )}
        >
          Tutto il {gridYear}
        </button>
      </div>
    );
  };

  // ── Shared: preset list (desktop vertical) ──────────────────────────────

  const presets = (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground mb-1 px-1">
        Scorciatoie
      </p>
      <PresetButton label="Questo mese" active={isCurrentMonthActive} onClick={() => handlePreset(currentMonthPeriod())} />
      <PresetButton
        label="Mese precedente"
        active={isPrevMonthActive}
        onClick={() => {
          const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
          handlePreset({ kind: 'month', year: prev.getFullYear(), month: prev.getMonth() + 1 });
        }}
      />
      {/* «Da inizio anno» stops at today's month; the grid's «Tutto il {anno}» is January → December
          and carries what is only scheduled. Two different questions. */}
      <PresetButton label="Da inizio anno" active={isCurrentYtdActive} onClick={() => handlePreset(currentYtdPeriod())} />

      <div className="border-t border-border my-1" />
      {monthGrid('desktop')}
    </div>
  );

  // ── Mobile: chip preset list ───────────────────────────────────────────

  const mobilePresets = (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-2">
          Scorciatoie
        </p>
        <div className="flex flex-wrap gap-2">
          <Chip label="Questo mese" active={isCurrentMonthActive} onClick={() => handlePreset(currentMonthPeriod())} />
          <Chip
            label="Mese prec."
            active={isPrevMonthActive}
            onClick={() => {
              const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
              handlePreset({ kind: 'month', year: prev.getFullYear(), month: prev.getMonth() + 1 });
            }}
          />
          <Chip label="Da inizio anno" active={isCurrentYtdActive} onClick={() => handlePreset(currentYtdPeriod())} />
        </div>
      </div>
      {monthGrid('mobile')}
    </div>
  );

  // ── Shared: date text inputs + calendar ───────────────────────────────────

  const calendarSection = (numMonths: number) => {
    const isSingle = numMonths === 1;
    return (
      <div className="flex flex-col">
        <div className="flex items-end gap-2 px-3 pt-3 pb-2">
          <div className="flex flex-col gap-1 flex-1">
            <label htmlFor="period-picker-from" className="text-xs font-medium text-muted-foreground">Da</label>
            <input
              id="period-picker-from"
              type="text"
              value={fromText}
              onChange={handleFromTextChange}
              placeholder="GG/MM/AAAA"
              className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm placeholder:text-muted-foreground/40 focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <span className="pb-1.5 text-sm text-muted-foreground">–</span>
          <div className="flex flex-col gap-1 flex-1">
            <label htmlFor="period-picker-to" className="text-xs font-medium text-muted-foreground">A</label>
            <input
              id="period-picker-to"
              type="text"
              value={toText}
              onChange={handleToTextChange}
              placeholder="GG/MM/AAAA"
              className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm placeholder:text-muted-foreground/40 focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        {/* Mobile: custom ← month → header replaces the built-in caption/nav */}
        {isSingle && (
          <div className="flex items-center justify-between px-3 pt-1 pb-0">
            <button
              type="button"
              aria-label="Mese precedente"
              onClick={() => setCalendarMonth(subMonths(calendarMonth, 1))}
              className={cn(buttonVariants({ variant: 'outline' }), 'h-11 w-11 bg-transparent p-0 opacity-50 hover:opacity-100')}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-medium capitalize">
              {format(calendarMonth, 'MMMM yyyy', { locale: itLocale })}
            </span>
            <button
              type="button"
              aria-label="Mese successivo"
              onClick={() => setCalendarMonth(addMonths(calendarMonth, 1))}
              className={cn(buttonVariants({ variant: 'outline' }), 'h-11 w-11 bg-transparent p-0 opacity-50 hover:opacity-100')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        <Calendar
          mode="range"
          selected={calendarRange}
          onSelect={handleRangeSelect}
          month={calendarMonth}
          onMonthChange={setCalendarMonth}
          numberOfMonths={numMonths}
          className={cn('rounded-none', isSingle && 'pt-2')}
          {...(isSingle && {
            classNames: {
              nav: 'hidden',
              month_caption: 'hidden',
              // flex-1 on weekday/day fills the row evenly → range highlight forms a continuous band
              weekdays: 'flex',
              weekday: 'flex-1 text-muted-foreground font-normal text-[0.8rem] text-center',
              week: 'flex w-full mt-2',
              day: 'flex-1 h-9 text-center text-sm p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md [&:has([aria-selected].day-outside)]:bg-accent/50 [&:has([aria-selected])]:bg-accent first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20',
              day_button: 'w-full h-9 p-0 font-normal aria-selected:opacity-100 inline-flex items-center justify-center rounded-md text-sm hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
            },
          })}
        />
      </div>
    );
  };

  // ── Mobile: vaul Drawer bottom sheet ──────────────────────────────────────

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader className="pb-2">
            <DrawerTitle>Seleziona periodo</DrawerTitle>
            <DrawerDescription className="sr-only">
              Scegli un periodo preimpostato o seleziona un intervallo personalizzato dal calendario.
            </DrawerDescription>
          </DrawerHeader>

          <div className="flex-1 overflow-y-auto px-4 pb-2">
            {mobilePresets}

            {/* The free range sits behind «oppure» (D-CF2, 390): the grid answers most questions. */}
            <button
              type="button"
              aria-expanded={customOpen}
              onClick={() => setCustomOpen(o => !o)}
              className="mt-4 flex min-h-11 w-full items-center justify-center gap-1 text-xs text-muted-foreground"
            >
              oppure · Intervallo personalizzato
              <ChevronDown className={cn('h-3 w-3 transition-transform', customOpen && 'rotate-180')} />
            </button>
            {customOpen && (
              <div className="border border-border rounded-lg overflow-hidden">
                {calendarSection(1)}
                <div className="border-t border-border px-3 py-2 text-xs text-muted-foreground bg-muted/30">
                  {rangeLabel}
                </div>
              </div>
            )}
          </div>

          {customOpen && (
            <DrawerFooter>
              <Button onClick={handleApply} disabled={!canApply}>Applica</Button>
              <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
            </DrawerFooter>
          )}
        </DrawerContent>
      </Drawer>
    );
  }

  // ── Desktop: Popover ──────────────────────────────────────────────────────

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0 overflow-hidden">
        <div className="flex">
          <div className="flex flex-col border-r border-border">
            {calendarSection(2)}
            <div className="border-t border-border px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{rangeLabel}</span>
              <Button size="sm" onClick={handleApply} disabled={!canApply}>Applica</Button>
            </div>
          </div>
          <div className="p-3 min-w-[150px]">
            {presets}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ─── PresetButton (desktop vertical list) ────────────────────────────────────

function PresetButton({ label, active, onClick }: Readonly<{ label: string; active: boolean; onClick: () => void }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full text-left px-3 py-1.5 rounded-md text-sm transition-colors',
        'hover:bg-accent hover:text-accent-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active && 'bg-toggle-on text-toggle-on-foreground hover:bg-toggle-on-hover hover:text-toggle-on-foreground',
      )}
    >
      {label}
    </button>
  );
}
