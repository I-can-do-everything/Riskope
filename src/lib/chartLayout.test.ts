import { describe, expect, it } from 'vitest';
import { dotBox, niceRangeTicks, placeLabel } from './chartLayout';

const bounds = { x: 0, y: 0, w: 400, h: 300 };

describe('direct label placement', () => {
  it('keeps the preferred side when it is clear', () => {
    const s = placeLabel(100, 150, 80, [], bounds, 'above');
    expect(s.anchor).toBe('start');
    expect(s.box.y + s.box.h).toBeLessThanOrEqual(150);
  });

  it('moves off a dot and its label that sit where the label would go', () => {
    // a labelled asset dot just below and to the right, as TLT sits beside HRP on a phone
    const tlt = dotBox(180, 168, 5);
    const tltLabel = { x: 190, y: 160, w: 22, h: 16 };
    const s = placeLabel(110, 150, 150, [tlt, tltLabel], bounds, 'below');
    const hits = [tlt, tltLabel].some((o) => s.box.x < o.x + o.w && o.x < s.box.x + s.box.w && s.box.y < o.y + o.h && o.y < s.box.y + s.box.h);
    expect(hits).toBe(false);
  });

  it('stays inside the plot when the dot is near the right edge', () => {
    const s = placeLabel(380, 100, 120, [], bounds);
    expect(s.anchor).toBe('end');
    expect(s.box.x).toBeGreaterThanOrEqual(0);
  });
});

describe('round ticks', () => {
  it('steps percentages by round amounts', () => {
    expect(niceRangeTicks(0.035, 0.125)).toEqual([0, 0.05, 0.1, 0.15]);
  });
  it('covers negative values and keeps zero', () => {
    const t = niceRangeTicks(-0.03, 0.12);
    expect(t[0]).toBeLessThanOrEqual(-0.03);
    expect(t).toContain(0);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(0.12);
  });
});
