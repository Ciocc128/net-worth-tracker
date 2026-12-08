'use client';

/**
 * The Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP17), BP6's part: the verdict, the three cells, the notices and the
 * Esploso. The other tiles (Dove va il lordo, Cascata, Cumulati, …) arrive with BP7. Everything is derived from the saved
 * payslips (D-BP9); the page reads Firestore and nothing else (RNF-02).
 */
import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { usePayslips, usePayslipSettings } from '@/lib/hooks/usePayslips';
import { buildExplodedYear, payslipYears, type ExplodedRow } from '@/lib/payslips/summary/exploded';
import { buildCedoliniStrip, buildCedoliniVerdict, buildPayslipNotices } from '@/lib/payslips/summary/cedoliniNarrative';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import { ErrorNotice } from '@/components/ui/error-notice';
import { PageVerdict } from '@/components/ui/page-verdict';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Tile } from '@/components/ui/tile';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ExplodedTable } from './ExplodedTable';
import { PayslipDetailDialog } from './PayslipDetailDialog';

const SKELETON_CELLS = [{ span: 12, lines: 10 }];

export function PayslipsCedolini() {
  const { user } = useAuth();
  const isDemo = useDemoMode();
  const uid = user?.uid;
  const { data: payslips = [], isLoading, isError, refetch } = usePayslips(uid);
  const { data: settings } = usePayslipSettings(uid);
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  // The window keeps its payslips while it closes: the period is released once it has left (`onExitComplete`).
  const [detail, setDetail] = useState<{ period: string; open: boolean } | null>(null);

  const years = useMemo(() => payslipYears(payslips), [payslips]);
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : years[0];
  const { rows, totals } = useMemo(
    () => (year === undefined ? { rows: [], totals: buildExplodedYear([], 0).totals } : buildExplodedYear(payslips, year)),
    [payslips, year],
  );
  const verdict = useMemo(() => buildCedoliniVerdict(rows, totals), [rows, totals]);
  const strip = useMemo(() => buildCedoliniStrip(rows, totals), [rows, totals]);
  const notices = useMemo(() => buildPayslipNotices(payslips.filter((p) => year === undefined || p.period.startsWith(`${year}-`))), [payslips, year]);

  if (isLoading) return <TileGridSkeleton cells={SKELETON_CELLS} label="Caricamento dei cedolini" />;

  if (isError) {
    return (
      <ErrorNotice
        className="max-w-[920px]"
        onRetry={() => void refetch()}
        notice={describeReadFailure({
          consequence: 'I cedolini non sono stati letti: senza di essi la pagina direbbe che non ne hai caricato nessuno.',
          untouched: 'I cedolini salvati non sono stati toccati.',
          canRetry: true,
        })}
      />
    );
  }

  const openRow = (row: ExplodedRow) => setDetail({ period: row.period, open: true });
  const openPayslips = detail ? payslips.filter((p) => p.period === detail.period) : [];

  return (
    <div className="space-y-4">
      <div className="pt-1">
        <PageVerdict verdict={verdict} ariaLabel="Verdetto sui cedolini" />
      </div>

      {strip.length > 0 && (
        <ul aria-label="Le cifre del verdetto" className="grid max-w-[920px] grid-cols-3 divide-x divide-border rounded-2xl border border-border bg-card max-md:grid-cols-1 max-md:divide-x-0 max-md:divide-y">
          {strip.map((cell) => (
            <li key={cell.label} className="px-4 py-3">
              <p className="text-[11px] text-muted-foreground">{cell.label}</p>
              <p className="text-[20px] font-semibold tabular-nums">{cell.value}</p>
            </li>
          ))}
        </ul>
      )}

      {notices.length > 0 && (
        <ul aria-label="Avvisi sui cedolini" className="max-w-[920px] space-y-2">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning px-3 py-2 text-[13px] text-warning-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{n.text}</span>
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && (
        <Tile
          eyebrow="Esploso"
          aside={
            years.length > 1 ? (
              <SegmentedPill
                options={years.map((y) => ({ value: String(y), label: String(y) }))}
                value={String(year)}
                onChange={(v) => setPickedYear(Number(v))}
                layoutId="payslips-year"
                ariaLabel="Anno dei cedolini"
                semantics="radio"
              />
            ) : (
              `${year}`
            )
          }
        >
          <ExplodedTable rows={rows} totals={totals} onOpen={openRow} />
        </Tile>
      )}

      {uid && detail && openPayslips.length > 0 && (
        <PayslipDetailDialog
          key={detail.period}
          open={detail.open}
          payslips={openPayslips}
          saved={payslips}
          settings={settings}
          uid={uid}
          isDemo={isDemo}
          onClose={() => setDetail((d) => (d ? { ...d, open: false } : d))}
          onExitComplete={() => setDetail((d) => (d && !d.open ? null : d))}
        />
      )}
    </div>
  );
}
