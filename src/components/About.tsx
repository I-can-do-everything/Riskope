import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { AUTHOR, REPO_URL } from '../lib/site';
import { OPEN_EVIDENCE_EVENT } from './Reliability';

/** The method in one list, the same facts the landing page's colophon gives. */
const METHOD: [string, string][] = [
  ['Prices', 'Adjusted daily closes from Yahoo Finance, with dividends reinvested'],
  ['Returns', 'Time-weighted, annualized over 252 trading days'],
  ['Covariance', 'Ledoit-Wolf shrinkage by default, a recent-weighted estimate as an option'],
  ['Allocation', 'Hierarchical Risk Parity, risk parity, minimum variance and max Sharpe, long only'],
  ['Regimes', 'Gaussian Hidden Markov Model fitted with Baum-Welch'],
  ['Monte Carlo', 'Stationary block bootstrap, blocks of 21 days on average'],
  ['Currencies', 'Daily exchange rates, so every amount is in the currency you choose'],
];

/**
 * The Method dialog, opened from the header. Uses the native <dialog> in modal mode,
 * which makes the rest of the page inert; focus goes back to the opener on close.
 */
export function AboutDialog({ open, onClose, updated }: { open: boolean; onClose: () => void; updated?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="sheet sheet-wide"
      aria-labelledby="about-title"
      onClose={() => {
        onClose();
        (opener.current as HTMLElement | null)?.focus?.();
      }}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div className="p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <h2 id="about-title" className="serif text-fig text-ink">
            Method and data
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>
        <p className="mt-4 max-w-[40rem] text-base text-ink-2">
          Everything here is history. The optimizers are fitted and tested on the same years, the regime labels are drawn with the whole sample in view, and the Monte Carlo
          assumes the future draws from the same pool of days as the past. Riskope is an educational tool and not investment advice.
        </p>

        <dl className="mt-6 text-base rule-t2">
          {METHOD.map(([k, v]) => (
            <div key={k} className="grid gap-0 py-2.5 rule-b sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-6">
              <dt className="text-ink-3">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </div>
          ))}
          <div className="grid gap-0 py-2.5 rule-b sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-ink-3">Your data</dt>
            <dd className="text-ink">
              Calculated in this browser. Weights, amounts and imported files stay here, and only ticker symbols leave it, to fetch prices that are not bundled and the
              Live view’s quotes.
              {updated ? (
                <>
                  {' '}
                  The bundled prices were last refreshed on <span className="num">{updated}</span>.
                </>
              ) : null}
            </dd>
          </div>
        </dl>

        <p className="mt-6 text-base text-ink-2">
          How well each method held up on years it never saw is in the{' '}
          <button
            type="button"
            className="link font-medium"
            onClick={() => {
              ref.current?.close();
              window.dispatchEvent(new Event(OPEN_EVIDENCE_EVENT));
            }}
          >
            Reliability tab
          </button>
          , and the source is{' '}
          <a className="link font-medium" href={REPO_URL} target="_blank" rel="noreferrer">
            open on GitHub<span className="sr-only"> (opens in a new tab)</span>
          </a>{' '}
          under the MIT licence.
        </p>

        <p className="mt-6 pt-6 text-xs text-ink-3 rule-t">
          Designed and built by{' '}
          <a className="link text-ink-2" href={AUTHOR.site} target="_blank" rel="noreferrer">
            {AUTHOR.name}
          </a>
          <span aria-hidden> · </span>
          <a className="link text-ink-2" href={AUTHOR.github} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <span aria-hidden> · </span>
          <a className="link text-ink-2" href={AUTHOR.linkedin} target="_blank" rel="noreferrer">
            LinkedIn
          </a>
        </p>
      </div>
    </dialog>
  );
}
