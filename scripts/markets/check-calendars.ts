/**
 * Compares the rule-based exchange calendars in src/core/markets.ts with the days on
 * which Yahoo Finance actually has a daily bar for a main index or share of each
 * exchange. Run with: npm run check:calendars
 *
 * Prints, per exchange, the weekdays the calendar calls trading days but Yahoo has no
 * bar for (missed holidays) and the days Yahoo has a bar the calendar calls closed
 * (wrong holidays). Network: query1.finance.yahoo.com only. Nothing is written.
 */
import { MARKETS, sessionsOn, type MarketId } from '../../src/core/markets';

/*
 * Stand-ins were chosen for the exchanges whose index series on Yahoo has holes on
 * normal trading days; the ones listed trade only on their home exchange.
 */

const PROBES: [MarketId, string][] = [
  ['US', 'SPY'],
  ['XETRA', '^GDAXI'],
  ['LSE', '^FTSE'],
  ['EURONEXT', '^FCHI'],
  ['MILAN', 'ENI.MI'],
  ['SIX', 'NESN.SW'],
  ['BME', '^IBEX'],
  ['STO', 'VOLV-B.ST'],
  // Yahoo's OMX Helsinki 25 series has gaps on days the exchange traded, so a share is the better witness.
  ['HEL', 'NOKIA.HE'],
  ['JPX', '^N225'],
];

const FROM = Date.UTC(2023, 0, 1) / 1000;
const TO = Math.floor(Date.now() / 1000) - 3 * 86400;
/** The last day compared: the day before TO, whose bar is complete in every time zone. */
const LAST = TO - 86400;

async function barDays(symbol: string, tz: string): Promise<Set<string>> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${FROM}&period2=${TO}&interval=1d`;
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; riskope/1.0)' } });
  if (!r.ok) throw new Error(`${symbol}: HTTP ${r.status}`);
  const j = (await r.json()) as any;
  const res = j.chart.result[0];
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const closes: (number | null)[] = res.indicators.quote[0].close;
  return new Set((res.timestamp as number[]).filter((_, i) => closes[i] != null).map((t) => f.format(t * 1000)));
}

let total = 0;
let agree = 0;
for (const [id, symbol] of PROBES) {
  const def = MARKETS[id];
  const bars = await barDays(symbol, def.tz);
  const missed: string[] = [];
  const wrong: string[] = [];
  let n = 0;
  for (let t = FROM * 1000; t <= LAST * 1000; t += 86400_000) {
    const d = new Date(t);
    const [y, m, dd] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const iso = d.toISOString().slice(0, 10);
    const open = sessionsOn(def, y, m, dd).length > 0;
    n++;
    if (open && !bars.has(iso)) missed.push(iso);
    else if (!open && bars.has(iso)) wrong.push(iso);
  }
  total += n;
  agree += n - missed.length - wrong.length;
  console.log(`${id.padEnd(9)} ${symbol.padEnd(8)} weekdays ${n}, calendar open but no bar: ${missed.length} ${missed.join(' ')}; calendar closed but a bar: ${wrong.length} ${wrong.join(' ')}`);
}
console.log(`Agreement on ${total} exchange weekdays: ${((agree / total) * 100).toFixed(2)}%`);
