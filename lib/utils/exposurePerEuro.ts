/**
 * Notional € per €1 of market value, per asset class — composition × leverage, the rule of
 * `expandAssetExposure`, with no service import. Its own module so both the plan
 * (`accumulationPlanUtils`) and the model (`modelPortfolio`, RB2 look-through) read it without a cycle.
 */
import type { Asset, AssetClass } from '@/types/assets';

export function exposurePerEuro(asset: Pick<Asset, 'assetClass' | 'composition' | 'leverageRatio'>): Partial<Record<AssetClass, number>> {
  const leverage = asset.leverageRatio ?? 1;
  if (!asset.composition || asset.composition.length === 0) {
    return { [asset.assetClass]: leverage };
  }
  const result: Partial<Record<AssetClass, number>> = {};
  for (const component of asset.composition) {
    const contribution = (component.percentage / 100) * leverage;
    result[component.assetClass] = (result[component.assetClass] ?? 0) + contribution;
  }
  return result;
}
