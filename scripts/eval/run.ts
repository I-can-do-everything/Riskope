/**
 * Riskope evaluation harness: npm run eval
 *
 * Runs every section (or the ones named on the command line: montecarlo,
 * covariance, allocation, regimes), writes each section's results to
 * src/data/evaluation/<section>.json and refreshes the generated tables in
 * EVALUATION.md. Missing price files are downloaded first.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calendarUniverse, fillCache, loadUniverse, ROOT } from './data';
import { runMonteCarlo } from './montecarlo';
import { EVAL_END_ISO, EVAL_START_ISO } from './universe';

const OUT_DIR = join(ROOT, 'src', 'data', 'evaluation');
const SECTIONS = ['montecarlo', 'covariance', 'allocation', 'regimes'] as const;
type Section = (typeof SECTIONS)[number];

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const wanted: Section[] = args.length ? (args.filter((a) => (SECTIONS as readonly string[]).includes(a)) as Section[]) : [...SECTIONS];
const t0 = Date.now();
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`);

const filled = await fillCache();
if (filled.failed.length) console.warn(`Some series could not be downloaded and are skipped:\n  ${filled.failed.join('\n  ')}`);
const { assets, missing } = loadUniverse();
log(`Loaded ${assets.length} assets${missing.length ? ` (missing: ${missing.join(', ')})` : ''}, ${EVAL_START_ISO} to ${EVAL_END_ISO}`);
mkdirSync(OUT_DIR, { recursive: true });

const meta = { generated: EVAL_END_ISO, period: [EVAL_START_ISO, EVAL_END_ISO], assets: assets.map((a) => ({ s: a.s, k: a.k })) };
writeFileSync(join(OUT_DIR, 'universe.json'), JSON.stringify(meta));

for (const section of wanted) {
  let result: unknown;
  if (section === 'montecarlo') result = runMonteCarlo(calendarUniverse(assets), log);
  else if (section === 'allocation') {
    // the allocation test also tries the covariance estimator the covariance section chose
    const cov = existsSync(join(OUT_DIR, 'covariance.json')) ? JSON.parse(readFileSync(join(OUT_DIR, 'covariance.json'), 'utf8')).chosen : null;
    const { run } = await import('./allocation.ts');
    const { ewmaCovariance, EWMA_WINDOW, shrinkToConstantCorrelation } = await import('../../src/core/covariance.ts');
    result = run(
      assets,
      log,
      cov
        ? {
            key: 'ewma',
            name: `EWMA ${cov.lambda}${cov.delta ? `, ${Math.round(cov.delta * 100)}% toward constant correlation` : ''} (chosen in the covariance test)`,
            f: (x) => shrinkToConstantCorrelation(ewmaCovariance(x.slice(-EWMA_WINDOW), cov.lambda), cov.delta),
          }
        : undefined,
    );
  } else {
    const mod = await import(`./${section}.ts`);
    result = await mod.run(assets, log);
  }
  writeFileSync(join(OUT_DIR, `${section}.json`), JSON.stringify(result));
  log(`Wrote ${section}.json`);
}

const { renderTables } = await import('./report.ts');
const doc = join(ROOT, 'EVALUATION.md');
if (existsSync(doc)) {
  const md = readFileSync(doc, 'utf8');
  writeFileSync(doc, renderTables(md, OUT_DIR));
  log('Refreshed the tables in EVALUATION.md');
}
