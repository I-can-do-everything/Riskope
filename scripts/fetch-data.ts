/**
 * Refreshes the bundled price snapshot in public/data.
 * Run with: npm run data
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchYahooHistory } from '../server/yahoo';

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

const START_DAY = Math.floor(Date.UTC(2003, 0, 1) / 86400000);
const outDir = join(import.meta.dirname, '..', 'public', 'data');
mkdirSync(outDir, { recursive: true });

const index: { s: string; n: string; k: string; from: number; to: number }[] = [];
for (const u of UNIVERSE) {
  try {
    const h = await fetchYahooHistory(u.s);
    const keep = h.d.map((day, i) => [day, h.c[i]] as const).filter(([day]) => day >= START_DAY);
    const data = { symbol: u.s, name: u.n, currency: h.currency, d: keep.map((x) => x[0]), c: keep.map((x) => x[1]) };
    writeFileSync(join(outDir, `${u.s}.json`), JSON.stringify(data));
    index.push({ ...u, from: data.d[0], to: data.d[data.d.length - 1] });
    console.log(`✓ ${u.s.padEnd(8)} ${data.d.length} bars`);
  } catch (e) {
    console.error(`✗ ${u.s}: ${(e as Error).message}`);
  }
  await new Promise((r) => setTimeout(r, 250));
}
writeFileSync(join(outDir, 'index.json'), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), assets: index }));
console.log(`Wrote ${index.length} assets.`);
