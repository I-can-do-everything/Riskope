/**
 * The evaluation universe: every symbol in the app's bundled snapshot plus extra
 * liquid stocks and ETFs, so the methods are tested on more than the assets they
 * are usually shown with. Extra symbols are downloaded into a gitignored cache by
 * scripts/eval/fetch.ts; bundled ones are read from public/data.
 */

export type AssetClass = 'US equity ETF' | 'Sector ETF' | 'Intl equity' | 'Bonds' | 'Commodities and real assets' | 'Stocks' | 'Crypto';

export interface UniverseAsset {
  s: string;
  k: AssetClass;
  /** True when the series ships with the app in public/data. */
  bundled: boolean;
}

const b = (k: AssetClass, list: string[]): UniverseAsset[] => list.map((s) => ({ s, k, bundled: true }));
const x = (k: AssetClass, list: string[]): UniverseAsset[] => list.map((s) => ({ s, k, bundled: false }));

export const UNIVERSE: UniverseAsset[] = [
  ...b('US equity ETF', ['SPY', 'VTI', 'QQQ', 'IWM', 'VTV', 'VUG', 'SCHD', 'VIG', 'USMV', 'VBR']),
  ...b('Sector ETF', ['XLK', 'XLF', 'XLE', 'XLV', 'XLP', 'XLU', 'XLY', 'XLI']),
  ...x('Sector ETF', ['XLB']),
  ...b('Intl equity', ['VXUS', 'VEA', 'VWO', 'EFA']),
  ...x('Intl equity', ['EEM', 'EWJ', 'EWZ', 'FXI', 'EWG', 'EWU']),
  ...b('Bonds', ['BND', 'AGG', 'TLT', 'IEF', 'SHY', 'TIP', 'LQD', 'HYG']),
  ...x('Bonds', ['EMB', 'MUB', 'TLH', 'BWX']),
  ...b('Commodities and real assets', ['GLD', 'SLV', 'VNQ', 'DBC']),
  ...x('Commodities and real assets', ['USO', 'DBA', 'IAU']),
  ...b('Stocks', ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'BRK-B', 'JPM', 'JNJ', 'KO']),
  ...x('Stocks', [
    'XOM', 'CVX', 'PG', 'PEP', 'WMT', 'PFE', 'MRK', 'UNH', 'HD', 'MCD', 'NKE', 'BAC', 'WFC', 'GS',
    'CAT', 'BA', 'HON', 'NEE', 'DUK', 'SO', 'CSCO', 'INTC', 'ORCL', 'IBM', 'T', 'VZ', 'DIS', 'APD',
  ]),
  ...b('Crypto', ['BTC-USD', 'ETH-USD']),
  ...x('Crypto', ['LTC-USD', 'XRP-USD']),
];

/** Last day used by the evaluation, so reruns on newer data give the same tables. */
export const EVAL_END_ISO = '2026-11-30';
/** First day considered. The bundled snapshot starts in January 2003. */
export const EVAL_START_ISO = '2003-01-01';
