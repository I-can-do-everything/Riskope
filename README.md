<div align="center">

# Riskope

**A free, private portfolio and ETF risk lab whose calculations run in your browser.**

Backtest any mix of stocks and ETFs, see how far it fell and which holding drives its risk, compare allocations such as
**Hierarchical Risk Parity**, look at market regimes found by a **Hidden Markov Model**, and stress-test a plan with
Monte Carlo. There is no sign-up, nothing is stored on a server and nothing is behind a paywall.

**[Open Riskope at riskope.vercel.app](https://riskope.vercel.app)**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/I-can-do-everything/Riskope)
[![Deploy to Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare%20Pages-f38020?logo=cloudflare&logoColor=white)](https://dash.cloudflare.com/?to=/:account/pages/new/provider/github)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Tests](https://img.shields.io/badge/tests-vitest-6e9f18)

![Riskope overview](docs/overview.png)

</div>

## Why

Most retail investors hold a handful of ETFs and have no good answer to simple questions:

- *How bad could it get?* (drawdown, VaR, CVaR, worst year)
- *Am I actually diversified, or do I own the same thing five times?*
- *Which asset really drives my risk?* (a 40% bond allocation can carry 10% of the risk)
- *What allocation would have done better, and is that advice robust or just overfit?*
- *Will I hit my goal?*

The tools that answer these are paywalled, need an account, or require Python. Riskope is a static site: every
calculation runs in your browser, and the only things sent anywhere are ticker symbols: one that is not in the bundled
list, or the holdings you watch in the Live tab, looked up through small server functions. Weights and amounts stay in
the browser. You can host your own copy for free in about two minutes.

## Features

| | |
|---|---|
| **Backtesting** | Daily simulation with never, monthly, quarterly or annual rebalancing, monthly contributions, and transaction costs. Returns are time-weighted, so contributions don't inflate performance. |
| **20+ risk metrics** | CAGR, volatility, Sharpe, Sortino, Calmar, max drawdown and duration, historical VaR and CVaR, skew, kurtosis, beta, alpha, tracking error, information ratio, and up/down capture. |
| **Charts** | Growth (log or linear), drawdowns, rolling 1/3/5/10-year returns, calendar-year returns, and risk contribution against capital weight. |
| **Optimizers** | Efficient frontier (long-only, per-asset caps), min variance, max Sharpe, inverse volatility, equal-risk-contribution risk parity, and **Hierarchical Risk Parity**. Apply any of them with one click. |
| **Robust estimation** | Ledoit-Wolf covariance shrinkage by default, or a recent-weighted (EWMA) estimate that forecast next month's risk better in the evaluation. |
| **HRP** | Agglomerative clustering on correlation distance, then quasi-diagonalization and recursive bisection (López de Prado, 2016), with an interactive dendrogram. |
| **Regime detection** | A Gaussian **Hidden Markov Model** trained in-browser with Baum-Welch EM (k-means++ init, Viterbi decoding) on rolling return and volatility. Shows the current regime, a 1-month Markov forecast, the transition matrix, and how *your* portfolio behaves in each regime. |
| **Monte Carlo** | A stationary block bootstrap of real daily returns keeps fat tails and volatility clustering. By default it is calibrated: the average return comes from the portfolio's volatility instead of its own past, and today's volatility counts for the first months, which made its one-year bands hold close to the share of outcomes they promise on data the settings never saw (a little too narrow for bond funds and the preset portfolios), though its sharper forecasts were not a significant gain. Inflation-adjusted fan chart, goal probability, and chance of a real loss. |
| **Reliability** | Every method is replayed walk-forward on 91 assets since 2003 by `npm run eval`. The results sit next to each method in the app and in a Reliability tab; the method and full tables are in [EVALUATION.md](EVALUATION.md). |
| **Correlation** | Diverging heatmap (optionally in cluster order), diversification ratio, effective number of holdings, and effective number of risk bets. |
| **Data** | A bundled snapshot of 47 popular ETFs, stocks and crypto, with daily adjusted closes back to 2003, works offline. **Any other Yahoo Finance ticker** loads live through a tiny serverless function. You can also upload your own CSV. |
| **Ticker search** | Suggestions by ticker or name from a bundled directory of about 9,000 symbols: US stocks and funds, the members of the main European and Japanese indexes in their home currency, 53 market indexes and large cryptocurrencies. |
| **Broker import** | Turn a positions file from Fidelity, Schwab, Vanguard or Interactive Brokers, a Robinhood activity report, or any CSV with a ticker column into weights, with a preview that lists what was left out and why. The file never leaves the browser. |
| **Currencies** | Pick a base currency and every price is converted with daily exchange rates, so a mix of US, European and Japanese holdings is measured the way an investor in that currency experiences it. |
| **Live view** | Today's price and change for every holding, the portfolio's value and profit or loss through the day with a small intraday chart, and whether each exchange is open, with its holidays and early closes. It polls about once a minute only while a market is open and the tab is visible, says how many minutes the prices are behind, and has a pause button. Optional real-time US quotes from Finnhub when the host has a free key. |
| **Data coverage** | Late starters, tickers that stopped trading, gaps and skipped holidays are named with what they cost instead of being trimmed silently. See [docs/DATA.md](docs/DATA.md). |
| **Shareable** | The whole portfolio and its settings live in the URL hash, so you can send a link. |
| **Export** | Download the daily account value, growth of the portfolio and benchmark, and both drawdowns as CSV for your own spreadsheets. |
| **Light and dark** | Follows the system setting by default, with a System / Light / Dark switch that is remembered. Charts re-theme with the page. |
| **Accessible** | Built to WCAG 2.2 AA: keyboard operable with visible focus, a skip link, labelled controls, announced results and errors, a text summary and a data table for every chart, and layouts that reflow down to 320px. |

<table>
<tr>
<td><img src="docs/optimize.png" alt="Optimizers and HRP dendrogram"/></td>
<td><img src="docs/regimes.png" alt="HMM market regimes"/></td>
</tr>
</table>

## Quick start

```bash
npm install
npm run dev        # landing at http://localhost:5173/, app at http://localhost:5173/app/ (the live-ticker API works in dev too)
npm test           # unit tests for all math and ML
npm run build      # static output in dist/
```

## Deploy (free)

Riskope is a static Vite site with two pages, the landing page at `/` and the app at `/app/`, plus two optional
serverless functions: `/api/history` for daily prices of tickers outside the snapshot and `/api/intraday` for the Live view. Both hosts serve the two pages as plain directory index files,
so no rewrites are needed, and both run the function on their free tiers. Older shared links that put a portfolio on
`/` (for example `/#p=VTI:60,BND:40`) are forwarded to `/app/` with the portfolio intact.

Security headers, including a strict Content Security Policy (`script-src 'self'`), are set in `vercel.json` for
Vercel and in `public/_headers` for Cloudflare Pages. Keep the two in sync when you change either.

### Vercel
1. Import the repository at [vercel.com/new](https://vercel.com/new). The framework is auto-detected as Vite.
2. Deploy. `api/history.ts` and `api/intraday.ts` become Vercel Functions automatically.
3. Optional: add `FINNHUB_API_KEY` under Project Settings, Environment Variables, for real-time US quotes in the Live view.

### Cloudflare Pages
1. In **Workers & Pages → Create → Pages → Connect to Git**, pick the repository.
2. Build command `npm run build`, output directory `dist`.
3. Deploy. `functions/api/history.ts` and `functions/api/intraday.ts` become Pages Functions automatically.
4. Optional: add `FINNHUB_API_KEY` as an encrypted variable under Settings, Variables and Secrets, for real-time US quotes.

Or from the CLI: `npm run build && npx wrangler pages deploy`.

> Without the function (for example on GitHub Pages), everything still works with the 47 bundled assets and CSV uploads.

### How the live-ticker function protects your free quota
`/api/history` is meant for the app on the same site, so it sends no CORS header and other websites cannot use it as
a Yahoo Finance proxy. It only does real work for the exact URL `/api/history?symbol=SPY` (upper case, nothing else
in the query); any other spelling, such as `?symbol=spy` or `?symbol=SPY&x=1`, gets a cached redirect to that URL, so
the CDN keeps one entry per ticker and cache-busting parameters cannot force new Yahoo requests. Prices are cached for
12 hours at the edge, unknown tickers are cached as 404s for an hour, and only temporary failures (Yahoo rate limits,
timeouts after 8 seconds) are left uncached. On Cloudflare Pages, which does not cache Function responses from
`s-maxage` on its own, the function stores them with the Workers Cache API. The app also limits itself to four live
lookups at a time and to 50 holdings per portfolio. If you need a hard per-visitor rate limit on top of this, both
hosts offer one in their dashboards (Vercel Firewall rules, Cloudflare rate-limiting rules); it is configured there
rather than in this repository.

### The Live view and its function
`/api/intraday?symbol=SPY&interval=5m` returns the latest session's five-minute bars, the last price and the previous
close from Yahoo's chart endpoint. It follows the same rules as `/api/history`: same-origin only, one canonical URL per
ticker with cached redirects for every other spelling, and edge caching through the Workers Cache API on Cloudflare.
While the ticker's session is under way the answer is cached for 60 seconds at the edge (15 in the browser), and for
five minutes once it has closed, so a thousand people watching SPY still cost Yahoo about one request a minute per data
centre. The app asks again about once a minute, only for tickers whose market is open, only while the Live tab is shown
and the browser tab is visible, and never while updates are paused. When every market in the portfolio is closed it
makes no requests until the earliest opening, and failed rounds back off from 2 to 15 minutes.

Yahoo's prices are delayed for many exchanges, often by 15 to 20 minutes outside the US. The app does not guess: it
shows how many minutes behind the clock the newest prices are, measured from their own time stamps.

**Optional real-time quotes.** Set `FINNHUB_API_KEY` on the host (never in the repository) and US stocks and ETFs get
their last price from Finnhub's quote endpoint, which the free plan offers in real time with 60 calls a minute. The key
stays on the server and is sent in a header, not the URL. Without the key, or when Finnhub fails or rate-limits, the
function uses Yahoo alone and nothing else changes. Finnhub's WebSocket was not used because it would put the key in
the browser. Sign up at [finnhub.io/register](https://finnhub.io/register).

### Keeping data fresh
`.github/workflows/refresh-data.yml` re-downloads the snapshot every Friday and commits it, and your host redeploys
automatically. Run `npm run data` to refresh it locally. The refresh is all or nothing: every ticker has to download,
end within the last week, contain only positive prices and be at least as long as the file it replaces, otherwise the
script exits with an error and writes nothing, so a rate-limited run can never ship an empty or truncated dataset.
The workflow then runs the tests before it commits. Its token is handed only to the final push step, dependencies are
installed without lifecycle scripts, and the actions are pinned to commit SHAs that Dependabot keeps current.

## Architecture

```
index.html           landing page (src/landing/)
app/index.html       the app (src/App.tsx)
public/theme.js      sets the light or dark theme before first paint
public/forward.js    forwards old "/#p=..." links to /app/
src/core/            Pure TypeScript, framework-free, unit-tested
  stats.ts           mean/cov/quantiles, Ledoit-Wolf, power iteration, seeded RNG
  series.ts          date alignment, returns, CSV parsing
  csv.ts             RFC 4180 reader and brokerage number formats
  positions.ts       brokerage positions import and weights
  fx.ts              currency conversion through daily USD rates
  coverage.ts        what the price data covers and what alignment left out
  search.ts          ticker search over the bundled symbol directory
  backtest.ts        rebalancing simulator with contributions and costs
  metrics.ts         risk and performance metrics, drawdowns, rolling CAGR
  optimize.ts        FISTA mean-variance solver, max-Sharpe, risk parity, capped-simplex projection
  hrp.ts             Hierarchical Risk Parity and clustering
  regimes.ts         Gaussian HMM (Baum-Welch, forward-backward, Viterbi)
  montecarlo.ts      stationary block bootstrap and the calibrated return adjustment
  covariance.ts      EWMA covariance and constant-correlation shrinkage
  markets.ts         exchange calendars: hours, holidays and early closes from each exchange's rules
  live.ts            today's portfolio value from intraday quotes, price age and the polling schedule
src/components/      React UI (Recharts)
src/lib/compute*.ts  Web Worker that runs the analysis, regime fit and Monte Carlo off the main thread
src/index.css        design tokens for both themes (Tailwind v4)
server/yahoo.ts      shared fetcher and request handler used by both serverless adapters and the dev server
server/intraday.ts   intraday bars and quotes for the Live view, with the optional Finnhub path
server/edgeCache.ts  Workers Cache API wrapper for the Cloudflare adapters
api/                 Vercel adapters
functions/api/       Cloudflare Pages adapter
scripts/fetch-data.ts  snapshot builder (prices and the bundled exchange rates)
scripts/symbols/       ticker directory builder (npm run symbols), sources in docs/DATA.md
scripts/snapshot.ts    checks a refreshed snapshot must pass before it is written
scripts/eval/          walk-forward evaluation harness (npm run eval), see EVALUATION.md
src/data/evaluation/   its committed results, read by the Reliability tab
```

`src/core` has no React dependency. Lift it into your own project if you only need the math.

### Methodology notes
- **Annualization:** 252 trading days. CAGR uses calendar time.
- **Expected returns** for the optimizers are historical means over the selected window. Max-Sharpe is the most
  sensitive to them, which is why the app warns that optimizer backtests are in-sample.
- **Regimes** use smoothed (full-sample) posteriors, so they describe history and are not a trading signal.
- **Trading costs** are charged on the amount traded at each rebalance and on monthly additions, and they are taken
  out of the time-weighted returns, so CAGR, Sharpe, drawdowns and the Monte Carlo all reflect them.
- **Monte Carlo** resamples the portfolio's own historical daily returns in blocks (mean length 21 days). By default
  the returns are first re-centred on a risk-based average (2% plus 0.4 times volatility, less half the variance) and
  re-scaled toward today's volatility for the early part of the horizon; both settings were chosen walk-forward, see
  [EVALUATION.md](EVALUATION.md). A balance
  never goes below zero: with withdrawals, a path that runs out stays empty, and the app reports how often that
  happens and when.

## Contributing
Issues and PRs are welcome. Good first contributions:
- More presets or bundled tickers (`scripts/fetch-data.ts`, `src/lib/state.ts`)
- Factor regression (Fama-French) in a new `src/core/factors.ts`

Please add tests for anything in `src/core`.

## Disclaimer
Riskope is an educational tool, not investment advice. Past performance does not guarantee future results. Price
data comes from Yahoo Finance and is provided as-is.

## License
[MIT](LICENSE)

## Author
Riskope is built by **Murtaza Qureshi**, software solutions developer: full-stack developer, AI/ML engineer and
creative designer.

- GitHub: [I-can-do-everything](https://github.com/I-can-do-everything)
- LinkedIn: [murtaza-qureshi](https://www.linkedin.com/in/murtaza-qureshi/)
- Website: [murtaza-qureshi.vercel.app](https://murtaza-qureshi.vercel.app/)
