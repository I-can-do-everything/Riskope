import { useRef, useState } from 'react';
import { Loader2, Plus, Scale, Trash2, Upload, AlertTriangle, Link2, Check } from 'lucide-react';
import type { AppState, Holding } from '../lib/state';
import { PRESETS } from '../lib/state';
import type { AssetInfo } from '../lib/data';
import { Button, Field, inputCls } from './ui';

interface Props {
  state: AppState;
  setState: (s: AppState) => void;
  assets: AssetInfo[];
  status: Record<string, { loading?: boolean; error?: string; name?: string }>;
  onUpload: (file: File, symbol: string) => void;
}

export function Sidebar({ state, setState, assets, status, onUpload }: Props) {
  const [ticker, setTicker] = useState('');
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const total = state.holdings.reduce((s, h) => s + h.weight, 0);
  const years = Array.from({ length: new Date().getFullYear() - 2003 + 1 }, (_, i) => 2003 + i);

  const update = (patch: Partial<AppState>) => setState({ ...state, ...patch });
  const setHoldings = (holdings: Holding[]) => update({ holdings });

  const add = () => {
    const sym = ticker.trim().toUpperCase().split(/\s/)[0];
    if (!sym || state.holdings.some((h) => h.symbol === sym)) return setTicker('');
    const n = state.holdings.length + 1;
    setHoldings([...state.holdings.map((h) => ({ ...h, weight: (h.weight * (n - 1)) / n })), { symbol: sym, weight: 100 / n }]);
    setTicker('');
  };

  const share = async () => {
    await navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <aside className="flex min-w-0 flex-col gap-4">
      <div className="rounded-xl border border-line bg-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Portfolio</h2>
          <select
            aria-label="Load a preset portfolio"
            className="rounded-lg border border-line bg-bg px-2 py-1 text-xs text-ink-2"
            value=""
            onChange={(e) => {
              const p = PRESETS.find((x) => x.name === e.target.value);
              if (p) setHoldings(p.holdings.map((h) => ({ ...h })));
            }}
          >
            <option value="">Load preset…</option>
            {PRESETS.map((p) => (
              <option key={p.name} value={p.name} title={p.description}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <ul className="space-y-2">
          {state.holdings.map((h, i) => {
            const st = status[h.symbol];
            return (
              <li key={h.symbol} className="rounded-lg border border-line bg-bg/60 p-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{h.symbol}</span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-ink-2" title={st?.name}>
                    {st?.loading ? <Loader2 size={12} className="inline animate-spin" /> : st?.name}
                  </span>
                  <input
                    type="number"
                    aria-label={`${h.symbol} weight percent`}
                    className="w-16 rounded-md border border-line bg-bg px-1.5 py-0.5 text-right font-mono text-xs"
                    value={+h.weight.toFixed(2)}
                    min={0}
                    max={100}
                    step={0.5}
                    onChange={(e) => setHoldings(state.holdings.map((x, j) => (j === i ? { ...x, weight: Math.max(0, +e.target.value) } : x)))}
                  />
                  <span className="text-xs text-ink-3">%</span>
                  <button aria-label={`Remove ${h.symbol}`} className="text-ink-3 hover:text-[#eb6263]" onClick={() => setHoldings(state.holdings.filter((_, j) => j !== i))}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <input
                  type="range"
                  aria-label={`${h.symbol} weight slider`}
                  className="mt-1 w-full"
                  min={0}
                  max={100}
                  step={0.5}
                  value={h.weight}
                  onChange={(e) => setHoldings(state.holdings.map((x, j) => (j === i ? { ...x, weight: +e.target.value } : x)))}
                />
                {st?.error && (
                  <p className="mt-1 flex items-start gap-1 text-[11px] text-[#eb6263]">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {st.error}
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        <div className="mt-3 flex gap-2">
          <input
            list="asset-list"
            className={inputCls}
            placeholder="Add ticker (e.g. VOO, SCHD, BTC-USD)"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
          <Button variant="primary" onClick={add} title="Add ticker">
            <Plus size={16} />
          </Button>
        </div>
        <datalist id="asset-list">
          {assets.map((a) => (
            <option key={a.s} value={a.s}>
              {a.n} · {a.k}
            </option>
          ))}
        </datalist>
        <p className="mt-1 text-[11px] text-ink-3">{assets.length} bundled assets work offline. Any other Yahoo ticker loads live.</p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={`font-mono text-xs ${Math.abs(total - 100) < 0.01 ? 'text-ink-2' : 'text-s4'}`}>Σ {total.toFixed(1)}%</span>
          <div className="flex-1" />
          <Button onClick={() => setHoldings(state.holdings.map((h) => ({ ...h, weight: (h.weight / (total || 1)) * 100 })))} title="Scale weights to sum to 100%">
            <Scale size={14} /> 100%
          </Button>
          <Button onClick={() => setHoldings(state.holdings.map((h) => ({ ...h, weight: 100 / state.holdings.length })))}>Equal</Button>
          <Button onClick={() => fileRef.current?.click()} title="Upload a CSV with Date and Close columns">
            <Upload size={14} /> CSV
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                const sym = (prompt('Ticker/label for this series:', f.name.replace(/\.csv$/i, '').toUpperCase().slice(0, 12)) ?? '').trim();
                if (sym) onUpload(f, sym);
              }
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
        <h2 className="text-sm font-semibold">Backtest settings</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Benchmark">
            <input list="asset-list" className={inputCls} value={state.benchmark} onChange={(e) => update({ benchmark: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Rebalance">
            <select className={inputCls} value={state.rebalance} onChange={(e) => update({ rebalance: e.target.value as AppState['rebalance'] })}>
              <option value="none">Never</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annually</option>
            </select>
          </Field>
          <Field label="From">
            <select className={inputCls} value={state.startYear ?? ''} onChange={(e) => update({ startYear: e.target.value ? +e.target.value : null })}>
              <option value="">Earliest</option>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label="To">
            <select className={inputCls} value={state.endYear ?? ''} onChange={(e) => update({ endYear: e.target.value ? +e.target.value : null })}>
              <option value="">Latest</option>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label="Initial $">
            <input type="number" className={inputCls} value={state.initial} min={1} onChange={(e) => update({ initial: Math.max(1, +e.target.value) })} />
          </Field>
          <Field label="Monthly $" hint="Added on the first trading day of each month at target weights. Returns stay time-weighted.">
            <input type="number" className={inputCls} value={state.monthly} min={0} onChange={(e) => update({ monthly: Math.max(0, +e.target.value) })} />
          </Field>
          <Field label="Risk-free %" hint="Annual cash yield used for Sharpe, Sortino and alpha.">
            <input type="number" className={inputCls} value={state.riskFree} step={0.25} onChange={(e) => update({ riskFree: +e.target.value })} />
          </Field>
          <Field label="Trade cost bps" hint="Cost charged on traded value at each rebalance (1 bp = 0.01%).">
            <input type="number" className={inputCls} value={state.costBps} min={0} onChange={(e) => update({ costBps: Math.max(0, +e.target.value) })} />
          </Field>
          <Field label="Covariance" hint="Ledoit-Wolf shrinkage stabilizes the covariance matrix and makes optimizer output far less erratic.">
            <select className={inputCls} value={state.covMethod} onChange={(e) => update({ covMethod: e.target.value as AppState['covMethod'] })}>
              <option value="ledoit-wolf">Ledoit-Wolf</option>
              <option value="sample">Sample</option>
            </select>
          </Field>
          <Field label="Max weight %" hint="Per-asset cap used by the min-variance, max-Sharpe and frontier optimizers.">
            <input type="number" className={inputCls} value={state.maxWeight} min={5} max={100} onChange={(e) => update({ maxWeight: Math.min(100, Math.max(1, +e.target.value)) })} />
          </Field>
        </div>
        <Button onClick={share} className="w-full">
          {copied ? <Check size={14} /> : <Link2 size={14} />} {copied ? 'Link copied' : 'Copy shareable link'}
        </Button>
      </div>
    </aside>
  );
}
