import { alignSeries, dayToISO, isoToDay, PriceSeries, simpleReturns, type AlignedPrices } from '../core/series';
import { normalize, runBacktest, type BacktestResult } from '../core/backtest';
import { computeMetrics, type Metrics } from '../core/metrics';
import { corrFromCov, covMatrix, ledoitWolf, type Mat } from '../core/stats';
import { efficientFrontier, inverseVolatility, maxSharpe, minVariance, portfolioReturn, portfolioVol, riskContributions, riskParity, type FrontierPoint } from '../core/optimize';
import { hrp, type DendroNode } from '../core/hrp';
import { recentCovariance } from '../core/covariance';
import type { AppState } from './state';
import { convertSeries, majorCurrency } from '../core/fx';
import { describeCoverage, type Coverage, type SeriesInfo } from '../core/coverage';

/** Where each series came from and what currency it is in, plus the exchange rates to convert it. */
export interface AnalysisExtras {
  info?: Record<string, Omit<SeriesInfo, 'fx'>>;
  /** Dollars per unit, keyed by ISO code: { EUR: EURUSD=X series, ... }. */
  fx?: Record<string, PriceSeries>;
}

export interface StrategyResult {
  key: string;
  name: string;
  description: string;
  weights: number[];
  exAnte: { ret: number; vol: number; sharpe: number };
  metrics: Metrics;
  index: number[];
}

export interface Analysis {
  symbols: string[];
  aligned: AlignedPrices;
  /** Asset that limits the start date. */
  limitingSymbol: string;
  weights: number[];
  portfolio: BacktestResult;
  metrics: Metrics;
  benchmark: { symbol: string; index: number[]; returns: number[]; metrics: Metrics };
  assetReturns: number[][];
  mu: number[];
  cov: Mat;
  corr: Mat;
  shrinkage: number | null;
  riskContrib: number[];
  assetStats: { symbol: string; ret: number; vol: number; sharpe: number; maxDD: number }[];
  frontier: FrontierPoint[];
  strategies: StrategyResult[];
  hrpTree: DendroNode;
  hrpOrder: number[];
  /** Max weight the optimizers actually used (raised to 1/n when the setting was impossible). */
  maxWeightUsed: number;
  /** True when the user's max weight could not be met and was raised to 1/n. */
  maxWeightRaised: boolean;
  /** Currency all prices and amounts are in. */
  base: string;
  /** What the price data covers and what had to be left out. */
  coverage: Coverage;
}

export function analyze(seriesBySymbol: Record<string, PriceSeries>, state: AppState, extras: AnalysisExtras = {}): Analysis {
  const holdings = state.holdings.filter((h) => seriesBySymbol[h.symbol]);
  const symbols = holdings.map((h) => h.symbol);
  const benchSym = state.benchmark;
  const benchIncluded = symbols.includes(benchSym);
  const all = benchIncluded ? symbols : [...symbols, benchSym];
  const base = state.base ?? 'USD';
  // Convert every series into the base currency first, so returns include currency moves.
  const info: Record<string, SeriesInfo> = {};
  const series = all.map((sym) => {
    const raw = seriesBySymbol[sym];
    const meta = extras.info?.[sym] ?? { source: 'bundled' as const, currency: raw.currency ?? 'USD', type: raw.type };
    const cur = meta.currency || 'USD';
    info[sym] = { ...meta, currency: cur };
    if (majorCurrency(cur).code === base && majorCurrency(cur).per === 1) return raw;
    const conv = convertSeries(raw, cur, base, extras.fx ?? {});
    if (majorCurrency(cur).code !== base) info[sym].fx = { to: base, rateStarts: conv.rateStarts, dropped: conv.dropped, rateGaps: conv.rateGaps, rateSpikes: conv.rateSpikes };
    if (conv.series.d.length < 2) throw new Error(`${sym} has no prices on days with a ${majorCurrency(cur).code} to ${base} exchange rate, so it cannot be shown in ${base}.`);
    return conv.series;
  });
  const from = state.startYear ? isoToDay(`${state.startYear}-01-01`) : -Infinity;
  const to = state.endYear ? isoToDay(`${state.endYear}-12-31`) : Infinity;
  const alignedAll = alignSeries(series, from, to);
  if (state.startYear && state.endYear && state.startYear > state.endYear) {
    throw new Error(`The start year (${state.startYear}) is after the end year (${state.endYear}). Pick an end year that comes later.`);
  }
  if (alignedAll.days.length < 60) {
    // Say which holding is responsible, rather than only that the overlap is short.
    const span = series.map((s) => ({ s: s.symbol, a: s.d.find((d) => d >= from), b: [...s.d].reverse().find((d) => d <= to) }));
    const late = span.reduce((m, x) => ((x.a ?? Infinity) > (m.a ?? Infinity) ? x : m));
    const early = span.reduce((m, x) => ((x.b ?? -Infinity) < (m.b ?? -Infinity) ? x : m));
    const detail =
      late.a == null
        ? `${late.s} has no prices in the chosen years.`
        : early.b != null && late.a != null && early.b < late.a
          ? `${early.s} stops on ${dayToISO(early.b)}, before ${late.s} starts on ${dayToISO(late.a)}, so they never trade at the same time.`
          : `${late.s} starts on ${dayToISO(late.a)}${early.b != null && early.s !== late.s ? ` and ${early.s} stops on ${dayToISO(early.b)}` : ''}.`;
    throw new Error(`These holdings share less than about three months of price history in the chosen years. ${detail} Widen the date range, or remove that holding.`);
  }
  let limiting = series[0];
  for (const s of series) if (s.d[0] > limiting.d[0]) limiting = s;

  const benchCol = all.indexOf(benchSym);
  const aligned: AlignedPrices = {
    symbols,
    days: alignedAll.days,
    prices: alignedAll.prices.map((row) => row.slice(0, symbols.length)),
  };
  const weights = normalize(holdings.map((h) => h.weight));
  const btOpts = {
    rebalance: state.rebalance,
    initial: state.initial,
    monthlyContribution: state.monthly,
    costBps: state.costBps,
  };
  const portfolio = runBacktest({ aligned, weights, ...btOpts });
  const benchPrices = alignedAll.prices.map((r) => r[benchCol]);
  const benchReturns = benchPrices.slice(1).map((p, i) => p / benchPrices[i] - 1);
  const benchIndex = benchPrices.map((p) => p / benchPrices[0]);
  const rf = state.riskFree / 100;
  const metrics = computeMetrics(portfolio.returns, aligned.days, { riskFree: rf, benchmark: benchReturns });
  const benchMetrics = computeMetrics(benchReturns, aligned.days, { riskFree: rf, benchmark: benchReturns });

  const assetReturns = simpleReturns(aligned.prices);
  const n = symbols.length;
  const mu = new Array(n).fill(0);
  for (const r of assetReturns) for (let i = 0; i < n; i++) mu[i] += (r[i] * 252) / assetReturns.length;
  let cov: Mat;
  let shrinkage: number | null = null;
  if (state.covMethod === 'ledoit-wolf' && n > 1) {
    const lw = ledoitWolf(assetReturns);
    cov = lw.cov.map((r) => r.map((v) => v * 252));
    shrinkage = lw.shrinkage;
  } else if (state.covMethod === 'ewma' && n > 1) {
    cov = recentCovariance(assetReturns).map((r) => r.map((v) => v * 252));
  } else {
    cov = covMatrix(assetReturns).map((r) => r.map((v) => v * 252));
  }
  const corr = corrFromCov(covMatrix(assetReturns));

  const assetStats = symbols.map((s, i) => {
    const col = assetReturns.map((r) => r[i]);
    const m = computeMetrics(col, aligned.days, { riskFree: rf });
    return { symbol: s, ret: m.cagr, vol: m.volatility, sharpe: m.sharpe, maxDD: m.maxDrawdown };
  });

  // With n holdings no cap below 1/n can add up to 100%; the optimizers then use 1/n, and the UI says so.
  const maxWeightUsed = Math.max(state.maxWeight / 100, 1 / n);
  const maxWeightRaised = state.maxWeight / 100 < 1 / n - 1e-9;
  const constraints = { maxWeight: maxWeightUsed };
  const frontier = n > 1 ? efficientFrontier(mu, cov, rf, constraints, 40) : [];
  const h = n > 1 ? hrp(cov) : { weights: [1], order: [0], tree: { id: 0, height: 0, members: [0] } as DendroNode };

  const defs: { key: string; name: string; description: string; w: () => number[] }[] = [
    { key: 'current', name: 'Your portfolio', description: 'The weights you entered.', w: () => weights },
    { key: 'equal', name: 'Equal weight', description: 'Every holding gets the same share. Simple, and a hard baseline to beat.', w: () => weights.map(() => 1 / n) },
    { key: 'invvol', name: 'Inverse volatility', description: 'Steadier assets get more money. Ignores how assets move together.', w: () => inverseVolatility(cov) },
    { key: 'minvar', name: 'Minimum variance', description: 'The lowest-volatility mix the frontier allows.', w: () => (n > 1 ? minVariance(cov, constraints) : [1]) },
    { key: 'maxsharpe', name: 'Max Sharpe', description: 'The best return per unit of risk on paper. Very sensitive to return estimates.', w: () => (n > 1 ? maxSharpe(mu, cov, rf, constraints).weights : [1]) },
    { key: 'riskparity', name: 'Risk parity', description: 'Each holding contributes the same share of risk.', w: () => (n > 1 ? riskParity(cov) : [1]) },
    {
      key: 'hrp',
      name: 'Hierarchical Risk Parity',
      description: 'Groups similar assets by correlation, then splits risk down the tree. Its results on new data stayed close to its backtests.',
      w: () => h.weights,
    },
  ];

  const strategies: StrategyResult[] = defs.map((d) => {
    const w = d.w();
    const bt = d.key === 'current' ? portfolio : runBacktest({ aligned, weights: w, ...btOpts });
    const ret = portfolioReturn(w, mu);
    const vol = portfolioVol(w, cov);
    return {
      key: d.key,
      name: d.name,
      description: d.description,
      weights: w,
      exAnte: { ret, vol, sharpe: vol > 0 ? (ret - rf) / vol : 0 },
      metrics: d.key === 'current' ? metrics : computeMetrics(bt.returns, aligned.days, { riskFree: rf, benchmark: benchReturns }),
      index: bt.index,
    };
  });

  return {
    symbols,
    aligned,
    limitingSymbol: limiting.symbol,
    weights,
    portfolio,
    metrics,
    benchmark: { symbol: benchSym, index: benchIndex, returns: benchReturns, metrics: benchMetrics },
    assetReturns,
    mu,
    cov,
    corr,
    shrinkage,
    riskContrib: riskContributions(weights, cov),
    assetStats,
    frontier,
    strategies,
    hrpTree: h.tree,
    hrpOrder: h.order,
    maxWeightUsed,
    maxWeightRaised,
    base,
    coverage: describeCoverage(series, info, from, to, alignedAll.days.length),
  };
}

/**
 * What the UI receives from the worker: the analysis without the per-day matrices
 * (aligned prices, asset returns, daily portfolio weights) that no view reads.
 * Dropping them makes the hand-off from the worker several times cheaper.
 */
export type AnalysisView = Omit<Analysis, 'assetReturns' | 'aligned' | 'portfolio'> & {
  aligned: Omit<AlignedPrices, 'prices'>;
  portfolio: Omit<BacktestResult, 'weights'>;
};

export function toView(a: Analysis): AnalysisView {
  const { assetReturns: _r, aligned, portfolio, ...rest } = a;
  const { weights: _w, ...port } = portfolio;
  return { ...rest, aligned: { symbols: aligned.symbols, days: aligned.days }, portfolio: port };
}

export const rangeLabel = (a: AnalysisView) => `${dayToISO(a.aligned.days[0])} → ${dayToISO(a.aligned.days[a.aligned.days.length - 1])}`;
