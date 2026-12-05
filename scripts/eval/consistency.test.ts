import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CALIBRATED_ADJUSTMENT, NO_ADJUSTMENT } from '../../src/core/montecarlo';
import { EWMA_SETTING } from '../../src/core/covariance';
import { checkAdjustParity } from './montecarlo';
import { randn, rng } from '../../src/core/stats';

const dir = join(import.meta.dirname, '..', '..', 'src', 'data', 'evaluation');
const read = (n: string) => JSON.parse(readFileSync(join(dir, `${n}.json`), 'utf8'));

describe('the app uses the settings the evaluation chose', () => {
  it.runIf(existsSync(join(dir, 'montecarlo.json')))('Monte Carlo default matches the selected calibration', () => {
    const { block, ...chosen } = read('montecarlo').chosen;
    expect(block).toBe(21); // the app's block length
    expect({ priorSharpe: null, ...chosen }).toEqual({ priorSharpe: null, ...CALIBRATED_ADJUSTMENT });
  });

  it.runIf(existsSync(join(dir, 'covariance.json')))('EWMA option matches the selected decay and shrinkage', () => {
    expect(read('covariance').chosen).toEqual(EWMA_SETTING);
  });
});

describe('the evaluation scores the same adjustment the app applies', () => {
  it('drift and scale agree with adjustReturns', () => {
    const r = rng(9);
    const x = Array.from({ length: 1500 }, () => 0.0004 + 0.012 * randn(r));
    for (const c of [NO_ADJUSTMENT, CALIBRATED_ADJUSTMENT, { shrinkYears: 5, priorDrift: 0.05, priorSharpe: null, volPersistence: 0.98 }]) {
      const { evalSide, appSide } = checkAdjustParity(x, c);
      if (c === NO_ADJUSTMENT) continue;
      expect(evalSide.drift).toBeCloseTo(appSide.drift, 12);
      expect(evalSide.scale).toBeCloseTo(appSide.scale, 12);
    }
  });
});
