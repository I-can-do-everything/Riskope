import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { AUTHOR, REPO_URL } from '../lib/site';

/**
 * About dialog. Uses the native <dialog> in modal mode, which makes the rest of the
 * page inert (focus stays inside); focus goes back to the opener on close.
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
      className="sheet"
      aria-labelledby="about-title"
      onClose={() => {
        onClose();
        (opener.current as HTMLElement | null)?.focus?.();
      }}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="about-title" className="text-lg font-semibold">
            About Riskope
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="-mr-1 -mt-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="mt-3 space-y-3 text-base text-ink-2">
          <p>
            Riskope backtests a mix of stocks and ETFs and measures its risk. Everything is calculated in your browser. The only things that ever leave it are ticker
            symbols: one that is not in the bundled list, an exchange rate that is not bundled, or the holdings shown in the Live tab, which are looked up through small
            server functions. Your weights, amounts and any brokerage file you import are never sent anywhere. Prices are adjusted daily closes from Yahoo Finance
            {updated ? `, with the bundled snapshot last refreshed on ${updated}` : ''}. Live prices in the Live tab are delayed for many exchanges, and the tab says by how much.
          </p>
          <p>
            It is an educational tool. The numbers describe what happened in the past and how sensitive a mix has been to it; they are not a forecast and not
            investment advice.
          </p>
          <p>
            Built by <span className="font-medium text-ink">{AUTHOR.name}</span>, software solutions developer: full-stack developer, AI/ML engineer and creative designer.
            Murtaza is on{' '}
            <a className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-accent" href={AUTHOR.github} target="_blank" rel="noreferrer">
              GitHub
            </a>
            ,{' '}
            <a className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-accent" href={AUTHOR.linkedin} target="_blank" rel="noreferrer">
              LinkedIn
            </a>{' '}
            and{' '}
            <a className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-accent" href={AUTHOR.site} target="_blank" rel="noreferrer">
              murtaza-qureshi.vercel.app
            </a>
            . The source code is{' '}
            <a className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-accent" href={REPO_URL} target="_blank" rel="noreferrer">
              open on GitHub
            </a>{' '}
            under the MIT licence.
          </p>
        </div>
      </div>
    </dialog>
  );
}
