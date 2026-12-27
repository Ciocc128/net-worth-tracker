/**
 * Pure parser of the ECB Data API CSV (`format=csvdata`): the last observation of a series (RQ9, Q3).
 * Kept apart from the network call so it is tested on the CSVs the research archived.
 */

export interface EcbObservation {
  /** `TIME_PERIOD` as the ECB writes it: `2026-10-08` (daily) or `2026-Q3` (quarterly). */
  period: string;
  value: number;
}

/** One CSV line into its fields; a field may be quoted and carry commas (`TITLE_COMPL` does). */
export function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * The observation with the latest `TIME_PERIOD` of a csvdata body (ISO dates and `YYYY-Qn` both sort as text).
 * Null when the header lacks the two columns or no row carries a finite value.
 */
export function parseEcbLastObservation(csv: string): EcbObservation | null {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return null;
  const header = splitCsvLine(lines[0]);
  const periodIndex = header.indexOf('TIME_PERIOD');
  const valueIndex = header.indexOf('OBS_VALUE');
  if (periodIndex < 0 || valueIndex < 0) return null;

  let last: EcbObservation | null = null;
  for (const line of lines.slice(1)) {
    const fields = splitCsvLine(line);
    const period = fields[periodIndex];
    const raw = fields[valueIndex];
    if (!period || raw === undefined || raw.trim() === '') continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    if (!last || period > last.period) last = { period, value };
  }
  return last;
}

export interface EcbSeriesRow {
  period: string;
  value: number;
  /** `OBS_STATUS` (`A` final, `E` estimate); empty when the column is absent or blank. */
  status: string;
}

/** Every observation of a csvdata body with a finite value, in the order of the file. Empty when the header lacks the columns. */
export function parseEcbSeries(csv: string): EcbSeriesRow[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]);
  const periodIndex = header.indexOf('TIME_PERIOD');
  const valueIndex = header.indexOf('OBS_VALUE');
  const statusIndex = header.indexOf('OBS_STATUS');
  if (periodIndex < 0 || valueIndex < 0) return [];
  const rows: EcbSeriesRow[] = [];
  for (const line of lines.slice(1)) {
    const fields = splitCsvLine(line);
    const period = fields[periodIndex];
    const raw = fields[valueIndex];
    if (!period || raw === undefined || raw.trim() === '') continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    rows.push({ period, value, status: statusIndex >= 0 ? (fields[statusIndex] ?? '').trim() : '' });
  }
  return rows;
}

/** One line of a strictly read CSV: a quote only opens a field and only a comma or the end may follow its closing. */
function splitStrictCsvLine(line: string): string[] {
  const fields: string[] = [];
  let i = 0;
  for (;;) {
    let field = '';
    if (line[i] === '"') {
      i++;
      for (;;) {
        if (i >= line.length) throw new Error('ECB CSV: a quote is left open');
        if (line[i] !== '"') field += line[i++];
        else if (line[i + 1] === '"') {
          field += '"';
          i += 2;
        } else break;
      }
      i++;
      if (i < line.length && line[i] !== ',') throw new Error('ECB CSV: text after a closing quote');
    } else {
      while (i < line.length && line[i] !== ',') {
        if (line[i] === '"') throw new Error('ECB CSV: a quote inside a field');
        field += line[i++];
      }
    }
    fields.push(field);
    if (i >= line.length) return fields;
    i++; // the comma
  }
}

/**
 * The rows of ONE series, read so that nothing is dropped in silence (REN18, D-REN86): the parsers above skip a row
 * they cannot read, which for a history of rates would turn a broken answer into holes. Throws on a missing or
 * repeated `KEY`, `TIME_PERIOD` or `OBS_VALUE` column, another series, an open quote or a row of another width.
 * The values are returned as written, empty included: judging them is `acceptDepositAnswer`'s job.
 */
export function parseDepositCsv(csv: string, seriesKey: string): { period: string; value: string }[] {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length < 2) throw new Error('ECB CSV: no rows');
  const header = splitStrictCsvLine(lines[0]);
  const column = (name: string): number => {
    const index = header.indexOf(name);
    if (index < 0 || header.lastIndexOf(name) !== index) throw new Error(`ECB CSV: the header must hold ${name} once`);
    return index;
  };
  const keyIndex = column('KEY');
  const periodIndex = column('TIME_PERIOD');
  const valueIndex = column('OBS_VALUE');

  return lines.slice(1).map((line) => {
    const fields = splitStrictCsvLine(line);
    if (fields.length !== header.length) throw new Error('ECB CSV: a row with another number of columns');
    if (fields[keyIndex] !== seriesKey) throw new Error(`ECB CSV: another series (${fields[keyIndex]})`);
    return { period: fields[periodIndex], value: fields[valueIndex] };
  });
}
