'use client';

/** The Anno fiscale tab's data: the saved payslips, the year picked, the model of `buildFiscalYear` (doc/buste-paga/README.md § 11.4). */
import { useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { usePayslips, usePayslipSettings } from '@/lib/hooks/usePayslips';
import { resolveFiscalYearView } from '@/lib/payslips/summary/closedYear';
import { payslipYears } from '@/lib/payslips/summary/exploded';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import { ErrorNotice } from '@/components/ui/error-notice';
import { PageVerdict } from '@/components/ui/page-verdict';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { EMPTY_VERDICT } from '@/lib/payslips/summary/cedoliniNarrative';
import { PayslipsFiscalYear } from './PayslipsFiscalYear';

const SKELETON_CELLS = [{ span: 12, lines: 10 }];

export function PayslipsAnnoFiscale() {
  const { user } = useAuth();
  const isDemo = useDemoMode();
  const uid = user?.uid;
  const { data: payslips = [], isLoading, isError, refetch } = usePayslips(uid);
  const { data: settings } = usePayslipSettings(uid);
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const years = useMemo(() => payslipYears(payslips), [payslips]);
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : years[0];
  // § 20.4 R5: a closed year reads its snapshot, an open one is recalculated (and may be proposed for closing, R7).
  const view = useMemo(() => (year === undefined ? null : resolveFiscalYearView(payslips, year, settings)), [payslips, year, settings]);

  if (isLoading) return <TileGridSkeleton cells={SKELETON_CELLS} label="Caricamento dei cedolini" />;
  if (isError) {
    return (
      <ErrorNotice
        className="max-w-[920px]"
        onRetry={() => void refetch()}
        notice={describeReadFailure({
          consequence: 'I cedolini non sono stati letti: senza di essi non posso stimare il conguaglio.',
          untouched: 'I cedolini salvati non sono stati toccati.',
          canRetry: true,
        })}
      />
    );
  }
  if (year === undefined || !uid || !view) {
    return (
      <div className="pt-1">
        <PageVerdict verdict={EMPTY_VERDICT} ariaLabel="Verdetto sull’anno fiscale" />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {years.length > 1 && (
        <div className="flex justify-center">
          <SegmentedPill
            options={years.map((y) => ({ value: String(y), label: String(y) }))}
            value={String(year)}
            onChange={(v) => setPickedYear(Number(v))}
            layoutId="payslips-fiscal-year"
            ariaLabel="Anno fiscale"
            semantics="radio"
          />
        </div>
      )}
      <PayslipsFiscalYear key={year} view={view} year={year} payslips={payslips} settings={settings} uid={uid} isDemo={isDemo} />
    </div>
  );
}
