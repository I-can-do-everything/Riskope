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
/** Symbols in the bundled snapshot, once the index has arrived. */
let bundled: Set<string> | null = null;
const cache = new Map<string, Promise<PriceSeries>>();
const uploads = new Map<string, PriceSeries>();

export const OFFLINE_MESSAGE = "Couldn't reach the price service. Check your connection and try again.";

export function loadIndex(): Promise<DataIndex> {
  indexPromise ??= fetch('/data/index.json')
    .then((r) => {
      if (!r.ok) throw new Error('Failed to load data index');
      return r.json() as Promise<DataIndex>;
    })
    .then((idx) => {
      bundled = new Set(idx.assets.map((a) => a.s));
      return idx;
    });
  // let a later call try again if this one failed
  indexPromise.catch(() => (indexPromise = null));
  return indexPromise;
}

export function registerUpload(series: PriceSeries) {
  uploads.set(series.symbol, series);
  cache.set(series.symbol, Promise.resolve(series));
}

export function isUploaded(symbol: string) {
  return uploads.has(symbol);
}

/** Drop a failed or stale entry so the next loadSeries() call fetches again. */
export function forgetSeries(symbol: string) {
  const sym = symbol.toUpperCase();
  if (!uploads.has(sym)) cache.delete(sym);
}

/* Live lookups go through a small queue, so a link with many unknown tickers cannot
   fire dozens of serverless calls at once. */
const LIVE_CONCURRENCY = 4;
let liveActive = 0;
const liveQueue: (() => void)[] = [];
async function withLiveSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (liveActive >= LIVE_CONCURRENCY) await new Promise<void>((r) => liveQueue.push(r));
  liveActive++;
  try {
    return await fn();
  } finally {
    liveActive--;
    liveQueue.shift()?.();
  }
}

const isJson = (r: Response) => (r.headers.get('content-type') ?? '').includes('json');

/** fetch() that turns a network failure into a sentence a person can act on. */
async function get(url: string): Promise<Response> {
  try {
    return await fetch(url);
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
}

async function loadBundled(sym: string): Promise<PriceSeries | null> {
  const r = await get(`/data/${encodeURIComponent(sym)}.json`);
  // Static hosts answer a missing file with 404, or with an HTML fallback page.
  if (!r.ok || !isJson(r)) return null;
  return (await r.json()) as PriceSeries;
}

async function loadLive(sym: string): Promise<PriceSeries> {
  return withLiveSlot(async () => {
    const r = await get(`/api/history?symbol=${encodeURIComponent(sym)}`);
    if (!isJson(r)) {
      throw new Error(`${sym} is not in the bundled dataset and live prices are not available on this host. Upload a CSV with its prices instead.`);
    }
    const body = await r.json();
    if (!r.ok) throw new Error(body.error ?? `Could not load ${sym}.`);
    if (!body.d?.length) throw new Error(`No price history found for ${sym}.`);
    return body as PriceSeries;
  });
}

/**
 * Load a price history. Order: user upload -> bundled snapshot -> live serverless proxy.
 * The bundled file is requested straight away rather than after the index, so a first
 * visit needs one round trip instead of two.
 */
export function loadSeries(symbol: string): Promise<PriceSeries> {
  const sym = symbol.toUpperCase();
  const hit = cache.get(sym);
  if (hit) return hit;
  const p = (async () => {
    if (bundled === null || bundled.has(sym)) {
      const s = await loadBundled(sym);
      if (s) return s;
    }
    return loadLive(sym);
  })();
  cache.set(sym, p);
  p.catch(() => cache.delete(sym));
  return p;
}
