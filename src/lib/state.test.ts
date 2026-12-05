import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, MAX_HOLDINGS, decodeStateWithNotes, encodeState, matchPreset, PRESETS } from './state';

const decode = (h: string) => decodeStateWithNotes(h);

describe('shared-link state', () => {
  it('round-trips every setting, including the view settings', () => {
    const s = {
      ...DEFAULT_STATE,
      holdings: [{ symbol: 'VTI', weight: 60 }, { symbol: 'BND', weight: 40 }],
      startYear: 2010,
      endYear: 2020,
      costBps: 10,
      tab: 'montecarlo' as const,
      covMethod: 'ewma' as const,
      mc: { years: 35, sims: 5000, inflation: 3, goal: 1_000_000, start: 50_000, monthly: -2000, model: 'history' as const },
      regimes: { k: 2 as const, window: 63 as const, source: 'portfolio' as const },
      uploads: ['BND'],
      base: 'EUR' as const,
    };
    const { state, notes } = decode('#' + encodeState(s));
    expect(state).toEqual(s);
    expect(notes).toEqual([]);
  });

  it('reads the base currency and explains one it does not offer', () => {
    expect(decode('#ccy=gbp').state.base).toBe('GBP');
    const bad = decode('#ccy=XYZ');
    expect(bad.state.base).toBe('USD');
    expect(bad.notes.join(' ')).toMatch(/base currency/);
  });

  it('opens the Reliability tab from a link and defaults to the calibrated simulation', () => {
    const { state } = decode('#tab=reliability');
    expect(state.tab).toBe('reliability');
    expect(decode('#tab=live').state.tab).toBe('live');
    expect(encodeState({ ...decode('#tab=live').state })).toContain('tab=live');
    expect(state.mc.model).toBe('calibrated');
    expect(decode('#mcm=bogus&cov=bogus').state.mc.model).toBe('calibrated');
    expect(decode('#cov=bogus').state.covMethod).toBe('ledoit-wolf');
  });

  it('merges duplicate tickers and caps the number of holdings', () => {
    const dup = decode('#p=VTI:50,vti:30,BND:20');
    expect(dup.state.holdings).toEqual([{ symbol: 'VTI', weight: 80 }, { symbol: 'BND', weight: 20 }]);
    expect(dup.notes.join()).toMatch(/more than once/);
    const many = decode('#p=' + Array.from({ length: 1000 }, (_, i) => `T${i}:1`).join(','));
    expect(many.state.holdings).toHaveLength(MAX_HOLDINGS);
    expect(many.notes.join()).toMatch(/first 50/);
  });

  it('clamps numbers to the same limits the inputs use', () => {
    const { state, notes } = decode('#p=VTI:1e308,BND:-50&i=-10000&tc=1e6&rf=1e9&cap=0&m=-5&from=2030&to=2010&y=0&infl=500');
    expect(state.holdings).toEqual([{ symbol: 'VTI', weight: 100 }, { symbol: 'BND', weight: 0 }]);
    expect(state.initial).toBe(1);
    expect(state.costBps).toBe(1000);
    expect(state.riskFree).toBe(50);
    expect(state.maxWeight).toBe(1);
    expect(state.monthly).toBe(0);
    expect(state.startYear).toBeLessThanOrEqual(state.endYear!);
    expect(state.mc.years).toBe(1);
    expect(state.mc.inflation).toBe(20);
    expect(notes.join()).toMatch(/adjusted/);
  });

  it('validates the benchmark and drops junk holdings with a note', () => {
    const { state, notes } = decode('#p=VTI:60,%F0%9F%98%80:10,BND:abc,.:5,BND:40&b=%3Csvg%20onload%3Dx%3E');
    expect(state.holdings.map((h) => h.symbol)).toEqual(['VTI', 'BND']);
    expect(state.benchmark).toBe('SPY');
    expect(notes.join(' ')).toMatch(/not a valid ticker/);
  });

  it('reads the legacy query form and ignores unknown uploads', () => {
    const { state } = decode('?p=GLD:100&b=SPY&u=GLD,NOPE');
    expect(state.holdings).toEqual([{ symbol: 'GLD', weight: 100 }]);
    expect(state.uploads).toEqual(['GLD']);
  });

  it('recognises presets', () => {
    expect(matchPreset(PRESETS[0].holdings.map((h) => ({ ...h })))?.name).toBe(PRESETS[0].name);
    expect(matchPreset([{ symbol: 'VTI', weight: 59 }, { symbol: 'BND', weight: 41 }])).toBeUndefined();
  });
});
