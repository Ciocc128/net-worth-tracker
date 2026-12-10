/**
 * The default surtax rates (D-BP36, D-BP39 V1; doc/buste-paga/README.md § 16.4 R7, § 16.5): one file per tax year, data in
 * the code like the IRPEF parameters (D-BP7), each row with its act, sources, collection date and status. Public data: the
 * repository being public is no problem. A residence saved as `{ preset: code }` READS the dataset of its year, so an update
 * of the file reaches it (a copy would lose it silently).
 *
 * A year with no file uses the closest earlier one (the latest otherwise), and says so (`fallbackFrom`), as the IRPEF
 * parameters do.
 */
import type { ManualResidence, RegionalSpecialRule, ResidenceYear, SurtaxDataStatus, SurtaxRates, TaxBracket } from '@/types/payslip';
import { SURTAXES_2026 } from './2026';

export interface RegionSurtaxEntry {
  name: string;
  brackets: TaxBracket[];
  rules?: RegionalSpecialRule[];
  act: string;
  sources: string[];
  /** 'YYYY-MM-DD': when the row was read on its source. */
  collectedOn: string;
  status: SurtaxDataStatus;
  /** What v1 leaves out, said once (family deductions, reduced rate for disability…). */
  note?: string;
}

export interface MunicipalitySurtaxEntry {
  /** Cadastral code (Agenzia delle Entrate), the key the MEF uses. */
  code: string;
  name: string;
  province: string;
  regionId: string;
  /** The year of the act the rates come from: earlier than the dataset's year when the row is `presumed`. */
  dataYear: number;
  /** One of the two: a single rate in %, or progressive brackets. */
  rate?: number;
  brackets?: TaxBracket[];
  /** At or below it nothing is due; above it, due on the WHOLE income (a threshold, not an allowance: D.L. 138/2011 art. 1 c. 11). */
  exemptionThreshold?: number;
  act: string;
  sources: string[];
  collectedOn: string;
  status: SurtaxDataStatus;
  note?: string;
}

export interface SurtaxDataset {
  year: number;
  /** The most recent `collectedOn` of the file: «aliquote aggiornate al». */
  updatedOn: string;
  regions: Record<string, RegionSurtaxEntry>;
  municipalities: Record<string, MunicipalitySurtaxEntry>;
}

export const SURTAX_DATASETS: Record<number, SurtaxDataset> = { 2026: SURTAXES_2026 };

export function surtaxDatasetFor(year: number): { dataset: SurtaxDataset; fallbackFrom?: number } {
  const exact = SURTAX_DATASETS[year];
  if (exact) return { dataset: exact };
  const years = Object.keys(SURTAX_DATASETS).map(Number).sort((a, b) => a - b);
  const earlier = years.filter((y) => y < year);
  const from = earlier.length ? earlier[earlier.length - 1] : years[years.length - 1];
  return { dataset: SURTAX_DATASETS[from], fallbackFrom: from };
}

/** The municipalities to choose from, in the order the picker shows them. */
export function surtaxPresets(year: number): { code: string; label: string; region: string }[] {
  const { dataset } = surtaxDatasetFor(year);
  return Object.values(dataset.municipalities)
    .map((m) => ({ code: m.code, label: m.name, region: dataset.regions[m.regionId]?.name ?? m.regionId }))
    .sort((a, b) => a.label.localeCompare(b.label, 'it'));
}

export interface ResolvedPreset {
  code: string;
  datasetYear: number;
  /** Set when the year has no file and an earlier one is used. */
  fallbackFrom?: number;
  updatedOn: string;
  region: RegionSurtaxEntry;
  municipality: MunicipalitySurtaxEntry;
  /** True when either row is not `verified`: the page wears «presunto». */
  presumed: boolean;
}

export interface ResolvedResidence {
  origin: 'preset' | 'manual';
  region: string;
  municipality: string;
  rates: SurtaxRates;
  firstYearOfWork: boolean;
  preset?: ResolvedPreset;
}

const isPreset = (r: ResidenceYear): r is { preset: string; firstYearOfWork?: boolean } => typeof (r as { preset?: unknown }).preset === 'string';
const isWrappedManual = (r: ResidenceYear): r is { manual: ManualResidence; firstYearOfWork?: boolean } =>
  typeof (r as { manual?: unknown }).manual === 'object' && (r as { manual?: unknown }).manual !== null;

/** The manual rates of a residence (the `{ manual }` shape or the one saved before BP14); undefined for a preset. */
export function manualRatesOf(r: ResidenceYear | undefined): ManualResidence | undefined {
  if (!r || isPreset(r)) return undefined;
  if (isWrappedManual(r)) return r.manual;
  const { region, municipality, regionalBrackets, municipalRate, municipalExemptionThreshold } = r;
  return { region, municipality, regionalBrackets, municipalRate, ...(municipalExemptionThreshold !== undefined ? { municipalExemptionThreshold } : {}) };
}

export const presetCodeOf = (r: ResidenceYear | undefined): string | undefined => (r && isPreset(r) ? r.preset : undefined);

/**
 * What the engine reads for a residence of `year`. A preset reads the dataset of `year` (the advance of § 9.7 passes the year
 * BEFORE the one of the residence: D.Lgs. 360/1998 art. 1 c. 4). Undefined without a residence or with an unknown code.
 */
export function resolveResidence(r: ResidenceYear | undefined, year: number): ResolvedResidence | undefined {
  if (!r) return undefined;
  const firstYearOfWork = r.firstYearOfWork === true;
  if (isPreset(r)) {
    const { dataset, fallbackFrom } = surtaxDatasetFor(year);
    const municipality = dataset.municipalities[r.preset];
    const region = municipality ? dataset.regions[municipality.regionId] : undefined;
    if (!municipality || !region) return undefined;
    return {
      origin: 'preset',
      region: region.name,
      municipality: municipality.name,
      firstYearOfWork,
      rates: {
        regionalBrackets: region.brackets,
        ...(region.rules ? { regionalRules: region.rules } : {}),
        ...(municipality.brackets ? { municipalBrackets: municipality.brackets } : { municipalRate: municipality.rate ?? 0 }),
        ...(municipality.exemptionThreshold !== undefined ? { municipalExemptionThreshold: municipality.exemptionThreshold } : {}),
      },
      preset: {
        code: municipality.code,
        datasetYear: dataset.year,
        ...(fallbackFrom !== undefined ? { fallbackFrom } : {}),
        updatedOn: dataset.updatedOn,
        region,
        municipality,
        presumed: region.status !== 'verified' || municipality.status !== 'verified',
      },
    };
  }
  const m = manualRatesOf(r)!;
  return {
    origin: 'manual',
    region: m.region,
    municipality: m.municipality,
    firstYearOfWork,
    rates: {
      regionalBrackets: m.regionalBrackets,
      municipalRate: m.municipalRate,
      ...(m.municipalExemptionThreshold !== undefined ? { municipalExemptionThreshold: m.municipalExemptionThreshold } : {}),
    },
  };
}
