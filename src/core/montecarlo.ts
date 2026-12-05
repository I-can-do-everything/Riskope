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
  /** Re-centre and re-scale the history before resampling (see adjustReturns). Omit to resample it as is. */
  adjust?: ReturnAdjustment;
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
  /** Yearly log drift and volatility scale actually used, when an adjustment was applied. */
  adjustment: { historicalDrift: number; drift: number; scale: number } | null;
}

const DAYS_PER_MONTH = 21;

export function monteCarlo(input: MonteCarloInput): MonteCarloResult {
  const { years, sims, initial, monthlyContribution } = input;
  let returns = input.returns;
  let adjustment: MonteCarloResult['adjustment'] = null;
  if (input.adjust && returns.length > 1) {
    const adj = adjustReturns(returns, input.adjust, Math.round(years * 12) * DAYS_PER_MONTH);
    if (adj.returns !== returns) {
      const hist = returns.reduce((a, x) => a + Math.log1p(Math.max(x, -0.999999)), 0) / returns.length;
      adjustment = { historicalDrift: hist * 252, drift: adj.drift * 252, scale: adj.scale };
      returns = adj.returns;
    }
  }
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
    adjustment,
  };
}

export interface ReturnAdjustment {
  /**
   * How strongly the historical average is trusted, in years of evidence: the drift used is
   * w * historical + (1 - w) * priorDrift with w = years / (years + shrinkYears).
   * 0 keeps the historical average unchanged.
   */
  shrinkYears: number;
  /** Long-run yearly log return the drift is pulled toward (the cash rate when priorSharpe is set). */
  priorDrift: number;
  /**
   * When set, the prior is risk-based instead of one number for every asset:
   * priorDrift + priorSharpe * vol - vol^2 / 2 (yearly, log), so a steadier asset is
   * pulled toward a lower return than a volatile one.
   */
  priorSharpe?: number | null;
  /**
   * Daily persistence of a volatility shock (GARCH-style). When set, the spread of the
   * resampled returns is moved from the long-run level toward today's EWMA volatility,
   * by the share a shock of that persistence would still carry over the horizon.
   * null leaves the volatility unchanged.
   */
  volPersistence: number | null;
}

/** No adjustment: the plain block bootstrap of the historical returns. */
export const NO_ADJUSTMENT: ReturnAdjustment = { shrinkYears: 0, priorDrift: 0, volPersistence: null };

/** Yearly log-return prior for an asset with this daily log-return variance. */
export function priorFor(adj: ReturnAdjustment, dailyVar: number): number {
  if (adj.priorSharpe == null) return adj.priorDrift;
  const vol = Math.sqrt(dailyVar * 252);
  return adj.priorDrift + adj.priorSharpe * vol - (vol * vol) / 2;
}

/** EWMA (RiskMetrics, lambda 0.94) variance of demeaned daily log returns at the last day. */
export function ewmaVariance(logReturns: number[], lambda = 0.94): number {
  const n = logReturns.length;
  if (!n) return 0;
  const m = logReturns.reduce((a, b) => a + b, 0) / n;
  // seed with the first year's variance so the start does not dominate
  const seedN = Math.min(n, 252);
  let v = 0;
  for (let i = 0; i < seedN; i++) v += (logReturns[i] - m) ** 2 / seedN;
  for (let i = 0; i < n; i++) v = lambda * v + (1 - lambda) * (logReturns[i] - m) ** 2;
  return v;
}

/**
 * Re-centre and re-scale daily returns before they are resampled. In log space each
 * return becomes drift + scale * (r - mean), which keeps the shape of the history
 * (fat tails, the order of days inside a block) and changes only its centre and spread.
 */
export function adjustReturns(
  returns: number[],
  adj: ReturnAdjustment,
  horizonDays: number,
): { returns: number[]; drift: number; scale: number } {
  const n = returns.length;
  if (n < 2 || (adj.shrinkYears <= 0 && adj.volPersistence == null)) return { returns, drift: NaN, scale: 1 };
  const l = returns.map((r) => Math.log1p(Math.max(r, -0.999999)));
  const m = l.reduce((a, b) => a + b, 0) / n;
  const years = n / 252;
  const longVar = l.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1);
  const w = adj.shrinkYears > 0 ? years / (years + adj.shrinkYears) : 1;
  const drift = w * m + ((1 - w) * priorFor(adj, longVar)) / 252;
  let scale = 1;
  if (adj.volPersistence != null) {
    const nowVar = ewmaVariance(l);
    const phi = adj.volPersistence;
    const H = Math.max(1, horizonDays);
    const g = phi >= 1 ? 1 : (1 - Math.pow(phi, H)) / (H * (1 - phi));
    const target = Math.max(longVar + (nowVar - longVar) * g, 1e-12);
    scale = longVar > 0 ? Math.sqrt(target / longVar) : 1;
  }
  return { returns: l.map((v) => Math.expm1(drift + scale * (v - m))), drift, scale };
}

/**
 * The adjustment the app applies by default. Chosen by `npm run eval` on forecasts whose
 * one-year outcome ended before 2014 and checked on forecasts made from 2014 on; see
 * EVALUATION.md. A unit test keeps it equal to the setting the evaluation selected.
 *
 * In words: the average return comes almost entirely from a risk-based prior
 * (2% plus 0.4 times volatility, less half the variance), because an asset's own past
 * average told little about its next year, and a volatility shock fades with a
 * half-life of about 140 trading days.
 */
export const CALIBRATED_ADJUSTMENT: ReturnAdjustment = { shrinkYears: 1000, priorDrift: 0.02, priorSharpe: 0.4, volPersistence: 0.995 };
