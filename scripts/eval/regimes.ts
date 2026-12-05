/**
 * Regimes. For each asset the Hidden Markov Model is refitted once a year on all
 * features up to that point (as the app fits on the whole history it is given)
 * and then run forward, without refitting, through the next year. Scored on that
 * unseen year: log-likelihood against a single Gaussian and a first-order
 * autoregressive Gaussian, how long the regimes it would have reported in real time
 * lasted, and whether the regime forecast ranks next month's realized volatility.
 *
 * Split: years before 2014 are validation (used to pick the number of regimes and
 * the feature window), 2014 on is test.
 */
import { buildFeatures, filterHmm, fitHmm, type HmmParams } from '../../src/core/regimes';
import { isoToDay } from '../../src/core/series';
import type { LoadedAsset } from './data';
import { calendarUniverse } from './data';
import { avg, median, r4, spearman } from './scoring';

const TRAIN_MIN = 1260;
const REFIT = 252;
const H = 21;
const TEST_START = isoToDay('2014-01-01');
export const REGIME_ASSETS = [
  'SPY', 'QQQ', 'IWM', 'EFA', 'EEM', 'TLT', 'IEF', 'LQD', 'HYG', 'GLD', 'SLV', 'DBC', 'USO', 'VNQ',
  'XLE', 'XLF', 'XLK', 'AAPL', 'JPM', 'XOM', 'BTC-USD', 'Classic 60/40',
];
const CONFIGS = [
  { k: 2, window: 21 },
  { k: 3, window: 21 },
  { k: 2, window: 63 },
  { k: 3, window: 63 },
] as const;

const logGauss2 = (x: number[], mu: number[], S: number[][]) => {
  const det = S[0][0] * S[1][1] - S[0][1] * S[1][0];
  const a = x[0] - mu[0];
  const b = x[1] - mu[1];
  const q = (S[1][1] * a * a - 2 * S[0][1] * a * b + S[0][0] * b * b) / det;
  return -Math.log(2 * Math.PI) - 0.5 * Math.log(det) - 0.5 * q;
};

function fitGaussian(X: number[][]) {
  const n = X.length;
  const mu = [0, 1].map((j) => avg(X.map((x) => x[j])));
  const S = [0, 1].map((a) => [0, 1].map((b) => X.reduce((s, x) => s + (x[a] - mu[a]) * (x[b] - mu[b]), 0) / n));
  return { mu, S };
}

/** x_t = c + B x_{t-1} + e, fitted by least squares; e Gaussian. */
function fitVar1(X: number[][]) {
  // regress each coordinate on [1, x_{t-1}]
  const rows = X.slice(1).map((x, t) => ({ y: x, z: [1, X[t][0], X[t][1]] }));
  const ZtZ = [0, 1, 2].map((a) => [0, 1, 2].map((b) => rows.reduce((s, r) => s + r.z[a] * r.z[b], 0)));
  const inv = invert3(ZtZ);
  const coef = [0, 1].map((j) => {
    const Zty = [0, 1, 2].map((a) => rows.reduce((s, r) => s + r.z[a] * r.y[j], 0));
    return [0, 1, 2].map((a) => [0, 1, 2].reduce((s, b) => s + inv[a][b] * Zty[b], 0));
  });
  const pred = (prev: number[]) => [0, 1].map((j) => coef[j][0] + coef[j][1] * prev[0] + coef[j][2] * prev[1]);
  const resid = rows.map((r) => {
    const p = pred(r.z.slice(1));
    return [r.y[0] - p[0], r.y[1] - p[1]];
  });
  const S = [0, 1].map((a) => [0, 1].map((b) => resid.reduce((s, e) => s + e[a] * e[b], 0) / resid.length));
  return { pred, S };
}

function invert3(m: number[][]): number[][] {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

interface Point {
  day: number;
  split: 'val' | 'test';
  realized: number;
  hmm: number;
  label: number;
  trailing: number;
  ewma: number;
  threshold: number;
}

interface Block {
  split: 'val' | 'test';
  n: number;
  llHmm: number;
  llGauss: number;
  llVar: number;
  runs: number[];
  switches: number;
  impliedDuration: number;
  hindsightDisagreement: number;
}

function evaluateAsset(returns: number[], days: number[], k: number, window: number) {
  const feats = buildFeatures(returns, window);
  // feature j summarizes returns j .. j+window-1
  const blocks: Block[] = [];
  const points: Point[] = [];
  for (let trainEnd = TRAIN_MIN; trainEnd < returns.length - H; trainEnd += REFIT) {
    const fEnd = trainEnd - window + 1; // features fully inside the training returns
    const testEnd = Math.min(fEnd + REFIT, feats.length);
    if (fEnd < 300 || testEnd <= fEnd) continue;
    const raw = feats.slice(0, testEnd);
    const mu = [0, 1].map((j) => avg(raw.slice(0, fEnd).map((x) => x[j])));
    const sd = [0, 1].map((j) => Math.sqrt(avg(raw.slice(0, fEnd).map((x) => (x[j] - mu[j]) ** 2))) || 1);
    const X = raw.map((x) => x.map((v, j) => (v - mu[j]) / sd[j]));
    const train = X.slice(0, fEnd);
    const fit = fitHmm(train, k, { seed: 7 });
    const p: HmmParams = fit.params;
    const { filtered, stepLogLik } = filterHmm(X, p);
    // order states by the volatility feature, as the app does
    const order = [...Array(k).keys()].sort((a, b) => p.means[a][1] - p.means[b][1]);
    const rank = new Array(k);
    order.forEach((s, r) => (rank[s] = r));
    // realized volatility of returns on the training days of each state (Viterbi labels, as the app reports)
    const stateVol = [...Array(k).keys()].map((s) => {
      const rs = fit.path.map((st, j) => (st === s ? returns[j + window - 1] : NaN)).filter(Number.isFinite);
      return rs.length > 5 ? Math.sqrt(avg(rs.map((r) => r * r)) * 252) : NaN;
    });
    const g = fitGaussian(train);
    const v1 = fitVar1(train);
    let llG = 0;
    let llV = 0;
    let llH = 0;
    for (let j = fEnd; j < testEnd; j++) {
      llH += stepLogLik[j];
      llG += logGauss2(X[j], g.mu, g.S);
      llV += logGauss2(X[j], v1.pred(X[j - 1]), v1.S);
    }
    const labels = filtered.slice(fEnd, testEnd).map((f) => rank[f.indexOf(Math.max(...f))]);
    const runs: number[] = [];
    let len = 1;
    for (let j = 1; j < labels.length; j++) {
      if (labels[j] === labels[j - 1]) len++;
      else {
        runs.push(len);
        len = 1;
      }
    }
    runs.push(len);
    const occupancy = [...Array(k).keys()].map((s) => avg(fit.posterior.map((g2) => g2[s])));
    const implied = occupancy.reduce((s, o, st) => s + o / Math.max(1 - p.A[st][st], 1e-6), 0);
    const smoothedLabel = fit.posterior.map((g2) => g2.indexOf(Math.max(...g2)));
    const filteredTrain = filtered.slice(0, fEnd).map((f) => f.indexOf(Math.max(...f)));
    const disagree = avg(smoothedLabel.map((s, j) => (s !== filteredTrain[j] ? 1 : 0)));
    // test blocks start scoring on or after 2014-01-01; validation blocks must also end before it, so a
    // block trained up to 2013 and scored on 2014 data is left out as a gap rather than used for tuning
    const scoredEnd = days[Math.min(testEnd - 1 + window - 1, days.length - 1)];
    const split: 'val' | 'test' | null = days[trainEnd] >= TEST_START ? 'test' : scoredEnd < TEST_START ? 'val' : null;
    if (!split) continue;
    blocks.push({ split, n: testEnd - fEnd, llHmm: llH, llGauss: llG, llVar: llV, runs, switches: runs.length - 1, impliedDuration: implied, hindsightDisagreement: disagree });

    // next-month volatility calls at monthly steps within the test year
    const trainVols: number[] = [];
    for (let e = 20; e < trainEnd; e++) trainVols.push(Math.sqrt(avg(returns.slice(e - 20, e + 1).map((r) => r * r)) * 252));
    const sortedTV = [...trainVols].sort((a, b) => a - b);
    const threshold = sortedTV[Math.floor(sortedTV.length / 2)];
    // powers of A for the 21-day forecast
    const Apow: number[][][] = [];
    let M = p.A.map((r) => [...r]);
    for (let h = 1; h <= H; h++) {
      Apow.push(M);
      M = M.map((row) => row.map((_, c) => row.reduce((s, v, q) => s + v * p.A[q][c], 0)));
    }
    for (let j = fEnd; j < testEnd; j += H) {
      const e = j + window - 1; // last return index known on this day
      if (e + H >= returns.length) break;
      const f = filtered[j];
      const mix = new Array(k).fill(0);
      for (const P of Apow) for (let c = 0; c < k; c++) mix[c] += f.reduce((s, v, q) => s + v * P[q][c], 0) / H;
      const hmmVol = mix.reduce((s, v, c) => s + v * (Number.isFinite(stateVol[c]) ? stateVol[c] : 0), 0);
      const realized = Math.sqrt(avg(returns.slice(e + 1, e + 1 + H).map((r) => r * r)) * 252);
      const trailing = Math.sqrt(avg(returns.slice(e - 20, e + 1).map((r) => r * r)) * 252);
      let ewv = returns[0] ** 2;
      for (let i = Math.max(1, e - 500); i <= e; i++) ewv = 0.94 * ewv + 0.06 * returns[i] ** 2;
      if (split === 'val' && days[Math.min(e + H, days.length - 1)] >= TEST_START) continue;
      points.push({ day: days[e], split, realized, hmm: hmmVol, label: rank[f.indexOf(Math.max(...f))], trailing, ewma: Math.sqrt(ewv * 252), threshold });
    }
  }
  return { blocks, points };
}

function summarize(perAsset: { sym: string; blocks: Block[]; points: Point[] }[], split: 'val' | 'test') {
  const bl = perAsset.flatMap((a) => a.blocks.filter((b) => b.split === split));
  const n = bl.reduce((s, b) => s + b.n, 0);
  const runs = bl.flatMap((b) => b.runs);
  const years = n / 252;
  const sp = (key: 'hmm' | 'label' | 'trailing' | 'ewma') =>
    avg(perAsset.map((a) => a.points.filter((p) => p.split === split)).filter((ps) => ps.length >= 12).map((ps) => spearman(ps.map((p) => p[key]), ps.map((p) => p.realized))));
  const pts = perAsset.flatMap((a) => a.points.filter((p) => p.split === split));
  const hit = (key: 'hmm' | 'trailing' | 'ewma') => avg(pts.map((p) => ((p[key] > p.threshold) === (p.realized > p.threshold) ? 1 : 0)));
  const top = pts.filter((p) => p.label === Math.max(...pts.map((q) => q.label)));
  return {
    observations: n,
    llPerObs: { hmm: r4(bl.reduce((s, b) => s + b.llHmm, 0) / n), gaussian: r4(bl.reduce((s, b) => s + b.llGauss, 0) / n), var1: r4(bl.reduce((s, b) => s + b.llVar, 0) / n) },
    hmmBeatsGaussianShare: r4(avg(bl.map((b) => (b.llHmm > b.llGauss ? 1 : 0)))),
    hmmBeatsVar1Share: r4(avg(bl.map((b) => (b.llHmm > b.llVar ? 1 : 0)))),
    meanRunDays: r4(avg(runs)),
    switchesPerYear: r4(bl.reduce((s, b) => s + b.switches, 0) / years),
    impliedDurationDays: r4(median(bl.map((b) => b.impliedDuration))),
    hindsightDisagreement: r4(avg(bl.map((b) => b.hindsightDisagreement))),
    volCalls: pts.length,
    spearman: { hmm: r4(sp('hmm')), regimeLabel: r4(sp('label')), trailing21d: r4(sp('trailing')), ewma: r4(sp('ewma')) },
    hitRate: { hmm: r4(hit('hmm')), trailing21d: r4(hit('trailing')), ewma: r4(hit('ewma')) },
    baseRateHigh: r4(avg(pts.map((p) => (p.realized > p.threshold ? 1 : 0)))),
    topRegimeHighVolShare: r4(avg(top.map((p) => (p.realized > p.threshold ? 1 : 0)))),
  };
}

export function run(assets: LoadedAsset[], log: (s: string) => void) {
  const cal = calendarUniverse(assets);
  const out: Record<string, unknown> = {};
  for (const c of CONFIGS) {
    const perAsset: { sym: string; blocks: Block[]; points: Point[] }[] = [];
    for (const sym of REGIME_ASSETS) {
      const a = cal.find((x) => x.s === sym);
      if (!a) continue;
      const returns = a.c.slice(1).map((v, i) => v / a.c[i] - 1);
      const r = evaluateAsset(returns, a.d.slice(1), c.k, c.window);
      perAsset.push({ sym, ...r });
    }
    log(`Regimes: ${c.k} regimes, ${c.window}-day window done`);
    out[`k${c.k}w${c.window}`] = { k: c.k, window: c.window, validation: summarize(perAsset, 'val'), test: summarize(perAsset, 'test') };
  }
  return {
    setup: {
      assets: REGIME_ASSETS,
      firstTrainingDays: TRAIN_MIN,
      refitEveryDays: REFIT,
      volHorizonDays: H,
      validation: 'refits whose unseen year, and every scored month, ended before 2014-01-01; refits that straddle it are left out',
      test: 'refits whose unseen year starts on or after 2014-01-01',
      logLikelihood: 'per observation, on the standardized two-feature series (same scale for every model)',
      hitRate: 'share of months where the forecast and the outcome fall on the same side of the training median of 21-day volatility',
    },
    configs: out,
  };
}
