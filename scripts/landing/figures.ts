/**
 * Computes every figure the landing page quotes, from the bundled price snapshot,
 * with the same engine the app runs. Writes src/landing/figures.json.
 *
 *   npm run landing:figures
 *
 * The refresh-data workflow runs this after each snapshot refresh, and a test checks
 * that the figures were made from the snapshot that is committed, so the landing page
 * never quotes numbers the app would not show.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PriceSeries } from '../../src/core/series';
import { dayToISO, isoToDay } from '../../src/core/series';
import { drawdowns } from '../../src/core/metrics';
import { detectRegimes } from '../../src/core/regimes';
import { CALIBRATED_ADJUSTMENT, monteCarlo } from '../../src/core/montecarlo';
import { MARKETS } from '../../src/core/markets';
import { mean, std } from '../../src/core/stats';
import { analyze } from '../../src/lib/analysis';
import { DEFAULT_STATE, PRESETS, type AppState, type Holding } from '../../src/lib/state';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = join(root, 'public', 'data');
const load = (s: string): PriceSeries => JSON.parse(readFileSync(join(DATA, `${s}.json`), 'utf8'));
const index = JSON.parse(readFileSync(join(DATA, 'index.json'), 'utf8')) as { updated: string; assets: { s: string; from: number }[] };

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** Quoted figures keep six places, so the page rounds them once, exactly as the app does. */
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

function run(holdings: Holding[], extra: Partial<AppState> = {}) {
  const syms = [...new Set([...holdings.map((h) => h.symbol), 'SPY'])];
  const series = Object.fromEntries(syms.map((s) => [s, load(s)]));
  return analyze(series, { ...DEFAULT_STATE, holdings, benchmark: 'SPY', ...extra });
}

/* ------------------------------------------------ the 60/40 desk and the hero chart */

const sixty = run([
  { symbol: 'VTI', weight: 60 },
  { symbol: 'BND', weight: 40 },
]);
const ddP = drawdowns(sixty.portfolio.index);
const ddB = drawdowns(sixty.benchmark.index);
const days = sixty.aligned.days;

// One point a week, keeping the week's low so no trough is smoothed away.
const hero: [number, number, number][] = [];
for (let i = 0; i < days.length; i += 5) {
  const j = Math.min(days.length, i + 5);
  hero.push([days[i], r4(Math.min(...ddP.slice(i, j))), r4(Math.min(...ddB.slice(i, j)))]);
}
const L = days.length - 1;
hero.push([days[L], r4(ddP[L]), r4(ddB[L])]);

const year = (d: number) => +dayToISO(d).slice(0, 4);
/** The lowest point of a drawdown series between two years, inclusive. */
function trough(dd: number[], from: number, to: number) {
  let best = -1;
  for (let i = 0; i < days.length; i++) {
    const y = year(days[i]);
    if (y < from || y > to) continue;
    if (best < 0 || dd[i] < dd[best]) best = i;
  }
  return { day: days[best], value: r4(dd[best]) };
}
const troughs = [
  { series: 'b', label: 'SPY', ...trough(ddB, 2008, 2009) },
  { series: 'p', label: '60/40', ...trough(ddP, 2008, 2009) },
  { series: 'b', label: 'SPY', ...trough(ddB, 2020, 2020) },
  { series: 'b', label: 'SPY', ...trough(ddB, 2022, 2023) },
];

/* ------------------------------------------------ the six views, on All Weather */

const awPreset = PRESETS.find((p) => p.name === 'All Weather')!;
const aw = run(awPreset.holdings);
const n = aw.symbols.length;
let hi = { a: '', b: '', r: -2 };
for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (aw.corr[i][j] > hi.r) hi = { a: aw.symbols[i], b: aw.symbols[j], r: aw.corr[i][j] };
const hrp = aw.strategies.find((s) => s.key === 'hrp')!;
const hrpTop = hrp.weights.reduce((b, w, i) => (w > hrp.weights[b] ? i : b), 0);
const hrpLow = aw.assetStats.reduce((b, s, i) => (s.vol < aw.assetStats[b].vol ? i : b), 0);

const reg = detectRegimes(aw.benchmark.returns, DEFAULT_STATE.regimes.k, DEFAULT_STATE.regimes.window);
const volIn = (id: number) => {
  const r: number[] = [];
  reg.path.forEach((s, f) => s === id && r.push(aw.portfolio.returns[f + reg.offset]));
  return std(r.filter((x) => x != null)) * Math.sqrt(252);
};
const calm = reg.regimes[0];
const rough = reg.regimes[reg.regimes.length - 1];

const mcs = DEFAULT_STATE.mc;
const mc = monteCarlo({
  returns: aw.portfolio.returns,
  years: mcs.years,
  sims: mcs.sims,
  initial: DEFAULT_STATE.initial,
  monthlyContribution: DEFAULT_STATE.monthly,
  inflation: mcs.inflation / 100,
  target: mcs.goal,
  seed: 42,
  adjust: CALIBRATED_ADJUSTMENT,
});
const exchanges = Object.keys(MARKETS).filter((k) => k !== 'CRYPTO' && k !== 'FX').length;

/* ------------------------------------------------ sixteen funds since 2007 */

const START_2007 = isoToDay('2007-01-01');
const RIDGE_SYMBOLS = ['SPY', 'QQQ', 'IWM', 'EFA', 'VWO', 'VNQ', 'XLF', 'XLE', 'GLD', 'TLT', 'IEF', 'DBC', 'HYG', 'LQD', 'XLK', 'XLU'];
const ridges = RIDGE_SYMBOLS.map((s) => {
  const ser = load(s);
  const start = ser.d.findIndex((d) => d >= START_2007);
  const d = ser.d.slice(start);
  const dd = drawdowns(ser.c.slice(start));
  // four-week lows keep the lines calm without hiding a trough
  // (trading days are close enough to evenly spaced that the page draws them by position)
  const v: number[] = [];
  for (let i = 0; i < d.length; i += 20) v.push(Math.round(Math.min(...dd.slice(i, i + 20)) * 1000) / 1000);
  const lo = dd.reduce((b, v, i) => (v < dd[b] ? i : b), 0);
  // when the deepest fall was made good, if it was
  let back = -1;
  for (let i = lo; i < dd.length; i++) if (dd[i] >= 0) { back = i; break; }
  // the last time it was at a high
  let lastHigh = dd.length - 1;
  while (lastHigh > 0 && dd[lastHigh] < 0) lastHigh--;
  return {
    s,
    mdd: r4(dd[lo]),
    low: d[lo],
    recovered: back >= 0 ? d[back] : null,
    lastHigh: d[lastHigh],
    now: r4(dd[dd.length - 1]),
    from: d[0],
    to: d[d.length - 1],
    v,
  };
});

const out = {
  updated: index.updated,
  to: dayToISO(days[L]),
  sixty: {
    from: dayToISO(days[0]),
    to: dayToISO(days[L]),
    p: { cagr: r6(sixty.metrics.cagr), vol: r6(sixty.metrics.volatility), mdd: r6(sixty.metrics.maxDrawdown), worst: r6(sixty.metrics.worstYear) },
    b: { cagr: r6(sixty.benchmark.metrics.cagr), vol: r6(sixty.benchmark.metrics.volatility), mdd: r6(sixty.benchmark.metrics.maxDrawdown), worst: r6(sixty.benchmark.metrics.worstYear) },
    hero,
    troughs,
  },
  allWeather: {
    name: awPreset.name,
    symbols: aw.symbols,
    from: dayToISO(aw.aligned.days[0]),
    to: dayToISO(aw.aligned.days[aw.aligned.days.length - 1]),
    mdd: r6(aw.metrics.maxDrawdown),
    benchMdd: r6(aw.benchmark.metrics.maxDrawdown),
    corr: { a: hi.a, b: hi.b, r: r6(hi.r) },
    hrp: { symbol: aw.symbols[hrpTop], weight: r6(hrp.weights[hrpTop]), calmest: aw.symbols[hrpLow] },
    regimes: { rough: rough.name, roughVol: r6(volIn(rough.id)), calm: calm.name, calmVol: r6(volIn(calm.id)), roughShare: r6(rough.share), avgReturn: r6(mean(aw.portfolio.returns) * 252) },
    mc: { years: mcs.years, initial: DEFAULT_STATE.initial, median: Math.round(mc.percentiles.p50[mc.percentiles.p50.length - 1]), inflation: mcs.inflation },
  },
  exchanges,
  bundled: index.assets.length,
  earliest: dayToISO(Math.min(...index.assets.map((a) => a.from))),
  ridges,
};

writeFileSync(join(root, 'src', 'landing', 'figures.json'), JSON.stringify(out) + '\n');
const pc = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`60/40 ${out.sixty.from} to ${out.sixty.to}: ${pc(out.sixty.p.cagr)} ${pc(out.sixty.p.vol)} ${pc(out.sixty.p.mdd)} ${pc(out.sixty.p.worst)}; SPY ${pc(out.sixty.b.cagr)} ${pc(out.sixty.b.vol)} ${pc(out.sixty.b.mdd)} ${pc(out.sixty.b.worst)}`);
console.log(`All Weather: mdd ${pc(out.allWeather.mdd)} vs ${pc(out.allWeather.benchMdd)}, ${hi.a}/${hi.b} ${hi.r.toFixed(2)}, HRP ${out.allWeather.hrp.symbol} ${pc(out.allWeather.hrp.weight)}, ${rough.name} ${pc(out.allWeather.regimes.roughVol)} vs ${calm.name} ${pc(out.allWeather.regimes.calmVol)}, MC median ${out.allWeather.mc.median}`);
console.log(ridges.map((r) => `${r.s} ${pc(r.mdd)} low ${dayToISO(r.low)} back ${r.recovered ? dayToISO(r.recovered) : 'no'} lastHigh ${dayToISO(r.lastHigh)}`).join('\n'));
