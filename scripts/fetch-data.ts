/**
 * Refreshes the bundled price snapshot in public/data.
 * Run with: npm run data
 *
 * All or nothing: every symbol must download and pass validateSeries() before
 * anything is written. If Yahoo throttles the runner or returns short or stale
 * series, the script exits with a non-zero code and leaves public/data untouched,
 * so the scheduled workflow has nothing to commit.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchYahooHistory } from '../server/yahoo';
import { cleanRateSeries } from '../src/core/fx';
import { checkSnapshot, validateSeries, type PreviousEntry } from './snapshot';

const UNIVERSE: { s: string; n: string; k: string }[] = [
  // Broad equity
  { s: 'SPY', n: 'SPDR S&P 500 ETF', k: 'US Equity' },
  { s: 'VTI', n: 'Vanguard Total Stock Market ETF', k: 'US Equity' },
  { s: 'QQQ', n: 'Invesco QQQ (Nasdaq-100)', k: 'US Equity' },
  { s: 'IWM', n: 'iShares Russell 2000 ETF', k: 'US Equity' },
  { s: 'VTV', n: 'Vanguard Value ETF', k: 'US Equity' },
  { s: 'VUG', n: 'Vanguard Growth ETF', k: 'US Equity' },
  { s: 'SCHD', n: 'Schwab US Dividend Equity ETF', k: 'US Equity' },
  { s: 'VIG', n: 'Vanguard Dividend Appreciation ETF', k: 'US Equity' },
  { s: 'USMV', n: 'iShares MSCI USA Min Vol Factor ETF', k: 'US Equity' },
  { s: 'VBR', n: 'Vanguard Small-Cap Value ETF', k: 'US Equity' },
  // International
  { s: 'VXUS', n: 'Vanguard Total International Stock ETF', k: 'Intl Equity' },
  { s: 'VEA', n: 'Vanguard FTSE Developed Markets ETF', k: 'Intl Equity' },
  { s: 'VWO', n: 'Vanguard FTSE Emerging Markets ETF', k: 'Intl Equity' },
  { s: 'EFA', n: 'iShares MSCI EAFE ETF', k: 'Intl Equity' },
  // Bonds
  { s: 'BND', n: 'Vanguard Total Bond Market ETF', k: 'Bonds' },
  { s: 'AGG', n: 'iShares Core US Aggregate Bond ETF', k: 'Bonds' },
  { s: 'TLT', n: 'iShares 20+ Year Treasury Bond ETF', k: 'Bonds' },
  { s: 'IEF', n: 'iShares 7-10 Year Treasury Bond ETF', k: 'Bonds' },
  { s: 'SHY', n: 'iShares 1-3 Year Treasury Bond ETF', k: 'Bonds' },
  { s: 'TIP', n: 'iShares TIPS Bond ETF', k: 'Bonds' },
  { s: 'LQD', n: 'iShares iBoxx IG Corporate Bond ETF', k: 'Bonds' },
  { s: 'HYG', n: 'iShares iBoxx High Yield Corporate Bond ETF', k: 'Bonds' },
  // Real assets
  { s: 'GLD', n: 'SPDR Gold Shares', k: 'Real Assets' },
  { s: 'SLV', n: 'iShares Silver Trust', k: 'Real Assets' },
  { s: 'VNQ', n: 'Vanguard Real Estate ETF', k: 'Real Assets' },
  { s: 'DBC', n: 'Invesco DB Commodity Index Tracking Fund', k: 'Real Assets' },
  // Sectors
  { s: 'XLK', n: 'Technology Select Sector SPDR', k: 'Sectors' },
  { s: 'XLF', n: 'Financial Select Sector SPDR', k: 'Sectors' },
  { s: 'XLE', n: 'Energy Select Sector SPDR', k: 'Sectors' },
  { s: 'XLV', n: 'Health Care Select Sector SPDR', k: 'Sectors' },
  { s: 'XLP', n: 'Consumer Staples Select Sector SPDR', k: 'Sectors' },
  { s: 'XLU', n: 'Utilities Select Sector SPDR', k: 'Sectors' },
  { s: 'XLY', n: 'Consumer Discretionary Select Sector SPDR', k: 'Sectors' },
  { s: 'XLI', n: 'Industrial Select Sector SPDR', k: 'Sectors' },
  // Stocks
  { s: 'AAPL', n: 'Apple Inc.', k: 'Stocks' },
  { s: 'MSFT', n: 'Microsoft Corp.', k: 'Stocks' },
  { s: 'NVDA', n: 'NVIDIA Corp.', k: 'Stocks' },
  { s: 'AMZN', n: 'Amazon.com Inc.', k: 'Stocks' },
  { s: 'GOOGL', n: 'Alphabet Inc. Class A', k: 'Stocks' },
  { s: 'META', n: 'Meta Platforms Inc.', k: 'Stocks' },
  { s: 'TSLA', n: 'Tesla Inc.', k: 'Stocks' },
  { s: 'BRK-B', n: 'Berkshire Hathaway Class B', k: 'Stocks' },
  { s: 'JPM', n: 'JPMorgan Chase & Co.', k: 'Stocks' },
  { s: 'JNJ', n: 'Johnson & Johnson', k: 'Stocks' },
  { s: 'KO', n: 'Coca-Cola Co.', k: 'Stocks' },
  // Crypto
  { s: 'BTC-USD', n: 'Bitcoin', k: 'Crypto' },
  { s: 'ETH-USD', n: 'Ethereum', k: 'Crypto' },
];

/**
 * Exchange rates bundled for the base-currency setting, as dollars per unit
 * (Yahoo's "<CODE>USD=X"). Other currencies are fetched live when needed.
 * Written to public/data/fx/<CODE>.json.
 */
const BUNDLED_FX = ['EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD'];

const START_DAY = Math.floor(Date.UTC(2003, 0, 1) / 86400000);
const TODAY = Math.floor(Date.now() / 86400000);
const outDir = join(import.meta.dirname, '..', 'public', 'data');

/** What the current snapshot holds, so a refresh can be compared against it. */
function previous(symbol: string, index: Map<string, { from: number; to: number }>): PreviousEntry | undefined {
  const e = index.get(symbol);
  if (!e) return undefined;
  try {
    const old = JSON.parse(readFileSync(join(outDir, `${symbol}.json`), 'utf8')) as { d: number[] };
    return { ...e, bars: old.d.length };
  } catch {
    return e;
  }
}

const prevIndex = new Map<string, { from: number; to: number }>();
if (existsSync(join(outDir, 'index.json'))) {
  const idx = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8')) as { assets: { s: string; from: number; to: number }[] };
  for (const a of idx.assets) prevIndex.set(a.s, a);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results = new Map<string, string[] | Error>();
const fresh = new Map<string, { symbol: string; name: string; currency: string; d: number[]; c: number[] }>();

const fxDir = join(outDir, 'fx');
const fxUniverse = BUNDLED_FX.map((code) => ({ s: `${code}USD=X`, n: `US dollars per ${code}`, k: 'FX' }));
const fxPrev = new Map<string, { from: number; to: number }>();
for (const f of fxUniverse) {
  try {
    const old = JSON.parse(readFileSync(join(fxDir, `${f.s.slice(0, 3)}.json`), 'utf8')) as { d: number[] };
    fxPrev.set(f.s, { from: old.d[0], to: old.d[old.d.length - 1] });
  } catch {
    // first run: nothing to compare against
  }
}

for (const u of [...UNIVERSE, ...fxUniverse]) {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const h = await fetchYahooHistory(u.s);
      const keep = h.d.map((day, i) => [day, h.c[i]] as const).filter(([day]) => day >= START_DAY);
      let data = { symbol: u.s, name: u.n, currency: h.currency, d: keep.map((x) => x[0]), c: keep.map((x) => x[1]) };
      if (u.k === 'FX') {
        // Yahoo's FX history has bad one-day fixings that jump and return; leave them out of the snapshot
        const { series, spikes } = cleanRateSeries(data);
        if (spikes.length) console.log(`  ${u.s}: left out ${spikes.length} one-day spike${spikes.length === 1 ? '' : 's'} (${spikes.map((x) => new Date(x.day * 86400000).toISOString().slice(0, 10)).join(', ')})`);
        data = { ...data, d: series.d, c: series.c };
      }
      const problems = validateSeries(data, TODAY, u.k === 'FX' ? fxPrev.get(u.s) : previous(u.s, prevIndex));
      results.set(u.s, problems);
      if (!problems.length) fresh.set(u.s, data);
      console.log(`${problems.length ? '✗' : '✓'} ${u.s.padEnd(8)} ${data.d.length} bars${problems.length ? ` (${problems.join('; ')})` : ''}`);
      lastError = null;
      break;
    } catch (e) {
      lastError = e as Error;
      await sleep(2000 * (attempt + 1));
    }
  }
  if (lastError) {
    results.set(u.s, lastError);
    console.error(`✗ ${u.s}: ${lastError.message}`);
  }
  await sleep(250);
}

const failures = checkSnapshot(
  [...UNIVERSE, ...fxUniverse].map((u) => u.s),
  results,
);
if (failures.length) {
  console.error(`\nRefusing to write the snapshot: ${failures.length} of ${UNIVERSE.length + fxUniverse.length} symbols failed.\n  ${failures.join('\n  ')}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const index = UNIVERSE.map((u) => {
  const data = fresh.get(u.s)!;
  writeFileSync(join(outDir, `${u.s}.json`), JSON.stringify(data));
  return { ...u, from: data.d[0], to: data.d[data.d.length - 1] };
});
mkdirSync(fxDir, { recursive: true });
for (const f of fxUniverse) writeFileSync(join(fxDir, `${f.s.slice(0, 3)}.json`), JSON.stringify(fresh.get(f.s)!));
writeFileSync(join(outDir, 'index.json'), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), assets: index }));
console.log(`Wrote ${index.length} assets.`);
