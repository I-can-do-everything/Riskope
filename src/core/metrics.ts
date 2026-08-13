import { correlation, covariance, mean, quantile, std, variance } from './stats';
import { dayMonth, dayYear } from './series';

export const TRADING_DAYS = 252;

export interface Metrics {
  totalReturn: number;
  cagr: number;
  volatility: number;
  sharpe: number;
  sortino: number;
  maxDrawdown: number;
  maxDrawdownDays: number;
  calmar: number;
  var95: number;
  cvar95: number;
  bestYear: number;
  worstYear: number;
  positiveMonths: number;
  skew: number;
  kurtosis: number;
  beta?: number;
  correlation?: number;
  alpha?: number;
  trackingError?: number;
  informationRatio?: number;
  upCapture?: number;
  downCapture?: number;
}

/** Wealth index from returns, starting at 1. */
export function wealth(returns: number[]): number[] {
  const w = [1];
  for (const r of returns) w.push(w[w.length - 1] * (1 + r));
  return w;
}

/** Drawdown series (<= 0) from a wealth/price index. */
export function drawdowns(index: number[]): number[] {
  let peak = -Infinity;
  return index.map((v) => {
    peak = Math.max(peak, v);
    return v / peak - 1;
  });
}

/** Longest stretch (in calendar days) spent below a prior peak. */
export function longestDrawdownDays(index: number[], days: number[]): number {
  let peak = -Infinity;
  let peakDay = days[0];
  let longest = 0;
  for (let i = 0; i < index.length; i++) {
    if (index[i] >= peak) {
      peak = index[i];
      peakDay = days[i];
    } else longest = Math.max(longest, days[i] - peakDay);
  }
  return longest;
}

export function calendarReturns(index: number[], days: number[], by: 'year' | 'month') {
  const out: { key: number; label: string; ret: number }[] = [];
  let startVal = index[0];
  let curKey = by === 'year' ? dayYear(days[0]) : dayYear(days[0]) * 12 + dayMonth(days[0]);
  for (let i = 1; i < index.length; i++) {
    const k = by === 'year' ? dayYear(days[i]) : dayYear(days[i]) * 12 + dayMonth(days[i]);
    if (k !== curKey) {
      out.push({ key: curKey, label: labelFor(curKey, by), ret: index[i - 1] / startVal - 1 });
      startVal = index[i - 1];
      curKey = k;
    }
  }
  out.push({ key: curKey, label: labelFor(curKey, by), ret: index[index.length - 1] / startVal - 1 });
  return out;
}

function labelFor(key: number, by: 'year' | 'month') {
  if (by === 'year') return String(key);
  const y = Math.floor(key / 12);
  return `${y}-${String((key % 12) + 1).padStart(2, '0')}`;
}

export function computeMetrics(
  returns: number[],
  days: number[],
  opts: { riskFree?: number; benchmark?: number[] } = {},
): Metrics {
  const rf = opts.riskFree ?? 0;
  const rfDaily = Math.pow(1 + rf, 1 / TRADING_DAYS) - 1;
  const idx = wealth(returns);
  const totalReturn = idx[idx.length - 1] - 1;
  const years = Math.max((days[days.length - 1] - days[0]) / 365.25, 1 / 365.25);
  const cagr = Math.pow(1 + totalReturn, 1 / years) - 1;
  const volatility = std(returns) * Math.sqrt(TRADING_DAYS);
  const excess = returns.map((r) => r - rfDaily);
  const sharpe = volatility > 0 ? (mean(excess) * TRADING_DAYS) / volatility : 0;
  const downside = Math.sqrt(mean(excess.map((r) => Math.min(0, r) ** 2))) * Math.sqrt(TRADING_DAYS);
  const sortino = downside > 0 ? (mean(excess) * TRADING_DAYS) / downside : 0;
  const dd = drawdowns(idx);
  const maxDrawdown = Math.min(...dd);
  const var95 = -quantile(returns, 0.05);
  const tail = returns.filter((r) => r <= -var95);
  const cvar95 = tail.length ? -mean(tail) : var95;
  const yearly = calendarReturns(idx, days, 'year');
  const monthly = calendarReturns(idx, days, 'month');
  const m = mean(returns);
  const s = std(returns, 0);
  const n = returns.length;
  const skew = returns.reduce((a, r) => a + ((r - m) / s) ** 3, 0) / n;
  const kurtosis = returns.reduce((a, r) => a + ((r - m) / s) ** 4, 0) / n - 3;

  const metrics: Metrics = {
    totalReturn,
    cagr,
    volatility,
    sharpe,
    sortino,
    maxDrawdown,
    maxDrawdownDays: longestDrawdownDays(idx, days),
    calmar: maxDrawdown < 0 ? cagr / -maxDrawdown : 0,
    var95,
    cvar95,
    bestYear: Math.max(...yearly.map((y) => y.ret)),
    worstYear: Math.min(...yearly.map((y) => y.ret)),
    positiveMonths: monthly.filter((x) => x.ret > 0).length / monthly.length,
    skew,
    kurtosis,
  };

  const b = opts.benchmark;
  if (b && b.length === returns.length) {
    const beta = covariance(returns, b) / variance(b);
    const active = returns.map((r, i) => r - b[i]);
    const te = std(active) * Math.sqrt(TRADING_DAYS);
    const bAnn = mean(b) * TRADING_DAYS;
    const pAnn = mean(returns) * TRADING_DAYS;
    metrics.beta = beta;
    metrics.correlation = correlation(returns, b);
    metrics.alpha = pAnn - (rf + beta * (bAnn - rf));
    metrics.trackingError = te;
    metrics.informationRatio = te > 0 ? (mean(active) * TRADING_DAYS) / te : 0;
    const up = b.map((x, i) => [returns[i], x]).filter(([, x]) => x > 0);
    const down = b.map((x, i) => [returns[i], x]).filter(([, x]) => x < 0);
    const geo = (arr: number[]) => Math.pow(arr.reduce((a, r) => a * (1 + r), 1), 1 / Math.max(arr.length, 1)) - 1;
    metrics.upCapture = geo(up.map((u) => u[0])) / geo(up.map((u) => u[1]));
    metrics.downCapture = geo(down.map((u) => u[0])) / geo(down.map((u) => u[1]));
  }
  return metrics;
}

/** Rolling annualized return over a window of `years`, sampled each bar. */
export function rollingCagr(index: number[], days: number[], years: number): (number | null)[] {
  const out: (number | null)[] = new Array(index.length).fill(null);
  const span = years * 365.25;
  let k = -1;
  for (let i = 0; i < index.length; i++) {
    while (k + 1 < i && days[i] - days[k + 1] >= span) k++;
    if (k >= 0) out[i] = Math.pow(index[i] / index[k], 365.25 / (days[i] - days[k])) - 1;
  }
  return out;
}
