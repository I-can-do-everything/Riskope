/**
 * What the price data covers, and what the analysis had to leave out to line the
 * holdings up. Riskope only uses days on which every holding has a price, so a late
 * start, an early end (a delisted ticker), gaps and mismatched holidays all change the
 * period quietly unless they are spelled out. This module spells them out.
 */
import { dayToISO, type PriceSeries } from './series';
import { majorCurrency, type RateSpike } from './fx';

export type DataSource = 'bundled' | 'live' | 'upload';

export interface SeriesInfo {
  source: DataSource;
  /** Quote currency of the original prices. */
  currency: string;
  /** Yahoo instrument type when known: EQUITY, ETF, INDEX, CRYPTOCURRENCY, MUTUALFUND. */
  type?: string;
  /** Set when the prices were converted into the base currency. */
  fx?: { to: string; rateStarts: number | null; dropped: number; rateGaps?: { from: number; to: number }[]; rateSpikes?: RateSpike[] };
}

export interface AssetCoverage {
  symbol: string;
  source: DataSource;
  currency: string;
  convertedTo?: string;
  /** First and last price inside the chosen years. */
  first: number;
  last: number;
  bars: number;
  /** Days in the shared period on which another holding has a price and this one does not. */
  missing: number;
  /** Stretches of more than GAP_DAYS calendar days without a price, inside the shared period. */
  gaps: { from: number; to: number }[];
  /** No prices for the last STOPPED_DAYS or more while other holdings continue. */
  stopped: boolean;
  isIndex: boolean;
}

export interface CoverageIssue {
  level: 'warn' | 'info';
  title: string;
  text: string;
  /** Holdings the issue is about, so the interface can offer to remove them. */
  symbols: string[];
}

export interface Coverage {
  assets: AssetCoverage[];
  /** The period every holding covers, which is the period analysed. */
  from: number;
  to: number;
  /** Days with a price for at least one holding inside that period. */
  calendarDays: number;
  /** Days actually used, when every holding has a price. */
  sharedDays: number;
  issues: CoverageIssue[];
}

/** A stretch longer than this many calendar days without a price counts as a gap. */
export const GAP_DAYS = 10;
/** A holding whose last price is this many days older than the others' has stopped. */
export const STOPPED_DAYS = 10;
/** Shared histories shorter than this many years get a warning. */
export const SHORT_YEARS = 3;

const years = (days: number) => days / 365.25;
const fmtYears = (y: number) => (y < 1 ? `${Math.max(1, Math.round(y * 12))} months` : `${y < 10 ? y.toFixed(1) : Math.round(y)} years`);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** First index with d[i] >= x. */
function lowerBound(d: number[], x: number) {
  let lo = 0;
  let hi = d.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (d[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Describe the coverage of `series` (already converted into the base currency) inside
 * [from, to]. `sharedDays` is the number of aligned days the analysis used.
 */
export function describeCoverage(series: PriceSeries[], info: Record<string, SeriesInfo>, from: number, to: number, sharedDays: number): Coverage {
  const clipped = series.map((s) => {
    const a = lowerBound(s.d, from);
    const b = lowerBound(s.d, to + 1);
    return { s, a, b, first: s.d[a], last: s.d[b - 1] };
  });
  const start = Math.max(...clipped.map((c) => c.first ?? Infinity));
  const end = Math.min(...clipped.map((c) => c.last ?? -Infinity));
  const maxLast = Math.max(...clipped.map((c) => c.last ?? -Infinity));

  const calendar = new Set<number>();
  for (const c of clipped) for (let i = c.a; i < c.b; i++) if (c.s.d[i] >= start && c.s.d[i] <= end) calendar.add(c.s.d[i]);

  const assets: AssetCoverage[] = clipped.map((c) => {
    const meta = info[c.s.symbol] ?? { source: 'bundled', currency: 'USD' };
    let inside = 0;
    const gaps: { from: number; to: number }[] = [];
    let prev: number | null = null;
    for (let i = c.a; i < c.b; i++) {
      const day = c.s.d[i];
      if (day < start || day > end) continue;
      inside++;
      if (prev != null && day - prev > GAP_DAYS) gaps.push({ from: prev, to: day });
      prev = day;
    }
    return {
      symbol: c.s.symbol,
      source: meta.source,
      currency: meta.currency,
      convertedTo: meta.fx?.to,
      first: c.first,
      last: c.last,
      bars: c.b - c.a,
      missing: Math.max(0, calendar.size - inside),
      gaps,
      stopped: c.last != null && maxLast - c.last >= STOPPED_DAYS,
      isIndex: meta.type === 'INDEX' || c.s.symbol.startsWith('^'),
    };
  });

  const issues: CoverageIssue[] = [];

  const stopped = assets.filter((a) => a.stopped);
  if (stopped.length) {
    const first = stopped.reduce((m, a) => (a.last < m.last ? a : m));
    const others = assets.filter((a) => !a.stopped).map((a) => a.last);
    issues.push({
      level: 'warn',
      title: `${list(stopped.map((a) => a.symbol))} ${stopped.length === 1 ? 'has' : 'have'} no recent prices`,
      text:
        `${stopped.map((a) => `${a.symbol} stops on ${dayToISO(a.last)}`).join(', ')}. ` +
        `A ticker that stops like this was usually delisted, merged, renamed or moved to another exchange. ` +
        `Every holding needs a price each day, so the results end on ${dayToISO(first.last)} even though the other holdings continue to ${dayToISO(Math.max(...others))}. ` +
        `Remove ${stopped.length === 1 ? 'it' : 'them'}, or replace ${stopped.length === 1 ? 'it' : 'them'} with the new ticker, to analyse the recent period.`,
      symbols: stopped.map((a) => a.symbol),
    });
  }

  const latest = assets.reduce((m, a) => (a.first > m.first ? a : m));
  const othersStart = Math.min(...assets.filter((a) => a !== latest).map((a) => a.first));
  if (assets.length > 1 && years(latest.first - othersStart) >= 0.5) {
    const lost = fmtYears(years(latest.first - othersStart));
    const fx = info[latest.symbol]?.fx;
    const byRate = fx?.rateStarts != null && fx.rateStarts >= latest.first - 7;
    issues.push({
      // a warning when more history is left out than is used, otherwise a note
      level: latest.first - othersStart > end - start ? 'warn' : 'info',
      title: `The results start on ${dayToISO(latest.first)} because of ${latest.symbol}`,
      text: byRate
        ? `${latest.symbol} is priced in ${info[latest.symbol].currency}, and the ${fx!.to} exchange rate Riskope uses starts on ${dayToISO(fx!.rateStarts!)}. The other holdings go back to ${dayToISO(othersStart)}, so about ${lost} of their history is not used.`
        : `${latest.symbol} has prices from ${dayToISO(latest.first)} onwards. The other holdings go back to ${dayToISO(othersStart)}, so about ${lost} of their history is not used. Remove ${latest.symbol}, or choose a start year yourself, if the longer period matters more.`,
      symbols: [latest.symbol],
    });
  }

  const span = years(end - start);
  if (Number.isFinite(span) && span < SHORT_YEARS) {
    issues.push({
      level: 'warn',
      title: `Only ${fmtYears(span)} of shared history`,
      text: `Volatility, correlations and the optimizers all learn from this one stretch of data. With less than ${SHORT_YEARS} years it may not include a single bad market, so treat the numbers as rough.`,
      symbols: [],
    });
  }

  const gappy = assets.filter((a) => a.gaps.length);
  if (gappy.length) {
    const longest = (a: AssetCoverage) => a.gaps.reduce((m, g) => (g.to - g.from > m.to - m.from ? g : m));
    issues.push({
      level: 'warn',
      title: `Missing stretches in ${list(gappy.map((a) => a.symbol))}`,
      text:
        gappy
          .map((a) => {
            const g = longest(a);
            const fromRate = (info[a.symbol]?.fx?.rateGaps ?? []).some((r) => r.from === g.from && r.to === g.to);
            return `${a.symbol} has ${a.gaps.length === 1 ? 'a gap' : `${a.gaps.length} gaps`} of more than ${GAP_DAYS} days, the longest from ${dayToISO(g.from)} to ${dayToISO(g.to)}${
              fromRate
                ? `, where Yahoo Finance has no ${[...new Set([majorCurrency(info[a.symbol].currency).code, info[a.symbol].fx!.to])].filter((c) => c !== 'USD').join(' or ')} exchange rate`
                : ''
            }`;
          })
          .join('; ') +
        '. Riskope does not invent prices for a gap: the whole move across it counts as one day, which can make volatility look lower and that one day look extreme.',
      symbols: gappy.map((a) => a.symbol),
    });
  }

  const skipped = calendar.size - sharedDays;
  if (skipped > 0 && assets.length > 1) {
    // group holdings that miss the same number of days, which usually share a market calendar
    const byCount = new Map<number, string[]>();
    for (const a of assets) if (a.missing > 0) byCount.set(a.missing, [...(byCount.get(a.missing) ?? []), a.symbol]);
    const groups = [...byCount].sort((a, b) => b[0] - a[0]).slice(0, 3);
    const crypto = assets.some((a) => info[a.symbol]?.type === 'CRYPTOCURRENCY' || /^[A-Z0-9]+-(USD|EUR|GBP|JPY|CAD|AUD)$/.test(a.symbol));
    issues.push({
      level: 'info',
      title: `${skipped.toLocaleString('en-US')} of ${calendar.size.toLocaleString('en-US')} trading days were skipped`,
      text:
        `On those days at least one holding had no price, ${crypto ? 'mostly because crypto also trades at weekends and exchanges close on different holidays' : 'mostly because exchanges close on different holidays'}` +
        (groups.length
          ? ` (${groups.map(([n, syms]) => `${list(syms.length > 4 ? [...syms.slice(0, 3), `${syms.length - 3} more`] : syms)} ${syms.length === 1 ? 'misses' : 'each miss'} ${n.toLocaleString('en-US')}`).join('; ')})`
          : '') +
        `. The price change over a skipped day is counted on the next shared day, so no gain or loss is lost, but daily figures are measured on the shared days only.`,
      symbols: [],
    });
  }

  const converted = assets.filter((a) => a.convertedTo);
  if (converted.length) {
    const to = converted[0].convertedTo!;
    issues.push({
      level: 'info',
      title: `Converted into ${to}`,
      text: `${list(converted.map((a) => `${a.symbol} (${a.currency})`))} ${converted.length === 1 ? 'is' : 'are'} converted into ${to} with Yahoo Finance’s daily exchange rate, so the returns include currency moves, as they would for an investor who spends ${to}.`,
      symbols: [],
    });
  }

  // bad one-day exchange-rate fixings that convertSeries left out, inside the analysed period
  const spikeKey = (x: RateSpike) => `${x.code ?? ''}:${x.day}`;
  const spikes = new Map<string, RateSpike>();
  for (const a of assets) for (const x of info[a.symbol]?.fx?.rateSpikes ?? []) if (x.day >= start && x.day <= end) spikes.set(spikeKey(x), x);
  if (spikes.size) {
    const all = [...spikes.values()].sort((a, b) => a.day - b.day);
    const worst = all.reduce((m, x) => (Math.abs(x.move) > Math.abs(m.move) ? x : m));
    const codes = [...new Set(all.map((x) => x.code).filter(Boolean))] as string[];
    const pctMove = `${worst.move > 0 ? '+' : ''}${(worst.move * 100).toFixed(1)}%`;
    issues.push({
      level: 'info',
      title: `${all.length} bad exchange-rate ${all.length === 1 ? 'fixing was' : 'fixings were'} left out`,
      text:
        `Yahoo Finance’s daily ${codes.length ? list(codes) : ''} rate against the dollar has ${all.length === 1 ? 'a day' : `${all.length} days`} in this period that ${all.length === 1 ? 'jumps' : 'jump'} and ${all.length === 1 ? 'returns' : 'return'} the next day, which the currency did not do; the largest is ${pctMove} on ${dayToISO(worst.day)}. ` +
        `Riskope ignores ${all.length === 1 ? 'that fixing' : 'those fixings'} and prices ${all.length === 1 ? 'the day' : 'those days'} with the previous rate, so ${all.length === 1 ? 'it does not turn into an extreme day' : 'they do not turn into extreme days'} in your results.`,
      symbols: [],
    });
  }

  const indexes = assets.filter((a) => a.isIndex);
  if (indexes.length) {
    issues.push({
      level: 'info',
      title: `${list(indexes.map((a) => a.symbol))} ${indexes.length === 1 ? 'is a market index' : 'are market indexes'}`,
      text: `An index level leaves out dividends, so its returns are lower than those of a fund that tracks it, by roughly the dividend yield each year. You cannot buy an index directly.`,
      symbols: [],
    });
  }

  return { assets, from: start, to: end, calendarDays: calendar.size, sharedDays, issues };
}
