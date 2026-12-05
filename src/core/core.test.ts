import { describe, expect, it } from 'vitest';
import { covMatrix, ledoitWolf, mean, quantile, rng, randn, std } from './stats';
import { alignSeries, checkPriceSeries, dayToISO, parsePriceCsv, simpleReturns } from './series';
import { normalize, runBacktest } from './backtest';
import { computeMetrics, drawdowns, rollingCagr, wealth } from './metrics';
import { efficientFrontier, inverseVolatility, maxSharpe, minVariance, projectCappedSimplex, riskContributions, riskParity } from './optimize';
import { hrp } from './hrp';
import { detectRegimes, fitHmm } from './regimes';
import { monteCarlo } from './montecarlo';

const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe('stats', () => {
  it('mean/std/quantile', () => {
    const x = [1, 2, 3, 4, 5];
    expect(mean(x)).toBe(3);
    close(std(x), Math.sqrt(2.5));
    expect(quantile(x, 0.5)).toBe(3);
    expect(quantile(x, 0.25)).toBe(2);
  });
  it('covariance matrix is symmetric and matches variance', () => {
    const rows = [
      [1, 2],
      [2, 4.1],
      [3, 5.9],
      [4, 8.2],
    ];
    const S = covMatrix(rows);
    close(S[0][1], S[1][0]);
    close(S[0][0], std([1, 2, 3, 4]) ** 2);
  });
  it('ledoit-wolf shrinkage is in [0,1] and keeps symmetry', () => {
    const r = rng(1);
    const rows = Array.from({ length: 40 }, () => Array.from({ length: 6 }, () => randn(r) * 0.01));
    const { cov, shrinkage } = ledoitWolf(rows);
    expect(shrinkage).toBeGreaterThanOrEqual(0);
    expect(shrinkage).toBeLessThanOrEqual(1);
    close(cov[1][3], cov[3][1], 1e-15);
  });
});

describe('series', () => {
  it('aligns on common dates only', () => {
    const a = { symbol: 'A', name: 'A', d: [1, 2, 3, 4], c: [10, 11, 12, 13] };
    const b = { symbol: 'B', name: 'B', d: [2, 3, 5], c: [20, 21, 22] };
    const al = alignSeries([a, b]);
    expect(al.days).toEqual([2, 3]);
    expect(al.prices).toEqual([
      [11, 20],
      [12, 21],
    ]);
    expect(simpleReturns(al.prices)[0][0]).toBeCloseTo(12 / 11 - 1);
  });
  it('parses CSV exports', () => {
    const csv = 'Date,Open,High,Low,Close,Adj Close,Volume\n2024-01-02,1,1,1,10,9,100\n2024-01-03,1,1,1,11,9.9,100\n';
    const s = parsePriceCsv(csv, 'xyz');
    expect(s.symbol).toBe('XYZ');
    expect(s.c).toEqual([9, 9.9]);
  });
  it('skips short and footer rows instead of failing', () => {
    const ok = 'Date,Close\n2020-01-02,100\n2020-01-03,101\n2020-01-06,102\n';
    expect(parsePriceCsv(ok + '2020-01-07\n', 'X').d).toHaveLength(3);
    expect(parsePriceCsv(ok + 'Source: broker export\n', 'X').d).toHaveLength(3);
  });
  it('reads US and day-first spreadsheet dates', () => {
    const mdy = parsePriceCsv('Date,Close\n01/02/2003,27.9\n01/03/2003,27.9\n01/06/2003,28.5\n', 'X');
    expect(mdy.d.map(dayToISO)).toEqual(['2003-01-02', '2003-01-03', '2003-01-06']);
    const dmy = parsePriceCsv('Date,Close\n02/01/2003,27.9\n03/01/2003,27.9\n31/01/2003,28.5\n', 'X');
    expect(dmy.d.map(dayToISO)).toEqual(['2003-01-02', '2003-01-03', '2003-01-31']);
    // ambiguous days: the order that keeps the rows sorted wins
    const amb = parsePriceCsv('Date,Close\n02/01/2003,1\n03/01/2003,1\n04/01/2003,1\n05/01/2003,1\n06/01/2003,1\n07/01/2003,1\n08/01/2003,1\n09/01/2003,1\n10/01/2003,1\n11/01/2003,1\n12/01/2003,1\n01/02/2003,1\n', 'X');
    expect(dayToISO(amb.d[amb.d.length - 1])).toBe('2003-02-01');
  });
  it('reads European decimal commas in semicolon files', () => {
    const s = parsePriceCsv('Date;Close\n2003-01-02;27,93\n2003-01-03;1.027,92\n', 'EURO');
    expect(s.c).toEqual([27.93, 1027.92]);
    expect(parsePriceCsv('Date,Close\n2003-01-02,"1,027.50"\n2003-01-03,99.5\n', 'X').c).toEqual([1027.5, 99.5]);
  });
  it('explains what it expected when nothing can be read', () => {
    expect(() => parsePriceCsv('Date,Close\nfoo,1\nbar,2\n', 'X')).toThrow(/YYYY-MM-DD/);
    expect(() => parsePriceCsv('Name,Value\nfoo,1\nbar,2\n', 'X')).toThrow(/Date column/);
  });
  it('flags implausible jumps', () => {
    expect(checkPriceSeries({ symbol: 'X', name: 'X', d: [1, 2, 3], c: [100, 101, 102] })).toBeNull();
    expect(checkPriceSeries({ symbol: 'X', name: 'X', d: [1, 2, 3], c: [99.5, 995, 1000] })).toMatch(/decimal mark/);
  });
});

describe('backtest', () => {
  const days = Array.from({ length: 400 }, (_, i) => 19000 + i);
  const prices = days.map((_, i) => [100 * Math.pow(1.001, i), 50 * Math.pow(0.9995, i)]);
  const aligned = { symbols: ['UP', 'DOWN'], days, prices };

  it('buy-and-hold of a single asset equals its price path', () => {
    const res = runBacktest({ aligned, weights: [1, 0], rebalance: 'none', initial: 1000 });
    close(res.value[399] / 1000, prices[399][0] / prices[0][0]);
  });
  it('rebalancing keeps weights near target', () => {
    const res = runBacktest({ aligned, weights: [0.5, 0.5], rebalance: 'monthly', initial: 1000 });
    expect(res.rebalances).toBeGreaterThan(10);
    const w = res.weights[res.weights.length - 1][0];
    expect(Math.abs(w - 0.5)).toBeLessThan(0.05);
  });
  it('contributions do not distort time-weighted returns', () => {
    const a = runBacktest({ aligned, weights: [1, 0], rebalance: 'none', initial: 1000 });
    const b = runBacktest({ aligned, weights: [1, 0], rebalance: 'none', initial: 1000, monthlyContribution: 500 });
    close(a.index[399], b.index[399], 1e-9);
    expect(b.invested[399]).toBeGreaterThan(a.invested[399]);
  });
  it('normalizes weights', () => {
    expect(normalize([2, 2])).toEqual([0.5, 0.5]);
  });
  it('normalizes huge weights without overflowing', () => {
    expect(normalize([1e308, 1e308])).toEqual([0.5, 0.5]);
    expect(normalize([-5, 0])).toEqual([0.5, 0.5]);
  });
  it('trading costs lower the time-weighted return, not only the account value', () => {
    const cagr = (bps: number, monthly = 0) => {
      const r = runBacktest({ aligned, weights: [0.5, 0.5], rebalance: 'monthly', initial: 1000, costBps: bps, monthlyContribution: monthly });
      return r.index[r.index.length - 1];
    };
    expect(cagr(100)).toBeLessThan(cagr(0));
    expect(cagr(1000)).toBeLessThan(cagr(100));
    // with contributions, costs still bite but the cash added never counts as return
    expect(cagr(100, 500)).toBeLessThan(cagr(0, 500));
    close(cagr(0, 500), cagr(0), 1e-9);
  });
  it('the growth index matches account value when there are no contributions', () => {
    const r = runBacktest({ aligned, weights: [0.5, 0.5], rebalance: 'monthly', initial: 1000, costBps: 50 });
    close(r.index[399] * 1000, r.value[399], 1e-6);
  });
});

describe('metrics', () => {
  it('drawdown of a known path', () => {
    expect(drawdowns([1, 2, 1, 3])).toEqual([0, 0, -0.5, 0]);
  });
  it('constant growth has zero vol and exact CAGR', () => {
    const daily = Math.pow(1.1, 1 / 365.25) - 1;
    const days = Array.from({ length: 366 }, (_, i) => 18000 + i);
    const rets = new Array(365).fill(daily);
    const m = computeMetrics(rets, days);
    close(m.cagr, 0.1, 1e-3);
    close(m.volatility, 0, 1e-9);
    expect(m.maxDrawdown).toBe(0);
  });
  it('beta of a portfolio to itself is 1', () => {
    const r = rng(3);
    const rets = Array.from({ length: 500 }, () => randn(r) * 0.01);
    const days = Array.from({ length: 501 }, (_, i) => 18000 + i);
    const m = computeMetrics(rets, days, { benchmark: rets });
    close(m.beta!, 1, 1e-9);
    close(m.correlation!, 1, 1e-9);
  });
  it('rolling CAGR', () => {
    const days = Array.from({ length: 800 }, (_, i) => 18000 + i);
    const idx = wealth(new Array(799).fill(Math.pow(1.05, 1 / 365.25) - 1));
    const roll = rollingCagr(idx, days, 1);
    expect(roll[100]).toBeNull();
    close(roll[700]!, 0.05, 1e-3);
  });
});

describe('optimizers', () => {
  const cov = [
    [0.04, 0.006, 0.002],
    [0.006, 0.09, 0.01],
    [0.002, 0.01, 0.0025],
  ];
  const mu = [0.08, 0.12, 0.03];

  it('capped simplex projection', () => {
    const w = projectCappedSimplex([0.9, 0.5, -1], 0.6);
    close(w.reduce((a, b) => a + b, 0), 1);
    expect(Math.max(...w)).toBeLessThanOrEqual(0.6 + 1e-9);
    expect(Math.min(...w)).toBeGreaterThanOrEqual(0);
  });
  it('min-variance beats equal weight on variance', () => {
    const w = minVariance(cov);
    const v = (x: number[]) => x.reduce((s, wi, i) => s + wi * x.reduce((t, wj, j) => t + wj * cov[i][j], 0), 0);
    expect(v(w)).toBeLessThan(v([1 / 3, 1 / 3, 1 / 3]));
    // unconstrained analytic min-var for this matrix is long-only, so check the KKT condition: (Σw)_i equal
    const Sw = cov.map((r) => r.reduce((s, c, j) => s + c * w[j], 0));
    for (let i = 0; i < 3; i++) if (w[i] > 1e-4) close(Sw[i], Sw[2], 1e-5);
  });
  it('max-Sharpe dominates every frontier point', () => {
    const ms = maxSharpe(mu, cov, 0.02);
    for (const p of efficientFrontier(mu, cov, 0.02)) expect(ms.sharpe).toBeGreaterThanOrEqual(p.sharpe - 1e-6);
  });
  it('risk parity equalizes risk contributions', () => {
    const w = riskParity(cov);
    const rc = riskContributions(w, cov);
    for (const r of rc) close(r, 1 / 3, 1e-6);
  });
  it('inverse vol', () => {
    const w = inverseVolatility(cov);
    expect(w[2]).toBeGreaterThan(w[0]);
    close(w.reduce((a, b) => a + b, 0), 1);
  });
  it('HRP gives valid long-only weights and clusters correlated assets', () => {
    const c4 = [
      [0.04, 0.035, 0.001, 0.0],
      [0.035, 0.04, 0.001, 0.0],
      [0.001, 0.001, 0.01, 0.008],
      [0.0, 0.0, 0.008, 0.01],
    ];
    const res = hrp(c4);
    close(res.weights.reduce((a, b) => a + b, 0), 1, 1e-9);
    expect(Math.min(...res.weights)).toBeGreaterThan(0);
    // correlated pairs are adjacent in the leaf order
    const pos = (i: number) => res.order.indexOf(i);
    expect(Math.abs(pos(0) - pos(1))).toBe(1);
    expect(Math.abs(pos(2) - pos(3))).toBe(1);
  });
});

describe('regime detection (HMM)', () => {
  it('recovers two well-separated hidden states', () => {
    const r = rng(11);
    const truth: number[] = [];
    const X: number[][] = [];
    let s = 0;
    for (let t = 0; t < 1200; t++) {
      if (r() < 0.02) s = 1 - s;
      truth.push(s);
      X.push(s === 0 ? [randn(r) * 0.3, randn(r) * 0.3] : [3 + randn(r) * 0.3, 3 + randn(r) * 0.3]);
    }
    const fit = fitHmm(X, 2, { seed: 3 });
    const agree = fit.path.filter((p, i) => p === truth[i]).length / truth.length;
    expect(Math.max(agree, 1 - agree)).toBeGreaterThan(0.97);
    expect(fit.params.A[0][0]).toBeGreaterThan(0.9);
  });
  it('labels a high-volatility period as the turbulent regime', () => {
    const r = rng(5);
    const rets = [
      ...Array.from({ length: 600 }, () => 0.0005 + randn(r) * 0.005),
      ...Array.from({ length: 200 }, () => -0.001 + randn(r) * 0.03),
      ...Array.from({ length: 600 }, () => 0.0005 + randn(r) * 0.005),
    ];
    const res = detectRegimes(rets, 2);
    const mid = res.path[700 - res.offset];
    expect(res.regimes[mid].name).toBe('Turbulent');
    expect(res.regimes[0].meanVol).toBeLessThan(res.regimes[1].meanVol);
  });
});

describe('monte carlo', () => {
  it('is deterministic for a seed and ordered by percentile', () => {
    const r = rng(9);
    const rets = Array.from({ length: 1000 }, () => 0.0003 + randn(r) * 0.01);
    const a = monteCarlo({ returns: rets, years: 5, sims: 300, initial: 10000, monthlyContribution: 100, seed: 1 });
    const b = monteCarlo({ returns: rets, years: 5, sims: 300, initial: 10000, monthlyContribution: 100, seed: 1 });
    expect(a.finals).toEqual(b.finals);
    const last = a.months.length - 1;
    expect(a.percentiles.p5[last]).toBeLessThan(a.percentiles.p50[last]);
    expect(a.percentiles.p50[last]).toBeLessThan(a.percentiles.p95[last]);
    expect(a.invested[last]).toBe(10000 + 100 * 60);
    expect(a.investedNominal).toBe(10000 + 100 * 60);
    const c = monteCarlo({ returns: rets, years: 5, sims: 300, initial: 10000, monthlyContribution: 100, inflation: 0.03, seed: 1 });
    expect(c.invested[last]).toBeLessThan(c.investedNominal);
  });
  it('never lets a balance go below zero and reports when withdrawals run it out', () => {
    const rets = Array.from({ length: 500 }, (_, i) => (i % 2 ? 0.01 : -0.009));
    const res = monteCarlo({ returns: rets, years: 30, sims: 200, initial: 100_000, monthlyContribution: -5000, seed: 3 });
    for (const row of Object.values(res.percentiles)) for (const v of row) expect(v).toBeGreaterThanOrEqual(0);
    expect(Math.min(...res.finals)).toBe(0);
    expect(res.probDepleted).toBeGreaterThan(0.9);
    expect(res.medianDepletionMonth).toBeGreaterThan(12);
    expect(res.medianDepletionMonth).toBeLessThan(60);
    const safe = monteCarlo({ returns: rets, years: 5, sims: 100, initial: 100_000, monthlyContribution: 100, seed: 3 });
    expect(safe.probDepleted).toBe(0);
    expect(safe.medianDepletionMonth).toBeNull();
  });
});
