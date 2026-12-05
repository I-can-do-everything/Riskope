/**
 * Market regime detection with a Gaussian Hidden Markov Model.
 *
 * Features: rolling annualized return and log-volatility of daily returns.
 * Initialization: k-means++ (seeded). Training: Baum-Welch (EM with scaled
 * forward-backward). Decoding: Viterbi. Everything runs in the browser.
 */
import { rng } from './stats';

export interface HmmParams {
  pi: number[];
  A: number[][];
  means: number[][];
  covs: number[][][];
}

export interface HmmFit {
  params: HmmParams;
  logLikelihood: number;
  iterations: number;
  /** Smoothed posterior P(state_t | all data), shape [T][K]. */
  posterior: number[][];
  /** Most likely state path (Viterbi). */
  path: number[];
}

// ---------- small dense linear algebra for d x d covariances ----------
function cholesky(S: number[][]): number[][] {
  const d = S.length;
  const L = Array.from({ length: d }, () => new Array(d).fill(0));
  for (let i = 0; i < d; i++)
    for (let j = 0; j <= i; j++) {
      let s = S[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  return L;
}

function logGauss(x: number[], mu: number[], L: number[][]): number {
  const d = x.length;
  // solve L z = (x - mu)
  const z = new Array(d).fill(0);
  let logDet = 0;
  for (let i = 0; i < d; i++) {
    let s = x[i] - mu[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * z[k];
    z[i] = s / L[i][i];
    logDet += Math.log(L[i][i]);
  }
  const m = z.reduce((a, v) => a + v * v, 0);
  return -0.5 * (d * Math.log(2 * Math.PI) + m) - logDet;
}

// ---------- k-means++ initialization ----------
export function kmeans(X: number[][], k: number, seed = 7, iters = 50): number[] {
  const r = rng(seed);
  const n = X.length;
  const d2 = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  const centers: number[][] = [X[Math.floor(r() * n)]];
  while (centers.length < k) {
    const dist = X.map((x) => Math.min(...centers.map((c) => d2(x, c))));
    const total = dist.reduce((a, b) => a + b, 0);
    let u = r() * total;
    let idx = 0;
    for (; idx < n - 1; idx++) {
      u -= dist[idx];
      if (u <= 0) break;
    }
    centers.push(X[idx]);
  }
  let labels = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = X.map((x) => {
      let best = 0;
      let bd = Infinity;
      centers.forEach((c, j) => {
        const dd = d2(x, c);
        if (dd < bd) {
          bd = dd;
          best = j;
        }
      });
      return best;
    });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) {
      const pts = X.filter((_, i) => labels[i] === j);
      if (pts.length) centers[j] = pts[0].map((_, dIdx) => pts.reduce((s, p) => s + p[dIdx], 0) / pts.length);
    }
    if (!changed) break;
  }
  return labels;
}

function initParams(X: number[][], K: number, seed: number): HmmParams {
  const labels = kmeans(X, K, seed);
  const d = X[0].length;
  const means: number[][] = [];
  const covs: number[][][] = [];
  for (let k = 0; k < K; k++) {
    let pts = X.filter((_, i) => labels[i] === k);
    if (pts.length < d + 1) pts = X;
    const mu = new Array(d).fill(0).map((_, j) => pts.reduce((s, p) => s + p[j], 0) / pts.length);
    const S = Array.from({ length: d }, (_, a) =>
      Array.from({ length: d }, (_, b) => pts.reduce((s, p) => s + (p[a] - mu[a]) * (p[b] - mu[b]), 0) / pts.length + (a === b ? 1e-3 : 0)),
    );
    means.push(mu);
    covs.push(S);
  }
  const A = Array.from({ length: K }, (_, i) => Array.from({ length: K }, (_, j) => (i === j ? 0.95 : 0.05 / (K - 1))));
  return { pi: new Array(K).fill(1 / K), A, means, covs };
}

function logEmissions(X: number[][], p: HmmParams): number[][] {
  const Ls = p.covs.map(cholesky);
  return X.map((x) => p.means.map((mu, k) => logGauss(x, mu, Ls[k])));
}

function forwardBackward(logB: number[][], p: HmmParams) {
  const T = logB.length;
  const K = p.pi.length;
  const B: number[][] = new Array(T);
  const shift: number[] = new Array(T);
  for (let t = 0; t < T; t++) {
    const m = Math.max(...logB[t]);
    shift[t] = m;
    B[t] = logB[t].map((v) => Math.exp(v - m));
  }
  const alpha: number[][] = new Array(T);
  const c: number[] = new Array(T);
  for (let t = 0; t < T; t++) {
    const a = new Array(K).fill(0);
    for (let k = 0; k < K; k++) {
      let s = 0;
      if (t === 0) s = p.pi[k];
      else for (let j = 0; j < K; j++) s += alpha[t - 1][j] * p.A[j][k];
      a[k] = s * B[t][k];
    }
    const sum = a.reduce((x, y) => x + y, 0) || 1e-300;
    c[t] = sum;
    alpha[t] = a.map((v) => v / sum);
  }
  const beta: number[][] = new Array(T);
  beta[T - 1] = new Array(K).fill(1);
  for (let t = T - 2; t >= 0; t--) {
    const b = new Array(K).fill(0);
    for (let j = 0; j < K; j++) {
      let s = 0;
      for (let k = 0; k < K; k++) s += p.A[j][k] * B[t + 1][k] * beta[t + 1][k];
      b[j] = s / c[t + 1];
    }
    beta[t] = b;
  }
  const gamma = alpha.map((a, t) => {
    const g = a.map((v, k) => v * beta[t][k]);
    const s = g.reduce((x, y) => x + y, 0) || 1e-300;
    return g.map((v) => v / s);
  });
  const xiSum = Array.from({ length: K }, () => new Array(K).fill(0));
  for (let t = 0; t < T - 1; t++)
    for (let j = 0; j < K; j++)
      for (let k = 0; k < K; k++) xiSum[j][k] += (alpha[t][j] * p.A[j][k] * B[t + 1][k] * beta[t + 1][k]) / c[t + 1];
  let ll = 0;
  for (let t = 0; t < T; t++) ll += Math.log(c[t]) + shift[t];
  return { gamma, xiSum, ll };
}

/**
 * Forward filter with fixed parameters: P(state_t | data up to t), which is what the
 * model could have known on day t, and the log-likelihood of each observation given
 * the ones before it (the sum is the total log-likelihood).
 */
export function filterHmm(X: number[][], p: HmmParams): { filtered: number[][]; stepLogLik: number[] } {
  const logB = logEmissions(X, p);
  const K = p.pi.length;
  const filtered: number[][] = new Array(X.length);
  const stepLogLik: number[] = new Array(X.length);
  let prev: number[] | null = null;
  for (let t = 0; t < X.length; t++) {
    const m = Math.max(...logB[t]);
    const a = new Array(K).fill(0);
    for (let k = 0; k < K; k++) {
      let s = 0;
      if (!prev) s = p.pi[k];
      else for (let j = 0; j < K; j++) s += prev[j] * p.A[j][k];
      a[k] = s * Math.exp(logB[t][k] - m);
    }
    const sum = a.reduce((x, y) => x + y, 0) || 1e-300;
    stepLogLik[t] = Math.log(sum) + m;
    prev = a.map((v) => v / sum);
    filtered[t] = prev;
  }
  return { filtered, stepLogLik };
}

function viterbi(logB: number[][], p: HmmParams): number[] {
  const T = logB.length;
  const K = p.pi.length;
  const logA = p.A.map((r) => r.map((v) => Math.log(Math.max(v, 1e-300))));
  let delta = p.pi.map((v, k) => Math.log(Math.max(v, 1e-300)) + logB[0][k]);
  const back: number[][] = [];
  for (let t = 1; t < T; t++) {
    const next = new Array(K);
    const bp = new Array(K);
    for (let k = 0; k < K; k++) {
      let best = -Infinity;
      let arg = 0;
      for (let j = 0; j < K; j++) {
        const v = delta[j] + logA[j][k];
        if (v > best) {
          best = v;
          arg = j;
        }
      }
      next[k] = best + logB[t][k];
      bp[k] = arg;
    }
    back.push(bp);
    delta = next;
  }
  const path = new Array(T);
  path[T - 1] = delta.indexOf(Math.max(...delta));
  for (let t = T - 2; t >= 0; t--) path[t] = back[t][path[t + 1]];
  return path;
}

export function fitHmm(X: number[][], K: number, opts: { seed?: number; maxIter?: number; tol?: number } = {}): HmmFit {
  const d = X[0].length;
  let p = initParams(X, K, opts.seed ?? 7);
  let prevLL = -Infinity;
  let iter = 0;
  let last = forwardBackward(logEmissions(X, p), p);
  for (; iter < (opts.maxIter ?? 100); iter++) {
    const { gamma, xiSum, ll } = last;
    if (ll - prevLL < (opts.tol ?? 1e-4) && iter > 0) break;
    prevLL = ll;
    // M-step
    const pi = gamma[0].map((v) => Math.max(v, 1e-6));
    const piSum = pi.reduce((a, b) => a + b, 0);
    const A = xiSum.map((row) => {
      const s = row.reduce((a, b) => a + b, 0) || 1;
      return row.map((v) => Math.max(v / s, 1e-8));
    });
    const means: number[][] = [];
    const covs: number[][][] = [];
    for (let k = 0; k < K; k++) {
      let w = 0;
      const mu = new Array(d).fill(0);
      for (let t = 0; t < X.length; t++) {
        w += gamma[t][k];
        for (let j = 0; j < d; j++) mu[j] += gamma[t][k] * X[t][j];
      }
      for (let j = 0; j < d; j++) mu[j] /= w || 1;
      const S = Array.from({ length: d }, () => new Array(d).fill(0));
      for (let t = 0; t < X.length; t++)
        for (let a = 0; a < d; a++)
          for (let b = 0; b < d; b++) S[a][b] += gamma[t][k] * (X[t][a] - mu[a]) * (X[t][b] - mu[b]);
      for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) S[a][b] = S[a][b] / (w || 1) + (a === b ? 1e-4 : 0);
      means.push(mu);
      covs.push(S);
    }
    p = { pi: pi.map((v) => v / piSum), A, means, covs };
    last = forwardBackward(logEmissions(X, p), p);
  }
  const logB = logEmissions(X, p);
  return { params: p, logLikelihood: last.ll, iterations: iter, posterior: last.gamma, path: viterbi(logB, p) };
}

// ---------- financial wrapper ----------
export interface Regime {
  id: number;
  name: string;
  /** Mean annualized return of the feature window (benchmark). */
  meanReturn: number;
  /** Mean annualized volatility. */
  meanVol: number;
  share: number;
  /** Expected duration in trading days: 1 / (1 - A_ii). */
  expectedDuration: number;
  color: string;
}

export interface RegimeAnalysis {
  regimes: Regime[];
  /** Index into `days` where features start (window-1). */
  offset: number;
  /** Regime id (renumbered by volatility rank) per day from offset. */
  path: number[];
  posterior: number[][];
  transition: number[][];
  current: { regime: number; probability: number; forecast21d: number[] };
  logLikelihood: number;
  iterations: number;
}

export const REGIME_COLORS = ['#00a888', '#338ced', '#e76624'];

export function buildFeatures(returns: number[], window = 21): number[][] {
  const feats: number[][] = [];
  let s = 0;
  let s2 = 0;
  for (let t = 0; t < returns.length; t++) {
    s += returns[t];
    s2 += returns[t] * returns[t];
    if (t >= window) {
      s -= returns[t - window];
      s2 -= returns[t - window] * returns[t - window];
    }
    if (t >= window - 1) {
      const m = s / window;
      const v = Math.max(s2 / window - m * m, 1e-12);
      feats.push([m * 252, Math.log(Math.sqrt(v * 252))]);
    }
  }
  return feats;
}

export function detectRegimes(returns: number[], K = 3, window = 21, seed = 7): RegimeAnalysis {
  const raw = buildFeatures(returns, window);
  const d = raw[0].length;
  const mu = new Array(d).fill(0).map((_, j) => raw.reduce((s, r) => s + r[j], 0) / raw.length);
  const sd = mu.map((m, j) => Math.sqrt(raw.reduce((s, r) => s + (r[j] - m) ** 2, 0) / raw.length) || 1);
  const X = raw.map((r) => r.map((v, j) => (v - mu[j]) / sd[j]));
  const fit = fitHmm(X, K, { seed });

  // order states by volatility (feature 1)
  const volOf = (k: number) => Math.exp(fit.params.means[k][1] * sd[1] + mu[1]);
  const order = [...Array(K).keys()].sort((a, b) => volOf(a) - volOf(b));
  const rank = new Array(K);
  order.forEach((k, r) => (rank[k] = r));
  const names = K === 2 ? ['Calm', 'Turbulent'] : K === 3 ? ['Calm', 'Choppy', 'Turbulent'] : ['Calm', 'Normal', 'Choppy', 'Crisis'];

  const path = fit.path.map((s) => rank[s]);
  const posterior = fit.posterior.map((g) => order.map((k) => g[k]));
  const transition = order.map((i) => order.map((j) => fit.params.A[i][j]));

  const regimes: Regime[] = order.map((k, r) => {
    const idx = path.map((s, t) => (s === r ? t : -1)).filter((t) => t >= 0);
    const rets = idx.map((t) => returns[t + window - 1]);
    const m = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
    const v = rets.length > 1 ? Math.sqrt(rets.reduce((a, b) => a + (b - m) ** 2, 0) / (rets.length - 1)) : 0;
    return {
      id: r,
      name: names[r] ?? `Regime ${r + 1}`,
      meanReturn: m * 252,
      meanVol: v * Math.sqrt(252),
      share: idx.length / path.length,
      expectedDuration: 1 / Math.max(1 - fit.params.A[k][k], 1e-6),
      color: REGIME_COLORS[r % REGIME_COLORS.length],
    };
  });

  const last = posterior[posterior.length - 1];
  let f = [...last];
  for (let s = 0; s < 21; s++) f = f.map((_, j) => f.reduce((acc, pi, i) => acc + pi * transition[i][j], 0));
  const cur = last.indexOf(Math.max(...last));
  return {
    regimes,
    offset: window - 1,
    path,
    posterior,
    transition,
    current: { regime: cur, probability: last[cur], forecast21d: f },
    logLikelihood: fit.logLikelihood,
    iterations: fit.iterations,
  };
}
