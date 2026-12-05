import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeWeights, MAX_POSITIONS_ROWS, normalizeTicker, parsePositions, type ParsedPositions } from './positions';
import { detectDelimiter, parseAmount, parseCsv } from './csv';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', 'brokerage', name), 'utf8');
const bySymbol = (p: ParsedPositions) => Object.fromEntries(p.positions.map((x) => [x.symbol, x]));
const reasons = (p: ParsedPositions) => p.skipped.map((s) => `${s.label}:${s.reason}`).sort();

describe('csv reader', () => {
  it('keeps newlines and delimiters inside quotes', () => {
    expect(parseCsv('a,"b\nc","d,""e"""\n1,2,3')).toEqual([
      ['a', 'b\nc', 'd,"e"'],
      ['1', '2', '3'],
    ]);
  });
  it('reads brokerage number formats', () => {
    expect(parseAmount('$1,234.56')).toBe(1234.56);
    expect(parseAmount('($1,400.25)')).toBe(-1400.25);
    expect(parseAmount('-$310.00')).toBe(-310);
    expect(parseAmount('+0.48%')).toBe(0.48);
    expect(parseAmount('--')).toBeNaN();
    expect(parseAmount('4.512,00', true)).toBe(4512);
  });
});

describe('ticker normalisation', () => {
  it('writes share classes and foreign listings the Yahoo way', () => {
    expect(normalizeTicker('BRK.B').symbol).toBe('BRK-B');
    expect(normalizeTicker('BRK/B').symbol).toBe('BRK-B');
    expect(normalizeTicker('SPAXX**').symbol).toBe('SPAXX');
    expect(normalizeTicker('SAP', 'EUR', 'IBIS').symbol).toBe('SAP.DE');
    expect(normalizeTicker('BRK B', 'USD', 'NYSE').symbol).toBe('BRK-B');
    const guess = normalizeTicker('ULVR', 'GBp');
    expect(guess.symbol).toBe('ULVR.L');
    expect(guess.note).toMatch(/guessed/);
    expect(normalizeTicker('BTC-EUR', 'EUR').symbol).toBe('BTC-EUR');
  });
});

describe('Fidelity positions', () => {
  const p = parsePositions(fixture('fidelity-positions.csv'));
  it('detects the format and merges accounts', () => {
    expect(p.format).toBe('fidelity');
    const s = bySymbol(p);
    expect(Object.keys(s).sort()).toEqual(['AAPL', 'BRK-B', 'FXAIX', 'VXUS']);
    expect(s.AAPL.quantity).toBe(45);
    expect(s.AAPL.value).toBeCloseTo(10422, 6);
    expect(s.FXAIX.value).toBeCloseTo(25829.34, 6);
    expect(p.notes.join(' ')).toMatch(/AAPL appeared in more than one account/);
  });
  it('leaves out cash, options, pending activity and Treasury bills', () => {
    expect(reasons(p)).toEqual(['-AAPL270115C250:option', '912797LN5:bond', 'FZFXX**:cash', 'Pending activity:pending', 'SPAXX**:cash']);
  });
});

describe('Schwab positions', () => {
  const p = parsePositions(fixture('schwab-all-accounts.csv'));
  it('reads every account table', () => {
    expect(p.format).toBe('schwab');
    const s = bySymbol(p);
    expect(Object.keys(s).sort()).toEqual(['BF-B', 'MSFT', 'SCHB', 'SCHF']);
    expect(s.SCHB.quantity).toBe(500);
    expect(s.SCHB.value).toBeCloseTo(12705, 6);
    expect(p.notes.join(' ')).toMatch(/2 position tables/);
  });
  it('treats money market funds and the cash line as cash and ignores totals', () => {
    expect(reasons(p)).toEqual(['Cash & Cash Investments:cash', 'Cash & Cash Investments:cash', 'SWVXX:cash']);
  });
});

describe('Vanguard download', () => {
  const p = parsePositions(fixture('vanguard-ofxdownload.csv'));
  it('reads the positions and stops at the transactions table', () => {
    expect(p.format).toBe('vanguard');
    const s = bySymbol(p);
    expect(Object.keys(s).sort()).toEqual(['BND', 'VFIFX', 'VTSAX']);
    expect(s.VTSAX.value).toBeCloseTo(13524.59, 6);
    expect(s.BND.quantity).toBe(60); // the reinvestment below the positions is not added
    expect(reasons(p)).toEqual(['U S TREASURY NOTE 4.250% 11/15/2034:bond', 'VMFXX:cash']);
  });
});

describe('Interactive Brokers', () => {
  it('reads an activity statement with listings and currencies', () => {
    const p = parsePositions(fixture('ibkr-activity-statement.csv'));
    expect(p.format).toBe('ibkr');
    const s = bySymbol(p);
    expect(Object.keys(s).sort()).toEqual(['BRK-B', 'SAP.DE', 'VTI', 'VUSA.L']);
    expect(s['SAP.DE']).toMatchObject({ currency: 'EUR', value: 5026, description: 'SAP SE' });
    expect(s['VUSA.L'].currency).toBe('GBP');
    expect(reasons(p)).toEqual(['SPY 15JAN27 600 P:option']);
  });
  it('reads a Flex query', () => {
    const p = parsePositions(fixture('ibkr-flex-positions.csv'));
    expect(p.format).toBe('ibkr');
    expect(Object.keys(bySymbol(p)).sort()).toEqual(['7203.T', 'AAPL', 'NESN.SW']);
    expect(reasons(p)).toEqual(['AAPL  270115C00250000:option']);
  });
});

describe('Robinhood activity report', () => {
  const p = parsePositions(fixture('robinhood-activity.csv'));
  it('adds up buys, sells, splits and transfers', () => {
    expect(p.format).toBe('robinhood');
    const s = bySymbol(p);
    expect(Object.keys(s).sort()).toEqual(['AAPL', 'NVDA', 'SCHD', 'VOO']);
    expect(s.NVDA.quantity).toBe(10);
    expect(s.VOO.quantity).toBe(2.5);
    expect(s.AAPL.value).toBeNull();
    expect(reasons(p)).toEqual(['TSLA:closed']);
    expect(p.notes.join(' ')).toMatch(/SLIP \(1\)/);
  });
});

describe('generic files', () => {
  it('reads target weights', () => {
    const p = parsePositions(fixture('generic-weights.csv'));
    expect(p.format).toBe('generic');
    const w = computeWeights(p.positions, { usdPer: () => 1 });
    expect(w.map((r) => [r.symbol, r.pct])).toEqual([
      ['VTI', 60],
      ['BND', 30],
      ['GLD', 10],
    ]);
  });
  it('reads semicolons, decimal commas and pence', () => {
    const p = parsePositions(fixture('generic-european.csv'));
    const s = bySymbol(p);
    expect(s['SAP.DE'].price).toBe(251.3);
    expect(s['ULVR.L']).toMatchObject({ currency: 'GBp', price: 4512 });
  });
  it('explains a file without a ticker column', () => {
    expect(() => parsePositions('Date,Close\n2024-01-02,100\n')).toThrow(/header row with a ticker column/);
    expect(() => parsePositions('')).toThrow(/empty/);
    expect(() => parsePositions('%PDF-1.7 binary')).toThrow(/not a CSV/);
  });
  it('says so when every row is cash', () => {
    expect(() => parsePositions('Symbol,Value\nSPAXX,1000\n')).toThrow(/cash or money market fund/);
  });
});

describe('weights', () => {
  it('compares values across currencies at the latest rate', () => {
    const p = parsePositions(fixture('generic-european.csv'));
    const rates: Record<string, number> = { EUR: 1.1, GBp: 0.0127 };
    const w = computeWeights(p.positions, { usdPer: (c) => rates[c] ?? null });
    const total = 10 * 251.3 * 1.1 + 5 * 712.4 * 1.1 + 40 * 138.12 * 1.1 + 50 * 4512 * 0.0127;
    const ulvr = w.find((r) => r.symbol === 'ULVR.L')!;
    expect(ulvr.pct).toBeCloseTo(((50 * 4512 * 0.0127) / total) * 100, 6);
    expect(w.reduce((s, r) => s + r.pct, 0)).toBeCloseTo(100, 9);
  });
  it('values quantities at the latest close and flags rows it cannot value', () => {
    const p = parsePositions(fixture('generic-quantities.csv'));
    const w = computeWeights(p.positions, { usdPer: () => 1, lastPrice: (s) => (s === 'MSFT' ? { price: 400, currency: 'USD' } : undefined) });
    expect(w[0]).toMatchObject({ symbol: 'MSFT', pct: 100, basis: 'latest close' });
    expect(w[1].problem).toMatch(/No price/);
  });
  it('flags a missing exchange rate instead of guessing', () => {
    const p = parsePositions(fixture('ibkr-flex-positions.csv'));
    const w = computeWeights(p.positions, { usdPer: (c) => (c === 'USD' ? 1 : null) });
    expect(w.find((r) => r.symbol === 'NESN.SW')!.problem).toMatch(/exchange rate for CHF/);
    expect(w.find((r) => r.symbol === 'AAPL')!.pct).toBe(100);
  });
});

describe('stray quotation marks and very long files', () => {
  it('reads a quotation mark inside an unquoted cell as a character', () => {
    const f =
      'Symbol,Description,Quantity,Last Price,Current Value\nTLT,ISHARES 20+ YR TREAS BD ETF,10,90,900\nSCRN,SAMSUNG 65" TV MAKER ADR,5,10,50\nAAPL,APPLE INC,10,200,2000\nMSFT,MICROSOFT CORP,10,400,4000\nVTI,VANGUARD TOTAL,10,300,3000\n';
    expect(parseCsv(f)[2]).toEqual(['SCRN', 'SAMSUNG 65" TV MAKER ADR', '5', '10', '50']);
    const p = parsePositions(f);
    expect(p.positions.map((x) => x.symbol)).toEqual(['TLT', 'SCRN', 'AAPL', 'MSFT', 'VTI']);
    expect(p.notes).toEqual([]);
  });

  it('still reads quoted cells with commas, doubled quotes and line breaks', () => {
    expect(parseCsv('a,"b, ""c""\nd",e\n')).toEqual([['a', 'b, "c"\nd', 'e']]);
    expect(parseCsv('a; "x;y" ;z', ';')).toEqual([['a', 'x;y', 'z']]);
  });

  it('detects the delimiter past a stray quotation mark', () => {
    expect(detectDelimiter('Symbol;Name;Value\nX;65" TV;1,5\nY;B;2,5\nZ;C;3,5\n')).toBe(';');
  });

  it('warns when an unmatched quotation mark swallows lines', () => {
    const f = 'Symbol,Description,Current Value\nGLD,GOLD,500\nTLT,"TREASURY,900\nAAPL,APPLE,2000\nMSFT,MICROSOFT,4000\nVTI,VANGUARD,3000\nSPY,SPDR,100\n';
    const p = parsePositions(f);
    expect(p.positions.map((x) => x.symbol)).toEqual(['GLD']);
    expect(p.notes.join(' ')).toMatch(/unmatched quotation mark .* lines into a single cell/);
    expect(() => parsePositions(f.replace('GLD,GOLD,500\n', ''))).toThrow(/unmatched quotation mark/);
  });

  it('refuses a file far longer than any positions export', () => {
    const rows = Array.from({ length: MAX_POSITIONS_ROWS + 5 }, (_, i) => `T${i},${i + 1}`).join('\n');
    expect(() => parsePositions(`Symbol,Current Value\n${rows}`)).toThrow(/rows\. A positions export has one row per holding/);
  });

  it('keeps the merged-ticker note short', () => {
    const rows = Array.from({ length: 40 }, (_, i) => `T${i},1\nT${i},2`).join('\n');
    const p = parsePositions(`Symbol,Current Value\n${rows}`);
    const note = p.notes.find((n) => /added together/.test(n))!;
    expect(note).toMatch(/and 30 more tickers/);
    expect(note.length).toBeLessThan(200);
  });
});
