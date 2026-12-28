/**
 * Colour of the period's savings and its rate — one sign for both: neutral by default, signed where
 * a theme names the net-figure tokens. The coverage ratio beside them stays muted, a secondary unit.
 *
 * In its own file because Panoramica and the public landing print a net figure and nothing else of Cashflow:
 * imported from the trio, it brought all of Cashflow's sentences into their first load (doc/guide/velocita.md).
 */
export function netFigureClass(net: number): string {
  if (net > 0) return 'text-net-gain-figure';
  if (net < 0) return 'text-net-loss-figure';
  return 'text-foreground';
}
