/**
 * Price data for the evaluation. Bundled symbols come from public/data (the same
 * files the app ships); extra symbols are downloaded once from Yahoo Finance into
 * .cache/eval/prices, which is gitignored. Run `npm run eval:data` to fill the cache.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchYahooHistory } from '../../server/yahoo';
import { isoToDay, type PriceSeries } from '../../src/core/series';
import { EVAL_END_ISO, EVAL_START_ISO, UNIVERSE, type UniverseAsset } from './universe';

export const ROOT = join(import.meta.dirname, '..', '..');
export const CACHE_DIR = join(ROOT, '.cache', 'eval', 'prices');

const fileName = (s: string) => `${s.replace(/[^A-Z0-9.\-=^]/g, '_')}.json`;

export function seriesPath(a: UniverseAsset): string {
  return a.bundled ? join(ROOT, 'public', 'data', fileName(a.s)) : join(CACHE_DIR, fileName(a.s));
}

/** The 13-week Treasury bill yield in percent (Yahoo symbol ^IRX), used as the risk-free rate. */
export const TBILL: UniverseAsset = { s: '^IRX', k: 'Bonds', bundled: false };

/** Download every extra symbol that is not cached yet. Failures are reported, not fatal. */
export async function fillCache(force = false): Promise<{ fetched: string[]; failed: string[] }> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const todo = [...UNIVERSE, TBILL].filter((a) => !a.bundled && (force || !existsSync(seriesPath(a))));
  const fetched: string[] = [];
  const failed: string[] = [];
  for (const a of todo) {
    try {
      const h = await fetchYahooHistory(a.s);
      writeFileSync(seriesPath(a), JSON.stringify({ symbol: a.s, name: h.name, d: h.d, c: h.c }));
      fetched.push(a.s);
    } catch (e) {
      failed.push(`${a.s}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { fetched, failed };
}

export interface LoadedAsset extends UniverseAsset {
  series: PriceSeries;
}

/** Load the universe, clipped to the evaluation period. Missing files are skipped. */
export function loadUniverse(): { assets: LoadedAsset[]; missing: string[] } {
  const from = isoToDay(EVAL_START_ISO);
  const to = isoToDay(EVAL_END_ISO);
  const assets: LoadedAsset[] = [];
  const missing: string[] = [];
  for (const a of UNIVERSE) {
    const p = seriesPath(a);
    if (!existsSync(p)) {
      missing.push(a.s);
      continue;
    }
    const raw = JSON.parse(readFileSync(p, 'utf8')) as PriceSeries;
    const d: number[] = [];
    const c: number[] = [];
    for (let i = 0; i < raw.d.length; i++) {
      if (raw.d[i] < from || raw.d[i] > to || !(raw.c[i] > 0)) continue;
      d.push(raw.d[i]);
      c.push(raw.c[i]);
    }
    assets.push({ ...a, series: { symbol: a.s, name: raw.name ?? a.s, d, c } });
  }
  return { assets, missing };
}

/** Prices of one series on the days of a reference calendar (intersection), like the app's alignment. */
export function onCalendar(series: PriceSeries, calendar: number[]): { d: number[]; c: number[] } {
  const m = new Map<number, number>();
  for (let i = 0; i < series.d.length; i++) m.set(series.d[i], series.c[i]);
  const d: number[] = [];
  const c: number[] = [];
  for (const day of calendar) {
    const v = m.get(day);
    if (v !== undefined) {
      d.push(day);
      c.push(v);
    }
  }
  return { d, c };
}

export interface CalendarAsset {
  s: string;
  k: string;
  d: number[];
  c: number[];
}

/** Daily-rebalanced preset portfolios from the app, so the tests also cover mixes people actually use. */
export const EVAL_PORTFOLIOS: { s: string; w: Record<string, number> }[] = [
  { s: 'Classic 60/40', w: { VTI: 0.6, BND: 0.4 } },
  { s: 'Three-Fund', w: { VTI: 0.5, VXUS: 0.3, BND: 0.2 } },
  { s: 'All Weather', w: { VTI: 0.3, TLT: 0.4, IEF: 0.15, GLD: 0.075, DBC: 0.075 } },
  { s: 'Golden Butterfly', w: { VTI: 0.2, VBR: 0.2, TLT: 0.2, SHY: 0.2, GLD: 0.2 } },
  { s: 'Permanent Portfolio', w: { VTI: 0.25, TLT: 0.25, SHY: 0.25, GLD: 0.25 } },
];

/** Every asset plus the preset portfolios, all on the SPY trading calendar. */
export function calendarUniverse(assets: LoadedAsset[], withPortfolios = true): CalendarAsset[] {
  const spy = assets.find((a) => a.s === 'SPY')!;
  const cal = spy.series.d;
  const out: CalendarAsset[] = assets.map((a) => ({ s: a.s, k: a.k, ...onCalendar(a.series, cal) }));
  if (!withPortfolios) return out;
  const bySym = new Map(out.map((a) => [a.s, a]));
  for (const p of EVAL_PORTFOLIOS) {
    const legs = Object.entries(p.w).map(([s, w]) => ({ w, m: new Map(bySym.get(s)!.d.map((d, i) => [d, bySym.get(s)!.c[i]])) }));
    const d: number[] = [];
    const c: number[] = [];
    let prev: number[] | null = null;
    for (const day of cal) {
      const px = legs.map((l) => l.m.get(day));
      if (px.some((v) => v === undefined)) continue;
      const cur = px as number[];
      if (prev) {
        const r = legs.reduce((s, l, i) => s + l.w * (cur[i] / prev![i] - 1), 0);
        c.push(c[c.length - 1] * (1 + r));
      } else c.push(1);
      d.push(day);
      prev = cur;
    }
    out.push({ s: p.s, k: 'Portfolio', d, c });
  }
  return out;
}

/** Daily risk-free return by day (13-week T-bill yield / 252), carried forward over missing days. */
export function loadRiskFree(): (day: number) => number {
  const p = seriesPath(TBILL);
  if (!existsSync(p)) throw new Error('The T-bill series is missing; run npm run eval:data.');
  const raw = JSON.parse(readFileSync(p, 'utf8')) as PriceSeries;
  const days = raw.d;
  const vals = raw.c.map((y) => Math.max(y, 0) / 100 / 252);
  return (day: number) => {
    // binary search for the last observation on or before the day
    let lo = 0;
    let hi = days.length - 1;
    if (day < days[0]) return vals[0];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (days[mid] <= day) lo = mid;
      else hi = mid - 1;
    }
    return vals[lo];
  };
}
