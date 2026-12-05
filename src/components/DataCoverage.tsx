import { useState } from 'react';
import { dayToISO } from '../core/series';
import { longDay } from '../lib/format';
import type { Coverage } from '../core/coverage';
import { Button, Card, Notice, ScrollX } from './ui';

const SOURCE_TEXT = { bundled: 'Bundled snapshot', live: 'Yahoo Finance, live', upload: 'Your file' } as const;

/**
 * The problems that change what the results mean (a ticker that stopped trading, a
 * late starter that cuts years off, gaps, a very short history), shown above every
 * results view until dismissed. Smaller facts live in the Data coverage card.
 */
export function DataWarnings({ coverage, held, onRemove }: { coverage: Coverage; held: string[]; onRemove: (symbols: string[]) => void }) {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const warns = coverage.issues.filter((i) => i.level === 'warn' && !dismissed.includes(i.title));
  if (!warns.length) return null;
  return (
    <div className="mb-6 space-y-2">
      {warns.map((w) => {
        const removable = w.symbols.filter((s) => held.includes(s));
        return (
          <Notice key={w.title} tone="warn" title={w.title} onDismiss={() => setDismissed((d) => [...d, w.title])} dismissLabel={`Dismiss the note: ${w.title}`}>
            <p>{w.text}</p>
            {removable.length > 0 && (
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => onRemove(removable)}>
                  Remove {removable.join(', ')}
                </Button>
              </div>
            )}
          </Notice>
        );
      })}
    </div>
  );
}

/** Per-holding coverage: where the prices came from, their span, and what was left out. */
export function DataCoverageCard({ coverage, base }: { coverage: Coverage; base: string }) {
  const info = coverage.issues.filter((i) => i.level === 'info');
  return (
    <Card
      title="Data coverage"
      subtitle={`The results use ${coverage.sharedDays.toLocaleString('en-US')} days from ${longDay(coverage.from)} to ${longDay(coverage.to)}, the days on which every holding and the benchmark have a price. Nothing is filled in or smoothed.`}
    >
      {info.length > 0 && (
        <ul className="mb-6 max-w-[46rem] space-y-2 text-xs">
          {info.map((i) => (
            <li key={i.title}>
              <span className="font-medium text-ink">{i.title}.</span> <span className="text-ink-2">{i.text}</span>
            </li>
          ))}
        </ul>
      )}
      <ScrollX label="Price data for each holding">
        <table className="w-full min-w-[40rem] whitespace-nowrap text-xs">
          <caption className="sr-only">Price data for each holding and the benchmark</caption>
          <thead>
            <tr className="border-b border-rule text-left text-ink-3">
              <th scope="col" className="py-2.5 pr-3 font-normal">
                Ticker
              </th>
              <th scope="col" className="py-2.5 pr-3 font-normal">
                Source
              </th>
              <th scope="col" className="py-2.5 pr-3 font-normal">
                Currency
              </th>
              <th scope="col" className="py-2.5 pr-3 font-normal">
                First price
              </th>
              <th scope="col" className="py-2.5 pr-3 font-normal">
                Last price
              </th>
              <th scope="col" className="py-2.5 pr-3 text-right font-normal">
                Days without a price
              </th>
              <th scope="col" className="py-2.5 text-right font-normal">
                Gaps over 10 days
              </th>
            </tr>
          </thead>
          <tbody>
            {coverage.assets.map((a) => (
              <tr key={a.symbol} className="border-b border-rule last:border-0">
                <th scope="row" className="num py-2.5 pr-3 text-left font-medium text-ink">
                  {a.symbol}
                </th>
                <td className="py-2.5 pr-3 text-ink-2">{SOURCE_TEXT[a.source]}</td>
                <td className="num py-2.5 pr-3 text-ink-2">{a.convertedTo ? `${a.currency} to ${base}` : a.currency}</td>
                <td className="num py-2.5 pr-3">{dayToISO(a.first)}</td>
                <td className={`num py-2.5 pr-3 ${a.stopped ? 'font-medium text-warn' : ''}`}>
                  {dayToISO(a.last)}
                  {a.stopped && <span className="sr-only"> (stopped early)</span>}
                </td>
                <td className="num py-2.5 pr-3 text-right">{a.missing.toLocaleString('en-US')}</td>
                <td className={`num py-2.5 text-right ${a.gaps.length ? 'font-medium text-warn' : ''}`}>{a.gaps.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
    </Card>
  );
}
