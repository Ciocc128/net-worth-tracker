'use client';

/**
 * «Target per classe» and «Regola di ribilanciamento» as they are read (doc/accumulo-semplice § 6, D-SP5):
 * no field, no switch. The fields live in the editing tiles of `StrategiaTab`, which «Modifica» opens.
 * Figures and sentences come from `lib/utils/strategiaRead.ts`.
 */
import { Tile } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { TILE_ACTION_CLASS } from '@/components/allocation/tiles/accumuloShared';
import { NarrativeText } from '@/components/ui/narrative-text';
import type { Narrative } from '@/lib/utils/narrative';
import type { StrategiaClassTable } from '@/lib/utils/strategiaRead';
import { formatPercentageIt } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';

const HEAD_CLASS = 'py-2 pl-1.5 text-right text-xs font-medium text-muted-foreground';
const NUM_CLASS = 'whitespace-nowrap py-2.5 pl-1.5 text-right font-mono tabular-nums';

function Footer({ label, onEdit, editRef }: { label: string; onEdit: () => void; editRef: React.Ref<HTMLButtonElement> }) {
  return (
    <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
      <Button ref={editRef} variant="outline" className={TILE_ACTION_CLASS} onClick={onEdit}>
        {label}
      </Button>
    </div>
  );
}

interface TargetReadTileProps {
  aside: string;
  reading: Narrative;
  table: StrategiaClassTable;
  onEdit: () => void;
  editRef: React.Ref<HTMLButtonElement>;
}

export function TargetReadTile({ aside, reading, table, onEdit, editRef }: TargetReadTileProps) {
  return (
    <Tile eyebrow="Target per classe" aside={aside} reading={reading}>
      <table className="mt-3 w-full text-[13px]">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="py-2 text-left text-xs font-medium text-muted-foreground">
              Classe
            </th>
            <th scope="col" className={HEAD_CLASS}>Target</th>
            <th scope="col" className={HEAD_CLASS}>Banda</th>
            <th scope="col" className={HEAD_CLASS}>Oggi</th>
            <th scope="col" className={HEAD_CLASS}>Modello</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.assetClass} className="border-b border-border last:border-0">
              <th scope="row" className="py-2.5 text-left font-normal text-foreground">
                {row.label}
              </th>
              <td className={cn(NUM_CLASS, 'font-semibold text-foreground')}>{row.target}</td>
              <td className={cn(NUM_CLASS, 'text-muted-foreground')}>{row.band ?? '—'}</td>
              <td className={cn(NUM_CLASS, row.outOfBand ? 'text-warning-foreground' : 'text-foreground')}>
                {formatPercentageIt(row.todayPct, 1)}
                {row.outOfBand && <span className="sr-only"> fuori banda</span>}
              </td>
              <td className={cn(NUM_CLASS, 'text-foreground')}>
                {row.modelPct === null ? '—' : formatPercentageIt(row.modelPct, Number.isInteger(Math.round(row.modelPct * 10) / 10) ? 0 : 1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {table.withoutTarget && <p className="mb-3.5 mt-2 text-[11px] text-muted-foreground">{table.withoutTarget}</p>}
      <Footer label="Modifica i target" onEdit={onEdit} editRef={editRef} />
    </Tile>
  );
}

interface RuleReadTileProps {
  aside: string;
  reading: Narrative;
  rows: Array<{ label: string; value: string }>;
  onEdit: () => void;
  editRef: React.Ref<HTMLButtonElement>;
}

export function RuleReadTile({ aside, reading, rows, onEdit, editRef }: RuleReadTileProps) {
  return (
    <Tile eyebrow="Regola di ribilanciamento" aside={aside} reading={reading}>
      <dl className="mb-3.5 mt-2 divide-y divide-border">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-3 text-[13px]">
            <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
            <dd className="text-right text-foreground">
              <NarrativeText segments={[{ text: row.value }]} className="text-[13px]" />
            </dd>
          </div>
        ))}
      </dl>
      <Footer label="Modifica la regola" onEdit={onEdit} editRef={editRef} />
    </Tile>
  );
}
