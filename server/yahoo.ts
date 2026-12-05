/**
 * Shared, dependency-free Yahoo Finance history fetcher.
 * Used by the Vercel function (api/history.ts), the Cloudflare Pages
 * function (functions/api/history.ts) and the Vite dev middleware.
 */

export interface PriceHistory {
  symbol: string;
  name: string;
  currency: string;
  /** Yahoo instrument type, such as EQUITY, ETF, INDEX, CRYPTOCURRENCY or CURRENCY. */
  type?: string;
  /** Days since 1970-01-01 (UTC) for each bar. */
  d: number[];
  /** Split- and dividend-adjusted close. */
  c: number[];
}

/**
 * A ticker starts with a letter, digit or ^ (indices such as ^GSPC) and may then hold
 * dots, dashes and = (BRK-B, BTC-USD, EURUSD=X). Requiring a leading alphanumeric
 * rejects "." and "..", which would otherwise move the upstream URL path up a level.
 */
const SYMBOL_RE = /^[A-Z0-9^][A-Z0-9.\-=]{0,14}$/;

/** Trim and uppercase, so "spy", " SPY " and "SPY" are one symbol (and one cache key). */
export function canonicalSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

export function isValidSymbol(symbol: string): boolean {
  return SYMBOL_RE.test(canonicalSymbol(symbol));
}

/** Thrown when Yahoo has no such symbol, as opposed to a network or rate-limit failure. */
export class SymbolNotFoundError extends Error {
  constructor() {
    super('Symbol not found');
    this.name = 'SymbolNotFoundError';
  }
}

const UPSTREAM_TIMEOUT_MS = 8000;

const round = (x: number) => Number(x.toPrecision(6));

export async function fetchYahooHistory(rawSymbol: string): Promise<PriceHistory> {
  const symbol = canonicalSymbol(rawSymbol);
  if (!isValidSymbol(symbol)) throw new Error('Invalid symbol');
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=0&period2=9999999999&interval=1d&events=div%2Csplit&includeAdjustedClose=true`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; riskope/1.0)' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  // Yahoo answers an unknown ticker with 404 and a JSON error body.
  if (res.status === 404) throw new SymbolNotFoundError();
  if (!res.ok) throw new Error(`Upstream error ${res.status}`);
  const json = (await res.json()) as any;
  const result = json?.chart?.result?.[0];
  if (!result || !result.timestamp) throw new SymbolNotFoundError();
  const ts: number[] = result.timestamp;
  const adj: (number | null)[] =
    result.indicators?.adjclose?.[0]?.adjclose ?? result.indicators?.quote?.[0]?.close ?? [];
  const d: number[] = [];
  const c: number[] = [];
  let lastDay = -1;
  for (let i = 0; i < ts.length; i++) {
    const v = adj[i];
    if (v == null || !Number.isFinite(v) || v <= 0) continue;
    const day = Math.floor((ts[i] + (result.meta?.gmtoffset ?? 0)) / 86400);
    if (day === lastDay) {
      c[c.length - 1] = round(v);
      continue;
    }
    lastDay = day;
    d.push(day);
    c.push(round(v));
  }
  return {
    symbol: String(result.meta?.symbol ?? symbol).toUpperCase(),
    name: result.meta?.longName ?? result.meta?.shortName ?? symbol,
    currency: result.meta?.currency ?? 'USD',
    type: typeof result.meta?.instrumentType === 'string' ? result.meta.instrumentType : undefined,
    d,
    c,
  };
}

const CACHE_OK = 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400';
const CACHE_MISSING = 'public, max-age=3600, s-maxage=3600';
const CACHE_REDIRECT = 'public, max-age=86400, s-maxage=86400';

const json = (body: unknown, status: number, cache: string) =>
  new Response(JSON.stringify(body), {
    status,
    // Same-origin only: the app calls this from its own pages, so there is no
    // access-control-allow-origin header and other sites cannot use it as a proxy.
    headers: { 'content-type': 'application/json', 'cache-control': cache, 'x-content-type-options': 'nosniff' },
  });

/** The one URL the CDN should ever cache for a symbol. */
export function canonicalHistoryPath(symbol: string): string {
  return `/api/history?symbol=${encodeURIComponent(canonicalSymbol(symbol))}`;
}

/**
 * GET /api/history?symbol=SPY
 *
 * Only the exact canonical URL does any work. Anything else (lower case, padding,
 * extra query parameters used to bust the CDN cache) gets a cheap, cacheable 301 to
 * the canonical URL, so the CDN keeps one entry per symbol and Yahoo is not hit again
 * for every variant. Unknown symbols are cached as 404s; only temporary upstream
 * failures (rate limits, timeouts, 5xx) are left uncached.
 */
export async function handleHistoryRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const raw = url.searchParams.get('symbol') ?? '';
  const symbol = canonicalSymbol(raw);
  if (!isValidSymbol(symbol)) {
    return json({ error: 'Provide a valid ?symbol=, for example ?symbol=SPY' }, 400, CACHE_MISSING);
  }
  const canonical = canonicalHistoryPath(symbol);
  if (url.pathname + url.search !== canonical) {
    return new Response(null, { status: 301, headers: { location: canonical, 'cache-control': CACHE_REDIRECT } });
  }
  try {
    const data = await fetchYahooHistory(symbol);
    return json(data, 200, CACHE_OK);
  } catch (e) {
    if (e instanceof SymbolNotFoundError) return json({ error: `No price history found for ${symbol}.` }, 404, CACHE_MISSING);
    return json({ error: 'Live data is unavailable right now. Try again in a few minutes.' }, 502, 'no-store');
  }
}
