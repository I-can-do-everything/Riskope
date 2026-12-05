import { useTheme, type Theme } from './theme';

/**
 * Chart colours, one set per theme. Values are concrete hex (SVG presentation
 * attributes cannot read CSS variables reliably), so charts re-render on theme change.
 *
 * Categorical slots, fixed order, never cycled. Validated with the dataviz skill's
 * validate_palette.js against the real chart surfaces:
 *   light on #ffffff: adjacent (4 slots) PASS, worst CVD dE 10.7, normal-vision 24.5,
 *                     all >= 3:1; first 3 slots PASS --pairs all (CVD 10.7, normal 19.7)
 *   dark on #111b2b:  adjacent (4 slots) PASS, worst CVD dE 12.9, normal-vision 23.2,
 *                     all >= 3:1; first 3 slots PASS --pairs all (CVD 13.5, normal 18.8)
 * Scatter-type charts (frontier) use at most the first three slots plus neutral grey.
 * Neutral grey keeps 3:1 against both the surface and the surface-2 bar track
 * (light #7b8698: 3.7 / 3.2, dark #6f7d93: 4.1 / 3.6).
 */
export interface ChartPalette {
  series: [string, string, string, string];
  /** Neutral marks that are context, not data identity (single assets, capital weight bars). */
  neutral: string;
  surface: string;
  ink: string;
  ink2: string;
  axis: string;
  /** Diverging poles and midpoint for the correlation heatmap. */
  divNeg: string;
  divMid: string;
  divPos: string;
  /** Ordered regime colours keyed by regime name, so colour follows the regime. */
  regime: Record<string, string>;
}

const LIGHT: ChartPalette = {
  series: ['#2563c9', '#d4600f', '#0f8a74', '#7a52c7'],
  neutral: '#7b8698',
  surface: '#ffffff',
  ink: '#0f1b2d',
  ink2: '#3f4c60',
  axis: '#c3c9d3',
  divNeg: '#2563c9',
  divMid: '#eef1f5',
  divPos: '#c0362c',
  regime: { Calm: '#0f8a74', Normal: '#7a52c7', Choppy: '#2563c9', Turbulent: '#d4600f', Crisis: '#d4600f' },
};

const DARK: ChartPalette = {
  series: ['#4d8ff0', '#e2772a', '#1fb39a', '#a688ee'],
  neutral: '#6f7d93',
  surface: '#111b2b',
  ink: '#e6ebf2',
  ink2: '#b0bccd',
  axis: '#3a4862',
  divNeg: '#4d8ff0',
  divMid: '#243149',
  divPos: '#ff7b72',
  regime: { Calm: '#1fb39a', Normal: '#a688ee', Choppy: '#4d8ff0', Turbulent: '#e2772a', Crisis: '#e2772a' },
};

export const paletteFor = (t: Theme) => (t === 'dark' ? DARK : LIGHT);

export function usePalette(): ChartPalette {
  return paletteFor(useTheme().theme);
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = ([r, g, b]: number[]) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

/** Diverging scale for values in [-1, 1]; returns the fill and a text colour that keeps 4.5:1. */
export function diverging(p: ChartPalette, v: number): { fill: string; text: string } {
  const t = Math.min(1, Math.abs(v));
  const a = hex(p.divMid);
  const b = hex(v < 0 ? p.divNeg : p.divPos);
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * t));
  const L = lum(c);
  // pick whichever of near-black / white has more contrast
  const dark = (L + 0.05) / (lum(hex('#0f1b2d')) + 0.05);
  const light = 1.05 / (L + 0.05);
  return { fill: `rgb(${c.join(',')})`, text: dark >= light ? '#0f1b2d' : '#ffffff' };
}
