/**
 * Read holdings from brokerage exports and turn them into portfolio weights.
 *
 * Supported: Fidelity and Schwab positions downloads, Vanguard's OfxDownload.csv,
 * Interactive Brokers activity statements and Flex queries, Robinhood activity
 * reports, and any CSV with a ticker column and a value, quantity or weight column.
 * Everything runs in the browser; the file never leaves the device.
 */
import { detectDelimiter, parseAmount, parseCsv } from './csv';
import { majorCurrency } from './fx';

export type BrokerFormat = 'fidelity' | 'schwab' | 'vanguard' | 'ibkr' | 'robinhood' | 'generic';

/** How each format is named in a sentence, article included. */
export const FORMAT_LABELS: Record<BrokerFormat, string> = {
  fidelity: 'a Fidelity positions file',
  schwab: 'a Schwab positions file',
  vanguard: 'a Vanguard download',
  ibkr: 'an Interactive Brokers statement',
  robinhood: 'a Robinhood activity report',
  generic: 'a CSV with a ticker column',
};

export interface ImportedPosition {
  /** Ticker as Riskope and Yahoo Finance write it. */
  symbol: string;
  /** Ticker exactly as the file wrote it. */
  raw: string;
  description: string;
  quantity: number | null;
  price: number | null;
  /** Market value in `currency`. */
  value: number | null;
  /** Percent, when the file gives target weights instead of amounts. */
  weight: number | null;
  /** Currency of `price` and `value`, as an ISO code or a minor unit such as GBp. */
  currency: string;
  /** A plain sentence about anything the importer changed or guessed. */
  note?: string;
}

export type SkipReason = 'cash' | 'option' | 'bond' | 'short' | 'closed' | 'no-amount' | 'pending' | 'other';

export interface SkippedRow {
  label: string;
  reason: SkipReason;
  /** Market value in `currency`, when the file gives one. */
  value: number | null;
  currency: string;
}

export interface ParsedPositions {
  format: BrokerFormat;
  positions: ImportedPosition[];
  skipped: SkippedRow[];
  /** Plain sentences for the preview. */
  notes: string[];
}

export const SKIP_TEXT: Record<SkipReason, string> = {
  cash: 'Cash or money market fund',
  option: 'Option contract',
  bond: 'Bond, CD or other security without a ticker',
  short: 'Short position or negative value',
  closed: 'Sold or transferred out, no shares left',
  'no-amount': 'No quantity, value or weight',
  pending: 'Pending activity',
  other: 'Not a stock or fund',
};

/* ------------------------------------------------------------------ columns */

const norm = (h: string) => h.toLowerCase().replace(/\s+/g, ' ').trim();

type Role = 'symbol' | 'description' | 'quantity' | 'price' | 'value' | 'weight' | 'currency' | 'secType' | 'account' | 'exchange';
const ROLE_PATTERNS: Record<Role, RegExp> = {
  symbol: /^(symbol|ticker|ticker symbol|security symbol|symbol\/cusip|instrument|stock|code)$/,
  description: /^(description|investment name|security name|security description|name|security|company|holding)$/,
  quantity: /^(quantity|qty|qty \(quantity\)|shares|share quantity|units|position|no\. of shares|number of shares)$/,
  price: /^(last price|price|share price|close price|closeprice|markprice|mark price|last|current price|closing price|price \(.*\))$/,
  value: /^(current value|market value|mkt val|mkt val \(market value\)|total value|value|positionvalue|position value|market value \(.*\)|marketvalue|balance)$/,
  weight: /^(weight|weight %|weight \(%\)|allocation|allocation %|% of account|% of acct|% of acct \(% of account\)|percent of account|portfolio %|% of portfolio|percent|pct|target|target %|target weight)$/,
  currency: /^(currency|ccy|currencyprimary|currency primary|trade currency)$/,
  secType: /^(security type|asset category|asset class|assetclass|asset type|investment type)$/,
  account: /^(account number|account|account name|clientaccountid|account id)$/,
  exchange: /^(listingexchange|listing exchange|listing exch|exchange)$/,
};

type Columns = Partial<Record<Role, number>>;

function mapColumns(header: string[]): Columns {
  const cols: Columns = {};
  header.forEach((h, i) => {
    const n = norm(h);
    for (const role of Object.keys(ROLE_PATTERNS) as Role[]) {
      if (cols[role] === undefined && ROLE_PATTERNS[role].test(n)) cols[role] = i;
    }
  });
  return cols;
}

const isPositionsHeader = (c: Columns) => c.symbol !== undefined && (c.quantity !== undefined || c.value !== undefined || c.weight !== undefined);
const isOtherHeader = (row: string[]) => row.some((h) => /^(trade date|transaction type|settlement date|activity date)$/.test(norm(h)));

function detectFormat(header: string[], firstLine: string): BrokerFormat {
  const h = new Set(header.map(norm));
  if (h.has('account name') && h.has('current value') && h.has('last price')) return 'fidelity';
  if (/^"?positions for/i.test(firstLine) || h.has('mkt val (market value)') || h.has('qty (quantity)') || (h.has('market value') && h.has('security type'))) return 'schwab';
  if (h.has('investment name') && h.has('share price') && h.has('total value')) return 'vanguard';
  if (h.has('markprice') || h.has('positionvalue') || h.has('currencyprimary') || h.has('clientaccountid')) return 'ibkr';
  return 'generic';
}

/* ------------------------------------------------------------- classifying */

const CASH_SYMBOLS = new Set(['FCASH', 'CORE', 'CASH', 'USD', 'MMDA', 'SWEEP']);

function isCash(sym: string, desc: string, secType: string) {
  if (CASH_SYMBOLS.has(sym) || /^[A-Z]{3}XX$/.test(sym)) return true;
  if (/^cash( &| and)? cash investments$/i.test(sym) || /^cash$/i.test(sym)) return true;
  if (/money market|cash and money market|^cash$|sweep|core position|held in money market|fdic.insured deposit/i.test(`${desc} | ${secType}`)) return true;
  return false;
}

const isOption = (raw: string, desc: string, secType: string) =>
  /^-/.test(raw) || /\d{6}[CP]\d/.test(raw.replace(/\s/g, '')) || /\b\d{2}\/\d{2}\/\d{4}\b.*\b[CP]\b/.test(raw) || /option/i.test(secType) || /\b(call|put)\b.*\$\d/i.test(desc);

/** CUSIPs (bonds, CDs, Treasuries) are nine characters with digits in them. */
const isCusip = (raw: string) => /^[0-9]{3}[0-9A-Z]{5}[0-9]$/.test(raw) && /\d/.test(raw.slice(3, 8));

/** Yahoo exchange suffix for a currency, used when a foreign listing comes without one. */
const SUFFIX_FOR_CURRENCY: Record<string, string> = {
  GBP: 'L', GBp: 'L', EUR: 'DE', CHF: 'SW', JPY: 'T', CAD: 'TO', AUD: 'AX', HKD: 'HK', SEK: 'ST', DKK: 'CO', NOK: 'OL', SGD: 'SI', NZD: 'NZ',
};

/** Yahoo suffix for an Interactive Brokers listing exchange. */
const IBKR_EXCHANGE_SUFFIX: Record<string, string> = {
  IBIS: 'DE', IBIS2: 'DE', FWB: 'F', FWB2: 'F', GETTEX: 'DE', SWB: 'SG', LSE: 'L', LSEETF: 'L', SBF: 'PA', AEB: 'AS', ENEXT: 'BR', 'ENEXT.BE': 'BR',
  BVME: 'MI', 'BVME.ETF': 'MI', BM: 'MC', EBS: 'SW', VIRTX: 'SW', TSEJ: 'T', SEHK: 'HK', TSE: 'TO', VENTURE: 'V', ASX: 'AX', SFB: 'ST', KFB: 'CO',
  CPH: 'CO', OSE: 'OL', HEX: 'HE', SGX: 'SI', NZE: 'NZ', WSE: 'WA', VSE: 'VI', BVL: 'LS',
};
const US_EXCHANGES = /^(NASDAQ|NYSE|ARCA|AMEX|BATS|NYSEARCA|IEX|PINK|ISLAND|NMS|NYSE ARCA|CBOE)$/i;

/**
 * Write a ticker the way Yahoo does: "BRK.B", "BRK/B" and "BRK B" become BRK-B,
 * footnote marks are dropped, and a foreign listing gets its exchange suffix.
 */
export function normalizeTicker(raw: string, currency = 'USD', exchange?: string): { symbol: string; note?: string } {
  const s = raw.trim().toUpperCase().replace(/\*+$/, '').trim();
  if (exchange && !US_EXCHANGES.test(exchange) && !s.includes('.')) {
    const suf = IBKR_EXCHANGE_SUFFIX[exchange.toUpperCase()];
    if (suf) return { symbol: `${s.replace(/\s+/g, '-')}.${suf}` };
  }
  const iso = majorCurrency(currency).code;
  if (iso === 'USD') {
    const cls = /^([A-Z]{1,5})[./ ]([A-Z])$/.exec(s);
    return { symbol: cls ? `${cls[1]}-${cls[2]}` : s.replace(/\s+/g, '-') };
  }
  const plain = s.replace(/\s+/g, '-');
  if (plain.includes('.') || /-[A-Z]{3}$/.test(plain)) return { symbol: plain };
  const suf = SUFFIX_FOR_CURRENCY[currency] ?? SUFFIX_FOR_CURRENCY[iso];
  if (!suf) return { symbol: plain };
  return {
    symbol: `${plain}.${suf}`,
    note: `The file gives no exchange for ${raw.trim()}, so Riskope guessed the main ${iso} listing (.${suf}). Change the ticker if it trades elsewhere.`,
  };
}

/* ---------------------------------------------------------------- collecting */

class Collector {
  positions = new Map<string, ImportedPosition>();
  skipped: SkippedRow[] = [];
  merged = new Set<string>();

  skip(label: string, reason: SkipReason, value: number | null, currency: string) {
    this.skipped.push({ label, reason, value: Number.isFinite(value) ? value : null, currency });
  }

  add(p: ImportedPosition) {
    const prev = this.positions.get(p.symbol);
    if (!prev) {
      this.positions.set(p.symbol, p);
      return;
    }
    this.merged.add(p.symbol);
    const sum = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : a + b);
    prev.quantity = sum(prev.quantity, p.quantity);
    prev.value = sum(prev.value, p.value);
    prev.weight = sum(prev.weight, p.weight);
    prev.price ??= p.price;
  }

  result(format: BrokerFormat, notes: string[]): ParsedPositions {
    if (this.merged.size) {
      const merged = [...this.merged];
      const shown = merged.length > 12 ? `${merged.slice(0, 10).join(', ')} and ${(merged.length - 10).toLocaleString('en-US')} more tickers` : merged.join(', ');
      notes.push(`${shown} appeared in more than one account or row, so the amounts were added together.`);
    }
    const positions = [...this.positions.values()];
    if (!positions.length) {
      const why = this.skipped.length
        ? ` Every row was left out: ${[...new Set(this.skipped.map((s) => SKIP_TEXT[s.reason].toLowerCase()))].join(', ')}.`
        : '';
      throw new Error(`No stock, fund or crypto positions were found in this file.${why}`);
    }
    return { format, positions, skipped: this.skipped, notes };
  }
}

const num = (v: string | undefined, dc: boolean) => {
  const x = parseAmount(v, dc);
  return Number.isFinite(x) ? x : null;
};

/** Shared handling of one position row once its cells are known. */
function takeRow(
  out: Collector,
  cells: { raw: string; desc: string; secType: string; qty: number | null; price: number | null; value: number | null; weight: number | null; currency: string; exchange?: string },
) {
  const { raw, desc, secType, currency } = cells;
  const label = raw || desc;
  const amount = cells.value ?? (cells.qty != null && cells.price != null ? cells.qty * cells.price : null);
  if (/^pending activity$/i.test(raw) || /^pending activity$/i.test(desc)) return out.skip('Pending activity', 'pending', amount, currency);
  if (/^(account total|total|totals|grand total|subtotal)$/i.test(raw) || (!raw && /^(account total|total|totals)$/i.test(desc))) return;
  const sym = raw.toUpperCase().replace(/\*+$/, '');
  if (isCash(sym, desc, secType)) return out.skip(label || 'Cash', 'cash', amount, currency);
  if (!raw) {
    if (desc && (amount != null || cells.qty != null)) out.skip(desc, 'bond', amount, currency);
    return;
  }
  if (isOption(raw, desc, secType) || /^(opt|fop)$/i.test(secType)) return out.skip(label, 'option', amount, currency);
  if (isCusip(sym) || /bond|fixed income|certificate|treasur/i.test(secType) || /^(bond|bill|cd)$/i.test(secType)) return out.skip(label, 'bond', amount, currency);
  if (/futures|forex|warrant/i.test(secType) || /^(fut|cash|war|cfd)$/i.test(secType)) return out.skip(label, 'other', amount, currency);
  if ((cells.value != null && cells.value < 0) || (cells.qty != null && cells.qty < 0)) return out.skip(label, 'short', amount, currency);
  if (cells.value == null && cells.qty == null && cells.weight == null) return out.skip(label, 'no-amount', null, currency);
  if (cells.qty === 0 && !cells.value) return out.skip(label, 'closed', 0, currency);
  const t = normalizeTicker(raw, currency, cells.exchange);
  if (!/^[A-Z0-9^][A-Z0-9.\-=]{0,14}$/.test(t.symbol)) return out.skip(label, 'other', amount, currency);
  out.add({
    symbol: t.symbol,
    raw,
    description: desc,
    quantity: cells.qty,
    price: cells.price,
    value: cells.value,
    weight: cells.weight,
    currency,
    note: t.note ?? (t.symbol !== sym ? `Written as ${raw.trim()} in the file.` : undefined),
  });
}

/* ------------------------------------------------------------------ formats */

function parseTabular(rows: string[][], decimalComma: boolean, firstLine: string): ParsedPositions {
  const out = new Collector();
  let cols: Columns | null = null;
  let header: string[] | null = null;
  let format: BrokerFormat = 'generic';
  let sections = 0;
  for (const row of rows) {
    if (!row.some((c) => c)) continue;
    const c = mapColumns(row);
    if (isPositionsHeader(c) && !isOtherHeader(row)) {
      if (!header) format = detectFormat(row, firstLine);
      header = row;
      cols = c;
      sections++;
      continue;
    }
    if (isOtherHeader(row)) {
      cols = null; // a transactions table follows (Vanguard puts one below the positions)
      continue;
    }
    if (!cols) continue;
    const cell = (r?: number) => (r === undefined ? '' : (row[r] ?? '').trim());
    // Disclaimer lines and account titles fill only the first cell or two.
    if (row.filter((x) => x).length < 2) continue;
    const cur = cell(cols.currency);
    const currency = !cur ? 'USD' : cur === 'GBX' || cur === 'GBp' ? 'GBp' : /^[A-Za-z]{3}$/.test(cur) ? cur.toUpperCase() : 'USD';
    takeRow(out, {
      raw: cell(cols.symbol),
      desc: cell(cols.description),
      secType: cell(cols.secType),
      qty: num(cell(cols.quantity), decimalComma),
      price: num(cell(cols.price), decimalComma),
      value: num(cell(cols.value), decimalComma),
      weight: cols.value === undefined && cols.quantity === undefined ? num(cell(cols.weight), decimalComma) : null,
      currency,
      exchange: cell(cols.exchange) || undefined,
    });
  }
  if (!header) {
    throw new Error(
      'Could not find a header row with a ticker column. The file should have a row that names a Symbol or Ticker column and a Quantity, Value or Weight column, as brokerage position downloads do.',
    );
  }
  const notes: string[] = [];
  if (sections > 1) notes.push(`The file holds ${sections} position tables, usually one per account. They were combined.`);
  return out.result(format, notes);
}

/** Interactive Brokers activity statement: every line starts with its section name. */
function parseIbkrStatement(rows: string[][]): ParsedPositions {
  const out = new Collector();
  const headers = new Map<string, string[]>();
  const listing = new Map<string, string>();
  const names = new Map<string, string>();
  const data: { header: string[]; row: string[] }[] = [];
  for (const row of rows) {
    const [section, kind] = row;
    if (kind === 'Header') headers.set(section, row);
    else if (kind === 'Data') {
      const h = headers.get(section);
      if (!h) continue;
      if (section === 'Financial Instrument Information') {
        const si = h.indexOf('Symbol');
        const ei = h.indexOf('Listing Exch');
        const di = h.indexOf('Description');
        if (si >= 0) {
          for (const s of row[si].split(/,\s*/)) {
            if (ei >= 0) listing.set(s, row[ei]);
            if (di >= 0) names.set(s, row[di]);
          }
        }
      } else if (section === 'Open Positions') data.push({ header: h, row });
    }
  }
  if (!data.length) throw new Error('This Interactive Brokers statement has no Open Positions section. Run the Activity Statement with Open Positions included, or a Flex query of your positions.');
  const hasSummary = data.some(({ header, row }) => row[header.indexOf('DataDiscriminator')] === 'Summary');
  for (const { header, row } of data) {
    const at = (name: string) => {
      const i = header.indexOf(name);
      return i < 0 ? '' : (row[i] ?? '').trim();
    };
    const disc = at('DataDiscriminator');
    if (hasSummary && disc && disc !== 'Summary') continue;
    const category = at('Asset Category');
    const raw = at('Symbol');
    takeRow(out, {
      raw,
      desc: at('Description') || names.get(raw) || '',
      secType: /stocks|etf|fund/i.test(category) ? '' : category,
      qty: num(at('Quantity'), false),
      price: num(at('Close Price'), false),
      value: num(at('Value'), false),
      weight: null,
      currency: at('Currency') || 'USD',
      exchange: listing.get(raw),
    });
  }
  return out.result('ibkr', []);
}

/** Robinhood's activity report lists trades, so holdings are the sum of buys and sells. */
function parseRobinhood(rows: string[][], headerIndex: number): ParsedPositions {
  const header = rows[headerIndex].map(norm);
  const at = (row: string[], name: string) => (row[header.indexOf(name)] ?? '').trim();
  const net = new Map<string, { qty: number; desc: string }>();
  const ignored = new Map<string, number>();
  const PLUS = new Set(['BUY', 'REC', 'ACATI', 'SPL', 'SXCH', 'MRGS', 'SCXL']);
  const MINUS = new Set(['SELL', 'ACATO', 'SOFF', 'BCXL']);
  let trades = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const sym = at(row, 'instrument').toUpperCase();
    const code = at(row, 'trans code').toUpperCase();
    const qtyText = at(row, 'quantity').replace(/S$/i, '');
    const qty = parseAmount(qtyText);
    if (!sym || !Number.isFinite(qty) || qty === 0) continue;
    const sign = PLUS.has(code) ? 1 : MINUS.has(code) ? -1 : 0;
    if (!sign) {
      ignored.set(code || '(blank)', (ignored.get(code || '(blank)') ?? 0) + 1);
      continue;
    }
    trades++;
    const e = net.get(sym) ?? { qty: 0, desc: at(row, 'description').split('\n')[0] };
    e.qty += sign * Math.abs(qty);
    net.set(sym, e);
  }
  if (!trades) throw new Error('This Robinhood report has no buys or sells with a quantity, so there are no holdings to add up. Pick a longer date range when you create the report.');
  const out = new Collector();
  for (const [sym, e] of net) {
    const q = Math.round(e.qty * 1e6) / 1e6;
    if (q <= 0) {
      out.skip(sym, 'closed', null, 'USD');
      continue;
    }
    takeRow(out, { raw: sym, desc: e.desc, secType: '', qty: q, price: null, value: null, weight: null, currency: 'USD' });
  }
  const notes = [
    "Robinhood's report lists trades rather than holdings, so Riskope added up the buys and sells for each ticker and values the shares at the latest close. Shares bought before the report's start date are missing, so pick a range that covers your whole history and check the share counts.",
  ];
  if (ignored.size) {
    notes.push(`Rows with these codes have a quantity but were not counted: ${[...ignored].map(([c, n]) => `${c} (${n})`).join(', ')}.`);
  }
  return out.result('robinhood', notes);
}

/** Largest file the importer reads. Positions files are a few kilobytes. */
export const MAX_POSITIONS_BYTES = 5 * 1024 * 1024;
/** Most rows the importer reads. A positions file has one row per holding; an activity export can be longer. */
export const MAX_POSITIONS_ROWS = 20000;

/** Parse a positions export. Throws an Error with a plain sentence when the file cannot be used. */
export function parsePositions(text: string): ParsedPositions {
  if (!text.trim()) throw new Error('The file is empty.');
  if (/\u0000/.test(text.slice(0, 2000)) || /^PK\u0003\u0004/.test(text) || /^%PDF/.test(text)) {
    throw new Error('This is not a CSV text file. Export your positions as CSV (not PDF or Excel) and choose that file.');
  }
  const delim = detectDelimiter(text);
  const rows = parseCsv(text, delim);
  const filled = rows.filter((r) => r.some((c) => c !== '')).length;
  if (filled > MAX_POSITIONS_ROWS) {
    throw new Error(
      `This file has ${filled.toLocaleString('en-US')} rows. A positions export has one row per holding, usually a few dozen, so Riskope reads files of up to ${MAX_POSITIONS_ROWS.toLocaleString('en-US')} rows. If this is a transaction history, export your current positions instead.`,
    );
  }
  // A quotation mark that opens a cell and never closes pulls the following lines into that cell.
  // Robinhood puts one line break inside some cells; more than that means lines were swallowed.
  const swallowed = rows.reduce((m, r) => Math.max(m, ...r.map((c) => (c.match(/\n/g) ?? []).length)), 0);
  const swallowNote =
    swallowed >= 3
      ? `An unmatched quotation mark in the file put ${swallowed} lines into a single cell, so those lines were not read as positions. Check that every holding you expect is listed, or fix the quotation mark in the file and import it again.`
      : null;
  let res: ParsedPositions;
  try {
    res = parseByFormat(text, rows, delim);
  } catch (e) {
    throw swallowNote ? new Error(`${(e as Error).message} ${swallowNote}`) : e;
  }
  if (swallowNote) res.notes.push(swallowNote);
  return res;
}

function parseByFormat(text: string, rows: string[][], delim: string): ParsedPositions {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0];
  if (rows.some((r) => r[1] === 'Header' && r[0] === 'Open Positions') || (rows[0]?.[0] === 'Statement' && rows[0]?.[1] === 'Header')) {
    return parseIbkrStatement(rows);
  }
  const rh = rows.findIndex((r, i) => i < 30 && r.map(norm).includes('trans code') && r.map(norm).includes('instrument'));
  if (rh >= 0) return parseRobinhood(rows, rh);
  const decimalComma =
    delim !== ',' && rows.some((r) => r.some((c) => /^-?\d{1,3}(\.\d{3})*,\d+$|^-?\d+,\d+$/.test(c.replace(/[\s$€£¥]/g, ''))));
  return parseTabular(rows, decimalComma, firstLine);
}

/* ------------------------------------------------------------------- weights */

export interface WeightInputs {
  /** Latest close and its quote currency, for rows that only give a quantity. */
  lastPrice?: (symbol: string) => { price: number; currency: string } | undefined;
  /** Dollars per unit of a currency (minor units included), or null when unknown. */
  usdPer: (currency: string) => number | null;
}

export interface WeightedPosition extends ImportedPosition {
  /** Market value in US dollars, used only to compare positions. */
  usd: number | null;
  /** Percent of the imported portfolio, 0 when the row cannot be valued. */
  pct: number;
  /** How the value was found. */
  basis: 'value' | 'quantity and price' | 'latest close' | 'weight' | null;
  /** Why the row cannot be valued, if it cannot. */
  problem?: string;
}

/**
 * Turn positions into percentage weights. Market values are used when the file has
 * them, otherwise quantity times price, otherwise quantity times the latest close.
 * Values in other currencies are compared in US dollars at the latest rate.
 */
export function computeWeights(positions: ImportedPosition[], inputs: WeightInputs): WeightedPosition[] {
  const weightsOnly = positions.every((p) => p.weight != null && p.value == null && p.quantity == null);
  if (weightsOnly) {
    const total = positions.reduce((s, p) => s + Math.max(0, p.weight ?? 0), 0);
    return positions.map((p) => ({ ...p, usd: null, basis: 'weight', pct: total > 0 ? (Math.max(0, p.weight ?? 0) / total) * 100 : 0 }));
  }
  const rows: WeightedPosition[] = positions.map((p) => {
    let value = p.value;
    let currency = p.currency;
    let basis: WeightedPosition['basis'] = value != null ? 'value' : null;
    if (value == null && p.quantity != null && p.price != null) {
      value = p.quantity * p.price;
      basis = 'quantity and price';
    }
    if (value == null && p.quantity != null) {
      const last = inputs.lastPrice?.(p.symbol);
      if (last) {
        value = p.quantity * last.price;
        currency = last.currency;
        basis = 'latest close';
      }
    }
    if (value == null) return { ...p, usd: null, pct: 0, basis: null, problem: p.quantity != null ? 'No price found for this ticker' : 'No value or quantity' };
    const rate = inputs.usdPer(currency);
    if (rate == null) return { ...p, usd: null, pct: 0, basis, problem: `No exchange rate for ${majorCurrency(currency).code}` };
    return { ...p, usd: value * rate, pct: 0, basis };
  });
  const total = rows.reduce((s, r) => s + (r.usd != null && r.usd > 0 ? r.usd : 0), 0);
  for (const r of rows) r.pct = total > 0 && r.usd != null && r.usd > 0 ? (r.usd / total) * 100 : 0;
  return rows;
}

/** Positions that need a price lookup before they can be weighted. */
export const needsPrice = (p: ImportedPosition) => p.value == null && p.price == null && p.quantity != null && p.weight == null;
