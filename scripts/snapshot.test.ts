import { describe, expect, it } from 'vitest';
import { checkSnapshot, validateSeries } from './snapshot';

const TODAY = 20800;
const series = (n: number, last = TODAY - 1, close = 100) => ({ symbol: 'X', d: Array.from({ length: n }, (_, i) => last - n + 1 + i), c: Array.from({ length: n }, () => close) });

describe('snapshot validation', () => {
  it('accepts a healthy, current series', () => {
    expect(validateSeries(series(5000), TODAY, { from: TODAY - 5000, to: TODAY - 8, bars: 4995 })).toEqual([]);
  });
  it('rejects stale, short, shrunk or non-positive series', () => {
    expect(validateSeries(series(5000, TODAY - 30), TODAY).join()).toMatch(/days old/);
    expect(validateSeries(series(100), TODAY).join()).toMatch(/only 100 bars/);
    expect(validateSeries(series(3000), TODAY, { from: TODAY - 5000, to: TODAY - 7, bars: 5000 }).join()).toMatch(/shrank/);
    expect(validateSeries(series(5000, TODAY - 1, 0), TODAY).join()).toMatch(/bad close/);
  });
  it('fails the whole snapshot when any symbol failed or is missing', () => {
    const ok = new Map<string, string[] | Error>([['A', []], ['B', []]]);
    expect(checkSnapshot(['A', 'B'], ok)).toEqual([]);
    expect(checkSnapshot(['A', 'B', 'C'], ok)).toEqual(['C: not fetched']);
    const limited = new Map<string, string[] | Error>([['A', new Error('Upstream error 429')], ['B', []]]);
    expect(checkSnapshot(['A', 'B'], limited)).toHaveLength(1);
  });
});
