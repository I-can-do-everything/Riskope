/** Price-series utilities: date math, alignment and returns. */

export interface PriceSeries {
  symbol: string;
  name: string;
  /** Days since 1970-01-01 UTC, strictly increasing. */
  d: number[];
  /** Adjusted close. */
  c: number[];
  /** Quote currency (USD when absent). London listings use GBp, pence. */
  currency?: string;
  /** Yahoo instrument type when known (EQUITY, ETF, INDEX, CRYPTOCURRENCY, CURRENCY, MUTUALFUND). */
  type?: string;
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

/** Split one CSV line, honouring double quotes ("1,234.50" stays one cell). */
function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === delim && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const utcDay = (y: number, m: number, d: number): number | null => {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  // reject 31/02 and similar rollovers
  if (back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return Math.floor(t / 86400000);
};
const fullYear = (y: string) => (y.length === 2 ? (+y < 70 ? 2000 + +y : 1900 + +y) : +y);

type DateOrder = 'mdy' | 'dmy';
const ISO_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/;
const NUMERIC_RE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[T ].*)?$/;

/** Parse one date cell to a UTC day number, or null. */
function parseDay(cell: string, order: DateOrder): number | null {
  let m = ISO_RE.exec(cell);
  if (m) return utcDay(+m[1], +m[2], +m[3]);
  m = NUMERIC_RE.exec(cell);
  if (m) return order === 'mdy' ? utcDay(fullYear(m[3]), +m[1], +m[2]) : utcDay(fullYear(m[3]), +m[2], +m[1]);
  if (/^\d{9,13}$/.test(cell)) {
    // Unix time in seconds or milliseconds
    const t = +cell * (cell.length > 11 ? 1 : 1000);
    return Math.floor(t / 86400000);
  }
  // Written-out dates such as "Jan 31, 2024" or "31 Jan 2024": read the calendar date, never the local clock.
  if (/[A-Za-z]{3}/.test(cell)) {
    const t = Date.parse(cell);
    if (!Number.isFinite(t)) return null;
    const dt = new Date(t);
    return utcDay(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }
  return null;
}

/**
 * Work out whether 03/04/2024 means March 4 or 3 April. A part above 12 settles it;
 * otherwise pick the order that keeps the rows in date order, and fall back to the
 * convention that matches the number format (decimal comma suggests day first).
 */
function detectDateOrder(cells: string[], decimalComma: boolean): DateOrder {
  let first12 = false;
  let second12 = false;
  for (const c of cells) {
    const m = NUMERIC_RE.exec(c);
    if (!m) continue;
    if (+m[1] > 12) first12 = true;
    if (+m[2] > 12) second12 = true;
  }
  if (first12 && !second12) return 'dmy';
  if (second12 && !first12) return 'mdy';
  const monotonic = (o: DateOrder) => {
    const days = cells.map((c) => parseDay(c, o)).filter((d): d is number => d != null);
    let up = true;
    let down = true;
    for (let i = 1; i < days.length; i++) {
      if (days[i] < days[i - 1]) up = false;
      if (days[i] > days[i - 1]) down = false;
    }
    return days.length > 1 && (up || down);
  };
  const mdy = monotonic('mdy');
  const dmy = monotonic('dmy');
  if (mdy !== dmy) return mdy ? 'mdy' : 'dmy';
  return decimalComma ? 'dmy' : 'mdy';
}

/** Parse a price cell. With a decimal comma, "1.234,56" and "99,5" are read the European way. */
function parsePrice(cell: string, decimalComma: boolean): number {
  let v = cell.replace(/[\s$€£¥]/g, '');
  if (decimalComma) v = v.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  else v = v.replace(/,/g, '');
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v) ? parseFloat(v) : NaN;
}

/** Largest daily move above which an upload is flagged for a second look. */
export const SUSPICIOUS_MOVE = 0.5;

/**
 * Point out uploads that are probably misread (a wrong decimal mark or date order
 * shows up as huge one-day jumps). Returns a sentence for the user, or null.
 */
export function checkPriceSeries(s: PriceSeries): string | null {
  for (let i = 1; i < s.c.length; i++) {
    const r = s.c[i] / s.c[i - 1] - 1;
    if (Math.abs(r) > SUSPICIOUS_MOVE) {
      const from = dayToISO(s.d[i - 1]);
      const to = dayToISO(s.d[i]);
      return `The price moves ${r > 0 ? 'up' : 'down'} ${Math.round(Math.abs(r) * 100)}% between ${from} and ${to} (${s.c[i - 1]} to ${s.c[i]}). If that is not real, check the file's decimal mark and date format.`;
    }
  }
  return null;
}

/** Parse a user-uploaded CSV with a date column and a close/price column. */
export function parsePriceCsv(text: string, symbol: string): PriceSeries {
  const lines = text
    .replace(/^﻿/, '')
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (lines.length < 2) throw new Error('The file needs at least two rows of prices, ideally under a header row such as "Date,Close".');
  const count = (re: RegExp) => lines[0].match(re)?.length ?? 0;
  const delim = count(/\t/g) > Math.max(count(/;/g), count(/,/g)) ? '\t' : count(/;/g) > count(/,/g) ? ';' : ',';
  const header = splitCsvLine(lines[0], delim).map((h) => h.toLowerCase());
  let di = header.findIndex((h) => h.includes('date') || h === 'time' || h === 'timestamp' || h === 'day');
  let ci = header.findIndex((h) => h.includes('adj'));
  if (ci < 0) ci = header.findIndex((h) => h === 'close' || h.includes('close') || h.includes('price') || h === 'value' || h === 'nav');
  let body = lines.slice(1);
  // A file without a header row: first column dates, last column prices.
  if (di < 0 && ci < 0 && header.length >= 2 && parseDay(header[0], 'mdy') != null) {
    di = 0;
    ci = header.length - 1;
    body = lines;
  }
  if (di < 0 || ci < 0) throw new Error('Could not find the columns. The first row should name a Date column and a Close, Adj Close or Price column.');

  const rows = body.map((l) => splitCsvLine(l, delim)).filter((cells) => cells.length > Math.max(di, ci) && cells[di] && cells[ci]);
  // ';' and tab files from European spreadsheets use a decimal comma.
  const decimalComma = delim !== ',' && rows.some((r) => /^\d{1,3}(\.\d{3})*,\d+$|^\d+,\d+$/.test(r[ci].replace(/[\s$€£¥]/g, '')));
  const order = detectDateOrder(
    rows.map((r) => r[di]),
    decimalComma,
  );

  let datesOk = 0;
  const parsed: [number, number][] = [];
  for (const cells of rows) {
    const day = parseDay(cells[di], order);
    if (day == null) continue;
    datesOk++;
    const v = parsePrice(cells[ci], decimalComma);
    if (!Number.isFinite(v) || v <= 0) continue;
    parsed.push([day, v]);
  }
  if (!datesOk) throw new Error("Couldn't read any dates. Use YYYY-MM-DD, for example 2024-01-31, or MM/DD/YYYY.");
  parsed.sort((a, b) => a[0] - b[0]);
  const d: number[] = [];
  const c: number[] = [];
  for (const [day, v] of parsed) {
    if (d.length && d[d.length - 1] === day) continue;
    d.push(day);
    c.push(v);
  }
  if (d.length < 2) throw new Error("Couldn't read at least two positive prices from the price column.");
  return { symbol: symbol.toUpperCase(), name: `${symbol.toUpperCase()} (uploaded)`, d, c };
}
