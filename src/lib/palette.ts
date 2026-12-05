import { useTheme, type Theme } from './theme';

/**
 * Chart colours, one set per theme. Values are concrete hex (SVG presentation
 * attributes cannot read CSS variables reliably), so charts re-render on theme change.
 * The brand oxblood is never used here: it marks identity and actions, not data.
 *
 * Categorical slots, fixed order, never cycled. Validated with the dataviz skill's
 * validate_palette.js against the real page surfaces:
 *   light on paper #f3eee5: adjacent (4 slots) PASS, worst CVD dE 9.0, normal-vision 19.4,
 *                           all >= 3:1; first 3 slots PASS --pairs all (normal-vision 16.4)
 *   dark on paper #13100e:  adjacent (4 slots) PASS, worst CVD dE 9.6, normal-vision 19.0,
 *                           all >= 3:1; first 3 slots PASS --pairs all (normal-vision 16.1)
 * Scatter-type charts (frontier) and the regime chart use at most the first three slots
 * plus neutral, because four slots do not pass all-pairs. Neutral is for context marks
 * (single assets, capital weight): 3.3:1 on paper light, 3.4:1 dark.
 *
 * The correlation heatmap uses a stepped diverging scale: blue for pairs that offset
 * each other, ochre for pairs that move together, a neutral grey midpoint for |r| < 0.1
 * and four equal steps per arm. Each arm passes validate_palette.js --ordinal (one hue,
 * monotone lightness, step gaps >= 0.06, nearest step >= 2:1 on paper) in both themes,
 * opposite steps of equal size stay apart under protanopia and deuteranopia
 * (dE >= 16.5 light, >= 16.7 dark) and for normal vision (>= 18.1), the midpoint stays
 * >= 16.3 from the first step of each arm, and every cell label keeps >= 4.5:1 in
 * whichever of ink or paper is darker or lighter enough (see DIV_TEXT).
 */
export interface ChartPalette {
  series: [string, string, string, string];
  neutral: string;
  surface: string;
  ink: string;
  ink2: string;
  ink3: string;
  axis: string;
  grid: string;
  /** Diverging scale: midpoint, then four steps per arm from small to large. */
  div: { mid: string; neg: [string, string, string, string]; pos: [string, string, string, string] };
  /** Label colour for each diverging fill, chosen for >= 4.5:1. */
  divText: Record<string, string>;
  /** Regime colours keyed by name, from the first three categorical slots. */
  regime: Record<string, string>;
  /**
   * Percentile bands drawn in a series colour: fill opacity of the outer (90%) band, of the
   * inner (50%) band laid over it, and of the 1px edge on the outer band. The edge keeps the
   * band's outline at 3:1 or more on the surface (3.1:1 light, 3.9:1 dark) while the median
   * line keeps about 3:1 against the inner band.
   */
  band: { outer: number; inner: number; edge: number };
}

const LIGHT_DIV = { mid: '#e1e1e1', neg: ['#7cacdf', '#5c95ce', '#1e67a9', '#004d89'], pos: ['#cf9c69', '#bc8346', '#935300', '#763a00'] } as ChartPalette['div'];
const DARK_DIV = { mid: '#2c2c2c', neg: ['#24527f', '#32669a', '#4d8fd0', '#73b6fa'], pos: ['#71440b', '#895618', '#bb7a2f', '#e5a159'] } as ChartPalette['div'];

const LIGHT: ChartPalette = {
  series: ['#2a5f9e', '#b8741a', '#16866a', '#7a5aa8'],
  neutral: '#8a8077',
  surface: '#f3eee5',
  ink: '#1a1512',
  ink2: '#5c534b',
  ink3: '#6b625a',
  axis: 'rgba(26,21,18,0.32)',
  grid: 'rgba(26,21,18,0.08)',
  div: LIGHT_DIV,
  // light: ink on the pale steps, paper on the two deep ones
  divText: Object.fromEntries([
    [LIGHT_DIV.mid, '#1a1512'],
    ...LIGHT_DIV.neg.map((c, i) => [c, i < 2 ? '#1a1512' : '#f3eee5']),
    ...LIGHT_DIV.pos.map((c, i) => [c, i < 2 ? '#1a1512' : '#f3eee5']),
  ]),
  regime: { Calm: '#16866a', Choppy: '#2a5f9e', Turbulent: '#b8741a', Normal: '#2a5f9e', Crisis: '#b8741a' },
  band: { outer: 0.16, inner: 0.3, edge: 0.7 },
};

const DARK: ChartPalette = {
  series: ['#5a94da', '#c98d2a', '#25a07f', '#9d7fd9'],
  neutral: '#6f665d',
  surface: '#13100e',
  ink: '#ece6dc',
  ink2: '#a89d92',
  ink3: '#8f847a',
  axis: 'rgba(236,230,220,0.3)',
  grid: 'rgba(236,230,220,0.07)',
  div: DARK_DIV,
  // dark: ink on the deep steps, paper on the two bright ones
  divText: Object.fromEntries([
    [DARK_DIV.mid, '#ece6dc'],
    ...DARK_DIV.neg.map((c, i) => [c, i < 2 ? '#ece6dc' : '#13100e']),
    ...DARK_DIV.pos.map((c, i) => [c, i < 2 ? '#ece6dc' : '#13100e']),
  ]),
  regime: { Calm: '#25a07f', Choppy: '#5a94da', Turbulent: '#c98d2a', Normal: '#5a94da', Crisis: '#c98d2a' },
  band: { outer: 0.18, inner: 0.3, edge: 0.75 },
};

export const paletteFor = (t: Theme) => (t === 'dark' ? DARK : LIGHT);

export function usePalette(): ChartPalette {
  return paletteFor(useTheme().theme);
}

/** Bin edges of the stepped diverging scale, on |r|. */
export const DIV_STEPS = [0.1, 0.3, 0.5, 0.7] as const;

/** Diverging fill for a value in [-1, 1], with a label colour that keeps 4.5:1. */
export function diverging(p: ChartPalette, v: number): { fill: string; text: string } {
  const a = Math.abs(v);
  let step = -1;
  for (let i = 0; i < DIV_STEPS.length; i++) if (a >= DIV_STEPS[i] - 1e-9) step = i;
  const fill = step < 0 ? p.div.mid : (v < 0 ? p.div.neg : p.div.pos)[step];
  return { fill, text: p.divText[fill] };
}
