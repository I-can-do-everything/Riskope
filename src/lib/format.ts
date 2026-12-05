/** toFixed, but a value that rounds to zero never shows as "-0.00". */
const fixed = (x: number, digits: number) => {
  const s = x.toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
};

export const pct = (x: number | null | undefined, digits = 1) =>
  x == null || !Number.isFinite(x) ? '—' : `${fixed(x * 100, digits)}%`;

export const signedPct = (x: number | null | undefined, digits = 1) =>
  x == null || !Number.isFinite(x) ? '—' : `${x > 0 && +fixed(x * 100, digits) !== 0 ? '+' : ''}${fixed(x * 100, digits)}%`;

export const num = (x: number | null | undefined, digits = 2) =>
  x == null || !Number.isFinite(x) ? '—' : fixed(x, digits);

const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
/** Whole dollars; anything that rounds to zero shows as $0, never -$0. */
export const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : usd0.format(Math.abs(x) < 0.5 ? 0 : x));

export const compactMoney = (x: number) => {
  const sign = x < 0 && Math.abs(x) >= 0.5 ? '-' : '';
  const a = Math.abs(x);
  return a >= 1e6 ? `${sign}$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${sign}$${(a / 1e3).toFixed(0)}k` : `${sign}$${a.toFixed(0)}`;
};

/** Keep at most `max` evenly spaced points (always includes the last). */
export function downsample<T>(arr: T[], max = 900): T[] {
  if (arr.length <= max) return arr;
  const step = arr.length / max;
  const out: T[] = [];
  for (let i = 0; i < max - 1; i++) out.push(arr[Math.floor(i * step)]);
  out.push(arr[arr.length - 1]);
  return out;
}
