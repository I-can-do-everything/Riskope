/** Basic statistics and linear algebra helpers (dense, small matrices). */

export type Vec = number[];
export type Mat = number[][];

export const sum = (x: Vec) => x.reduce((a, b) => a + b, 0);
export const mean = (x: Vec) => (x.length ? sum(x) / x.length : NaN);

export function variance(x: Vec, ddof = 1): number {
  const n = x.length;
  if (n <= ddof) return NaN;
  const m = mean(x);
  let s = 0;
  for (const v of x) s += (v - m) * (v - m);
  return s / (n - ddof);
}

export const std = (x: Vec, ddof = 1) => Math.sqrt(variance(x, ddof));

/** Linear-interpolated quantile, q in [0,1]. */
export function quantile(x: Vec, q: number): number {
  if (!x.length) return NaN;
  const s = [...x].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function covariance(a: Vec, b: Vec): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return NaN;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (n - 1);
}

export function correlation(a: Vec, b: Vec): number {
  return covariance(a, b) / (std(a) * std(b));
}

/** Columns = assets, rows = observations. Returns sample covariance matrix. */
export function covMatrix(rows: Mat): Mat {
  const n = rows.length;
  const p = rows[0]?.length ?? 0;
  const mu = new Array(p).fill(0);
  for (const r of rows) for (let j = 0; j < p; j++) mu[j] += r[j] / n;
  const S: Mat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const r of rows) {
    for (let i = 0; i < p; i++) {
      const di = r[i] - mu[i];
      for (let j = i; j < p; j++) S[i][j] += di * (r[j] - mu[j]);
    }
  }
  for (let i = 0; i < p; i++)
    for (let j = i; j < p; j++) {
      S[i][j] /= n - 1;
      S[j][i] = S[i][j];
    }
  return S;
}

/**
 * Ledoit-Wolf (2004) shrinkage toward a scaled identity.
 * Better-conditioned covariance for optimizers when history is short
 * relative to the number of assets.
 */
export function ledoitWolf(rows: Mat): { cov: Mat; shrinkage: number } {
  const n = rows.length;
  const p = rows[0]?.length ?? 0;
  const mu = new Array(p).fill(0);
  for (const r of rows) for (let j = 0; j < p; j++) mu[j] += r[j] / n;
  const X = rows.map((r) => r.map((v, j) => v - mu[j]));
  const S: Mat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const x of X) for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) S[i][j] += (x[i] * x[j]) / n;
  let m = 0;
  for (let i = 0; i < p; i++) m += S[i][i] / p;
  let d2 = 0;
  for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) d2 += (S[i][j] - (i === j ? m : 0)) ** 2 / p;
  let b2 = 0;
  for (const x of X) {
    let s = 0;
    for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) s += (x[i] * x[j] - S[i][j]) ** 2;
    b2 += s / p;
  }
  b2 /= n * n;
  b2 = Math.min(b2, d2);
  const delta = d2 > 0 ? b2 / d2 : 0;
  const cov = S.map((row, i) => row.map((v, j) => (1 - delta) * v + (i === j ? delta * m : 0)));
  // rescale from 1/n to 1/(n-1) to match sample covariance convention
  const k = n / (n - 1);
  return { cov: cov.map((r) => r.map((v) => v * k)), shrinkage: delta };
}

export function corrFromCov(S: Mat): Mat {
  return S.map((row, i) => row.map((v, j) => v / Math.sqrt(S[i][i] * S[j][j])));
}

export const matVec = (A: Mat, x: Vec): Vec => A.map((row) => row.reduce((s, v, j) => s + v * x[j], 0));
export const dot = (a: Vec, b: Vec) => a.reduce((s, v, i) => s + v * b[i], 0);
export const quadForm = (A: Mat, x: Vec) => dot(x, matVec(A, x));

/** Largest eigenvalue of a symmetric PSD matrix by power iteration. */
export function maxEigen(A: Mat, iters = 200): number {
  const p = A.length;
  let v = new Array(p).fill(1 / Math.sqrt(p));
  let lambda = 0;
  for (let k = 0; k < iters; k++) {
    const w = matVec(A, v);
    const norm = Math.sqrt(dot(w, w));
    if (norm === 0) return 0;
    v = w.map((x) => x / norm);
    lambda = norm;
  }
  return lambda;
}

/** Seeded PRNG (mulberry32). Deterministic results make shared links reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample via Box-Muller. */
export function randn(r: () => number): number {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
