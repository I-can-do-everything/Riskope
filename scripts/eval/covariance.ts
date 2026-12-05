/**
 * Covariance estimation. At monthly origins, random 15-asset baskets are drawn from
 * the assets with at least three years of history. Each estimator sees only data
 * up to the origin and predicts next month's volatility of every asset, of the
 * equal-weight basket and of a random long-only mix; the minimum-variance portfolio
 * it implies is then held for the month and its realized volatility recorded.
 *
 * Split: the alternative's settings are chosen on origins before 2014 and judged on
 * origins from 2014 on.
 */
import { covMatrix, ledoitWolf, rng, type Mat } from '../../src/core/stats';
import { ewmaCovariance, EWMA_WINDOW, shrinkToConstantCorrelation } from '../../src/core/covariance';
import { minVariance } from '../../src/core/optimize';
import { isoToDay } from '../../src/core/series';
import type { LoadedAsset } from './data';
import { calendarUniverse } from './data';
import { avg, blockBootstrapCI, r4 } from './scoring';

const H = 21;
const STEP = 21;
const BASKET = 15;
const BASKETS_PER_ORIGIN = 6;
const MIN_HISTORY = 756;
const TEST_START = isoToDay('2014-01-01');

type Estimator = (rows: Mat) => Mat;

interface Case {
  day: number;
  split: 'val' | 'test';
  /** estimation rows (common history up to the origin) and next-month rows */
  past: Mat;
  next: Mat;
  mix: number[];
}

/** QLIKE loss of a variance forecast h for a realized variance proxy s (Patton, 2011). */
const qlike = (s: number, h: number) => s / h - Math.log(s / h) - 1;

function realizedVar(next: Mat, w: number[]): number {
  let s = 0;
  for (const r of next) {
    let p = 0;
    for (let i = 0; i < w.length; i++) p += w[i] * r[i];
    s += p * p;
  }
  return s / next.length;
}

const quad = (S: Mat, w: number[]) => {
  let v = 0;
  for (let i = 0; i < w.length; i++) for (let j = 0; j < w.length; j++) v += w[i] * w[j] * S[i][j];
  return v;
};

function buildCases(assets: LoadedAsset[]): Case[] {
  const cal = calendarUniverse(assets, false);
  const spy = cal.find((a) => a.s === 'SPY')!;
  const days = spy.d;
  // returns on the SPY calendar; NaN where the asset has no price on both days
  const idx = new Map(days.map((d, i) => [d, i]));
  const rets = cal.map((a) => {
    const r = new Float64Array(days.length).fill(NaN);
    for (let i = 1; i < a.d.length; i++) {
      const t = idx.get(a.d[i])!;
      const tp = idx.get(a.d[i - 1])!;
      if (t === tp + 1) r[t] = a.c[i] / a.c[i - 1] - 1;
    }
    return r;
  });
  const first = rets.map((r) => r.findIndex((v) => Number.isFinite(v)));
  const r = rng(2024);
  const cases: Case[] = [];
  for (let t = MIN_HISTORY + 1; t + H < days.length; t += STEP) {
    const eligible = cal.map((_, i) => i).filter((i) => first[i] >= 0 && first[i] <= t - MIN_HISTORY);
    if (eligible.length < BASKET) continue;
    for (let b = 0; b < BASKETS_PER_ORIGIN; b++) {
      const pool = [...eligible];
      const pick: number[] = [];
      while (pick.length < BASKET) pick.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
      const start = Math.max(...pick.map((i) => first[i]));
      const rowsOf = (from: number, to: number) => {
        const out: Mat = [];
        for (let s = from; s < to; s++) {
          const row = pick.map((i) => rets[i][s]);
          if (row.every(Number.isFinite)) out.push(row);
        }
        return out;
      };
      const past = rowsOf(start, t + 1);
      const next = rowsOf(t + 1, t + 1 + H);
      if (next.length < H - 3 || past.length < MIN_HISTORY - 20) continue;
      const raw = pick.map(() => -Math.log(Math.max(r(), 1e-12)));
      const tot = raw.reduce((a, v) => a + v, 0);
      // validation cases must be scored on days before the test period starts; cases whose next month
      // straddles 2014-01-01 are left out as a gap (the random draws above still happen, so the test cases
      // and their baskets do not depend on this rule)
      const split = days[t] >= TEST_START ? 'test' : days[t + H] < TEST_START ? 'val' : null;
      if (split) cases.push({ day: days[t], split, past, next, mix: raw.map((v) => v / tot) });
    }
  }
  return cases;
}

interface CaseScore {
  assetQ: number;
  assetLog: number;
  ewQ: number;
  mixQ: number;
  ewBias: number;
  /** realized daily variance of the minimum-variance portfolio over the next month */
  mvVar?: number;
}

function scoreCase(c: Case, S: Mat, withMinVar: boolean): CaseScore {
  const p = S.length;
  let aq = 0;
  let al = 0;
  for (let i = 0; i < p; i++) {
    const e = new Array(p).fill(0);
    e[i] = 1;
    const s = realizedVar(c.next, e);
    aq += qlike(Math.max(s, 1e-10), S[i][i]) / p;
    al += Math.abs(0.5 * Math.log(S[i][i] / Math.max(s, 1e-10))) / p;
  }
  const ew = new Array(p).fill(1 / p);
  const sEw = Math.max(realizedVar(c.next, ew), 1e-10);
  const out: CaseScore = {
    assetQ: aq,
    assetLog: al,
    ewQ: qlike(sEw, quad(S, ew)),
    mixQ: qlike(Math.max(realizedVar(c.next, c.mix), 1e-10), quad(S, c.mix)),
    ewBias: 0.5 * Math.log(quad(S, ew) / sEw),
  };
  if (withMinVar) {
    const w = minVariance(S.map((row) => row.map((v) => v * 252)));
    out.mvVar = realizedVar(c.next, w);
  }
  return out;
}

function summarize(scores: CaseScore[], cases: Case[], ref?: CaseScore[]) {
  const mv = scores.filter((s) => s.mvVar != null).map((s) => s.mvVar!);
  const res: Record<string, unknown> = {
    n: scores.length,
    assetQlike: r4(avg(scores.map((s) => s.assetQ))),
    assetLogError: r4(avg(scores.map((s) => s.assetLog))),
    ewQlike: r4(avg(scores.map((s) => s.ewQ))),
    mixQlike: r4(avg(scores.map((s) => s.mixQ))),
    ewBias: r4(avg(scores.map((s) => s.ewBias))),
    minVarVol: mv.length ? r4(Math.sqrt(avg(mv) * 252)) : null,
  };
  if (ref && mv.length) {
    // paired difference in realized min-variance volatility vs the reference, per origin date
    const dates = [...new Set(cases.map((c) => c.day))];
    const per = dates.map((d) => {
      const ix = cases.map((c, i) => (c.day === d ? i : -1)).filter((i) => i >= 0);
      return Math.sqrt(avg(ix.map((i) => scores[i].mvVar!)) * 252) - Math.sqrt(avg(ix.map((i) => ref[i].mvVar!)) * 252);
    });
    const ci = blockBootstrapCI(per, 6);
    res.minVarVolDiffVsApp = { mean: r4(avg(per)), lo90: r4(ci[0]), hi90: r4(ci[1]) };
  }
  return res;
}

export function run(assets: LoadedAsset[], log: (s: string) => void) {
  log('Covariance: building baskets');
  const cases = buildCases(assets);
  const val = cases.filter((c) => c.split === 'val');
  const test = cases.filter((c) => c.split === 'test');
  log(`  ${cases.length} basket-months (${val.length} validation, ${test.length} test)`);

  const lastN = (rows: Mat, n: number) => rows.slice(Math.max(0, rows.length - n));
  // tune the EWMA decay and the constant-correlation shrinkage on validation, by QLIKE
  const lambdas = [0.9, 0.92, 0.94, 0.96, 0.97, 0.98, 0.99];
  const deltas = [0, 0.1, 0.2, 0.3, 0.5];
  const grid: { lambda: number; delta: number; loss: number }[] = [];
  for (const lambda of lambdas) {
    const ew = val.map((c) => ewmaCovariance(lastN(c.past, EWMA_WINDOW), lambda));
    for (const delta of deltas) {
      const sc = val.map((c, i) => scoreCase(c, shrinkToConstantCorrelation(ew[i], delta), false));
      grid.push({ lambda, delta, loss: avg(sc.map((s) => (s.assetQ + s.ewQ + s.mixQ) / 3)) });
    }
  }
  grid.sort((a, b) => a.loss - b.loss);
  const best = grid[0];
  log(`  best on validation: lambda ${best.lambda}, shrinkage ${best.delta}`);

  const estimators: { key: string; name: string; f: Estimator }[] = [
    { key: 'lw', name: 'Ledoit-Wolf, full history (app default)', f: (x) => ledoitWolf(x).cov },
    { key: 'sample', name: 'Sample, full history (app option)', f: (x) => covMatrix(x) },
    { key: 'sample1y', name: 'Sample, last year', f: (x) => covMatrix(lastN(x, 252)) },
    { key: 'lw1y', name: 'Ledoit-Wolf, last year', f: (x) => ledoitWolf(lastN(x, 252)).cov },
    { key: 'ewma94', name: 'EWMA, decay 0.94 (RiskMetrics)', f: (x) => ewmaCovariance(lastN(x, EWMA_WINDOW), 0.94) },
    { key: 'ewma97', name: 'EWMA, decay 0.97', f: (x) => ewmaCovariance(lastN(x, EWMA_WINDOW), 0.97) },
    {
      key: 'ewmacc',
      name: `EWMA ${best.lambda} shrunk ${Math.round(best.delta * 100)}% toward constant correlation (tuned on validation)`,
      f: (x) => shrinkToConstantCorrelation(ewmaCovariance(lastN(x, EWMA_WINDOW), best.lambda), best.delta),
    },
  ];
  const scored: Record<string, CaseScore[]> = {};
  for (const e of estimators) {
    scored[e.key] = cases.map((c) => scoreCase(c, e.f(c.past), true));
    log(`  scored ${e.key}`);
  }
  const pick = (set: 'val' | 'test') => {
    const ix = cases.map((c, i) => (c.split === set ? i : -1)).filter((i) => i >= 0);
    const cs = ix.map((i) => cases[i]);
    return Object.fromEntries(
      estimators.map((e) => [e.key, summarize(ix.map((i) => scored[e.key][i]), cs, e.key === 'lw' ? undefined : ix.map((i) => scored.lw[i]))]),
    );
  };
  return {
    setup: {
      horizonDays: H,
      originEveryDays: STEP,
      basketSize: BASKET,
      basketsPerOrigin: BASKETS_PER_ORIGIN,
      minHistoryDays: MIN_HISTORY,
      validation: 'origins whose next 21 trading days ended before 2014-01-01 (origins that straddle it are left out)',
      test: 'origins on or after 2014-01-01',
      cases: { validation: val.length, test: test.length },
      selection: 'lowest average validation QLIKE over single assets, the equal-weight basket and a random mix',
    },
    chosen: { lambda: best.lambda, delta: best.delta },
    grid: grid.map((g) => ({ ...g, loss: r4(g.loss) })),
    estimators: estimators.map((e) => ({ key: e.key, name: e.name })),
    validation: pick('val'),
    test: pick('test'),
  };
}
