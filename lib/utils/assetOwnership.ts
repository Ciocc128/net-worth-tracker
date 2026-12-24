/**
 * «Intestatario» — whose each asset is, and how the household's wealth splits by person
 * (owner, 2026-10-17; per QUOTA since the same day). Pure and SDK-free: the Panoramica's server
 * builder, the Patrimonio page and the Strumenti filter all read it, with `calculateAssetValue`
 * INJECTED as `valueOf` (the module must stay importable without the Firebase chain, like
 * `allocationUtils`).
 *
 * The rules, each the owner's call of that day:
 *  - `Asset.ownerShares` is the list member → a SLICE: UNITS (quote of an instrument, euro of an
 *    account, a property or a loan — lib/utils/assetSlice.ts), which stay put while the price
 *    moves, or a PERCENT of the asset (the form's switch, the owner's call of the same day: a
 *    joint account is 50/50 whatever its balance), which follows the asset whole; the other
 *    figure is derived on today's quantity. `Asset.ownerMemberId` names who takes the REST —
 *    every unit the list does not name, the ones a trade adds included; absent, the rest is
 *    «IN COMUNE» (the form's «Nessuna quota in comune» off). A document with `ownerMemberId` and
 *    no `ownerShares` — every one written before the quotas — is the whole asset to one member:
 *    no migration, the exception is marked.
 *  - A pension fund's owner IS `pensionFundDetails.familyMemberId`, whole — one field, never two.
 *  - A loan that finances a property follows that property's FRACTIONS (a mortgage is as shared
 *    or as personal as the house, in the same proportions); a personal loan has its own list. A
 *    debt counts in its owner's group with its NEGATIVE value, so each group is net.
 *  - Units past the quantity (a sale, a value typed lower) are DECLARED («quote da
 *    riassegnare»), never rescaled in silence: the asset's value is still split by the stored
 *    proportions so the tile adds up to the net worth, and `needsReassignment` says the stored
 *    quotas no longer fit.
 *  - An id whose member was deleted is «Senza intestatario» (the Divisione's word), a group of
 *    its own: never folded into «In comune», so the stale datum is seen and fixed.
 *  - A credit card in the red is a debt its owner holds: the gate is «balance ≠ 0», not
 *    «quantity > 0» (the owner's P.S. of 2026-10-17: a card named to a person did not lower
 *    their share).
 *  - Solo fork (owner, 2026-10-20): the whole feature — the tile, the form's block, the Strumenti
 *    filter and sub-line — exists only with TWO or more members in Impostazioni › Famiglia
 *    (`isOwnershipEnabled`). One member (the Previdenza fund's owner, say) splits nothing: «il 91%
 *    è di Giorgio, il resto in comune» on a household of one. The stored quotas stay untouched and
 *    come back with a second member.
 */

import { isLoanAsset, type Asset, type AssetOwnerShare, type FamilyMember } from '@/types/assets';
import { SPLIT_UNASSIGNED_LABEL } from '@/lib/utils/expenseSplitSummary';
import { OWNER_FILTER_ALL, OWNER_FILTER_COMMON, OWNER_FILTER_UNASSIGNED, type OwnerFilterOption } from '@/lib/utils/movementsOwnerFilter';
import { isUnitsSlice, sliceBase, sliceUnit, sliceUnitLabel, sliceUnits, summarizeSlices, SLICE_UNITS_EPSILON, type AssetSlice, type SliceBudget, type SliceUnit } from '@/lib/utils/assetSlice';
import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt } from '@/lib/utils/formatters';

/** Whether «Intestatari» exists at all: two members or more (solo fork, owner 2026-10-20). */
export function isOwnershipEnabled(members: readonly unknown[]): boolean {
  return members.length >= 2;
}

/** The shared group's label — the same words the expense form and the Movimenti filter use. */
export const OWNER_COMMON_LABEL = 'In comune';
export const OWNER_UNASSIGNED_LABEL = SPLIT_UNASSIGNED_LABEL;
/** The declaration under an asset whose stored units no longer fit its quantity. */
export const REASSIGN_LABEL = 'quote da riassegnare';

/** One owner's part of an asset: `memberId` null for the shared part, `fraction` 0-1 of the asset today. */
export interface OwnerSlice {
  memberId: string | null;
  fraction: number;
  /** The slice as stored (the rest's computed in the rows' form); null for a derived owner (a pension fund, a mortgage). */
  slice: AssetSlice | null;
}

export interface AssetOwnership {
  /** Every part with a name: each member once, the shared rest last when it is more than nothing. Fractions sum to 1 on a held asset. */
  slices: OwnerSlice[];
  /** How the owner is known: typed on this asset, the whole of it to one member or in comune, or derived from another document. */
  source: 'shares' | 'whole' | 'pensionFund' | 'mortgage';
  /** The form the rows were typed in — percent, or units of `unit` (null unless `source` is `shares`). */
  mode: 'percent' | 'units' | null;
  /** The typed slices against the quantity (null unless `source` is `shares`). */
  budget: SliceBudget | null;
  /** The stored units are more than the asset has: declared on the row and on the tile. */
  needsReassignment: boolean;
  unit: SliceUnit;
}

/** The slice a stored row is (`lib/utils/assetSlice.ts`). */
export function ownerShareSlice(share: AssetOwnerShare): AssetSlice {
  return 'percent' in share ? { percent: share.percent } : { units: share.units };
}

/**
 * The ONE resolution of whose an asset is. A pension fund answers with its Previdenza member;
 * a mortgage with its property's fractions (the property looked up in `assets`; a financed asset
 * no longer there leaves the loan to its own fields); everything else with its `ownerShares` and
 * the rest to `ownerMemberId`, or the whole asset to `ownerMemberId` when nothing is typed.
 */
export function resolveAssetOwnership(asset: Asset, assets: readonly Asset[]): AssetOwnership {
  const unit = sliceUnit(asset);
  if (asset.type === 'pensionFund') {
    return { slices: [{ memberId: asset.pensionFundDetails?.familyMemberId || null, fraction: 1, slice: null }], source: 'pensionFund', mode: null, budget: null, needsReassignment: false, unit };
  }
  if (isLoanAsset(asset) && asset.financedAssetId) {
    const financed = assets.find((candidate) => candidate.id === asset.financedAssetId);
    if (financed) {
      const property = resolveAssetOwnership(financed, assets);
      return { slices: property.slices.map((slice) => ({ ...slice, slice: null })), source: 'mortgage', mode: null, budget: null, needsReassignment: false, unit };
    }
  }

  const typed = mergeShares(asset.ownerShares ?? []);
  const rest = asset.ownerMemberId || null;
  if (typed.length === 0) {
    return { slices: [{ memberId: rest, fraction: 1, slice: null }], source: 'whole', mode: null, budget: null, needsReassignment: false, unit };
  }

  // One form per asset: a percent row among the typed ones makes the block a percent block (the
  // form writes one or the other, never both; a mixed document reads by its percents' form).
  const mode: 'percent' | 'units' = typed.some((share) => 'percent' in share) ? 'percent' : 'units';
  const base = sliceBase(asset.quantity);
  const typedSlices = typed.map(ownerShareSlice);
  const budget = summarizeSlices(typedSlices, asset.quantity);
  // Over the quantity the stored proportions still split the whole asset (the tile adds up); the
  // overflow is declared, not absorbed. A percent block past 100 (never written by the form) splits
  // by the same rule.
  const typedUnits = typedSlices.reduce((sum, slice) => sum + sliceUnits(slice, asset.quantity), 0);
  const slices: OwnerSlice[] = typed.map((share, index) => ({
    memberId: share.memberId,
    fraction: budget.needsReassignment ? (typedUnits > 0 ? sliceUnits(typedSlices[index], asset.quantity) / typedUnits : 0) : sliceFractionOf(typedSlices[index], asset.quantity),
    slice: typedSlices[index],
  }));
  if (!budget.needsReassignment) {
    // The rest in the block's own figures (not 1 − Σ fractions: float noise would print «39,99…»).
    const typedPercent = typedSlices.reduce((sum, slice) => sum + (isUnitsSlice(slice) ? 0 : slice.percent), 0);
    const restPercent = Math.max(0, 100 - typedPercent);
    const restFraction = mode === 'percent' ? restPercent / 100 : base > 0 ? budget.freeUnits / base : 0;
    if (restFraction > SLICE_UNITS_EPSILON) {
      slices.push({ memberId: rest, fraction: restFraction, slice: mode === 'percent' ? { percent: restPercent } : { units: budget.freeUnits } });
    }
  }
  return { slices, source: 'shares', mode, budget, needsReassignment: budget.needsReassignment, unit };
}

/** A units slice on an empty asset is nothing; a percent one is its percent whatever the quantity. */
function sliceFractionOf(slice: AssetSlice, quantity: number): number {
  if (isUnitsSlice(slice)) {
    const base = sliceBase(quantity);
    return base > 0 ? slice.units / base : 0;
  }
  return slice.percent / 100;
}

/** The typed rows with a positive figure, one per member (a member named twice is summed within its form). */
function mergeShares(shares: readonly AssetOwnerShare[]): AssetOwnerShare[] {
  const byMember = new Map<string, AssetOwnerShare>();
  for (const share of shares) {
    if (!share.memberId) continue;
    const figure = 'percent' in share ? share.percent : share.units;
    if (!(figure > 0)) continue;
    const prior = byMember.get(share.memberId);
    if (!prior) {
      byMember.set(share.memberId, share);
    } else if ('percent' in prior && 'percent' in share) {
      byMember.set(share.memberId, { memberId: share.memberId, percent: prior.percent + share.percent });
    } else if ('units' in prior && 'units' in share) {
      byMember.set(share.memberId, { memberId: share.memberId, units: prior.units + share.units });
    }
  }
  return [...byMember.values()];
}

/** Whether the form offers the quotas: a pension fund and a linked mortgage derive their owner. */
export function hasOwnOwnerField(asset: Pick<Asset, 'type' | 'financedAssetId'>): boolean {
  if (asset.type === 'pensionFund') return false;
  return !(isLoanAsset(asset) && !!asset.financedAssetId);
}

/** A holding the Intestatari count: something is there, a debt included (a card in the red, a loan). */
export function isOwnedHolding(asset: Pick<Asset, 'quantity'>): boolean {
  return asset.quantity !== 0;
}

export type OwnershipRowKind = 'member' | 'common' | 'unassigned';

export interface OwnershipRow {
  /** The member's id, `common` or `unassigned` — the row's identity. */
  key: string;
  kind: OwnershipRowKind;
  /** The member's id; `null` for the shared and the orphaned groups. */
  memberId: string | null;
  /** The member's name, «In comune» or «Senza intestatario». */
  label: string;
  /** Net value of the group's parts in EUR (a loan counts negative). */
  value: number;
  /** Share of the net total, 0-100 (negative when the group is a net debt); `null` without a positive total. */
  sharePct: number | null;
  /** Assets the group holds a part of — a split asset counts in every row that has a quota of it (owner, 2026-10-17). */
  assetCount: number;
}

export interface OwnershipSummary {
  /** Members by value (largest first), then «In comune», then «Senza intestatario» — groups holding something only. */
  rows: OwnershipRow[];
  /** The net total every share is measured on: the held assets' values, debts included. */
  total: number;
  /** Distinct held assets, every group counted once. */
  assetCount: number;
  /** Whether any held asset names a person AND the household has two members (`isOwnershipEnabled`) — the tile exists only then. */
  hasOwners: boolean;
  /** The held assets whose stored quotas no longer fit their quantity — the tile's warning footer. */
  reassign: { assetId: string; name: string }[];
}

/** The group a slice counts in: a member, «In comune», or «Senza intestatario» for an id whose member was deleted. */
function ownerGroupKey(memberId: string | null, known: { has(id: string): boolean }): string {
  if (memberId === null) return OWNER_FILTER_COMMON;
  return known.has(memberId) ? memberId : OWNER_FILTER_UNASSIGNED;
}

/**
 * The household's wealth by owner. Held assets only (`isOwnedHolding`; a repaid loan or a sold
 * position is nobody's), each split by the parts `resolveAssetOwnership` names; the shares are
 * of the NET total, so the rows add up to the Panoramica's net worth.
 */
export function summarizeOwnership(
  assets: readonly Asset[],
  members: readonly FamilyMember[],
  valueOf: (asset: Asset) => number,
): OwnershipSummary {
  const groups = new Map<string, { value: number; assetCount: number }>();
  const known = new Map(members.map((member) => [member.id, member.name]));
  const reassign: OwnershipSummary['reassign'] = [];
  let total = 0;
  let assetCount = 0;

  for (const asset of assets) {
    if (!isOwnedHolding(asset)) continue;
    const ownership = resolveAssetOwnership(asset, assets);
    const value = valueOf(asset);
    for (const slice of ownership.slices) {
      if (!(slice.fraction > 0)) continue;
      const key = ownerGroupKey(slice.memberId, known);
      const group = groups.get(key) ?? { value: 0, assetCount: 0 };
      group.value += value * slice.fraction;
      group.assetCount += 1;
      groups.set(key, group);
    }
    if (ownership.needsReassignment) reassign.push({ assetId: asset.id, name: asset.name });
    total += value;
    assetCount += 1;
  }

  const share = (value: number) => (total > 0 ? (value / total) * 100 : null);
  const row = (key: string, kind: OwnershipRowKind, memberId: string | null, label: string): OwnershipRow | null => {
    const group = groups.get(key);
    if (!group || group.assetCount === 0) return null;
    return { key, kind, memberId, label, value: group.value, sharePct: share(group.value), assetCount: group.assetCount };
  };

  const memberRows = members
    .map((member) => row(member.id, 'member', member.id, member.name))
    .filter((r): r is OwnershipRow => r !== null)
    .sort((a, b) => b.value - a.value);
  const common = row(OWNER_FILTER_COMMON, 'common', null, OWNER_COMMON_LABEL);
  const unassigned = row(OWNER_FILTER_UNASSIGNED, 'unassigned', null, OWNER_UNASSIGNED_LABEL);
  const rows = [...memberRows, ...(common ? [common] : []), ...(unassigned ? [unassigned] : [])];

  return { rows, total, assetCount, hasOwners: isOwnershipEnabled(members) && rows.some((r) => r.kind !== 'common'), reassign };
}

/** What a group holds of one asset: the whole of it, or its quota. */
export interface OwnerHolding {
  /** The asset's id. */
  id: string;
  name: string;
  /** The group's part in EUR; negative for a debt. */
  value: number;
}

/**
 * What each row of `summarizeOwnership` is made of, by its `key`, the largest amount first (a debt by its size), adding
 * up to its `value`. An asset is in a group once, two quotas of deleted members included. Not a field of the summary, which the Panoramica's
 * payload carries.
 */
export function listOwnerHoldings(assets: readonly Asset[], members: readonly FamilyMember[], valueOf: (asset: Asset) => number): Map<string, OwnerHolding[]> {
  const known = new Set(members.map((member) => member.id));
  const groups = new Map<string, Map<string, OwnerHolding>>();
  for (const asset of assets) {
    if (!isOwnedHolding(asset)) continue;
    const value = valueOf(asset);
    for (const slice of resolveAssetOwnership(asset, assets).slices) {
      if (!(slice.fraction > 0)) continue;
      const key = ownerGroupKey(slice.memberId, known);
      const group = groups.get(key) ?? new Map<string, OwnerHolding>();
      group.set(asset.id, { id: asset.id, name: asset.name, value: (group.get(asset.id)?.value ?? 0) + value * slice.fraction });
      groups.set(key, group);
    }
  }
  return new Map([...groups].map(([key, group]) => [key, [...group.values()].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))]));
}

/**
 * The order in which the holdings of several groups take the free lines of the Intestatari tile (D-TL24): one each in
 * turn, so a long list never takes the room of a short one. A last holding takes the place of its group's closing line and
 * costs next to nothing: the only one of a group (its line said «1 asset») comes before every turn, any other right after
 * the one before it (its line would only say «e un altro»). The tile stops at the first line that does not fit.
 */
export function dealOwnerHoldings(groups: { key: string; count: number }[]): { key: string; index: number; last: boolean }[] {
  const deal = groups.filter((group) => group.count === 1).map(({ key }) => ({ key, index: 0, last: true }));
  const longest = Math.max(0, ...groups.map((group) => group.count));
  for (let index = 0; index < longest; index++) {
    for (const { key, count } of groups) {
      if (index < count - 1) deal.push({ key, index, last: false });
      if (index === count - 2) deal.push({ key, index: index + 1, last: true });
    }
  }
  return deal;
}

// ─── The Strumenti filter ─────────────────────────────────────────────────────

/** The ids an asset names, whatever its quantity (the filter is about who is named, the summary about what is worth). */
function namedOwnerIds(asset: Asset, assets: readonly Asset[]): (string | null)[] {
  return resolveAssetOwnership(asset, assets).slices.map((slice) => slice.memberId);
}

/** «Tutti · In comune · {members…}», plus «Senza intestatario» only when such an asset exists — the Movimenti filter's shape. */
export function listAssetOwnerFilterOptions(assets: readonly Asset[], members: readonly FamilyMember[]): OwnerFilterOption[] {
  const options: OwnerFilterOption[] = [
    { value: OWNER_FILTER_ALL, label: 'Tutti' },
    { value: OWNER_FILTER_COMMON, label: OWNER_COMMON_LABEL },
    ...members.map((member) => ({ value: member.id, label: member.name })),
  ];
  const knownIds = new Set(members.map((member) => member.id));
  if (assets.some((asset) => namedOwnerIds(asset, assets).some((id) => id !== null && !knownIds.has(id)))) {
    options.push({ value: OWNER_FILTER_UNASSIGNED, label: OWNER_UNASSIGNED_LABEL });
  }
  return options;
}

/** Whether an asset passes the owner filter: a quota of a member is enough for their filter; `all` passes everything. */
export function matchesAssetOwnerFilter(asset: Asset, assets: readonly Asset[], filter: string, knownIds: ReadonlySet<string>): boolean {
  if (filter === OWNER_FILTER_ALL) return true;
  const ids = namedOwnerIds(asset, assets);
  switch (filter) {
    case OWNER_FILTER_COMMON:
      return ids.includes(null);
    case OWNER_FILTER_UNASSIGNED:
      return ids.some((id) => id !== null && !knownIds.has(id));
    default:
      return ids.includes(filter);
  }
}

/** «100» for quote, «5.000 €» or «1.200 USD» where the unit is money. */
export function formatOwnerUnits(units: number, unit: SliceUnit): string {
  if (unit.kind === 'units') return formatNumberIt(units, Number.isInteger(units) ? 0 : 2);
  if (unit.currency === 'EUR') return cachedFormatCurrencyEUR(units, true);
  return `${formatNumberIt(units, 0)} ${unit.currency}`;
}

/** «50%» / «33,3%» — a percent row as the sub-line and the form print it. */
export function formatOwnerPercent(percent: number): string {
  const rounded = Math.round(percent * 10) / 10;
  return formatPercentageIt(rounded, Number.isInteger(rounded) ? 0 : 1);
}

/** A stored or computed slice in its own form: «100», «5.000 €» or «50%». */
export function formatOwnerSlice(slice: AssetSlice, unit: SliceUnit): string {
  return isUnitsSlice(slice) ? formatOwnerUnits(slice.units, unit) : formatOwnerPercent(slice.percent);
}

/**
 * The owner part of a Strumenti row's sub-line (owner, 2026-10-17; the «di Marco» of the first
 * day kept for an asset wholly one member's — the number would add nothing). A split asset lists
 * every name with its part in the form it was typed and the rest: «Marco 100 · Giulia 20 · 30 in
 * comune», «Marco 50% · Giulia 50%», the rest's member computed like the others («Marco 40 ·
 * Giulia 60»); stored units past the quantity close the line with the declaration: «quote da
 * riassegnare (120 su 100)». `null` for a shared asset — the default stays silent, the exception
 * is named.
 */
export function describeAssetOwnerLabel(asset: Asset, assets: readonly Asset[], memberNames: ReadonlyMap<string, string>): string | null {
  const ownership = resolveAssetOwnership(asset, assets);
  const nameOf = (id: string) => memberNames.get(id) ?? OWNER_UNASSIGNED_LABEL;
  if (ownership.source !== 'shares') {
    const [whole] = ownership.slices;
    if (!whole || whole.memberId === null) return null;
    const name = nameOf(whole.memberId);
    return name === OWNER_UNASSIGNED_LABEL ? name.toLowerCase() : `di ${name}`;
  }
  const parts = ownership.slices.map((slice) => {
    const figure = formatOwnerSlice(slice.slice ?? { units: 0 }, ownership.unit);
    return slice.memberId === null ? `${figure} in comune` : `${nameOf(slice.memberId)} ${figure}`;
  });
  if (ownership.needsReassignment && ownership.budget) {
    const label = sliceUnitLabel(ownership.unit);
    parts.push(`${REASSIGN_LABEL} (${formatOwnerUnits(ownership.budget.assignedUnits, ownership.unit)} su ${formatOwnerUnits(sliceBase(asset.quantity), ownership.unit)}${ownership.unit.kind === 'units' ? ` ${label}` : ''})`);
  }
  return parts.join(' · ');
}
