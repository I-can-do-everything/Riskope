import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { computeWeights, FORMAT_LABELS, MAX_POSITIONS_BYTES, needsPrice, parsePositions, SKIP_TEXT, type ImportedPosition, type ParsedPositions } from '../core/positions';
import { latestUsdPer, majorCurrency } from '../core/fx';
import { loadFx, loadSeries } from '../lib/data';
import { MAX_HOLDINGS, TICKER_RE, type Holding } from '../lib/state';
import { Button, Notice, ScrollX } from './ui';

interface Row {
  pos: ImportedPosition;
  symbol: string;
  include: boolean;
}

type Lookup = { price: number; currency: string } | 'loading' | 'error';

const amount = (x: number | null, cur: string) => {
  if (x == null) return '—';
  const { code } = majorCurrency(cur);
  const digits = Math.abs(x) >= 1000 ? 0 : 2;
  const v = x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return cur === 'GBp' ? `${v} GBp` : `${v} ${code}`;
};
/** Rows shown in the preview. Positions files have tens of rows; longer files show the largest. */
const PREVIEW_ROWS = 200;
/** Left-out rows listed by name. */
const SKIPPED_SHOWN = 100;

/** A rough size for ranking rows before prices and exchange rates are known. */
const roughSize = (p: ImportedPosition) => p.value ?? (p.quantity != null && p.price != null ? p.quantity * p.price : null) ?? p.weight ?? null;

const qty = (x: number | null) => (x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: 6 }));

/**
 * Import holdings from a brokerage positions file. The file is read in this browser
 * tab; only the latest prices and exchange rates it needs are looked up, through the
 * same price service as any ticker. Nothing changes until the user presses the button.
 */
export function ImportDialog({ file, onCancel, onApply }: { file: File | null; onCancel: () => void; onApply: (holdings: Holding[], message: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const [parsed, setParsed] = useState<ParsedPositions | null>(null);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [prices, setPrices] = useState<Record<string, Lookup>>({});
  const [rates, setRates] = useState<Record<string, number | 'loading' | 'error'>>({});
  const [hidden, setHidden] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (file && !d.open) {
      opener.current = document.activeElement;
      setParsed(null);
      setRows([]);
      setHidden(0);
      setError('');
      d.showModal();
      if (file.size > MAX_POSITIONS_BYTES) {
        setError(`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. Positions files are a few kilobytes, so this is probably not one. Riskope reads files up to 5 MB here.`);
        return;
      }
      file
        .text()
        .then((text) => {
          const p = parsePositions(text);
          setParsed(p);
          // Keep the preview fast and the price lookups bounded: show the largest PREVIEW_ROWS rows,
          // ranked by the size the file gives (rows with no size keep their file order, after the rest).
          let list = p.positions;
          if (list.length > PREVIEW_ROWS) {
            list = list
              .map((pos, i) => ({ pos, i, size: roughSize(pos) }))
              .sort((a, b) => (b.size ?? -Infinity) - (a.size ?? -Infinity) || a.i - b.i)
              .slice(0, PREVIEW_ROWS)
              .map((x) => x.pos);
          }
          setHidden(p.positions.length - list.length);
          setRows(list.map((pos) => ({ pos, symbol: pos.symbol, include: true })));
        })
        .catch((e: Error) => setError(e.message));
    } else if (!file && d.open) d.close();
  }, [file]);

  // Latest closes for rows that only give a quantity (Robinhood reports, plain share lists).
  const wanted = rows.filter((r) => r.include && TICKER_RE.test(r.symbol) && needsPrice(r.pos)).map((r) => r.symbol);
  const wantedKey = wanted.join(',');
  useEffect(() => {
    for (const sym of wantedKey ? wantedKey.split(',') : []) {
      if (prices[sym]) continue;
      setPrices((p) => ({ ...p, [sym]: 'loading' }));
      loadSeries(sym)
        .then((s) => setPrices((p) => ({ ...p, [sym]: { price: s.c[s.c.length - 1], currency: s.currency ?? 'USD' } })))
        .catch(() => setPrices((p) => ({ ...p, [sym]: 'error' })));
    }
  }, [wantedKey, prices]);

  // Exchange rates for every currency the rows are valued in.
  const currencies = [
    ...new Set(
      rows
        .filter((r) => r.include)
        .map((r) => {
          const looked = prices[r.symbol];
          return needsPrice(r.pos) && typeof looked === 'object' ? looked.currency : r.pos.currency;
        })
        .map((c) => majorCurrency(c).code)
        .filter((c) => c !== 'USD'),
    ),
  ];
  const currencyKey = currencies.join(',');
  useEffect(() => {
    for (const code of currencyKey ? currencyKey.split(',') : []) {
      if (rates[code] !== undefined) continue;
      setRates((r) => ({ ...r, [code]: 'loading' }));
      loadFx(code)
        .then((s) => setRates((r) => ({ ...r, [code]: s.c[s.c.length - 1] })))
        .catch(() => setRates((r) => ({ ...r, [code]: 'error' })));
    }
  }, [currencyKey, rates]);

  const weighted = useMemo(() => {
    const included = rows.filter((r) => r.include);
    const usdRates = Object.fromEntries(Object.entries(rates).flatMap(([k, v]) => (typeof v === 'number' ? [[k, { symbol: k, name: k, d: [0], c: [v] }]] : [])));
    const w = computeWeights(
      included.map((r) => ({ ...r.pos, symbol: r.symbol.trim().toUpperCase() })),
      {
        lastPrice: (s) => {
          const p = prices[s];
          return typeof p === 'object' ? p : undefined;
        },
        usdPer: (c) => latestUsdPer(c, usdRates),
      },
    );
    return new Map(included.map((r, i) => [r, w[i]]));
  }, [rows, prices, rates]);

  const waiting = Object.values(prices).includes('loading') || Object.values(rates).includes('loading');
  const usable = [...weighted.entries()].filter(([r, w]) => w.pct > 0 && TICKER_RE.test(r.symbol.trim().toUpperCase())).sort((a, b) => b[1].pct - a[1].pct);
  const kept = usable.slice(0, MAX_HOLDINGS);
  const keptTotal = kept.reduce((s, [, w]) => s + w.pct, 0);
  const badTicker = rows.some((r) => r.include && !TICKER_RE.test(r.symbol.trim().toUpperCase()));
  const skippedValue = parsed?.skipped.filter((s) => s.reason === 'cash' && s.value != null) ?? [];

  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (!kept.length || waiting) return;
    // Merge rows that now share a ticker after an edit, then round to two decimals.
    const merged = new Map<string, number>();
    for (const [r, w] of kept) {
      const sym = r.symbol.trim().toUpperCase();
      merged.set(sym, (merged.get(sym) ?? 0) + (w.pct / keptTotal) * 100);
    }
    const holdings = [...merged].map(([symbol, weight]) => ({ symbol, weight: +weight.toFixed(2) }));
    const fmt = parsed ? FORMAT_LABELS[parsed.format] : 'a file';
    onApply(holdings, `Imported ${holdings.length} ${holdings.length === 1 ? 'holding' : 'holdings'} from ${fmt}.`);
  };

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <dialog
      ref={ref}
      className="sheet sheet-wide"
      aria-labelledby="import-title"
      onClose={() => {
        if (file) onCancel();
        (opener.current as HTMLElement | null)?.focus?.();
      }}
    >
      <form onSubmit={apply} className="flex max-h-[calc(100vh-4rem)] flex-col" noValidate>
        <div className="flex items-start justify-between gap-4 border-b border-line p-5 pb-4">
          <div className="min-w-0">
            <h2 id="import-title" className="text-lg font-semibold">
              Import holdings
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              {parsed ? (
                <>
                  Read <span className="num text-ink">{file?.name}</span> as {FORMAT_LABELS[parsed.format]}. Check the tickers and weights
                  below. Importing replaces your current holdings, and you can undo it.
                </>
              ) : error ? (
                <>
                  <span className="num text-ink">{file?.name}</span> could not be used.
                </>
              ) : (
                'Reading the file…'
              )}
            </p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Cancel the import" className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {error && (
            <div role="alert">
              <Notice tone="error" title="Nothing was imported">
                <p>{error}</p>
                <p className="mt-2">
                  Riskope reads positions downloads from Fidelity, Schwab, Vanguard and Interactive Brokers, Robinhood activity reports, and any CSV with a Symbol or Ticker column
                  plus a Quantity, Value or Weight column.
                </p>
              </Notice>
            </div>
          )}

          {parsed && (
            <>
              {parsed.notes.length > 0 && (
                <div className="mb-4">
                  <Notice tone="info">
                    {parsed.notes.map((n) => (
                      <p key={n} className="[&+p]:mt-1.5">
                        {n}
                      </p>
                    ))}
                  </Notice>
                </div>
              )}

              <ScrollX label="Positions found in the file">
                <table className="w-full min-w-[36rem] text-sm">
                  <caption className="sr-only">Positions found in the file. Untick a row to leave it out, or edit its ticker.</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-2">
                      <th scope="col" className="w-10 py-2 pr-2 font-medium">
                        Use
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Ticker
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Name
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        Shares
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        Value
                      </th>
                      <th scope="col" className="py-2 text-right font-medium">
                        Weight
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const w = weighted.get(r);
                      const look = prices[r.symbol.trim().toUpperCase()];
                      const sym = r.symbol.trim().toUpperCase();
                      const bad = r.include && !TICKER_RE.test(sym);
                      const shownValue =
                        r.pos.value != null
                          ? amount(r.pos.value, r.pos.currency)
                          : r.pos.price != null && r.pos.quantity != null
                            ? amount(r.pos.price * r.pos.quantity, r.pos.currency)
                            : typeof look === 'object' && r.pos.quantity != null
                              ? amount(look.price * r.pos.quantity, look.currency)
                              : r.pos.weight != null
                                ? '—'
                                : look === 'loading'
                                  ? 'Looking up…'
                                  : '—';
                      const problem = r.include ? (bad ? 'Use 1 to 15 letters, digits, dots or dashes.' : w?.problem) : undefined;
                      return (
                        <tr key={i} className={`border-b border-line align-top ${r.include ? '' : 'text-ink-3'}`}>
                          <td className="py-1.5 pr-2">
                            <input
                              type="checkbox"
                              className="mt-1.5 h-4 w-4 accent-[var(--accent)]"
                              checked={r.include}
                              aria-label={`Include ${r.symbol || r.pos.raw}`}
                              onChange={(e) => update(i, { include: e.target.checked })}
                            />
                          </td>
                          <td className="py-1.5 pr-3">
                            <input
                              className="num h-8 w-28 rounded-md border border-field bg-surface px-2 text-sm text-ink hover:border-line-strong focus:border-accent aria-[invalid=true]:border-bad"
                              value={r.symbol}
                              aria-label={`Ticker for ${r.pos.description || r.pos.raw}`}
                              aria-invalid={bad ? true : undefined}
                              spellCheck={false}
                              autoCapitalize="characters"
                              onChange={(e) => update(i, { symbol: e.target.value.toUpperCase() })}
                            />
                            {problem && (
                              <p className="mt-1 flex max-w-[14rem] items-start gap-1 text-xs text-bad">
                                <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
                                {problem}
                              </p>
                            )}
                          </td>
                          <td className="py-1.5 pr-3 text-ink-2">
                            <span className="line-clamp-2">{r.pos.description || '—'}</span>
                            {r.pos.note && <span className="mt-0.5 block text-xs text-ink-3">{r.pos.note}</span>}
                          </td>
                          <td className="num py-1.5 pr-3 text-right">{qty(r.pos.quantity)}</td>
                          <td className="num py-1.5 pr-3 text-right">{shownValue}</td>
                          <td className="num py-1.5 text-right">{r.include && w && w.pct > 0 ? `${w.pct.toFixed(1)}%` : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ScrollX>

              {hidden > 0 && (
                <p className="mt-3 text-xs text-warn">
                  The file lists {(rows.length + hidden).toLocaleString('en-US')} positions. The table shows the {rows.length} largest by the amount the file gives, and the other{' '}
                  {hidden.toLocaleString('en-US')} are left out.
                </p>
              )}
              {waiting && (
                <p role="status" className="mt-3 flex items-center gap-1.5 text-xs text-ink-2">
                  <Loader2 size={13} className="animate-spin motion-reduce:animate-none" aria-hidden /> Looking up the latest prices and exchange rates for the weights…
                </p>
              )}
              {usable.length > MAX_HOLDINGS && (
                <p className="mt-3 text-xs text-warn">
                  The file has {usable.length} positions. Riskope analyses at most {MAX_HOLDINGS} at once, so the {MAX_HOLDINGS} largest are imported and their weights scaled to
                  100%.
                </p>
              )}
              {currencies.length > 0 && !waiting && (
                <p className="mt-3 text-xs text-ink-2">
                  Positions in {currencies.join(', ')} are compared with the others at the latest exchange rate. Choose the currency the results use under Base currency in the
                  backtest settings.
                </p>
              )}

              {parsed.skipped.length > 0 && (
                <details className="group mt-4 rounded-md border border-line">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                    <span>
                      {parsed.skipped.length.toLocaleString('en-US')} {parsed.skipped.length === 1 ? 'row was' : 'rows were'} left out
                      {skippedValue.length > 0 && ', including cash, which Riskope does not model as an asset'}
                    </span>
                    <span className="text-xs text-ink-3 group-open:hidden">Show</span>
                    <span className="hidden text-xs text-ink-3 group-open:inline">Hide</span>
                  </summary>
                  <ul className="divide-y divide-line border-t border-line">
                    {parsed.skipped.slice(0, SKIPPED_SHOWN).map((s, i) => (
                      <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5 text-sm">
                        <span className="num text-ink">{s.label}</span>
                        <span className="text-xs text-ink-2">
                          {SKIP_TEXT[s.reason]}
                          {s.value != null && <span className="num"> · {amount(s.value, s.currency)}</span>}
                        </span>
                      </li>
                    ))}
                    {parsed.skipped.length > SKIPPED_SHOWN && (
                      <li className="px-3 py-1.5 text-xs text-ink-2">and {(parsed.skipped.length - SKIPPED_SHOWN).toLocaleString('en-US')} more rows</li>
                    )}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line p-4">
          <p className="mr-auto text-xs text-ink-3">The file is read in this browser tab and is not uploaded anywhere.</p>
          <Button variant="ghost" onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          {parsed && (
            <Button type="submit" variant="primary" disabled={!kept.length || waiting || badTicker}>
              {waiting ? 'Looking up prices…' : `Import ${Math.min(usable.length, MAX_HOLDINGS)} ${Math.min(usable.length, MAX_HOLDINGS) === 1 ? 'holding' : 'holdings'}`}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}
