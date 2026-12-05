import type { CSSProperties } from 'react';
import { ThemeToggle } from '../components/ThemeToggle';
import { Logo } from '../components/ui';
import { EVAL, mcGroup, universeSize } from '../lib/reliability';
import { MINUS, money, pct } from '../lib/format';
import { AUTHOR, APP_PATH, REPO_URL } from '../lib/site';
import { DrawdownChart, Edge, Ridgelines, heroSummary, monthYear, pctText } from './charts';
import figures from './figures.json';

const isoDay = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86400000;
const EXAMPLE = `${APP_PATH}#p=VTI:60,BND:40&b=SPY&r=quarterly`;
const wrap = 'mx-auto w-full max-w-[1440px] px-6 md:px-16';
const g12 = 'grid grid-cols-1 gap-y-6 md:grid-cols-12 md:gap-x-8';
const btn = 'inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-md bg-brand px-4 text-base font-medium text-on-brand transition-colors hover:bg-brand-hover';

const Ext = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className="shrink-0">
    <path d="M3.5 2.5h6v6M9.5 2.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
);
const NewTab = () => <span className="sr-only"> (opens in a new tab)</span>;

export function Landing() {
  const s = figures.sixty;
  const awFrom = monthYear(isoDay(figures.allWeather.from));
  const awTo = monthYear(isoDay(figures.allWeather.to));
  return (
    <div className="flex min-h-screen flex-col text-body">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className={`${wrap} flex h-16 items-center gap-4 md:h-20 md:gap-10 lg:max-xl:gap-6`}>
        <a href="/" className="flex shrink-0 items-center gap-3 rounded-md" aria-label="Riskope home">
          <Logo className="h-7 w-7" />
          <span className="serif text-2xl font-semibold leading-6 tracking-[-0.01em]">Riskope</span>
        </a>
        <nav aria-label="Page sections" className="hidden items-center gap-6 whitespace-nowrap text-base text-ink-2 lg:flex xl:gap-8">
          <a href="#views" className="hover:text-ink">
            What it answers
          </a>
          <a href="#reliability" className="hover:text-ink">
            How reliable it is
          </a>
          <a href="#method" className="hover:text-ink">
            Method and limits
          </a>
          {/* The footer links the source too, so the bar drops it where four links would crowd it. */}
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-ink max-xl:hidden">
            Source
            <NewTab />
          </a>
        </nav>
        <span className="flex-1" />
        <ThemeToggle />
        <a href={APP_PATH} className={btn}>
          Open the lab
        </a>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {/* ------------------------------------------------------------ hero */}
        <section className={`${wrap} pt-8 md:pt-20`} aria-labelledby="hero-h">
          <p className="kicker text-brand">Portfolio and ETF risk lab, free and open source</p>
          <div className={g12}>
            <h1 id="hero-h" className="serif mt-4 text-[3rem]/[3.25rem] tracking-[-0.025em] md:col-span-11 md:mt-6 md:text-hero">
              How far can your portfolio fall? <span className="text-ink-3">Find out before the market shows you.</span>
            </h1>
          </div>
          <div className={`${g12} mt-8 gap-y-12 md:mt-14 md:items-end`}>
            <div className="md:col-span-6 lg:col-span-5">
              <p className="text-ink-2">
                Riskope backtests any mix of stocks, ETFs and crypto on daily prices back to {figures.earliest.slice(0, 4)}. It shows how far the mix fell, how long it took to
                recover, which holding carried the risk and what range of outcomes is plausible from here. There is no account, and the calculations run in your browser.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <a href={APP_PATH} className={btn}>
                  Open the lab
                </a>
                <a href={EXAMPLE} className="link arrow text-base">
                  Try a 60/40 example
                </a>
              </div>
            </div>
            <section aria-labelledby="desk-h" className="md:col-span-6 lg:col-span-5 lg:col-start-8">
              <h2 id="desk-h" className="num flex justify-between gap-4 pb-3 text-xs uppercase leading-4 text-ink-3 shadow-[inset_0_-1px_0_var(--ink)]">
                <span>Classic 60/40 against SPY</span>
                <span>
                  {s.from.slice(0, 4)} to {s.to.slice(0, 4)}
                </span>
              </h2>
              <table className="w-full text-base">
                <thead>
                  <tr className="h-8 text-xs text-ink-3">
                    <th scope="col" className="text-left font-normal">
                      Measure
                    </th>
                    <th scope="col" className="text-right font-normal">
                      60/40
                    </th>
                    <th scope="col" className="w-22 text-right font-normal">
                      SPY
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Annual return', s.p.cagr, s.b.cagr],
                      ['Volatility', s.p.vol, s.b.vol],
                      ['Deepest fall', s.p.mdd, s.b.mdd],
                      ['Worst calendar year', s.p.worst, s.b.worst],
                    ] as const
                  ).map(([k, p, b]) => (
                    <tr key={k} className="h-10 rule-b">
                      <th scope="row" className="text-left font-normal text-ink-2">
                        {k}
                      </th>
                      <td className="num text-right text-ink">{pct(p)}</td>
                      <td className="num text-right text-ink-3">{pct(b)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          <figure className="mt-14 md:mt-20" aria-labelledby="fig-h">
            <div className="flex flex-col gap-2 pb-4 md:flex-row md:items-baseline md:justify-between">
              <h2 id="fig-h" className="text-base font-medium">
                Distance below the previous high, every week since {monthYear(s.hero[0][0])}
              </h2>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink-2">
                <span className="key" style={{ '--c': 'var(--s1)' } as CSSProperties}>
                  60% VTI, 40% BND, rebalanced quarterly
                </span>
                <span className="key" style={{ '--c': 'var(--s2)' } as CSSProperties}>
                  SPY
                </span>
              </div>
            </div>
            <div role="img" aria-label={heroSummary()}>
              <div className="hidden md:block">
                <DrawdownChart w={1312} h={360} padL={48} padR={8} padT={8} padB={32} everyYears={2} label={[0, 1, 2, 3]} />
              </div>
              <div className="md:hidden">
                <DrawdownChart w={342} h={240} padL={40} padR={4} padT={8} padB={28} everyYears={6} label={[0]} compact />
              </div>
            </div>
            <figcaption className="mt-4 max-w-[45rem] text-xs text-ink-3">
              Drawn from the bundled daily prices by the same engine the lab uses. Dividends are reinvested and fund fees are already inside the price.
            </figcaption>
          </figure>
        </section>

        {/* ------------------------------------------------------------ product */}
        <section aria-labelledby="prod-h" className="mt-20 bg-[linear-gradient(var(--paper-2)_0_62%,var(--paper)_62%)] pt-16 md:mt-32 md:pt-24">
          <div className={wrap}>
            <div className={`${g12} md:items-end`}>
              <h2 id="prod-h" className="serif text-[2.25rem]/10 tracking-[-0.025em] md:col-span-7 md:text-h2 lg:col-span-6">
                One portfolio on the desk, and every number traced to the daily data.
              </h2>
              <p className="text-ink-2 md:col-span-5 md:col-start-8">
                Type the funds you hold and their weights. Growth, drawdowns, where the risk comes from and more than twenty statistics sit next to the benchmark you choose,
                and the whole setup lives in a link you can keep or send.
              </p>
            </div>
            <div className="mt-10 overflow-hidden rounded-xl bg-paper-3 shadow-[var(--shadow-frame)] md:mt-14">
              <div className="flex h-10 items-center gap-4 px-4 rule-b" aria-hidden>
                <span className="flex gap-2">
                  {[0, 1, 2].map((i) => (
                    <i key={i} className="h-2.5 w-2.5 rounded-full shadow-[inset_0_0_0_1px_var(--rule-2)]" />
                  ))}
                </span>
                <span className="num mx-auto hidden rounded-md bg-paper-2 px-4 py-1 text-[12px] leading-4 text-ink-3 sm:block">/app/#p=VTI:30,TLT:40,IEF:15,GLD:7.5,DBC:7.5&amp;b=SPY</span>
              </div>
              <a href={APP_PATH} className="block focus-visible:outline-offset-[-4px]" aria-label="Open the lab with the All Weather portfolio">
                <img
                  className="shot-light h-auto w-full"
                  src="/landing/app-light.webp"
                  width={1440}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  alt="The Riskope lab with the All Weather portfolio against SPY: final balance, annual return, volatility, deepest fall and Sharpe ratio above the growth and drawdown charts."
                />
                <img
                  className="shot-dark h-auto w-full"
                  src="/landing/app-dark.webp"
                  width={1440}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  alt="The Riskope lab in the dark theme with the All Weather portfolio against SPY: final balance, annual return, volatility, deepest fall and Sharpe ratio above the growth and drawdown charts."
                />
              </a>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------ the six views */}
        <Views awFrom={awFrom} awTo={awTo} />

        {/* ------------------------------------------------------------ band */}
        <Band />

        {/* ------------------------------------------------------------ reliability */}
        <Reliability />

        {/* ------------------------------------------------------------ method */}
        <section id="method" aria-labelledby="method-h" className={`${wrap} scroll-mt-4 pt-20 md:pt-32`}>
          <div className={g12}>
            <div className="md:col-span-5">
              <h2 id="method-h" className="serif text-[2.25rem]/10 tracking-[-0.025em] md:text-h2">
                Method, and what it cannot tell you.
              </h2>
              <p className="mt-6 text-ink-2">
                Everything here is history. The optimizers are fitted and tested on the same years, so their results flatter them. Regime labels use the full sample, so they
                describe the past rather than give a trading signal, and the Monte Carlo assumes the future draws from the same pool of days as the past.
              </p>
              <p className="mt-6 text-ink-2">
                The bundled list holds funds that are popular today, which favours survivors, and taxes are not modelled. Riskope is an educational tool and not investment
                advice.
              </p>
            </div>
            <dl className="text-base shadow-[inset_0_1px_0_var(--ink)] md:col-span-6 md:col-start-7">
              {[
                ['Prices', 'Adjusted daily closes from Yahoo Finance, with dividends reinvested'],
                ['History', `Daily, back to ${figures.earliest.slice(0, 4)} for most funds`],
                ['Bundled', `${figures.bundled} funds, stocks and coins, refreshed every Friday`],
                ['Other tickers', 'Looked up live through a small server function'],
                ['Returns', 'Time-weighted, annualized over 252 trading days'],
                ['Covariance', 'Ledoit-Wolf shrinkage by default, a recent-weighted estimate as an option'],
                ['Allocation', 'Hierarchical Risk Parity, risk parity, minimum variance, max Sharpe'],
                ['Regimes', 'Gaussian Hidden Markov Model fitted with Baum-Welch'],
                ['Monte Carlo', 'Stationary block bootstrap, blocks of 21 days on average'],
                ['Your data', 'Stays in your browser. There is no account.'],
              ].map(([k, v]) => (
                <div key={k} className="grid gap-0 py-3 rule-b md:grid-cols-[8.5rem_minmax(0,1fr)] md:gap-6">
                  <dt className="text-ink-3">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ------------------------------------------------------------ closing */}
        <section aria-labelledby="close-h" className={`${wrap} py-20 md:pb-24 md:pt-32`}>
          <div className={`${g12} pt-16 shadow-[inset_0_1px_0_var(--rule-2)]`}>
            <h2 id="close-h" className="serif text-[2.75rem]/[3rem] tracking-[-0.03em] md:col-span-8 md:text-close">
              Start with the portfolio you already hold.
            </h2>
            <div className="md:col-span-4 md:self-end">
              <p className="text-ink-2">It takes about a minute to enter, nothing is stored on a server, and the link you get brings it back next time.</p>
              <a href={APP_PATH} className={`${btn} mt-6`}>
                Open the lab
              </a>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

/* ------------------------------------------------------------------ six views */

function Views({ awFrom, awTo }: { awFrom: string; awTo: string }) {
  const w = figures.allWeather;
  const bonds = new Set(['TLT', 'IEF', 'BND', 'AGG', 'SHY', 'LQD']);
  const rows: [string, string, string, string, string][] = [
    ['Overview', 'overview', 'How far did it fall, and how long did it take to come back?', pctText(w.mdd, 1), `The deepest fall of the All Weather mix since ${w.from.slice(0, 4)}, against ${pctText(w.benchMdd, 1)} for SPY.`],
    [
      'Live',
      'live',
      'What is it worth right now, and which holding is moving it?',
      String(figures.exchanges),
      'Stock exchanges whose hours and holidays the Live view follows, plus crypto and currencies, with the delay of every price stated.',
    ],
    [
      'Optimize',
      'optimize',
      'Which allocation would have been steadier?',
      pct(w.hrp.weight, 0),
      `The share Hierarchical Risk Parity gives ${w.hrp.symbol}${w.hrp.symbol === w.hrp.calmest ? ', the calmest of the five holdings' : ''}.`,
    ],
    ['Regimes', 'regimes', 'How does the mix behave when markets turn rough?', pct(w.regimes.roughVol), `Its volatility in ${w.regimes.rough.toLowerCase()} spells, against ${pct(w.regimes.calmVol)} in ${w.regimes.calm.toLowerCase()} ones.`],
    [
      'Monte Carlo',
      'montecarlo',
      'What range of outcomes is plausible from here?',
      money(w.mc.median),
      `The median value of ${money(w.mc.initial)} after ${w.mc.years} years, in today’s money with inflation at ${w.mc.inflation}%.`,
    ],
    [
      'Correlation',
      'correlation',
      'Am I diversified, or do I own the same thing twice?',
      w.corr.r.toFixed(2),
      `How closely ${w.corr.a} and ${w.corr.b} moved together.${bonds.has(w.corr.a) && bonds.has(w.corr.b) && w.corr.r > 0.8 ? ' Two bond funds, nearly one bet.' : ''}`,
    ],
  ];
  return (
    <section id="views" aria-labelledby="qs-h" className="mx-auto w-full max-w-[1440px] scroll-mt-4 px-6 pt-20 md:px-16 md:pt-32">
      <p className="kicker text-brand">Six views</p>
      <div className="grid grid-cols-1 md:grid-cols-12 md:gap-x-8">
        <h2 id="qs-h" className="serif mt-4 text-[2.25rem]/10 tracking-[-0.025em] md:col-span-9 md:mt-6 md:text-h2 lg:col-span-8">
          The questions a holder should be able to answer, each with a number you can check.
        </h2>
      </div>
      <ol className="mt-8 md:mt-16">
        {rows.map(([view, tab, q, fig, cap], i) => (
          <li
            key={view}
            className="grid grid-cols-1 gap-y-2 py-6 shadow-[inset_0_1px_0_var(--rule-2)] last:shadow-[inset_0_1px_0_var(--rule-2),inset_0_-1px_0_var(--rule-2)] md:grid-cols-12 md:items-start md:gap-x-8 md:py-8"
          >
            <span className="num hidden text-xs leading-10 text-ink-3 md:block">{String(i + 1).padStart(2, '0')}</span>
            <a href={`${APP_PATH}#tab=${tab}`} className="link w-fit text-xs font-medium leading-4 text-ink-2 md:col-span-2 md:leading-10">
              {view}
            </a>
            <h3 className="serif text-2xl/8 tracking-[-0.015em] md:col-span-5 md:text-q">{q}</h3>
            <div className="mt-2 md:col-span-4 md:mt-0">
              <p className="fig text-[2.5rem] leading-10 md:text-[3.5rem] md:leading-[3.5rem]">{fig}</p>
              <p className="mt-2 text-base text-ink-2">{cap}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-ink-3">
        Figures for the All Weather mix of {w.symbols.slice(0, -1).join(', ')} and {w.symbols[w.symbols.length - 1]} against SPY, {awFrom} to {awTo}, computed with the lab’s
        default settings. Each view name opens it in the lab.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ band */

const FUND: Record<string, [string, boolean]> = {
  SPY: ['the S&P 500 fund', false],
  QQQ: ['the Nasdaq-100 fund', false],
  IWM: ['small US companies', true],
  EFA: ['developed markets abroad', true],
  VWO: ['emerging markets', true],
  VNQ: ['property', false],
  XLF: ['the bank fund', false],
  XLE: ['the energy fund', false],
  GLD: ['gold', false],
  TLT: ['long Treasuries', true],
  IEF: ['mid-term Treasuries', true],
  DBC: ['commodities', true],
  HYG: ['high-yield bonds', true],
  LQD: ['corporate bonds', true],
  XLK: ['the tech fund', false],
  XLU: ['utilities', true],
};
const years = (d: number) => {
  const y = d / 365.25;
  return y >= 2 ? `${Math.round(y)} years` : `${Math.round(y * 12)} months`;
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function Band() {
  const R = figures.ridges;
  const back = R.filter((r) => r.recovered != null) as (typeof R[number] & { recovered: number })[];
  const deep = back.filter((r) => r.mdd <= -0.3);
  const fast = deep.reduce((b, r) => (r.recovered - r.low < b.recovered - b.low ? r : b), deep[0]);
  const slow = back.reduce((b, r) => (r.recovered - r.low > b.recovered - b.low ? r : b), back[0]);
  const under = R.filter((r) => r.recovered == null).sort((a, b) => a.lastHigh - b.lastHigh);
  const name = (r: { s: string }) => FUND[r.s]?.[0] ?? r.s;
  const plural = (r: { s: string }) => FUND[r.s]?.[1] ?? false;
  const yearOf = (d: number) => new Date(d * 86400000).getUTCFullYear();
  const sentence = [
    fast && `${cap(name(fast))} ${plural(fast) ? 'were' : 'was'} back at ${plural(fast) ? 'their' : 'its'} high ${years(fast.recovered - fast.low)} after a ${pctText(-fast.mdd)} fall`,
    slow && `${name(slow)} took ${years(slow.recovered - slow.low)} to recover from ${yearOf(slow.low)}`,
    under[0] && `${name(under[0])} ${plural(under[0]) ? 'have' : 'has'} not seen ${plural(under[0]) ? 'their' : 'its'} ${yearOf(under[0].lastHigh)} high since`,
  ].filter(Boolean) as string[];
  const text = sentence.length > 1 ? `${sentence.slice(0, -1).join(', ')} and ${sentence[sentence.length - 1]}.` : `${sentence[0]}.`;

  return (
    <section aria-labelledby="band-h" className="mt-20 bg-band py-20 text-band-ink md:mt-32 md:py-32">
      <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-y-12 px-6 md:grid-cols-12 md:items-center md:gap-x-8 md:px-16">
        <div className="md:col-span-5">
          <p className="kicker text-band-ink-2">Sixteen funds since 2007</p>
          <h2 id="band-h" className="serif mt-6 text-[2.25rem]/10 tracking-[-0.025em] md:text-h2">
            Everything falls. What matters is how far, for how long, and what fell with it.
          </h2>
          <p className="mt-6 text-band-ink-2">Each line is one fund’s distance below its previous high since 2007. {cap(text)}</p>
          <p className="mt-6 text-band-ink-2">Riskope draws the same picture for your own mix, with the benchmark beside it.</p>
          <a href={APP_PATH} className="arrow mt-8 inline-block text-base text-band-ink underline decoration-band-ink-2 underline-offset-4 hover:decoration-band-ink">
            See your own drawdowns
          </a>
        </div>
        <figure className="w-full md:col-span-7 md:max-w-[45rem] md:justify-self-end">
          <div role="img" aria-label={`Ridgeline chart of sixteen funds' distance below their previous high since 2007. The shallowest deepest fall was ${R.reduce((b, r) => (r.mdd > b.mdd ? r : b)).s} at ${pctText(R.reduce((b, r) => (r.mdd > b.mdd ? r : b)).mdd)}, the deepest ${R.reduce((b, r) => (r.mdd < b.mdd ? r : b)).s} at ${pctText(R.reduce((b, r) => (r.mdd < b.mdd ? r : b)).mdd)}.`}>
            <div className="hidden md:block">
              <Ridgelines w={720} rowGap={40} amp={60} padL={56} padR={56} padT={16} />
            </div>
            <div className="md:hidden">
              <Ridgelines w={342} rowGap={32} amp={40} padL={44} padR={40} padT={12} />
            </div>
          </div>
          <figcaption className="mt-6 text-xs text-band-ink-2 md:text-right">
            Dots mark each fund’s deepest fall, given at right. Four-week lows of adjusted daily closes, January 2007 to {monthYear(isoDay(figures.to))}, shallowest at the top.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ reliability */

function Reliability() {
  const mc = EVAL.montecarlo.test;
  const cov = EVAL.covariance.test;
  const al = EVAL.allocation.results.lw.all;
  const rg = EVAL.regimes.configs.k3w21.test;
  const rows: [string, string, string][] = [
    [
      'Monte Carlo',
      pct(mc.calibrated.cover90, 0),
      `of one-year outcomes landed inside the 90% band, across ${mc.calibrated.n.toLocaleString('en-US')} forecasts made from 2014 on with only the data available at the time. For the preset portfolios alone the band held ${pct(mcGroup.portfolios?.calibrated.cover90, 0)}, a little too narrow.`,
    ],
    [
      'Risk estimates',
      pct((cov.lw.assetQlike - cov.ewmacc.assetQlike) / cov.lw.assetQlike, 0),
      'less error in next-month volatility forecasts when recent days count more, so the lab offers a Recent estimate. For choosing weights it did worse, so the shrunk full-history estimate stays the default.',
    ],
    [
      'Optimizers',
      `${al.maxsharpe.inSampleSharpe?.toFixed(2)} to ${al.maxsharpe.sharpe.toFixed(2)}`,
      `is how far max Sharpe’s ratio fell from backtest to unseen data across ${al.maxsharpe.universes} portfolios. No method beat plain equal weight on Sharpe in most of them, though minimum variance and HRP did cut volatility as designed.`,
    ],
    [
      'Regimes',
      `${rg.spearman.regimeLabel.toFixed(2)} and ${rg.spearman.trailing21d.toFixed(2)}`,
      "are the rank correlations with next month’s volatility for the regime label and for last month’s volatility alone. The regimes describe the market’s mood well, but they are not a better forecast.",
    ],
  ];
  return (
    <section id="reliability" aria-labelledby="rel-h" className="mx-auto w-full max-w-[1440px] scroll-mt-4 px-6 pt-20 md:px-16 md:pt-32">
      <div className="grid grid-cols-1 gap-y-8 md:grid-cols-12 md:gap-x-8">
        <div className="md:col-span-5">
          <h2 id="rel-h" className="serif text-[2.25rem]/10 tracking-[-0.025em] md:text-h2">
            How reliable it is, tested on years it never saw.
          </h2>
          <p className="mt-6 text-ink-2">
            Every method was replayed on {universeSize} stocks, funds, bonds, commodities and coins from {EVAL.universe.period[0].slice(0, 4)} on, rebuilding each forecast from
            the data that existed on its date. Settings were chosen on the years up to 2013 and judged on the years since.
          </p>
          <p className="mt-6 text-base">
            <a className="link arrow" href={`${APP_PATH}#tab=reliability`}>
              Every table in the lab
            </a>
          </p>
          <p className="mt-3 text-base">
            <a className="link" href={`${REPO_URL}/blob/main/EVALUATION.md`} target="_blank" rel="noreferrer">
              The full method in EVALUATION.md
              <NewTab />
            </a>
          </p>
        </div>
        <dl className="md:col-span-6 md:col-start-7">
          {rows.map(([k, v, d]) => (
            <div key={k} className="grid gap-x-6 gap-y-2 py-6 shadow-[inset_0_1px_0_var(--rule-2)] last:shadow-[inset_0_1px_0_var(--rule-2),inset_0_-1px_0_var(--rule-2)] md:grid-cols-[8.5rem_minmax(0,1fr)]">
              <dt className="text-xs font-medium leading-6 text-ink-2">{k}</dt>
              <dd>
                <span className="fig block text-q">{v.replace('-', MINUS)}</span>
                <span className="mt-2 block text-base text-ink-2">{d}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ footer */

function Footer() {
  const link = 'inline-flex items-center gap-2 hover:text-foot-ink hover:underline hover:underline-offset-4';
  return (
    <footer className="relative bg-foot pb-10 pt-32 text-foot-ink md:pt-52">
      <Edge w={1440} h={112} />
      <p className="num absolute right-16 top-32 hidden text-[12px] leading-4 text-foot-ink-2 md:block">
        The edge above is SPY’s distance below its previous high, 2007 to {figures.to.slice(0, 4)}.
      </p>
      <div className="mx-auto w-full max-w-[1440px] px-6 md:px-16">
        <div className="grid grid-cols-1 gap-y-12 md:grid-cols-12 md:items-start md:gap-x-8">
          <div className="md:col-span-5">
            <a href="/" className="flex w-fit items-center gap-3 rounded-md" aria-label="Riskope home">
              <Logo className="h-10 w-10" />
              <span className="serif text-[2.5rem] font-semibold leading-10 tracking-[-0.01em]">Riskope</span>
            </a>
            <p className="mt-6 max-w-[25rem] text-foot-ink-2">A free, private portfolio and ETF risk lab whose calculations run in your browser. Open source under the MIT licence.</p>
          </div>
          <div className="md:col-span-4 md:col-start-7">
            <p className="kicker text-foot-ink-2">Designed and built by</p>
            <p className="serif mt-4 text-q">{AUTHOR.name}</p>
            <p className="mt-2 text-base text-foot-ink-2">Software solutions developer: full-stack, AI and machine learning, and design.</p>
            <ul className="mt-4 flex flex-col gap-2 text-base">
              <li>
                <a className={link} href={AUTHOR.site} target="_blank" rel="noreferrer">
                  murtaza-qureshi.vercel.app <Ext />
                  <NewTab />
                </a>
              </li>
              <li>
                <a className={link} href={AUTHOR.github} target="_blank" rel="noreferrer">
                  GitHub <Ext />
                  <NewTab />
                </a>
              </li>
              <li>
                <a className={link} href={AUTHOR.linkedin} target="_blank" rel="noreferrer">
                  LinkedIn <Ext />
                  <NewTab />
                </a>
              </li>
            </ul>
          </div>
          <div className="md:col-span-2 md:col-start-11">
            <p className="kicker text-foot-ink-2">Riskope</p>
            <ul className="mt-4 flex flex-col gap-2 text-base">
              <li>
                <a className={link} href={APP_PATH}>
                  Open the lab
                </a>
              </li>
              <li>
                <a className={link} href="#method">
                  Method and limits
                </a>
              </li>
              <li>
                <a className={link} href={REPO_URL} target="_blank" rel="noreferrer">
                  Source code <Ext />
                  <NewTab />
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-14 flex flex-col justify-between gap-2 pt-6 text-xs text-foot-ink-2 shadow-[inset_0_1px_0_var(--foot-rule)] md:mt-24 md:flex-row md:gap-6">
          <p>Riskope is an educational tool and not investment advice. Past performance does not guarantee future results.</p>
          <p className="num">Prices to {figures.to} · MIT licence</p>
        </div>
      </div>
    </footer>
  );
}
