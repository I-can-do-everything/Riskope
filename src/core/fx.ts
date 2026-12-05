/**
 * Currency conversion for portfolios that mix markets. Every price series is
 * converted into one base currency before the analysis, so returns include the
 * currency moves an investor in that base currency actually experiences.
 *
 * Rates come from Yahoo Finance pairs quoted against the US dollar ("EURUSD=X" is
 * dollars per euro). Any currency can then be converted into any other through USD:
 * rate(from -> to) = usdPer(from) / usdPer(to).
 */
import type { PriceSeries } from './series';

/** Base currencies offered in the app. Each has a Yahoo series "<CODE>USD=X". */
export const BASE_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK', 'HKD', 'SGD', 'INR'] as const;
export type BaseCurrency = (typeof BASE_CURRENCIES)[number];

/** Quote units that are a fraction of a currency: London quotes most shares in pence. */
const MINOR: Record<string, [string, number]> = { GBp: ['GBP', 100], GBX: ['GBP', 100], ILA: ['ILS', 100], ZAc: ['ZAR', 100], ZAC: ['ZAR', 100] };

/** The ISO currency behind a quote unit, and how many quote units make one of it. */
export function majorCurrency(cur: string | undefined): { code: string; per: number } {
  const c = (cur ?? 'USD').trim();
  const m = MINOR[c];
  if (m) return { code: m[0], per: m[1] };
  return { code: c.toUpperCase() || 'USD', per: 1 };
}

/** The Yahoo symbol for dollars per one unit of `code`. */
export const fxSymbol = (code: string) => `${code}USD=X`;

/** True for a three-letter currency code the converter can handle. */
export const isCurrencyCode = (code: string) => /^[A-Z]{3}$/.test(code);

/** Calendar days an exchange rate may be carried forward to price an asset on a day without a fixing. */
export const FX_MAX_STALE_DAYS = 5;
/** A hole in the rate history longer than this many calendar days is reported. */
export const RATE_GAP_DAYS = 10;

export interface Conversion {
  series: PriceSeries;
  /** Quote currency of the original prices, as given (for example GBp). */
  from: string;
  to: string;
  /** Bars dropped because there was no usable rate within FX_MAX_STALE_DAYS. */
  dropped: number;
  /** Stretches where the asset had prices but the exchange rate did not, longer than RATE_GAP_DAYS. */
  rateGaps: { from: number; to: number }[];
  /** First day an exchange rate was available, when the rate history starts after the asset's. */
  rateStarts: number | null;
}

/** A lookup of the latest rate on or before a day, carried at most FX_MAX_STALE_DAYS. */
function asOf(rate: PriceSeries) {
  let j = 0;
  return (day: number): number | null => {
    // callers ask for increasing days, so the pointer only moves forward
    while (j + 1 < rate.d.length && rate.d[j + 1] <= day) j++;
    if (!rate.d.length || rate.d[j] > day || day - rate.d[j] > FX_MAX_STALE_DAYS) return null;
    return rate.c[j];
  };
}

/**
 * Convert a price series quoted in `from` into `to`. `usdRates` maps an ISO code to
 * its "<CODE>USD=X" series; USD itself needs no series. Throws when a needed rate
 * series is missing, so the caller can say which one.
 */
export function convertSeries(s: PriceSeries, from: string, to: string, usdRates: Record<string, PriceSeries>): Conversion {
  const src = majorCurrency(from);
  const dst = majorCurrency(to);
  const scale = 1 / src.per;
  if (src.code === dst.code) {
    const series = scale === 1 ? s : { ...s, c: s.c.map((v) => v * scale) };
    return { series, from, to: dst.code, dropped: 0, rateStarts: null, rateGaps: [] };
  }
  const need = [src.code, dst.code].filter((c) => c !== 'USD');
  for (const c of need) if (!usdRates[c]?.d.length) throw new Error(`No exchange rate history for ${c}.`);
  const fromRate = src.code === 'USD' ? null : asOf(usdRates[src.code]);
  const toRate = dst.code === 'USD' ? null : asOf(usdRates[dst.code]);
  const d: number[] = [];
  const c: number[] = [];
  let dropped = 0;
  const rateGaps: { from: number; to: number }[] = [];
  let lostSince = false;
  for (let i = 0; i < s.d.length; i++) {
    const a = fromRate ? fromRate(s.d[i]) : 1;
    const b = toRate ? toRate(s.d[i]) : 1;
    if (a == null || b == null || !(b > 0)) {
      dropped++;
      // only holes after the first converted price count as gaps; before it the rate has not started
      if (d.length) lostSince = true;
      continue;
    }
    if (lostSince && s.d[i] - d[d.length - 1] > RATE_GAP_DAYS) rateGaps.push({ from: d[d.length - 1], to: s.d[i] });
    lostSince = false;
    d.push(s.d[i]);
    c.push((s.c[i] * scale * a) / b);
  }
  const starts = Math.max(...need.map((k) => usdRates[k].d[0]));
  return {
    series: { ...s, d, c },
    from,
    to: dst.code,
    dropped,
    rateGaps,
    rateStarts: s.d.length && starts > s.d[0] ? starts : null,
  };
}

/** The last rate available for `code` in dollars per unit (1 for USD), or null. */
export function latestUsdPer(code: string, usdRates: Record<string, PriceSeries>): number | null {
  const { code: iso, per } = majorCurrency(code);
  if (iso === 'USD') return 1 / per;
  const s = usdRates[iso];
  if (!s?.c.length) return null;
  return s.c[s.c.length - 1] / per;
}
