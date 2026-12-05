import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemePref } from '../lib/theme';

const OPTIONS: { value: ThemePref; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

/** System / Light / Dark switch. Saved in localStorage; "System" follows the OS. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { pref, setPref } = useTheme();
  return (
    <div role="radiogroup" aria-label="Colour theme" className="inline-flex shrink-0 rounded-md border border-field bg-surface p-0.5">
      {OPTIONS.map(({ value, label, Icon }) => {
        const sel = pref === value;
        return (
          <label
            key={value}
            title={`${label} theme`}
            className={`inline-flex h-7 min-w-7 cursor-pointer items-center justify-center gap-1.5 rounded-[3px] px-1.5 text-xs font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus ${
              sel ? 'bg-surface-2 text-ink' : 'text-ink-2 hover:text-ink'
            }`}
          >
            <input type="radio" name="theme" className="sr-only" checked={sel} onChange={() => setPref(value)} aria-label={`${label} theme`} />
            <Icon size={14} aria-hidden />
            <span className={compact ? 'sr-only' : 'hidden xl:inline'}>{label}</span>
          </label>
        );
      })}
    </div>
  );
}
