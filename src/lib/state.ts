import type { Rebalance } from '../core/backtest';

export interface Holding {
  symbol: string;
  /** Percent, 0-100. */
  weight: number;
}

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
  covMethod: 'sample' | 'ledoit-wolf';
  maxWeight: number;
}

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
};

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
  return q.toString();
}

export function decodeState(hash: string): AppState {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const s: AppState = { ...DEFAULT_STATE };
  const p = q.get('p');
  if (p) {
    const holdings = p
      .split(',')
      .map((x) => x.split(':'))
      .filter(([sym, w]) => sym && /^[A-Za-z0-9.\-^=]{1,15}$/.test(sym) && Number.isFinite(+w))
      .map(([sym, w]) => ({ symbol: sym.toUpperCase(), weight: +w }));
    if (holdings.length) s.holdings = holdings;
  }
  const num = (k: string) => (q.get(k) != null && Number.isFinite(+q.get(k)!) ? +q.get(k)! : null);
  s.benchmark = q.get('b')?.toUpperCase() || s.benchmark;
  const r = q.get('r');
  if (r === 'none' || r === 'monthly' || r === 'quarterly' || r === 'annual') s.rebalance = r;
  s.startYear = num('from');
  s.endYear = num('to');
  s.initial = num('i') ?? s.initial;
  s.monthly = num('m') ?? s.monthly;
  s.riskFree = num('rf') ?? s.riskFree;
  s.costBps = num('tc') ?? s.costBps;
  s.covMethod = q.get('cov') === 'sample' ? 'sample' : 'ledoit-wolf';
  s.maxWeight = num('cap') ?? 100;
  return s;
}
