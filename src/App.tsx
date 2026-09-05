import { useEffect, useMemo, useState } from 'react';
import { Code2, Loader2, ShieldCheck } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { Overview } from './components/Overview';
import { Optimize } from './components/Optimize';
import { Regimes } from './components/Regimes';
import { MonteCarlo } from './components/MonteCarlo';
import { Correlation } from './components/Correlation';
import { Tabs } from './components/ui';
import { analyze, rangeLabel, type Analysis } from './lib/analysis';
import { loadIndex, loadSeries, registerUpload, type AssetInfo } from './lib/data';
import { decodeState, encodeState, type AppState } from './lib/state';
import { parsePriceCsv, type PriceSeries } from './core/series';

/** Update after pushing the repository. */
const REPO_URL = 'https://github.com/I-can-do-everything/Riskope';

type Tab = 'overview' | 'optimize' | 'regimes' | 'montecarlo' | 'correlation';

export default function App() {
  const [state, setState] = useState<AppState>(() => decodeState(window.location.hash));
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [updated, setUpdated] = useState('');
  const [series, setSeries] = useState<Record<string, PriceSeries>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    loadIndex()
      .then((i) => {
        setAssets(i.assets);
        setUpdated(i.updated);
      })
      .catch(() => {});
  }, []);

  // keep URL in sync for shareable links
  useEffect(() => {
    const h = '#' + encodeState(state);
    if (window.location.hash !== h) history.replaceState(null, '', h);
  }, [state]);

  const needed = useMemo(() => [...new Set([...state.holdings.map((h) => h.symbol), state.benchmark])].filter(Boolean), [state.holdings, state.benchmark]);

  useEffect(() => {
    for (const sym of needed) {
      if (series[sym] || errors[sym]) continue;
      loadSeries(sym)
        .then((s) => setSeries((prev) => ({ ...prev, [sym]: s })))
        .catch((e: Error) => setErrors((prev) => ({ ...prev, [sym]: e.message })));
    }
  }, [needed, series, errors]);

  const status = Object.fromEntries(
    needed.map((s) => [
      s,
      {
        loading: !series[s] && !errors[s],
        error: errors[s],
        name: series[s]?.name ?? assets.find((a) => a.s === s)?.n,
      },
    ]),
  );
  const loading = needed.some((s) => status[s].loading);
  const validHoldings = state.holdings.filter((h) => series[h.symbol] && h.weight > 0);

  const result = useMemo((): { a?: Analysis; error?: string } => {
    if (loading) return {};
    if (!series[state.benchmark]) return { error: `Benchmark ${state.benchmark} could not be loaded.` };
    if (!validHoldings.length) return { error: 'Add at least one holding with a weight above 0%.' };
    try {
      return { a: analyze(series, { ...state, holdings: validHoldings }) };
    } catch (e) {
      return { error: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, series, state]);

  const onUpload = async (file: File, symbol: string) => {
    try {
      const s = parsePriceCsv(await file.text(), symbol);
      registerUpload(s);
      setSeries((prev) => ({ ...prev, [s.symbol]: s }));
      setErrors(({ [s.symbol]: _, ...rest }) => rest);
      if (!state.holdings.some((h) => h.symbol === s.symbol)) {
        const n = state.holdings.length + 1;
        setState({ ...state, holdings: [...state.holdings.map((h) => ({ ...h, weight: (h.weight * (n - 1)) / n })), { symbol: s.symbol, weight: 100 / n }] });
      }
    } catch (e) {
      alert(`Could not read CSV: ${(e as Error).message}`);
    }
  };

  const applyWeights = (w: number[]) => {
    if (!result.a) return;
    const map = new Map(result.a.symbols.map((s, i) => [s, w[i] * 100]));
    setState({ ...state, holdings: state.holdings.map((h) => ({ ...h, weight: +(map.get(h.symbol) ?? 0).toFixed(2) })) });
    setTab('overview');
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <div>
            <h1 className="text-base font-semibold leading-tight">Riskope</h1>
            <p className="text-[11px] leading-tight text-ink-2">Portfolio & ETF risk lab</p>
          </div>
          <span className="ml-3 hidden items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-2 md:inline-flex">
            <ShieldCheck size={12} className="text-good" /> 100% in-browser · no signup · no tracking
          </span>
          <div className="flex-1" />
          {updated && <span className="hidden text-[11px] text-ink-3 sm:inline">Data snapshot {updated}</span>}
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs text-ink-2 hover:text-ink">
            <Code2 size={14} /> Source
          </a>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-3 py-4 sm:px-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Sidebar state={state} setState={setState} assets={assets} status={status} onUpload={onUpload} />

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              items={[
                { key: 'overview', label: 'Overview' },
                { key: 'optimize', label: 'Optimize' },
                { key: 'regimes', label: 'Regimes · ML' },
                { key: 'montecarlo', label: 'Monte Carlo' },
                { key: 'correlation', label: 'Correlation' },
              ]}
            />
            {result.a && (
              <p className="text-xs text-ink-2">
                {rangeLabel(result.a)}
                {result.a.limitingSymbol && <span className="text-ink-3"> · start limited by {result.a.limitingSymbol}</span>}
              </p>
            )}
          </div>

          {loading && (
            <div className="flex h-64 items-center justify-center gap-2 rounded-xl border border-line bg-panel text-ink-2">
              <Loader2 className="animate-spin" size={18} /> Loading price history…
            </div>
          )}
          {!loading && result.error && <div className="rounded-xl border border-[#dc3c3d]/50 bg-[#dc3c3d]/10 p-4 text-sm">{result.error}</div>}
          {!loading && result.a && (
            <>
              {tab === 'overview' && <Overview a={result.a} initial={state.initial} monthly={state.monthly} />}
              {tab === 'optimize' && <Optimize a={result.a} onApply={applyWeights} />}
              {tab === 'regimes' && <Regimes a={result.a} />}
              {tab === 'montecarlo' && <MonteCarlo a={result.a} initial={state.initial} monthly={state.monthly} />}
              {tab === 'correlation' && <Correlation a={result.a} />}
            </>
          )}

          <footer className="pb-6 pt-2 text-center text-[11px] text-ink-3">
            Educational tool. Past performance does not guarantee future results. Not investment advice. Prices: adjusted daily closes via Yahoo Finance.
          </footer>
        </div>
      </main>
    </div>
  );
}
