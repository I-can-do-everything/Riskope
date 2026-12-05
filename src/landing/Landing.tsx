import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Code2 } from 'lucide-react';
import { alignSeries, dayToISO, type PriceSeries } from '../core/series';
import { runBacktest } from '../core/backtest';
import { computeMetrics } from '../core/metrics';
import { loadSeries } from '../lib/data';
import { downsample, pct, signedPct } from '../lib/format';
import { usePalette } from '../lib/palette';
import { AUTHOR, APP_PATH, REPO_URL } from '../lib/site';
import { Legend, Logo, Skeleton } from '../components/ui';
import { EVAL, mcGroup, universeSize } from '../lib/reliability';

// The chart library is the largest part of the bundle; the landing page only loads it once the preview is on screen.
const PreviewChart = lazy(() => import('./PreviewChart'));
import { ThemeToggle } from '../components/ThemeToggle';

const EXAMPLE = `${APP_PATH}#p=VTI:60,BND:40&b=SPY&r=quarterly`;
const link = 'font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-accent';

export function Landing() {
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <a href="/" className="flex shrink-0 items-center gap-2 rounded-md" aria-label="Riskope home">
            <Logo className="h-7 w-7" />
            <span className="text-md font-semibold tracking-tight">Riskope</span>
          </a>
          <nav aria-label="Page sections" className="ml-4 hidden items-center gap-1 md:flex">
            <a href="#how" className="rounded-md px-2 py-1 text-sm text-ink-2 hover:text-ink">
              How it works
            </a>
            <a href="#method" className="rounded-md px-2 py-1 text-sm text-ink-2 hover:text-ink">
              Method and limits
            </a>
            <a href="#evidence" className="rounded-md px-2 py-1 text-sm text-ink-2 hover:text-ink">
              Reliability
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-md px-2 py-1 text-sm text-ink-2 hover:text-ink">
              Source
            </a>
          </nav>
          <div className="flex-1" />
          <ThemeToggle compact />
          <a href={APP_PATH} className="inline-flex h-9 shrink-0 items-center whitespace-pre rounded-md bg-accent px-2.5 text-sm font-medium text-accent-ink hover:bg-accent-hover sm:px-3">
            Open<span className="hidden min-[360px]:inline"> the</span> app
          </a>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <section aria-labelledby="hero-h" className="border-b border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center lg:gap-12">
            <div className="min-w-0">
              <p className="text-sm font-medium text-accent">Portfolio and ETF risk lab, free and open source</p>
              <h1 id="hero-h" className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                See how much risk a portfolio really carries before you commit money to it.
              </h1>
              <p className="mt-4 max-w-xl text-md text-ink-2">
                Riskope backtests any mix of stocks, ETFs and crypto on daily prices going back to 2003. It shows how the mix grew, how far it fell and how long it took to
                recover, which holding is really driving the risk, how other allocations would have done and what range of outcomes is plausible from here. There is no
                account to create, the calculations run in your browser, and only ticker symbols are ever sent anywhere, to look up prices.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a href={APP_PATH} className="inline-flex h-11 items-center gap-2 rounded-md bg-accent px-5 text-base font-medium text-accent-ink hover:bg-accent-hover">
                  Open the app <ArrowRight size={16} aria-hidden />
                </a>
                <a href={EXAMPLE} className="inline-flex h-11 items-center rounded-md border border-line-strong/70 bg-surface px-4 text-base font-medium text-ink hover:border-line-strong hover:bg-surface-2">
                  Try a 60/40 example
                </a>
              </div>
            </div>
            <Preview />
          </div>
        </section>

        <section aria-labelledby="who-h" className="border-b border-line bg-surface">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-12 sm:px-6 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10">
            <h2 id="who-h" className="text-xl font-semibold tracking-tight">
              Who it is for
            </h2>
            <div className="max-w-3xl space-y-4 text-md text-ink-2">
              <p>
                Riskope is for people who hold a handful of funds and want straight answers to plain questions. How bad could a year get? Am I actually diversified, or do
                I own the same thing five times? Is the bond slice really calming things down, or is one stock fund carrying almost all of the risk?
              </p>
              <p>
                It is also useful for students and analysts who want to see methods such as Hierarchical Risk Parity, Ledoit-Wolf shrinkage or a Hidden Markov Model at
                work on real prices without setting up Python. Every number can be traced back to the daily data, and the whole thing can be exported as CSV.
              </p>
            </div>
          </div>
        </section>

        <section id="how" aria-labelledby="how-h" className="scroll-mt-4 border-b border-line">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-14">
            <h2 id="how-h" className="text-xl font-semibold tracking-tight">
              How it works
            </h2>
            <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-14">
              <ol className="space-y-6">
                {[
                  [
                    'Build the portfolio.',
                    'Type the tickers you hold or start from one of eight presets, such as the three-fund portfolio or All Weather, then set the weights with the number fields or sliders.',
                  ],
                  [
                    'Decide how it is managed.',
                    'Pick the benchmark to compare against, the years to test, how often to rebalance, any monthly additions and what each trade costs.',
                  ],
                  [
                    'Read the results.',
                    'The overview puts growth, drawdowns, rolling returns and more than twenty statistics next to the benchmark. Four more views each answer one further question.',
                  ],
                  [
                    'Keep it or share it.',
                    'The whole setup lives in the page address, so a bookmark or a copied link brings back exactly what you saw. The daily results download as a CSV file.',
                  ],
                ].map(([t, d], i) => (
                  <li key={t} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3">
                    <span aria-hidden className="num flex h-8 w-8 items-center justify-center rounded-md border border-line-strong/60 text-sm font-medium text-ink">
                      {i + 1}
                    </span>
                    <p className="pt-1 text-md text-ink-2">
                      <span className="font-medium text-ink">{t}</span> {d}
                    </p>
                  </li>
                ))}
              </ol>
              <div className="rounded-lg border border-line bg-surface">
                <h3 className="border-b border-line px-5 py-3 text-base font-semibold">What each view answers</h3>
                <dl className="divide-y divide-line">
                  {[
                    ['Overview', 'How did this mix grow, how deep were its falls, and how does it compare with the benchmark year by year?'],
                    ['Live', 'What is the portfolio worth today, which holdings are moving it, and which of their markets are open right now?'],
                    ['Optimize', 'Would minimum variance, risk parity, HRP or max Sharpe have done better, and what weights would they choose?'],
                    ['Regimes', 'Which calm or turbulent spell is the market in, and how did your mix behave in each kind of market?'],
                    ['Monte Carlo', 'Given its past daily returns, what range of values could the portfolio reach, and how likely is your goal?'],
                    ['Correlation', 'Which holdings move together, and how many independent bets does the portfolio really make?'],
                  ].map(([k, v]) => (
                    <div key={k} className="grid gap-1 px-5 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-4">
                      <dt className="text-base font-medium text-ink">{k}</dt>
                      <dd className="text-base text-ink-2">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </section>

        <section id="method" aria-labelledby="method-h" className="scroll-mt-4 border-b border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-14">
            <h2 id="method-h" className="text-xl font-semibold tracking-tight">
              Method and limits
            </h2>
            <div className="mt-6 grid gap-8 text-md text-ink-2 lg:grid-cols-2 lg:gap-14">
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-ink">How the numbers are made</h3>
                <p>
                  Prices are adjusted daily closes from Yahoo Finance, so dividends are reinvested and fund fees are already inside the price. Forty-seven popular funds,
                  stocks and coins ship with the site as a weekly snapshot, and any other ticker is fetched live through a small serverless function. Returns are
                  time-weighted and annualized over 252 trading days.
                </p>
                <p>
                  Covariance is estimated with Ledoit-Wolf shrinkage by default, with a recent-weighted estimate as an option. Hierarchical Risk Parity follows López de
                  Prado (2016), the regime model is a Gaussian Hidden Markov Model fitted with Baum-Welch, and Monte Carlo resamples blocks of real daily returns with a
                  mean length of 21 days, centred by default on a return set by each portfolio's volatility rather than its own lucky or unlucky past.
                </p>
              </div>
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-ink">What they cannot tell you</h3>
                <p>
                  Everything here is history. The optimizers are fitted and tested on the same period, so their results flatter them. Regime labels use the full sample, so
                  they describe the past rather than give a trading signal, and the Monte Carlo assumes the future draws from the same pool of days as the past.
                </p>
                <p>
                  The bundled list holds funds that are popular today, which favours survivors, and taxes are not modelled. Riskope is an educational tool and not
                  investment advice.
                </p>
              </div>
            </div>
          </div>
        </section>

        <Evidence />

        <section aria-labelledby="start-h">
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="start-h" className="text-xl font-semibold tracking-tight">
                Start with the portfolio you already hold.
              </h2>
              <p className="mt-1 text-md text-ink-2">It takes about a minute to enter, and the link you get keeps it for next time.</p>
            </div>
            <a href={APP_PATH} className="inline-flex h-11 w-fit shrink-0 items-center gap-2 rounded-md bg-accent px-5 text-base font-medium text-accent-ink hover:bg-accent-hover">
              Open the app <ArrowRight size={16} aria-hidden />
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-ink-2 sm:px-6 md:flex-row md:items-center md:justify-between">
          <p className="max-w-2xl">
            Built by{' '}
            <a href={AUTHOR.site} target="_blank" rel="noreferrer" className={link}>
              {AUTHOR.name}
            </a>
            , software solutions developer: full-stack developer, AI/ML engineer and creative designer. Find Murtaza on{' '}
            <a href={AUTHOR.github} target="_blank" rel="noreferrer" className={link}>
              GitHub
            </a>{' '}
            and{' '}
            <a href={AUTHOR.linkedin} target="_blank" rel="noreferrer" className={link}>
              LinkedIn
            </a>
            .
          </p>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 text-ink-2 hover:text-ink">
            <Code2 size={16} aria-hidden /> Source code, MIT licence
          </a>
        </div>
      </footer>
    </div>
  );
}

/**
 * A real, small slice of the app: the Classic 60/40 preset against SPY, computed
 * in the browser from the bundled snapshot with the same engine the app uses.
 */
function Preview() {
  const C = usePalette();
  const P = C.series[0];
  const B = C.series[1];
  const [data, setData] = useState<PriceSeries[] | null>(null);
  const [error, setError] = useState(false);
  const fig = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = fig.current;
    if (!el || typeof IntersectionObserver === 'undefined') return setVisible(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setVisible(true), io.disconnect()), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    Promise.all(['VTI', 'BND', 'SPY'].map(loadSeries))
      .then(setData)
      .catch(() => setError(true));
  }, []);

  const r = useMemo(() => {
    if (!data) return null;
    const aligned = alignSeries(data);
    const port = { symbols: ['VTI', 'BND'], days: aligned.days, prices: aligned.prices.map((p) => p.slice(0, 2)) };
    const bt = runBacktest({ aligned: port, weights: [0.6, 0.4], rebalance: 'quarterly', initial: 10000 });
    const spy = aligned.prices.map((p) => p[2]);
    const spyRet = spy.slice(1).map((p, i) => p / spy[i] - 1);
    const mp = computeMetrics(bt.returns, aligned.days, { riskFree: 0.02, benchmark: spyRet });
    const mb = computeMetrics(spyRet, aligned.days, { riskFree: 0.02 });
    const rows = downsample(
      aligned.days.map((d, i) => ({ d, p: bt.index[i] * 10000, b: (spy[i] / spy[0]) * 10000 })),
      400,
    );
    return { rows, mp, mb, from: dayToISO(aligned.days[0]), to: dayToISO(aligned.days[aligned.days.length - 1]) };
  }, [data]);

  return (
    <figure ref={fig} className="min-w-0 rounded-lg border border-line bg-surface p-4 sm:p-5" aria-labelledby="preview-h">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="preview-h" className="text-base font-semibold">
          Classic 60/40 against SPY
        </h2>
        <span className="num text-xs text-ink-2">{r ? `${r.from} to ${r.to}` : 'Loading data'}</span>
      </div>
      {error ? (
        <p className="mt-4 rounded-md border border-line bg-surface-2 p-4 text-sm text-ink-2">
          The preview could not load the bundled price data. The app works the same way; open it to run your own portfolio.
        </p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
            {[
              ['CAGR', r && pct(r.mp.cagr), r && `SPY ${pct(r.mb.cagr)}`],
              ['Volatility', r && pct(r.mp.volatility), r && `SPY ${pct(r.mb.volatility)}`],
              ['Max drawdown', r && pct(r.mp.maxDrawdown), r && `SPY ${pct(r.mb.maxDrawdown)}`],
              ['Worst year', r && signedPct(r.mp.worstYear), r && `SPY ${signedPct(r.mb.worstYear)}`],
            ].map(([k, v, s]) => (
              <div key={k as string} className="min-w-0">
                <dt className="text-xs text-ink-2">{k}</dt>
                <dd className="num mt-0.5 text-lg font-medium">{v ?? <Skeleton className="mt-1 h-6 w-16" />}</dd>
                <dd className="num text-xs text-ink-3">{s ?? <Skeleton className="mt-1 h-3 w-14" />}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4">
            <Legend items={[{ color: P, label: '60% VTI, 40% BND, rebalanced quarterly' }, { color: B, label: 'SPY' }]} />
          </div>
          <div className="mt-2 h-56 min-w-0" aria-hidden>
            {r ? (
              visible ? (
                <Suspense fallback={<Skeleton className="h-full w-full" />}>
                  <PreviewChart rows={r.rows} P={P} B={B} />
                </Suspense>
              ) : (
                <Skeleton className="h-full w-full" />
              )
            ) : (
              <Skeleton className="h-full w-full" />
            )}
          </div>
        </>
      )}
      <figcaption className="mt-3 text-sm text-ink-2">
        {r ? (
          <>
            Growth of $10,000 on a log scale. {r.mp.cagr < r.mb.cagr ? 'The 60/40 mix gave up some return' : 'The 60/40 mix kept pace on return'} and its worst fall was{' '}
            {pct(r.mp.maxDrawdown, 0)}, against {pct(r.mb.maxDrawdown, 0)} for SPY.{' '}
          </>
        ) : null}
        This is the app's own engine running on the bundled price snapshot in your browser, not a picture.
      </figcaption>
    </figure>
  );
}

/** What the walk-forward evaluation found, with the numbers from the committed results. */
function Evidence() {
  const mc = EVAL.montecarlo.test;
  const cov = EVAL.covariance.test;
  const al = EVAL.allocation.results.lw.all;
  const rg = EVAL.regimes.configs.k3w21.test;
  const rows: [string, string, string][] = [
    [
      'Monte Carlo',
      pct(mc.calibrated.cover90, 0),
      `of one-year outcomes landed inside the 90% band, across ${mc.calibrated.n.toLocaleString()} forecasts made from 2014 on with only the data available at the time. Resampling the past as it was gave ${pct(mc.app.cover90, 0)}, and only ${pct(EVAL.montecarlo.validation.app.cover90, 0)} in the years around 2008. For the preset portfolios alone the band held ${pct(mcGroup.portfolios?.calibrated.cover90, 0)}, and the stocks tested are companies that are large today, which flatters every method.`,
    ],
    [
      'Risk estimates',
      pct((cov.lw.assetQlike - cov.ewmacc.assetQlike) / cov.lw.assetQlike, 0),
      'less error in next-month volatility forecasts when recent days count more, so the app now offers a Recent estimate. For choosing weights it was worse, while the shrunk full-history estimate and the raw sample came out nearly level; the shrunk one remains the default.',
    ],
    [
      'Optimizers',
      `${al.maxsharpe.inSampleSharpe?.toFixed(2)} to ${al.maxsharpe.sharpe.toFixed(2)}`,
      `is how far max Sharpe's ratio fell from backtest to unseen data across ${al.maxsharpe.universes} portfolios. No method beat plain equal weight on Sharpe in most of them, though minimum variance and HRP did cut volatility and drawdowns as designed.`,
    ],
    [
      'Regimes',
      `${rg.spearman.regimeLabel.toFixed(2)} vs ${rg.spearman.trailing21d.toFixed(2)}`,
      "is the rank correlation with next month's volatility for the regime label and for last month's volatility. The regimes describe the market's mood well, but they are not a better forecast.",
    ],
  ];
  return (
    <section id="evidence" aria-labelledby="evidence-h" className="scroll-mt-4 border-b border-line">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-14">
        <h2 id="evidence-h" className="text-xl font-semibold tracking-tight">
          How reliable it is
        </h2>
        <p className="mt-2 max-w-3xl text-md text-ink-2">
          Every method was replayed on {universeSize} stocks, funds, bonds, commodities and coins from {EVAL.universe.period[0].slice(0, 4)} on, rebuilding each forecast from
          the data that existed on its date. Settings were chosen on the years up to 2013 and judged on the years since, which they never saw.
        </p>
        <dl className="mt-6 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2">
          {rows.map(([k, v, d]) => (
            <div key={k} className="bg-surface px-5 py-4">
              <dt className="text-sm font-medium text-ink-2">{k}</dt>
              <dd className="mt-1">
                <span className="num text-xl font-semibold text-ink">{v}</span> <span className="text-base text-ink-2">{d}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-md text-ink-2">
          <a className={link} href={`${APP_PATH}#tab=reliability`}>
            See every table in the app
          </a>{' '}
          or read the method in{' '}
          <a className={link} href={`${REPO_URL}/blob/main/EVALUATION.md`}>
            EVALUATION.md
          </a>
          .
        </p>
      </div>
    </section>
  );
}
