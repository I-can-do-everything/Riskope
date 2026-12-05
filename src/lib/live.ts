import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { jitter, nextPollDelay, POLL_MS, statusOf, type Quote } from '../core/live';
import { OFFLINE_MESSAGE } from './data';

/** Bar size requested from /api/intraday. Five-minute bars keep each response near 3 KB. */
export const LIVE_INTERVAL = '5m';

export class LiveError extends Error {
  /** False when asking again cannot help (unknown symbol, no serverless function on this host). */
  constructor(
    message: string,
    readonly retry: boolean,
  ) {
    super(message);
  }
}

export const NO_FUNCTION_MESSAGE = 'Live prices need the serverless price function, and this copy of the site does not have one. Deploy to Vercel or Cloudflare Pages, or run npm run dev.';

/* Same small queue idea as the history loader: at most four requests at once. */
const CONCURRENCY = 4;
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/** A request for one quote that has not answered after this long is given up and retried later. */
export const QUOTE_TIMEOUT_MS = 15_000;
export const TIMEOUT_MESSAGE = 'The price service did not answer in time. Riskope will try again shortly.';
const TEMPORARY_MESSAGE = 'Live prices are unavailable right now. Riskope will try again shortly.';

/**
 * Classify a response that is not JSON. A static host without the function answers
 * /api/intraday with its HTML page (200) or a 404 page, which asking again cannot fix.
 * Anything else, such as a 504 timeout from the function host or a rate-limit or error
 * page from the CDN (429, 5xx), is temporary and goes through the backoff.
 */
export function nonJsonError(status: number): LiveError {
  if (status === 429 || status >= 500) return new LiveError(TEMPORARY_MESSAGE, true);
  if (status === 200 || status === 404) return new LiveError(NO_FUNCTION_MESSAGE, false);
  return new LiveError(TEMPORARY_MESSAGE, true);
}

/**
 * The latest intraday quote for a symbol from /api/intraday. Gives up after
 * QUOTE_TIMEOUT_MS so a stalled connection cannot hold the Live view, and stops at once
 * when `signal` aborts (a pause or a manual refresh).
 */
export function fetchQuote(symbol: string, signal?: AbortSignal): Promise<Quote> {
  return slot(async () => {
    if (signal?.aborted) throw new LiveError(TEMPORARY_MESSAGE, true);
    // a timer rather than AbortSignal.timeout, so it also works in older browsers and with faked clocks
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, QUOTE_TIMEOUT_MS);
    const stop = () => ctrl.abort();
    signal?.addEventListener('abort', stop);
    try {
      let r: Response;
      try {
        // The canonical URL, so the browser and the CDN share one cache entry per symbol.
        r = await fetch(`/api/intraday?symbol=${encodeURIComponent(symbol.toUpperCase())}&interval=${LIVE_INTERVAL}`, { signal: ctrl.signal });
      } catch {
        throw new LiveError(timedOut ? TIMEOUT_MESSAGE : ctrl.signal.aborted ? TEMPORARY_MESSAGE : OFFLINE_MESSAGE, true);
      }
      if (!(r.headers.get('content-type') ?? '').includes('json')) throw nonJsonError(r.status);
      let body: { error?: string };
      try {
        body = await r.json();
      } catch {
        throw new LiveError(timedOut ? TIMEOUT_MESSAGE : TEMPORARY_MESSAGE, true);
      }
      if (r.status === 404) throw new LiveError(body.error ?? `No intraday prices for ${symbol}.`, false);
      if (!r.ok) throw new LiveError(body.error ?? TEMPORARY_MESSAGE, true);
      return body as Quote;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  });
}

export interface LiveFeed {
  quotes: Record<string, Quote>;
  errors: Record<string, string>;
  /** When the last request that brought any price back finished (ms). */
  lastSuccess: number | null;
  /** Consecutive polls with a failure that could pass; drives the backoff. */
  failures: number;
  /** When the next request is due (ms), or null when nothing is scheduled. */
  nextAt: number | null;
  loading: boolean;
  /** Clock for age labels, ticking every 15 seconds while the view is active. */
  now: number;
  refresh: () => void;
}

/**
 * Polls /api/intraday for the given symbols, but only while the view is shown, the
 * browser tab is visible, updates are not paused and at least one of the markets is
 * open. With every market closed it sleeps until the earliest opening. Failed rounds
 * back off exponentially. `context` symbols (exchange rates) are fetched alongside but
 * never keep the polling alive on their own.
 */
export function useLiveFeed({ symbols, context, enabled }: { symbols: string[]; context: string[]; enabled: boolean }): LiveFeed {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lastSuccess, setLastSuccess] = useState<number | null>(null);
  const [failures, setFailures] = useState(0);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
  const [now, setNow] = useState(() => Date.now());

  // Callers pass fresh arrays on every render; key them by content so the timers stay put.
  const symKey = [...symbols].sort().join(',');
  const ctxKey = [...context].sort().join(',');
  const held = useMemo(() => (symKey ? symKey.split(',') : []), [symKey]);
  const all = useMemo(() => [...new Set([...held, ...(ctxKey ? ctxKey.split(',') : [])])], [held, ctxKey]);

  const state = useRef({ quotes, failures, round: null as AbortController | null, active: false, permanent: new Set<string>(), openAtFetch: new Map<string, boolean>(), lastPoll: 0 });
  state.current.quotes = quotes;
  state.current.failures = failures;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = enabled && !hidden;

  /** Symbols worth asking for now: never fetched, open, or open at their last fetch (to pick up the close). */
  const targets = useCallback(
    (t: number) =>
      all.filter((s) => {
        const st = state.current;
        if (st.permanent.has(s)) return false;
        const q = st.quotes[s];
        return !q || statusOf(s, q, t).status.open || st.openAtFetch.get(s) === true;
      }),
    [all],
  );

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    // `active` rather than `live`: a request that finishes after a pause or after the view closed must not start a new timer.
    if (!state.current.active) {
      setNextAt(null);
      return;
    }
    const t = Date.now();
    let anyOpen = false;
    let soonest: number | null = null;
    for (const s of held) {
      if (state.current.permanent.has(s)) continue;
      const { status } = statusOf(s, state.current.quotes[s], t);
      if (status.open) anyOpen = true;
      else if (status.nextOpen != null) soonest = Math.min(soonest ?? Infinity, status.nextOpen - t);
    }
    const delay = nextPollDelay({ anyOpen, msToNextOpen: soonest, failures: state.current.failures });
    if (delay == null) {
      setNextAt(null);
      return;
    }
    const d = jitter(delay);
    setNextAt(t + d);
    timer.current = setTimeout(() => void pollRef.current(), d);
  }, [held]);

  const poll = useCallback(async (only?: string[]) => {
    const st = state.current;
    if (st.round) return;
    const t = Date.now();
    const list = only ?? targets(t);
    if (!list.length) {
      schedule();
      return;
    }
    const round = new AbortController();
    st.round = round;
    st.lastPoll = t;
    setLoading(true);
    const results = await Promise.allSettled(list.map((s) => fetchQuote(s, round.signal)));
    // a pause or a manual refresh aborted this round and has taken over
    if (st.round !== round) return;
    const got: Record<string, Quote> = {};
    const errs: Record<string, string> = {};
    const cleared: string[] = [];
    let retryable = 0;
    results.forEach((r, i) => {
      const s = list[i];
      if (r.status === 'fulfilled') {
        got[s] = r.value;
        cleared.push(s);
        st.openAtFetch.set(s, statusOf(s, r.value, Date.now()).status.open);
      } else {
        const e = r.reason as LiveError;
        errs[s] = e.message;
        if (e.retry === false) st.permanent.add(s);
        else retryable++;
      }
    });
    if (Object.keys(got).length) {
      setQuotes((prev) => ({ ...prev, ...got }));
      st.quotes = { ...st.quotes, ...got };
      setLastSuccess(Date.now());
    }
    setErrors((prev) => {
      const next = { ...prev, ...errs };
      for (const s of cleared) delete next[s];
      return next;
    });
    // Any failure that could pass backs the whole schedule off, so a struggling upstream is not pressed harder.
    st.failures = retryable > 0 ? st.failures + 1 : 0;
    setFailures(st.failures);
    st.round = null;
    setLoading(false);
    setNow(Date.now());
    schedule();
  }, [targets, schedule]);

  const abortRound = useCallback(() => {
    const st = state.current;
    if (!st.round) return;
    st.round.abort();
    st.round = null;
    setLoading(false);
  }, []);

  const pollRef = useRef(poll);
  pollRef.current = poll;

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Start, resume or stop. Anything never fetched, or older than a poll interval, is fetched straight away.
  useEffect(() => {
    state.current.active = live;
    if (!live) {
      clearTimeout(timer.current);
      // a pause drops the round in flight, so resuming starts a fresh one
      abortRound();
      setNextAt(null);
      return;
    }
    const t = Date.now();
    const missing = all.filter((s) => !state.current.quotes[s] && !state.current.permanent.has(s));
    if (t - state.current.lastPoll >= POLL_MS) void poll();
    // New symbols (an added holding, an exchange rate) are fetched on their own, without refetching the rest.
    else if (missing.length) void poll(missing);
    else schedule();
    return () => {
      state.current.active = false;
      clearTimeout(timer.current);
    };
  }, [live, all, poll, schedule, abortRound]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [live]);

  const refresh = useCallback(() => {
    state.current.failures = 0;
    setFailures(0);
    state.current.permanent.clear();
    // A manual refresh asks for everything, open or not.
    state.current.openAtFetch = new Map(all.map((s) => [s, true]));
    // a request that is still hanging is dropped in favour of a fresh round
    abortRound();
    void poll();
  }, [all, poll, abortRound]);

  return { quotes, errors, lastSuccess, failures, nextAt, loading, now, refresh };
}
