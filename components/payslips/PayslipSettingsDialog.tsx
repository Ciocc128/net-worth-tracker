'use client';

/**
 * «Impostazioni delle buste paga» (doc/buste-paga/README.md § 17.5 U4, D-BU1, D-BU16): what is not a year's residence, behind the
 * gear in the page's header. Four sections (contract, residences read-only, codes of the lines, expected lines), ONE draft and ONE
 * «Salva» that writes the fields that changed with a single update; «Annulla» throws the draft away. Everything lives in
 * `payslipSettings/{uid}`, never in Impostazioni (D-BP7: it is private to who uploads, not shared with the co-owner).
 */
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { EMPTY_DRAFT, EURO } from '@/lib/utils/numberInput';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import { describeExpectedAmount, expectedLineLabel, parseExpectedInput } from '@/lib/payslips/expectedLines';
import { draftOf, settingsPatch, type SettingsDraft } from '@/lib/payslips/settingsDraft';
import { DEFAULT_MONTHLY_PAYMENTS } from '@/lib/payslips/summary/history';
import { resolveResidence } from '@/lib/payslips/tax/surtaxes';
import { useUpdatePayslipSettings } from '@/lib/hooks/usePayslips';
import { useExpenseCategories } from '@/lib/hooks/useExpenses';
import { useAssets } from '@/lib/hooks/useAssets';
import { useSettings } from '@/lib/hooks/useSettings';
import type { ExpectedLine, PayslipCashflowIncome, PayslipCategoryId, PayslipSettings } from '@/types/payslip';

const PAYMENTS = [12, 13, 14] as const;

interface Props {
  open: boolean;
  onClose(): void;
  uid: string;
  /** The account the payslips belong to: its income categories and cash accounts are what the salary links to (DB3). */
  ownerId: string;
  settings: PayslipSettings | null | undefined;
  /** The employer of the last payslip: the one the dialog opens on. */
  employerId?: string;
  isDemo: boolean;
}

export function PayslipSettingsDialog({ open, onClose, uid, ownerId, settings, employerId, isDemo }: Props) {
  const { data: categories = [] } = useExpenseCategories(ownerId);
  const { data: assets = [] } = useAssets(ownerId);
  const { data: portfolioSettings } = useSettings(ownerId);
  const update = useUpdatePayslipSettings(uid);
  const [draft, setDraft] = useState<SettingsDraft>(() => draftOf(settings));
  const [picked, setPicked] = useState<string | undefined>(employerId);
  const employer = draft.employers.find((e) => e.id === picked) ?? draft.employers.find((e) => e.id === employerId) ?? draft.employers[0];
  const id = employer?.id;
  const mappings = id ? (draft.codeMappings[id] ?? {}) : {};
  const expected = id ? (draft.expectedLines[id] ?? []) : [];
  const [newCode, setNewCode] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newMonths, setNewMonths] = useState('');
  const [newAmount, setNewAmount] = useState(EMPTY_DRAFT);
  const [newColumn, setNewColumn] = useState<'deduction' | 'earning'>('deduction');
  const [expectedError, setExpectedError] = useState<string | null>(null);
  const patch = useMemo(() => settingsPatch(settings, draft), [settings, draft]);
  const dirty = Object.keys(patch).length > 0;
  const residences = Object.entries(settings?.residenceByYear ?? {}).sort(([a], [b]) => Number(b) - Number(a));
  const disabled = isDemo || update.isPending;

  const setPayments = (n: number) => setDraft((d) => ({ ...d, employers: d.employers.map((e) => (e.id === id ? { ...e, monthlyPayments: n } : e)) }));
  // C-R1: the income categories, the labour ones first (`laborIncomeCategoryIds`), and the cash accounts.
  const labor = new Set(portfolioSettings?.laborIncomeCategoryIds ?? []);
  const incomeCategories = categories
    .filter((c) => c.type === 'income')
    .sort((a, b) => Number(labor.has(b.id)) - Number(labor.has(a.id)) || a.name.localeCompare(b.name, 'it'));
  const cashAccounts = assets.filter((a) => a.type === 'cash' && a.assetClass === 'cash');
  const cashflowIncome = employer?.cashflowIncome;
  const linkedCategory = incomeCategories.find((c) => c.id === cashflowIncome?.categoryId);
  const setCashflowIncome = (next: PayslipCashflowIncome | undefined) =>
    setDraft((d) => ({ ...d, employers: d.employers.map((e) => (e.id === id ? { ...e, cashflowIncome: next } : e)) }));
  const setCategory = (code: string, category: PayslipCategoryId) => {
    if (!id) return;
    setDraft((d) => ({ ...d, codeMappings: { ...d.codeMappings, [id]: { ...(d.codeMappings[id] ?? {}), [code]: { ...(d.codeMappings[id]?.[code] ?? {}), category } } } }));
  };
  const setExpected = (next: ExpectedLine[]) => {
    if (id) setDraft((d) => ({ ...d, expectedLines: { ...d.expectedLines, [id]: next } }));
  };
  const addExpected = () => {
    const parsed = parseExpectedInput(newCode, newDescription, newMonths, newAmount, newColumn);
    if (!parsed.value) {
      setExpectedError(parsed.error ?? 'Controlla i campi.');
      return;
    }
    setExpectedError(null);
    setExpected([...expected, parsed.value]);
    setNewCode('');
    setNewDescription('');
    setNewMonths('');
    setNewAmount(EMPTY_DRAFT);
    setNewColumn('deduction');
  };

  const save = async () => {
    if (dirty) await update.mutateAsync(patch);
    onClose();
  };

  const residenceLabel = (year: string) => {
    const r = settings?.residenceByYear?.[year];
    const resolved = r ? resolveResidence(r, Number(year)) : undefined;
    return resolved ? `${resolved.municipality} · ${resolved.region}` : 'non leggibile';
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="lg"
      eyebrow="Buste paga"
      title="Impostazioni delle buste paga"
      reading="Restano tue: le vede solo chi carica i cedolini, non il co-titolare del conto."
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" disabled={disabled || !dirty} onClick={() => void save()}>
            Salva
          </Button>
        </>
      }
    >
      <div className="space-y-6 text-[13.5px]" data-testid="payslip-settings">
        {draft.employers.length > 1 && (
          <div>
            <Label htmlFor="settings-employer">Datore di lavoro</Label>
            <select id="settings-employer" value={id} onChange={(e) => setPicked(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-[13.5px]">
              {draft.employers.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <section aria-label="Contratto">
          <h4 className="mb-1 text-[13px] font-semibold">Contratto</h4>
          {employer ? (
            <>
              <p className="mb-2 text-muted-foreground">Quante mensilità paga il datore in un anno: la RAL negli anni si calcola da qui.</p>
              <SegmentedPill
                size="sm"
                semantics="radio"
                layoutId="payslip-settings-payments"
                ariaLabel="Mensilità"
                disabled={disabled}
                options={PAYMENTS.map((n) => ({ value: String(n), label: String(n) }))}
                value={String(employer.monthlyPayments ?? DEFAULT_MONTHLY_PAYMENTS)}
                onChange={(v) => setPayments(Number(v))}
              />
            </>
          ) : (
            <p className="text-muted-foreground">Dopo il primo cedolino qui scegli le mensilità del contratto.</p>
          )}
        </section>

        <section aria-label="Entrata in Cashflow" data-testid="payslip-cashflow-link">
          <h4 className="mb-1 text-[13px] font-semibold">Entrata in Cashflow</h4>
          {employer ? (
            <>
              <p className="mb-2 text-muted-foreground">
                Quando salvi un cedolino, l’entrata del mese in questa categoria prende il netto a pagare e la data valuta. Senza una categoria, Cashflow resta com’è.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <Label htmlFor="cashflow-income-category">Categoria</Label>
                  <select
                    id="cashflow-income-category"
                    value={cashflowIncome?.categoryId ?? ''}
                    disabled={disabled}
                    onChange={(e) =>
                      setCashflowIncome(e.target.value ? { categoryId: e.target.value, cashAssetId: cashflowIncome?.cashAssetId } : undefined)
                    }
                    className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-[13.5px]"
                  >
                    <option value="">Non collegare</option>
                    {incomeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="cashflow-income-subcategory">Sottocategoria</Label>
                  <select
                    id="cashflow-income-subcategory"
                    value={cashflowIncome?.subCategoryId ?? ''}
                    disabled={disabled || !linkedCategory || linkedCategory.subCategories.length === 0}
                    onChange={(e) => cashflowIncome && setCashflowIncome({ ...cashflowIncome, subCategoryId: e.target.value || undefined })}
                    className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-[13.5px]"
                  >
                    <option value="">Tutte</option>
                    {(linkedCategory?.subCategories ?? []).map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="cashflow-income-account">Conto di un’entrata nuova</Label>
                  <select
                    id="cashflow-income-account"
                    value={cashflowIncome?.cashAssetId ?? ''}
                    disabled={disabled || !cashflowIncome}
                    onChange={(e) => cashflowIncome && setCashflowIncome({ ...cashflowIncome, cashAssetId: e.target.value || undefined })}
                    className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-[13.5px]"
                  >
                    <option value="">Nessun conto</option>
                    {cashAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="mt-1 text-[12px] text-muted-foreground">Un’entrata che c’è già tiene il suo conto. Si aggiorna solo il mese del cedolino.</p>
            </>
          ) : (
            <p className="text-muted-foreground">Dopo il primo cedolino qui colleghi lo stipendio a una categoria di Cashflow.</p>
          )}
        </section>

        <section aria-label="Residenze per anno">
          <h4 className="mb-1 text-[13px] font-semibold">Residenze per anno</h4>
          {residences.length === 0 ? (
            <p className="text-muted-foreground">Nessuna residenza indicata.</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {residences.map(([year]) => (
                <li key={year} className="flex justify-between gap-3 border-b border-border py-1 last:border-b-0">
                  <span className="tabular-nums">{year}</span>
                  <span>{residenceLabel(year)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[12px] text-muted-foreground">Si cambia dalla tile Addizionali di Anno fiscale.</p>
        </section>

        <section aria-label="Mappatura dei codici">
          <h4 className="mb-1 text-[13px] font-semibold">Codici delle voci</h4>
          {Object.keys(mappings).length === 0 ? (
            <p className="text-muted-foreground">Nessun codice è stato classificato da te: quelli del modello Intesa si applicano da soli.</p>
          ) : (
            <ul className="m-0 list-none space-y-1 p-0">
              {Object.entries(mappings).map(([code, m]) => (
                <li key={code} className="flex items-center justify-between gap-3 border-b border-border py-1 last:border-b-0">
                  <span className="tabular-nums">{code}</span>
                  <select
                    aria-label={`Categoria del codice ${code}`}
                    value={m.category}
                    disabled={disabled}
                    onChange={(e) => setCategory(code, e.target.value as PayslipCategoryId)}
                    className="h-9 rounded-md border border-input bg-background px-2 text-[13px]"
                  >
                    {Object.entries(PAYSLIP_CATEGORIES).map(([cid, def]) => (
                      <option key={cid} value={cid}>
                        {def.label}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Voci attese" data-testid="payslip-expected-lines">
          <h4 className="mb-1 text-[13px] font-semibold">Voci attese</h4>
          <p className="mb-2 text-muted-foreground">
            Una voce che ti aspetti in ogni cedolino (o solo in certi mesi): se manca, la scheda Cedolini lo segnala. Indica il codice, un pezzo della descrizione, o entrambi. Con un importo e i mesi, la voce entra anche nel netto stimato di quei mesi (per dicembre, nella stima del conguaglio).
          </p>
          {expected.length > 0 && (
            <ul className="m-0 mb-2 list-none space-y-1 p-0">
              {expected.map((e, i) => (
                <li key={`${e.code ?? ''}|${e.description ?? ''}|${i}`} className="flex items-center justify-between gap-3 border-b border-border py-1 last:border-b-0">
                  <span>
                    {expectedLineLabel(e)}
                    <span className="ml-2 text-muted-foreground">{e.months && e.months.length > 0 ? `solo nei mesi ${e.months.join(', ')}` : 'ogni mese'}</span>
                    {describeExpectedAmount(e) && <span className="ml-2 tabular-nums text-muted-foreground">· {describeExpectedAmount(e)}</span>}
                  </span>
                  <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setExpected(expected.filter((_, k) => k !== i))} aria-label={`Togli la voce attesa ${expectedLineLabel(e)}`}>
                    Togli
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <Label htmlFor="expected-code">Codice</Label>
              <Input id="expected-code" value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="es. 0RLM" disabled={disabled} />
            </div>
            <div>
              <Label htmlFor="expected-description">Descrizione contiene</Label>
              <Input id="expected-description" value={newDescription} onChange={(e) => setNewDescription(e.target.value)} placeholder="es. festività" disabled={disabled} />
            </div>
            <div>
              <Label htmlFor="expected-months">Mesi (vuoto = ogni mese)</Label>
              <Input id="expected-months" value={newMonths} onChange={(e) => setNewMonths(e.target.value)} placeholder="es. 3, 7" inputMode="numeric" disabled={disabled} />
            </div>
          </div>
          <div className="mt-2 grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
            <div>
              <Label htmlFor="expected-amount">Importo (facoltativo, con i mesi)</Label>
              <NumberField id="expected-amount" rule={EURO} value={newAmount} onChange={setNewAmount} placeholder="es. 10,00" disabled={disabled} messageClassName="mt-1 text-[11px] leading-[1.4]" />
            </div>
            <div className="sm:col-span-2">
              <SegmentedPill
                size="sm"
                semantics="radio"
                layoutId="payslip-expected-column"
                ariaLabel="Colonna della voce attesa"
                disabled={disabled}
                value={newColumn}
                onChange={setNewColumn}
                options={[
                  { value: 'deduction', label: 'Trattenuta' },
                  { value: 'earning', label: 'Competenza' },
                ]}
              />
            </div>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <Button type="button" variant="outline" size="sm" disabled={disabled || !id} onClick={addExpected}>
              Aggiungi voce attesa
            </Button>
            {expectedError && (
              <span role="alert" className="text-destructive">
                {expectedError}
              </span>
            )}
          </div>
        </section>
      </div>
    </ResponsiveModal>
  );
}
