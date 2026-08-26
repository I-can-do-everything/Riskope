/**
 * Shared, dependency-free Yahoo Finance history fetcher.
 * Used by the Vercel function (api/history.ts), the Cloudflare Pages
 * function (functions/api/history.ts) and the Vite dev middleware.
 */

export interface PriceHistory {
  symbol: string;
  name: string;
  currency: string;
  /** Days since 1970-01-01 (UTC) for each bar. */
  d: number[];
  /** Split- and dividend-adjusted close. */
  c: number[];
}

const SYMBOL_RE = /^[A-Za-z0-9.\-^=]{1,15}$/;

export function isValidSymbol(symbol: string): boolean {
  return SYMBOL_RE.test(symbol);
}

const round = (x: number) => Number(x.toPrecision(6));

export async function fetchYahooHistory(symbol: string): Promise<PriceHistory> {
  if (!isValidSymbol(symbol)) throw new Error('Invalid symbol');
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=0&period2=9999999999&interval=1d&events=div%2Csplit&includeAdjustedClose=true`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; riskope/1.0)' },
  });
  if (!res.ok) throw new Error(`Upstream error ${res.status}`);
  const json = (await res.json()) as any;
  const result = json?.chart?.result?.[0];
  if (!result || !result.timestamp) throw new Error('Symbol not found');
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
    d,
    c,
  };
}

export async function handleHistoryRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const symbol = (url.searchParams.get('symbol') ?? '').trim();
  const headers = {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'cache-control': 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400',
  };
  if (!isValidSymbol(symbol)) {
    return new Response(JSON.stringify({ error: 'Provide a valid ?symbol=' }), { status: 400, headers });
  }
  try {
    const data = await fetchYahooHistory(symbol);
    return new Response(JSON.stringify(data), { status: 200, headers });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 502,
      headers: { ...headers, 'cache-control': 'no-store' },
    });
  }
}
