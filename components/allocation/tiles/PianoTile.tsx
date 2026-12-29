'use client';

/**
 * PIANO — «cosa faccio con i prossimi soldi?»: the three answers a portfolio's life asks for —
 * Revisione (the periodic review of the saved rule, RC3: the orders to give, frozen by «Conferma»; it replaced
 * Ribilancia), Versa (accumulation), Preleva (decumulation) — as ONE tile whose
 * aside switches between them. They are answers to the same question, so they are one tile
 * and not three; and the switch is the tile's aside, not a page-level tab, because the page's
 * verdict is pinned to the Versa answer at this tile's amount whatever mode is showing — a
 * control that changed the verdict would be the page's axis, and this page has none.
 *
 * The tile computes nothing and writes no copy: `view` is `buildPlanView()`'s, the reading is
 * `describePlan()`'s, the footer `describePlanFooter()`'s. The amount is page state (the
 * verdict reads it), so the field only echoes it. Every empty state — no moves, no amount, an
 * amount above the tradable total — is the reading's sentence, and the body draws rows only
 * when there are rows: a «Tutto in linea» card under a «Tutto in linea» reading would say it
 * twice. The rows are flat (`divide-y`) inside the tile, never a box inside the card.
 *
 * A drift is neither a gain nor a loss, so no figure here wears the sign tokens: the amounts
 * take the action colours (COMPRA/VENDI, from `useActionColors()`, resolved once here and
 * passed down), and a contribution stays in the foreground colour — adding money is not a
 * signal. A VENDI capped by frozen wealth prints what you CAN sell, never the raw gap: the gap
 * stays visible in the caption, but the euro figure has to be an order you can actually fill.
 */

import { useId } from 'react';
import Link from 'next/link';
import type { Narrative } from '@/lib/utils/narrative';
import type { AllocationAction } from '@/lib/utils/allocationUtils';
import type { PlanMode, PlanView } from '@/lib/utils/allocazioneSummary';
import { useActionColors } from '@/lib/hooks/useActionColors';
import { NumberField } from '@/components/ui/number-field';
import { EURO, type NumberDraft } from '@/lib/utils/numberInput';
import { Button } from '@/components/ui/button';
import { PLAN_MODE_CONTRIBUTE, PLAN_MODE_EXTRA_MONEY } from '@/lib/utils/allocazioneNarrative';
import { NarrativeText } from '@/components/ui/narrative-text';
import { Tile, TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { SegmentedPill, type SegmentedPillOption } from '@/components/ui/segmented-pill';
import { PlanRow } from '@/components/allocation/PlanRow';
import { ReviewPanel, type ReviewPanelProps } from '@/components/allocation/ReviewPanel';

interface PianoTileProps {
  mode: PlanMode;
  onModeChange: (mode: PlanMode) => void;
  /** The Versa/Preleva amount as typed; shared with the verdict, so the page owns it. */
  amountInput: NumberDraft;
  onAmountInputChange: (value: NumberDraft) => void;
  /** `describePlan(view, band)` */
  reading: Narrative;
  /** `buildPlanView(mode, amount, inputs)` */
  view: PlanView;
  /** `describePlanFooter(mode, leveraged)` */
  footer: string;
  /** AR5 (D-RA6): set when the Ribilancia reading says its purchases come from classes without a target: the line that points the two ways out. */
  untargetedAction?: { strategiaHref: string } | null;
  /** AL17: with an active accumulation plan, what it does this month and that this Piano ignores it. */
  pacNote?: { reading: Narrative; onOpenAccumulo: () => void } | null;
  /** D-SP7: under Revisione with an active plan, whose the purchases are and the way to its installment. */
  planBuys?: { reading: Narrative; actionLabel: string; onOpen: () => void } | null;
  /** An active plan: «Versa» is called «Soldi in più». */
  withPlan?: boolean;
  /**
   * RC3 (D-RC1): «Revisione» in place of the old Ribilancia — the proposal or the confirmed review, with the
   * carry-forward as its own row (RC1's provisional line is gone). Without it the first mode draws no body.
   */
  review?: Omit<ReviewPanelProps, 'actionColors'> | null;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. The mode toggle, a control, opens the panel's first row. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
}

const MODE_OPTIONS: ReadonlyArray<SegmentedPillOption<PlanMode>> = [
  { value: 'rebalance', label: 'Revisione' },
  { value: 'contribute', label: PLAN_MODE_CONTRIBUTE },
  { value: 'withdraw', label: 'Preleva' },
];
const MODE_OPTIONS_WITH_PLAN = MODE_OPTIONS.map((option) => (option.value === 'contribute' ? { ...option, label: PLAN_MODE_EXTRA_MONEY } : option));

type FlowView = Extract<PlanView, { mode: 'contribute' | 'withdraw' }>;

function FlowBody({
  view,
  amountInput,
  onAmountInputChange,
  actionColors,
}: {
  view: FlowView;
  amountInput: NumberDraft;
  onAmountInputChange: (value: NumberDraft) => void;
  actionColors: Record<AllocationAction, string>;
}) {
  const inputId = useId();
  const isContribute = view.mode === 'contribute';
  // Additions are neutral, not a signal — no action colour, unlike a sell.
  const color = isContribute ? 'var(--foreground)' : actionColors.VENDI;
  const listLabel = isContribute ? 'Ripartizione del versamento' : 'Ripartizione del prelievo';

  return (
    <>
      <div className="mt-3">
        <label htmlFor={inputId} className={`${TILE_SUB_EYEBROW_CLASS} block`}>
          {isContribute ? 'Quanto vuoi investire?' : 'Quanto vuoi prelevare?'}
          {/* The € prefix is decorative; the unit must still reach a screen reader. */}
          <span className="sr-only"> in euro</span>
        </label>
        <div className="mt-1.5 max-w-[200px]">
          <NumberField
            id={inputId}
            rule={EURO}
            placeholder="1000"
            value={amountInput}
            onChange={onAmountInputChange}
            className="h-11 pl-7 font-mono tabular-nums desktop:h-9"
            messageClassName="mt-1 text-[12px]"
          >
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-muted-foreground" aria-hidden="true">
              €
            </span>
          </NumberField>
        </div>
      </div>

      {view.nodes.length > 0 && (
        <ul className="mt-3 divide-y divide-border" aria-label={listLabel}>
          {view.nodes.map((node) => (
            <li key={node.key} className="py-2.5">
              <PlanRow node={node} depth={0} color={color} direction={view.mode} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ─── Tile ─────────────────────────────────────────────────────────────────────

export function PianoTile({ mode, onModeChange, amountInput, onAmountInputChange, reading, view, footer, pacNote, planBuys, withPlan = false, untargetedAction, review, collapse, asideWhenClosed }: PianoTileProps) {
  const actionColors = useActionColors();

  return (
    <Tile
      eyebrow="Ordini"
      aside={<SegmentedPill size="sm" semantics="radio" layoutId="plan-mode" options={withPlan ? MODE_OPTIONS_WITH_PLAN : MODE_OPTIONS} value={mode} onChange={onModeChange} ariaLabel="Tipo di piano" />}
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={reading}
    >
      {mode === 'rebalance' && !review && untargetedAction && (
        <p className="mt-2 text-[13px] leading-[1.45] text-foreground">
          Dai un target a quelle classi in{' '}
          <Link href={untargetedAction.strategiaHref} className={TILE_FOOTER_ACTION_CLASS}>
            Strategia
          </Link>
          , o usa{' '}
          <button type="button" onClick={() => onModeChange('contribute')} className={TILE_FOOTER_ACTION_CLASS}>
            Versa
          </button>{' '}
          con la cifra che hai.
        </p>
      )}
      {/* AL17 (D-AL4): the three engines ignore the accumulation plan; the line above the moves says so. */}
      {pacNote && (
        <div className="mt-3 rounded-[10px] bg-muted px-3 py-2.5 text-[12px] leading-[1.5] text-foreground">
          <NarrativeText segments={pacNote.reading} className="inline" />{' '}
          <button type="button" onClick={pacNote.onOpenAccumulo} className={TILE_FOOTER_ACTION_CLASS}>
            Apri Accumulo
          </button>
        </div>
      )}
      {mode === 'rebalance' && planBuys && (
        <div className="mt-1.5 flex flex-col items-start gap-2.5">
          <NarrativeText segments={planBuys.reading} className="text-[13px] leading-[1.5] text-muted-foreground" figureClassName="text-foreground" />
          <Button variant="outline" className="h-11 rounded-full px-4 text-[12px] desktop:h-8" onClick={planBuys.onOpen}>
            {planBuys.actionLabel}
          </Button>
        </div>
      )}
      {/* Revisione draws the review (proposal or confirmed); without one (no target, the reviews still
          loading) it draws no body, and the reading says why. Versa and Preleva draw the flow. */}
      {mode === 'rebalance' ? (
        review && <ReviewPanel {...review} actionColors={actionColors} />
      ) : (
        view.mode !== 'rebalance' && (
          <div className="mb-3.5">
            <FlowBody view={view} amountInput={amountInput} onAmountInputChange={onAmountInputChange} actionColors={actionColors} />
          </div>
        )
      )}

      {/* The review carries its own footer beside «Conferma la revisione». */}
      {!(mode === 'rebalance' && review) && <p className="mt-auto border-t border-border pt-3.5 text-[11px] leading-[1.5] text-muted-foreground">{footer}</p>}
    </Tile>
  );
}
