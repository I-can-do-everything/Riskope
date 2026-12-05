import { describe, expect, it } from 'vitest';
import { easter, jpxHolidays, MARKETS, marketIdFor, marketStatus, sessionsOn } from './markets';
import { delayLabel, delayMinutes, jitter, livePortfolio, missingPriceNotice, nextPollDelay, POLL_MS, MAX_BACKOFF_MS, type Quote } from './live';

const utc = (s: string) => Date.parse(s);
const holidays = (id: keyof typeof MARKETS, y: number) => [...MARKETS[id].holidays!(y).keys()].sort();

describe('exchange calendars', () => {
  it('computes Easter', () => {
    expect(easter(2026)).toEqual([4, 5]);
    expect(easter(2027)).toEqual([3, 28]);
    expect(easter(2025)).toEqual([4, 20]);
  });

  it('matches the published NYSE holidays for 2026 and 2027', () => {
    expect(holidays('US', 2026)).toEqual(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25']);
    expect(holidays('US', 2027)).toEqual(['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
    // New Year's Day 2028 is a Saturday and is not observed on the Friday before.
    expect(holidays('US', 2028)).not.toContain('2027-12-31');
    expect(holidays('US', 2028)[0]).toBe('2028-01-17');
  });

  it('knows the NYSE early closes', () => {
    const [nov27] = sessionsOn(MARKETS.US, 2026, 11, 27);
    expect(new Date(nov27.end).toISOString()).toBe('2026-11-27T18:00:00.000Z');
    expect(nov27.early).toBe('the day after Thanksgiving');
    // 3 July 2026 is the observed Independence Day, so it is closed, not short.
    expect(sessionsOn(MARKETS.US, 2026, 7, 3)).toEqual([]);
    expect(sessionsOn(MARKETS.US, 2026, 12, 24)[0].early).toBe('Christmas Eve');
  });

  it('matches the London, Frankfurt and Zurich holidays for 2026', () => {
    expect(holidays('LSE', 2026)).toEqual(['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-28']);
    expect(holidays('XETRA', 2026)).toEqual(['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-12-24', '2026-12-25', '2026-12-31']);
    expect(holidays('SIX', 2026)).toContain('2026-05-14'); // Ascension
    expect(holidays('SIX', 2026)).toContain('2026-05-25'); // Whit Monday
    expect(holidays('STO', 2026)).toContain('2026-06-19'); // Midsummer Eve
    expect(holidays('LSE', 2023)).toContain('2023-05-08'); // the coronation, a one-off
  });

  it('matches the Tokyo holidays for 2026, with substitute and citizens holidays', () => {
    const h = [...jpxHolidays(2026).keys()].sort();
    for (const d of ['2026-01-02', '2026-01-12', '2026-03-20', '2026-05-06', '2026-09-21', '2026-09-22', '2026-09-23', '2026-10-12', '2026-11-23', '2026-12-31']) expect(h).toContain(d);
    expect(jpxHolidays(2026).get('2026-05-06')).toBe('Substitute holiday');
    expect(jpxHolidays(2026).get('2026-09-22')).toBe("Citizens' Holiday");
  });

  it('maps symbols to their exchange', () => {
    expect(marketIdFor('SPY')).toBe('US');
    expect(marketIdFor('BRK-B')).toBe('US');
    expect(marketIdFor('SAP.DE')).toBe('XETRA');
    expect(marketIdFor('7203.T')).toBe('JPX');
    expect(marketIdFor('BTC-USD')).toBe('CRYPTO');
    expect(marketIdFor('EURUSD=X')).toBe('FX');
    expect(marketIdFor('^N225')).toBe('JPX');
    expect(marketIdFor('^HSI')).toBeNull();
    // futures follow Yahoo's session, not the NYSE equity calendar
    expect(marketIdFor('GC=F')).toBeNull();
    expect(marketIdFor('ES=F', 'FUTURE')).toBeNull();
    expect(marketIdFor('600519.SS')).toBeNull();
  });

  it('opens and closes New York at the right instant across daylight saving time', () => {
    // 9 March 2026, the first Monday of daylight saving time: 09:30 New York is 13:30 UTC.
    expect(marketStatus(MARKETS.US, utc('2026-03-09T13:29:00Z'))).toMatchObject({ open: false, reason: 'pre', nextOpen: utc('2026-03-09T13:30:00Z') });
    expect(marketStatus(MARKETS.US, utc('2026-03-09T13:31:00Z'))).toMatchObject({ open: true, closesAt: utc('2026-03-09T20:00:00Z') });
    // In winter the same 09:30 is 14:30 UTC.
    expect(marketStatus(MARKETS.US, utc('2026-12-07T14:00:00Z')).open).toBe(false);
  });

  it('explains weekends and holidays and finds the next opening', () => {
    const sat = marketStatus(MARKETS.US, utc('2026-12-05T13:45:00Z'));
    expect(sat).toMatchObject({ open: false, reason: 'weekend', nextOpen: utc('2026-12-07T14:30:00Z') });
    const xmas = marketStatus(MARKETS.US, utc('2026-12-25T16:00:00Z'));
    expect(xmas).toMatchObject({ open: false, reason: 'holiday', holiday: 'Christmas Day', nextOpen: utc('2026-12-28T14:30:00Z') });
    // Good Friday and Easter Monday in London: next open is Tuesday.
    expect(marketStatus(MARKETS.LSE, utc('2026-04-03T10:00:00Z'))).toMatchObject({ reason: 'holiday', nextOpen: utc('2026-04-07T07:00:00Z') });
  });

  it('handles the Tokyo lunch break', () => {
    // 12:00 in Tokyo is 03:00 UTC.
    expect(marketStatus(MARKETS.JPX, utc('2026-12-07T03:00:00Z'))).toMatchObject({ open: false, reason: 'lunch', nextOpen: utc('2026-12-07T03:30:00Z') });
    expect(marketStatus(MARKETS.JPX, utc('2026-12-07T05:00:00Z'))).toMatchObject({ open: true, closesAt: utc('2026-12-07T06:30:00Z') });
  });

  it('keeps crypto open and currencies open from Sunday to Friday evening', () => {
    expect(marketStatus(MARKETS.CRYPTO, utc('2026-12-05T13:45:00Z')).open).toBe(true);
    expect(marketStatus(MARKETS.FX, utc('2026-12-05T13:45:00Z'))).toMatchObject({ open: false, nextOpen: utc('2026-12-06T22:00:00Z') });
    expect(marketStatus(MARKETS.FX, utc('2026-12-07T13:45:00Z'))).toMatchObject({ open: true, closesAt: utc('2026-12-11T22:00:00Z') });
  });
});

const q = (symbol: string, currency: string, prev: number, bars: [number, number][], extra: Partial<Quote> = {}): Quote => ({
  symbol,
  name: symbol,
  currency,
  exchange: '',
  exchangeCode: '',
  timezone: 'UTC',
  price: bars[bars.length - 1][1],
  time: bars[bars.length - 1][0],
  previousClose: prev,
  interval: '5m',
  t: bars.map((b) => b[0]),
  c: bars.map((b) => b[1]),
  source: 'yahoo',
  fetchedAt: bars[bars.length - 1][0],
  ...extra,
});

describe('live portfolio value', () => {
  it('weights the moves since the previous close and builds one value series', () => {
    const quotes = {
      A: q('A', 'USD', 100, [[1000, 101], [1300, 102]]),
      B: q('B', 'USD', 50, [[1000, 50], [1300, 49]]),
    };
    const p = livePortfolio([{ symbol: 'A', weight: 60 }, { symbol: 'B', weight: 40 }], quotes, {}, 'USD', 10_000);
    expect(p.valueStart).toBeCloseTo(10_000);
    // 6000 * 1.02 + 4000 * 0.98 = 10040
    expect(p.value).toBeCloseTo(10_040);
    expect(p.pnlPct).toBeCloseTo(0.004);
    expect(p.series.map((x) => x.t)).toEqual([1000, 1300]);
    expect(p.series[0].v).toBeCloseTo(6000 * 1.01 + 4000);
  });

  it('applies the exchange-rate move for holdings in another currency', () => {
    const quotes = { SAP: q('SAP.DE', 'EUR', 100, [[1000, 110]]) };
    const fx = { 'EURUSD=X': q('EURUSD=X', 'USD', 1.1, [[1000, 1.21]]) };
    const p = livePortfolio([{ symbol: 'SAP', weight: 100 }], quotes, fx, 'USD', 1000);
    expect(p.rows[0].change).toBeCloseTo(0.1);
    expect(p.rows[0].fxChange).toBeCloseTo(0.1);
    expect(p.rows[0].changeBase).toBeCloseTo(0.21);
    expect(p.value).toBeCloseTo(1210);
    const noFx = livePortfolio([{ symbol: 'SAP', weight: 100 }], quotes, {}, 'USD', 1000);
    expect(noFx.rows[0].fxMissing).toBe(true);
    expect(noFx.value).toBeCloseTo(1100);
  });

  it('leaves out holdings without a quote and says which', () => {
    const p = livePortfolio([{ symbol: 'A', weight: 50 }, { symbol: 'X', weight: 50 }, { symbol: 'Z', weight: 0 }], { A: q('A', 'USD', 10, [[1, 11]]) }, {}, 'USD', 100);
    expect(p.missing).toEqual(['X']);
    expect(p.rows[0].weight).toBe(1);
    expect(p.value).toBeCloseTo(110);
  });

  it('holds a holding at its previous close before its session starts', () => {
    const quotes = {
      T: q('7203.T', 'USD', 100, [[100, 110]]), // Tokyo, hours earlier
      U: q('SPY', 'USD', 100, [[50_000, 90], [50_300, 95]]),
    };
    const p = livePortfolio([{ symbol: 'T', weight: 50 }, { symbol: 'U', weight: 50 }], quotes, {}, 'USD', 200);
    expect(p.series[0]).toEqual({ t: 100, v: 110 + 100 });
    expect(p.series[p.series.length - 1].v).toBeCloseTo(110 + 95);
  });
});

describe('freshness and polling', () => {
  it('measures the delay from the price time stamps', () => {
    const now = 10_000_000;
    const qs = [q('A', 'USD', 1, [[now / 1000 - 15 * 60, 1]]), q('B', 'USD', 1, [[now / 1000 - 20 * 60, 1]]), q('C', 'USD', 1, [[now / 1000 - 60, 1]])];
    expect(delayMinutes(qs, now)).toBeCloseTo(15);
    expect(delayLabel(15)).toBe('Delayed by about 15 minutes');
    expect(delayLabel(0.4)).toBe('Delayed by about a minute or less');
    expect(delayLabel(null)).toMatch(/No market/);
  });

  it('polls every minute while open, backs off on errors and sleeps until the next open', () => {
    expect(nextPollDelay({ anyOpen: true, msToNextOpen: null, failures: 0 })).toBe(POLL_MS);
    expect(nextPollDelay({ anyOpen: true, msToNextOpen: null, failures: 1 })).toBe(2 * POLL_MS);
    expect(nextPollDelay({ anyOpen: true, msToNextOpen: null, failures: 3 })).toBe(8 * POLL_MS);
    expect(nextPollDelay({ anyOpen: true, msToNextOpen: null, failures: 9 })).toBe(MAX_BACKOFF_MS);
    expect(nextPollDelay({ anyOpen: false, msToNextOpen: 3_600_000, failures: 0 })).toBe(3_630_000);
    expect(nextPollDelay({ anyOpen: false, msToNextOpen: 48 * 3_600_000, failures: 0 })).toBe(6 * 3_600_000);
    expect(nextPollDelay({ anyOpen: false, msToNextOpen: null, failures: 0 })).toBeNull();
    expect(jitter(60_000, 0)).toBe(54_000);
    expect(jitter(60_000, 1)).toBe(66_000);
  });
});

describe('missing live prices', () => {
  const NO_FN = 'Live prices need the serverless price function.';
  it('says a shared reason once when every holding failed', () => {
    const n = missingPriceNotice(['VTI', 'TLT', 'GLD'], { VTI: NO_FN, TLT: NO_FN, GLD: NO_FN }, true)!;
    expect(n.title).toBe('No live prices');
    expect(n.text).toBe(NO_FN);
  });
  it('names the tickers per reason and explains the scaling when some prices arrived', () => {
    const n = missingPriceNotice(['VTI', 'TLT', 'GLD'], { VTI: 'Timed out.', TLT: 'Timed out.', GLD: 'Unknown ticker.' }, false)!;
    expect(n.title).toBe('Some holdings have no live price');
    expect(n.text).toBe('VTI and TLT have no live price. Timed out. GLD has no live price. Unknown ticker. The value above leaves them out and scales the rest up to the full amount.');
    expect(n.text.match(/Timed out/g)).toHaveLength(1);
  });
  it('says nothing for holdings that are only still loading', () => {
    expect(missingPriceNotice(['VTI'], {}, false)).toBeNull();
  });
});
