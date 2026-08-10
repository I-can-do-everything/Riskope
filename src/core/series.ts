/** Price-series utilities: date math, alignment and returns. */

export interface PriceSeries {
  symbol: string;
  name: string;
  /** Days since 1970-01-01 UTC, strictly increasing. */
  d: number[];
  /** Adjusted close. */
  c: number[];
}

export interface AlignedPrices {
  symbols: string[];
  days: number[];
  /** prices[t][i] */
  prices: number[][];
}

export const dayToDate = (day: number) => new Date(day * 86400000);
export const dayToISO = (day: number) => dayToDate(day).toISOString().slice(0, 10);
export const isoToDay = (iso: string) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400000);
export const dayYear = (day: number) => dayToDate(day).getUTCFullYear();
export const dayMonth = (day: number) => dayToDate(day).getUTCMonth();

/**
 * Align several series on their common trading days within [from, to].
 * Uses the intersection of dates so every asset has a real price each day.
 */
export function alignSeries(series: PriceSeries[], from = -Infinity, to = Infinity): AlignedPrices {
  if (!series.length) return { symbols: [], days: [], prices: [] };
  const maps = series.map((s) => {
    const m = new Map<number, number>();
    for (let i = 0; i < s.d.length; i++) m.set(s.d[i], s.c[i]);
    return m;
  });
  // iterate over the shortest series' dates
  let base = 0;
  for (let i = 1; i < series.length; i++) if (series[i].d.length < series[base].d.length) base = i;
  const days: number[] = [];
  const prices: number[][] = [];
  for (const day of series[base].d) {
    if (day < from || day > to) continue;
    const row: number[] = [];
    let ok = true;
    for (const m of maps) {
      const v = m.get(day);
      if (v === undefined) {
        ok = false;
        break;
      }
      row.push(v);
    }
    if (ok) {
      days.push(day);
      prices.push(row);
    }
  }
  return { symbols: series.map((s) => s.symbol), days, prices };
}

/** Simple returns per column: rows t=1..T-1. */
export function simpleReturns(prices: number[][]): number[][] {
  const out: number[][] = [];
  for (let t = 1; t < prices.length; t++) out.push(prices[t].map((p, i) => p / prices[t - 1][i] - 1));
  return out;
}

export function returnsOf(values: number[]): number[] {
  const r: number[] = [];
  for (let t = 1; t < values.length; t++) r.push(values[t] / values[t - 1] - 1);
  return r;
}

/** Parse a user-uploaded CSV with a date column and a close/price column. */
export function parsePriceCsv(text: string, symbol: string): PriceSeries {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 3) throw new Error('CSV needs a header and at least 2 rows');
  const delim = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const header = lines[0].split(delim).map((h) => h.trim().toLowerCase().replace(/"/g, ''));
  const di = header.findIndex((h) => h.includes('date') || h === 'time' || h === 'timestamp');
  let ci = header.findIndex((h) => h.includes('adj'));
  if (ci < 0) ci = header.findIndex((h) => h === 'close' || h.includes('close') || h.includes('price') || h === 'value');
  if (di < 0 || ci < 0) throw new Error('Could not find Date and Close/Price columns');
  const rows: [number, number][] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(delim).map((c) => c.trim().replace(/"/g, ''));
    const t = Date.parse(cells[di].length === 10 ? cells[di] + 'T00:00:00Z' : cells[di]);
    const v = parseFloat(cells[ci].replace(/[$,]/g, ''));
    if (!Number.isFinite(t) || !Number.isFinite(v) || v <= 0) continue;
    rows.push([Math.floor(t / 86400000), v]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  const d: number[] = [];
  const c: number[] = [];
  for (const [day, v] of rows) {
    if (d.length && d[d.length - 1] === day) continue;
    d.push(day);
    c.push(v);
  }
  if (d.length < 2) throw new Error('No valid rows found');
  return { symbol: symbol.toUpperCase(), name: `${symbol.toUpperCase()} (uploaded)`, d, c };
}
