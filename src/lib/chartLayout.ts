/** Pure geometry for chart annotations, kept apart from React so it can be tested. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Where a direct label sits relative to its dot. `anchor` is the SVG text-anchor. */
export interface LabelSpot {
  x: number;
  /** Baseline of the text. */
  y: number;
  anchor: 'start' | 'end';
  box: Box;
}

/**
 * Places a one-line label beside a dot at (cx, cy). It tries the sides in `prefer` order,
 * then the rest, and takes the first spot that stays inside `bounds` and clears every
 * obstacle (other dots and labels already drawn). When none is clear it takes the spot
 * with the least overlap, so the label still appears.
 */
export function placeLabel(cx: number, cy: number, width: number, obstacles: Box[], bounds: Box, prefer: 'above' | 'below' = 'above', height = 16, gap = 10): LabelSpot {
  const spot = (side: 'right' | 'left', v: 'above' | 'below' | 'middle'): LabelSpot => {
    const baseline = v === 'above' ? cy - gap + 1 : v === 'below' ? cy + gap + height - 7 : cy + 4;
    const top = baseline - height + 4;
    const x = side === 'right' ? cx + gap : cx - gap;
    return { x, y: baseline, anchor: side === 'right' ? 'start' : 'end', box: { x: side === 'right' ? x : x - width, y: top, w: width, h: height } };
  };
  const other = prefer === 'above' ? 'below' : 'above';
  const order: LabelSpot[] = [spot('right', prefer), spot('left', prefer), spot('right', other), spot('left', other), spot('right', 'middle'), spot('left', 'middle')];
  const inside = (b: Box) => b.x >= bounds.x && b.y >= bounds.y && b.x + b.w <= bounds.x + bounds.w && b.y + b.h <= bounds.y + bounds.h;
  let best = order[0];
  let bestCost = Infinity;
  for (const s of order) {
    const cost = obstacles.reduce((n, o) => n + overlap(s.box, o), 0) + (inside(s.box) ? 0 : 1e6);
    if (cost === 0) return s;
    if (cost < bestCost) {
      best = s;
      bestCost = cost;
    }
  }
  return best;
}

/** A box around a dot of radius r. */
export const dotBox = (cx: number, cy: number, r: number): Box => ({ x: cx - r, y: cy - r, w: 2 * r, h: 2 * r });

/**
 * Round ticks that cover [min, max] with about `count` of them, stepping by 1, 2 or 5 times a
 * power of ten so percentages read 0%, 5%, 10% rather than 0%, 4%, 7%. Includes 0 when the
 * range starts at or below it.
 */
export function niceRangeTicks(min: number, max: number, count = 5): number[] {
  const lo = Math.min(min, 0);
  const hi = Math.max(max, lo + 1e-9);
  const raw = (hi - lo) / Math.max(1, count - 1);
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((k) => k * p >= raw - 1e-12) ?? 10) * p;
  const first = Math.floor(lo / step + 1e-9) * step;
  const out: number[] = [];
  for (let v = first; v < hi + step - 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out.map((v) => (Object.is(v, -0) ? 0 : +v.toPrecision(12)));
}
