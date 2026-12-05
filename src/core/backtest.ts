import { AlignedPrices, dayMonth, dayYear } from './series';

export type Rebalance = 'none' | 'monthly' | 'quarterly' | 'annual';

export interface BacktestInput {
  aligned: AlignedPrices;
  /** Target weights, same order as aligned.symbols. Normalized internally. */
  weights: number[];
  rebalance: Rebalance;
  initial: number;
  /** Amount added on the first trading day of each new month. */
  monthlyContribution?: number;
  /** Transaction cost in basis points applied to traded notional. */
  costBps?: number;
}

export interface BacktestResult {
  days: number[];
  /** Account value including contributions. */
  value: number[];
  /** Time-weighted daily returns (contributions removed). Length = days.length - 1. */
  returns: number[];
  /** Growth of $1 using time-weighted returns. */
  index: number[];
  /** Cumulative cash contributed (including initial). */
  invested: number[];
  /** Asset weights on each day (sampled at every bar). */
  weights: number[][];
  rebalances: number;
  turnover: number;
}

function periodKey(day: number, mode: Rebalance): number {
  const y = dayYear(day);
  const m = dayMonth(day);
  switch (mode) {
    case 'monthly':
      return y * 12 + m;
    case 'quarterly':
      return y * 4 + Math.floor(m / 3);
    case 'annual':
      return y;
    default:
      return 0;
  }
}

export function normalize(w: number[]): number[] {
  // Scale by the largest weight first so huge inputs (1e308) cannot overflow the sum to Infinity.
  const pos = w.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const m = Math.max(0, ...pos);
  if (!(m > 0)) return w.map(() => 1 / w.length);
  const scaled = pos.map((x) => x / m);
  const s = scaled.reduce((a, b) => a + b, 0);
  return scaled.map((x) => x / s);
}

export function runBacktest(input: BacktestInput): BacktestResult {
  const { aligned, rebalance, initial } = input;
  const { days, prices } = aligned;
  const target = normalize(input.weights);
  const n = target.length;
  const cost = (input.costBps ?? 0) / 10000;
  const contrib = input.monthlyContribution ?? 0;

  const T = days.length;
  const value: number[] = new Array(T);
  const index: number[] = new Array(T);
  const invested: number[] = new Array(T);
  const weightsOut: number[][] = new Array(T);
  const returns: number[] = [];

  // shares held
  let shares = target.map((w, i) => (w * initial) / prices[0][i]);
  let rebalances = 0;
  let turnover = 0;
  value[0] = initial;
  index[0] = 1;
  invested[0] = initial;
  weightsOut[0] = [...target];
  let lastPeriod = periodKey(days[0], rebalance);
  let lastMonth = dayYear(days[0]) * 12 + dayMonth(days[0]);

  for (let t = 1; t < T; t++) {
    const px = prices[t];
    let v = 0;
    for (let i = 0; i < n; i++) v += shares[i] * px[i];

    let flow = 0;
    const monthKey = dayYear(days[t]) * 12 + dayMonth(days[t]);
    if (contrib !== 0 && monthKey !== lastMonth) {
      flow = contrib;
    }
    lastMonth = monthKey;

    const pk = periodKey(days[t], rebalance);
    const doRebalance = rebalance !== 'none' && pk !== lastPeriod;
    lastPeriod = pk;

    let end = v;
    if (doRebalance) {
      const total = v + flow;
      let traded = 0;
      const newShares = target.map((w, i) => (w * total) / px[i]);
      for (let i = 0; i < n; i++) traded += Math.abs(newShares[i] - shares[i]) * px[i];
      const fee = traded * cost;
      const scale = (total - fee) / total;
      shares = newShares.map((s) => s * scale);
      turnover += traded / Math.max(total, 1e-12) / 2;
      rebalances++;
      end = total - fee;
    } else if (flow !== 0) {
      // invest the contribution at target weights
      for (let i = 0; i < n; i++) shares[i] += (target[i] * flow * (1 - cost)) / px[i];
      end = v + flow * (1 - cost);
    }
    // Time-weighted return for the day: the end value net of trading costs, with the
    // day's cash flow taken out, so costs lower returns but contributions do not raise them.
    const ret = (end - flow) / value[t - 1] - 1;
    returns.push(ret);
    index[t] = index[t - 1] * (1 + ret);
    value[t] = end;
    invested[t] = invested[t - 1] + flow;
    weightsOut[t] = shares.map((s, i) => (s * px[i]) / end);
  }
  const years = Math.max((days[T - 1] - days[0]) / 365.25, 1e-9);
  return { days, value, returns, index, invested, weights: weightsOut, rebalances, turnover: turnover / years };
}
