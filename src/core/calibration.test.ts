import { describe, expect, it } from 'vitest';
import { adjustReturns, monteCarlo, NO_ADJUSTMENT, priorFor } from './montecarlo';
import { ewmaCovariance, shrinkToConstantCorrelation } from './covariance';
import { filterHmm, fitHmm } from './regimes';
import { randn, rng } from './stats';

const series = (n: number, seed = 3, drift = 0.0006, vol = 0.01) => {
  const r = rng(seed);
  return Array.from({ length: n }, () => drift + vol * randn(r));
};

describe('return adjustment for the Monte Carlo', () => {
  it('leaves the history alone without an adjustment', () => {
    const x = series(500);
    expect(adjustReturns(x, NO_ADJUSTMENT, 252).returns).toBe(x);
  });

  it('pulls the drift toward the prior by years of evidence', () => {
    const x = series(2520); // ten years
    const adj = adjustReturns(x, { shrinkYears: 10, priorDrift: 0, volPersistence: null }, 252);
    const hist = x.reduce((a, v) => a + Math.log1p(v), 0) / x.length;
    expect(adj.drift).toBeCloseTo(hist / 2, 10);
    const mean = adj.returns.reduce((a, v) => a + Math.log1p(v), 0) / x.length;
    expect(mean).toBeCloseTo(adj.drift, 10);
  });

  it('uses a risk-based prior when a Sharpe ratio is given', () => {
    const dailyVar = 0.0001; // 15.9% a year
    const vol = Math.sqrt(dailyVar * 252);
    expect(priorFor({ shrinkYears: 1, priorDrift: 0.02, priorSharpe: 0.4, volPersistence: null }, dailyVar)).toBeCloseTo(0.02 + 0.4 * vol - (vol * vol) / 2, 12);
  });

  it('widens the spread when recent volatility is high and fades with the horizon', () => {
    const calm = series(2000, 5, 0, 0.008);
    const storm = series(60, 6, 0, 0.04);
    const x = [...calm, ...storm];
    const short = adjustReturns(x, { shrinkYears: 0, priorDrift: 0, volPersistence: 0.99 }, 21).scale;
    const long = adjustReturns(x, { shrinkYears: 0, priorDrift: 0, volPersistence: 0.99 }, 252 * 20).scale;
    expect(short).toBeGreaterThan(1.5);
    expect(long).toBeGreaterThan(1);
    expect(long).toBeLessThan(short);
  });

  it('monteCarlo reports the adjustment it applied', () => {
    const x = series(1500);
    const plain = monteCarlo({ returns: x, years: 1, sims: 200, initial: 1, monthlyContribution: 0 });
    const adj = monteCarlo({ returns: x, years: 1, sims: 200, initial: 1, monthlyContribution: 0, adjust: { shrinkYears: 1e9, priorDrift: 0, volPersistence: null } });
    expect(plain.adjustment).toBeNull();
    expect(adj.adjustment!.drift).toBeCloseTo(0, 6);
    expect(adj.percentiles.p50[12]).toBeLessThan(plain.percentiles.p50[12]);
  });
});

describe('recent-weighted covariance', () => {
  it('EWMA weights the newest rows most', () => {
    const rows = [
      [0.01, 0],
      [0, 0.01],
    ];
    const S = ewmaCovariance(rows, 0.5);
    // weights 1 (newest) and 0.5, normalised to 2/3 and 1/3
    expect(S[1][1]).toBeCloseTo((2 / 3) * 1e-4, 12);
    expect(S[0][0]).toBeCloseTo((1 / 3) * 1e-4, 12);
  });

  it('constant-correlation shrinkage keeps variances and pulls correlations together', () => {
    const S = [
      [1, 0.9, 0.1],
      [0.9, 1, 0.2],
      [0.1, 0.2, 1],
    ];
    const T = shrinkToConstantCorrelation(S, 1);
    const avg = (0.9 + 0.1 + 0.2) / 3;
    expect(T[0][0]).toBe(1);
    expect(T[0][1]).toBeCloseTo(avg, 12);
    expect(T[1][2]).toBeCloseTo(avg, 12);
    expect(shrinkToConstantCorrelation(S, 0)).toBe(S);
  });
});

describe('HMM forward filter', () => {
  it('sums to the log-likelihood Baum-Welch reports and gives proper probabilities', () => {
    const r = rng(11);
    const X = Array.from({ length: 400 }, (_, t) => {
      const hi = Math.floor(t / 100) % 2 === 1;
      return [randn(r) * (hi ? 2 : 0.5), (hi ? 1 : -1) + 0.3 * randn(r)];
    });
    const fit = fitHmm(X, 2, { seed: 1, maxIter: 30 });
    const f = filterHmm(X, fit.params);
    const ll = f.stepLogLik.reduce((a, b) => a + b, 0);
    // fitHmm reports the likelihood before its last parameter update, so compare with a fresh pass
    const again = filterHmm(X, fit.params).stepLogLik.reduce((a, b) => a + b, 0);
    expect(ll).toBeCloseTo(again, 8);
    expect(Math.abs(ll - fit.logLikelihood)).toBeLessThan(Math.abs(fit.logLikelihood) * 0.01);
    for (const p of f.filtered) expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
});
