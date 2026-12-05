/** Covariance estimators that weight recent days more heavily. */
import type { Mat } from './stats';

/**
 * Exponentially weighted covariance of daily returns around zero (RiskMetrics).
 * The newest row gets weight (1 - lambda), the one before lambda times less, and
 * the weights are rescaled to sum to one over the rows given.
 */
export function ewmaCovariance(rows: Mat, lambda = 0.94): Mat {
  const n = rows.length;
  const p = rows[0]?.length ?? 0;
  const S: Mat = Array.from({ length: p }, () => new Array(p).fill(0));
  let wsum = 0;
  let w = 1;
  for (let t = n - 1; t >= 0; t--) {
    const r = rows[t];
    for (let i = 0; i < p; i++) {
      const wi = w * r[i];
      const Si = S[i];
      for (let j = i; j < p; j++) Si[j] += wi * r[j];
    }
    wsum += w;
    w *= lambda;
  }
  for (let i = 0; i < p; i++)
    for (let j = i; j < p; j++) {
      S[i][j] /= wsum || 1;
      S[j][i] = S[i][j];
    }
  return S;
}

/**
 * Shrink a covariance matrix toward the constant-correlation target (Ledoit and Wolf, 2003):
 * variances are kept and every correlation is pulled toward the average correlation.
 */
export function shrinkToConstantCorrelation(S: Mat, delta: number): Mat {
  const p = S.length;
  if (p < 2 || delta <= 0) return S;
  const sd = S.map((r, i) => Math.sqrt(Math.max(r[i], 0)));
  let rbar = 0;
  for (let i = 0; i < p; i++) for (let j = i + 1; j < p; j++) rbar += S[i][j] / (sd[i] * sd[j] || 1);
  rbar /= (p * (p - 1)) / 2;
  return S.map((row, i) => row.map((v, j) => (i === j ? v : (1 - delta) * v + delta * rbar * sd[i] * sd[j])));
}

/** Rows the EWMA estimate looks back over; older rows would carry less than 0.01% of the weight. */
export const EWMA_WINDOW = 1000;
/**
 * Decay and constant-correlation shrinkage the app uses for its "Recent (EWMA)" estimate,
 * chosen by `npm run eval` on data before 2014 (a unit test keeps them equal).
 */
export const EWMA_SETTING = { lambda: 0.94, delta: 0 };

/** The app's EWMA estimate: the last EWMA_WINDOW rows, decayed and optionally shrunk. */
export function recentCovariance(rows: Mat): Mat {
  return shrinkToConstantCorrelation(ewmaCovariance(rows.slice(Math.max(0, rows.length - EWMA_WINDOW)), EWMA_SETTING.lambda), EWMA_SETTING.delta);
}
