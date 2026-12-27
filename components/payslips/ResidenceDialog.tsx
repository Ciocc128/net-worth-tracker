'use client';

/**
 * «Residenza al 1° gennaio {anno}» (doc/buste-paga/README.md § 17.5 U4, D-BU1): ONE dialog for the three ways in (the pencil of
 * the Addizionali tile, its «Indica la residenza» button, the Marginale's link). The residence is one of the dataset's
 * municipalities, saved as a reference, or «Altro comune» with the rates typed by hand (D-BP36); the first year of work (D-BP37).
 * It writes `residenceByYear[anno]` of `payslipSettings/{uid}` and nothing else, never Impostazioni (D-BP7).
 */
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberField } from '@/components/ui/number-field';
import { EURO, PERCENT } from '@/lib/utils/numberInput';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SearchableCombobox } from '@/components/ui/searchable-combobox';
import { choiceOf, emptyBracket, residenceFromDraft, toDraft, type BracketDraft, type ResidenceChoice, type ResidenceDraft } from '@/lib/payslips/settingsDraft';
import { describeMunicipalRates, describeRegionalRates, isoToItalian } from '@/lib/payslips/summary/surtaxText';
import { manualRatesOf, resolveResidence, surtaxPresets } from '@/lib/payslips/tax/surtaxes';
import { useUpdatePayslipSettings } from '@/lib/hooks/usePayslips';
import type { PayslipSettings, ResidenceYear } from '@/types/payslip';

interface Props {
  open: boolean;
  onClose(): void;
  uid: string;
  year: number;
  settings: PayslipSettings | null | undefined;
  isDemo: boolean;
  /** D-BP37: no surtax withheld in the year and no payslip of the year before: the box is proposed. */
  firstYearSuggested?: boolean;
}

export function ResidenceDialog({ open, onClose, uid, year, settings, isDemo, firstYearSuggested }: Props) {
  const update = useUpdatePayslipSettings(uid);
  const saved = settings?.residenceByYear?.[String(year)];
  const [draft, setDraft] = useState<ResidenceDraft>(() => toDraft(manualRatesOf(saved)));
  const [choice, setChoice] = useState<ResidenceChoice>(() => choiceOf(saved));
  const [firstYear, setFirstYear] = useState<boolean>(() => saved?.firstYearOfWork === true);
  const presets = surtaxPresets(year);
  const presetView = choice !== '' && choice !== 'manual' ? resolveResidence({ preset: choice }, year) : undefined;
  const [error, setError] = useState<string | null>(null);

  const setBracket = (i: number, patch: Partial<BracketDraft>) =>
    setDraft((d) => ({ ...d, regionalBrackets: d.regionalBrackets.map((b, k) => (k === i ? { ...b, ...patch } : b)) }));

  const save = async () => {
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
    onClose();
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="md"
      eyebrow={`Addizionali · ${year}`}
      title={`Residenza al 1° gennaio ${year}`}
      reading={`Le addizionali del ${year} vanno alla regione e al comune del domicilio fiscale al 1° gennaio ${year}, e si trattengono nel ${year + 1}.`}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" disabled={isDemo || update.isPending} onClick={() => void save()}>
            Salva
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[13.5px]" data-testid="payslip-residence-form">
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
          <div key={i} className="mb-2 flex items-start gap-2">
            <div className="flex-1">
              <Label htmlFor={`res-rate-${i}`}>Aliquota %</Label>
              <NumberField id={`res-rate-${i}`} rule={PERCENT} value={b.rate} onChange={(rate) => setBracket(i, { rate })} messageClassName="mt-1 text-[11px] leading-[1.4]" />
            </div>
            <div className="flex-1">
              <Label htmlFor={`res-upto-${i}`}>Fino a €</Label>
              <NumberField id={`res-upto-${i}`} rule={EURO} value={b.upTo} onChange={(upTo) => setBracket(i, { upTo })} placeholder="senza limite" messageClassName="mt-1 text-[11px] leading-[1.4]" />
            </div>
            {draft.regionalBrackets.length > 1 && (
              <Button type="button" variant="outline" size="sm" className="mt-6" aria-label={`Togli lo scaglione ${i + 1}`} onClick={() => setDraft((d) => ({ ...d, regionalBrackets: d.regionalBrackets.filter((_, k) => k !== i) }))}>
                Togli
              </Button>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setDraft((d) => ({ ...d, regionalBrackets: [...d.regionalBrackets, emptyBracket()] }))}>
          Aggiungi uno scaglione
        </Button>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="res-municipal">Aliquota comunale %</Label>
            <NumberField id="res-municipal" rule={PERCENT} value={draft.municipalRate} onChange={(municipalRate) => setDraft({ ...draft, municipalRate })} messageClassName="mt-1 text-[11px] leading-[1.4]" />
          </div>
          <div>
            <Label htmlFor="res-threshold">Soglia di esenzione comunale €</Label>
            <NumberField id="res-threshold" rule={EURO} value={draft.threshold} placeholder="nessuna" onChange={(threshold) => setDraft({ ...draft, threshold })} messageClassName="mt-1 text-[11px] leading-[1.4]" />
          </div>
        </div>
        </div>
      )}

      <div className="flex items-start gap-2">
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
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </ResponsiveModal>
  );
}
