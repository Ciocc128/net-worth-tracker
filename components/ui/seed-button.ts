/**
 * The two states of a SEED button — a button that fills fields from a source («Usa i target»,
 * «Importa il portafoglio di oggi», «Numero FIRE»). It is an action, not a choice among values,
 * so it is not a `SegmentedPill` (DESIGN → The Selector-By-Role Rule, D-AR5): the active source is
 * FILLED with the pressed-toggle colour, the other is an outline button. `--aside-toggle-on`
 * defaults to `--muted`, so a theme that does not name it keeps the quiet grey.
 */
export const SEED_ON_CLASS = 'border-border bg-aside-toggle-on text-aside-toggle-on-foreground';
export const SEED_OFF_CLASS = 'border-border bg-outline-surface text-muted-foreground hover:bg-accent hover:text-accent-foreground';
