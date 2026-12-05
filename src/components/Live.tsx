import { useEffect, useMemo, useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { ANNOUNCE_MS, delayLabel, delayMinutes, fxPair, livePortfolio, missingPriceNotice, statusOf, type Quote } from '../core/live';
import { majorCurrency } from '../core/fx';
import { MARKETS, type MarketStatus } from '../core/markets';
import { useLiveFeed } from '../lib/live';
import { compactMoney, money, signedPct } from '../lib/format';
import { usePalette } from '../lib/palette';
import type { Holding } from '../lib/state';
import { Button, Card, ChartFigure, FigureRow, Hint, Kpi, Notice, ScrollX, Skeleton, TooltipBox, edgeTick } from './ui';

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dayTimeFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
/** The time, with the weekday when it is not today: "14:05" or "Fri 21:00". */
const stamp = (sec: number) => {
  const d = new Date(sec * 1000);
  return d.toDateString() === new Date().toDateString() ? timeFmt.format(d) : `${dayFmt.format(d)} ${timeFmt.format(d)}`;
};
const stampTick = edgeTick(stamp);

/** A price in its own currency: "$728.08", "€191.06", "2,345 GBp". */
function priceText(x: number, currency: string): string {
  const digits = x >= 1000 ? 2 : x >= 1 ? 2 : 4;
  if (/^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
    } catch {
      // fall through for codes Intl does not know
    }
  }
  return `${x.toLocaleString('en-US', { maximumFractionDigits: digits })} ${currency}`;
}

const signedMoney = (x: number) => (Math.abs(x) < 0.5 ? money(0) : `${x > 0 ? '+' : '\u2212'}${money(Math.abs(x))}`);

/** Direction in words as well as colour. */
function Change({ value, children }: { value: number; children: string }) {
  // The sign carries the direction; colour stays ink so red never reads as the brand.
  return <span className={`num ${Math.abs(value) > 0.00005 ? 'text-ink' : 'text-ink-3'}`}>{children}</span>;
}

function statusText(s: MarketStatus): string {
  const at = (ms?: number) => (ms ? dayTimeFmt.format(ms) : '');
  switch (s.reason) {
    case 'open':
      return s.closesAt ? `Open until ${timeFmt.format(s.closesAt)} your time${s.earlyClose ? `, an early close for ${s.earlyClose}` : ''}` : 'Open around the clock';
    case 'lunch':
      return `Lunch break, reopens at ${timeFmt.format(s.nextOpen!)} your time`;
    case 'pre':
      return s.nextOpen ? `Closed, opens ${at(s.nextOpen)} your time` : 'Closed';
    case 'post':
      return s.nextOpen ? `Closed for the day, opens ${at(s.nextOpen)} your time` : 'Closed for the day';
    case 'weekend':
      return s.nextOpen ? `Closed for the weekend, opens ${at(s.nextOpen)} your time` : 'Closed for the weekend';
    case 'holiday':
      return `Closed for ${s.holiday}${s.nextOpen ? `, opens ${at(s.nextOpen)} your time` : ''}`;
    default:
      return 'Closed, with no opening time known';
  }
}

export function Live({ holdings, uploads, base, amount, onAnnounce }: { holdings: Holding[]; uploads: string[]; base: string; amount: number; onAnnounce: (s: string) => void }) {
  const C = usePalette();
  const [paused, setPaused] = useState(false);
  const [speak, setSpeak] = useState(true);
  const [spoken, setSpoken] = useState('');
  const lastSpoken = useRef(0);

  const uploaded = holdings.filter((h) => uploads.includes(h.symbol)).map((h) => h.symbol);
  const symKey = holdings.filter((h) => !uploads.includes(h.symbol)).map((h) => h.symbol).join(',');
  const symbols = useMemo(() => (symKey ? symKey.split(',') : []), [symKey]);
  const [fxNeeded, setFxNeeded] = useState<string[]>([]);
  const feed = useLiveFeed({ symbols, context: fxNeeded, enabled: !paused });
  const { quotes, now } = feed;

  // Exchange rates follow from the currencies the quotes turn out to be in.
  useEffect(() => {
    const pairs = new Set<string>();
    for (const s of symbols) {
      const q = quotes[s];
      if (!q) continue;
      const code = majorCurrency(q.currency).code;
      if (code !== base) pairs.add(fxPair(code, base));
    }
    const next = [...pairs].sort();
    setFxNeeded((prev) => (prev.join() === next.join() ? prev : next));
  }, [quotes, symbols, base]);

  const fx = useMemo(() => Object.fromEntries(fxNeeded.map((p) => [p, quotes[p]])), [fxNeeded, quotes]);
  const port = useMemo(() => livePortfolio(holdings.filter((h) => !uploads.includes(h.symbol)), quotes, fx, base, amount), [holdings, uploads, quotes, fx, base, amount]);

  const markets = useMemo(() => {
    const m = new Map<string, { label: string; status: MarketStatus; symbols: string[] }>();
    for (const s of symbols) {
      const st = statusOf(s, quotes[s], now);
      const k = st.id ?? `?${st.label}`;
      const cur = m.get(k) ?? { label: st.label, status: st.status, symbols: [] };
      cur.symbols.push(s);
      m.set(k, cur);
    }
    return [...m.entries()];
  }, [symbols, quotes, now]);

  const openQuotes = symbols.filter((s) => quotes[s] && statusOf(s, quotes[s], now).status.open).map((s) => quotes[s] as Quote);
  const delay = delayMinutes(openQuotes, now);
  const openCount = markets.filter(([, m]) => m.status.open).length;
  const usesFinnhub = Object.values(quotes).some((q) => q.source === 'finnhub');
  const ready = port.rows.length > 0;
  const firstLoad = !ready && symbols.some((s) => !feed.errors[s]);
  // Every holding has failed, so the figures and the chart have nothing to wait for.
  const noPrices = !ready && !firstLoad;
  const missingNotice = missingPriceNotice(port.missing, feed.errors, noPrices);

  // Polite, throttled read-outs: at most one summary every five minutes, never while paused.
  const summary = `Portfolio ${money(port.value)}, ${port.pnl >= 0 ? 'up' : 'down'} ${money(Math.abs(port.pnl))} or ${signedPct(port.pnlPct, 2)} since the previous close. ${delayLabel(delay)}.`;
  const summaryRef = useRef(summary);
  summaryRef.current = summary;
  useEffect(() => {
    if (!ready || paused || !speak || feed.lastSuccess == null) return;
    const t = Date.now();
    if (!lastSpoken.current) {
      lastSpoken.current = t;
      return;
    }
    if (t - lastSpoken.current < ANNOUNCE_MS) return;
    lastSpoken.current = t;
    setSpoken(summaryRef.current);
  }, [feed.lastSuccess, ready, paused, speak]);

  const togglePause = () => {
    setPaused((p) => !p);
    onAnnounce(paused ? 'Live updates resumed.' : 'Live updates paused. Prices stay as they are until you resume.');
  };

  const statusLine = paused
    ? 'Paused. Prices stay as they are until you resume.'
    : feed.failures > 0 && feed.nextAt
      ? `Some prices could not be loaded${feed.failures > 1 ? ` ${feed.failures} times in a row` : ''}, so requests are spaced out. Trying again at ${timeFmt.format(feed.nextAt)}.`
      : openCount === 0 && feed.nextAt
        ? `Every market here is closed, so no prices are requested until one opens. The next check is on ${dayTimeFmt.format(feed.nextAt)}.`
        : feed.nextAt
          ? `Next update at about ${timeFmt.format(feed.nextAt)}.`
          : feed.loading
            ? 'Loading prices…'
            : 'No further updates are scheduled.';

  const chartData = port.series;
  const lo = Math.min(port.valueStart, ...chartData.map((p) => p.v));
  const hi = Math.max(port.valueStart, ...chartData.map((p) => p.v));
  const pad = Math.max((hi - lo) * 0.1, port.valueStart * 0.001);

  return (
    <div className="space-y-10">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p className="max-w-[40rem] text-xs text-ink-2">
            Today&rsquo;s prices for your holdings, as if {money(amount)} had been invested with your weights at the previous close. Prices refresh about once a minute
            while a market is open and this tab is in view.
          </p>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={feed.refresh} disabled={paused}>
              <RefreshCw size={14} aria-hidden /> Refresh now
            </Button>
            <Button size="sm" variant="secondary" onClick={togglePause}>
              {paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />} {paused ? 'Resume live updates' : 'Pause live updates'}
            </Button>
          </div>
        </div>

        <FigureRow className="mt-6" cols="xl:grid-cols-4">
          {ready ? (
            <>
              <Kpi label="Value now" value={money(port.value)} sub={<>from {money(port.valueStart)} at the previous close</>} />
              <Kpi
                label={openCount ? 'Today' : 'Latest session'}
                value={signedMoney(port.pnl)}
                sub={
                  <>
                    <span className="num text-ink-2">{signedPct(port.pnlPct, 2)}</span>, {port.pnl > 0.5 ? 'up' : port.pnl < -0.5 ? 'down' : 'unchanged'} since the previous close
                  </>
                }
              />
            </>
          ) : noPrices ? (
            <>
              <Kpi label="Value now" value="—" sub="No holding has a live price" />
              <Kpi label="Latest session" value="—" sub="Shown once a price arrives" />
            </>
          ) : (
            [0, 1].map((i) => (
              <div key={i} aria-hidden>
                <Skeleton className="h-4 w-16" />
                <Skeleton className="mt-3 h-9 w-28" />
                <Skeleton className="mt-3 h-3 w-28" />
              </div>
            ))
          )}
          <Kpi
            label="Markets"
            value={markets.length ? `${openCount} of ${markets.length} open` : '—'}
            sub={markets.length === 1 ? statusText(markets[0][1].status) : 'Hours and holidays are listed below'}
          />
          <Kpi
            label="Prices"
            value={delay == null ? 'Last close' : `${Math.max(1, Math.round(delay))} min old`}
            sub={usesFinnhub && delay != null && delay < 1.5 ? 'Real-time quotes from Finnhub, cached for up to a minute' : delayLabel(delay)}
            hint="Measured from the time stamps of the prices themselves. Yahoo Finance delays quotes from many exchanges, often by 15 to 20 minutes outside the US, and each answer may sit in the site’s cache for up to a minute so that many visitors share one request."
          />
        </FigureRow>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-ink-3">
          <p aria-live="off">
            {statusLine}
            {feed.lastSuccess && <> Last answer received at {timeFmt.format(feed.lastSuccess)}.</>}{' '}
            {usesFinnhub ? 'US prices are real-time quotes from Finnhub; the rest come from Yahoo Finance.' : 'Prices come from Yahoo Finance.'}
          </p>
          <label className="inline-flex h-8 cursor-pointer items-center gap-2 text-ink-2">
            <input type="checkbox" className="h-4 w-4" checked={speak} onChange={(e) => setSpeak(e.target.checked)} />
            Read out a summary every 5 minutes
          </label>
        </div>
      </div>

      {uploaded.length > 0 && (
        <Notice title={`${uploaded.join(', ')} ${uploaded.length === 1 ? 'is' : 'are'} not in the live view`}>
          {uploaded.length === 1 ? 'It came' : 'They came'} from a file you uploaded, and there is no live price for an uploaded series. The other holdings are scaled up to fill
          the portfolio.
        </Notice>
      )}
      {missingNotice && (
        <Notice tone="warn" title={missingNotice.title}>
          {missingNotice.text}
        </Notice>
      )}
      {port.rows.some((r) => r.fxMissing) && (
        <Notice tone="warn" title="Exchange rates are missing">
          Today&rsquo;s move in the exchange rate into {base} could not be loaded for {port.rows.filter((r) => r.fxMissing).map((r) => r.symbol).join(', ')}, so those holdings
          count only their price change.
        </Notice>
      )}

      <Card title={openCount ? 'Portfolio value today' : 'Portfolio value in the latest session'} subtitle={ready ? `Since each market’s previous close, in ${base}. Times are shown in your time zone.` : undefined}>
        {firstLoad ? (
          <Skeleton className="h-56 w-full" />
        ) : noPrices ? (
          <p className="text-sm text-ink-2">The chart appears once at least one holding has a live price.</p>
        ) : chartData.length < 2 ? (
          <p className="text-sm text-ink-2">There are no intraday prices yet for this session. Funds that price once a day only show their latest close.</p>
        ) : (
          <ChartFigure
            heightClass="h-56"
            summary={
              <>
                The portfolio moved from {money(port.valueStart)} at the previous close to {money(port.value)} by {stamp(chartData[chartData.length - 1].t)}, a change of{' '}
                {signedPct(port.pnlPct, 2)}. The lowest point was {money(lo)} and the highest {money(hi)}. The dashed line marks the previous close.
              </>
            }
            table={{
              caption: 'Portfolio value through the latest sessions',
              columns: ['Time', 'Value', 'Change'],
              rows: chartData.filter((_, i) => i % 3 === 0 || i === chartData.length - 1).map((p) => [stamp(p.t), money(p.v), signedPct(p.v / port.valueStart - 1, 2)]),
            }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart accessibilityLayer={false} data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  // Only the first and last times: labels with a weekday are long and would collide on a phone.
                  ticks={[chartData[0].t, chartData[chartData.length - 1].t]}
                  interval={0}
                  tickFormatter={stamp}
                  tick={stampTick}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis domain={[lo - pad, hi + pad]} tickFormatter={(v: number) => (hi > 1e6 ? compactMoney(v) : money(v))} width={hi > 1e6 ? 60 : 72} allowDataOverflow axisLine={false} tickLine={false} />
                <ReferenceLine y={port.valueStart} stroke={C.neutral} strokeDasharray="4 4" />
                <Tooltip
                  isAnimationActive={false}
                  content={({ active, payload }: any) =>
                    active && payload?.length ? (
                      <TooltipBox
                        title={stamp(payload[0].payload.t)}
                        rows={[
                          { color: C.series[0], label: 'Value', value: money(payload[0].payload.v) },
                          { label: 'Since the previous close', value: signedPct(payload[0].payload.v / port.valueStart - 1, 2) },
                        ]}
                      />
                    ) : null
                  }
                />
                {/* Updates arrive every minute, so the line is redrawn without animation. */}
                <Line dataKey="v" name="Portfolio value" stroke={C.series[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartFigure>
        )}
      </Card>

      <Card title="Holdings">
        <ScrollX label="Live prices for each holding">
          <table className="w-full min-w-[44rem] text-xs">
            <caption className="sr-only">Latest price and change since the previous close for each holding</caption>
            <thead>
              <tr className="text-left text-ink-3 shadow-[inset_0_-1px_0_var(--rule-2)]">
                <th scope="col" className="py-2 pr-3 font-normal">Ticker</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Last price</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Change</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">
                  <span className="inline-flex items-center gap-1">
                    In {base} <Hint label={`Change in ${base}`} text={`The price change combined with the move in the exchange rate into ${base} since its own previous close.`} />
                  </span>
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Value</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Profit or loss</th>
                <th scope="col" className="py-2 font-normal">Price time</th>
              </tr>
            </thead>
            <tbody>
              {symbols.map((s) => {
                const r = port.rows.find((x) => x.symbol === s);
                const q = quotes[s];
                return (
                  <tr key={s} className="[&+&]:shadow-[inset_0_1px_0_var(--rule)]">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      <span className="num font-medium text-ink">{s}</span>
                      {q?.name && q.name !== s && <span className="block max-w-[16rem] truncate text-ink-3">{q.name}</span>}
                    </th>
                    {r && q ? (
                      <>
                        <td className="num py-2 pr-3 text-right">{priceText(r.price, r.currency)}</td>
                        <td className="py-2 pr-3 text-right">
                          <Change value={r.change}>{signedPct(r.change, 2)}</Change>
                        </td>
                        <td className="py-2 pr-3 text-right">{majorCurrency(r.currency).code === base ? <span className="text-ink-3">same</span> : <Change value={r.changeBase}>{signedPct(r.changeBase, 2)}</Change>}</td>
                        <td className="num py-2 pr-3 text-right">{money(r.value)}</td>
                        <td className="py-2 pr-3 text-right">
                          <Change value={r.pnl}>{signedMoney(r.pnl)}</Change>
                        </td>
                        <td className="num py-2 text-ink-3">
                          {stamp(r.time)}
                          {r.source === 'finnhub' && ' (Finnhub)'}
                        </td>
                      </>
                    ) : (
                      <td colSpan={6} className="py-2 text-xs text-ink-2">
                        {feed.errors[s] ? 'No live price' : holdings.find((h) => h.symbol === s)?.weight ? 'Loading…' : 'Weight 0%, shown for reference once loaded.'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollX>
      </Card>

      <Card title="Market hours" subtitle="Regular sessions only. Pre-market and after-hours trading is not counted as open.">
        <ul>
          {markets.map(([k, m]) => (
            <li key={k} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2 text-xs [&+&]:shadow-[inset_0_1px_0_var(--rule)]">
              <span className="min-w-0">
                <span className="mr-3 inline-flex w-16 items-center gap-2 font-medium text-ink">
                  <span aria-hidden className={`h-2 w-2 rounded-full ${m.status.open ? 'bg-good' : 'shadow-[inset_0_0_0_1.5px_var(--ink-3)]'}`} />
                  {m.status.open ? 'Open' : 'Closed'}
                </span>
                <span className="text-ink">{m.label}</span>
                <span className="num ml-3 text-ink-3">{m.symbols.join(', ')}</span>
              </span>
              <span className="text-ink-2">{statusText(m.status)}</span>
            </li>
          ))}
        </ul>
        {markets.some(([k]) => k.startsWith('?')) && (
          <p className="mt-3 text-xs text-ink-3">
            For exchanges without a holiday calendar in Riskope, the open or closed state comes from the session Yahoo reports, which knows the hours but not the next opening.
          </p>
        )}
        <p className="mt-3 text-xs text-ink-3">
          Holiday calendars cover {Object.values(MARKETS).filter((m) => m.holidays).length} exchanges and are worked out from each exchange&rsquo;s rules, so closures announced at
          short notice are not included.
        </p>
      </Card>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {spoken}
      </div>
    </div>
  );
}
