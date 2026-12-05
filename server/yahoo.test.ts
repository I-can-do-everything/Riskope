import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalHistoryPath, handleHistoryRequest, isValidSymbol } from './yahoo.js';

const chart = (symbol: string) => ({
  chart: {
    result: [
      {
        meta: { symbol, currency: 'USD', gmtoffset: 0, longName: 'Test fund' },
        timestamp: [86400 * 10, 86400 * 11, 86400 * 12],
        indicators: { adjclose: [{ adjclose: [10, 11, 12] }] },
      },
    ],
  },
});

function mockFetch(impl: (url: string) => Response | Promise<Response>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string | URL) => {
      calls.push(String(u));
      return impl(String(u));
    }),
  );
  return calls;
}

const get = (q: string) => handleHistoryRequest(new Request(`https://riskope.example/api/history${q}`, { headers: { origin: 'https://elsewhere.example' } }));

afterEach(() => vi.unstubAllGlobals());

describe('symbol validation', () => {
  it('accepts real tickers and rejects path tricks', () => {
    for (const s of ['SPY', 'brk-b', 'BTC-USD', '^GSPC', 'EURUSD=X', ' spy ']) expect(isValidSymbol(s)).toBe(true);
    for (const s of ['.', '..', '-X', '=X', 'A/B', '', 'A'.repeat(16), 'SP Y']) expect(isValidSymbol(s)).toBe(false);
  });
});

describe('/api/history', () => {
  it('serves the canonical URL without a CORS wildcard and with a CDN cache header', async () => {
    const calls = mockFetch(() => Response.json(chart('SPY')));
    const r = await get('?symbol=SPY');
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
    expect(r.headers.get('cache-control')).toMatch(/s-maxage=\d+/);
    expect((await r.json()).c).toEqual([10, 11, 12]);
    expect(calls).toHaveLength(1);
  });

  it('redirects cache-busting and non-canonical variants without calling Yahoo', async () => {
    const calls = mockFetch(() => Response.json(chart('SPY')));
    for (const q of ['?symbol=SPY&cb=1', '?symbol=Spy', '?symbol=%20SPY%20', '?cb=2&symbol=SPY']) {
      const r = await get(q);
      expect(r.status).toBe(301);
      expect(r.headers.get('location')).toBe('/api/history?symbol=SPY');
      expect(r.headers.get('cache-control')).toMatch(/s-maxage=\d+/);
    }
    expect(calls).toHaveLength(0);
    expect(canonicalHistoryPath('^gspc')).toBe('/api/history?symbol=%5EGSPC');
  });

  it('rejects "." and ".." before any upstream request', async () => {
    const calls = mockFetch(() => Response.json(chart('X')));
    for (const q of ['?symbol=.', '?symbol=..', '?symbol=%2E%2E']) expect((await get(q)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('caches unknown symbols as 404 but never caches temporary upstream failures', async () => {
    mockFetch(() => new Response('{"chart":{"error":{}}}', { status: 404 }));
    const missing = await get('?symbol=NOPE1');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toMatch(/s-maxage=\d+/);

    mockFetch(() => new Response('slow down', { status: 429 }));
    const limited = await get('?symbol=SPY');
    expect(limited.status).toBe(502);
    expect(limited.headers.get('cache-control')).toBe('no-store');
    expect((await limited.json()).error).not.toMatch(/429|Upstream/);
  });

  it('gives up on a hung upstream request', async () => {
    mockFetch(() => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    const r = await get('?symbol=SPY');
    expect(r.status).toBe(502);
  });
});
