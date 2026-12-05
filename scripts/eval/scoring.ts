/** Scoring rules and small statistics shared by the evaluation sections. */

export const QUANTILES = [0.05, 0.25, 0.5, 0.75, 0.95] as const;

/** Quantile of an ascending-sorted sample (linear interpolation, like src/core/stats.quantile). */
export function sortedQuantile(s: ArrayLike<number>, q: number): number {
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Pinball (quantile) loss of predicting `pred` for quantile level q when y happened. */
export function pinball(q: number, pred: number, y: number): number {
  const d = y - pred;
  return d >= 0 ? q * d : (q - 1) * d;
}

/**
 * Continuous ranked probability score of an ascending-sorted ensemble against y,
 * CRPS = E|X - y| - 0.5 E|X - X'|, computed in O(m).
 */
export function crpsSorted(s: ArrayLike<number>, y: number): number {
  const m = s.length;
  let a = 0;
  let b = 0;
  for (let i = 0; i < m; i++) {
    a += Math.abs(s[i] - y);
    b += (2 * i - m + 1) * s[i];
  }
  return a / m - b / (m * m);
}

/** Closed-form CRPS of a normal forecast N(mu, sigma^2) (Gneiting and Raftery, 2007). */
export function crpsNormal(mu: number, sigma: number, y: number): number {
  const z = (y - mu) / sigma;
  return sigma * (z * (2 * normCdf(z) - 1) + 2 * normPdf(z) - 1 / Math.sqrt(Math.PI));
}

export const normPdf = (z: number) => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

/** Standard normal CDF (Abramowitz and Stegun 7.1.26 via erf, error below 1.5e-7). */
export function normCdf(z: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Inverse standard normal CDF (Acklam's rational approximation). */
export function normInv(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) return -normInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function ranks(x: number[]): number[] {
  const idx = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array(x.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

export function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

/** Spearman rank correlation (average ranks for ties). */
export const spearman = (a: number[], b: number[]) => pearson(ranks(a), ranks(b));

export const avg = (x: number[]) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : NaN);
export function median(x: number[]): number {
  if (!x.length) return NaN;
  const s = [...x].sort((p, q) => p - q);
  return sortedQuantile(s, 0.5);
}

/**
 * 90% interval for the mean of a time-ordered series by moving-block bootstrap,
 * which respects the overlap between neighbouring forecasts.
 */
export function blockBootstrapCI(x: number[], block: number, reps = 2000, seed = 1): [number, number] {
  const n = x.length;
  if (n < 2) return [NaN, NaN];
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const L = Math.max(1, Math.min(block, n));
  const means: number[] = [];
  for (let k = 0; k < reps; k++) {
    let tot = 0;
    let cnt = 0;
    while (cnt < n) {
      const start = Math.floor(r() * (n - L + 1));
      for (let i = 0; i < L && cnt < n; i++, cnt++) tot += x[start + i];
    }
    means.push(tot / n);
  }
  means.sort((p, q) => p - q);
  return [sortedQuantile(means, 0.05), sortedQuantile(means, 0.95)];
}

/** Round for compact JSON. */
export const r4 = (x: number) => (Number.isFinite(x) ? Number(x.toPrecision(4)) : null);
