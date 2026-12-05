import { useSyncExternalStore } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const KEY = 'riskope-theme';
const root = () => document.documentElement;

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function resolve(p: ThemePref): Theme {
  if (p !== 'system') return p;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Same logic as public/theme.js, used when that script did not run (tests, odd embeds). */
function apply() {
  const w = window as unknown as { __riskopeApplyTheme?: () => void };
  if (w.__riskopeApplyTheme) return w.__riskopeApplyTheme();
  const p = readPref();
  root().setAttribute('data-theme', resolve(p));
  root().setAttribute('data-theme-pref', p);
}

function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(root(), { attributes: true, attributeFilter: ['data-theme', 'data-theme-pref'] });
  window.addEventListener('storage', onStorage);
  function onStorage(e: StorageEvent) {
    if (e.key === KEY) apply();
  }
  return () => {
    obs.disconnect();
    window.removeEventListener('storage', onStorage);
  };
}

const snapshot = () => `${root().getAttribute('data-theme') ?? resolve(readPref())}|${root().getAttribute('data-theme-pref') ?? readPref()}`;

export function useTheme(): { theme: Theme; pref: ThemePref; setPref: (p: ThemePref) => void } {
  const snap = useSyncExternalStore(subscribe, snapshot, () => 'light|system');
  const [theme, pref] = snap.split('|') as [Theme, ThemePref];
  const setPref = (p: ThemePref) => {
    try {
      if (p === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, p);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    if (!(window as unknown as { __riskopeApplyTheme?: unknown }).__riskopeApplyTheme) {
      root().setAttribute('data-theme', resolve(p));
      root().setAttribute('data-theme-pref', p);
    } else apply();
  };
  return { theme, pref, setPref };
}
