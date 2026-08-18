/**
 * Hierarchical Risk Parity (López de Prado, 2016).
 *
 * 1. Tree clustering: correlation distance -> agglomerative clustering (single linkage).
 * 2. Quasi-diagonalization: reorder assets by the dendrogram leaf order.
 * 3. Recursive bisection: split capital between clusters inversely to cluster variance.
 *
 * Unlike mean-variance, HRP never inverts the covariance matrix, which makes it
 * far more robust out-of-sample when assets are highly correlated.
 */
import { Mat, Vec, corrFromCov } from './stats';

export type Linkage = 'single' | 'average' | 'complete' | 'ward';

export interface DendroNode {
  id: number;
  left?: DendroNode;
  right?: DendroNode;
  /** Merge height (distance). 0 for leaves. */
  height: number;
  /** Leaf indices contained. */
  members: number[];
}

export function correlationDistance(corr: Mat): Mat {
  return corr.map((row) => row.map((r) => Math.sqrt(Math.max(0, 0.5 * (1 - r)))));
}

/** Euclidean distance between columns of the distance matrix (the "distance of distances"). */
export function distanceOfDistances(d: Mat): Mat {
  const n = d.length;
  const out: Mat = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let s = 0;
      for (let k = 0; k < n; k++) s += (d[k][i] - d[k][j]) ** 2;
      out[i][j] = out[j][i] = Math.sqrt(s);
    }
  return out;
}

/** Naive O(n^3) agglomerative clustering; n is small (portfolio assets). */
export function agglomerative(dist: Mat, linkage: Linkage = 'single'): DendroNode {
  const n = dist.length;
  let clusters: DendroNode[] = Array.from({ length: n }, (_, i) => ({ id: i, height: 0, members: [i] }));
  if (n === 1) return clusters[0];
  let nextId = n;
  const clusterDist = (a: DendroNode, b: DendroNode): number => {
    if (linkage === 'ward') {
      // Ward via Lance-Williams is overkill here; use increase in within-cluster sum of squared distances
      const all = [...a.members, ...b.members];
      const ss = (m: number[]) => {
        let s = 0;
        for (const i of m) for (const j of m) s += dist[i][j] ** 2;
        return s / (2 * m.length);
      };
      return Math.sqrt(Math.max(0, 2 * (ss(all) - ss(a.members) - ss(b.members))));
    }
    let agg = linkage === 'single' ? Infinity : linkage === 'complete' ? -Infinity : 0;
    for (const i of a.members)
      for (const j of b.members) {
        const v = dist[i][j];
        if (linkage === 'single') agg = Math.min(agg, v);
        else if (linkage === 'complete') agg = Math.max(agg, v);
        else agg += v;
      }
    return linkage === 'average' ? agg / (a.members.length * b.members.length) : agg;
  };
  while (clusters.length > 1) {
    let best = Infinity;
    let bi = 0;
    let bj = 1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const v = clusterDist(clusters[i], clusters[j]);
        if (v < best) {
          best = v;
          bi = i;
          bj = j;
        }
      }
    const a = clusters[bi];
    const b = clusters[bj];
    const merged: DendroNode = {
      id: nextId++,
      left: a,
      right: b,
      height: Math.max(best, a.height, b.height),
      members: [...a.members, ...b.members],
    };
    clusters = clusters.filter((_, k) => k !== bi && k !== bj);
    clusters.push(merged);
  }
  return clusters[0];
}

export function leafOrder(node: DendroNode): number[] {
  if (!node.left || !node.right) return node.members;
  return [...leafOrder(node.left), ...leafOrder(node.right)];
}

function clusterVariance(cov: Mat, idx: number[]): number {
  // inverse-variance weights within the cluster
  const iv = idx.map((i) => 1 / cov[i][i]);
  const s = iv.reduce((a, b) => a + b, 0);
  const w = iv.map((v) => v / s);
  let v = 0;
  for (let a = 0; a < idx.length; a++) for (let b = 0; b < idx.length; b++) v += w[a] * w[b] * cov[idx[a]][idx[b]];
  return v;
}

export interface HrpResult {
  weights: Vec;
  order: number[];
  tree: DendroNode;
}

export function hrp(cov: Mat, linkage: Linkage = 'single'): HrpResult {
  const n = cov.length;
  const corr = corrFromCov(cov);
  const dd = distanceOfDistances(correlationDistance(corr));
  const tree = agglomerative(dd, linkage);
  const order = leafOrder(tree);
  const w = new Array(n).fill(1);
  const stack: number[][] = [order];
  while (stack.length) {
    const items = stack.pop()!;
    if (items.length <= 1) continue;
    const half = Math.floor(items.length / 2);
    const left = items.slice(0, half);
    const right = items.slice(half);
    const vl = clusterVariance(cov, left);
    const vr = clusterVariance(cov, right);
    const alpha = 1 - vl / (vl + vr);
    for (const i of left) w[i] *= alpha;
    for (const i of right) w[i] *= 1 - alpha;
    stack.push(left, right);
  }
  return { weights: w, order, tree };
}
