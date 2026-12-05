/**
 * Plain-language findings from the evaluation harness (npm run eval). The numbers come
 * straight from the committed results in src/data/evaluation, so a rerun of the
 * evaluation updates every note in the app.
 */
import mcJson from '../data/evaluation/montecarlo.json';
import covJson from '../data/evaluation/covariance.json';
import allocJson from '../data/evaluation/allocation.json';
import regJson from '../data/evaluation/regimes.json';
import uniJson from '../data/evaluation/universe.json';
import { num, pct } from './format';

export interface McSplit {
  n: number;
  crps: number;
  pinball: number;
  below: number[];
  cover50: number;
  cover90: number;
  assets: number;
}
export interface McResults {
  setup: { forecasts: { all: number; validation: number; test: number }; selection: string; gridSize: number; configsWithHonestBands: number };
  chosen: Record<string, number | null>;
  methods: { key: string; name: string }[];
  validation: Record<string, McSplit>;
  test: Record<string, McSplit>;
  testByClass: Record<string, Record<string, McSplit>>;
  testDiffVsApp: Record<string, McDiff>;
  testByGroup: { key: string; name: string; app: McSplit; calibrated: McSplit; diff: McDiff }[];
}
export interface McDiff {
  mean: number;
  lo90: number;
  hi90: number;
  quarters?: number;
  quartersBetter?: number;
}
export interface CovSplit {
  n: number;
  assetQlike: number;
  assetLogError: number;
  ewQlike: number;
  mixQlike: number;
  ewBias: number;
  minVarVol: number;
  minVarVolDiffVsApp?: { mean: number; lo90: number; hi90: number };
}
export interface CovResults {
  setup: { cases: { validation: number; test: number }; basketSize: number };
  chosen: { lambda: number; delta: number };
  estimators: { key: string; name: string }[];
  validation: Record<string, CovSplit>;
  test: Record<string, CovSplit>;
}
export interface AllocStats {
  universes: number;
  sharpe: number;
  sharpeNet: number;
  vol: number;
  cagr: number;
  maxDD: number;
  turnover: number;
  beatsEqualSharpe: number;
  inSampleSharpe?: number;
}
export interface PairedDiff {
  universes: number;
  sharpe: { mean: number; lo90: number; hi90: number };
  vol: { mean: number; lo90: number; hi90: number };
}
export interface AllocResults {
  methods: Record<string, string>;
  pairedVsDefault?: Record<string, { all: Record<string, PairedDiff>; test: Record<string, PairedDiff> }>;
  results: Record<string, { name: string; all: Record<string, AllocStats>; test: Record<string, AllocStats>; presets: { name: string; start: string; sharpe: Record<string, number> }[] }>;
}
export interface RegSplit {
  observations: number;
  llPerObs: { hmm: number; gaussian: number; var1: number };
  hmmBeatsGaussianShare: number;
  meanRunDays: number;
  switchesPerYear: number;
  impliedDurationDays: number;
  hindsightDisagreement: number;
  volCalls: number;
  spearman: { hmm: number; regimeLabel: number; trailing21d: number; ewma: number };
  hitRate: { hmm: number; trailing21d: number; ewma: number };
  topRegimeHighVolShare: number;
}
export interface RegResults {
  setup: { assets: string[] };
  configs: Record<string, { k: number; window: number; validation: RegSplit; test: RegSplit }>;
}

export const EVAL = {
  montecarlo: mcJson as unknown as McResults,
  covariance: covJson as unknown as CovResults,
  allocation: allocJson as unknown as AllocResults,
  regimes: regJson as unknown as RegResults,
  universe: uniJson as { generated: string; period: string[]; assets: { s: string; k: string }[] },
};

const mc = EVAL.montecarlo;
const cov = EVAL.covariance;
const alloc = EVAL.allocation.results.lw;
const reg = EVAL.regimes.configs.k3w21;

export const universeSize = EVAL.universe.assets.length;

/** Monte Carlo test results by group (funds and portfolios, presets, bonds, stocks and crypto). */
export const mcGroup = Object.fromEntries((mc.testByGroup ?? []).map((g) => [g.key, g])) as Record<'fundsPortfolios' | 'portfolios' | 'bonds' | 'stocksCrypto', McResults['testByGroup'][number]>;

/** How far the raw sample estimate's walk-forward results were from Ledoit-Wolf's, over all optimizers. */
const sampleVsLw = Object.values(EVAL.allocation.pairedVsDefault?.sample?.all ?? {});
export const lwVsSample = {
  maxSharpe: Math.max(0, ...sampleVsLw.map((d) => Math.abs(d.sharpe.mean))),
  maxVolPp: Math.max(0, ...sampleVsLw.map((d) => Math.abs(d.vol.mean) * 100)),
};

/** Relative change, as a positive share, of b against a. */
const better = (a: number, b: number) => (a - b) / a;

export const NOTES = {
  montecarlo: {
    calibrated: `In ${mc.test.calibrated.n.toLocaleString()} one-year forecasts made from 2014 on for ${mc.test.calibrated.assets} assets and portfolios, each using only the history available at the time, the 90% band held the actual result ${pct(mc.test.calibrated.cover90, 0)} of the time and the middle band ${pct(mc.test.calibrated.cover50, 0)}. For funds and portfolios, the kind of series this tab forecasts, the 90% band held ${pct(mcGroup.fundsPortfolios.calibrated.cover90, 0)}, but only ${pct(mcGroup.portfolios.calibrated.cover90, 0)} for the preset portfolios and ${pct(mcGroup.bonds.calibrated.cover90, 0)} for bond funds, so read the outer band as a little too narrow for those. Its forecasts were ${mcGroup.fundsPortfolios.diff.mean < 0 ? 'slightly sharper' : 'no sharper'} than resampling the history as it is, by a margin too small to rule out chance. Bands beyond one year cannot be checked the same way, because there are too few separate decades of data.`,
    history: `Resampling the history as it is held the actual one-year result inside its 90% band ${pct(mc.test.app.cover90, 0)} of the time in forecasts made from 2014 on, but only ${pct(mc.validation.app.cover90, 0)} in the years that include 2008, when the past was calmer than what followed. It also carries a lucky or unlucky past average straight into the future, which the calibrated setting tempers.`,
  },
  covariance: `In ${cov.setup.cases.test.toLocaleString()} random ${cov.setup.basketSize}-asset baskets tested month by month since 2014, the recent estimate cut the error of next month’s volatility forecast by ${pct(better(cov.test.lw.assetQlike, cov.test.ewmacc.assetQlike), 0)} against the shrunk one. For choosing weights it is the wrong tool: rebuilt each quarter from it, minimum variance traded ${pct(EVAL.allocation.results.ewma?.all.minvar.turnover, 0)} of the portfolio a year instead of ${pct(alloc.all.minvar.turnover, 0)}, and every method’s Sharpe ratio fell. The shrunk estimate, the default, and the raw sample gave nearly the same results: their Sharpe ratios differed by at most ${num(lwVsSample.maxSharpe, 2)} and their volatility by at most ${num(lwVsSample.maxVolPp, 1)} percentage points.`,
  regimes: `The regimes describe the past well but forecast little on their own. Across ${EVAL.regimes.setup.assets.length} markets since 2014, the regime the model reported in real time ranked next month’s volatility with a rank correlation of ${num(reg.test.spearman.regimeLabel)}, while simply looking at the last month’s volatility reached ${num(reg.test.spearman.trailing21d)}. About ${pct(reg.test.hindsightDisagreement, 0)} of past days get a different label once later data is known, so the coloured history looks cleaner than it did at the time.`,
  optimizeBanner: `Fitted on the whole period and tested on the same days, max Sharpe showed an average Sharpe ratio of ${num(alloc.all.maxsharpe.inSampleSharpe)} across ${alloc.all.maxsharpe.universes} test portfolios. Rebalanced every quarter using only past data, it delivered ${num(alloc.all.maxsharpe.sharpe)}, and equal weight delivered ${num(alloc.all.equal.sharpe)}. The methods that ignore return estimates kept close to their backtests and gave lower volatility and shallower drawdowns, but not a higher Sharpe ratio.`,
  strategy: (key: string): string | null => {
    const s = alloc.all[key];
    if (!s || key === 'current') return null;
    const base = `Out of sample: Sharpe ${num(s.sharpe)}, volatility ${pct(s.vol, 0)}, worst drawdown ${pct(s.maxDD, 0)}`;
    if (key === 'equal') return `${base}. The benchmark the others are measured against.`;
    return `${base}, a higher Sharpe than equal weight in ${pct(s.beatsEqualSharpe, 0)} of ${s.universes} portfolios.`;
  },
};
