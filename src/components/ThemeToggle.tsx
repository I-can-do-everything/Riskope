import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { useTheme, type ThemePref } from '../lib/theme';

const OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'Match the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const Sun = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M3 13l1.4-1.4M11.6 4.4 13 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);
const Moon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

/**
 * The theme button: shows a moon in light and a sun in dark, and opens a three-item
 * menu (system, light, dark). Saved in localStorage; "system" follows the OS.
 */
export function ThemeToggle({ tone = 'paper' }: { tone?: 'paper' | 'band' }) {
  const { theme, pref, setPref } = useTheme();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, OPTIONS.findIndex((o) => o.value === pref));
    items.current[i]?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, pref]);

  const close = (focus = true) => {
    setOpen(false);
    if (focus) btn.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const i = items.current.findIndex((el) => el === document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = (i + (e.key === 'ArrowDown' ? 1 : -1) + OPTIONS.length) % OPTIONS.length;
      items.current[n]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items.current[e.key === 'Home' ? 0 : OPTIONS.length - 1]?.focus();
    } else if (e.key === 'Tab') close(false);
  };

  const current = OPTIONS.find((o) => o.value === pref)!;
  return (
    <div className="relative">
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Colour theme: ${current.value === 'system' ? `matches the system, now ${theme}` : current.label.toLowerCase()}`}
        title="Colour theme"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`inline-flex h-10 w-10 items-center justify-center rounded-md transition-colors ${
          tone === 'band' ? 'text-foot-ink-2 hover:text-foot-ink' : 'text-ink-2 hover:bg-paper-2 hover:text-ink'
        }`}
      >
        {theme === 'dark' ? <Sun /> : <Moon />}
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Colour theme" onKeyDown={onKey} className="absolute right-0 top-11 z-50 w-48 rounded-md bg-paper-3 py-1 text-ink shadow-[var(--shadow-pop)]">
          {OPTIONS.map((o, i) => (
            <button
              key={o.value}
              ref={(el) => {
                items.current[i] = el;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={pref === o.value}
              tabIndex={-1}
              onClick={() => {
                setPref(o.value);
                close();
              }}
              className="flex h-10 w-full items-center justify-between px-3 text-left text-base text-ink-2 hover:bg-paper-2 hover:text-ink focus-visible:bg-paper-2 focus-visible:text-ink focus-visible:outline-offset-[-2px]"
            >
              {o.label}
              {pref === o.value && <Check size={16} aria-hidden className="text-ink" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
