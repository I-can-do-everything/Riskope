/**
 * Intraday prices for the Live view.
 *
 * GET /api/intraday?symbol=SPY&interval=5m returns the latest session's 1- or 5-minute
 * bars, the last price and the previous close from Yahoo's chart endpoint. When the
 * host has a FINNHUB_API_KEY, US listings also get Finnhub's real-time quote for the
 * last price. Without the key the Finnhub path is skipped entirely.
 *
 * Responses are cached at the edge for a minute while the market is open, so many
 * people watching the same ticker cost Yahoo (and Finnhub) one call a minute per data
 * centre, not one per person.
 */
import { canonicalSymbol, isValidSymbol, SymbolNotFoundError } from './yahoo.js';

export type IntradayInterval = '1m' | '5m';
export const INTRADAY_INTERVALS: readonly IntradayInterval[] = ['1m', '5m'];

export interface IntradayData {
  symbol: string;
  name: string;
  currency: string;
  type?: string;
  /** Exchange as Yahoo names it for people (NYSEArca, XETRA, Tokyo) and its short code (PCX, GER, JPX). */
  exchange: string;
  exchangeCode: string;
  /** IANA time zone of the exchange. */
  timezone: string;
  /** Last price and the time it was set, in Unix seconds. */
  price: number;
  time: number;
  previousClose: number;
  /** The regular session Yahoo reports as current, in Unix seconds. */
  session?: { start: number; end: number };
  interval: IntradayInterval;
  /** Bar times (Unix seconds) and closes for the latest session. */
  t: number[];
  c: number[];
  /** Where the last price came from. Bars always come from Yahoo. */
  source: 'yahoo' | 'finnhub';
  /** Server clock when this response was built, so the client can tell how long it sat in a cache. */
  fetchedAt: number;
}

export interface IntradayEnv {
  /** Optional Finnhub key (free tier). Never sent to the browser. */
  FINNHUB_API_KEY?: string;
}

const UPSTREAM_TIMEOUT_MS = 8000;
const FINNHUB_TIMEOUT_MS = 4000;
const round = (x: number) => Number(x.toPrecision(7));

export async function fetchYahooIntraday(rawSymbol: string, interval: IntradayInterval): Promise<IntradayData> {
  const symbol = canonicalSymbol(rawSymbol);
  if (!isValidSymbol(symbol)) throw new Error('Invalid symbol');
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=${interval}&includePrePost=false`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; riskope/1.0)' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (res.status === 404) throw new SymbolNotFoundError();
  if (!res.ok) throw new Error(`Upstream error ${res.status}`);
  const json = (await res.json()) as any;
  const result = json?.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta || !Number.isFinite(meta.regularMarketPrice)) throw new SymbolNotFoundError();
  const ts: number[] = result.timestamp ?? [];
  const closes: (number | null)[] = result.indicators?.quote?.[0]?.close ?? [];
  const t: number[] = [];
  const c: number[] = [];
  for (let i = 0; i < ts.length; i++) {
    const v = closes[i];
    if (v == null || !Number.isFinite(v) || v <= 0 || !Number.isFinite(ts[i])) continue;
    t.push(ts[i]);
    c.push(round(v));
  }
  const reg = meta.currentTradingPeriod?.regular;
  const prev = [meta.previousClose, meta.chartPreviousClose].find((x) => Number.isFinite(x) && x > 0);
  return {
    symbol: String(meta.symbol ?? symbol).toUpperCase(),
    name: meta.longName ?? meta.shortName ?? symbol,
    currency: meta.currency ?? 'USD',
    type: typeof meta.instrumentType === 'string' ? meta.instrumentType : undefined,
    exchange: String(meta.fullExchangeName ?? meta.exchangeName ?? ''),
    exchangeCode: String(meta.exchangeName ?? ''),
    timezone: String(meta.exchangeTimezoneName ?? 'UTC'),
    price: round(meta.regularMarketPrice),
    time: Number.isFinite(meta.regularMarketTime) ? meta.regularMarketTime : (t[t.length - 1] ?? 0),
    previousClose: round(prev ?? c[0] ?? meta.regularMarketPrice),
    session: Number.isFinite(reg?.start) && Number.isFinite(reg?.end) ? { start: reg.start, end: reg.end } : undefined,
    interval,
    t,
    c,
    source: 'yahoo',
    fetchedAt: Math.floor(Date.now() / 1000),
  };
}

/**
 * Finnhub's free plan quotes US stocks and ETFs. Yahoo writes share classes with a
 * dash (BRK-B) where Finnhub uses a dot (BRK.B). Anything with an exchange suffix,
 * an index caret, a currency pair or a crypto pair is left to Yahoo.
 */
export function finnhubSymbol(symbol: string): string | null {
  const m = /^([A-Z]{1,5})(?:-([A-Z]))?$/.exec(symbol);
  return m ? (m[2] ? `${m[1]}.${m[2]}` : m[1]) : null;
}

export interface FinnhubQuote {
  price: number;
  previousClose: number;
  time: number;
}

export async function fetchFinnhubQuote(symbol: string, key: string): Promise<FinnhubQuote | null> {
  const fh = finnhubSymbol(symbol);
  if (!fh || !key) return null;
  // The key goes in a header rather than the URL, so it never shows up in request logs.
  const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(fh)}`, {
    headers: { 'X-Finnhub-Token': key },
    signal: AbortSignal.timeout(FINNHUB_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const q = (await res.json()) as { c?: number; pc?: number; t?: number };
  // Finnhub answers an unknown symbol with zeros rather than an error.
  if (!q || !(q.c! > 0) || !(q.t! > 0)) return null;
  return { price: round(q.c!), previousClose: round(q.pc! > 0 ? q.pc! : q.c!), time: q.t! };
}

/** Yahoo's bars and session, with Finnhub's price when it is newer. Finnhub failing is never an error. */
export async function fetchIntraday(symbol: string, interval: IntradayInterval, env: IntradayEnv = {}): Promise<IntradayData> {
  const key = env.FINNHUB_API_KEY?.trim();
  const [yahoo, finnhub] = await Promise.allSettled([
    fetchYahooIntraday(symbol, interval),
    key ? fetchFinnhubQuote(canonicalSymbol(symbol), key) : Promise.resolve(null),
  ]);
  if (yahoo.status === 'rejected') throw yahoo.reason;
  const data = yahoo.value;
  const q = finnhub.status === 'fulfilled' ? finnhub.value : null;
  if (q && q.time >= data.time) {
    data.price = q.price;
    data.time = q.time;
    data.source = 'finnhub';
  }
  return data;
}

/** Edge cache times. Open markets: a minute. Closed markets: five minutes, so the open is not missed by much. */
export const CACHE_OPEN = 'public, max-age=15, s-maxage=60, stale-while-revalidate=30';
export const CACHE_CLOSED = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';
const CACHE_MISSING = 'public, max-age=3600, s-maxage=3600';
const CACHE_REDIRECT = 'public, max-age=86400, s-maxage=86400';

/** True while the session Yahoo reported is under way, give or take one bar. */
export function sessionIsLive(data: Pick<IntradayData, 'session'>, nowSec: number): boolean {
  const s = data.session;
  return !!s && nowSec >= s.start - 300 && nowSec <= s.end + 300;
}

export function canonicalIntradayPath(symbol: string, interval: IntradayInterval): string {
  return `/api/intraday?symbol=${encodeURIComponent(canonicalSymbol(symbol))}&interval=${interval}`;
}

const json = (body: unknown, status: number, cache: string) =>
  new Response(JSON.stringify(body), {
    status,
    // Same-origin only, like /api/history: no access-control-allow-origin header.
    headers: { 'content-type': 'application/json', 'cache-control': cache, 'x-content-type-options': 'nosniff' },
  });

/**
 * GET /api/intraday?symbol=SPY&interval=5m
 *
 * As with /api/history, only the exact canonical URL does any work and every other
 * spelling gets a cacheable 301 to it, so the CDN holds one entry per symbol and
 * interval. A missing interval means 5m.
 */
export async function handleIntradayRequest(request: Request, env: IntradayEnv = {}): Promise<Response> {
  const url = new URL(request.url);
  const symbol = canonicalSymbol(url.searchParams.get('symbol') ?? '');
  if (!isValidSymbol(symbol)) {
    return json({ error: 'Provide a valid ?symbol=, for example ?symbol=SPY' }, 400, CACHE_MISSING);
  }
  const rawInterval = url.searchParams.get('interval') ?? '5m';
  if (!(INTRADAY_INTERVALS as readonly string[]).includes(rawInterval)) {
    return json({ error: 'The interval must be 1m or 5m.' }, 400, CACHE_MISSING);
  }
  const interval = rawInterval as IntradayInterval;
  const canonical = canonicalIntradayPath(symbol, interval);
  if (url.pathname + url.search !== canonical) {
    return new Response(null, { status: 301, headers: { location: canonical, 'cache-control': CACHE_REDIRECT } });
  }
  try {
    const data = await fetchIntraday(symbol, interval, env);
    return json(data, 200, sessionIsLive(data, data.fetchedAt) ? CACHE_OPEN : CACHE_CLOSED);
  } catch (e) {
    if (e instanceof SymbolNotFoundError) return json({ error: `No intraday prices found for ${symbol}.` }, 404, CACHE_MISSING);
    return json({ error: 'Live prices are unavailable right now. The app will try again shortly.' }, 502, 'no-store');
  }
}
