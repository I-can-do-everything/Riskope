<div align="center">

# Riskope

**A free, private portfolio and ETF risk lab that runs entirely in your browser.**

Backtest any mix of stocks and ETFs. Find the efficient frontier, allocate with **Hierarchical Risk Parity**, detect
market regimes with a **Hidden Markov Model**, and stress-test your plan with Monte Carlo. No signup, no server-side
storage, no paywall.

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

The tools that answer these are paywalled, need an account, or require Python. Riskope is a static site: your
portfolio never leaves your browser, and you can host your own copy for free in about two minutes.

## Features

| | |
|---|---|
| **Backtesting** | Daily simulation with never, monthly, quarterly or annual rebalancing, monthly contributions, and transaction costs. Returns are time-weighted, so contributions don't inflate performance. |
| **20+ risk metrics** | CAGR, volatility, Sharpe, Sortino, Calmar, max drawdown and duration, historical VaR and CVaR, skew, kurtosis, beta, alpha, tracking error, information ratio, and up/down capture. |
| **Charts** | Growth (log or linear), drawdowns, rolling 1/3/5/10-year returns, calendar-year returns, and risk contribution against capital weight. |
| **Optimizers** | Efficient frontier (long-only, per-asset caps), min variance, max Sharpe, inverse volatility, equal-risk-contribution risk parity, and **Hierarchical Risk Parity**. Apply any of them with one click. |
| **Robust estimation** | Ledoit-Wolf covariance shrinkage, the default, keeps optimizer weights stable. |
| **🧠 ML: HRP** | Agglomerative clustering on correlation distance, then quasi-diagonalization and recursive bisection (López de Prado, 2016), with an interactive dendrogram. |
| **🧠 ML: regime detection** | A Gaussian **Hidden Markov Model** trained in-browser with Baum-Welch EM (k-means++ init, Viterbi decoding) on rolling return and volatility. Shows the current regime, a 1-month Markov forecast, the transition matrix, and how *your* portfolio behaves in each regime. |
| **Monte Carlo** | A stationary block bootstrap of real daily returns keeps fat tails and volatility clustering. Inflation-adjusted fan chart, goal probability, and chance of a real loss. |
| **Correlation** | Diverging heatmap (optionally in cluster order), diversification ratio, effective number of holdings, and effective number of risk bets. |
| **Data** | A bundled snapshot of 47 popular ETFs, stocks and crypto, with daily adjusted closes back to 2003, works offline. **Any other Yahoo Finance ticker** loads live through a tiny serverless function. You can also upload your own CSV. |
| **Shareable** | The whole portfolio and its settings live in the URL hash, so you can send a link. |
| **Export** | Download the daily account value, growth of the portfolio and benchmark, and both drawdowns as CSV for your own spreadsheets. |

<table>
<tr>
<td><img src="docs/optimize.png" alt="Optimizers and HRP dendrogram"/></td>
<td><img src="docs/regimes.png" alt="HMM market regimes"/></td>
</tr>
</table>

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173 (the live-ticker API works in dev too)
npm test           # unit tests for all math and ML
npm run build      # static output in dist/
```

## Deploy (free)

Riskope is a static Vite app plus one optional serverless function (`/api/history`) for live tickers. Both hosts
run that function on their free tiers.

### Vercel
1. Import the repository at [vercel.com/new](https://vercel.com/new). The framework is auto-detected as Vite.
2. Deploy. `api/history.ts` becomes a Vercel Function automatically.

### Cloudflare Pages
1. In **Workers & Pages → Create → Pages → Connect to Git**, pick the repository.
2. Build command `npm run build`, output directory `dist`.
3. Deploy. `functions/api/history.ts` becomes a Pages Function automatically.

Or from the CLI: `npm run build && npx wrangler pages deploy`.

> Without the function (for example on GitHub Pages), everything still works with the 47 bundled assets and CSV uploads.

### Keeping data fresh
`.github/workflows/refresh-data.yml` re-downloads the snapshot every Friday and commits it, and your host redeploys
automatically. Run `npm run data` to refresh it locally.

## Architecture

```
src/core/            Pure TypeScript, framework-free, unit-tested
  stats.ts           mean/cov/quantiles, Ledoit-Wolf, power iteration, seeded RNG
  series.ts          date alignment, returns, CSV parsing
  backtest.ts        rebalancing simulator with contributions and costs
  metrics.ts         risk and performance metrics, drawdowns, rolling CAGR
  optimize.ts        FISTA mean-variance solver, max-Sharpe, risk parity, capped-simplex projection
  hrp.ts             Hierarchical Risk Parity and clustering
  regimes.ts         Gaussian HMM (Baum-Welch, forward-backward, Viterbi)
  montecarlo.ts      stationary block bootstrap
src/components/      React UI (Recharts)
server/yahoo.ts      shared fetcher used by both serverless adapters and the dev server
api/history.ts       Vercel adapter
functions/api/       Cloudflare Pages adapter
scripts/fetch-data.ts  snapshot builder
```

`src/core` has no React dependency. Lift it into your own project if you only need the math.

### Methodology notes
- **Annualization:** 252 trading days. CAGR uses calendar time.
- **Expected returns** for the optimizers are historical means over the selected window. Max-Sharpe is the most
  sensitive to them, which is why the app warns that optimizer backtests are in-sample.
- **Regimes** use smoothed (full-sample) posteriors, so they describe history and are not a trading signal.
- **Monte Carlo** resamples the portfolio's own historical daily returns in blocks (mean length 21 days).

## Contributing
Issues and PRs are welcome. Good first contributions:
- More presets or bundled tickers (`scripts/fetch-data.ts`, `src/lib/state.ts`)
- Factor regression (Fama-French) in a new `src/core/factors.ts`
- Moving heavy computations to a Web Worker

Please add tests for anything in `src/core`.

## Disclaimer
Riskope is an educational tool, not investment advice. Past performance does not guarantee future results. Price
data comes from Yahoo Finance and is provided as-is.

## License
[MIT](LICENSE)
