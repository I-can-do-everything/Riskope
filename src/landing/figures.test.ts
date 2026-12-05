import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import figures from './figures.json';

const index = JSON.parse(readFileSync(new URL('../../public/data/index.json', import.meta.url), 'utf8')) as { updated: string; assets: unknown[] };

describe('landing figures', () => {
  it('were computed from the committed price snapshot (run npm run landing:figures)', () => {
    expect(figures.updated).toBe(index.updated);
    expect(figures.bundled).toBe(index.assets.length);
  });

  it('hold the shapes the page draws', () => {
    expect(figures.sixty.hero.length).toBeGreaterThan(500);
    expect(figures.sixty.troughs).toHaveLength(4);
    expect(figures.ridges).toHaveLength(16);
    for (const r of figures.ridges) expect(r.mdd).toBeLessThan(0);
    expect(figures.allWeather.mdd).toBeGreaterThan(figures.allWeather.benchMdd);
  });
});
