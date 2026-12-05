import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Plus, RotateCw, Upload, X } from 'lucide-react';
import { DEFAULT_STATE, LIMITS, matchPreset, MAX_HOLDINGS, PRESETS, TICKER_RE, type AppState, type Holding } from '../lib/state';
import type { AssetInfo } from '../lib/data';
import { NOTES } from '../lib/reliability';
import { Button, Hint, NumInput, inputCls, Select } from './ui';
import { money } from '../lib/format';
import { BASE_CURRENCIES, majorCurrency, type BaseCurrency } from '../core/fx';
import { TickerSearch } from './TickerSearch';
import { ImportDialog } from './ImportDialog';

export interface HoldingStatus {
  loading?: boolean;
  error?: string;
  name?: string;
  /** The holding came from an uploaded file that is no longer in memory. */
  needsUpload?: boolean;
  /** The load failed for a reason that may go away (network, live function). */
  canRetry?: boolean;
  /** Quote currency of the prices, once known. */
  currency?: string;
}

interface Props {
  state: AppState;
  setState: (s: AppState) => void;
  assets: AssetInfo[];
  status: Record<string, HoldingStatus>;
  /** Resolves to an error message, or null when the file was loaded. */
  onUpload: (file: File, symbol: string, currency: string) => Promise<string | null>;
  onAnnounce: (msg: string) => void;
  /** Replace the holdings with an Undo offer (presets, removals). */
  onReplaceHoldings: (holdings: Holding[], message: string) => void;
  onRetry: (symbol: string) => void;
  /** A plausibility warning about the last upload. */
  uploadWarning?: string;
  /** Date of the bundled price snapshot. */
  updated?: string;
}

/** An editable value in the rail: plain mono text with a dotted rule, which fills in on hover and focus. */
const kvField =
  'num h-8 min-w-0 rounded-none border-0 border-b border-dotted border-field bg-transparent px-1 text-right text-xs text-ink transition-colors hover:border-ink-3 hover:bg-paper-3 focus-visible:bg-paper-3 focus-visible:outline-2 focus-visible:outline-offset-1';

/** The weight field: the track below it already shows it can change, so its rule only appears under the pointer or focus. */
const weightField = kvField.replace('border-field', 'border-transparent focus-visible:border-field');

function KvSelect({ id, value, onChange, children, label, className = '' }: { id?: string; value: string | number; onChange: (v: string) => void; children: React.ReactNode; label?: string; className?: string }) {
  return (
    <span className="relative inline-flex items-center">
      <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${kvField} cursor-pointer appearance-none pr-5 ${className}`}>
        {children}
      </select>
      <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-0.5 text-ink-3" />
    </span>
  );
}

/** One key-value row of the rail. */
function Kv({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-1 [&+&]:shadow-[inset_0_1px_0_var(--rule)]">
      <dt className="flex min-w-0 items-center gap-1 text-base text-ink-2">
        <label htmlFor={id}>{label}</label>
        {hint && <Hint text={hint} label={label} />}
      </dt>
      <dd className="flex items-center justify-end">{children(id)}</dd>
    </div>
  );
}

const weightInputId = (sym: string) => `weight-${sym.replace(/[^A-Za-z0-9-]/g, '_')}`;

export function Sidebar({ state, setState, assets, status, onUpload, onAnnounce, onReplaceHoldings, onRetry, uploadWarning, updated }: Props) {
  const [ticker, setTicker] = useState('');
  const [tickerMsg, setTickerMsg] = useState('');
  const [pending, setPending] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [importing, setImporting] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const bundled = useMemo(() => new Set(assets.map((a) => a.s)), [assets]);
  const total = state.holdings.reduce((s, h) => s + h.weight, 0);
  const is100 = Math.abs(total - 100) < 0.01;
  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(2003, state.startYear ?? 2003, state.endYear ?? 2003);
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => firstYear + i);
  const tickerHelpId = useId();
  const totalId = useId();
  const capHelpId = useId();
  const preset = matchPreset(state.holdings);
  // Only the untouched starting portfolio is called an example, not a preset the user chose.
  const isDefaultExample = state.holdings === DEFAULT_STATE.holdings;
  const n = state.holdings.length;
  const capTooLow = n > 0 && state.maxWeight * n < 100 - 1e-9;
  const heldUploads = state.uploads.filter((u) => state.holdings.some((h) => h.symbol === u));

  const update = (patch: Partial<AppState>) => setState({ ...state, ...patch });
  const setHoldings = (holdings: Holding[]) => update({ holdings });

  const add = (e?: FormEvent, text = ticker) => {
    e?.preventDefault();
    const parts = [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
    if (!parts.length) return setTickerMsg('Type a ticker symbol first, for example VOO. Separate several with spaces or commas.');
    const invalid = parts.filter((p) => !TICKER_RE.test(p));
    const dupes = parts.filter((p) => TICKER_RE.test(p) && state.holdings.some((h) => h.symbol === p));
    let fresh = parts.filter((p) => TICKER_RE.test(p) && !state.holdings.some((h) => h.symbol === p));
    const room = MAX_HOLDINGS - state.holdings.length;
    const overflow = fresh.slice(Math.max(0, room));
    fresh = fresh.slice(0, Math.max(0, room));
    const problems = [
      invalid.length ? `${invalid.map((x) => `"${x}"`).join(', ')} ${invalid.length === 1 ? 'does' : 'do'} not look like a ticker (use letters, digits, dots or dashes)` : '',
      dupes.length ? `${dupes.join(', ')} ${dupes.length === 1 ? 'is' : 'are'} already in the portfolio` : '',
      overflow.length ? `${overflow.join(', ')} would go past the limit of ${MAX_HOLDINGS} holdings` : '',
    ].filter(Boolean);
    if (fresh.length) {
      const total = state.holdings.length + fresh.length;
      const keep = state.holdings.length / total;
      setHoldings([...state.holdings.map((h) => ({ ...h, weight: h.weight * keep })), ...fresh.map((symbol) => ({ symbol, weight: 100 / total }))]);
      onAnnounce(`Added ${fresh.join(', ')} at ${(100 / total).toFixed(1)}% each and scaled the other holdings down.${problems.length ? ` Not added: ${problems.join('; ')}.` : ''}`);
    }
    setTicker(problems.length ? [...invalid, ...overflow].join(' ') : '');
    setTickerMsg(problems.length ? `${fresh.length ? `Added ${fresh.join(', ')}. ` : ''}Not added: ${problems.join('; ')}.` : '');
  };

  const remove = (i: number) => {
    const h = state.holdings[i];
    const next = state.holdings.filter((_, j) => j !== i);
    onReplaceHoldings(next, `Removed ${h.symbol}.`);
    // Keep the keyboard where the user was: the next row, the previous one, or the add field.
    const target = next[i] ?? next[i - 1];
    requestAnimationFrame(() => document.getElementById(target ? weightInputId(target.symbol) : 'add-ticker')?.focus());
  };

  const yearOptions = (disabled: (y: number) => boolean) =>
    years.map((y) => (
      <option key={y} value={y} disabled={disabled(y)}>
        {y}
      </option>
    ));

  return (
    <aside aria-label="Portfolio and settings" className="flex min-w-0 flex-col gap-8 px-4 pb-8 pt-6 sm:px-6 lg:sticky lg:top-[6.5rem] lg:h-[calc(100vh-6.5rem)] lg:overflow-y-auto xl:top-14 xl:h-[calc(100vh-3.5rem)]">
      <section aria-labelledby="portfolio-h">
        <div className="mb-2 flex h-6 items-center justify-between gap-2">
          <h2 id="portfolio-h" className="label">
            Holdings
          </h2>
          <span className="relative inline-flex items-center">
            <select
              aria-label="Preset portfolio. Choosing one replaces your holdings, and you can undo it."
              className="h-8 max-w-[11rem] cursor-pointer appearance-none truncate rounded-md bg-transparent pl-2 pr-6 text-right text-xs font-medium text-ink transition-colors hover:bg-paper-3"
              value={preset?.name ?? ''}
              onChange={(e) => {
                const p = PRESETS.find((x) => x.name === e.target.value);
                if (p) onReplaceHoldings(p.holdings.map((h) => ({ ...h })), `Replaced your ${n} ${n === 1 ? 'holding' : 'holdings'} with ${p.name}.`);
              }}
            >
              <option value="" disabled>
                {preset ? 'Load a preset' : 'Your own mix'}
              </option>
              {PRESETS.map((p) => (
                <option key={p.name} value={p.name} title={p.description}>
                  {p.name}
                  {isDefaultExample && p.name === 'All Weather' ? ' (example)' : ''}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-1.5 text-ink-3" />
          </span>
        </div>

        {state.holdings.length === 0 && <p className="py-3 text-xs text-ink-2 rule-t">No holdings yet. Add a ticker below or start from a preset.</p>}

        <ul>
          {state.holdings.map((h, i) => {
            const st = status[h.symbol];
            const setW = (w: number) => setHoldings(state.holdings.map((x, j) => (j === i ? { ...x, weight: Math.max(0, Math.min(100, w)) } : x)));
            return (
              <li key={h.symbol} className={i ? 'rule-t' : ''}>
                <div className="hold group relative grid h-12 grid-cols-[3.25rem_minmax(0,1fr)_3.5rem] items-center gap-x-2 [@media(hover:none)]:grid-cols-[3.25rem_minmax(0,1fr)_3.5rem_1.5rem]">
                  <span className="num truncate text-xs font-medium text-ink" title={h.symbol}>
                    {h.symbol}
                  </span>
                  <span className="min-w-0 truncate text-xs text-ink-3" title={st?.name}>
                    {st?.loading ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 size={12} className="animate-spin motion-reduce:animate-none" aria-hidden /> Loading
                      </span>
                    ) : (
                      <>
                        {st?.currency && majorCurrency(st.currency).code !== state.base && (
                          <span className="num mr-1 text-ink-2" title={`Priced in ${st.currency}, converted to ${state.base}`}>
                            {st.currency}
                          </span>
                        )}
                        {st?.name}
                      </>
                    )}
                  </span>
                  <NumInput
                    id={weightInputId(h.symbol)}
                    aria-label={`${h.symbol} weight in percent`}
                    className={`bare ${weightField} w-full`}
                    value={+h.weight.toFixed(2)}
                    format={(v) => v.toFixed(1)}
                    min={0}
                    max={100}
                    step={0.5}
                    onChange={setW}
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${h.symbol}`}
                    className="absolute right-[4rem] top-3 inline-flex h-6 w-6 items-center justify-center rounded-md bg-paper-2 text-ink-3 opacity-0 shadow-[-8px_0_8px_var(--paper-2)] transition-opacity hover:bg-paper-3 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none"
                    onClick={() => remove(i)}
                  >
                    <X size={14} aria-hidden />
                  </button>
                  <input
                    type="range"
                    aria-label={`${h.symbol} weight slider`}
                    className="weight-range absolute inset-x-0 bottom-1 h-3 w-full [@media(hover:none)]:w-[calc(100%-2rem)]"
                    style={{ '--fill': `${h.weight}%` } as React.CSSProperties}
                    min={0}
                    max={100}
                    step={0.5}
                    value={h.weight}
                    onChange={(e) => setW(+e.target.value)}
                  />
                </div>
                {st?.error && (
                  <div className="-mt-1 flex items-start gap-2 pb-3 text-xs text-ink-2">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-bad" aria-hidden />
                    <div className="min-w-0">
                      <p>
                        {st.error} {h.weight > 0 && <span className="text-ink-3">It is left out of the results until it loads.</span>}
                      </p>
                      {(st.canRetry || st.needsUpload) && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {st.canRetry && (
                            <Button size="sm" variant="secondary" onClick={() => onRetry(h.symbol)} aria-label={`Try loading ${h.symbol} again`}>
                              <RotateCw size={13} aria-hidden /> Try again
                            </Button>
                          )}
                          {st.needsUpload && (
                            <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} aria-label={`Upload the CSV for ${h.symbol} again`}>
                              <Upload size={13} aria-hidden /> Upload again
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="flex min-h-10 flex-wrap items-center gap-x-3 text-xs rule-t2">
          <p id={totalId} className={`mr-auto ${is100 ? 'text-ink-3' : 'text-warn'}`}>
            Total <span className={`num ${is100 ? 'text-ink' : ''}`}>{total.toFixed(1)}%</span>
            {!is100 && <>, scaled to 100% in results</>}
          </p>
          {!is100 && total > 0 && (
            <button type="button" className="h-8 text-ink-2 transition-colors hover:text-ink" onClick={() => setHoldings(state.holdings.map((h) => ({ ...h, weight: (h.weight / (total || 1)) * 100 })))}>
              Scale to 100%
            </button>
          )}
          <button
            type="button"
            className="h-8 text-ink-2 transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            disabled={state.holdings.length < 2}
            title={state.holdings.length < 2 ? 'Needs at least two holdings' : 'Give every holding the same weight'}
            onClick={() => setHoldings(state.holdings.map((h) => ({ ...h, weight: 100 / state.holdings.length })))}
          >
            Equal weights
          </button>
        </div>

        <form onSubmit={add} className="mt-2" noValidate>
          <label htmlFor="add-ticker" className="sr-only">
            Add a ticker
          </label>
          <div className="relative">
            <Plus size={16} aria-hidden className="pointer-events-none absolute left-3 top-3 z-10 text-ink-3" />
            <TickerSearch
              id="add-ticker"
              multi
              bundled={bundled}
              wrapClass="relative min-w-0"
              className={`${inputCls} pl-9 ${ticker ? 'pr-16' : ''}`}
              placeholder="Add a ticker, such as VOO"
              value={ticker}
              describedBy={tickerHelpId}
              invalid={!!tickerMsg}
              onChange={(v) => {
                setTicker(v);
                if (tickerMsg) setTickerMsg('');
              }}
              onPick={(sym) => {
                // the suggestion replaces the ticker being typed; earlier ones are added with it
                const before = ticker.split(/[\s,;]+/).slice(0, -1).filter(Boolean);
                add(undefined, [...before, sym].join(' '));
              }}
            />
            {ticker && (
              <button type="submit" className="absolute right-1 top-1 h-8 rounded-md px-3 text-xs font-medium text-ink transition-colors hover:bg-paper-2" aria-label="Add ticker">
                Add
              </button>
            )}
          </div>
          <p id={tickerHelpId} className={tickerMsg ? 'mt-2 text-xs text-ink-2' : 'sr-only'} aria-live="polite">
            {tickerMsg ? (
              <span className="flex items-start gap-2">
                <AlertTriangle size={14} className="mt-0.5 shrink-0 text-bad" aria-hidden />
                {tickerMsg}
              </span>
            ) : (
              `Search about 9,000 US stocks and funds, major international shares and indexes, and large cryptocurrencies by ticker or name. ${assets.length || 'The'} of them work offline; the others are fetched live when the host supports it.`
            )}
          </p>
        </form>
      </section>

      <section aria-labelledby="settings-h">
        <h2 id="settings-h" className="label mb-2 flex h-6 items-center">
          Backtest
        </h2>
        <dl>
          <Kv label="Benchmark" hint="The asset your portfolio is compared against, usually a broad index fund such as SPY.">
            {(id) => <BenchmarkInput id={id} value={state.benchmark} bundled={bundled} onCommit={(benchmark) => update({ benchmark })} />}
          </Kv>
          <Kv label="Rebalance">
            {(id) => (
              <KvSelect id={id} value={state.rebalance} onChange={(v) => update({ rebalance: v as AppState['rebalance'] })}>
                <option value="none">Never</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Yearly</option>
              </KvSelect>
            )}
          </Kv>
          <Kv label="Years">
            {(id) => (
              <span className="flex items-center gap-1 text-xs text-ink-3">
                <KvSelect id={id} label="From year" value={state.startYear ?? ''} onChange={(v) => update({ startYear: v ? +v : null })}>
                  <option value="">Earliest</option>
                  {yearOptions((y) => state.endYear != null && y > state.endYear)}
                </KvSelect>
                to
                <KvSelect label="To year" value={state.endYear ?? ''} onChange={(v) => update({ endYear: v ? +v : null })}>
                  <option value="">Latest</option>
                  {yearOptions((y) => state.startYear != null && y < state.startYear)}
                </KvSelect>
              </span>
            )}
          </Kv>
          <Kv label="Starting amount">
            {(id) => <NumInput id={id} className={`bare ${kvField} w-24`} value={state.initial} min={LIMITS.initial[0]} max={LIMITS.initial[1]} step={1000} format={money} onChange={(v) => update({ initial: v })} />}
          </Kv>
          <Kv label="Monthly addition" hint="Added on the first trading day of each month at the target weights. Returns stay time-weighted, so additions do not inflate them.">
            {(id) => <NumInput id={id} className={`bare ${kvField} w-20`} value={state.monthly} min={LIMITS.monthly[0]} max={LIMITS.monthly[1]} step={100} format={money} onChange={(v) => update({ monthly: v })} />}
          </Kv>
          <Kv
            label="Currency"
            hint="Every price is converted into this currency with Yahoo Finance’s daily exchange rates, so the results include currency moves, as they would for an investor who spends it."
          >
            {(id) => (
              <KvSelect id={id} value={state.base} onChange={(v) => update({ base: v as BaseCurrency })}>
                {BASE_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </KvSelect>
            )}
          </Kv>
        </dl>

        <details className="group" open={capTooLow || undefined}>
          <summary className="flex h-10 cursor-pointer list-none items-center justify-between text-base font-medium text-ink-2 transition-colors rule-tb hover:text-ink [&::-webkit-details-marker]:hidden">
            More settings
            <ChevronRight size={16} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          </summary>
          <dl className="pb-2">
            <Kv label="Risk-free rate, %" hint="The yearly cash yield used for Sharpe, Sortino and alpha.">
              {(id) => <NumInput id={id} className={`bare ${kvField} w-16`} value={state.riskFree} min={LIMITS.riskFree[0]} max={LIMITS.riskFree[1]} step={0.25} onChange={(v) => update({ riskFree: v })} />}
            </Kv>
            <Kv label="Trading cost, bps" hint="Charged on the amount traded at each rebalance and on monthly additions, and taken out of the returns. One basis point is 0.01%.">
              {(id) => <NumInput id={id} className={`bare ${kvField} w-16`} value={state.costBps} min={LIMITS.costBps[0]} max={LIMITS.costBps[1]} onChange={(v) => update({ costBps: v })} />}
            </Kv>
            <Kv label="Max weight, %" hint="The most any single asset may hold in the minimum-variance, max-Sharpe and frontier optimizers.">
              {(id) => (
                <NumInput
                  id={id}
                  className={`bare ${kvField} w-16`}
                  value={state.maxWeight}
                  min={LIMITS.maxWeight[0]}
                  max={LIMITS.maxWeight[1]}
                  aria-describedby={capTooLow ? capHelpId : undefined}
                  onChange={(v) => update({ maxWeight: v })}
                />
              )}
            </Kv>
            <Kv
              label="Risk estimate"
              hint={`How the optimizers estimate how assets move together. Shrunk (Ledoit-Wolf) uses the whole period and pulls extreme values toward the average. Recent (EWMA) weights the last few months most, so it describes today’s risk rather than the period’s. ${NOTES.covariance}`}
            >
              {(id) => (
                <KvSelect id={id} value={state.covMethod} onChange={(v) => update({ covMethod: v as AppState['covMethod'] })}>
                  <option value="ledoit-wolf">Shrunk</option>
                  <option value="sample">Raw sample</option>
                  <option value="ewma">Recent</option>
                </KvSelect>
              )}
            </Kv>
          </dl>
          {capTooLow && (
            <p id={capHelpId} className="pb-2 text-xs text-warn">
              With {n} holdings the cap has to be at least {Math.ceil((100 / n) * 100) / 100}% for the weights to add up to 100%, so the optimizers use that instead.
            </p>
          )}
        </details>
      </section>

      <div className="mt-auto flex flex-col items-start gap-2 text-xs text-ink-3">
        <button type="button" className="link text-ink-2" onClick={() => importRef.current?.click()} title="Read the positions file your broker lets you download, and turn it into weights">
          Import holdings from a broker
        </button>
        <button
          type="button"
          className="link text-ink-2 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => fileRef.current?.click()}
          disabled={n >= MAX_HOLDINGS}
          title={n >= MAX_HOLDINGS ? `The portfolio already has ${MAX_HOLDINGS} holdings. Remove one to upload another.` : 'Upload a CSV with Date and Close columns'}
        >
          Upload your own prices as CSV
        </button>
        {n >= MAX_HOLDINGS && <p>The portfolio has {MAX_HOLDINGS} holdings, the most Riskope analyses at once. Remove one to add or upload another.</p>}
        {heldUploads.length > 0 && (
          <p>
            Links include {heldUploads.join(', ')} but not {heldUploads.length === 1 ? 'its' : 'their'} uploaded prices, which have to be uploaded again after a reload.
          </p>
        )}
        {uploadWarning && (
          <p role="status" className="flex items-start gap-2 text-ink-2">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden /> <span>{uploadWarning}</span>
          </p>
        )}
        {uploadError && (
          <p role="alert" className="flex items-start gap-2 text-ink-2">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-bad" aria-hidden /> <span>{uploadError}</span>
          </p>
        )}
        {updated && <p className="num">Snapshot {updated}</p>}
        <a href="#results" className="link text-ink-2 lg:hidden">
          Jump to the results
        </a>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setUploadError('');
              setPending(f);
            }
            e.target.value = '';
          }}
        />
        <input
          ref={importRef}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="hidden"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setImporting(f);
            e.target.value = '';
          }}
        />
      </div>

      <ImportDialog
        file={importing}
        onCancel={() => setImporting(null)}
        onApply={(holdings, message) => {
          setImporting(null);
          onReplaceHoldings(holdings, message);
        }}
      />
      <UploadDialog
        file={pending}
        onCancel={() => setPending(null)}
        base={state.base}
        onConfirm={async (sym, currency) => {
          const f = pending;
          setPending(null);
          if (!f) return;
          const err = await onUpload(f, sym, currency);
          setUploadError(err ?? '');
        }}
      />
    </aside>
  );
}

/**
 * Benchmark ticker field. Commits after a pause in typing, on Enter or on blur, so
 * partial tickers ("S", "SP") are not fetched one by one.
 */
function BenchmarkInput({ id, value, onCommit, bundled }: { id: string; value: string; onCommit: (v: string) => void; bundled: Set<string> }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const v = text.toUpperCase().trim();
  const valid = TICKER_RE.test(v);
  useEffect(() => {
    if (!valid || v === value) return;
    const t = setTimeout(() => onCommit(v), 700);
    return () => clearTimeout(t);
  }, [v, valid, value, onCommit]);
  const commit = () => {
    if (valid && v !== value) onCommit(v);
    else if (!valid) setText(value);
  };
  return (
    <TickerSearch
      id={id}
      bundled={bundled}
      alignRight
      wrapClass="relative w-24"
      className={`${kvField} w-full uppercase`}
      value={text}
      invalid={!!v && !valid}
      onChange={(t) => setText(t.toUpperCase())}
      onBlur={commit}
      onPick={(sym) => {
        setText(sym);
        if (sym !== value) onCommit(sym);
      }}
    />
  );
}

/** Asks for the label of an uploaded CSV series (replaces window.prompt). */
function UploadDialog({ file, onCancel, onConfirm, base }: { file: File | null; onCancel: () => void; onConfirm: (symbol: string, currency: string) => void; base: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [label, setLabel] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [err, setErr] = useState('');
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (file && !d.open) {
      opener.current = document.activeElement;
      setLabel(file.name.replace(/\.csv$/i, '').toUpperCase().replace(/[^A-Z0-9.\-^=]/g, '').replace(/^[^A-Z0-9^]+/, '').slice(0, 12));
      setErr('');
      setCurrency(base);
      d.showModal();
    } else if (!file && d.open) d.close();
  }, [file, base]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const sym = label.trim().toUpperCase();
    if (!TICKER_RE.test(sym)) return setErr('Use 1 to 15 letters, digits, dots or dashes, starting with a letter or digit.');
    onConfirm(sym, currency);
  };

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="upload-title"
      onClose={() => {
        if (file) onCancel();
        (opener.current as HTMLElement | null)?.focus?.();
      }}
    >
      <form onSubmit={submit} className="p-6" noValidate>
        <div className="flex items-start justify-between gap-4">
          <h2 id="upload-title" className="serif text-fig text-ink">
            Name this price series
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Cancel upload" className="-mr-2 -mt-1 inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-paper-2 hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>
        <p className="mt-3 text-base text-ink-2">
          The file <span className="num text-ink">{file?.name}</span> needs a short label to appear in your portfolio. It should have a Date column and a Close or
          Adj Close column. The prices stay in this browser tab only: they are not saved in links or kept after a reload.
        </p>
        <label htmlFor="upload-label" className="label mb-2 mt-6 block">
          Label
        </label>
        <input
          id="upload-label"
          className={`${inputCls} num`}
          value={label}
          autoFocus
          aria-invalid={err ? true : undefined}
          aria-describedby="upload-err"
          onChange={(e) => setLabel(e.target.value)}
        />
        <p id="upload-err" className="mt-1 min-h-5 text-xs text-bad">
          {err}
        </p>
        <label htmlFor="upload-currency" className="label mb-2 mt-2 block">
          Currency of these prices
        </label>
        <Select id="upload-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {[...new Set([...BASE_CURRENCIES, 'NZD', 'ZAR', 'BRL', 'MXN', 'KRW', 'TWD', 'CNY'])].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Add to portfolio
          </Button>
        </div>
      </form>
    </dialog>
  );
}
