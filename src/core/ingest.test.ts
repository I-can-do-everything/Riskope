import { describe, expect, it } from 'vitest';
import { convertSeries, latestUsdPer, majorCurrency, FX_MAX_STALE_DAYS } from './fx';
import { describeCoverage, GAP_DAYS } from './coverage';
import { alignSeries, type PriceSeries } from './series';

const series = (symbol: string, d: number[], c: number[] | number = 100): PriceSeries => ({ symbol, name: symbol, d, c: Array.isArray(c) ? c : d.map(() => c) });
const range = (a: number, b: number, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);

describe('currency conversion', () => {
  const eur = series('EURUSD=X', [10, 11, 12, 13], [1.1, 1.2, 1.0, 1.25]);
  const gbp = series('GBPUSD=X', [10, 11, 12, 13], [1.3, 1.3, 1.3, 1.3]);

  it('turns pence into pounds and knows the major unit', () => {
    expect(majorCurrency('GBp')).toEqual({ code: 'GBP', per: 100 });
    expect(majorCurrency('eur')).toEqual({ code: 'EUR', per: 1 });
    expect(latestUsdPer('GBp', { GBP: gbp })).toBeCloseTo(0.013, 12);
  });

  it('multiplies by the rate of the same day and divides by the base rate', () => {
    const s = series('SAP.DE', [10, 11, 12, 13], [100, 100, 110, 110]);
    const toUsd = convertSeries(s, 'EUR', 'USD', { EUR: eur });
    [110, 120, 110, 137.5].forEach((v, i) => expect(toUsd.series.c[i]).toBeCloseTo(v, 9));
    const toGbp = convertSeries(s, 'EUR', 'GBP', { EUR: eur, GBP: gbp });
    expect(toGbp.series.c[1]).toBeCloseTo(120 / 1.3, 12);
    // a USD asset seen by a EUR investor loses when the euro strengthens
    const spy = convertSeries(series('SPY', [10, 11], [100, 100]), 'USD', 'EUR', { EUR: eur });
    expect(spy.series.c[1] / spy.series.c[0] - 1).toBeCloseTo(1.1 / 1.2 - 1, 12);
  });

  it('carries a rate over a holiday but not over a long gap, and reports when rates start', () => {
    const rate = series('EURUSD=X', [10, 30], [1.1, 1.2]);
    const s = series('X.DE', [5, 10, 12, 10 + FX_MAX_STALE_DAYS + 1, 30]);
    const out = convertSeries(s, 'EUR', 'USD', { EUR: rate });
    expect(out.series.d).toEqual([10, 12, 30]);
    expect(out.dropped).toBe(2);
    expect(out.rateStarts).toBe(10);
  });

  it('needs the rate series and says which one is missing', () => {
    expect(() => convertSeries(series('X', [1, 2]), 'JPY', 'USD', {})).toThrow(/JPY/);
    expect(convertSeries(series('X', [1, 2]), 'USD', 'USD', {}).series.c).toEqual([100, 100]);
  });
});

describe('data coverage', () => {
  const info = { A: { source: 'bundled' as const, currency: 'USD' }, B: { source: 'live' as const, currency: 'USD' }, C: { source: 'live' as const, currency: 'USD' } };
  const cover = (ss: PriceSeries[]) => describeCoverage(ss, info, -Infinity, Infinity, alignSeries(ss).days.length);

  it('names a holding that stopped trading and the end it forces', () => {
    const c = cover([series('A', range(0, 2000)), series('B', range(0, 1500))]);
    const stop = c.issues.find((i) => /no recent prices/.test(i.title))!;
    expect(stop.symbols).toEqual(['B']);
    expect(stop.text).toMatch(/delisted/);
    expect(c.to).toBe(1500);
  });

  it('says how much history a late starter costs', () => {
    const c = cover([series('A', range(0, 3000)), series('B', range(2000, 3000))]);
    const late = c.issues.find((i) => /start/.test(i.title))!;
    expect(late.symbols).toEqual(['B']);
    expect(late.level).toBe('warn'); // more than three years lost
    expect(late.text).toMatch(/5\.5 years/);
    expect(c.issues.some((i) => /Only/.test(i.title))).toBe(true); // 1000 days < 3 years
  });

  it('finds gaps and counts days skipped for mismatched calendars', () => {
    const a = range(0, 1500);
    const b = [...range(0, 700), ...range(700 + GAP_DAYS + 5, 1500)].filter((d) => d % 7 !== 3);
    const c = cover([series('A', a), series('B', b)]);
    expect(c.assets[1].gaps).toEqual([{ from: 700, to: 715 }]);
    const skipped = c.issues.find((i) => /skipped/.test(i.title))!;
    expect(c.calendarDays - c.sharedDays).toBe(c.assets[1].missing);
    expect(skipped.text).toMatch(/B misses/);
  });

  it('stays quiet when the data line up', () => {
    const c = cover([series('A', range(0, 3000)), series('B', range(0, 3000))]);
    expect(c.issues).toEqual([]);
  });
});

describe('exchange-rate holes', () => {
  it('reports a hole in the rate as a gap and says it comes from the rate', () => {
    const days = range(0, 400);
    const rateDays = days.filter((d) => d < 100 || d > 130);
    const rate = series('EURUSD=X', rateDays, 1.1);
    const conv = convertSeries(series('SPY', days), 'USD', 'EUR', { EUR: rate });
    expect(conv.rateGaps).toEqual([{ from: 99 + FX_MAX_STALE_DAYS, to: 131 }]); // the last rate is carried a few days
    const info = { SPY: { source: 'bundled' as const, currency: 'USD', fx: { to: 'EUR', rateStarts: null, dropped: conv.dropped, rateGaps: conv.rateGaps } } };
    const c = describeCoverage([conv.series], info, -Infinity, Infinity, conv.series.d.length);
    expect(c.issues.find((i) => /Missing stretches/.test(i.title))!.text).toMatch(/no EUR exchange rate/);
  });
});
