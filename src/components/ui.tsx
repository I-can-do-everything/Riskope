import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type React from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, CircleAlert, Info, TableProperties, X } from 'lucide-react';

/* ------------------------------------------------------------------ layout */

/**
 * A titled region. No box: a hairline above, a 15px semibold title, an optional
 * one-sentence subtitle and controls on the right. `flush` drops the rule for the
 * first region of a view.
 */
export function Card({
  title,
  subtitle,
  right,
  children,
  className = '',
  level = 3,
  id,
  flush = false,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  level?: 2 | 3;
  id?: string;
  flush?: boolean;
}) {
  const autoId = useId();
  const headingId = id ?? `card-${autoId}`;
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <section aria-labelledby={title ? headingId : undefined} className={`min-w-0 ${flush ? '' : 'rule-t2 pt-6'} ${className}`}>
      {(title || right) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            {title && (
              <H id={headingId} className="text-base font-semibold text-ink">
                {title}
              </H>
            )}
            {subtitle && <p className="mt-1 max-w-[46rem] text-xs text-ink-2">{subtitle}</p>}
          </div>
          {right && <div className="flex flex-wrap items-center gap-4">{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ figures */

/** How many grid items `children` renders, looking through fragments. */
function countItems(children: ReactNode): number {
  return Children.toArray(children).reduce<number>(
    (n, c) => n + (isValidElement(c) && c.type === Fragment ? countItems((c.props as { children?: ReactNode }).children) : 1),
    0,
  );
}

/**
 * A row of headline figures divided by hairlines, as on the Overview. Children are
 * <Kpi> cells; the row wraps to two columns on narrow screens.
 */
/**
 * A row of headline figures between two rules. All of them sit on one row only from 1280px,
 * where the results column is wide enough for a 36px figure in each; below that an even count
 * goes two to a row and an odd count three, so a figure never has to break.
 */
export function FigureRow({ children, className = '', cols = 'xl:grid-cols-5' }: { children: ReactNode; className?: string; cols?: string }) {
  const even = countItems(children) % 2 === 0;
  const mid = even
    ? 'sm:grid-cols-2 sm:max-xl:[&>*:nth-child(2n+1)]:pl-0 sm:max-xl:[&>*:nth-child(2n+1)]:shadow-none'
    : 'sm:grid-cols-3 sm:max-xl:[&>*:nth-child(3n+1)]:pl-0 sm:max-xl:[&>*:nth-child(3n+1)]:shadow-none';
  return (
    <dl
      className={`grid grid-cols-2 gap-y-6 py-6 rule-tb ${mid} ${cols} [&>*]:px-6 [&>*]:shadow-[inset_1px_0_0_var(--rule)] max-sm:[&>*:nth-child(2n+1)]:pl-0 max-sm:[&>*:nth-child(2n+1)]:shadow-none xl:[&>*:first-child]:pl-0 xl:[&>*:first-child]:shadow-none ${className}`}
    >
      {children}
    </dl>
  );
}

/**
 * One headline figure: a 13px label, the value in Newsreader at 36px, and a plain
 * comparison in mono ("SPY 10.8%"). Direction is never colour-coded.
 */
export function Kpi({
  label,
  value,
  sub,
  compare,
  hint,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** The benchmark's figure, written as "SPY 10.8%". */
  compare?: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-xs leading-4 text-ink-2">
        <span>{label}</span>
        {hint && <Hint text={hint} label={label} />}
      </dt>
      <dd className="fig mt-2 text-fig text-ink">{value}</dd>
      {compare && <dd className="num mt-2 text-xs leading-4 text-ink-3">{compare}</dd>}
      {sub && <dd className="mt-2 text-xs leading-4 text-ink-3">{sub}</dd>}
    </div>
  );
}

/**
 * Small "i" button that explains a term.
 *
 * Tap or click pins it open and a second tap closes it; a mouse hover or keyboard focus
 * shows it while the pointer or focus is there. The three never fight: a click after a
 * hover pins rather than closes. It closes on Escape, on a tap elsewhere and when focus
 * leaves, and it follows the button when the page scrolls instead of vanishing.
 */
export function Hint({ text, label }: { text: string; label?: string }) {
  // 'hover' and 'focus' are transient, 'pinned' stays until dismissed
  const [mode, setMode] = useState<null | 'hover' | 'focus' | 'pinned'>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointerDown = useRef(false);
  const id = useId();
  const open = mode !== null;

  const place = useCallback(() => {
    const el = btn.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) {
      setMode(null);
      return;
    }
    const width = Math.min(256, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    const below = r.bottom + 6;
    const h = tip.current?.offsetHeight ?? 0;
    // flip above the button when there is no room below
    const top = h && below + h > window.innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : below;
    setPos({ left, top, width });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMode(null);
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !tip.current?.contains(t)) setMode(null);
    };
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, place]);

  useEffect(() => () => clearTimeout(leaveTimer.current), []);

  const hoverIn = (e: PointerEvent | React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(leaveTimer.current);
    setMode((m) => m ?? 'hover');
  };
  const hoverOut = (e: PointerEvent | React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(leaveTimer.current);
    // a short grace period lets the pointer move onto the tooltip to read or select it
    leaveTimer.current = setTimeout(() => setMode((m) => (m === 'hover' ? null : m)), 150);
  };

  return (
    <span className="inline-flex">
      <button
        ref={btn}
        type="button"
        aria-label={label ? `What is ${label}?` : 'More information'}
        aria-describedby={id}
        aria-expanded={open}
        className="-m-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-3 transition-colors hover:text-ink"
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        onPointerDown={() => {
          pointerDown.current = true;
        }}
        onFocus={() => {
          // focus that comes from a click or tap is handled by onClick
          if (!pointerDown.current) setMode((m) => m ?? 'focus');
          pointerDown.current = false;
        }}
        onBlur={(e) => {
          if (!tip.current?.contains(e.relatedTarget as Node)) setMode((m) => (m === 'hover' ? m : null));
        }}
        onClick={() => setMode((m) => (m === 'pinned' ? null : 'pinned'))}
      >
        <Info size={14} strokeWidth={1.5} aria-hidden />
      </button>
      <span
        ref={tip}
        role="tooltip"
        id={id}
        hidden={!open}
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        style={pos ? { left: pos.left, top: pos.top, width: pos.width } : undefined}
        className="fixed z-50 rounded-md bg-paper-3 px-3 py-2 text-xs font-normal normal-case tracking-normal text-ink-2 shadow-[var(--shadow-pop)]"
      >
        {text}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ navigation */

/** WAI-ARIA tabs with arrow-key navigation (automatic activation). */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
  idPrefix,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { key: T; label: ReactNode }[];
  label: string;
  idPrefix: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: KeyboardEvent) => {
    const i = items.findIndex((x) => x.key === value);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next].key);
    refs.current[items[next].key]?.focus();
  };
  // On a narrow screen the row scrolls; fade whichever edge has more tabs behind it so that is visible.
  const list = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const check = () => setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', check);
      ro.disconnect();
    };
  }, []);
  // Keep the selected tab visible inside the row without scrolling the page itself.
  useEffect(() => {
    const el = list.current;
    const btn = refs.current[value];
    if (!el || !btn) return;
    const l = btn.offsetLeft;
    const r = l + btn.offsetWidth;
    if (l < el.scrollLeft) el.scrollLeft = Math.max(0, l - 24);
    else if (r > el.scrollLeft + el.clientWidth) el.scrollLeft = r - el.clientWidth + 24;
  }, [value]);
  const fade = edges.left && edges.right ? 'tabs-fade-both' : edges.right ? 'tabs-fade-right' : edges.left ? 'tabs-fade-left' : '';
  return (
    <div ref={list} role="tablist" aria-label={label} onKeyDown={onKey} className={`relative flex h-full gap-6 overflow-x-auto [scrollbar-width:none] xl:gap-8 ${fade}`}>
      {items.map((it) => {
        const sel = value === it.key;
        return (
          <button
            key={it.key}
            ref={(el) => {
              refs.current[it.key] = el;
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${it.key}`}
            aria-selected={sel}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={sel ? 0 : -1}
            onClick={() => onChange(it.key)}
            className={`relative h-full min-h-11 shrink-0 whitespace-nowrap text-base font-medium transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:transition-colors focus-visible:outline-offset-[-2px] ${
              sel ? 'text-ink after:bg-brand' : 'text-ink-2 after:bg-transparent hover:text-ink hover:after:bg-rule-2'
            }`}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** A small set of mutually exclusive options shown as one control (radio group). */
export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  label,
  size = 'sm',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  label: string;
  size?: 'sm' | 'md';
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5">
      {options.map((o) => {
        const sel = o.value === value;
        return (
          <label
            key={String(o.value)}
            title={o.title}
            className={`relative inline-flex min-w-8 cursor-pointer select-none items-center justify-center gap-1 rounded-md px-2 text-xs transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus ${
              size === 'sm' ? 'h-8' : 'h-9'
            } ${sel ? 'bg-paper-2 font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}
          >
            <input type="radio" name={name} className="sr-only" checked={sel} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ forms */

export function Field({ label, children, hint, id, help }: { label: string; children: (id: string) => ReactNode; hint?: string; id?: string; help?: ReactNode }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center gap-1">
        <label htmlFor={fid} className="label">
          {label}
        </label>
        {hint && <Hint text={hint} label={label} />}
      </div>
      {children(fid)}
      {help && <p className="mt-1 text-xs text-ink-3">{help}</p>}
    </div>
  );
}

/**
 * Number input that lets you clear and retype freely: the text is local, and the
 * parent only receives finite numbers (clamped to min/max) as you type.
 */
export function NumInput({
  value,
  onChange,
  min,
  max,
  step,
  className = inputCls,
  format,
  ...rest
}: {
  value: number;
  onChange: (v: number) => void;
  /** How the value reads when the field is not being edited, such as "$10,000". */
  format?: (v: number) => string;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  id?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  // Set between a click's mousedown and mouseup when that click is what focused the field.
  const clickFocus = useRef(false);
  useEffect(() => {
    if (!focused && +text !== value) setText(String(value));
  }, [value, focused, text]);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <input
      type={format ? 'text' : 'number'}
      inputMode="decimal"
      className={className}
      value={format && !focused ? format(value) : text}
      min={min}
      max={max}
      step={step}
      onMouseDown={(e) => {
        clickFocus.current = document.activeElement !== e.currentTarget;
      }}
      onMouseUp={(e) => {
        // Keep the whole value selected after the click that focused the field; later clicks place the caret as usual.
        if (clickFocus.current) e.preventDefault();
        clickFocus.current = false;
      }}
      onFocus={(e) => {
        setFocused(true);
        // A formatted field swaps "$10,000" for "10000" on focus, which drops the browser's own
        // select-all. Select the plain number once it has rendered, so typing replaces it.
        const el = e.currentTarget;
        requestAnimationFrame(() => {
          if (document.activeElement === el) el.select();
        });
      }}
      onBlur={() => {
        setFocused(false);
        clickFocus.current = false;
        const n = parseFloat(format ? text.replace(/\u2212/g, '-').replace(/[^0-9.\-]/g, '') : text);
        const v = Number.isFinite(n) ? clamp(n) : value;
        setText(String(v));
        if (v !== value) onChange(v);
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseFloat(format ? e.target.value.replace(/\u2212/g, '-').replace(/[^0-9.\-]/g, '') : e.target.value);
        if (Number.isFinite(n)) onChange(clamp(n));
      }}
      {...rest}
    />
  );
}

export const inputCls =
  'h-10 w-full min-w-0 rounded-md border border-field bg-paper-3 px-3 text-base text-ink placeholder:text-ink-3 transition-colors hover:border-rule-2 focus:border-brand focus-visible:outline-2 focus-visible:outline-offset-1 aria-[invalid=true]:border-bad';

/** A native select styled like the text fields, with its own chevron instead of the browser's. */
export function Select({ className = '', children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <span className="relative block min-w-0">
      <select {...rest} className={`${inputCls} cursor-pointer appearance-none pr-9 ${className}`}>
        {children}
      </select>
      <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3" />
    </span>
  );
}

export const smallSelectCls =
  'h-8 rounded-md border border-field bg-paper-3 px-2 text-xs text-ink transition-colors hover:border-rule-2 focus-visible:outline-2 focus-visible:outline-offset-1';

export function Button({
  children,
  onClick,
  variant = 'secondary',
  size = 'md',
  className = '',
  title,
  disabled,
  type = 'button',
  ...rest
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md';
  className?: string;
  title?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  'aria-label'?: string;
  'aria-describedby'?: string;
}) {
  const v =
    variant === 'primary'
      ? 'bg-brand text-on-brand hover:bg-brand-hover'
      : variant === 'secondary'
        ? 'text-ink shadow-[inset_0_0_0_1px_var(--rule-2)] hover:bg-paper-2'
        : 'text-ink-2 hover:bg-paper-2 hover:text-ink';
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        size === 'sm' ? 'h-8 px-3 text-xs' : 'h-10 px-4 text-base'
      } ${v} ${className}`}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ charts */

/**
 * X-axis tick for time axes: the first label starts at the left edge of the plot and the
 * last one ends at the right edge, so they never run into the y-axis labels or get clipped.
 */
export function edgeTick(format: (v: number) => string) {
  return function EdgeTick(props: any) {
    const { x, y, payload, index, visibleTicksCount } = props;
    const anchor = index === 0 ? 'start' : index === visibleTicksCount - 1 ? 'end' : 'middle';
    return (
      <text x={x} y={y} dy="0.71em" textAnchor={anchor} className="recharts-text recharts-cartesian-axis-tick-value">
        {format(payload.value)}
      </text>
    );
  };
}

/**
 * Year ticks on 1 January, at a round step (1, 2, 4, 5 or 10 years) chosen so that
 * about `max` labels fit. Evenly spaced labels read better than whatever Recharts picks.
 */
export function yearTicks(first: number, last: number, max = 6): number[] {
  const y0 = new Date(first * 86400000).getUTCFullYear() + 1;
  const y1 = new Date(last * 86400000).getUTCFullYear();
  const span = Math.max(1, y1 - y0 + 1);
  const step = [1, 2, 4, 5, 10, 20].find((k) => Math.ceil(span / k) <= max) ?? 20;
  const out: number[] = [];
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) out.push(Date.UTC(y, 0, 1) / 86400000);
  return out;
}

/** Round ticks from 0 up to just above `max`, about `count` of them (1, 2, 2.5 or 5 times a power of ten). */
export function niceTicks(max: number, count = 5): number[] {
  if (!(max > 0)) return [0];
  const raw = max / (count - 1);
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((k) => k * p >= raw) ?? 10) * p;
  const out: number[] = [];
  for (let v = 0; v < max + step - 1e-9; v += step) out.push(v);
  return out;
}

/** Shared tooltip shell for Recharts `content`. */
export function TooltipBox({ title, rows, note }: { title: ReactNode; rows: { color?: string; label: string; value: string }[]; note?: string }) {
  return (
    <div className="min-w-44 rounded-md bg-paper-3 px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      <div className="mb-1 flex items-baseline justify-between gap-4">
        <span className="num font-medium text-ink">{title}</span>
        {note && <span className="text-ink-3">{note}</span>}
      </div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 leading-5">
          <span className="flex items-center gap-2 text-ink-2">
            {r.color && <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="num whitespace-pre text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string; dashed?: boolean; kind?: 'line' | 'box'; edge?: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink-2" aria-label="Legend">
      {items.map((it) => (
        <li
          key={it.label}
          className={`key ${it.kind === 'box' ? 'key-box' : ''} ${it.dashed ? 'key-dash' : ''} ${it.edge ? 'key-edge' : ''}`}
          style={{ '--c': it.color, '--e': it.edge } as React.CSSProperties}
        >
          {it.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Chart wrapper: a sentence that states what the chart shows (also the text
 * alternative), plus an optional table with the underlying numbers.
 */
export function ChartFigure({
  summary,
  children,
  table,
  heightClass = 'h-72',
}: {
  summary: ReactNode;
  children: ReactNode;
  table?: { caption: string; columns: string[]; rows: (string | number)[][] };
  heightClass?: string;
}) {
  return (
    <figure className="min-w-0">
      {/* The drawing is decorative for assistive tech: the caption states what it shows and
          the table carries the numbers, so screen readers skip the SVG and its axis ticks. */}
      <div className={`${heightClass} min-w-0`} aria-hidden>
        {children}
      </div>
      <figcaption className="mt-4 max-w-[46rem] text-xs text-ink-2">{summary}</figcaption>
      {table && <DataTable {...table} />}
    </figure>
  );
}

export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group mt-2">
      <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-2 rounded-md text-xs text-ink-3 transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
        <TableProperties size={14} strokeWidth={1.5} aria-hidden />
        <span className="group-open:hidden">Show the numbers as a table</span>
        <span className="hidden group-open:inline">Hide the table</span>
      </summary>
      <div className="relative mt-2 max-h-80 overflow-auto bg-paper-2" tabIndex={0} role="region" aria-label={`${caption} (scrollable)`}>
        <table className="w-full text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-paper-2 shadow-[inset_0_-1px_0_var(--rule-2)]">
            <tr>
              {columns.map((c, i) => (
                <th key={c} scope="col" className={`px-4 py-2 font-normal text-ink-3 ${i ? 'text-right' : 'text-left'}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-rule">
                {r.map((v, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className="num px-4 py-1.5 text-left font-normal text-ink">
                      {v}
                    </th>
                  ) : (
                    <td key={j} className="num px-4 py-1.5 text-right text-ink">
                      {v}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * Horizontal scroll container for wide tables. When the content actually overflows
 * it becomes a focusable, labelled region so keyboard users can scroll it too.
 */
export function ScrollX({ children, label, className = '' }: { children: ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setOver(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`relative overflow-x-auto ${className}`}
      tabIndex={over ? 0 : undefined}
      role={over ? 'region' : undefined}
      aria-label={over ? `${label} (scrolls sideways)` : undefined}
    >
      {children}
    </div>
  );
}

/** A collapsed explanation: one quiet summary line that opens to the reasoning underneath. */
export function More({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <details className={`group max-w-[46rem] text-xs text-ink-2 ${className}`}>
      <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-md font-medium hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight size={15} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {label}
      </summary>
      <div className="mt-1 pl-5">{children}</div>
    </details>
  );
}

/* ------------------------------------------------------------------ states */

export function Notice({
  tone = 'info',
  children,
  title,
  onDismiss,
  dismissLabel = 'Dismiss',
}: {
  tone?: 'info' | 'warn' | 'error';
  children: ReactNode;
  title?: string;
  onDismiss?: () => void;
  dismissLabel?: string;
}) {
  // A tonal strip with no border or coloured bar: the status icon and the title carry the meaning.
  const Icon = tone === 'error' ? CircleAlert : tone === 'warn' ? AlertTriangle : Info;
  const ic = tone === 'error' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink-3';
  return (
    <div className="flex items-start gap-3 rounded-md bg-paper-2 py-3 pl-4 pr-3 text-xs text-ink">
      <Icon size={16} strokeWidth={1.75} aria-hidden className={`mt-0.5 shrink-0 ${ic}`} />
      <div className="min-w-0 flex-1">
        {title && <p className="text-base font-medium leading-6">{title}</p>}
        <div className="max-w-[46rem] text-ink-2">{children}</div>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="-my-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-paper hover:text-ink">
          <X size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/** Skeleton for a chart card, sized like the real thing so nothing jumps when it loads. */
export function CardSkeleton({ height = 'h-72' }: { height?: string }) {
  return (
    <div aria-hidden className="pt-6 rule-t2">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <Skeleton className={`mt-4 w-full ${height}`} />
    </div>
  );
}

/* ------------------------------------------------------------------ brand */

/** The mark: an oxblood tile with a drawdown line, a fall and a partial recovery. */
export function Logo({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden focusable="false">
      <rect width="24" height="24" rx="4" fill="var(--brand)" />
      <path d="M4 8h3.2l2.3 9.2 2.6-5.6 2.4 2.8L16.8 8H20" fill="none" stroke="var(--on-brand)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Wordmark: the mark and "Riskope" in Newsreader. */
export function Wordmark({ size = 'md' }: { size?: 'md' | 'lg' | 'xl' }) {
  const mark = size === 'xl' ? 'h-10 w-10' : size === 'lg' ? 'h-7 w-7' : 'h-6 w-6';
  const text = size === 'xl' ? 'text-[2.5rem] leading-10' : size === 'lg' ? 'text-2xl leading-6' : 'text-xl leading-6';
  return (
    <span className="inline-flex items-center gap-2.5">
      <Logo className={mark} />
      <span className={`font-serif font-semibold tracking-[-0.01em] ${text}`}>Riskope</span>
    </span>
  );
}
