import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { loadDirectory } from '../lib/data';
import { searchSymbols, type SearchIndex, type SymbolEntry } from '../core/search';
import { inputCls } from './ui';

/** The part of the text being typed: the last ticker after a space, comma or semicolon. */
const lastToken = (text: string) => text.split(/[\s,;]+/).pop() ?? '';

const currencyLabel = (c: string) => (c === 'GBp' ? 'GBP, in pence' : c);

/**
 * Ticker field with suggestions from the bundled symbol directory (an ARIA 1.2
 * combobox). Typing a ticker or part of a name lists matches; arrow keys move
 * through them, Enter or a click picks one, Escape closes the list. Free text still
 * works, so any Yahoo Finance ticker can be typed in full.
 */
export function TickerSearch({
  id,
  value,
  onChange,
  onPick,
  onBlur,
  bundled,
  placeholder,
  describedBy,
  invalid,
  className = inputCls,
  multi = false,
  label,
  alignRight = false,
  wrapClass = 'relative min-w-0 flex-1',
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  /** Called with the chosen ticker. */
  onPick: (symbol: string) => void;
  onBlur?: () => void;
  /** Tickers in the offline snapshot, marked in the list. */
  bundled: Set<string>;
  placeholder?: string;
  describedBy?: string;
  invalid?: boolean;
  className?: string;
  /** Several tickers may be typed; suggestions follow the last one. */
  multi?: boolean;
  /** Accessible name when no visible label points at the field. */
  label?: string;
  /** Open the suggestions toward the left, for a narrow field at the right edge. */
  alignRight?: boolean;
  wrapClass?: string;
}) {
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const statusId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const query = multi ? lastToken(value) : value.trim();
  const results = useMemo<SymbolEntry[]>(() => (index && query ? searchSymbols(index, query, 8) : []), [index, query]);
  const expanded = open && results.length > 0;

  const ensureIndex = () => {
    if (index || failed) return;
    loadDirectory()
      .then(setIndex)
      .catch(() => setFailed(true));
  };

  useEffect(() => setActive(-1), [query]);
  useEffect(() => {
    if (active < 0) return;
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (e: SymbolEntry) => {
    setOpen(false);
    setActive(-1);
    onPick(e.s);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      if (results.length) setActive((a) => (a + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      if (!expanded) return;
      e.preventDefault();
      setActive((a) => (a <= 0 ? results.length - 1 : a - 1));
    } else if (e.key === 'Enter' && expanded && active >= 0) {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className={wrapClass}>
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        aria-describedby={[describedBy, statusId].filter(Boolean).join(' ')}
        aria-invalid={invalid ? true : undefined}
        className={className}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={value}
        onFocus={ensureIndex}
        onChange={(e) => {
          ensureIndex();
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          onBlur?.();
        }}
      />
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label="Matching tickers"
        hidden={!expanded}
        className={`absolute ${alignRight ? "right-0 min-w-72" : "left-0"} top-full z-50 mt-1 max-h-80 w-full overflow-auto rounded-md bg-paper-3 py-1 shadow-[var(--shadow-pop)]`}
      >
        {results.map((r, i) => (
          <li
            key={r.s}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // keep focus in the field so the list does not close before the click lands
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(r)}
            onMouseMove={() => i !== active && setActive(i)}
            className={`cursor-pointer px-3 py-2 ${i === active ? "bg-paper-2" : ""}`}
          >
            <div className="flex items-baseline gap-2">
              <span className="num shrink-0 text-xs font-medium text-ink">{r.s}</span>
              <span className="min-w-0 truncate text-xs text-ink-2">{r.n}</span>
            </div>
            <div className="text-xs text-ink-3">
              {[r.k === 'ETF' ? 'Fund' : r.k, r.g && r.g !== 'Index' && r.g !== 'Crypto' && r.g !== 'Popular fund' ? r.g : '', r.c !== 'USD' ? currencyLabel(r.c) : '', bundled.has(r.s) ? 'Works offline' : '']
                .filter(Boolean)
                .join(' · ')}
            </div>
          </li>
        ))}
      </ul>
      <span id={statusId} className="sr-only" aria-live="polite">
        {open && query ? (failed ? 'Suggestions are not available. Type the full ticker.' : index ? `${results.length || 'No'} ${results.length === 1 ? 'suggestion' : 'suggestions'}.` : '') : ''}
      </span>
    </div>
  );
}
