import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, ChevronRight, FileSpreadsheet, Link2, Loader2, Plus, RotateCw, Trash2, Upload, X } from 'lucide-react';
import { DEFAULT_STATE, encodeState, LIMITS, matchPreset, MAX_HOLDINGS, PRESETS, TICKER_RE, type AppState, type Holding } from '../lib/state';
import type { AssetInfo } from '../lib/data';
import { NOTES } from '../lib/reliability';
import { Button, Field, NumInput, inputCls } from './ui';
import { currencySymbol } from '../lib/format';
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
}

const weightInputId = (sym: string) => `weight-${sym.replace(/[^A-Za-z0-9-]/g, '_')}`;

export function Sidebar({ state, setState, assets, status, onUpload, onAnnounce, onReplaceHoldings, onRetry, uploadWarning }: Props) {
  const [ticker, setTicker] = useState('');
  const [tickerMsg, setTickerMsg] = useState('');
  const [copied, setCopied] = useState(false);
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

  const share = async () => {
    try {
      // Build the link from the state on screen, not from the address bar, so it always matches what you see.
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#${encodeState(state)}`);
      setCopied(true);
      onAnnounce('Link copied. Anyone who opens it sees this portfolio and these settings.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onAnnounce('Copying failed. Copy the address from the browser bar instead; it already contains this portfolio.');
    }
  };

  return (
    <aside aria-label="Portfolio and settings" className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100vh-5.5rem)] lg:self-start lg:overflow-y-auto lg:p-0.5">
      <section aria-labelledby="portfolio-h" className="rounded-lg border border-line bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="portfolio-h" className="text-md font-semibold">
            Portfolio
          </h2>
          <select
            aria-label="Preset portfolio. Choosing one replaces your holdings, and you can undo it."
            className="h-8 max-w-[12rem] rounded-md border border-field bg-surface px-2 text-sm text-ink-2 hover:border-line-strong"
            value={preset?.name ?? ''}
            onChange={(e) => {
              const p = PRESETS.find((x) => x.name === e.target.value);
              if (p) onReplaceHoldings(p.holdings.map((h) => ({ ...h })), `Replaced your ${n} ${n === 1 ? 'holding' : 'holdings'} with ${p.name}.`);
            }}
          >
            <option value="" disabled>
              {preset ? 'Load a preset…' : 'Your own mix'}
            </option>
            {PRESETS.map((p) => (
              <option key={p.name} value={p.name} title={p.description}>
                {p.name}
                {isDefaultExample && p.name === 'All Weather' ? ' (example)' : ''}
              </option>
            ))}
          </select>
        </div>

        {isDefaultExample && (
          <p className="mb-3 text-sm text-ink-2">
            This is an example portfolio, the All Weather mix. Replace the tickers with your own holdings, or pick another preset to start from.
          </p>
        )}

        {state.holdings.length === 0 && <p className="rounded-md border border-dashed border-line-strong/60 p-3 text-sm text-ink-2">No holdings yet. Add a ticker below or start from a preset.</p>}

        <ul className="divide-y divide-line rounded-md border border-line">
          {state.holdings.map((h, i) => {
            const st = status[h.symbol];
            const setW = (w: number) => setHoldings(state.holdings.map((x, j) => (j === i ? { ...x, weight: Math.max(0, Math.min(100, w)) } : x)));
            return (
              <li key={h.symbol} className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="num w-[4.5rem] shrink-0 truncate text-sm font-medium" title={h.symbol}>
                    {h.symbol}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-ink-2" title={st?.name}>
                    {st?.loading ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 size={12} className="animate-spin motion-reduce:animate-none" aria-hidden /> Loading
                      </span>
                    ) : (
                      <>
                        {st?.currency && majorCurrency(st.currency).code !== state.base && (
                          <span className="num mr-1 rounded border border-line px-1 py-px text-[0.6875rem] text-ink-2" title={`Priced in ${st.currency}, converted to ${state.base}`}>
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
                    className="num h-8 w-[4.5rem] rounded-md border border-field bg-surface px-2 text-right text-sm hover:border-line-strong focus:border-accent"
                    value={+h.weight.toFixed(2)}
                    min={0}
                    max={100}
                    step={0.5}
                    onChange={setW}
                  />
                  <span className="text-xs text-ink-3" aria-hidden>
                    %
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${h.symbol}`}
                    className="-mr-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-bad-soft hover:text-bad"
                    onClick={() => remove(i)}
                  >
                    <Trash2 size={15} aria-hidden />
                  </button>
                </div>
                <input
                  type="range"
                  aria-label={`${h.symbol} weight slider`}
                  className="mt-1 h-6 w-full cursor-pointer"
                  min={0}
                  max={100}
                  step={0.5}
                  value={h.weight}
                  onChange={(e) => setW(+e.target.value)}
                />
                {st?.error && (
                  <div className="mt-1 flex items-start gap-1.5 text-xs text-bad">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
                    <div className="min-w-0">
                      <p>
                        {st.error} {h.weight > 0 && <span className="text-ink-2">It is left out of the results until it loads.</span>}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-2">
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
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p id={totalId} className={`num mr-auto text-xs ${is100 ? 'text-ink-2' : 'text-warn'}`}>
            {is100 ? 'Total 100%' : `Total ${total.toFixed(1)}%, scaled to 100% in results`}
          </p>
          <Button
            size="sm"
            variant="ghost"
            disabled={is100 || total === 0}
            title={is100 ? 'Weights already add up to 100%' : total === 0 ? 'All weights are zero' : 'Scale every weight so they add up to 100%'}
            onClick={() => setHoldings(state.holdings.map((h) => ({ ...h, weight: (h.weight / (total || 1)) * 100 })))}
          >
            Scale to 100%
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={state.holdings.length < 2}
            title={state.holdings.length < 2 ? 'Needs at least two holdings' : 'Give every holding the same weight'}
            onClick={() => setHoldings(state.holdings.map((h) => ({ ...h, weight: 100 / state.holdings.length })))}
          >
            Equal weights
          </Button>
        </div>

        <form onSubmit={add} className="mt-4" noValidate>
          <label htmlFor="add-ticker" className="label mb-1 block">
            Add a ticker
          </label>
          <div className="flex gap-2">
            <TickerSearch
              id="add-ticker"
              multi
              bundled={bundled}
              placeholder="Ticker or name, such as VOO or apple"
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
            <Button type="submit" variant="primary" className="h-9" aria-label="Add ticker">
              <Plus size={16} aria-hidden /> Add
            </Button>
          </div>
          <p id={tickerHelpId} className={`mt-1 text-xs ${tickerMsg ? 'text-bad' : 'text-ink-3'}`} aria-live="polite">
            {tickerMsg ||
              `Search about 9,000 US stocks and funds, major international shares and indexes, and large cryptocurrencies by ticker or name. ${assets.length || 'The'} of them work offline; the others are fetched live when the host supports it.`}
          </p>
        </form>

        <div className="mt-3 border-t border-line pt-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => importRef.current?.click()}
              title="Read the positions file your broker lets you download, and turn it into weights"
            >
              <FileSpreadsheet size={14} aria-hidden /> Import holdings from a broker
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              disabled={n >= MAX_HOLDINGS}
              title={n >= MAX_HOLDINGS ? `The portfolio already has ${MAX_HOLDINGS} holdings. Remove one to upload another.` : 'Upload a CSV with Date and Close columns'}
            >
              <Upload size={14} aria-hidden /> Upload your own prices (CSV)
            </Button>
          </div>
          <p className="mt-2 text-xs text-ink-3">
            Holdings import reads positions downloads from Fidelity, Schwab, Vanguard and Interactive Brokers, Robinhood activity reports, or any CSV with a ticker column.
            Files stay in this browser tab.
          </p>
          {n >= MAX_HOLDINGS && <p className="mt-1 text-xs text-ink-3">The portfolio has {MAX_HOLDINGS} holdings, the most Riskope analyses at once. Remove one to add or upload another.</p>}
          {uploadWarning && (
            <p role="status" className="mt-2 flex items-start gap-1.5 text-xs text-warn">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden /> <span>{uploadWarning}</span>
            </p>
          )}
          {uploadError && (
            <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-bad">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden /> <span>{uploadError}</span>
            </p>
          )}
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
      </section>

      <section aria-labelledby="settings-h" className="rounded-lg border border-line bg-surface p-4">
        <h2 id="settings-h" className="mb-3 text-md font-semibold">
          Backtest settings
        </h2>
        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
          <Field label="Benchmark" hint="The asset your portfolio is compared against, usually a broad index fund such as SPY.">
            {(id) => <BenchmarkInput id={id} value={state.benchmark} bundled={bundled} onCommit={(benchmark) => update({ benchmark })} />}
          </Field>
          <Field label="Rebalance">
            {(id) => (
              <select id={id} className={inputCls} value={state.rebalance} onChange={(e) => update({ rebalance: e.target.value as AppState['rebalance'] })}>
                <option value="none">Never</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Yearly</option>
              </select>
            )}
          </Field>
          <Field
            label="Base currency"
            hint="Every price is converted into this currency with Yahoo Finance's daily exchange rates, so the results include currency moves, as they would for an investor who spends it."
          >
            {(id) => (
              <select id={id} className={inputCls} value={state.base} onChange={(e) => update({ base: e.target.value as BaseCurrency })}>
                {BASE_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="From year">
            {(id) => (
              <select id={id} className={inputCls} value={state.startYear ?? ''} onChange={(e) => update({ startYear: e.target.value ? +e.target.value : null })}>
                <option value="">Earliest</option>
                {years.map((y) => (
                  // a start after the chosen end year cannot give results
                  <option key={y} disabled={state.endYear != null && y > state.endYear}>
                    {y}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="To year">
            {(id) => (
              <select id={id} className={inputCls} value={state.endYear ?? ''} onChange={(e) => update({ endYear: e.target.value ? +e.target.value : null })}>
                <option value="">Latest</option>
                {years.map((y) => (
                  <option key={y} disabled={state.startYear != null && y < state.startYear}>
                    {y}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={`Starting amount (${currencySymbol()})`}>
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={state.initial} min={LIMITS.initial[0]} max={LIMITS.initial[1]} step={1000} onChange={(v) => update({ initial: v })} />}
          </Field>
          <Field label={`Monthly addition (${currencySymbol()})`} hint="Added on the first trading day of each month at the target weights. Returns stay time-weighted, so additions do not inflate them.">
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={state.monthly} min={LIMITS.monthly[0]} max={LIMITS.monthly[1]} step={100} onChange={(v) => update({ monthly: v })} />}
          </Field>
          <Field label="Risk-free rate (%)" hint="The yearly cash yield used for Sharpe, Sortino and alpha.">
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={state.riskFree} min={LIMITS.riskFree[0]} max={LIMITS.riskFree[1]} step={0.25} onChange={(v) => update({ riskFree: v })} />}
          </Field>
          <Field label="Trading cost (bps)" hint="Charged on the amount traded at each rebalance and on monthly additions, and taken out of the returns. One basis point is 0.01%.">
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={state.costBps} min={LIMITS.costBps[0]} max={LIMITS.costBps[1]} onChange={(v) => update({ costBps: v })} />}
          </Field>
          <Field label="Max weight (%)" hint="The most any single asset may hold in the minimum-variance, max-Sharpe and frontier optimizers.">
            {(id) => (
              <NumInput
                id={id}
                className={`${inputCls} num`}
                value={state.maxWeight}
                min={LIMITS.maxWeight[0]}
                max={LIMITS.maxWeight[1]}
                aria-describedby={capTooLow ? capHelpId : undefined}
                onChange={(v) => update({ maxWeight: v })}
              />
            )}
          </Field>
        </div>
        {capTooLow && (
          <p id={capHelpId} className="mt-2 text-xs text-warn">
            With {n} holdings the cap has to be at least {Math.ceil((100 / n) * 100) / 100}% for the weights to add up to 100%, so the optimizers use that instead.
          </p>
        )}

        <details className="group mt-3 border-t border-line pt-3">
          <summary className="inline-flex h-7 cursor-pointer list-none items-center gap-1 rounded-md text-sm font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight size={15} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            Advanced
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-3">
            <Field
              label="Risk estimate"
              hint={`How the optimizers estimate how assets move together. Shrunk (Ledoit-Wolf) uses the whole period and pulls extreme values toward the average. Recent (EWMA) weights the last few months most, so it describes today's risk rather than the period's. ${NOTES.covariance}`}
            >
              {(id) => (
                <select id={id} className={inputCls} value={state.covMethod} onChange={(e) => update({ covMethod: e.target.value as AppState['covMethod'] })}>
                  <option value="ledoit-wolf">Shrunk (steadier)</option>
                  <option value="sample">Raw sample</option>
                  <option value="ewma">Recent (EWMA)</option>
                </select>
              )}
            </Field>
          </div>
        </details>
        <Button onClick={share} className="mt-4 w-full">
          {copied ? <Check size={15} aria-hidden /> : <Link2 size={15} aria-hidden />} {copied ? 'Link copied' : 'Copy a link to this portfolio'}
        </Button>
        {heldUploads.length > 0 && (
          <p className="mt-2 text-xs text-ink-2">
            The link includes {heldUploads.join(', ')}, but not {heldUploads.length === 1 ? 'its' : 'their'} uploaded prices. Anyone who opens it, including you after a reload, is
            asked to upload the file again.
          </p>
        )}
        <a href="#results" className="mt-2 flex h-9 items-center justify-center rounded-md text-sm font-medium text-ink-2 underline underline-offset-2 hover:text-ink lg:hidden">
          Jump to the results
        </a>
      </section>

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
      className={`${inputCls} num`}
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
      <form onSubmit={submit} className="p-5" noValidate>
        <div className="flex items-start justify-between gap-4">
          <h2 id="upload-title" className="text-lg font-semibold">
            Name this price series
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Cancel upload" className="-mr-1 -mt-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>
        <p className="mt-2 text-base text-ink-2">
          The file <span className="num text-ink">{file?.name}</span> needs a short label to appear in your portfolio. It should have a Date column and a Close or
          Adj Close column. The prices stay in this browser tab only: they are not saved in links or kept after a reload.
        </p>
        <label htmlFor="upload-label" className="label mb-1 mt-4 block">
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
        <p id="upload-err" className="mt-1 min-h-[1.125rem] text-xs text-bad">
          {err}
        </p>
        <label htmlFor="upload-currency" className="label mb-1 mt-1 block">
          Currency of these prices
        </label>
        <select id="upload-currency" className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {[...new Set([...BASE_CURRENCIES, 'NZD', 'ZAR', 'BRL', 'MXN', 'KRW', 'TWD', 'CNY'])].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="mt-3 flex justify-end gap-2">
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
