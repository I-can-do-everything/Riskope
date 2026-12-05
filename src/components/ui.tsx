import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type React from 'react';
import { AlertTriangle, CircleAlert, Info, TableProperties, X } from 'lucide-react';

/* ------------------------------------------------------------------ layout */

export function Card({
  title,
  subtitle,
  right,
  children,
  className = '',
  level = 3,
  id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  level?: 2 | 3;
  id?: string;
}) {
  const autoId = useId();
  const headingId = id ?? `card-${autoId}`;
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <section aria-labelledby={title ? headingId : undefined} className={`min-w-0 rounded-lg border border-line bg-surface p-4 sm:p-5 ${className}`}>
      {(title || right) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {title && (
              <H id={headingId} className="text-md font-semibold text-ink">
                {title}
              </H>
            )}
            {subtitle && <p className="mt-0.5 max-w-prose text-sm text-ink-2">{subtitle}</p>}
          </div>
          {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ figures */

/**
 * Stat tile. When a comparison is given, the direction is stated in words and with an
 * arrow, not only by colour.
 */
export function Kpi({
  label,
  value,
  sub,
  compare,
  hint,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  compare?: { better: boolean; text: string };
  hint?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface px-4 py-3">
      <div className="flex items-center gap-1 text-sm text-ink-2">
        <span>{label}</span>
        {hint && <Hint text={hint} label={label} />}
      </div>
      <div className="num mt-1 text-xl font-medium text-ink">{value}</div>
      {compare && <div className={`mt-1 text-xs ${compare.better ? 'text-good' : 'text-bad'}`}>{compare.text}</div>}
      {sub && <div className="mt-1 text-xs text-ink-2">{sub}</div>}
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
        className="-m-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-3 hover:text-ink"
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
        <Info size={14} aria-hidden />
      </button>
      <span
        ref={tip}
        role="tooltip"
        id={id}
        hidden={!open}
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        style={pos ? { left: pos.left, top: pos.top, width: pos.width } : undefined}
        className="fixed z-50 rounded-md border border-line bg-surface p-2.5 text-xs font-normal text-ink shadow-[var(--shadow-pop)]"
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
    <div ref={list} role="tablist" aria-label={label} onKeyDown={onKey} className={`relative -mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] ${fade}`}>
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
            className={`relative h-10 shrink-0 whitespace-nowrap border-b-2 px-3 text-base font-medium transition-colors ${
              sel ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:border-line-strong hover:text-ink'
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
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-field bg-surface p-0.5">
      {options.map((o) => {
        const sel = o.value === value;
        return (
          <label
            key={String(o.value)}
            title={o.title}
            className={`relative inline-flex cursor-pointer select-none items-center justify-center gap-1 rounded-[3px] px-2.5 font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus ${
              size === 'sm' ? 'h-7 text-xs' : 'h-8 text-sm'
            } ${sel ? 'bg-ink text-surface' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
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
      <div className="mb-1 flex items-center gap-1">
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
  ...rest
}: {
  value: number;
  onChange: (v: number) => void;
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
  useEffect(() => {
    if (!focused && +text !== value) setText(String(value));
  }, [value, focused, text]);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <input
      type="number"
      inputMode="decimal"
      className={className}
      value={text}
      min={min}
      max={max}
      step={step}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const n = parseFloat(text);
        const v = Number.isFinite(n) ? clamp(n) : value;
        setText(String(v));
        if (v !== value) onChange(v);
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseFloat(e.target.value);
        if (Number.isFinite(n)) onChange(clamp(n));
      }}
      {...rest}
    />
  );
}

export const inputCls =
  'h-9 w-full min-w-0 rounded-md border border-field bg-surface px-2.5 text-base text-ink placeholder:text-ink-3 transition-colors hover:border-line-strong focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-1 aria-[invalid=true]:border-bad';

export const smallSelectCls =
  'h-8 rounded-md border border-field bg-surface px-2 text-sm text-ink transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-1';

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
      ? 'bg-accent text-accent-ink hover:bg-accent-hover border border-transparent'
      : variant === 'secondary'
        ? 'border border-line-strong/60 bg-surface text-ink hover:border-line-strong hover:bg-surface-2'
        : 'border border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink';
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-3 text-sm'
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

/** Shared tooltip shell for Recharts `content`. */
export function TooltipBox({ title, rows }: { title: ReactNode; rows: { color?: string; label: string; value: string }[] }) {
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      <div className="num mb-1 font-medium text-ink">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-5 leading-5">
          <span className="flex items-center gap-1.5 text-ink-2">
            {r.color && <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="num text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string; dashed?: boolean; kind?: 'line' | 'box' }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2" aria-label="Legend">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          {it.kind === 'box' ? (
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: it.color }} />
          ) : (
            <span
              aria-hidden
              className="inline-block h-0.5 w-4 rounded-full"
              style={{ background: it.dashed ? `repeating-linear-gradient(90deg, ${it.color} 0 4px, transparent 4px 7px)` : it.color }}
            />
          )}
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
      <figcaption className="mt-3 text-sm text-ink-2">{summary}</figcaption>
      {table && <DataTable {...table} />}
    </figure>
  );
}

export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group mt-2">
      <summary className="inline-flex h-7 cursor-pointer list-none items-center gap-1.5 rounded-md text-xs font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        <TableProperties size={14} aria-hidden />
        <span className="group-open:hidden">Show the numbers as a table</span>
        <span className="hidden group-open:inline">Hide the table</span>
      </summary>
      <div className="relative mt-2 max-h-80 overflow-auto rounded-md border border-line" tabIndex={0} role="region" aria-label={`${caption} (scrollable)`}>
        <table className="w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface-2">
            <tr>
              {columns.map((c, i) => (
                <th key={c} scope="col" className={`px-3 py-1.5 font-medium text-ink-2 ${i ? 'text-right' : 'text-left'}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                {r.map((v, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className="num px-3 py-1 text-left font-normal text-ink">
                      {v}
                    </th>
                  ) : (
                    <td key={j} className="num px-3 py-1 text-right text-ink">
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
  const cls = tone === 'error' ? 'border-bad/40 bg-bad-soft' : tone === 'warn' ? 'border-warn/40 bg-warn-soft' : 'border-line bg-surface-2';
  const Icon = tone === 'error' ? CircleAlert : tone === 'warn' ? AlertTriangle : Info;
  const ic = tone === 'error' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink-2';
  return (
    <div className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm text-ink ${cls}`}>
      <Icon size={16} aria-hidden className={`mt-0.5 shrink-0 ${ic}`} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div className="text-ink-2">{children}</div>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="-my-1 -mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-surface hover:text-ink">
          <X size={15} aria-hidden />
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
    <div aria-hidden className="rounded-lg border border-line bg-surface p-4 sm:p-5">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <Skeleton className={`mt-4 w-full ${height}`} />
    </div>
  );
}

/* ------------------------------------------------------------------ brand */

/** Flat reticle mark: a ring, four ticks and a centre point. */
export function Logo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden focusable="false">
      <circle cx="16" cy="16" r="8.5" fill="none" stroke="var(--accent)" strokeWidth="2.25" />
      <path d="M16 3.5v5M16 23.5v5M3.5 16h5M23.5 16h5" stroke="var(--ink)" strokeWidth="2.25" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.25" fill="var(--accent)" />
    </svg>
  );
}
