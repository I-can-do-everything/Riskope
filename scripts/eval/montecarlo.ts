/**
 * Monte Carlo calibration. At quarterly origins, each method forecasts the
 * distribution of the next 252 trading days' log return from all history up to
 * the origin; the forecast is scored against what happened.
 *
 * Split: settings of the alternative are chosen on origins whose outcome ended
 * before 2014 (validation) and judged only on origins from 2014 on (test).
 */
import { adjustReturns, monteCarlo, NO_ADJUSTMENT, priorFor, type ReturnAdjustment } from '../../src/core/montecarlo';
import { isoToDay, dayToISO } from '../../src/core/series';
import { rng } from '../../src/core/stats';
import type { CalendarAsset } from './data';
import { avg, blockBootstrapCI, crpsNormal, crpsSorted, normInv, pinball, QUANTILES, r4, sortedQuantile } from './scoring';

const H = 252;
const STEP = 63;
const MIN_HISTORY = 756;
const SIMS = 1000;
const BLOCKS = [1, 5, 21, 63, 126] as const;
/** Fixed yearly log-return priors, and risk-based ones (2% cash plus a Sharpe ratio times volatility). */
const PRIORS: { priorDrift: number; priorSharpe: number | null }[] = [
  ...[0, 0.03, 0.05, 0.07, 0.09].map((priorDrift) => ({ priorDrift, priorSharpe: null })),
  ...[0, 0.1, 0.2, 0.3, 0.4, 0.5].map((priorSharpe) => ({ priorDrift: 0.02, priorSharpe })),
];
/** Bands are read as probabilities, so the chosen setting must keep them honest on validation. */
const COVER_TOL = { c90: 0.03, c50: 0.05 };
const VAL_END = isoToDay('2014-01-01');
const TEST_START = isoToDay('2014-01-01');
/** Block length, in quarters, of the bootstrap for paired differences: longer than the one-year overlap. */
const DIFF_BLOCK_QUARTERS = 5;

interface Origin {
  sym: string;
  cls: string;
  day: number;
  split: 'val' | 'test' | 'gap';
  y: number;
  n: number;
  /** mean, long-run variance and EWMA variance of daily log returns up to the origin */
  m: number;
  longVar: number;
  nowVar: number;
  /** sorted bootstrap sums of demeaned log returns, by block length */
  sums: Record<number, Float32Array>;
  /** the app's own monteCarlo() finals, as log growth, sorted */
  app: Float64Array;
}

function bootstrapSums(e: Float64Array, L: number, seed: number): Float32Array {
  const r = rng(seed);
  const n = e.length;
  const p = 1 / L;
  const out = new Float32Array(SIMS);
  for (let s = 0; s < SIMS; s++) {
    let idx = Math.floor(r() * n);
    let tot = 0;
    for (let d = 0; d < H; d++) {
      if (d > 0) {
        if (r() < p) idx = Math.floor(r() * n);
        else idx = (idx + 1) % n;
      }
      tot += e[idx];
    }
    out[s] = tot;
  }
  return out.sort();
}

function buildOrigins(assets: CalendarAsset[], log: (s: string) => void): Origin[] {
  const out: Origin[] = [];
  let seed = 1000;
  for (const a of assets) {
    const l = new Float64Array(a.c.length - 1);
    for (let i = 1; i < a.c.length; i++) l[i - 1] = Math.log(a.c[i] / a.c[i - 1]);
    let count = 0;
    for (let t = MIN_HISTORY; t + H < a.c.length; t += STEP) {
      const hist = l.subarray(0, t);
      const n = hist.length;
      let m = 0;
      for (const v of hist) m += v / n;
      const e = new Float64Array(n);
      let ss = 0;
      for (let i = 0; i < n; i++) {
        e[i] = hist[i] - m;
        ss += e[i] * e[i];
      }
      let v = 0;
      const seedN = Math.min(n, 252);
      for (let i = 0; i < seedN; i++) v += (e[i] * e[i]) / seedN;
      for (let i = 0; i < n; i++) v = 0.94 * v + 0.06 * e[i] * e[i];
      const day = a.d[t];
      const endDay = a.d[t + H];
      const split = endDay < VAL_END ? 'val' : day >= TEST_START ? 'test' : 'gap';
      seed++;
      const sums: Record<number, Float32Array> = {};
      for (const L of BLOCKS) sums[L] = bootstrapSums(e, L, seed * 7 + L);
      const simple = Array.from(hist, (x) => Math.expm1(x));
      const mc = monteCarlo({ returns: simple, years: 1, sims: SIMS, initial: 1, monthlyContribution: 0, seed });
      const app = Float64Array.from(mc.finals, (f) => Math.log(f)).sort();
      out.push({ sym: a.s, cls: a.k, day, split, y: Math.log(a.c[t + H] / a.c[t]), n, m, longVar: ss / (n - 1), nowVar: v, sums, app });
      count++;
    }
    log(`  ${a.s}: ${count} origins`);
  }
  return out;
}

interface Config extends ReturnAdjustment {
  block: (typeof BLOCKS)[number];
}

/** Drift and scale exactly as src/core/montecarlo.adjustReturns computes them. */
function driftScale(o: Origin, c: ReturnAdjustment): { drift: number; scale: number } {
  const years = o.n / 252;
  const w = c.shrinkYears > 0 ? years / (years + c.shrinkYears) : 1;
  const drift = w * o.m + ((1 - w) * priorFor(c, o.longVar)) / 252;
  let scale = 1;
  if (c.volPersistence != null) {
    const phi = c.volPersistence;
    const g = (1 - Math.pow(phi, H)) / (H * (1 - phi));
    scale = Math.sqrt(Math.max(o.longVar + (o.nowVar - o.longVar) * g, 1e-12) / o.longVar);
  }
  return { drift, scale };
}

interface Score {
  crps: number;
  pin: number;
  /** 1 when the outcome fell below each of the five quantiles */
  below: number[];
}

function scoreSample(sorted: ArrayLike<number>, y: number): Score {
  const qs = QUANTILES.map((q) => sortedQuantile(sorted, q));
  return { crps: crpsSorted(sorted, y), pin: avg(QUANTILES.map((q, i) => pinball(q, qs[i], y))), below: qs.map((v) => (y < v ? 1 : 0)) };
}

function scoreConfig(o: Origin, c: Config, buf: Float64Array): Score {
  const { drift, scale } = driftScale(o, c);
  const s = o.sums[c.block];
  for (let i = 0; i < s.length; i++) buf[i] = H * drift + scale * s[i];
  return scoreSample(buf, o.y);
}

function scoreGaussian(o: Origin): Score {
  const mu = H * o.m;
  const sd = Math.sqrt(H * o.longVar);
  const qs = QUANTILES.map((q) => mu + sd * normInv(q));
  return { crps: crpsNormal(mu, sd, o.y), pin: avg(QUANTILES.map((q, i) => pinball(q, qs[i], o.y))), below: qs.map((v) => (o.y < v ? 1 : 0)) };
}

function summarize(scores: Score[], origins: Origin[]) {
  const below = QUANTILES.map((_, k) => avg(scores.map((s) => s.below[k])));
  return {
    n: scores.length,
    crps: r4(avg(scores.map((s) => s.crps))),
    pinball: r4(avg(scores.map((s) => s.pin))),
    below: below.map(r4),
    cover50: r4(below[3] - below[1]),
    cover90: r4(below[4] - below[0]),
    assets: new Set(origins.map((o) => o.sym)).size,
  };
}

export function runMonteCarlo(assets: CalendarAsset[], log: (s: string) => void) {
  log('Monte Carlo: building forecasts');
  const origins = buildOrigins(assets, log);
  const val = origins.filter((o) => o.split === 'val');
  const test = origins.filter((o) => o.split === 'test');
  log(`  ${origins.length} forecasts (${val.length} validation, ${test.length} test)`);
  const buf = new Float64Array(SIMS);

  // ---- tune the alternative on validation origins only ----
  const grid: Config[] = [];
  for (const block of BLOCKS)
    for (const shrinkYears of [0, 2, 5, 10, 20, 50, 100, 200, 1000])
      for (const prior of shrinkYears === 0 ? [PRIORS[0]] : PRIORS)
        for (const volPersistence of [null, 0.98, 0.99, 0.995, 0.998]) grid.push({ block, shrinkYears, ...prior, volPersistence });
  const tunedAll = grid
    .map((c) => {
      const sc = val.map((o) => scoreConfig(o, c, buf));
      const b = QUANTILES.map((_, k) => avg(sc.map((x) => x.below[k])));
      return { c, crps: avg(sc.map((x) => x.crps)), c90: b[4] - b[0], c50: b[3] - b[1] };
    })
    .sort((a, b) => a.crps - b.crps);
  const honest = tunedAll.filter((t) => Math.abs(t.c90 - 0.9) <= COVER_TOL.c90 && Math.abs(t.c50 - 0.5) <= COVER_TOL.c50);
  const tuned = honest.length ? honest : tunedAll;
  const best = tuned[0].c;
  const bestOf = (f: (c: Config) => boolean) => (tuned.find((t) => f(t.c)) ?? tunedAll.find((t) => f(t.c))!).c;
  const driftOnly = bestOf((c) => c.block === 21 && c.volPersistence == null);
  const volOnly = bestOf((c) => c.block === 21 && c.shrinkYears === 0);
  log(`  best on validation: ${JSON.stringify(best)} (CRPS ${tuned[0].crps.toFixed(4)})`);

  const current: Config = { block: 21, ...NO_ADJUSTMENT };
  const methods: { key: string; name: string; score: (o: Origin) => Score; config?: Config }[] = [
    { key: 'app', name: 'Current app method (block bootstrap, 21-day blocks)', score: (o) => scoreSample(o.app, o.y) },
    { key: 'iid', name: 'Plain bootstrap (single days)', score: (o) => scoreConfig(o, { ...current, block: 1 }, buf), config: { ...current, block: 1 } },
    { key: 'block63', name: 'Block bootstrap, 63-day blocks', score: (o) => scoreConfig(o, { ...current, block: 63 }, buf), config: { ...current, block: 63 } },
    { key: 'gaussian', name: 'Normal distribution', score: scoreGaussian },
    { key: 'drift', name: 'Block bootstrap with a shrunk average return', score: (o) => scoreConfig(o, driftOnly, buf), config: driftOnly },
    { key: 'vol', name: 'Block bootstrap scaled to current volatility', score: (o) => scoreConfig(o, volOnly, buf), config: volOnly },
    { key: 'calibrated', name: 'Calibrated bootstrap (both adjustments, tuned on validation)', score: (o) => scoreConfig(o, best, buf), config: best },
  ];

  // sanity check: the fast bootstrap matches the app's simulator in distribution
  const parity = avg(origins.map((o) => Math.abs(scoreConfig(o, current, buf).crps - scoreSample(o.app, o.y).crps)));

  const bySplit = (set: Origin[]) =>
    Object.fromEntries(methods.map((m) => [m.key, summarize(set.map(m.score), set)]));
  const classes = [...new Set(origins.map((o) => o.cls))];
  const byClassTest = Object.fromEntries(
    classes.map((k) => {
      const set = test.filter((o) => o.cls === k);
      return [k, Object.fromEntries(['app', 'calibrated', 'gaussian'].map((key) => [key, summarize(set.map(methods.find((m) => m.key === key)!.score), set)]))];
    }),
  );

  // Paired CRPS difference vs the app method on test. Assets start on different days, so origins fall on
  // about a thousand distinct dates; they are grouped by calendar quarter of the origin (48 points) and the
  // interval comes from a moving-block bootstrap over quarters. Each forecast looks 252 trading days ahead,
  // so a forecast made in quarter q shares outcome days with those made up to four quarters later: blocks of
  // five quarters keep that whole overlap inside one block.
  const quarterOf = (day: number) => {
    const iso = dayToISO(day);
    return Number(iso.slice(0, 4)) * 4 + Math.floor((Number(iso.slice(5, 7)) - 1) / 3);
  };
  const diffCI = (key: string, set: Origin[] = test) => {
    const m = methods.find((x) => x.key === key)!;
    const byQuarter = new Map<number, number[]>();
    for (const o of set) {
      const q = quarterOf(o.day);
      if (!byQuarter.has(q)) byQuarter.set(q, []);
      byQuarter.get(q)!.push(m.score(o).crps - scoreSample(o.app, o.y).crps);
    }
    const perQuarter = [...byQuarter.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => avg(v));
    const ci = blockBootstrapCI(perQuarter, DIFF_BLOCK_QUARTERS);
    const perForecast = set.map((o) => m.score(o).crps - scoreSample(o.app, o.y).crps);
    return {
      mean: r4(avg(perQuarter)),
      lo90: r4(ci[0]),
      hi90: r4(ci[1]),
      quarters: perQuarter.length,
      quartersBetter: perQuarter.filter((x) => x < 0).length,
      meanPerForecast: r4(avg(perForecast)),
      n: set.length,
    };
  };

  // Funds and portfolios (what the app forecasts) apart from single stocks and crypto, whose gain is larger
  // and whose list was picked from names that are large today, so survivorship weighs on that part.
  const GROUPS: { key: string; name: string; classes: string[] }[] = [
    { key: 'fundsPortfolios', name: 'Funds and portfolios', classes: ['US equity ETF', 'Sector ETF', 'Intl equity', 'Bonds', 'Commodities and real assets', 'Portfolio'] },
    { key: 'portfolios', name: 'Preset portfolios', classes: ['Portfolio'] },
    { key: 'bonds', name: 'Bond funds', classes: ['Bonds'] },
    { key: 'stocksCrypto', name: 'Single stocks and crypto', classes: ['Stocks', 'Crypto'] },
  ];
  const calMethod = methods.find((m) => m.key === 'calibrated')!;
  const appMethod = methods.find((m) => m.key === 'app')!;
  const testByGroup = GROUPS.map((g) => {
    const set = test.filter((o) => g.classes.includes(o.cls));
    return {
      key: g.key,
      name: g.name,
      app: summarize(set.map(appMethod.score), set),
      calibrated: summarize(set.map(calMethod.score), set),
      diff: diffCI('calibrated', set),
    };
  });

  // by year of origin for the app and the calibrated method (test and validation)
  const years = [...new Set(origins.map((o) => Number(dayToISO(o.day).slice(0, 4))))].sort();
  const byYear = years.map((yr) => {
    const set = origins.filter((o) => o.split !== 'gap' && Number(dayToISO(o.day).slice(0, 4)) === yr);
    const app = set.map((o) => scoreSample(o.app, o.y));
    const cal = set.map((o) => scoreConfig(o, best, buf));
    return {
      year: yr,
      n: set.length,
      appCover90: r4(avg(app.map((s) => s.below[4] - s.below[0]))),
      calCover90: r4(avg(cal.map((s) => s.below[4] - s.below[0]))),
      appCrps: r4(avg(app.map((s) => s.crps))),
      calCrps: r4(avg(cal.map((s) => s.crps))),
    };
  }).filter((r) => r.n > 0);

  return {
    setup: {
      horizonDays: H,
      originEveryDays: STEP,
      minHistoryDays: MIN_HISTORY,
      sims: SIMS,
      validation: 'origins whose 1-year outcome ended before 2014-01-01',
      test: 'origins on or after 2014-01-01',
      forecasts: { all: origins.length, validation: val.length, test: test.length },
      fastSimulatorParityCrps: r4(parity),
      gridSize: grid.length,
      configsWithHonestBands: honest.length,
      selection: 'lowest validation CRPS among settings whose validation 90% band covered 87-93% and 50% band 45-55% of outcomes',
      pairedInterval: `paired CRPS differences averaged per calendar quarter of the origin, 90% moving-block bootstrap over quarters with ${DIFF_BLOCK_QUARTERS}-quarter blocks`,
    },
    chosen: best,
    driftOnly,
    volOnly,
    methods: methods.map((m) => ({ key: m.key, name: m.name, config: m.config ?? null })),
    validation: bySplit(val),
    test: bySplit(test),
    testByClass: byClassTest,
    testDiffVsApp: Object.fromEntries(methods.filter((m) => m.key !== 'app').map((m) => [m.key, diffCI(m.key)])),
    testByGroup,
    byYear,
    topValidation: tuned.slice(0, 5).map((t) => ({ ...t.c, crps: r4(t.crps), c90: r4(t.c90), c50: r4(t.c50) })),
    topValidationUnconstrained: tunedAll.slice(0, 5).map((t) => ({ ...t.c, crps: r4(t.crps), c90: r4(t.c90), c50: r4(t.c50) })),
  };
}

/** Exposed for the unit test: the eval's drift and scale must equal the app's adjustReturns. */
export function checkAdjustParity(returns: number[], c: ReturnAdjustment) {
  const l = returns.map((r) => Math.log1p(r));
  const n = l.length;
  const m = l.reduce((a, b) => a + b, 0) / n;
  const e = l.map((v) => v - m);
  const longVar = e.reduce((a, v) => a + v * v, 0) / (n - 1);
  let v = 0;
  const seedN = Math.min(n, 252);
  for (let i = 0; i < seedN; i++) v += (e[i] * e[i]) / seedN;
  for (let i = 0; i < n; i++) v = 0.94 * v + 0.06 * e[i] * e[i];
  const fake = { n, m, longVar, nowVar: v } as Origin;
  return { evalSide: driftScale(fake, c), appSide: adjustReturns(returns, c, H) };
}
