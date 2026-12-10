/**
 * Proposes the update of the default municipal surtax rates from the MEF's daily lists (D-BP39 K1, doc/buste-paga/README.md
 * § 19). Run by `.github/workflows/surtaxes-update.yml` twice a year, or by hand:
 *
 *   npm run surtaxes:update                         # reads www1.finanze.gov.it, rewrites the files that change
 *   npm run surtaxes:update -- --check              # same, writes nothing
 *   npm run surtaxes:update -- --from-dir <dir>     # reads <dir>/Add_comunale_irpef<year>.csv (a saved copy; the MEF's own file name)
 *   npm run surtaxes:update -- --report <file>      # also writes the pull request's body there
 *
 * Exit code 0: nothing to do, or the files were rewritten (read the report); 2: something a person has to do (a year of
 * the MEF with rates and no file here, a row that cannot be read, a changed format); 1: the lists could not be read.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SURTAX_DATASETS } from '../../lib/payslips/tax/surtaxes/dataset';
import { MefFormatError, mefRatesOf, parseMefCsv, type MefRow } from '../../lib/payslips/tax/surtaxes/mefCsv';
import { applyChangesToSource, planMunicipalityUpdates } from '../../lib/payslips/tax/surtaxes/mefUpdate';

const BASE = 'https://www1.finanze.gov.it/finanze2/dipartimentopolitichefiscali/fiscalitalocale/nuova_addcomirpef/download/';
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};
const flag = (name: string) => process.argv.includes(name);

async function readList(year: number, fromDir?: string, minRows = Number(arg('--min-rows') ?? 5000)): Promise<Map<string, MefRow> | undefined> {
  let bytes: ArrayBuffer;
  if (fromDir) {
    try {
      const file = await readFile(path.join(fromDir, `Add_comunale_irpef${year}.csv`));
      bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    } catch {
      return undefined;
    }
  } else {
    let last = '';
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const res = await fetch(`${BASE}download.php?anno=${year}`, { headers: { 'user-agent': 'net-worth-tracker-surtaxes-check (+https://github.com/Ciocc128/net-worth-tracker)' } });
        if (res.status === 404) return undefined;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        bytes = await res.arrayBuffer();
        break;
      } catch (e) {
        last = e instanceof Error ? e.message : String(e);
        if (attempt === 4) throw new Error(`cannot read the ${year} list: ${last}`);
        await new Promise((r) => setTimeout(r, attempt * 5000));
      }
    }
    bytes = bytes!;
  }
  return parseMefCsv(new TextDecoder('windows-1252').decode(bytes), minRows);
}

async function main() {
  const today = arg('--today') ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  const fromDir = arg('--from-dir');
  const years = Object.keys(SURTAX_DATASETS).map(Number).sort((a, b) => a - b);
  const report: string[] = [];
  const todo: string[] = [];
  let changed = 0;

  for (const year of years) {
    const dataset = SURTAX_DATASETS[year];
    const [list, previous] = [await readList(year, fromDir), await readList(year - 1, fromDir)];
    if (!list) {
      todo.push(`La lista del MEF per il ${year} non c'è (404): controlla l'indirizzo.`);
      continue;
    }
    const plan = planMunicipalityUpdates(year, dataset.municipalities, list, previous, today);
    report.push(`### ${year}`);
    if (plan.changes.length === 0) report.push('Nessuna aliquota dei comuni preimpostati è cambiata.');
    for (const c of plan.changes) report.push(`- **${c.name}** (${c.code}): ${c.what.join('; ')}. Atto: ${c.after.act}.`);
    for (const n of plan.notes) report.push(`- ℹ ${n}`);
    for (const w of plan.warnings) {
      report.push(`- ⚠ ${w}`);
      todo.push(`${year}: ${w}`);
    }
    if (plan.changes.length) {
      const file = path.join('lib/payslips/tax/surtaxes', `${year}.ts`);
      const next = applyChangesToSource(await readFile(file, 'utf8'), plan.changes, today);
      if (!flag('--check')) await writeFile(file, next);
      changed += plan.changes.length;
    }
  }

  // A year of the MEF that has rates for a preset city and no file here: the app falls back on the previous file, which is
  // fine until someone writes the regions of the new year (they are verified by hand, § 16.7).
  const next = years[years.length - 1] + 1;
  // The next year's list exists from the start of the year with only its header: no minimum of rows.
  const nextList = await readList(next, fromDir, 1);
  if (nextList) {
    const withRates = Object.keys(SURTAX_DATASETS[years[years.length - 1]].municipalities).filter((code) => {
      const row = nextList.get(code);
      try {
        return !!row && !!mefRatesOf(row);
      } catch (e) {
        if (e instanceof MefFormatError) return true;
        throw e;
      }
    });
    if (withRates.length) {
      todo.push(`Il MEF ha già aliquote ${next} per ${withRates.join(', ')} e qui non c'è il file ${next}.ts: servono anche le regioni (a mano), poi i comuni si importano da questa lista.`);
    }
  }

  const lines = ['Aliquote comunali dei cinque comuni preimpostati, lette dagli elenchi del MEF (`download.php`).', '', ...report];
  if (todo.length) lines.push('', '**Da fare a mano**', ...todo.map((t) => `- ${t}`));
  const text = lines.join('\n') + '\n';
  const out = arg('--report');
  if (out) await writeFile(out, text);
  console.log(text);
  console.log(`municipalities changed: ${changed}`);
  if (todo.length) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
