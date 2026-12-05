/**
 * Pure helpers for the Live view: today's value of the portfolio from intraday quotes,
 * how old the prices are, and when to ask for them again.
 */
import { majorCurrency } from './fx';
import { MARKETS, marketIdFor, marketStatus, statusFromSession, type MarketId, type MarketStatus } from './markets';

/** What /api/intraday returns (server/intraday.ts), as the browser sees it. */
export interface Quote {
  symbol: string;
  name: string;
  currency: string;
  type?: string;
  exchange: string;
  exchangeCode: string;
  timezone: string;
  price: number;
  time: number;
  previousClose: number;
  session?: { start: number; end: number };
  interval: '1m' | '5m';
  t: number[];
  c: number[];
  source: 'yahoo' | 'finnhub';
  fetchedAt: number;
}

/* ------------------------------------------------------------ markets */

/** The market a symbol trades on: a rule-based calendar when Riskope has one, else Yahoo's session. */
export function statusOf(symbol: string, quote: Quote | undefined, now: number): { id: MarketId | null; label: string; status: MarketStatus } {
  const id = marketIdFor(symbol, quote?.type);
  if (id) return { id, label: MARKETS[id].name, status: marketStatus(MARKETS[id], now) };
  return { id: null, label: quote?.exchange || 'Unknown exchange', status: statusFromSession(quote?.session, now) };
}

/** Yahoo's FX symbol for the rate that turns one unit of `from` into `to`. */
export const fxPair = (from: string, to: string) => `${from}${to}=X`;

/* ------------------------------------------------------------ portfolio */

export interface LiveRow {
  symbol: string;
  /** Share of the portfolio among the holdings that have a quote (0-1). */
  weight: number;
  currency: string;
  price: number;
  previousClose: number;
  /** Change since the previous close in the holding's own currency. */
  change: number;
  /** Change of the exchange rate into the base currency, 0 when none is needed. */
  fxChange: number;
  /** The exchange rate was needed but is not loaded, so its move is left out. */
  fxMissing: boolean;
  /** Change in the base currency. */
  changeBase: number;
  valueStart: number;
  value: number;
  pnl: number;
  time: number;
  source: Quote['source'];
}

export interface LivePortfolio {
  rows: LiveRow[];
  valueStart: number;
  value: number;
  pnl: number;
  pnlPct: number;
  /** Portfolio value over the latest sessions, oldest first. Times in Unix seconds. */
  series: { t: number; v: number }[];
  /** Holdings with weight that have no quote yet (or could not get one). */
  missing: string[];
}

/** Bars plus the last price when it is newer than the last bar. */
function points(q: Quote): { t: number[]; c: number[] } {
  const t = q.t.slice();
  const c = q.c.slice();
  if (q.time > (t[t.length - 1] ?? 0)) {
    t.push(q.time);
    c.push(q.price);
  }
  return { t, c };
}

/** Last value at or before time `x`, or `fallback` before the first point. */
function at(p: { t: number[]; c: number[] }, x: number, fallback: number): number {
  let lo = 0;
  let hi = p.t.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (p.t[mid] <= x) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best < 0 ? fallback : p.c[best];
}

const MAX_POINTS = 400;
const DAY = 86400;

/**
 * Value the portfolio as if `amount` (in the base currency) had been split by the
 * weights at each holding's previous close. Prices move in each holding's own currency;
 * when that differs from the base currency, the exchange rate's move since its own
 * previous close is applied on top.
 */
export function livePortfolio(holdings: { symbol: string; weight: number }[], quotes: Record<string, Quote | undefined>, fx: Record<string, Quote | undefined>, base: string, amount: number): LivePortfolio {
  const held = holdings.filter((h) => h.weight > 0);
  const priced = held.filter((h) => quotes[h.symbol] && quotes[h.symbol]!.previousClose > 0);
  const missing = held.filter((h) => !priced.includes(h)).map((h) => h.symbol);
  const total = priced.reduce((s, h) => s + h.weight, 0);
  const legs = priced.map((h) => {
    const q = quotes[h.symbol]!;
    const code = majorCurrency(q.currency).code;
    const rate = code === base ? undefined : fx[fxPair(code, base)];
    return { h, q, code, rate, needsFx: code !== base, w: h.weight / total };
  });

  const rows: LiveRow[] = legs.map(({ h, q, code, rate, needsFx, w }) => {
    const change = q.price / q.previousClose - 1;
    const fxChange = rate && rate.previousClose > 0 ? rate.price / rate.previousClose - 1 : 0;
    const changeBase = (1 + change) * (1 + fxChange) - 1;
    const valueStart = amount * w;
    return {
      symbol: h.symbol,
      weight: w,
      currency: q.currency || code,
      price: q.price,
      previousClose: q.previousClose,
      change,
      fxChange,
      fxMissing: needsFx && !rate,
      changeBase,
      valueStart,
      value: valueStart * (1 + changeBase),
      pnl: valueStart * changeBase,
      time: q.time,
      source: q.source,
    };
  });
  const valueStart = rows.reduce((s, r) => s + r.valueStart, 0);
  const value = rows.reduce((s, r) => s + r.value, 0);

  // One time grid for everything: the union of bar times over the last 24 hours of data.
  const pts = legs.map((l) => ({ p: points(l.q), r: l.rate ? points(l.rate) : null, l }));
  const end = Math.max(0, ...pts.map((x) => x.p.t[x.p.t.length - 1] ?? 0));
  const grid = new Set<number>();
  for (const { p, r } of pts) {
    for (const t of p.t) if (t >= end - DAY) grid.add(t);
    if (r) for (const t of r.t) if (t >= end - DAY) grid.add(t);
  }
  let times = [...grid].sort((a, b) => a - b);
  if (times.length > MAX_POINTS) {
    const step = times.length / MAX_POINTS;
    times = Array.from({ length: MAX_POINTS - 1 }, (_, i) => times[Math.floor(i * step)]).concat(times[times.length - 1]);
  }
  const series = times.map((t) => ({
    t,
    v: pts.reduce((s, { p, r, l }) => {
      const px = at(p, t, l.q.previousClose) / l.q.previousClose;
      const fxr = r && l.rate ? at(r, t, l.rate.previousClose) / l.rate.previousClose : 1;
      return s + amount * l.w * px * fxr;
    }, 0),
  }));

  return { rows, valueStart, value, pnl: value - valueStart, pnlPct: valueStart > 0 ? value / valueStart - 1 : 0, series, missing };
}

/* ----------------------------------------------------------- freshness */

/**
 * How many minutes behind the clock the prices are, measured from the time stamps of
 * the prices themselves (median over markets that are open). Yahoo delays many
 * exchanges by 15 to 20 minutes, and the edge cache adds up to a minute. Returns null
 * when no market in the portfolio is open, since a closed market's last price is
 * simply the close.
 */
export function delayMinutes(quotes: Quote[], now: number): number | null {
  const ages = quotes.map((q) => Math.max(0, now / 1000 - q.time) / 60).sort((a, b) => a - b);
  if (!ages.length) return null;
  const mid = ages.length >> 1;
  return ages.length % 2 ? ages[mid] : (ages[mid - 1] + ages[mid]) / 2;
}

export function delayLabel(minutes: number | null): string {
  if (minutes == null) return 'No market in this portfolio is open';
  if (minutes < 1.5) return 'Delayed by about a minute or less';
  if (minutes > 120) return `Latest prices are about ${Math.round(minutes / 60)} hours old`;
  return `Delayed by about ${Math.round(minutes)} minutes`;
}

/* ------------------------------------------------------------ polling */

export const POLL_MS = 60_000;
export const MAX_BACKOFF_MS = 15 * 60_000;
/** Never sleep longer than this while waiting for a market to open, so a wrong clock or calendar heals. */
export const MAX_WAIT_MS = 6 * 3600_000;

/**
 * Milliseconds until the next request, or null for no timer at all.
 * Errors back off exponentially (2, 4, 8 minutes ... up to 15). With every market
 * closed the next poll waits for the earliest opening, plus half a minute for the
 * first bar to appear.
 */
export function nextPollDelay({ anyOpen, msToNextOpen, failures }: { anyOpen: boolean; msToNextOpen: number | null; failures: number }): number | null {
  if (failures > 0) return Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);
  if (anyOpen) return POLL_MS;
  if (msToNextOpen != null) return Math.min(Math.max(msToNextOpen + 30_000, POLL_MS), MAX_WAIT_MS);
  return null;
}

/** Spread requests from many tabs a little, so they do not all arrive in the same second. */
export const jitter = (ms: number, rand = Math.random()) => Math.round(ms * (0.9 + 0.2 * rand));

/** Screen readers hear at most one update in this long. */
export const ANNOUNCE_MS = 5 * 60_000;

const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * The notice for holdings that have no live price. Holdings that failed for the same reason
 * share one sentence, so a missing price function reads once rather than once per ticker.
 * `everything` says no holding has a price, so there is nothing left to scale up.
 */
export function missingPriceNotice(missing: string[], errors: Record<string, string | undefined>, everything: boolean): { title: string; text: string } | null {
  const groups = new Map<string, string[]>();
  for (const s of missing) {
    const why = errors[s];
    if (why) groups.set(why, [...(groups.get(why) ?? []), s]);
  }
  if (!groups.size) return null;
  const parts = [...groups].map(([why, syms]) =>
    everything && groups.size === 1 ? why : `${listOf(syms)} ${syms.length === 1 ? 'has' : 'have'} no live price. ${why}`,
  );
  const count = [...groups.values()].reduce((n, g) => n + g.length, 0);
  if (!everything) parts.push(`The value above leaves ${count === 1 ? 'it' : 'them'} out and scales the rest up to the full amount.`);
  return { title: everything ? 'No live prices' : 'Some holdings have no live price', text: parts.join(' ') };
}
