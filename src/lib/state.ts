import type { Rebalance } from '../core/backtest';
import { BASE_CURRENCIES, type BaseCurrency } from '../core/fx';

export interface Holding {
  symbol: string;
  /** Percent, 0-100. */
  weight: number;
}

export type Tab = 'overview' | 'live' | 'optimize' | 'regimes' | 'montecarlo' | 'correlation' | 'reliability';
export const TAB_KEYS: Tab[] = ['overview', 'live', 'optimize', 'regimes', 'montecarlo', 'correlation', 'reliability'];

export interface McSettings {
  years: number;
  sims: number;
  /** Percent per year. */
  inflation: number;
  goal: number;
  /** null = use the sidebar's starting amount. */
  start: number | null;
  /** null = use the sidebar's monthly addition. Negative values model withdrawals. */
  monthly: number | null;
  /**
   * 'calibrated' tempers the past average return and starts from today's volatility, the
   * setting that scored best out of sample (EVALUATION.md); 'history' resamples the past as is.
   */
  model: 'calibrated' | 'history';
}

export interface RegimeSettings {
  k: 2 | 3;
  window: 10 | 21 | 63;
  source: 'benchmark' | 'portfolio';
}

/** Analysis inputs plus the view settings that make a link reopen exactly what was on screen. */
export interface AppState {
  holdings: Holding[];
  benchmark: string;
  startYear: number | null;
  endYear: number | null;
  rebalance: Rebalance;
  initial: number;
  monthly: number;
  riskFree: number;
  costBps: number;
  covMethod: 'sample' | 'ledoit-wolf' | 'ewma';
  maxWeight: number;
  tab: Tab;
  mc: McSettings;
  regimes: RegimeSettings;
  /** Holdings that came from an uploaded CSV. Their prices are not in the link. */
  uploads: string[];
  /** Currency every price is converted into before the analysis. */
  base: BaseCurrency;
}

/** One ticker: starts with a letter, digit or ^, then letters, digits, dots, dashes or =. */
export const TICKER_RE = /^[A-Z0-9^][A-Z0-9.\-=]{0,14}$/;
/** More holdings than this make the optimizers slow and the tables unreadable. */
export const MAX_HOLDINGS = 50;
export const SIM_COUNTS = [500, 1000, 2000, 5000] as const;

/** Limits shared by the inputs and the link decoder, so a link cannot do what the form cannot. */
export const LIMITS = {
  weight: [0, 100],
  initial: [1, 1e12],
  monthly: [0, 1e9],
  riskFree: [-10, 50],
  costBps: [0, 1000],
  maxWeight: [1, 100],
  year: [1900, new Date().getFullYear()],
  mcYears: [1, 60],
  mcInflation: [-5, 20],
  mcGoal: [0, 1e12],
  mcStart: [0, 1e12],
  mcMonthly: [-1e9, 1e9],
} as const satisfies Record<string, readonly [number, number]>;

export const clampTo = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));

export const PRESETS: { name: string; description: string; holdings: Holding[] }[] = [
  { name: 'Classic 60/40', description: 'Stocks for growth, bonds for ballast.', holdings: [{ symbol: 'VTI', weight: 60 }, { symbol: 'BND', weight: 40 }] },
  {
    name: 'Three-Fund (Bogleheads)',
    description: 'Total US + total international + total bond.',
    holdings: [{ symbol: 'VTI', weight: 50 }, { symbol: 'VXUS', weight: 30 }, { symbol: 'BND', weight: 20 }],
  },
  {
    name: 'All Weather',
    description: 'Ray Dalio-style balanced risk across economic seasons.',
    holdings: [
      { symbol: 'VTI', weight: 30 },
      { symbol: 'TLT', weight: 40 },
      { symbol: 'IEF', weight: 15 },
      { symbol: 'GLD', weight: 7.5 },
      { symbol: 'DBC', weight: 7.5 },
    ],
  },
  {
    name: 'Golden Butterfly',
    description: 'Equal fifths: large cap, small value, long bonds, short bonds, gold.',
    holdings: [
      { symbol: 'VTI', weight: 20 },
      { symbol: 'VBR', weight: 20 },
      { symbol: 'TLT', weight: 20 },
      { symbol: 'SHY', weight: 20 },
      { symbol: 'GLD', weight: 20 },
    ],
  },
  {
    name: 'Permanent Portfolio',
    description: 'Harry Browne: stocks, long bonds, cash, gold.',
    holdings: [{ symbol: 'VTI', weight: 25 }, { symbol: 'TLT', weight: 25 }, { symbol: 'SHY', weight: 25 }, { symbol: 'GLD', weight: 25 }],
  },
  {
    name: 'Magnificent Tech',
    description: 'Concentrated mega-cap tech basket.',
    holdings: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META'].map((s) => ({ symbol: s, weight: 100 / 6 })),
  },
  {
    name: 'Dividend + Quality',
    description: 'Dividend growers with a minimum-volatility sleeve.',
    holdings: [{ symbol: 'SCHD', weight: 40 }, { symbol: 'VIG', weight: 30 }, { symbol: 'USMV', weight: 30 }],
  },
  {
    name: 'Sector Rotation Universe',
    description: 'All 8 sector SPDRs equal-weighted. Try the optimizers on this.',
    holdings: ['XLK', 'XLF', 'XLE', 'XLV', 'XLP', 'XLU', 'XLY', 'XLI'].map((s) => ({ symbol: s, weight: 12.5 })),
  },
];

export const DEFAULT_STATE: AppState = {
  holdings: PRESETS[2].holdings,
  benchmark: 'SPY',
  startYear: null,
  endYear: null,
  rebalance: 'quarterly',
  initial: 10000,
  monthly: 0,
  riskFree: 2,
  costBps: 0,
  covMethod: 'ledoit-wolf',
  maxWeight: 100,
  tab: 'overview',
  mc: { years: 20, sims: 2000, inflation: 2.5, goal: 250_000, start: null, monthly: null, model: 'calibrated' },
  regimes: { k: 3, window: 21, source: 'benchmark' },
  uploads: [],
  base: 'USD',
};

/** Name of the preset these holdings match exactly, if any. */
export function matchPreset(holdings: Holding[]): (typeof PRESETS)[number] | undefined {
  return PRESETS.find(
    (p) => p.holdings.length === holdings.length && p.holdings.every((h, i) => holdings[i]?.symbol === h.symbol && Math.abs(holdings[i].weight - h.weight) < 0.01),
  );
}

/** Compact, shareable URL hash: #p=VTI:60,BND:40&b=SPY&r=quarterly... */
export function encodeState(s: AppState): string {
  const q = new URLSearchParams();
  q.set('p', s.holdings.map((h) => `${h.symbol}:${+h.weight.toFixed(2)}`).join(','));
  q.set('b', s.benchmark);
  q.set('r', s.rebalance);
  if (s.startYear) q.set('from', String(s.startYear));
  if (s.endYear) q.set('to', String(s.endYear));
  if (s.initial !== DEFAULT_STATE.initial) q.set('i', String(s.initial));
  if (s.monthly) q.set('m', String(s.monthly));
  if (s.riskFree !== DEFAULT_STATE.riskFree) q.set('rf', String(s.riskFree));
  if (s.costBps) q.set('tc', String(s.costBps));
  if (s.covMethod !== DEFAULT_STATE.covMethod) q.set('cov', s.covMethod);
  if (s.maxWeight !== 100) q.set('cap', String(s.maxWeight));
  const uploads = s.uploads.filter((u) => s.holdings.some((h) => h.symbol === u));
  if (uploads.length) q.set('u', uploads.join(','));
  if (s.tab !== 'overview') q.set('tab', s.tab);
  if (s.base !== 'USD') q.set('ccy', s.base);
  const mc = s.mc;
  const d = DEFAULT_STATE.mc;
  if (mc.years !== d.years) q.set('y', String(mc.years));
  if (mc.sims !== d.sims) q.set('sims', String(mc.sims));
  if (mc.inflation !== d.inflation) q.set('infl', String(mc.inflation));
  if (mc.goal !== d.goal) q.set('g', String(mc.goal));
  if (mc.start != null) q.set('ms', String(mc.start));
  if (mc.monthly != null) q.set('mm', String(mc.monthly));
  if (mc.model !== d.model) q.set('mcm', mc.model);
  const rg = s.regimes;
  if (rg.k !== DEFAULT_STATE.regimes.k) q.set('k', String(rg.k));
  if (rg.window !== DEFAULT_STATE.regimes.window) q.set('win', String(rg.window));
  if (rg.source !== DEFAULT_STATE.regimes.source) q.set('sig', rg.source);
  return q.toString();
}

export interface Decoded {
  state: AppState;
  /** Plain sentences describing anything in the link that was dropped or adjusted. */
  notes: string[];
}

/**
 * Read a shared link. Everything is checked against the same limits the inputs use:
 * duplicate tickers are merged, at most MAX_HOLDINGS are kept, and numbers outside
 * their range are clamped. Each change is reported in `notes` so the app can say so.
 */
export function decodeStateWithNotes(hash: string): Decoded {
  const q = new URLSearchParams(hash.replace(/^[#?]/, ''));
  const s: AppState = { ...DEFAULT_STATE, mc: { ...DEFAULT_STATE.mc }, regimes: { ...DEFAULT_STATE.regimes } };
  const notes: string[] = [];
  const adjusted: string[] = [];

  const p = q.get('p');
  if (p != null) {
    const merged = new Map<string, number>();
    const dropped: string[] = [];
    const dupes = new Set<string>();
    for (const part of p.split(',')) {
      if (!part.trim()) continue;
      const [rawSym, rawW, ...extra] = part.split(':');
      const sym = (rawSym ?? '').trim().toUpperCase();
      const w = rawW == null || rawW.trim() === '' ? NaN : +rawW;
      if (!TICKER_RE.test(sym) || !Number.isFinite(w) || extra.length) {
        dropped.push(part.slice(0, 24));
        continue;
      }
      const cw = clampTo(w, LIMITS.weight);
      if (cw !== w) adjusted.push(`the weight of ${sym}`);
      if (merged.has(sym)) dupes.add(sym);
      merged.set(sym, clampTo((merged.get(sym) ?? 0) + cw, LIMITS.weight));
    }
    let holdings = [...merged].map(([symbol, weight]) => ({ symbol, weight }));
    if (dupes.size) notes.push(`The link listed ${[...dupes].join(', ')} more than once, so the weights were added together.`);
    if (dropped.length) notes.push(`${dropped.length === 1 ? 'One entry was' : `${dropped.length} entries were`} not a valid ticker and weight and ${dropped.length === 1 ? 'was' : 'were'} left out (${dropped.slice(0, 3).map((x) => `"${x}"`).join(', ')}${dropped.length > 3 ? ', …' : ''}).`);
    if (holdings.length > MAX_HOLDINGS) {
      notes.push(`The link had ${holdings.length} holdings. Riskope keeps the first ${MAX_HOLDINGS}, which is as many as the optimizers handle well.`);
      holdings = holdings.slice(0, MAX_HOLDINGS);
    }
    if (holdings.length) s.holdings = holdings;
  }

  const b = q.get('b');
  if (b != null) {
    const sym = b.trim().toUpperCase();
    if (TICKER_RE.test(sym)) s.benchmark = sym;
    else notes.push(`The benchmark in the link is not a valid ticker, so SPY is used instead.`);
  }
  const r = q.get('r');
  if (r === 'none' || r === 'monthly' || r === 'quarterly' || r === 'annual') s.rebalance = r;

  /** A finite number clamped to its range, or the fallback when absent or unreadable. */
  const num = (k: string, range: readonly [number, number], fallback: number, label: string): number => {
    const raw = q.get(k);
    if (raw == null || raw.trim() === '') return fallback;
    const v = +raw;
    if (!Number.isFinite(v)) {
      adjusted.push(label);
      return fallback;
    }
    const c = clampTo(v, range);
    if (c !== v) adjusted.push(label);
    return c;
  };
  const year = (k: string, label: string) => (q.get(k) ? Math.round(num(k, LIMITS.year, 0, label)) || null : null);
  s.startYear = year('from', 'the start year');
  s.endYear = year('to', 'the end year');
  if (s.startYear && s.endYear && s.startYear > s.endYear) {
    [s.startYear, s.endYear] = [s.endYear, s.startYear];
    adjusted.push('the order of the start and end years');
  }
  s.initial = num('i', LIMITS.initial, s.initial, 'the starting amount');
  s.monthly = num('m', LIMITS.monthly, s.monthly, 'the monthly addition');
  s.riskFree = num('rf', LIMITS.riskFree, s.riskFree, 'the risk-free rate');
  s.costBps = num('tc', LIMITS.costBps, s.costBps, 'the trading cost');
  const cov = q.get('cov');
  s.covMethod = cov === 'sample' || cov === 'ewma' ? cov : 'ledoit-wolf';
  s.maxWeight = num('cap', LIMITS.maxWeight, 100, 'the max weight');

  const ccy = q.get('ccy');
  if (ccy != null) {
    const c = ccy.trim().toUpperCase();
    if ((BASE_CURRENCIES as readonly string[]).includes(c)) s.base = c as BaseCurrency;
    else notes.push(`The link asked for ${ccy.slice(0, 8)} as the base currency, which Riskope does not offer, so US dollars are used.`);
  }

  const tab = q.get('tab');
  if (tab && (TAB_KEYS as string[]).includes(tab)) s.tab = tab as Tab;
  s.uploads = (q.get('u') ?? '')
    .split(',')
    .map((x) => x.trim().toUpperCase())
    .filter((x) => TICKER_RE.test(x) && s.holdings.some((h) => h.symbol === x));

  const mc = s.mc;
  mc.years = Math.round(num('y', LIMITS.mcYears, mc.years, 'the simulation length'));
  const sims = num('sims', [500, 5000], mc.sims, 'the number of simulations');
  mc.sims = SIM_COUNTS.reduce((best, c) => (Math.abs(c - sims) < Math.abs(best - sims) ? c : best), SIM_COUNTS[0] as number);
  mc.inflation = num('infl', LIMITS.mcInflation, mc.inflation, 'the inflation rate');
  mc.goal = num('g', LIMITS.mcGoal, mc.goal, 'the goal');
  mc.start = q.get('ms') != null ? num('ms', LIMITS.mcStart, s.initial, 'the simulation starting amount') : null;
  mc.monthly = q.get('mm') != null ? num('mm', LIMITS.mcMonthly, s.monthly, 'the simulation monthly amount') : null;
  mc.model = q.get('mcm') === 'history' ? 'history' : 'calibrated';

  const k = q.get('k');
  if (k === '2' || k === '3') s.regimes.k = +k as 2 | 3;
  const win = q.get('win');
  if (win === '10' || win === '21' || win === '63') s.regimes.window = +win as 10 | 21 | 63;
  if (q.get('sig') === 'portfolio') s.regimes.source = 'portfolio';

  if (adjusted.length) notes.push(`Some values in the link were outside the range the app allows and were adjusted: ${[...new Set(adjusted)].join(', ')}.`);
  return { state: s, notes };
}

export function decodeState(hash: string): AppState {
  return decodeStateWithNotes(hash).state;
}
