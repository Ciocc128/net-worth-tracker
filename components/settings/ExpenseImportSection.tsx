'use client';

/**
 * ExpenseImportSection — Settings → Spese, the «Import CSV» tile.
 *
 * A wizard (idle → preview → committing → done, or failed) to migrate historical
 * expense/income data from a standardized CSV. Parsing/validation is delegated to
 * the pure lib/utils/expenseImport.ts layer; the Firestore commit/undo to
 * lib/services/expenseImportService.ts. Every import is undoable via its batch id, also
 * one that stopped part-way. Rows the account already holds are listed in the preview and
 * left out by the main button (doc/import-doppioni).
 *
 * The tile's reading line states the phase (settingsNarrative.describeImport): the
 * idle promise, the preview's three counts (import/skip/create — nothing moves
 * without confirmation), the undoable outcome. The preview's figures are flat KPIs
 * (sub-eyebrow · 18px mono · caption), never tinted sub-cards.
 *
 * Owner-scoped like every other Cashflow surface: `ownerId` comes from
 * `useActiveAccount()`, not `user.uid`, so a shared-account delegate imports into
 * the active account's data, not their own.
 */

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Upload, Download, FileText, AlertTriangle, CheckCircle2, Undo2, Loader2, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { cachedFormatCurrencyEUR, formatDate, formatSignedEuro } from '@/lib/utils/formatters';
import { describeImport } from '@/lib/utils/settingsNarrative';
import { useQueryClient } from '@tanstack/react-query';
import { categoriesQueryOptions } from '@/lib/hooks/useExpenses';
import {
  buildImportPlan,
  parseImportCsv,
  buildTemplateCsv,
  findPresentRows,
} from '@/lib/utils/expenseImport';
import {
  commitImportPlan,
  deleteExpensesByImportBatch,
  ImportCommitError,
  readSavedExpensesFromServer,
} from '@/lib/services/expenseImportService';
import { ImportPlan, PlannedExpenseRow, RawRow } from '@/types/expenseImport';
import { ExpenseCategory } from '@/types/expenses';

type Phase = 'idle' | 'preview' | 'committing' | 'done' | 'failed';

/** The whole file's plan, the rows already saved, and the plan without them. */
interface Preview {
  all: ImportPlan;
  present: PlannedExpenseRow[];
  fresh: ImportPlan;
}

/** Rows of the «already present» box shown before «mostra tutte». */
const PRESENT_ROWS_SHOWN = 3;

interface ExpenseImportSectionProps {
  /** Called after a successful commit or undo, so the parent can refresh categories/expenses. */
  onImported?: () => void;
}

const TYPE_LABELS: Record<string, string> = {
  fixed: 'Spese Fisse',
  variable: 'Spese Variabili',
  debt: 'Debiti',
  income: 'Entrate',
};

/** The amber box naming the rows the account already holds. */
function PresentRows({ rows }: { rows: PlannedExpenseRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? rows : rows.slice(0, PRESENT_ROWS_SHOWN);
  const hidden = rows.length - shown.length;
  return (
    <div className="my-3.5 rounded-md border border-warning-border bg-warning px-3 py-2.5 text-[13px] text-warning-foreground">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {rows.length === 1 ? '1 riga già presente' : `${rows.length} righe già presenti`}
      </p>
      <p className="mt-0.5 leading-[1.4]">
        Stesso giorno, importo, categoria e nota di una voce che hai già in Cashflow.
      </p>
      <ul className="mt-1.5 max-h-56 overflow-y-auto">
        {shown.map((row) => (
          <li key={row.line} className="flex flex-wrap gap-x-2.5 border-t border-warning-border py-1.5">
            <span className="tabular-nums">
              Riga {row.line} · {formatDate(row.date)}
            </span>
            <span className="min-w-0 break-words">
              {row.categoryName}
              {row.subCategoryName ? ` · ${row.subCategoryName}` : ''}
            </span>
            <span className="ml-auto font-mono tabular-nums">
              {formatSignedEuro(row.type === 'income' ? row.amount : -row.amount, false)}
            </span>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" onClick={() => setExpanded(true)} className="min-h-11 underline">
          {hidden === 1 ? 'e un’altra' : `e altre ${hidden}`} · mostra tutte
        </button>
      )}
    </div>
  );
}

/** The saved rows the file repeats, read fresh over the file's period. */
async function findSavedRows(ownerId: string, plan: ImportPlan): Promise<PlannedExpenseRow[]> {
  const { dateFrom, dateTo } = plan.summary;
  if (!dateFrom || !dateTo) return [];
  // A day of margin on each side: the match itself compares Italian calendar days.
  const start = new Date(dateFrom.getFullYear(), dateFrom.getMonth(), dateFrom.getDate() - 1);
  const end = new Date(dateTo.getFullYear(), dateTo.getMonth(), dateTo.getDate() + 2);
  let saved;
  try {
    saved = await readSavedExpensesFromServer(ownerId, start, end);
  } catch {
    throw new Error('Impossibile controllare le righe già presenti. Riprova.');
  }
  return findPresentRows(plan.validRows, saved);
}

/** The plan of the whole file and the one without the rows already saved. */
async function planPreview(ownerId: string, rows: RawRow[], categories: ExpenseCategory[]): Promise<Preview> {
  const all = buildImportPlan(rows, categories);
  const present = await findSavedRows(ownerId, all);
  if (present.length === 0) return { all, present, fresh: all };
  const presentLines = new Set(present.map((r) => r.line));
  // Planned again from the file, so what «Da creare» announces follows the rows really written.
  const fresh = buildImportPlan(rows.filter((r) => !presentLines.has(r.line)), categories);
  return { all, present, fresh };
}

/** A flat KPI of the preview: sub-eyebrow, 18px mono figure, muted caption. */
function PreviewKpi({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <div className="min-w-0">
      <p className={TILE_SUB_EYEBROW_CLASS}>{label}</p>
      <p className="mt-1 font-mono text-[16px] font-bold leading-none tracking-[0.01em] tabular-nums">{value}</p>
      {caption && <p className="mt-1 text-[11px] leading-[1.4] text-muted-foreground">{caption}</p>}
    </div>
  );
}

export default function ExpenseImportSection({ onImported }: ExpenseImportSectionProps) {
  const { ownerId } = useActiveAccount();
  const queryClient = useQueryClient();
  const isDemo = useDemoMode();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [fileName, setFileName] = useState<string>('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failedBatchId, setFailedBatchId] = useState<string | null>(null);
  const [lastBatch, setLastBatch] = useState<{ importBatchId: string; created: number } | null>(null);
  const [undoing, setUndoing] = useState(false);
  // True while the chosen file is read against the account: a second file must wait.
  const [checking, setChecking] = useState(false);

  const reset = () => {
    setPhase('idle');
    setPreview(null);
    setFailedBatchId(null);
    setFileName('');
    setLastBatch(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([buildTemplateCsv()], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-import-spese.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !ownerId) return;
    setFileName(file.name);
    setChecking(true);
    try {
      const text = await file.text();
      const rows = parseImportCsv(text);
      // The categories the preview plans against, through the key every reader shares.
      const categories = await queryClient.fetchQuery(categoriesQueryOptions(ownerId));
      const built = await planPreview(ownerId, rows, categories);
      setPreview(built);
      setPhase('preview');
      if (built.all.validRows.length === 0) {
        toast.warning('Nessuna riga valida trovata nel file.');
      }
    } catch (err) {
      console.error('CSV parse error:', err);
      toast.error(err instanceof Error ? err.message : 'Impossibile leggere il file CSV.');
      reset();
    }
    // After the try/catch rather than in a `finally`: keeps the section compilable by the React Compiler.
    setChecking(false);
  };

  const handleConfirm = async (plan: ImportPlan) => {
    if (plan.validRows.length === 0 || !ownerId) return;
    setPhase('committing');
    try {
      // Re-read categories right before committing (`staleTime: 0`, never the cache): the preview
      // may be stale if the user edited categories elsewhere while this dialog was open.
      const categories = await queryClient.fetchQuery({ ...categoriesQueryOptions(ownerId), staleTime: 0 });
      const result = await commitImportPlan(ownerId, plan, categories);
      setLastBatch(result);
      setPhase('done');
      toast.success(`Importate ${result.created} transazioni.`);
      // An `if`, not `?.()`: the React Compiler refuses optional chaining inside a try.
      if (onImported) onImported();
    } catch (err) {
      console.error('Import commit error:', err);
      toast.error("Errore durante l'importazione.");
      // Failed while writing: the preview's button would write the saved rows a second time.
      if (err instanceof ImportCommitError) {
        setFailedBatchId(err.importBatchId);
        setPhase('failed');
        if (onImported) onImported();
      } else {
        setPhase('preview');
      }
    }
  };

  const handleUndo = async () => {
    const batchId = lastBatch ? lastBatch.importBatchId : failedBatchId;
    if (!batchId || !ownerId) return;
    setUndoing(true);
    try {
      const deleted = await deleteExpensesByImportBatch(ownerId, batchId);
      toast.success(`Import annullato: ${deleted} transazioni rimosse.`);
      if (onImported) onImported();
      reset();
    } catch (err) {
      console.error('Undo import error:', err);
      toast.error("Errore durante l'annullamento.");
    }
    // After the try/catch rather than in a `finally`: keeps the section compilable by the React Compiler.
    setUndoing(false);
  };

  // `plan` is what the main button writes, unless every row is already saved: then nothing new is
  // announced and the only way to write is «Importa comunque».
  const plan = preview ? preview.fresh : null;
  const presentCount = preview ? preview.present.length : 0;
  const totalCount = preview ? preview.all.validRows.length : 0;

  const reading =
    phase === 'preview' && preview && plan
      ? describeImport({
          phase: 'preview',
          fileName,
          validCount: totalCount,
          presentCount,
          skippedCount: preview.all.summary.skippedCount,
          newCategoriesCount: plan.summary.newCategoriesCount,
        })
      : phase === 'done' && lastBatch
        ? describeImport({ phase: 'done', created: lastBatch.created })
        : phase === 'failed'
          ? describeImport({ phase: 'failed' })
          : describeImport({ phase: 'idle' });

  let newRowsCaption: string | undefined;
  if (plan) {
    const totals = `${cachedFormatCurrencyEUR(plan.summary.totalIncome, true)} entrate · ${cachedFormatCurrencyEUR(plan.summary.totalExpense, true)} uscite`;
    if (presentCount === 0) newRowsCaption = totals;
    else if (plan.validRows.length === 0) newRowsCaption = 'nessuna voce nuova';
    else if (plan.validRows.length === 1) newRowsCaption = `l’unica nuova: ${totals}`;
    else newRowsCaption = `le ${plan.validRows.length} nuove: ${totals}`;
  }

  return (
    <Tile eyebrow="Import CSV" aside="anteprima obbligatoria" reading={reading}>
      {phase === 'idle' && (
        <>
          <div className="mt-3.5 flex flex-col gap-3 sm:flex-row">
            <Button variant="outline" onClick={handleDownloadTemplate} className="w-full sm:w-auto">
              <Download className="mr-2 h-4 w-4" />
              Scarica template CSV
            </Button>
            <Button
              onClick={() => fileInputRef.current?.click()}
              disabled={isDemo || checking}
              className="w-full sm:w-auto"
            >
              {checking ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="mr-2 h-4 w-4" />
              )}
              {checking ? 'Controllo…' : 'Carica file CSV'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFile}
              aria-label="Carica file CSV storico spese"
            />
          </div>
          {isDemo && (
            <p className="mt-2 text-[11px] leading-[1.4] text-muted-foreground">
              Il caricamento non è disponibile in modalità demo.
            </p>
          )}
          <div className="mt-auto border-t border-border pt-3 text-[11px] leading-[1.45] text-muted-foreground">
            Una riga per transazione; le categorie mancanti vengono create; i saldi dei conti non vengono toccati.
          </div>
        </>
      )}

      {phase === 'preview' && preview && plan && (
        <>
          <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="truncate">{fileName}</span>
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
            <PreviewKpi
              label="Da importare"
              value={String(plan.summary.validCount)}
              caption={newRowsCaption}
            />
            <PreviewKpi
              label="Scartate"
              value={String(plan.summary.skippedCount)}
              caption={plan.summary.skippedCount > 0 ? 'motivi riga per riga qui sotto' : undefined}
            />
            <PreviewKpi
              label="Da creare"
              value={String(plan.summary.newCategoriesCount)}
              caption={
                preview.all.summary.dateFrom && preview.all.summary.dateTo
                  ? `periodo ${formatDate(preview.all.summary.dateFrom)} → ${formatDate(preview.all.summary.dateTo)}`
                  : undefined
              }
            />
          </div>

          {presentCount > 0 && <PresentRows key={fileName} rows={preview.present} />}

          {plan.categoriesToCreate.length > 0 && (
            <div className="mt-3.5 border-t border-border pt-3">
              <p className={TILE_SUB_EYEBROW_CLASS}>Categorie che verranno create</p>
              <ul className="mt-1.5 space-y-0.5 text-[13px] text-muted-foreground">
                {plan.categoriesToCreate.map((c) => (
                  // Keyed by (type, name): two same-named categories of different
                  // types can legitimately be created by the same import.
                  <li key={`${c.type}::${c.name}`}>
                    • {c.name} <span className="opacity-70">({TYPE_LABELS[c.type] ?? c.type})</span>
                    {c.subCategories.length > 0 && (
                      <span className="opacity-70"> — {c.subCategories.join(', ')}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Deterministic choices the user must SEE before committing — e.g. two
              same-named same-typed categories, rows attaching to the oldest one. */}
          {preview.all.notices.length > 0 && (
            <div className="mt-3.5 border-t border-border pt-3">
              <p className={`${TILE_SUB_EYEBROW_CLASS} flex items-center gap-1.5`}>
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Da sapere prima di importare
              </p>
              <ul className="mt-1.5 space-y-0.5 text-[13px] text-muted-foreground">
                {preview.all.notices.map((n) => (
                  <li key={`${n.type}::${n.categoryName}`}>• {n.message}</li>
                ))}
              </ul>
            </div>
          )}

          {preview.all.errors.length > 0 && (
            <Collapsible className="mt-3.5 border-t border-border pt-3">
              <CollapsibleTrigger className="flex items-center gap-2 text-[13px] text-warning-foreground hover:underline">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                Mostra {preview.all.errors.length} righe scartate
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2">
                <div className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border text-[13px]">
                  {preview.all.errors.map((err, i) => (
                    <div key={i} className="flex gap-3 px-3 py-2">
                      <span className="shrink-0 font-mono text-muted-foreground">Riga {err.line}</span>
                      <span>{err.reason}</span>
                    </div>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}

          <div className="mt-auto flex flex-col gap-3 border-t border-border pt-3.5 sm:flex-row">
            {(plan.validRows.length > 0 || presentCount === 0) && (
              <Button
                onClick={() => handleConfirm(plan)}
                disabled={isDemo || plan.validRows.length === 0}
                className="w-full sm:w-auto"
              >
                {presentCount === 0
                  ? `Importa ${plan.validRows.length} voci`
                  : plan.validRows.length === 1
                    ? 'Importa l’unica nuova'
                    : `Importa le ${plan.validRows.length} nuove`}
              </Button>
            )}
            {presentCount > 0 && (
              <Button
                variant="outline"
                onClick={() => handleConfirm(preview.all)}
                disabled={isDemo}
                className="w-full sm:w-auto"
              >
                {totalCount === 1
                  ? 'Importa comunque la voce'
                  : plan.validRows.length === 0
                    ? `Importa comunque le ${totalCount}`
                    : `Importa tutte le ${totalCount}`}
              </Button>
            )}
            <Button variant="outline" onClick={reset} className="w-full sm:w-auto">
              Annulla
            </Button>
          </div>
        </>
      )}

      {phase === 'committing' && (
        <div className="mt-3.5 flex items-center gap-3 py-4 text-[13px] text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          Importazione in corso…
        </div>
      )}

      {phase === 'failed' && (
        <>
          <p className="mt-3.5 text-[13px] leading-[1.45] text-muted-foreground">
            «Annulla import» rimuove le voci salvate da questo tentativo. Poi puoi ricaricare il file.
          </p>
          <div className="mt-auto flex flex-col gap-3 border-t border-border pt-3.5 sm:flex-row">
            <Button onClick={handleUndo} disabled={undoing || isDemo} className="w-full sm:w-auto">
              {undoing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Undo2 className="mr-2 h-4 w-4" />}
              Annulla import
            </Button>
            <Button variant="ghost" onClick={reset} className="w-full sm:w-auto">
              Chiudi senza annullare
            </Button>
          </div>
        </>
      )}

      {phase === 'done' && lastBatch && (
        <>
          <div className="mt-3.5 flex items-center gap-2 text-[13px]">
            <CheckCircle2 className="h-5 w-5 text-positive" aria-hidden="true" />
            <span className="font-medium">Importate {lastBatch.created} transazioni.</span>
          </div>
          <div className="mt-auto flex flex-col gap-3 border-t border-border pt-3.5 sm:flex-row">
            <Button
              variant="outline"
              onClick={handleUndo}
              disabled={undoing || isDemo}
              className="w-full sm:w-auto"
            >
              {undoing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Undo2 className="mr-2 h-4 w-4" />}
              Annulla import
            </Button>
            <Button variant="ghost" onClick={reset} className="w-full sm:w-auto">
              Importa un altro file
            </Button>
          </div>
        </>
      )}
    </Tile>
  );
}
