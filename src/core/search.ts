/**
 * Ticker search over the bundled symbol directory (public/data/symbols.json).
 * The directory is a compact table built by scripts/symbols/build_symbols.py; this
 * module unpacks it and ranks matches for the autocomplete as the user types.
 */

export type SymbolKind = 'Stock' | 'ETF' | 'Index' | 'Crypto';

export interface SymbolEntry {
  /** Yahoo Finance ticker. */
  s: string;
  /** Name. */
  n: string;
  k: SymbolKind;
  /** 0 = most familiar (S&P 500, popular funds) ... 4 = other listings. Breaks ties. */
  r: number;
  /** Index or list the entry belongs to, such as "S&P 500" or "FTSE 100", or ''. */
  g: string;
  /** Quote currency, for example USD, EUR or GBp (London pence). */
  c: string;
}

export interface SymbolDirectory {
  v: number;
  built: string;
  kinds: SymbolKind[];
  groups: string[];
  currencies: string[];
  /** [symbol, name, kind index, rank, group index, currency index (omitted for USD)] */
  rows: [string, string, number, number, number, number?][];
}

export interface SearchIndex {
  entries: SymbolEntry[];
  /** Lower-case words of each name, for word-prefix matches. */
  words: string[][];
  names: string[];
  bySymbol: Map<string, SymbolEntry>;
}

const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean);

export function buildIndex(doc: SymbolDirectory): SearchIndex {
  const entries = doc.rows.map(([s, n, k, r, g, c]) => ({ s, n, k: doc.kinds[k], r, g: doc.groups[g] ?? '', c: doc.currencies[c ?? 0] ?? 'USD' }));
  return {
    entries,
    words: entries.map((e) => wordsOf(e.n)),
    names: entries.map((e) => e.n.toLowerCase()),
    bySymbol: new Map(entries.map((e) => [e.s, e])),
  };
}

/**
 * Best matches for what the user typed: the exact ticker first, then tickers that
 * start with it (SAP finds SAP.DE), then names whose words start with every typed
 * word ("total bond" finds BND), then names containing the text. Familiar entries
 * win ties, so "apple" lists AAPL before obscure namesakes.
 */
export function searchSymbols(index: SearchIndex, query: string, limit = 8): SymbolEntry[] {
  const q = query.trim();
  if (!q) return [];
  const up = q.toUpperCase();
  const qWords = wordsOf(q);
  const lower = q.toLowerCase();
  const scored: { e: SymbolEntry; score: number }[] = [];
  for (let i = 0; i < index.entries.length; i++) {
    const e = index.entries[i];
    let score: number;
    if (e.s === up) score = 0;
    else if (e.s.startsWith(up)) score = /^[.\-]/.test(e.s.slice(up.length)) ? 20 : 100 + (e.s.length - up.length) * 5;
    else if (qWords.length && qWords.every((w) => index.words[i].some((x) => x.startsWith(w)))) score = 200 + (index.words[i][0]?.startsWith(qWords[0]) ? 0 : 40);
    else if (lower.length >= 3 && index.names[i].includes(lower)) score = 300;
    else continue;
    scored.push({ e, score: score + e.r * 12 });
  }
  scored.sort((a, b) => a.score - b.score || a.e.s.length - b.e.s.length || a.e.s.localeCompare(b.e.s));
  return scored.slice(0, limit).map((x) => x.e);
}
