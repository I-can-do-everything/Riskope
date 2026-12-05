/**
 * Monte Carlo projection using the stationary block bootstrap (Politis & Romano, 1994).
 * Resampling blocks of real daily returns preserves volatility clustering and
 * fat tails that a normal distribution would miss.
 */
import { quantile, rng } from './stats';

export interface MonteCarloInput {
  returns: number[];
  years: number;
  sims: number;
  initial: number;
  monthlyContribution: number;
  /** Mean block length in trading days. */
  blockLength?: number;
  /** Annual inflation to deflate results to today's money (0 = nominal). */
  inflation?: number;
  target?: number;
  seed?: number;
}

export interface MonteCarloResult {
  /** Month index 0..years*12 */
  months: number[];
  percentiles: Record<'p5' | 'p25' | 'p50' | 'p75' | 'p95', number[]>;
  finals: number[];
  /** Cumulative contributions in today's money (equals nominal when inflation = 0). */
  invested: number[];
  /** Total nominal contributions. */
  investedNominal: number;
  probLoss: number;
  probTarget: number | null;
  /** Share of paths whose balance reached zero before the horizon (only possible with withdrawals). */
  probDepleted: number;
  /** Median month at which the depleted paths ran out, or null when none did. */
  medianDepletionMonth: number | null;
  medianCagr: number;
  worstDrawdownMedian: number;
}

const DAYS_PER_MONTH = 21;

export function monteCarlo(input: MonteCarloInput): MonteCarloResult {
  const { returns, years, sims, initial, monthlyContribution } = input;
  const r = rng(input.seed ?? 42);
  const n = returns.length;
  const L = input.blockLength ?? 21;
  const p = 1 / L;
  const months = Math.round(years * 12);
  const inflM = Math.pow(1 + (input.inflation ?? 0), 1 / 12);
  const paths: number[][] = Array.from({ length: months + 1 }, () => new Array(sims));
  const finals: number[] = new Array(sims);
  const dds: number[] = new Array(sims);
  const depletedAt: number[] = [];

  for (let s = 0; s < sims; s++) {
    let v = initial;
    let peak = v;
    let mdd = 0;
    let idx = Math.floor(r() * n);
    let depleted = false;
    paths[0][s] = Math.max(0, v);
    for (let m = 1; m <= months; m++) {
      for (let d = 0; d < DAYS_PER_MONTH; d++) {
        if (r() < p) idx = Math.floor(r() * n);
        else idx = (idx + 1) % n;
        v *= 1 + returns[idx];
      }
      if (!depleted) {
        v += monthlyContribution;
        // A portfolio cannot go below zero: once withdrawals use it up, it stays empty.
        if (v <= 0) {
          v = 0;
          depleted = true;
          depletedAt.push(m);
        }
      }
      peak = Math.max(peak, v);
      mdd = Math.min(mdd, peak > 0 ? v / peak - 1 : 0);
      paths[m][s] = v / Math.pow(inflM, m);
    }
    finals[s] = paths[months][s];
    dds[s] = mdd;
  }

  const pct = (q: number) => paths.map((row) => quantile(row, q));
  // Contributions expressed in today's money, so they compare like-for-like with the deflated paths.
  const invested: number[] = [initial];
  for (let m = 1; m <= months; m++) invested.push(invested[m - 1] + monthlyContribution / Math.pow(inflM, m));
  const totalInvested = invested[months];
  const median = quantile(finals, 0.5);
  return {
    months: Array.from({ length: months + 1 }, (_, m) => m),
    percentiles: { p5: pct(0.05), p25: pct(0.25), p50: pct(0.5), p75: pct(0.75), p95: pct(0.95) },
    finals,
    invested,
    investedNominal: initial + monthlyContribution * months,
    probLoss: finals.filter((f) => f < totalInvested).length / sims,
    probTarget: input.target ? finals.filter((f) => f >= input.target!).length / sims : null,
    probDepleted: depletedAt.length / sims,
    medianDepletionMonth: depletedAt.length ? quantile(depletedAt, 0.5) : null,
    medianCagr: monthlyContribution === 0 && initial > 0 ? Math.pow(median / initial, 1 / years) - 1 : NaN,
    worstDrawdownMedian: quantile(dds, 0.5),
  };
}
