/**
 * Allocation methods out of sample. Each universe is rebalanced at the start of
 * every quarter (the app's default) to the weights a method computes from the
 * history available on that day only, then held, drifting with prices, until the
 * next rebalance. The app's own in-sample number (weights fitted on the whole
 * period and backtested on the same period) is recorded next to it, to show how
 * much a backtest flatters each method.
 */
import { covMatrix, ledoitWolf, rng, type Mat } from '../../src/core/stats';
import { hrp } from '../../src/core/hrp';
import { inverseVolatility, maxSharpe, minVariance, riskParity } from '../../src/core/optimize';
import { dayMonth, dayToISO, dayYear, isoToDay } from '../../src/core/series';
import type { LoadedAsset } from './data';
import { calendarUniverse, loadRiskFree } from './data';
import { avg, median, r4 } from './scoring';

/** The risk-free rate the optimizers assume, as the app's default setting does. Results are measured against real T-bill yields. */
const RF = 0.02;
const COST_BPS = 10;
const MIN_HISTORY = 504;
const TEST_START = isoToDay('2014-01-01');
const RANDOM_UNIVERSES = 24;
const RANDOM_SIZE = 10;

export interface CovChoice {
  key: string;
  name: string;
  f: (rows: Mat) => Mat;
}

const METHODS = ['equal', 'invvol', 'riskparity', 'hrp', 'minvar', 'maxsharpe'] as const;
type Method = (typeof METHODS)[number];
export const METHOD_NAMES: Record<Method, string> = {
  equal: 'Equal weight',
  invvol: 'Inverse volatility',
  riskparity: 'Risk parity',
  hrp: 'Hierarchical Risk Parity',
  minvar: 'Minimum variance',
  maxsharpe: 'Max Sharpe',
};

/** Weights of every method from one estimation window (the covariance is estimated once). */
function allWeights(rows: Mat, covOf: (x: Mat) => Mat): Record<Method, number[]> {
  const n = rows[0].length;
  const cov = covOf(rows).map((r) => r.map((v) => v * 252));
  const mu = new Array(n).fill(0);
  for (const r of rows) for (let i = 0; i < n; i++) mu[i] += (r[i] * 252) / rows.length;
  return {
    equal: new Array(n).fill(1 / n),
    invvol: inverseVolatility(cov),
    riskparity: riskParity(cov),
    hrp: hrp(cov).weights,
    minvar: minVariance(cov),
    maxsharpe: maxSharpe(mu, cov, RF).weights,
  };
}

interface PathStats {
  cagr: number;
  vol: number;
  sharpe: number;
  sharpeNet: number;
  maxDD: number;
  turnover: number;
}

function pathStats(rets: number[], turnoverPerYear: number, rf: number[]): PathStats {
  const n = rets.length;
  const m = avg(rets);
  const rfYear = avg(rf) * 252;
  const sd = Math.sqrt(rets.reduce((a, r) => a + (r - m) ** 2, 0) / (n - 1));
  let v = 1;
  let peak = 1;
  let dd = 0;
  for (const r of rets) {
    v *= 1 + r;
    peak = Math.max(peak, v);
    dd = Math.min(dd, v / peak - 1);
  }
  const vol = sd * Math.sqrt(252);
  const sharpe = (m * 252 - rfYear) / vol;
  const costDrag = (turnoverPerYear * 2 * COST_BPS) / 1e4; // buys and sells
  return { cagr: Math.pow(v, 252 / n) - 1, vol, sharpe, sharpeNet: (m * 252 - costDrag - rfYear) / vol, maxDD: dd, turnover: turnoverPerYear };
}

interface Universe {
  name: string;
  kind: 'preset' | 'random';
  symbols: string[];
}

const PRESETS: Universe[] = [
  { name: 'Classic 60/40', kind: 'preset', symbols: ['VTI', 'BND'] },
  { name: 'Three-Fund', kind: 'preset', symbols: ['VTI', 'VXUS', 'BND'] },
  { name: 'All Weather', kind: 'preset', symbols: ['VTI', 'TLT', 'IEF', 'GLD', 'DBC'] },
  { name: 'Golden Butterfly', kind: 'preset', symbols: ['VTI', 'VBR', 'TLT', 'SHY', 'GLD'] },
  { name: 'Permanent Portfolio', kind: 'preset', symbols: ['VTI', 'TLT', 'SHY', 'GLD'] },
  { name: 'Magnificent Tech', kind: 'preset', symbols: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META'] },
  { name: 'Dividend + Quality', kind: 'preset', symbols: ['SCHD', 'VIG', 'USMV'] },
  { name: 'Sector SPDRs', kind: 'preset', symbols: ['XLK', 'XLF', 'XLE', 'XLV', 'XLP', 'XLU', 'XLY', 'XLI'] },
];

function randomUniverses(assets: LoadedAsset[]): Universe[] {
  const r = rng(77);
  const pool = assets.filter((a) => a.series.d[0] <= isoToDay('2008-01-01')).map((a) => a.s);
  return Array.from({ length: RANDOM_UNIVERSES }, (_, k) => {
    const p = [...pool];
    const symbols: string[] = [];
    while (symbols.length < RANDOM_SIZE) symbols.push(p.splice(Math.floor(r() * p.length), 1)[0]);
    return { name: `Random mix ${k + 1}`, kind: 'random', symbols };
  });
}

interface UniverseResult {
  name: string;
  kind: string;
  symbols: string[];
  start: string;
  /** walk-forward results for the full out-of-sample period and for 2014 on */
  oos: Record<Method, PathStats>;
  oosTest: Record<Method, PathStats>;
  /** the app's view: fitted on everything, tested on the same days */
  inSample: Record<Method, number>;
  /** daily walk-forward returns by method, with the SPY-calendar index of each day and the T-bill rate */
  paths: Record<Method, { g: number[]; r: number[]; rf: number[] }>;
}

function evaluateUniverse(u: Universe, cal: ReturnType<typeof calendarUniverse>, covOf: (x: Mat) => Mat, rfOf: (day: number) => number): UniverseResult | null {
  const spy = cal.find((a) => a.s === 'SPY')!;
  const series = u.symbols.map((s) => cal.find((a) => a.s === s)!);
  const maps = series.map((a) => new Map(a.d.map((d, i) => [d, a.c[i]])));
  const days: number[] = [];
  const px: number[][] = [];
  for (const d of spy.d) {
    const row = maps.map((m) => m.get(d));
    if (row.every((v) => v !== undefined)) {
      days.push(d);
      px.push(row as number[]);
    }
  }
  if (days.length < MIN_HISTORY + 252) return null;
  const rets: Mat = px.slice(1).map((row, t) => row.map((v, i) => v / px[t][i] - 1));
  const n = u.symbols.length;
  const qKey = (d: number) => dayYear(d) * 4 + Math.floor(dayMonth(d) / 3);

  const gIndex = new Map(spy.d.map((d, i) => [d, i]));
  const paths = {} as Record<Method, { g: number[]; r: number[]; rf: number[] }>;
  const oos = {} as Record<Method, PathStats>;
  const oosTest = {} as Record<Method, PathStats>;
  const inSample = {} as Record<Method, number>;
  // rebalance at the close of the first trading day of each quarter, from the history up to that day
  const targets = new Map<number, Record<Method, number[]>>();
  for (let t = MIN_HISTORY; t < rets.length; t++)
    if (t === MIN_HISTORY || qKey(days[t]) !== qKey(days[t - 1])) targets.set(t, allWeights(rets.slice(0, t), covOf));
  const full = allWeights(rets, covOf);
  for (const m of METHODS) {
    let w: number[] = [];
    let turnover = 0;
    let turnoverTest = 0;
    const out: number[] = [];
    const outDays: number[] = [];
    for (let t = MIN_HISTORY; t < rets.length; t++) {
      const target = targets.get(t)?.[m];
      if (target) {
        if (w.length) {
          const tr = target.reduce((s, v, i) => s + Math.abs(v - w[i]), 0) / 2;
          turnover += tr;
          if (days[t] >= TEST_START) turnoverTest += tr;
        }
        w = [...target];
      }
      const r = rets[t];
      let pr = 0;
      for (let i = 0; i < n; i++) pr += w[i] * r[i];
      out.push(pr);
      outDays.push(days[t]);
      w = w.map((v, i) => (v * (1 + r[i])) / (1 + pr));
    }
    const years = out.length / 252;
    const rf = outDays.map(rfOf);
    oos[m] = pathStats(out, turnover / years, rf);
    paths[m] = { g: outDays.map((d) => gIndex.get(d)!), r: out, rf };
    const ti = outDays.findIndex((d) => d >= TEST_START);
    const testRets = ti >= 0 ? out.slice(ti) : [];
    if (testRets.length > 252) oosTest[m] = pathStats(testRets, turnoverTest / (testRets.length / 252), rf.slice(ti));
    // in-sample, as the app shows it: one set of weights from the whole period, rebalanced quarterly
    const wAll = full[m];
    let wi = [...wAll];
    const ins: number[] = [];
    for (let t = MIN_HISTORY; t < rets.length; t++) {
      if (qKey(days[t]) !== qKey(days[t - 1])) wi = [...wAll];
      let pr = 0;
      for (let i = 0; i < n; i++) pr += wi[i] * rets[t][i];
      ins.push(pr);
      wi = wi.map((v, i) => (v * (1 + rets[t][i])) / (1 + pr));
    }
    inSample[m] = pathStats(ins, 0, rf).sharpe;
  }
  return { name: u.name, kind: u.kind, symbols: u.symbols, start: dayToISO(days[MIN_HISTORY]), oos, oosTest, inSample, paths };
}

function aggregate(results: UniverseResult[], key: 'oos' | 'oosTest') {
  const rs = results.filter((r) => r[key].equal);
  return Object.fromEntries(
    METHODS.map((m) => {
      const s = rs.map((r) => r[key][m]);
      return [
        m,
        {
          universes: s.length,
          sharpe: r4(avg(s.map((x) => x.sharpe))),
          sharpeMedian: r4(median(s.map((x) => x.sharpe))),
          sharpeNet: r4(avg(s.map((x) => x.sharpeNet))),
          vol: r4(avg(s.map((x) => x.vol))),
          cagr: r4(avg(s.map((x) => x.cagr))),
          maxDD: r4(avg(s.map((x) => x.maxDD))),
          turnover: r4(avg(s.map((x) => x.turnover))),
          beatsEqualSharpe: r4(avg(rs.map((r) => (r[key][m].sharpe > r[key].equal.sharpe ? 1 : 0)))),
          inSampleSharpe: key === 'oos' ? r4(avg(rs.map((r) => r.inSample[m]))) : undefined,
        },
      ];
    }),
  );
}

const PAIR_BLOCK_DAYS = 63;
const PAIR_REPS = 1000;

/**
 * Paired comparison of two covariance estimators for every method: the average across universes of the
 * difference in out-of-sample Sharpe ratio and volatility (alternative minus reference), with a 90% interval
 * from a moving-block bootstrap over calendar days. Days are resampled in blocks of a quarter on the shared
 * SPY calendar, the same days for every universe, so the interval allows both for autocorrelation and for
 * the fact that all universes live through the same markets.
 */
function pairedComparison(ref: UniverseResult[], alt: UniverseResult[], G: number, from: number) {
  const pairs = ref.map((a) => [a, alt.find((b) => b.name === a.name)] as const).filter((p): p is readonly [UniverseResult, UniverseResult] => !!p[1]);
  const out: Record<string, { universes: number; sharpe: { mean: number | null; lo90: number | null; hi90: number | null }; vol: { mean: number | null; lo90: number | null; hi90: number | null } }> = {};
  const span = G - from;
  for (const m of METHODS) {
    // prefix sums on the global calendar: count, ref r, ref r^2, alt r, alt r^2, rf
    const pre = pairs.map(([a, b]) => {
      const P = Array.from({ length: 6 }, () => new Float64Array(G + 1));
      const day = new Float64Array(G).fill(NaN);
      const rowA = new Float64Array(G);
      const rowB = new Float64Array(G);
      const rowF = new Float64Array(G);
      const pb = new Map(b.paths[m].g.map((g, i) => [g, i]));
      a.paths[m].g.forEach((g, i) => {
        const j = pb.get(g);
        if (j === undefined) return;
        day[g] = 1;
        rowA[g] = a.paths[m].r[i];
        rowB[g] = b.paths[m].r[j];
        rowF[g] = a.paths[m].rf[i];
      });
      for (let g = 0; g < G; g++) {
        const on = g >= from && day[g] === 1;
        P[0][g + 1] = P[0][g] + (on ? 1 : 0);
        P[1][g + 1] = P[1][g] + (on ? rowA[g] : 0);
        P[2][g + 1] = P[2][g] + (on ? rowA[g] ** 2 : 0);
        P[3][g + 1] = P[3][g] + (on ? rowB[g] : 0);
        P[4][g + 1] = P[4][g] + (on ? rowB[g] ** 2 : 0);
        P[5][g + 1] = P[5][g] + (on ? rowF[g] : 0);
      }
      return P;
    });
    const stat = (starts: number[] | null) => {
      let dS = 0;
      let dV = 0;
      let k = 0;
      for (const P of pre) {
        const acc = [0, 0, 0, 0, 0, 0];
        const add = (lo: number, hi: number) => {
          for (let q = 0; q < 6; q++) acc[q] += P[q][hi] - P[q][lo];
        };
        if (starts) for (const st of starts) add(st, Math.min(st + PAIR_BLOCK_DAYS, G));
        else add(from, G);
        const n = acc[0];
        if (n < 60) continue;
        const sd = (s: number, s2: number) => Math.sqrt(Math.max((s2 - (s * s) / n) / (n - 1), 1e-18)) * Math.sqrt(252);
        const vA = sd(acc[1], acc[2]);
        const vB = sd(acc[3], acc[4]);
        const rf = (acc[5] / n) * 252;
        dS += ((acc[3] / n) * 252 - rf) / vB - ((acc[1] / n) * 252 - rf) / vA;
        dV += vB - vA;
        k++;
      }
      return k ? { s: dS / k, v: dV / k, k } : null;
    };
    const point = stat(null);
    const r = rng(4242);
    const sims: { s: number; v: number }[] = [];
    const nBlocks = Math.ceil(span / PAIR_BLOCK_DAYS);
    for (let rep = 0; rep < PAIR_REPS; rep++) {
      const starts = Array.from({ length: nBlocks }, () => from + Math.floor(r() * Math.max(span - PAIR_BLOCK_DAYS + 1, 1)));
      const x = stat(starts);
      if (x) sims.push(x);
    }
    const q = (xs: number[]) => {
      const s2 = [...xs].sort((p, q2) => p - q2);
      return [s2[Math.floor(0.05 * (s2.length - 1))], s2[Math.ceil(0.95 * (s2.length - 1))]];
    };
    const [sl, sh] = q(sims.map((x) => x.s));
    const [vl, vh] = q(sims.map((x) => x.v));
    out[m] = { universes: point?.k ?? 0, sharpe: { mean: r4(point?.s ?? NaN), lo90: r4(sl), hi90: r4(sh) }, vol: { mean: r4(point?.v ?? NaN), lo90: r4(vl), hi90: r4(vh) } };
  }
  return out;
}

export function run(assets: LoadedAsset[], log: (s: string) => void, covChoice?: CovChoice) {
  const cal = calendarUniverse(assets, false);
  const rfOf = loadRiskFree();
  const universes = [...PRESETS, ...randomUniverses(assets)];
  const covs: CovChoice[] = [
    { key: 'lw', name: 'Ledoit-Wolf, full history (app default)', f: (x) => ledoitWolf(x).cov },
    { key: 'sample', name: 'Sample, full history', f: (x) => covMatrix(x) },
  ];
  if (covChoice) covs.push(covChoice);
  const out: Record<string, unknown> = {};
  const raw: Record<string, UniverseResult[]> = {};
  for (const c of covs) {
    log(`Allocation with ${c.name}`);
    const results: UniverseResult[] = [];
    for (const u of universes) {
      const r = evaluateUniverse(u, cal, c.f, rfOf);
      if (r) results.push(r);
      log(`  ${u.name}`);
    }
    raw[c.key] = results;
    out[c.key] = {
      name: c.name,
      all: aggregate(results, 'oos'),
      test: aggregate(results, 'oosTest'),
      presets: results
        .filter((r) => r.kind === 'preset')
        .map((r) => ({
          name: r.name,
          start: r.start,
          sharpe: Object.fromEntries(METHODS.map((m) => [m, r4(r.oos[m].sharpe)])),
          maxDD: Object.fromEntries(METHODS.map((m) => [m, r4(r.oos[m].maxDD)])),
        })),
      randomUniverses: results.filter((r) => r.kind === 'random').map((r) => r.symbols),
    };
  }
  const spy = cal.find((a) => a.s === 'SPY')!;
  const G = spy.d.length;
  const testFrom = spy.d.findIndex((d) => d >= TEST_START);
  const paired: Record<string, unknown> = {};
  for (const c of covs) {
    if (c.key === 'lw') continue;
    log(`Paired comparison: ${c.key} against Ledoit-Wolf`);
    paired[c.key] = { all: pairedComparison(raw.lw, raw[c.key], G, 0), test: pairedComparison(raw.lw, raw[c.key], G, testFrom) };
  }
  return {
    setup: {
      pairedVsDefault: `difference against Ledoit-Wolf (other minus Ledoit-Wolf), averaged across universes on the days both cover; 90% interval from a moving-block bootstrap over SPY trading days in ${PAIR_BLOCK_DAYS}-day blocks, the same days for every universe, ${PAIR_REPS} draws`,
      rebalance: 'quarterly, to weights computed from all history up to that day',
      minHistoryDays: MIN_HISTORY,
      riskFree: 'Sharpe ratios are measured against the 13-week Treasury bill yield (Yahoo ^IRX) day by day; max Sharpe optimizes with a fixed 2%, the app default',
      costBps: COST_BPS,
      randomUniverses: `${RANDOM_UNIVERSES} mixes of ${RANDOM_SIZE} assets drawn from those trading since 2008`,
      test: 'the same walk-forward runs restricted to 2014 on',
    },
    methods: METHOD_NAMES,
    results: out,
    pairedVsDefault: paired,
  };
}

