/**
 * The sources of a tax year that the page may SHOW as a link (DF1, doc/buste-paga/README.md § 17.4). A source is «url — note»;
 * the app's own conventions («Convenzione dell’app, non una norma: quadratura Q7») are not a source of law and have no URL, so
 * they stay in the file for the tests and never reach the screen: a sentence used as an `href` points nowhere.
 */
export interface SourceLink {
  path: string;
  url: string;
  note?: string;
}

export function linkableSources(sources: Readonly<Record<string, string>>): SourceLink[] {
  return Object.entries(sources).flatMap(([path, source]) => {
    const [url, note] = source.split(' — ');
    return url.startsWith('https://') ? [{ path, url, note }] : [];
  });
}
