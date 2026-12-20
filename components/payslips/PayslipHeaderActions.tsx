'use client';

/**
 * The page's three actions (the gear of «Impostazioni delle buste paga», BU2, then the two below), in `PageHeader`'s `actions` slot, and the whole upload flow behind them (doc/buste-paga/README.md
 * § 11.2): «Carica cedolino» (the page's ONE filled button, D-BP21e) opens a multiple PDF picker; every file is read on the
 * device, a file already saved (same hash) is said «già caricato» and left out, the rest open in the review window in order
 * of period, «2 di 9». «Inserisci a mano» opens the same window blank (§ 6.6). It owns the dialogs, like Previdenza's actions.
 */
import { lazyComponent } from '@/components/ui/lazy-component';
import { useRef, useState } from 'react';
import { FilePenLine, Loader2, Settings2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { usePayslips, usePayslipSettings } from '@/lib/hooks/usePayslips';
import { orderByPeriod, prepareUpload, type PreparedUpload } from '@/lib/payslips/intake/prepare';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import { findPayslipByHash } from '@/lib/services/payslipService';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { guarded } from '@/lib/utils/guarded';
import type { ReviewInput } from './PayslipReviewDialog';

const PayslipReviewDialog = lazyComponent(() => import('./PayslipReviewDialog').then((m) => m.PayslipReviewDialog));

const PayslipSettingsDialog = lazyComponent(() => import('./PayslipSettingsDialog').then((m) => m.PayslipSettingsDialog));

const ACTION_CLASS = 'h-10 desktop:h-8';

interface QueueItem {
  key: string;
  prepared: ReviewInput;
}

export function PayslipHeaderActions() {
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const isDemo = useDemoMode();
  const uid = user?.uid;
  const { data: saved = [] } = usePayslips(uid);
  const { data: settings } = usePayslipSettings(uid);
  const inputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  // The settings dialog opens on the employer of the last payslip; its draft restarts at every opening (the key).
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsRun, setSettingsRun] = useState(0);

  if (!uid) return null;

  const finish = () => setOpen(false);
  const next = () => {
    if (index + 1 < queue.length) setIndex(index + 1);
    else finish();
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setReading(true);
    const items: PreparedUpload[] = [];
    const seen = new Set<string>();
    await guarded(async () => {
      for (const file of Array.from(files)) {
        const box: { value: PreparedUpload | null } = { value: null };
        await guarded(
          async () => {
            box.value = await prepareUpload(file);
          },
          (e) => {
            console.error('Error reading payslip file:', e);
            toast.error(`${file.name}: non riesco a leggere il file.`);
          },
        );
        const prepared = box.value;
        if (!prepared) continue;
        const existing = seen.has(prepared.hash) ? undefined : await findPayslipByHash(uid, prepared.hash);
        if (seen.has(prepared.hash) || existing) {
          toast.info(`${file.name}: già caricato${existing ? ` (cedolino di ${periodLabel(existing.period)})` : ''}.`);
          continue;
        }
        seen.add(prepared.hash);
        items.push(prepared);
      }
    }, (e) => console.error('Error reading payslips:', e), () => {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    });
    if (items.length === 0) return;
    setQueue(orderByPeriod(items).map((prepared, i) => ({ key: `${prepared.hash}-${i}`, prepared })));
    setIndex(0);
    setOpen(true);
  };

  const startBlank = () => {
    setQueue([{ key: 'blank', prepared: { mode: 'blank' } }]);
    setIndex(0);
    setOpen(true);
  };

  const current = queue[index];
  const lastEmployerId = [...saved].sort((a, b) => b.period.localeCompare(a.period))[0]?.employerId;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="payslip-file-input"
        onChange={(e) => void handleFiles(e.target.files)}
      />
      {/* Icon-only below desktop, as Previdenza's actions: two labelled buttons would squeeze the title. */}
      <Button
        size="sm"
        variant="outline"
        className={cn(ACTION_CLASS, 'w-10 px-0')}
        onClick={() => {
          setSettingsRun((n) => n + 1);
          setSettingsOpen(true);
        }}
        aria-label="Impostazioni delle buste paga"
        title="Impostazioni delle buste paga"
      >
        <Settings2 className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button size="sm" variant="outline" className={cn(ACTION_CLASS, 'w-10 px-0 desktop:w-auto desktop:px-3')} onClick={startBlank} disabled={isDemo || reading} aria-label="Inserisci a mano">
        <FilePenLine className="h-4 w-4 desktop:mr-1.5" aria-hidden="true" />
        <span className="hidden desktop:inline">Inserisci a mano</span>
      </Button>
      <Button size="sm" className={ACTION_CLASS} onClick={() => inputRef.current?.click()} disabled={isDemo || reading} aria-label="Carica cedolino">
        {reading ? <Loader2 className="h-4 w-4 animate-spin desktop:mr-1.5" aria-hidden="true" /> : <Upload className="h-4 w-4 desktop:mr-1.5" aria-hidden="true" />}
        <span className="hidden desktop:inline">{reading ? 'Leggo i PDF…' : 'Carica cedolino'}</span>
      </Button>
      {settingsRun > 0 && (
        <PayslipSettingsDialog fallback={null} key={settingsRun} open={settingsOpen} onClose={() => setSettingsOpen(false)} uid={uid} ownerId={ownerId ?? uid} settings={settings} employerId={lastEmployerId} isDemo={isDemo} />
      )}
      {current && (
        <PayslipReviewDialog fallback={null}
          key={current.key}
          open={open}
          prepared={current.prepared}
          position={{ index, total: queue.length }}
          uid={uid}
          accountId={ownerId ?? uid}
          settings={settings}
          saved={saved}
          isDemo={isDemo}
          onSaved={next}
          onSkip={queue.length > 1 ? next : undefined}
          onCancel={finish}
          onExitComplete={() => {
            if (!open) setQueue([]);
          }}
        />
      )}
    </>
  );
}
