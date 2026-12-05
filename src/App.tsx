import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Link2, Loader2, RotateCcw, X } from 'lucide-react';
import { Sidebar, type HoldingStatus } from './components/Sidebar';
import { Overview } from './components/Overview';
import { OPEN_EVIDENCE_EVENT } from './lib/events';
import { Button, CardSkeleton, Notice, Skeleton, Tabs, Wordmark } from './components/ui';
import { ThemeToggle } from './components/ThemeToggle';
import { AboutDialog } from './components/About';
import { forgetSeries, loadFx, loadIndex, loadSeries, registerUpload, sourceOf, type AssetInfo } from './lib/data';
import { majorCurrency } from './core/fx';
import { longDay, setMoneyCurrency } from './lib/format';
import { DataWarnings } from './components/DataCoverage';
import { decodeStateWithNotes, encodeState, matchPreset, MAX_HOLDINGS, type AppState, type Holding, type McSettings, type RegimeSettings, type Tab } from './lib/state';
import { checkPriceSeries, type PriceSeries } from './core/series';
import { parseCsvOffThread, useComputed, type Jobs } from './lib/compute';
import { AUTHOR } from './lib/site';

// The Overview loads with the page; the other tabs load the first time they are opened.
const Optimize = lazy(() => import('./components/Optimize').then((m) => ({ default: m.Optimize })));
const Regimes = lazy(() => import('./components/Regimes').then((m) => ({ default: m.Regimes })));
const MonteCarlo = lazy(() => import('./components/MonteCarlo').then((m) => ({ default: m.MonteCarlo })));
const Correlation = lazy(() => import('./components/Correlation').then((m) => ({ default: m.Correlation })));
const Evidence = lazy(() => import('./components/Reliability').then((m) => ({ default: m.Evidence })));
const Live = lazy(() => import('./components/Live').then((m) => ({ default: m.Live })));

const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'live', label: 'Live' },
  { key: 'optimize', label: 'Optimize' },
  { key: 'regimes', label: 'Regimes' },
  { key: 'montecarlo', label: 'Monte Carlo' },
  { key: 'correlation', label: 'Correlation' },
  { key: 'reliability', label: 'Reliability' },
];

/** Uploads bigger than this are refused before reading: daily prices for a century are under 5 MB. */
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** Shared links may carry the state in the hash (current) or the query (older forwards). */
function readLocation() {
  const { hash, search } = window.location;
  return decodeStateWithNotes(hash.length > 1 ? hash : search.replace(/^\?/, ''));
}

const listNames = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export default function App() {
  const [boot] = useState(readLocation);
  const [state, setState] = useState<AppState>(boot.state);
  const [linkNotes, setLinkNotes] = useState<string[]>(boot.notes);
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [updated, setUpdated] = useState('');
  const [series, setSeries] = useState<Record<string, PriceSeries>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [about, setAbout] = useState(false);
  const [copied, setCopied] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [undo, setUndo] = useState<{ message: string; before: Holding[]; after: Holding[] } | null>(null);
  const [uploadWarning, setUploadWarning] = useState('');
  const [fx, setFx] = useState<Record<string, PriceSeries>>({});
  const [fxErrors, setFxErrors] = useState<Record<string, string>>({});
  // Every amount on screen is in the base currency; set it before anything renders.
  setMoneyCurrency(state.base);

  useEffect(() => {
    loadIndex()
      .then((i) => {
        setAssets(i.assets);
        setUpdated(i.updated);
      })
      .catch(() => setAnnounce('The list of bundled assets could not be loaded. You can still type any ticker.'));
  }, []);

  // Keep the URL in sync for shareable links (and drop a legacy query once it is in the hash).
  const encoded = encodeState(state);
  useEffect(() => {
    const h = '#' + encoded;
    if (window.location.hash !== h || window.location.search) history.replaceState(null, '', window.location.pathname + h);
  }, [encoded]);

  // A link opened in a tab that already shows the app only changes the hash, so follow it.
  const encodedRef = useRef(encoded);
  encodedRef.current = encoded;
  useEffect(() => {
    const follow = () => {
      if (window.location.hash.length < 2) return;
      const next = readLocation();
      if (encodeState(next.state) === encodedRef.current) return;
      setState(next.state);
      setLinkNotes(next.notes);
      setUndo(null);
      setAnnounce('Opened the portfolio from the link.');
    };
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('popstate', follow);
    };
  }, []);

  // Any other edit to the holdings retires the undo offer, so Undo never reverts more than it says.
  useEffect(() => {
    if (undo && state.holdings !== undo.after) setUndo(null);
  }, [state.holdings, undo]);

  const needed = useMemo(() => [...new Set([...state.holdings.map((h) => h.symbol), state.benchmark])].filter(Boolean), [state.holdings, state.benchmark]);
  const uploadSet = useMemo(() => new Set(state.uploads), [state.uploads]);

  // Errors belong to the current holdings: removing a ticker forgets its error, so adding it back fetches again.
  useEffect(() => {
    setErrors((prev) => {
      const keep = Object.keys(prev).filter((s) => needed.includes(s));
      return keep.length === Object.keys(prev).length ? prev : Object.fromEntries(keep.map((s) => [s, prev[s]]));
    });
  }, [needed]);

  useEffect(() => {
    for (const sym of needed) {
      if (series[sym] || errors[sym]) continue;
      // An uploaded series cannot come back from the network; the row asks for the file again.
      if (uploadSet.has(sym)) continue;
      loadSeries(sym)
        .then((s) => setSeries((prev) => ({ ...prev, [sym]: s })))
        .catch((e: Error) => {
          setErrors((prev) => ({ ...prev, [sym]: e.message }));
          setAnnounce(`${sym}: ${e.message}`);
        });
    }
  }, [needed, series, errors, uploadSet]);

  // Exchange rates for every currency the loaded prices are in, plus the base currency.
  const fxNeeded = useMemo(() => {
    const codes = new Set<string>([state.base]);
    for (const sym of needed) {
      const cur = series[sym]?.currency;
      if (cur) codes.add(majorCurrency(cur).code);
    }
    // Nothing to convert when every price is already in the base currency.
    if (codes.size < 2) return [];
    codes.delete('USD');
    return [...codes].sort();
  }, [needed, series, state.base]);
  useEffect(() => {
    for (const code of fxNeeded) {
      if (fx[code] || fxErrors[code]) continue;
      loadFx(code)
        .then((s) => setFx((prev) => ({ ...prev, [code]: s })))
        .catch((e: Error) => {
          setFxErrors((prev) => ({ ...prev, [code]: e.message }));
          setAnnounce(e.message);
        });
    }
  }, [fxNeeded, fx, fxErrors]);
  const fxLoading = fxNeeded.some((c) => !fx[c] && !fxErrors[c]);
  /** Why a loaded series cannot be shown in the base currency, if it cannot. */
  const fxProblem = (sym: string): string | undefined => {
    const cur = series[sym]?.currency;
    if (!cur) return undefined;
    const code = majorCurrency(cur).code;
    if (code === state.base) return undefined;
    const missing = [code, state.base].filter((c) => c !== 'USD' && fxErrors[c]);
    return missing.length ? `${sym} is priced in ${code}, and the ${missing.join(' and ')} exchange rate needed to convert it into ${state.base} could not be loaded. ${fxErrors[missing[0]]}` : undefined;
  };

  const retry = useCallback((sym: string) => {
    forgetSeries(sym);
    setErrors(({ [sym]: _, ...rest }) => rest);
    setAnnounce(`Trying ${sym} again.`);
  }, []);

  const status: Record<string, HoldingStatus> = Object.fromEntries(
    needed.map((s) => {
      const missingUpload = !series[s] && uploadSet.has(s);
      return [
        s,
        {
          loading: !series[s] && !errors[s] && !missingUpload,
          error: missingUpload ? `${s} came from a file you uploaded, and uploaded prices are not kept in links or after a reload. Upload the file again to include it.` : (errors[s] ?? fxProblem(s)),
          needsUpload: missingUpload,
          canRetry: !!errors[s] && !missingUpload,
          name: series[s]?.name ?? assets.find((a) => a.s === s)?.n,
          currency: series[s]?.currency,
        },
      ];
    }),
  );
  const loadingSyms = needed.filter((s) => status[s].loading);
  const loading = loadingSyms.length > 0;
  // Holdings with weight that cannot be included, so the results can say so plainly.
  const convertible = (sym: string) => !!series[sym] && !fxProblem(sym);
  const excluded = state.holdings.filter((h) => h.weight > 0 && !convertible(h.symbol) && !status[h.symbol]?.loading).map((h) => h.symbol);

  const { holdings, benchmark, startYear, endYear, rebalance, initial, monthly, riskFree, costBps, covMethod, maxWeight, base } = state;
  const prep = useMemo((): { input: Jobs['analyze']['in'] | null; error?: string } => {
    if (loading || fxLoading) return { input: null };
    const fxProblemOf = (sym: string) => {
      const cur = series[sym]?.currency;
      if (!cur) return false;
      const code = majorCurrency(cur).code;
      return code !== base && [code, base].some((c) => c !== 'USD' && fxErrors[c]);
    };
    if (startYear && endYear && startYear > endYear) {
      return { input: null, error: `The start year (${startYear}) is after the end year (${endYear}). Pick an end year that comes later, or set the start year to an earlier one.` };
    }
    if (!series[benchmark]) return { input: null, error: `The benchmark ${benchmark || '(empty)'} could not be loaded. Pick another benchmark, such as SPY.` };
    if (fxProblemOf(benchmark)) return { input: null, error: `The benchmark ${benchmark} cannot be converted into ${base} because an exchange rate could not be loaded. Pick another benchmark or base currency.` };
    const usable = holdings.filter((h) => series[h.symbol] && h.weight > 0 && !fxProblemOf(h.symbol));
    if (!usable.length) {
      return {
        input: null,
        error: holdings.some((h) => h.weight > 0)
          ? 'None of the holdings with a weight above 0% could be loaded, so there is nothing to analyse yet. Retry them, upload their prices, or add another ticker.'
          : 'Add at least one holding with a weight above 0% to see results.',
      };
    }
    const syms = [...new Set([...usable.map((h) => h.symbol), benchmark])];
    const used = Object.fromEntries(syms.map((s) => [s, series[s]]));
    const info = Object.fromEntries(syms.map((s) => [s, { source: sourceOf(s), currency: series[s].currency ?? 'USD', type: series[s].type }]));
    const analysisState = { holdings: usable, benchmark, startYear, endYear, rebalance, initial, monthly, riskFree, costBps, covMethod, maxWeight, base } as AppState;
    return { input: { series: used, state: analysisState, info, fx } };
  }, [loading, fxLoading, fx, fxErrors, series, holdings, benchmark, startYear, endYear, rebalance, initial, monthly, riskFree, costBps, covMethod, maxWeight, base]);

  const comp = useComputed('analyze', prep.input);
  const a = prep.error ? undefined : comp.data;
  const analyzed = comp.input?.state ?? state;
  const error = prep.error ?? (!comp.pending && !loading ? comp.error : undefined);
  const busy = loading || fxLoading || comp.pending;
  const holdingCount = prep.input?.state.holdings.length ?? state.holdings.length;

  const setTab = useCallback((tab: Tab) => setState((s) => ({ ...s, tab })), []);
  /** Views that do not need the backtest, so its errors and warnings stay out of them. */
  const standalone = state.tab === 'reliability' || state.tab === 'live';

  // "See the evaluation" links in the method notes open the Reliability tab.
  useEffect(() => {
    const open = () => {
      setState((s) => ({ ...s, tab: 'reliability' }));
      requestAnimationFrame(() => {
        document.getElementById('results')?.scrollIntoView({ block: 'start' });
        document.getElementById('main-tab-reliability')?.focus({ preventScroll: true });
      });
    };
    window.addEventListener(OPEN_EVIDENCE_EVENT, open);
    return () => window.removeEventListener(OPEN_EVIDENCE_EVENT, open);
  }, []);
  const setMc = useCallback((mc: McSettings) => setState((s) => ({ ...s, mc })), []);
  const setRegimes = useCallback((regimes: RegimeSettings) => setState((s) => ({ ...s, regimes })), []);


  const doUndo = () => {
    if (!undo) return;
    setState((s) => ({ ...s, holdings: undo.before }));
    setUndo(null);
    setAnnounce('Restored the previous holdings.');
  };

  const onUpload = async (file: File, symbol: string, currency: string): Promise<string | null> => {
    setUploadWarning('');
    if (file.size > MAX_UPLOAD_BYTES) return `That file is ${(file.size / 1024 / 1024).toFixed(0)} MB. Riskope reads files up to 20 MB, which is far more than a century of daily prices.`;
    const exists = state.holdings.some((h) => h.symbol === symbol);
    if (!exists && state.holdings.length >= MAX_HOLDINGS) return `The portfolio already has ${MAX_HOLDINGS} holdings, which is the most Riskope analyses at once. Remove one first.`;
    try {
      const s = await parseCsvOffThread(await file.text(), symbol, currency);
      registerUpload(s);
      setSeries((prev) => ({ ...prev, [s.symbol]: s }));
      setErrors(({ [s.symbol]: _, ...rest }) => rest);
      setState((cur) => {
        const uploads = cur.uploads.includes(s.symbol) ? cur.uploads : [...cur.uploads, s.symbol];
        if (cur.holdings.some((h) => h.symbol === s.symbol)) return { ...cur, uploads };
        const n = cur.holdings.length + 1;
        return { ...cur, uploads, holdings: [...cur.holdings.map((h) => ({ ...h, weight: (h.weight * (n - 1)) / n })), { symbol: s.symbol, weight: 100 / n }] };
      });
      const warn = checkPriceSeries(s);
      if (warn) setUploadWarning(`${s.symbol}: ${warn}`);
      setAnnounce(`Loaded ${s.d.length.toLocaleString()} prices for ${s.symbol} from the CSV file.${warn ? ` Check the file: ${warn}` : ''}`);
      return null;
    } catch (e) {
      return `Could not read that CSV. ${(e as Error).message}`;
    }
  };

  // stable callback so the memoized Optimize view does not re-render on every keystroke
  const stateRef = useRef(state);
  stateRef.current = state;
  const symbols = a?.symbols;

  /** Replace the holdings and offer to undo it (preset loads and removals). */
  const replaceHoldings = useCallback((next: Holding[], message: string) => {
    const cur = stateRef.current;
    setUndo({ message, before: cur.holdings, after: next });
    // keep the upload flag for a removed holding, so Undo can bring it back with its data
    setState({ ...cur, holdings: next });
    setAnnounce(`${message} Press Undo to bring the previous holdings back.`);
  }, []);
  const applyWeights = useCallback(
    (w: number[], name: string) => {
      if (!symbols) return;
      const cur = stateRef.current;
      const map = new Map(symbols.map((s, i) => [s, w[i] * 100]));
      setState({ ...cur, tab: 'overview', holdings: cur.holdings.map((h) => ({ ...h, weight: +(map.get(h.symbol) ?? 0).toFixed(2) })) });
      setAnnounce(`Your portfolio now uses the ${name} allocation. Showing the overview.`);
      // The Apply button disappears with the Optimize view, so hand focus to the tab that is now open.
      requestAnimationFrame(() => document.getElementById('main-tab-overview')?.focus());
    },
    [symbols],
  );

  const share = async () => {
    try {
      // Built from the state on screen, not the address bar, so the link always matches what you see.
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#${encodeState(state)}`);
      setCopied(true);
      const held = state.uploads.filter((u) => state.holdings.some((h) => h.symbol === u));
      setAnnounce(
        `Link copied. Anyone who opens it sees this portfolio and these settings.${held.length ? ` It does not carry the uploaded prices for ${listNames(held)}, which have to be uploaded again.` : ''}`,
      );
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setAnnounce('Copying failed. Copy the address from the browser bar instead; it already contains this portfolio.');
    }
  };

  const preset = matchPreset(state.holdings);
  const portName = preset?.name ?? (state.holdings.length === 1 ? state.holdings[0].symbol : 'Your portfolio');
  const nDays = a?.aligned.days.length ?? 0;
  const dateline = a ? (
    <>
      {longDay(a.aligned.days[0])} to {longDay(a.aligned.days[nDays - 1])}
      <span aria-hidden> · </span>
      <span className="sr-only">, </span>
      {nDays.toLocaleString('en-US')} trading days
      {a.base !== 'USD' && (
        <>
          <span aria-hidden> · </span>
          <span className="sr-only">, </span>in {a.base}
        </>
      )}
      {a.limitingSymbol && (
        <>
          <span aria-hidden> · </span>
          <span className="sr-only">, </span>starts when {a.limitingSymbol} has data
        </>
      )}
      {excluded.length > 0 && (
        <>
          <span aria-hidden> · </span>
          <span className="sr-only">, </span>without {listNames(excluded)}
        </>
      )}
    </>
  ) : loading || fxLoading ? (
    loadingSyms.length === 0 ? `Loading ${fxNeeded.filter((c) => !fx[c]).join(', ')} exchange rates` : `Loading prices for ${loadingSyms.length > 4 ? `${loadingSyms.slice(0, 4).join(', ')} and ${loadingSyms.length - 4} more` : listNames(loadingSyms)}`
  ) : comp.pending ? (
    `Calculating results for ${holdingCount} ${holdingCount === 1 ? 'holding' : 'holdings'}`
  ) : error ? (
    'No results yet'
  ) : (
    'Waiting for a valid portfolio'
  );

  return (
    <div className="min-h-screen">
      <a href="#results" className="skip-link">
        Skip to results
      </a>
      <header className="sticky top-0 z-40 bg-paper shadow-[inset_0_-1px_0_var(--rule)]">
        {/* One row from 1280px. Below that the seven tabs get a row of their own, which from 1024px
            starts at the results column and keeps the rail's paper running up beside it. */}
        <div className="flex flex-wrap items-stretch xl:flex-nowrap">
          <a href="/" className="flex h-14 shrink-0 items-center bg-paper-2 px-4 focus-visible:outline-offset-[-2px] sm:px-6 lg:w-[304px]" aria-label="Riskope home page">
            <Wordmark />
          </a>
          <nav aria-label="Result views" className="order-3 h-12 w-full px-4 shadow-[inset_0_1px_0_var(--rule)] sm:px-6 lg:pl-[calc(304px+2.5rem)] lg:max-xl:bg-[linear-gradient(to_right,var(--paper-2)_304px,transparent_304px)] xl:order-none xl:h-14 xl:w-auto xl:min-w-0 xl:flex-1 xl:pl-10 xl:pr-0 xl:shadow-none">
            <Tabs<Tab> value={state.tab} onChange={setTab} items={TABS} label="Result views" idPrefix="main" />
          </nav>
          <div className="ml-auto flex h-14 shrink-0 items-center gap-1 pl-2 pr-3 sm:gap-2 sm:pr-6">
            <button
              type="button"
              onClick={() => setAbout(true)}
              className="inline-flex h-10 items-center rounded-md px-2 text-base font-medium text-ink-2 transition-colors hover:bg-paper-2 hover:text-ink"
            >
              Method
            </button>
            <ThemeToggle />
            <Button variant="primary" onClick={share} className="ml-1 max-sm:w-10 max-sm:px-0 sm:ml-2" aria-label={copied ? 'Link copied' : 'Copy link to this portfolio'}>
              {copied ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}
              <span className="hidden sm:inline">{copied ? 'Link copied' : 'Copy link'}</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="grid lg:grid-cols-[304px_minmax(0,1fr)]">
        <div className="bg-paper-2">
          <Sidebar
            state={state}
            setState={setState}
            assets={assets}
            status={status}
            onUpload={onUpload}
            onAnnounce={setAnnounce}
            onReplaceHoldings={replaceHoldings}
            onRetry={retry}
            uploadWarning={uploadWarning}
            updated={updated}
          />
        </div>

        <main id="results" tabIndex={-1} className="min-w-0 px-4 pb-12 pt-8 outline-none sm:px-6 lg:px-10">
          <div className="mx-auto max-w-[1240px]">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div className="min-w-0">
                <h1 className="serif text-fig text-ink">
                  {portName} <span className="text-ink-3">against {a?.benchmark.symbol ?? state.benchmark}</span>
                </h1>
                <p className="num mt-2 text-xs leading-4 text-ink-3">{dateline}</p>
              </div>
              <p role="status" className={`flex h-6 shrink-0 items-center gap-2 text-xs text-ink-3 transition-opacity ${busy ? 'opacity-100' : 'opacity-0'}`}>
                {busy && (
                  <>
                    <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />
                    <span className="sr-only sm:not-sr-only">{loading ? `Loading ${loadingSyms.length} ${loadingSyms.length === 1 ? 'price history' : 'price histories'}` : a ? 'Updating results' : 'Calculating'}</span>
                  </>
                )}
              </p>
            </div>

            <div
              role="tabpanel"
              id="main-panel"
              aria-labelledby={`main-tab-${state.tab}`}
              aria-busy={busy}
              className="mt-8 min-w-0"
            >
              {linkNotes.length > 0 && (
                <div className="mb-6">
                  <Notice tone="warn" title="The link was adjusted" onDismiss={() => setLinkNotes([])} dismissLabel="Dismiss the note about the link">
                    {linkNotes.join(' ')}
                  </Notice>
                </div>
              )}
              {excluded.length > 0 && !error && (a || comp.pending) && (
                <div className="mb-6" role="status">
                  <Notice tone="warn" title={`${listNames(excluded)} ${excluded.length === 1 ? 'is' : 'are'} not in these results`}>
                    {excluded.length === 1 ? 'Its prices' : 'Their prices'} could not be loaded, so the results cover the other holdings only, with their weights scaled up to 100%. Use
                    Try again next to the holding in the list, upload its prices as a CSV, or remove it.
                  </Notice>
                </div>
              )}
              {error && !standalone && (
                <div role="alert" className="mb-6">
                  <Notice tone="error" title="No results yet">
                    {error}
                  </Notice>
                </div>
              )}
              {!standalone && a && !error && (
                <DataWarnings
                  coverage={a.coverage}
                  held={state.holdings.map((h) => h.symbol)}
                  onRemove={(syms) => replaceHoldings(state.holdings.filter((h) => !syms.includes(h.symbol)), `Removed ${listNames(syms)}.`)}
                />
              )}
              <Suspense fallback={<CardSkeleton />}>
                {state.tab === 'reliability' && <Evidence />}
                {state.tab === 'live' && <Live holdings={state.holdings} uploads={state.uploads} base={state.base} amount={state.initial} onAnnounce={setAnnounce} />}
              </Suspense>
              {!standalone && !a && !error && <ResultsSkeleton />}
              {!standalone && a && !error && (
                <div className={`transition-opacity duration-200 ${busy ? 'opacity-60' : ''}`}>
                  {state.tab === 'overview' && <Overview a={a} initial={analyzed.initial} monthly={analyzed.monthly} name={portName} />}
                  <Suspense fallback={<CardSkeleton />}>
                    {state.tab === 'optimize' && <Optimize a={a} onApply={applyWeights} />}
                    {state.tab === 'regimes' && <Regimes a={a} settings={state.regimes} onChange={setRegimes} />}
                    {state.tab === 'montecarlo' && <MonteCarlo a={a} sidebarInitial={state.initial} sidebarMonthly={state.monthly} settings={state.mc} onChange={setMc} />}
                    {state.tab === 'correlation' && <Correlation a={a} />}
                  </Suspense>
                </div>
              )}
            </div>

            <footer className="mt-16 flex flex-col gap-2 pt-6 text-xs text-ink-3 rule-t md:flex-row md:items-baseline md:justify-between md:gap-8">
              <p className="max-w-[40rem]">Riskope is an educational tool and not investment advice. Past performance does not guarantee future results.</p>
              <p className="shrink-0">
                Designed and built by{' '}
                <a href={AUTHOR.site} target="_blank" rel="noreferrer" className="link text-ink-2">
                  {AUTHOR.name}
                </a>
                <span aria-hidden> · </span>
                <a href={AUTHOR.github} target="_blank" rel="noreferrer" className="link text-ink-2">
                  GitHub
                </a>
                <span aria-hidden> · </span>
                <a href={AUTHOR.linkedin} target="_blank" rel="noreferrer" className="link text-ink-2">
                  LinkedIn
                </a>
              </p>
            </footer>
          </div>
        </main>
      </div>

      {undo && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-4 sm:justify-end sm:px-6 sm:pb-6">
          <div role="status" className="pointer-events-auto flex max-w-md items-center gap-3 rounded-md bg-ink py-2 pl-4 pr-2 text-base text-paper shadow-[var(--shadow-pop)] motion-safe:animate-[sheet-in_200ms_var(--ease-out)]">
            <p className="min-w-0">{undo.message}</p>
            <button type="button" onClick={doUndo} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md px-3 font-medium text-paper underline decoration-[color-mix(in_srgb,var(--paper)_45%,transparent)] underline-offset-4 hover:decoration-paper focus-visible:outline-paper">
              <RotateCcw size={15} aria-hidden /> Undo
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setUndo(null)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-paper/80 hover:text-paper focus-visible:outline-paper"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}

      <AboutDialog open={about} onClose={() => setAbout(false)} updated={updated} />
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-8" aria-hidden>
      <div className="grid grid-cols-2 gap-6 py-6 rule-tb lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i}>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="mt-3 h-9 w-28" />
            <Skeleton className="mt-3 h-3 w-16" />
          </div>
        ))}
      </div>
      <CardSkeleton />
    </div>
  );
}
