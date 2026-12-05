import { afterEach, describe, expect, it, vi } from 'vitest';
import { CACHE_CLOSED, CACHE_OPEN, canonicalIntradayPath, finnhubSymbol, handleIntradayRequest } from './intraday.js';

const now = Math.floor(Date.now() / 1000);

const chart = (session: { start: number; end: number }) => ({
  chart: {
    result: [
      {
        meta: {
          symbol: 'SPY',
          currency: 'USD',
          instrumentType: 'ETF',
          fullExchangeName: 'NYSEArca',
          exchangeName: 'PCX',
          exchangeTimezoneName: 'America/New_York',
          longName: 'SPDR S&P 500',
          regularMarketPrice: 501,
          regularMarketTime: now - 120,
          previousClose: 500,
          chartPreviousClose: 499,
          currentTradingPeriod: { regular: session },
        },
        timestamp: [now - 600, now - 300, now - 0],
        indicators: { quote: [{ close: [500.5, null, 501] }] },
      },
    ],
  },
});

function mockFetch(impl: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string | URL, init?: RequestInit) => {
      calls.push({ url: String(u), init });
      return impl(String(u), init);
    }),
  );
  return calls;
}

const open = { start: now - 3600, end: now + 3600 };
const closed = { start: now - 86400, end: now - 60000 };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const get = (q: string, env = {}) => handleIntradayRequest(new Request(`https://riskope.example/api/intraday${q}`), env);

afterEach(() => vi.unstubAllGlobals());

describe('/api/intraday', () => {
  it('serves bars, last price and previous close with a short edge cache while the market is open', async () => {
    const calls = mockFetch(() => ok(chart(open)));
    const res = await get('?symbol=SPY&interval=5m');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_OPEN);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const body = await res.json();
    expect(body).toMatchObject({ symbol: 'SPY', price: 501, previousClose: 500, source: 'yahoo', interval: '5m', exchange: 'NYSEArca', timezone: 'America/New_York' });
    expect(body.c).toEqual([500.5, 501]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('range=1d&interval=5m');
  });

  it('caches longer when the session is over', async () => {
    mockFetch(() => ok(chart(closed)));
    const res = await get('?symbol=SPY&interval=1m');
    expect(res.headers.get('cache-control')).toBe(CACHE_CLOSED);
  });

  it('redirects every other spelling to one canonical URL without calling upstream', async () => {
    const calls = mockFetch(() => ok(chart(open)));
    for (const q of ['?symbol=spy&interval=5m', '?symbol=SPY', '?interval=5m&symbol=SPY', '?symbol=SPY&interval=5m&x=1']) {
      const res = await get(q);
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe(canonicalIntradayPath('SPY', '5m'));
    }
    expect(calls).toHaveLength(0);
    expect((await get('?symbol=SPY&interval=1d')).status).toBe(400);
    expect((await get('?symbol=..&interval=5m')).status).toBe(400);
  });

  it('passes on Yahoo failures as uncached errors and unknown symbols as cached 404s', async () => {
    mockFetch(() => new Response('busy', { status: 429 }));
    const res = await get('?symbol=SPY&interval=5m');
    expect(res.status).toBe(502);
    expect(res.headers.get('cache-control')).toBe('no-store');
    mockFetch(() => new Response('{}', { status: 404 }));
    expect((await get('?symbol=NOPE&interval=5m')).status).toBe(404);
  });

  it('never calls Finnhub without a key', async () => {
    const calls = mockFetch(() => ok(chart(open)));
    await get('?symbol=SPY&interval=5m', { FINNHUB_API_KEY: '' });
    expect(calls.every((c) => !c.url.includes('finnhub'))).toBe(true);
  });

  it('uses the Finnhub price when a key is set, sending the key in a header', async () => {
    const calls = mockFetch((url) => (url.includes('finnhub') ? ok({ c: 502.25, pc: 500, t: now - 5 }) : ok(chart(open))));
    const body = await (await get('?symbol=SPY&interval=5m', { FINNHUB_API_KEY: 'test-key' })).json();
    expect(body).toMatchObject({ price: 502.25, time: now - 5, source: 'finnhub' });
    const fh = calls.find((c) => c.url.includes('finnhub'))!;
    expect(fh.url).not.toContain('test-key');
    expect((fh.init?.headers as Record<string, string>)['X-Finnhub-Token']).toBe('test-key');
  });

  it('falls back to Yahoo when Finnhub fails, is rate limited or does not know the symbol', async () => {
    for (const fh of [() => new Response('limit', { status: 429 }), () => ok({ c: 0, pc: 0, t: 0 }), () => Promise.reject(new Error('down'))]) {
      mockFetch((url) => (url.includes('finnhub') ? fh() : ok(chart(open))));
      const body = await (await get('?symbol=SPY&interval=5m', { FINNHUB_API_KEY: 'k' })).json();
      expect(body.source).toBe('yahoo');
      expect(body.price).toBe(501);
    }
  });

  it('only sends plain US tickers to Finnhub', () => {
    expect(finnhubSymbol('AAPL')).toBe('AAPL');
    expect(finnhubSymbol('BRK-B')).toBe('BRK.B');
    for (const s of ['SAP.DE', '^GSPC', 'BTC-USD', 'EURUSD=X', '7203.T']) expect(finnhubSymbol(s)).toBeNull();
  });
});
