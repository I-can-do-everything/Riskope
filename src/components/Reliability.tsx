import { memo, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { EVAL, lwVsSample, mcGroup, universeSize } from '../lib/reliability';
import { num, pct } from '../lib/format';
import { REPO_URL } from '../lib/site';
import { Card, FigureRow, Kpi, More, ScrollX } from './ui';

/** Fired by a note anywhere in the app; App switches to the Reliability tab. */
export const OPEN_EVIDENCE_EVENT = 'riskope:open-evidence';
const openEvidence = () => window.dispatchEvent(new Event(OPEN_EVIDENCE_EVENT));

/** A short "How reliable is this" note that sits next to a method. */
export function ReliabilityNote({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <aside aria-label="How reliable is this" className={`grid gap-x-8 gap-y-1 py-4 text-xs rule-tb md:grid-cols-[12rem_minmax(0,1fr)] ${className}`}>
      <p className="flex items-center gap-2 self-start font-medium text-ink">
        <ShieldCheck size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-ink-3" />
        How reliable is this
      </p>
      <p className="max-w-[46rem] text-ink-2">
        {children}{' '}
        <button type="button" onClick={openEvidence} className="link whitespace-nowrap font-medium">
          See the evaluation
        </button>
      </p>
    </aside>
  );
}

function EvalTable({ caption, head, rows, label }: { caption: string; head: string[]; rows: (string | number)[][]; label: string }) {
  return (
    <ScrollX label={label}>
      <table className="w-full text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-rule text-left align-bottom text-ink-3">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`py-2 font-normal ${i ? 'pl-4 text-right' : 'pr-4'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-rule last:border-0">
              {r.map((v, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="py-2.5 pr-4 text-left font-normal text-ink">
                    {v}
                  </th>
                ) : (
                  <td key={j} className="num whitespace-nowrap py-2.5 pl-4 text-right text-ink">
                    {v}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

const SHORT_MC: Record<string, string> = {
  app: 'Block bootstrap, history as is',
  iid: 'Bootstrap of single days',
  block63: 'Block bootstrap, 3-month blocks',
  gaussian: 'Normal distribution',
  drift: 'Shrunk average return only',
  vol: 'Current volatility only',
  calibrated: 'Calibrated (app default)',
};

const CLASS_NAMES: Record<string, string> = {
  'US equity ETF': 'US stock funds',
  'Sector ETF': 'sector funds',
  'Intl equity': 'international stock funds',
  Bonds: 'bonds',
  'Commodities and real assets': 'commodities and real estate',
  Stocks: 'single stocks',
  Crypto: 'crypto',
};

const SHORT_COV: Record<string, string> = {
  lw: 'Ledoit-Wolf, full history',
  sample: 'Sample, full history',
  sample1y: 'Sample, last year',
  lw1y: 'Ledoit-Wolf, last year',
  ewma94: 'EWMA 0.94',
  ewma97: 'EWMA 0.97',
};

/** A CRPS difference with its sign, to four decimals. */
const signed = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? 'n/a' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(4)}`);

/** The evaluation tables, in plain language. */
export const Evidence = memo(function Evidence() {
  const mc = EVAL.montecarlo;
  const cov = EVAL.covariance;
  const alloc = EVAL.allocation;
  const lw = alloc.results.lw;
  const regs = Object.values(EVAL.regimes.configs);
  const reg = EVAL.regimes.configs.k3w21;
  const classes = [...new Set(EVAL.universe.assets.map((a) => a.k))];
  const methodKeys = Object.keys(alloc.methods);
  return (
    <div className="space-y-10">
      <div className="max-w-[46rem] space-y-3 text-base text-ink-2">
        <p>
          Every method in Riskope was replayed on real prices from {EVAL.universe.period[0].slice(0, 4)} to {EVAL.universe.period[1].slice(0, 7)}, across {universeSize} assets
          ({classes.map((c) => CLASS_NAMES[c] ?? c).join(', ')}) and the app's preset portfolios. Each forecast or allocation uses only the data that existed on its date and is then scored
          on what happened next. Settings were chosen on results up to 2013 and the tables below report 2014 on, a period the choices never saw.
        </p>
        <p className="text-xs">
          The full method, every validation table and the data sources are in{' '}
          <a className="link font-medium" href={`${REPO_URL}/blob/main/EVALUATION.md`} target="_blank" rel="noreferrer">
            EVALUATION.md
          </a>
          , and anyone can reproduce them with <code className="num">npm run eval</code>.
        </p>
      </div>

      <FigureRow cols="lg:grid-cols-4" className="sm:grid-cols-2">
        <Kpi label="Calibrated 90% band held" value={pct(mc.test.calibrated.cover90, 1)} sub={`of ${mc.test.calibrated.n.toLocaleString()} one-year outcomes, against 90% promised`} />
        <Kpi label="Best Sharpe ratio on unseen data" value={num(Math.max(...methodKeys.map((m) => lw.all[m].sharpe)))} sub={`${alloc.methods[methodKeys.reduce((b, m) => (lw.all[m].sharpe > lw.all[b].sharpe ? m : b), methodKeys[0])]}, of ${methodKeys.length} methods`} />
        <Kpi label="Max Sharpe overstated by" value={num((lw.all.maxsharpe.inSampleSharpe ?? 0) - lw.all.maxsharpe.sharpe)} sub="Sharpe ratio, backtest against unseen data" />
        <Kpi label="Regime label rank correlation" value={num(reg.test.spearman.regimeLabel)} sub={`with next month's volatility, against ${num(reg.test.spearman.trailing21d)} for last month's alone`} />
      </FigureRow>

      <Card
        flush
        title="Monte Carlo: do the bands mean what they say?"
        subtitle={`${mc.test.app.n.toLocaleString()} one-year forecasts made from 2014 on. A well-calibrated method has 90% of outcomes inside its 90% band and 50% inside its middle band. Lower CRPS means sharper forecasts that still cover the outcome.`}
      >
        <EvalTable
          label="Monte Carlo calibration"
          caption="Monte Carlo calibration on one-year forecasts from 2014 on"
          head={['Method', 'Inside 90% band', 'Inside middle band', 'Below 5th', 'Above 95th', 'CRPS']}
          rows={mc.methods.map((m) => {
            const s = mc.test[m.key];
            return [SHORT_MC[m.key] ?? m.name, pct(s.cover90, 1), pct(s.cover50, 1), pct(s.below[0], 1), pct(1 - s.below[4], 1), num(s.crps, 4)];
          })}
        />
        <p className="mt-4 max-w-[46rem] text-xs text-ink-2">
          The calibrated setting is the default because its bands held closest to the share of outcomes they promise.
        </p>
        <More label="Why, and how sure that is">
          <p>
          The calibrated setting takes the average return almost entirely from the asset's volatility (2% plus 0.4 times volatility, less the drag volatility causes)
          rather than from its own past average, which told little about the next year, and lets today's volatility count for the first months of the horizon. On data
          it never saw its CRPS was {pct((mc.test.app.crps - mc.test.calibrated.crps) / mc.test.app.crps, 0)} lower than the plain block bootstrap's. Forecasts made a
          few months apart share most of their outcome year, though, and once that is allowed for, the 90% interval for the difference runs from{' '}
          {signed(mc.testDiffVsApp.calibrated.lo90)} to {signed(mc.testDiffVsApp.calibrated.hi90)}, so the gain in sharpness could be chance. It is the default because
          its bands held close to the share of outcomes they promise, where the plain bootstrap's middle band was too wide. The table below splits the same forecasts by
          kind of series.
          </p>
        </More>
        <div className="mt-6">
          <EvalTable
            label="Monte Carlo by kind of series"
            caption="Calibrated against plain Monte Carlo by kind of series, one-year forecasts from 2014 on"
            head={['Series', 'Forecasts', 'Inside 90% band, plain to calibrated', 'Inside middle band, plain to calibrated', 'CRPS change (90% interval)']}
            rows={(mc.testByGroup ?? []).map((g) => [
              g.name,
              g.app.n.toLocaleString(),
              `${pct(g.app.cover90, 1)} to ${pct(g.calibrated.cover90, 1)}`,
              `${pct(g.app.cover50, 1)} to ${pct(g.calibrated.cover50, 1)}`,
              `${signed(g.diff.mean)} (${signed(g.diff.lo90)} to ${signed(g.diff.hi90)})`,
            ])}
          />
        </div>
        <p className="mt-4 max-w-[46rem] text-xs text-ink-2">
          Funds and portfolios, which is what the Monte Carlo tab forecasts, gained less than single stocks and crypto, and for the preset portfolios and bond funds the
          calibrated 90% band held only {pct(mcGroup.portfolios?.calibrated.cover90, 0)} and {pct(mcGroup.bonds?.calibrated.cover90, 0)} of outcomes, against{' '}
          {pct(mcGroup.portfolios?.app.cover90, 0)} and {pct(mcGroup.bonds?.app.cover90, 0)} for the plain bootstrap. The single stocks in the test are large companies
          today, chosen with hindsight, which flatters every method on them.
        </p>
      </Card>

      <Card
        title="Covariance: which estimate forecasts risk best?"
        subtitle={`${cov.setup.cases.test.toLocaleString()} random baskets of ${cov.setup.basketSize} assets, re-estimated each month from 2014 on and scored on the month that followed. Lower is better in every column.`}
      >
        <EvalTable
          label="Covariance estimators"
          caption="Covariance estimators scored on next-month volatility from 2014 on"
          head={['Estimator', 'Volatility error (QLIKE)', 'Equal-weight basket error', 'Minimum-variance realized volatility']}
          rows={cov.estimators
            // the tuned estimate repeats a fixed EWMA row when no shrinkage was chosen; show it once
            .filter((e) => !(e.key === 'ewmacc' && cov.chosen.delta === 0 && SHORT_COV[`ewma${Math.round(cov.chosen.lambda * 100)}`]))
            .map((e) => {
              const s = cov.test[e.key];
              const isApp = e.key === 'ewmacc' || (cov.chosen.delta === 0 && e.key === `ewma${Math.round(cov.chosen.lambda * 100)}`);
              const name = SHORT_COV[e.key] ?? `EWMA ${cov.chosen.lambda}, shrunk ${pct(cov.chosen.delta, 0)}`;
              return [isApp ? `${name} (app option: Recent)` : e.key === 'lw' ? `${name} (app default)` : name, num(s.assetQlike, 3), num(s.ewQlike, 3), pct(s.minVarVol, 2)];
            })}
        />
        <p className="mt-4 max-w-[46rem] text-xs text-ink-2">
          Weighting recent days forecasts next month's risk better but makes worse weights, so the shrunk full-history estimate stays the default.
        </p>
        <More label="Why, and how sure that is">
          <p>
          Estimates that weight recent days more forecast next month's risk clearly better, because volatility comes in waves, so Riskope now offers one as the Recent
          option. They are a poor base for weights, though: in the allocation test the Recent estimate made minimum variance trade{' '}
          {pct(alloc.results.ewma?.all.minvar.turnover, 0)} of the portfolio a year instead of {pct(lw.all.minvar.turnover, 0)} and lowered every method's Sharpe ratio,
          so the shrunk estimate stays the default. Against the raw sample it made little difference: paired portfolio by portfolio, Sharpe ratios differed by at most{' '}
          {num(lwVsSample.maxSharpe, 2)} and volatility by at most {num(lwVsSample.maxVolPp, 1)} percentage points. Shrinkage toward a common variance, which Ledoit-Wolf uses, did not help in these mixed baskets of stocks, bonds and crypto, whose variances differ by a
          factor of a hundred. For minimum-variance weights the estimators were close: the realized volatility of the portfolios they built ranged only from{' '}
          {pct(Math.min(...Object.values(cov.test).map((x) => x.minVarVol)), 1)} to {pct(Math.max(...Object.values(cov.test).map((x) => x.minVarVol)), 1)}.
          </p>
        </More>
      </Card>

      <Card
        title="Allocation methods on unseen data"
        subtitle={`${lw.all.equal.universes} portfolios (the presets and random ten-asset mixes), rebalanced each quarter with weights computed from past data only. Sharpe ratios are measured against the Treasury bill rate of the day.`}
      >
        <EvalTable
          label="Allocation methods out of sample"
          caption="Allocation methods rebalanced quarterly on past data only"
          head={['Method', 'Sharpe', 'Backtest Sharpe', 'Volatility', 'Worst drawdown', 'Turnover a year', 'Beats equal weight']}
          rows={methodKeys.map((m) => {
            const s = lw.all[m];
            return [alloc.methods[m], num(s.sharpe), num(s.inSampleSharpe ?? NaN), pct(s.vol, 1), pct(s.maxDD, 0), pct(s.turnover, 0), m === 'equal' ? '—' : pct(s.beatsEqualSharpe, 0)];
          })}
        />
        <p className="mt-4 max-w-[46rem] text-xs text-ink-2">
          No method reliably beat equal weight on Sharpe ratio. Minimum variance, HRP and risk parity did what they are built for, lower volatility and shallower
          drawdowns, and their results on new data matched their backtests. Max Sharpe's backtest overstated what it delivered by{' '}
          {num((lw.all.maxsharpe.inSampleSharpe ?? 0) - lw.all.maxsharpe.sharpe)} in Sharpe ratio, the largest gap of any method.
        </p>
      </Card>

      <Card
        title="Regimes: a description, not a forecast"
        subtitle={`The model was refitted once a year on ${EVAL.regimes.setup.assets.length} markets and run forward through the next year. Rank correlation compares each month's forecast with the volatility that followed; the fit gain is in log-likelihood per day.`}
      >
        <EvalTable
          label="Regime model out of sample"
          caption="Regime model scored on unseen years from 2014 on"
          head={['Setting', 'Rank corr, regime', 'Rank corr, last month', 'Hit rate, regime', 'Hit rate, last month', 'Fit gain over one bell curve', 'Switches a year']}
          rows={regs.map((c) => [
            `${c.k} regimes, ${c.window === 21 ? '1-month' : '3-month'} window${c.k === 3 && c.window === 21 ? ' (default)' : ''}`,
            num(c.test.spearman.regimeLabel),
            num(c.test.spearman.trailing21d),
            pct(c.test.hitRate.hmm, 0),
            pct(c.test.hitRate.trailing21d, 0),
            num(c.test.llPerObs.hmm - c.test.llPerObs.gaussian),
            num(c.test.switchesPerYear, 1),
          ])}
        />
        <p className="mt-4 max-w-[46rem] text-xs text-ink-2">
          The model fits unseen years better than a single bell curve and its most turbulent regime was followed by above-median volatility{' '}
          {pct(reg.test.topRegimeHighVolShare, 0)} of the time. Last month's volatility on its own ranked the next month better, though, so read the regimes as a summary of
          the market's mood rather than a signal. The default of three regimes on a one-month window had the best fit and the most useful regime label of the four settings before 2014, and was kept.
        </p>
      </Card>
    </div>
  );
});
