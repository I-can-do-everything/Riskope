/**
 * Long-only portfolio optimizers.
 * All inputs are annualized: mu (expected returns) and cov (covariance).
 */
import { Mat, Vec, dot, matVec, maxEigen, quadForm } from './stats';

export interface Constraints {
  /** Max weight per asset in (0, 1]. */
  maxWeight?: number;
}

/** Euclidean projection onto {0 <= w_i <= u, sum w = 1}. */
export function projectCappedSimplex(v: Vec, u = 1): Vec {
  const n = v.length;
  const cap = Math.max(u, 1 / n + 1e-12);
  const f = (tau: number) => v.reduce((s, x) => s + Math.min(cap, Math.max(0, x - tau)), 0) - 1;
  let lo = Math.min(...v) - cap - 1;
  let hi = Math.max(...v) + 1;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  const tau = (lo + hi) / 2;
  const w = v.map((x) => Math.min(cap, Math.max(0, x - tau)));
  const s = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / s);
}

/**
 * minimize  w' cov w - lambda * mu' w   s.t. long-only, sum=1, w<=maxWeight
 * Solved with FISTA (accelerated projected gradient).
 */
export function meanVariance(mu: Vec, cov: Mat, lambda: number, c: Constraints = {}, warm?: Vec): Vec {
  const n = mu.length;
  const u = c.maxWeight ?? 1;
  const L = 2 * maxEigen(cov) + 1e-12;
  const step = 1 / L;
  let w = warm ? [...warm] : projectCappedSimplex(new Array(n).fill(1 / n), u);
  let y = [...w];
  let t = 1;
  for (let k = 0; k < 4000; k++) {
    const g = matVec(cov, y).map((x, i) => 2 * x - lambda * mu[i]);
    const wNext = projectCappedSimplex(
      y.map((x, i) => x - step * g[i]),
      u,
    );
    const tNext = (1 + Math.sqrt(1 + 4 * t * t)) / 2;
    let diff = 0;
    y = wNext.map((x, i) => {
      diff = Math.max(diff, Math.abs(x - w[i]));
      return x + ((t - 1) / tNext) * (x - w[i]);
    });
    w = wNext;
    t = tNext;
    if (diff < 1e-10) break;
  }
  return w;
}

export const portfolioReturn = (w: Vec, mu: Vec) => dot(w, mu);
export const portfolioVol = (w: Vec, cov: Mat) => Math.sqrt(Math.max(quadForm(cov, w), 0));

export function minVariance(cov: Mat, c: Constraints = {}): Vec {
  return meanVariance(new Array(cov.length).fill(0), cov, 0, c);
}

export interface FrontierPoint {
  weights: Vec;
  ret: number;
  vol: number;
  sharpe: number;
}

export function efficientFrontier(mu: Vec, cov: Mat, rf = 0, c: Constraints = {}, points = 40): FrontierPoint[] {
  const avgVar = cov.reduce((s, r, i) => s + r[i], 0) / cov.length;
  const avgMu = mu.reduce((s, x) => s + Math.abs(x), 0) / mu.length || 1;
  const scale = avgVar / avgMu;
  const out: FrontierPoint[] = [];
  let warm: Vec | undefined;
  const lambdas = [0, ...Array.from({ length: points - 1 }, (_, k) => scale * 1e-3 * Math.pow(1e5, k / (points - 2)))];
  for (const lambda of lambdas) {
    const w = meanVariance(mu, cov, lambda, c, warm);
    warm = w;
    const ret = portfolioReturn(w, mu);
    const vol = portfolioVol(w, cov);
    const last = out[out.length - 1];
    if (last && Math.abs(last.ret - ret) < 1e-6 && Math.abs(last.vol - vol) < 1e-6) continue;
    out.push({ weights: w, ret, vol, sharpe: vol > 0 ? (ret - rf) / vol : 0 });
  }
  return out;
}

/** Max-Sharpe portfolio: frontier scan, then projected-gradient ascent on the Sharpe ratio. */
export function maxSharpe(mu: Vec, cov: Mat, rf = 0, c: Constraints = {}): FrontierPoint {
  const frontier = efficientFrontier(mu, cov, rf, c, 30);
  let best = frontier[0];
  for (const p of frontier) if (p.sharpe > best.sharpe) best = p;
  // Direct projected-gradient ascent on the Sharpe ratio from the best frontier point.
  let w = best.weights;
  const sharpeOf = (x: Vec) => (portfolioReturn(x, mu) - rf) / Math.max(portfolioVol(x, cov), 1e-12);
  let s = sharpeOf(w);
  let step = 0.05;
  for (let k = 0; k < 2000 && step > 1e-7; k++) {
    const vol = portfolioVol(w, cov);
    const ex = portfolioReturn(w, mu) - rf;
    const Sw = matVec(cov, w);
    const g = mu.map((m, i) => m / vol - (ex * Sw[i]) / (vol * vol * vol));
    const cand = projectCappedSimplex(
      w.map((x, i) => x + step * g[i]),
      c.maxWeight ?? 1,
    );
    const sc = sharpeOf(cand);
    if (sc > s + 1e-12) {
      w = cand;
      s = sc;
      step *= 1.2;
    } else step *= 0.5;
  }
  return { weights: w, ret: portfolioReturn(w, mu), vol: portfolioVol(w, cov), sharpe: s };
}

/** Equal-risk-contribution (risk parity) via cyclical coordinate descent (Griveau-Billion et al., 2013). */
export function riskParity(cov: Mat, budget?: Vec): Vec {
  const n = cov.length;
  const b = budget ?? new Array(n).fill(1 / n);
  let x = cov.map((r, i) => 1 / Math.sqrt(r[i]));
  for (let iter = 0; iter < 500; iter++) {
    let maxChange = 0;
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let j = 0; j < n; j++) if (j !== i) c += cov[i][j] * x[j];
      const a = cov[i][i];
      const xi = (-c + Math.sqrt(c * c + 4 * a * b[i])) / (2 * a);
      maxChange = Math.max(maxChange, Math.abs(xi - x[i]));
      x[i] = xi;
    }
    if (maxChange < 1e-12) break;
  }
  const s = x.reduce((a, v) => a + v, 0);
  x = x.map((v) => v / s);
  return x;
}

export function inverseVolatility(cov: Mat): Vec {
  const iv = cov.map((r, i) => 1 / Math.sqrt(r[i]));
  const s = iv.reduce((a, b) => a + b, 0);
  return iv.map((v) => v / s);
}

/** Percentage contribution of each asset to portfolio variance. Sums to 1. */
export function riskContributions(w: Vec, cov: Mat): Vec {
  const Sw = matVec(cov, w);
  const total = dot(w, Sw);
  return w.map((wi, i) => (total > 0 ? (wi * Sw[i]) / total : 0));
}
