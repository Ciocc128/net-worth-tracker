'use client';

/**
 * «Parametri» of Anno fiscale (doc/buste-paga/README.md § 11.4, D-BP7, D-BP16): the tax year's numbers with the source of each
 * one, the user's corrections told apart from the defaults, the residence at 1 January (one of the dataset's municipalities,
 * saved as a reference, or «Altro comune» with the rates typed by hand: D-BP36; the first year of work, D-BP37), and the
 * mapping of the payslip codes. Everything is written to `payslipSettings/{uid}`, never to Impostazioni (D-BP7).
 */
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PAYSLIP_CATEGORIES } from '@/lib/payslips/categories';
import { parseAmountInput } from '@/lib/payslips/intake/review';
import { resolveYearParams } from '@/lib/payslips/summary/fiscalYear';
import { linkableSources } from '@/lib/payslips/tax/sourceLinks';
import { SearchableCombobox } from '@/components/ui/searchable-combobox';
import { useUpdatePayslipSettings } from '@/lib/hooks/usePayslips';
import { manualRatesOf, presetCodeOf, resolveResidence, surtaxPresets } from '@/lib/payslips/tax/surtaxes';
import { describeRegionalRates, describeMunicipalRates, isoToItalian } from '@/lib/payslips/summary/surtaxText';
import { expectedLineLabel, parseExpectedInput } from '@/lib/payslips/expectedLines';
import type { ExpectedLine, ManualResidence, PayslipCategoryId, PayslipSettings, ResidenceYear, TaxBracket } from '@/types/payslip';

const SOURCE_LABELS: Record<string, string> = {
  irpefBrackets: 'Scaglioni IRPEF',
  employment: 'Detrazione per lavoro dipendente',
  further: 'Ulteriore detrazione',
  mealVoucherExempt: 'Buoni pasto esenti',
  municipalAdvanceRate: 'Acconto addizionale comunale',
  installments: 'Rate delle addizionali',
  checks: 'Controlli',
};
const labelOf = (path: string) => SOURCE_LABELS[path] ?? SOURCE_LABELS[path.split('.')[0]] ?? path;

interface BracketDraft {
  upTo: string;
  rate: string;
}
interface ResidenceDraft {
  region: string;
  municipality: string;
  regionalBrackets: BracketDraft[];
  municipalRate: string;
  threshold: string;
}

/** '' = nothing chosen yet, 'manual' = «Altro comune», else a dataset municipality's cadastral code. */
type ResidenceChoice = '' | 'manual' | string;

const EMPTY_DRAFT: ResidenceDraft = { region: '', municipality: '', regionalBrackets: [{ upTo: '', rate: '' }], municipalRate: '', threshold: '' };

const toDraft = (r?: ManualResidence): ResidenceDraft =>
  r
    ? {
        region: r.region,
        municipality: r.municipality,
        regionalBrackets: r.regionalBrackets.map((b) => ({ upTo: b.upTo === null ? '' : String(b.upTo).replace('.', ','), rate: String(b.rate).replace('.', ',') })),
        municipalRate: String(r.municipalRate).replace('.', ','),
        threshold: r.municipalExemptionThreshold === undefined ? '' : String(r.municipalExemptionThreshold).replace('.', ','),
      }
    : EMPTY_DRAFT;

const choiceOf = (r?: ResidenceYear): ResidenceChoice => presetCodeOf(r) ?? (r ? 'manual' : '');

/** Null when something is not a number (the form says which). */
export function residenceFromDraft(d: ResidenceDraft): { value?: ManualResidence; error?: string } {
  if (!d.region.trim() || !d.municipality.trim()) return { error: 'Scrivi la regione e il comune di residenza al 1° gennaio.' };
  const brackets: TaxBracket[] = [];
  for (const b of d.regionalBrackets) {
    const rate = parseAmountInput(b.rate);
    if (rate === null || rate < 0 || rate > 100) return { error: 'Le aliquote regionali sono percentuali, per esempio 1,23.' };
    const upTo = b.upTo.trim() === '' ? null : parseAmountInput(b.upTo);
    if (b.upTo.trim() !== '' && (upTo === null || upTo <= 0)) return { error: 'Il limite di uno scaglione è un importo in euro, oppure vuoto per l’ultimo.' };
    brackets.push({ upTo, rate });
  }
  if (brackets.length === 0) return { error: 'Serve almeno uno scaglione regionale.' };
  const finite = brackets.slice(0, -1);
  if (finite.some((b) => b.upTo === null) || brackets[brackets.length - 1].upTo !== null) {
    return { error: 'L’ultimo scaglione non ha limite, gli altri sì.' };
  }
  const municipalRate = parseAmountInput(d.municipalRate);
  if (municipalRate === null || municipalRate < 0 || municipalRate > 100) return { error: 'L’aliquota comunale è una percentuale, per esempio 0,8.' };
  const threshold = d.threshold.trim() === '' ? undefined : parseAmountInput(d.threshold);
  if (d.threshold.trim() !== '' && threshold === null) return { error: 'La soglia di esenzione è un importo in euro, oppure vuota.' };
  return {
    value: {
      region: d.region.trim(),
      municipality: d.municipality.trim(),
      regionalBrackets: brackets,
      municipalRate,
      ...(threshold !== undefined && threshold !== null ? { municipalExemptionThreshold: threshold } : {}),
    },
  };
}

interface Props {
  uid: string;
  year: number;
  settings: PayslipSettings | null | undefined;
  employerId?: string;
  isDemo: boolean;
  /** The residence form starts open (the «Indica la residenza» button of the Addizionali tile). */
  focusResidence?: boolean;
  /** D-BP37: no surtax withheld in the year and no payslip of the year before: the box is proposed. */
  firstYearSuggested?: boolean;
}

export function PayslipParameters({ uid, year, settings, employerId, isDemo, focusResidence, firstYearSuggested }: Props) {
  // The combobox has no `autoFocus`: the page asks for the residence (Marginale, Addizionali) and lands on the field.
  useEffect(() => {
    if (focusResidence) document.getElementById('res-choice')?.focus();
  }, [focusResidence]);
  const update = useUpdatePayslipSettings(uid);
  const { params, fallbackFrom, userCorrected } = resolveYearParams(year, settings ?? undefined);
  const saved = settings?.residenceByYear?.[String(year)];
  const [draft, setDraft] = useState<ResidenceDraft>(() => toDraft(manualRatesOf(saved)));
  const [choice, setChoice] = useState<ResidenceChoice>(() => choiceOf(saved));
  const [firstYear, setFirstYear] = useState<boolean>(() => saved?.firstYearOfWork === true);
  const presets = surtaxPresets(year);
  const presetView = choice !== '' && choice !== 'manual' ? resolveResidence({ preset: choice }, year) : undefined;
  const [error, setError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const mappings = employerId ? (settings?.codeMappings?.[employerId] ?? {}) : {};
  const overrides = settings?.taxOverrides?.[String(year)];

  const setBracket = (i: number, patch: Partial<BracketDraft>) =>
    setDraft((d) => ({ ...d, regionalBrackets: d.regionalBrackets.map((b, k) => (k === i ? { ...b, ...patch } : b)) }));

  const saveResidence = async () => {
    let value: ResidenceYear;
    if (choice === '') {
      setError('Scegli il comune di residenza al 1° gennaio.');
      return;
    }
    if (choice === 'manual') {
      const { value: manual, error: message } = residenceFromDraft(draft);
      if (!manual) {
        setError(message ?? 'Controlla i campi.');
        return;
      }
      value = { manual };
    } else {
      value = { preset: choice };
    }
    if (firstYear) value = { ...value, firstYearOfWork: true };
    setError(null);
    const residenceByYear = { ...(settings?.residenceByYear ?? {}) };
    residenceByYear[String(year)] = value;
    await update.mutateAsync({ residenceByYear });
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 2500);
  };

  const restoreDefaults = async () => {
    const next = { ...(settings?.taxOverrides ?? {}) };
    delete next[String(year)];
    await update.mutateAsync({ taxOverrides: next });
  };

  const changeMapping = async (code: string, category: PayslipCategoryId) => {
    if (!employerId) return;
    const forEmployer = { ...(settings?.codeMappings?.[employerId] ?? {}) };
    forEmployer[code] = { ...(mappings[code] ?? {}), category };
    const codeMappings = { ...(settings?.codeMappings ?? {}) };
    codeMappings[employerId] = forEmployer;
    await update.mutateAsync({ codeMappings });
  };

  const expected = employerId ? (settings?.expectedLines?.[employerId] ?? []) : [];
  const [newCode, setNewCode] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newMonths, setNewMonths] = useState('');
  const [expectedError, setExpectedError] = useState<string | null>(null);

  const saveExpected = async (next: ExpectedLine[]) => {
    if (!employerId) return;
    const expectedLines = { ...(settings?.expectedLines ?? {}), [employerId]: next };
    await update.mutateAsync({ expectedLines });
  };

  const addExpected = async () => {
    const parsed = parseExpectedInput(newCode, newDescription, newMonths);
    if (!parsed.value) {
      setExpectedError(parsed.error ?? 'Controlla i campi.');
      return;
    }
    setExpectedError(null);
    await saveExpected([...expected, parsed.value]);
    setNewCode('');
    setNewDescription('');
    setNewMonths('');
  };

  const sources = linkableSources(params.sources);

  return (
    <div className="space-y-6 text-[13.5px]" data-testid="payslip-parameters" id="payslip-residence">
      <section aria-label={`Parametri ${year}`}>
        <h4 className="mb-1 text-[13px] font-semibold">Parametri {year}</h4>
        <p className="text-muted-foreground">
          {fallbackFrom !== undefined
            ? `Parametri ${year} non ancora verificati: uso quelli del ${fallbackFrom}.`
            : `Verificati il ${params.verifiedOn.split('-').reverse().join('/')}, formule «${params.formulaSet}».`}{' '}
          {userCorrected ? 'Alcuni valori sono stati corretti da te.' : 'Nessuna correzione tua.'}
        </p>
        {userCorrected && !isDemo && (
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void restoreDefaults()} disabled={update.isPending}>
            Ripristina i valori di default
          </Button>
        )}
        {overrides && (
          <p className="mt-1 text-muted-foreground" data-testid="payslip-overrides">
            Corretti da te: {Object.keys(overrides).map((k) => labelOf(k)).join(', ')}.
          </p>
        )}
        <details className="mt-2">
          <summary className="cursor-pointer underline-offset-2 hover:underline">Le fonti, voce per voce ({sources.length})</summary>
          <ul className="mt-2 list-none space-y-1 p-0">
            {sources.map(({ path, url, note }) => {
              return (
                <li key={path} className="flex items-start justify-between gap-3 border-b border-border py-1 last:border-b-0">
                  <span>
                    {labelOf(path)} <span className="text-muted-foreground">· {path}{note ? ` · ${note}` : ''}</span>
                  </span>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 underline-offset-2 hover:underline">
                    Normattiva <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        </details>
      </section>

      <section aria-label={`Residenza al 1° gennaio ${year}`}>
        <h4 className="mb-1 text-[13px] font-semibold">Residenza al 1° gennaio {year}</h4>
        <p className="mb-2 text-muted-foreground">
          Le addizionali del {year} vanno alla regione e al comune del domicilio fiscale al 1° gennaio {year}, e si trattengono nel {year + 1}.
        </p>
        <Label htmlFor="res-choice">Comune di residenza</Label>
        <div className="mt-1 max-w-[360px]">
          <SearchableCombobox
            id="res-choice"
            options={[
              ...presets.map((p) => ({ value: p.code, label: `${p.label} · ${p.region}` })),
              { value: 'manual', label: 'Altro comune: scrivo le aliquote' },
            ]}
            value={choice}
            onValueChange={setChoice}
            placeholder="Scegli il comune"
            searchPlaceholder="Cerca il comune"
            emptyMessage="Nessun comune con questo nome"
            showBadge={false}
            disabled={isDemo || update.isPending}
            className="h-10 text-[13.5px]"
          />
        </div>

        {presetView?.preset && (
          <div className="mt-3 rounded-xl border border-border px-3 py-2" data-testid="surtax-preset">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">
                {presetView.municipality} · {presetView.region}
              </span>
              {presetView.preset.presumed && (
                <span className="rounded-full border border-warning-border bg-warning px-2 py-0.5 text-[11.5px] text-warning-foreground" data-testid="surtax-presumed">
                  presunto
                </span>
              )}
            </p>
            <p className="mt-1">Regionale: {describeRegionalRates(presetView.preset.region)}</p>
            <p>Comunale: {describeMunicipalRates(presetView.preset.municipality)}</p>
            {presetView.preset.presumed && (
              <p className="mt-1 text-muted-foreground">
                Presunto: il comune non ha ancora una delibera per il {year}, vale l’ultima ({presetView.preset.municipality.dataYear}).
              </p>
            )}
            {presetView.preset.fallbackFrom !== undefined && (
              <p className="mt-1 text-muted-foreground">Aliquote del {year} non ancora raccolte: uso quelle del {presetView.preset.fallbackFrom}.</p>
            )}
            <p className="mt-1 text-[12px] text-muted-foreground">
              Aliquote aggiornate al {isoToItalian(presetView.preset.updatedOn)}. {presetView.preset.region.act}; {presetView.preset.municipality.act}.
              {[presetView.preset.region.note, presetView.preset.municipality.note].filter(Boolean).map((n) => ` ${n}`)}
            </p>
            <p className="mt-1 flex flex-wrap gap-3 text-[12px]">
              {[...presetView.preset.region.sources, ...presetView.preset.municipality.sources].map((url, i) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
                  {i < presetView.preset!.region.sources.length ? `Fonte ${presetView.region}` : `Fonte ${presetView.municipality} (MEF)`} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ))}
            </p>
          </div>
        )}

        {choice === 'manual' && (
          <div className="mt-3" data-testid="surtax-manual">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="res-region">Regione</Label>
              <Input id="res-region" value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="res-municipality">Nome del comune</Label>
              <Input id="res-municipality" value={draft.municipality} onChange={(e) => setDraft({ ...draft, municipality: e.target.value })} />
            </div>
          </div>
          <p className="mb-1 mt-3 text-[12.5px] text-muted-foreground">Scaglioni dell’addizionale regionale (aliquota in %, limite in €; l’ultimo senza limite)</p>
          {draft.regionalBrackets.map((b, i) => (
            <div key={i} className="mb-2 flex items-end gap-2">
              <div className="flex-1">
                <Label htmlFor={`res-rate-${i}`}>Aliquota %</Label>
                <Input id={`res-rate-${i}`} inputMode="decimal" value={b.rate} onChange={(e) => setBracket(i, { rate: e.target.value })} />
              </div>
              <div className="flex-1">
                <Label htmlFor={`res-upto-${i}`}>Fino a €</Label>
                <Input id={`res-upto-${i}`} inputMode="decimal" value={b.upTo} placeholder="senza limite" onChange={(e) => setBracket(i, { upTo: e.target.value })} />
              </div>
              {draft.regionalBrackets.length > 1 && (
                <Button type="button" variant="outline" size="sm" aria-label={`Togli lo scaglione ${i + 1}`} onClick={() => setDraft((d) => ({ ...d, regionalBrackets: d.regionalBrackets.filter((_, k) => k !== i) }))}>
                  Togli
                </Button>
              )}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft((d) => ({ ...d, regionalBrackets: [...d.regionalBrackets, { upTo: '', rate: '' }] }))}>
            Aggiungi uno scaglione
          </Button>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="res-municipal">Aliquota comunale %</Label>
              <Input id="res-municipal" inputMode="decimal" value={draft.municipalRate} onChange={(e) => setDraft({ ...draft, municipalRate: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="res-threshold">Soglia di esenzione comunale €</Label>
              <Input id="res-threshold" inputMode="decimal" value={draft.threshold} placeholder="nessuna" onChange={(e) => setDraft({ ...draft, threshold: e.target.value })} />
            </div>
          </div>
          </div>
        )}

        <div className="mt-3 flex items-start gap-2">
          <Checkbox id="res-first-year" checked={firstYear} disabled={isDemo || update.isPending} onCheckedChange={(v) => setFirstYear(v === true)} className="mt-0.5" />
          <div>
            <Label htmlFor="res-first-year">Il {year} è il mio primo anno di lavoro</Label>
            <p className="text-[12px] text-muted-foreground">
              Nel primo anno non si trattengono addizionali né acconto: quelle del {year} si pagano nel {year + 1}.
              {firstYearSuggested && !firstYear ? ` Nei cedolini del ${year} non ci sono addizionali e manca un cedolino del ${year - 1}: è il tuo caso?` : ''}
            </p>
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-3 flex items-center gap-3">
          <Button type="button" variant="outline" disabled={isDemo || update.isPending} onClick={() => void saveResidence()}>
            Salva la residenza
          </Button>
          <span role="status" className="text-muted-foreground">
            {savedFlash ? 'Salvata' : ''}
          </span>
        </div>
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
                  disabled={isDemo || update.isPending}
                  onChange={(e) => void changeMapping(code, e.target.value as PayslipCategoryId)}
                  className="h-9 rounded-md border border-input bg-background px-2 text-[13px]"
                >
                  {Object.entries(PAYSLIP_CATEGORIES).map(([id, def]) => (
                    <option key={id} value={id}>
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
          Una voce che ti aspetti in ogni cedolino (o solo in certi mesi): se manca, la scheda Cedolini lo segnala. Indica il codice, un pezzo della descrizione, o entrambi.
        </p>
        {expected.length > 0 && (
          <ul className="m-0 mb-2 list-none space-y-1 p-0">
            {expected.map((e, i) => (
              <li key={`${e.code ?? ''}|${e.description ?? ''}|${i}`} className="flex items-center justify-between gap-3 border-b border-border py-1 last:border-b-0">
                <span>
                  {expectedLineLabel(e)}
                  <span className="ml-2 text-muted-foreground">{e.months && e.months.length > 0 ? `solo nei mesi ${e.months.join(', ')}` : 'ogni mese'}</span>
                </span>
                <Button type="button" variant="ghost" size="sm" disabled={isDemo || update.isPending} onClick={() => void saveExpected(expected.filter((_, k) => k !== i))} aria-label={`Togli la voce attesa ${expectedLineLabel(e)}`}>
                  Togli
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div>
            <Label htmlFor="expected-code">Codice</Label>
            <Input id="expected-code" value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="es. 0RLM" disabled={isDemo} />
          </div>
          <div>
            <Label htmlFor="expected-description">Descrizione contiene</Label>
            <Input id="expected-description" value={newDescription} onChange={(e) => setNewDescription(e.target.value)} placeholder="es. festività" disabled={isDemo} />
          </div>
          <div>
            <Label htmlFor="expected-months">Mesi (vuoto = ogni mese)</Label>
            <Input id="expected-months" value={newMonths} onChange={(e) => setNewMonths(e.target.value)} placeholder="es. 3, 7" inputMode="numeric" disabled={isDemo} />
          </div>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <Button type="button" variant="outline" size="sm" disabled={isDemo || update.isPending || !employerId} onClick={() => void addExpected()}>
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
  );
}
