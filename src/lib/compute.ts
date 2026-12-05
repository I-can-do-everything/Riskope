import { startTransition, useEffect, useRef, useState } from 'react';
import { analyze, toView, type AnalysisExtras, type AnalysisView } from './analysis';
import { detectRegimes, type RegimeAnalysis } from '../core/regimes';
import { monteCarlo, type MonteCarloInput, type MonteCarloResult } from '../core/montecarlo';
import { parsePriceCsv, type PriceSeries } from '../core/series';
import type { AppState } from './state';

export interface Jobs {
  analyze: { in: { series: Record<string, PriceSeries>; state: AppState } & AnalysisExtras; out: AnalysisView };
  regimes: { in: { returns: number[]; k: number; window: number }; out: RegimeAnalysis };
  montecarlo: { in: MonteCarloInput; out: MonteCarloResult };
  csv: { in: { text: string; symbol: string; currency?: string }; out: PriceSeries };
}
export type Kind = keyof Jobs;
export interface ComputeRequest {
  id: number;
  kind: Kind;
  payload: unknown;
}

const SUPERSEDED = Symbol('superseded');

/**
 * One worker per kind of job, so a long Monte Carlo run never delays the main
 * analysis. Latest request wins: a newer request terminates the job that is running
 * (a crafted link or a huge portfolio can take many seconds, and edits must not queue
 * behind it), and older waiting requests resolve as superseded.
 */
class Lane<K extends Kind> {
  private worker: Worker | null | undefined;
  private busy = false;
  private seq = 0;
  private waiting: { payload: Jobs[K]['in']; resolve: (v: Jobs[K]['out'] | typeof SUPERSEDED) => void; reject: (e: Error) => void } | null = null;
  private current: { id: number; payload: Jobs[K]['in']; resolve: (v: Jobs[K]['out'] | typeof SUPERSEDED) => void; reject: (e: Error) => void } | null = null;

  constructor(private kind: K) {}

  private getWorker(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    try {
      this.worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.worker = null;
    }
    if (this.worker) {
      this.worker.onmessage = (e: MessageEvent<{ id: number; result?: Jobs[K]['out']; error?: string }>) => {
        const cur = this.current;
        if (!cur || cur.id !== e.data.id) return;
        this.current = null;
        this.busy = false;
        if (e.data.error != null) cur.reject(new Error(e.data.error));
        else cur.resolve(e.data.result as Jobs[K]['out']);
        this.pump();
      };
      this.worker.onerror = (e) => {
        e.preventDefault();
        // a worker that fails to load falls back to the main thread from now on
        this.worker?.terminate();
        this.worker = null;
        const cur = this.current;
        this.current = null;
        this.busy = false;
        if (cur) runInline(this.kind, cur);
        this.pump();
      };
    }
    return this.worker;
  }

  run(payload: Jobs[K]['in']): Promise<Jobs[K]['out'] | typeof SUPERSEDED> {
    return new Promise((resolve, reject) => {
      this.waiting?.resolve(SUPERSEDED);
      this.waiting = { payload, resolve, reject };
      if (this.current && this.worker) {
        // Stop the outdated job instead of waiting for it; a fresh worker starts with the new one.
        const cur = this.current;
        this.current = null;
        this.busy = false;
        this.worker.terminate();
        this.worker = undefined;
        cur.resolve(SUPERSEDED);
      }
      this.pump();
    });
  }

  private pump() {
    if (this.busy || !this.waiting) return;
    const job = this.waiting;
    this.waiting = null;
    const w = this.getWorker();
    const id = ++this.seq;
    if (!w) {
      // no worker support: run on the main thread after the current frame
      this.busy = true;
      setTimeout(() => {
        try {
          job.resolve(compute(this.kind, job.payload));
        } catch (e) {
          job.reject(e as Error);
        }
        this.busy = false;
        this.pump();
      }, 0);
      return;
    }
    this.busy = true;
    this.current = { id, payload: job.payload, resolve: job.resolve, reject: job.reject };
    w.postMessage({ id, kind: this.kind, payload: job.payload } satisfies ComputeRequest);
  }
}

function compute<K extends Kind>(kind: K, payload: Jobs[K]['in']): Jobs[K]['out'] {
  if (kind === 'analyze') {
    const p = payload as Jobs['analyze']['in'];
    return toView(analyze(p.series, p.state, p)) as Jobs[K]['out'];
  }
  if (kind === 'regimes') {
    const p = payload as Jobs['regimes']['in'];
    return detectRegimes(p.returns, p.k, p.window) as Jobs[K]['out'];
  }
  if (kind === 'csv') {
    const p = payload as Jobs['csv']['in'];
    return { ...parsePriceCsv(p.text, p.symbol), currency: p.currency ?? 'USD' } as Jobs[K]['out'];
  }
  return monteCarlo(payload as MonteCarloInput) as Jobs[K]['out'];
}

function runInline<K extends Kind>(kind: K, job: { payload: Jobs[K]['in']; resolve: (v: Jobs[K]['out']) => void; reject: (e: Error) => void }) {
  try {
    job.resolve(compute(kind, job.payload));
  } catch (e) {
    job.reject(e as Error);
  }
}

const lanes: { [K in Kind]?: Lane<K> } = {};
const lane = <K extends Kind>(k: K): Lane<K> => (lanes[k] ??= new Lane(k) as never) as Lane<K>;

/** Parse an uploaded CSV in the worker, so a large file does not freeze the page. */
export async function parseCsvOffThread(text: string, symbol: string, currency = 'USD'): Promise<PriceSeries> {
  const r = await lane('csv').run({ text, symbol, currency });
  if (r === SUPERSEDED) throw new Error('A newer upload replaced this one.');
  return r as PriceSeries;
}

export interface Computed<T, I> {
  data?: T;
  /** The input that produced `data`. */
  input?: I;
  error?: string;
  /** True while a newer input is being computed (data may be stale). */
  pending: boolean;
}

/**
 * Run a job off the main thread whenever `input` changes (pass null to skip),
 * after a short debounce so bursts of typing produce one computation.
 * Keeps showing the previous result while the next one is computed.
 */
export function useComputed<K extends Kind>(kind: K, input: Jobs[K]['in'] | null, debounceMs = 180): Computed<Jobs[K]['out'], Jobs[K]['in']> {
  const [state, setState] = useState<Computed<Jobs[K]['out'], Jobs[K]['in']>>({ pending: input != null });
  const first = useRef(true);
  useEffect(() => {
    if (input == null) {
      setState((s) => ({ ...s, pending: false }));
      return;
    }
    let alive = true;
    setState((s) => (s.pending ? s : { ...s, pending: true }));
    // the first run should not wait for the debounce
    const delay = first.current ? 0 : debounceMs;
    first.current = false;
    const t = setTimeout(() => {
      lane(kind)
        .run(input)
        .then((r) => {
          if (!alive || r === SUPERSEDED) return;
          // a transition lets React render the (chart-heavy) result in slices, so typing stays responsive
          startTransition(() => setState({ data: r as Jobs[K]['out'], input, pending: false }));
        })
        .catch((e: Error) => {
          if (!alive) return;
          setState({ error: e.message, input, pending: false });
        });
    }, delay);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [kind, input, debounceMs]);
  return state;
}
