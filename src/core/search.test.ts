import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildIndex, searchSymbols, type SymbolDirectory } from './search';

const doc = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'public', 'data', 'symbols.json'), 'utf8')) as SymbolDirectory;
const index = buildIndex(doc);
const top = (q: string, n = 3) => searchSymbols(index, q, n).map((e) => e.s);

describe('bundled symbol directory', () => {
  it('covers the S&P 500, popular funds, international indexes and crypto', () => {
    const groups = new Map<string, number>();
    for (const e of index.entries) groups.set(e.g, (groups.get(e.g) ?? 0) + 1);
    expect(groups.get('S&P 500')).toBeGreaterThanOrEqual(495);
    expect(groups.get('Popular fund')).toBeGreaterThan(150);
    expect(index.entries.filter((e) => e.k === 'Index').length).toBeGreaterThan(40);
    expect(index.entries.filter((e) => e.k === 'Crypto').length).toBeGreaterThan(30);
    for (const s of ['AAPL', 'BRK-B', 'VOO', 'VTI', '^GSPC', '^FTSE', '^N225', 'BTC-USD', 'ETH-EUR', 'SAP.DE', '7203.T', 'NESN.SW']) {
      expect(index.bySymbol.has(s), s).toBe(true);
    }
    expect(index.bySymbol.get('III.L')!.c).toBe('GBp');
    expect(index.bySymbol.get('^N225')!.c).toBe('JPY');
  });
  it('stays small enough to ship', () => {
    expect(JSON.stringify(doc).length).toBeLessThan(600 * 1024);
  });
});

describe('ticker search', () => {
  it('puts the exact ticker first', () => {
    expect(top('spy')[0]).toBe('SPY');
    expect(top('BRK-B')[0]).toBe('BRK-B');
  });
  it('finds a home listing from the bare ticker', () => {
    expect(top('SAP', 5)).toContain('SAP.DE');
  });
  it('finds by name, familiar entries first', () => {
    expect(top('apple')[0]).toBe('AAPL');
    expect(top('microsoft')[0]).toBe('MSFT');
    expect(top('total bond', 5)).toContain('BND');
    expect(top('bitcoin', 5)).toContain('BTC-USD');
    expect(top('nikkei', 5)).toContain('^N225');
  });
  it('returns nothing for an empty query', () => {
    expect(searchSymbols(index, '  ')).toEqual([]);
  });
});
