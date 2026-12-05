/** The typographic minus, used for every negative figure on screen. */
export const MINUS = '\u2212';

/** toFixed, but a value that rounds to zero never shows as "-0.00", and negatives use a true minus. */
const fixed = (x: number, digits: number) => {
  const s = x.toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s.replace('-', MINUS);
};

export const pct = (x: number | null | undefined, digits = 1) =>
  x == null || !Number.isFinite(x) ? '—' : `${fixed(x * 100, digits)}%`;

export const signedPct = (x: number | null | undefined, digits = 1) =>
  x == null || !Number.isFinite(x) ? '—' : `${x > 0 && +fixed(x * 100, digits) !== 0 ? '+' : ''}${fixed(x * 100, digits)}%`;

export const num = (x: number | null | undefined, digits = 2) =>
  x == null || !Number.isFinite(x) ? '—' : fixed(x, digits);

/*
 * Amounts follow the base currency the user picked. The app sets it once per render
 * (setMoneyCurrency) before any amount is formatted, so every view agrees.
 */
let moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
let moneySymbol = '$';

export function setMoneyCurrency(code: string) {
  if (moneyFmt.resolvedOptions().currency === code) return;
  try {
    moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: code, minimumFractionDigits: 0, maximumFractionDigits: 0 });
    moneySymbol = moneyFmt.formatToParts(0).find((p) => p.type === 'currency')?.value ?? code;
  } catch {
    // an unknown code keeps the previous format
  }
}

/** The symbol of the current money currency, such as $, € or CHF. */
export const currencySymbol = () => moneySymbol;

/** Whole units; anything that rounds to zero shows as 0, never -0. */
export const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : moneyFmt.format(Math.abs(x) < 0.5 ? 0 : x).replace('-', MINUS));

export const compactMoney = (x: number) => {
  const sign = x < 0 && Math.abs(x) >= 0.5 ? MINUS : '';
  const a = Math.abs(x);
  const sym = moneySymbol.length > 1 ? `${moneySymbol} ` : moneySymbol;
  return a >= 1e6 ? `${sign}${sym}${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${sign}${sym}${(a / 1e3).toFixed(0)}k` : `${sign}${sym}${a.toFixed(0)}`;
};

const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** A day number (days since 1970-01-01) as "6 Feb 2006". */
export const longDay = (d: number) => dayFmt.format(new Date(d * 86400000));

/** Keep at most `max` evenly spaced points (always includes the last). */
export function downsample<T>(arr: T[], max = 900): T[] {
  if (arr.length <= max) return arr;
  const step = arr.length / max;
  const out: T[] = [];
  for (let i = 0; i < max - 1; i++) out.push(arr[Math.floor(i * step)]);
  out.push(arr[arr.length - 1]);
  return out;
}
