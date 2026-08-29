import type { PriceSeries } from '../core/series';

export interface AssetInfo {
  s: string;
  n: string;
  k: string;
  from: number;
  to: number;
}

export interface DataIndex {
  updated: string;
  assets: AssetInfo[];
}

let indexPromise: Promise<DataIndex> | null = null;
const cache = new Map<string, Promise<PriceSeries>>();
const uploads = new Map<string, PriceSeries>();

export function loadIndex(): Promise<DataIndex> {
  indexPromise ??= fetch('/data/index.json').then((r) => {
    if (!r.ok) throw new Error('Failed to load data index');
    return r.json();
  });
  return indexPromise;
}

export function registerUpload(series: PriceSeries) {
  uploads.set(series.symbol, series);
  cache.set(series.symbol, Promise.resolve(series));
}

export function isUploaded(symbol: string) {
  return uploads.has(symbol);
}

/**
 * Load a price history. Order: user upload -> bundled snapshot -> live serverless proxy.
 */
export function loadSeries(symbol: string): Promise<PriceSeries> {
  const sym = symbol.toUpperCase();
  const hit = cache.get(sym);
  if (hit) return hit;
  const p = (async () => {
    const idx = await loadIndex().catch(() => null);
    if (idx?.assets.some((a) => a.s === sym)) {
      const r = await fetch(`/data/${encodeURIComponent(sym)}.json`);
      if (r.ok) return (await r.json()) as PriceSeries;
    }
    const r = await fetch(`/api/history?symbol=${encodeURIComponent(sym)}`);
    const ct = r.headers.get('content-type') ?? '';
    if (!ct.includes('json')) {
      throw new Error(`${sym} is not in the bundled dataset and the live data function is unavailable. Upload a CSV instead.`);
    }
    const body = await r.json();
    if (!r.ok) throw new Error(body.error ?? `Could not load ${sym}`);
    if (!body.d?.length) throw new Error(`No data for ${sym}`);
    return body as PriceSeries;
  })();
  cache.set(sym, p);
  p.catch(() => cache.delete(sym));
  return p;
}
