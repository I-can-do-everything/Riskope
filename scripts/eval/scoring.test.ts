import { describe, expect, it } from 'vitest';
import { blockBootstrapCI, crpsNormal, crpsSorted, normCdf, normInv, pinball, sortedQuantile, spearman } from './scoring';

describe('evaluation scoring rules', () => {
  it('pinball loss weights misses by the quantile level', () => {
    expect(pinball(0.9, 0, 1)).toBeCloseTo(0.9);
    expect(pinball(0.9, 0, -1)).toBeCloseTo(0.1);
    expect(pinball(0.5, 2, 2)).toBe(0);
  });

  it('sample CRPS matches the closed form for a large normal ensemble', () => {
    const m = 4001;
    const s = Array.from({ length: m }, (_, i) => normInv((i + 0.5) / m));
    for (const y of [-1.5, 0, 0.7, 3]) expect(crpsSorted(s, y)).toBeCloseTo(crpsNormal(0, 1, y), 2);
  });

  it('CRPS of a point forecast is the absolute error', () => {
    expect(crpsSorted([2, 2, 2], 5)).toBeCloseTo(3);
  });

  it('normal CDF and inverse agree', () => {
    for (const p of [0.01, 0.05, 0.25, 0.5, 0.9, 0.995]) expect(normCdf(normInv(p))).toBeCloseTo(p, 5);
  });

  it('sorted quantile interpolates', () => {
    expect(sortedQuantile([0, 1, 2, 3, 4], 0.25)).toBe(1);
    expect(sortedQuantile([0, 10], 0.5)).toBe(5);
  });

  it('spearman is 1 for monotone data and handles ties', () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 400])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 2, 2], [1, 1, 2, 2])).toBeCloseTo(1);
  });

  it('block bootstrap interval brackets the mean', () => {
    const x = Array.from({ length: 200 }, (_, i) => Math.sin(i / 5) + 1);
    const [lo, hi] = blockBootstrapCI(x, 10, 500);
    const m = x.reduce((a, b) => a + b, 0) / x.length;
    expect(lo).toBeLessThan(m);
    expect(hi).toBeGreaterThan(m);
  });
});
