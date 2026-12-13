'use client';

/**
 * «Di che anno è?» (doc/buste-paga/README.md § 20.4 R1, D-BP48, CH-U2): a January or February payslip whose row C is probably the
 * settlement of the year before. A centred pill «Del {N} · Del {N+1}»; the review starts on the proposed «Del {N}», the detail on
 * what is saved. The year chosen moves the row C in the Anno fiscale only: the money stays in the month it arrived.
 */
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { eur } from '@/lib/payslips/payslipNarrative';

export type SettlementChoice = 'previous' | 'own';

interface SettlementYearChoiceProps {
  /** The year before the payslip's period (N). */
  year: number;
  /** The row C's net tax, engine sign (+ = withheld). */
  settlement: number;
  value: SettlementChoice;
  onChange(next: SettlementChoice): void;
  disabled?: boolean;
  /** Shown in the detail when the saved value differs from the proposal. */
  note?: string;
}

export function SettlementYearChoice({ year, settlement, value, onChange, disabled, note }: SettlementYearChoiceProps) {
  const side = settlement < 0 ? `un rimborso di ${eur(Math.abs(settlement))}` : `una trattenuta di ${eur(settlement)}`;
  return (
    <section className="mb-4 rounded-lg border border-border p-3" data-testid="settlement-year-choice" aria-labelledby="settlement-year-title">
      <h3 id="settlement-year-title" className="text-[13px] font-semibold">
        Di che anno è il conguaglio?
      </h3>
      <p className="mt-1 text-[12px] text-muted-foreground">
        Il cedolino ha un conguaglio ({side}) e il dicembre {year} non ne ha uno: di solito è quello del {year}, fatto in ritardo. Conta
        nell’Anno fiscale dell’anno che scegli; i soldi restano nel mese in cui sono arrivati.
      </p>
      {note && <p className="mt-1 text-[12px] text-muted-foreground">{note}</p>}
      <div className="mt-2 flex justify-center">
        <SegmentedPill
          size="sm"
          options={[
            { value: 'previous', label: `Del ${year}` },
            { value: 'own', label: `Del ${year + 1}` },
          ]}
          value={value}
          onChange={onChange}
          disabled={disabled}
          layoutId="payslip-settlement-year"
          ariaLabel="Anno del conguaglio"
          semantics="radio"
        />
      </div>
    </section>
  );
}
