import { memo, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { dayToISO } from '../core/series';
import { mean, std } from '../core/stats';
import { downsample, num, pct, currencySymbol, longDay } from '../lib/format';
import { useComputed } from '../lib/compute';
import { usePalette } from '../lib/palette';
import type { RegimeSettings } from '../lib/state';
import { ReliabilityNote } from './Reliability';
import { NOTES } from '../lib/reliability';
import { Card, CardSkeleton, ChartFigure, Field, Legend, Notice, Skeleton, TooltipBox, ScrollX, yearTicks, Select } from './ui';


export const Regimes = memo(function Regimes({ a, settings, onChange }: { a: Analysis; settings: RegimeSettings; onChange: (s: RegimeSettings) => void }) {
  const C = usePalette();
  const { k: K, source, window: windowLen } = settings;
  const setK = (k: RegimeSettings['k']) => onChange({ ...settings, k });
  const setSource = (s: RegimeSettings['source']) => onChange({ ...settings, source: s });
  const setWindowLen = (w: RegimeSettings['window']) => onChange({ ...settings, window: w });

  const srcReturns = source === 'benchmark' ? a.benchmark.returns : a.portfolio.returns;
  const srcIndex = source === 'benchmark' ? a.benchmark.index : a.portfolio.index;
  const srcName = source === 'benchmark' ? a.benchmark.symbol : 'your portfolio';

  const input = useMemo(() => ({ returns: srcReturns, k: K, window: windowLen }), [srcReturns, K, windowLen]);
  const job = useComputed('regimes', input, 0);
  // only use a result that belongs to the analysis on screen
  const res = job.data && job.input?.returns === srcReturns ? job.data : undefined;
  const color = (name: string, id: number) => C.regime[name] ?? C.series[id % 3];

  const chart = useMemo(() => {
    if (!res) return [];
    const rows = res.path.map((reg, f) => {
      const di = f + res.offset + 1;
      const prev = f > 0 ? res.path[f - 1] : reg;
      const row: Record<string, number | null> = { d: a.aligned.days[di], v: srcIndex[di], reg };
      res.regimes.forEach((r) => {
        // include the transition point in both segments so the line stays continuous
        row[`r${r.id}`] = reg === r.id || prev === r.id ? srcIndex[di] : null;
      });
      res.regimes.forEach((r) => (row[`p${r.id}`] = res.posterior[f][r.id]));
      return row;
    });
    return downsample(rows, 1200);
  }, [res, a, srcIndex]);

  const perRegime = useMemo(() => {
    if (!res) return [];
    return res.regimes.map((r) => {
      const idx: number[] = [];
      res.path.forEach((s, f) => s === r.id && idx.push(f + res.offset));
      const pr = idx.map((t) => a.portfolio.returns[t]).filter((x) => x != null);
      const m = mean(pr) * 252;
      const v = std(pr) * Math.sqrt(252);
      return { ...r, portRet: m, portVol: v, portSharpe: v > 0 ? m / v : 0 };
    });
  }, [res, a]);

  const controls = (
    <div className="grid max-w-[60rem] grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3">
      <Field label="Signal" hint="The return series the model learns from. The market benchmark gives a market-wide view; your portfolio shows its own calm and stressed spells.">
        {(id) => (
          <Select id={id} value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
            <option value="benchmark">{a.benchmark.symbol} (the market)</option>
            <option value="portfolio">Your portfolio</option>
          </Select>
        )}
      </Field>
      <Field label="Number of regimes">
        {(id) => (
          <Select id={id} value={K} onChange={(e) => setK(+e.target.value as RegimeSettings['k'])}>
            <option value={2}>2: calm and turbulent</option>
            <option value={3}>3: calm, choppy and turbulent</option>
          </Select>
        )}
      </Field>
      <Field label="Feature window" hint="The model looks at return and volatility measured over this rolling window. Shorter windows react faster but switch more often.">
        {(id) => (
          <Select id={id} value={windowLen} onChange={(e) => setWindowLen(+e.target.value as RegimeSettings['window'])}>
            <option value={10}>2 weeks</option>
            <option value={21}>1 month</option>
            <option value={63}>3 months</option>
          </Select>
        )}
      </Field>
    </div>
  );

  const intro = (
    <div className="space-y-4">
      <p className="max-w-[46rem] text-base text-ink-2">
        Riskope sorts past market days into {K === 3 ? 'calm, choppy and turbulent' : 'calm and turbulent'} spells and shows how your mix did in each, so you can see whether it holds up when markets get
        rough. The labels are drawn with the whole history in view, so they describe what happened rather than signal trades.
      </p>
      <details className="group max-w-[46rem] text-xs text-ink-2">
        <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-md font-medium hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight size={15} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          How it works
        </summary>
        <p className="mt-1 pl-5">
          A Gaussian Hidden Markov Model looks at return and volatility over a rolling window and assigns every day to one of two or three hidden states, ordered from
          calmest to most turbulent. It is fitted in your browser with the Baum-Welch (expectation-maximisation) algorithm.
          {res && (
            <>
              {' '}
              On this data it settled after {res.iterations} iterations with a log-likelihood of {num(res.logLikelihood, 0)}, a fit score that is only useful for
              comparing settings on the same data.
            </>
          )}
        </p>
      </details>
      <ReliabilityNote>{NOTES.regimes}</ReliabilityNote>
    </div>
  );

  if (job.error && !job.pending) {
    return (
      <div className="space-y-8">
        {intro}
        {controls}
        <Notice tone="error" title="The model could not be fitted">
          There is not enough data for this setting. Widen the date range or pick a shorter feature window.
        </Notice>
      </div>
    );
  }

  if (!res) {
    return (
      <div className="space-y-8" aria-busy>
        {intro}
        {controls}
        <div className="grid gap-6 py-6 rule-tb md:grid-cols-3" aria-hidden>
          <div>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-3 h-9 w-36" />
            <Skeleton className="mt-2 h-4 w-full" />
          </div>
          <div className="md:col-span-2">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="mt-5 h-2 w-full" />
            <Skeleton className="mt-3 h-4 w-64" />
          </div>
        </div>
        <CardSkeleton height="h-96" />
        <p role="status" className="sr-only">
          Fitting the regime model…
        </p>
      </div>
    );
  }

  const cur = res.regimes[res.current.regime];
  
  return (
    <div className={`space-y-10 transition-opacity duration-150 ${job.pending ? 'opacity-60' : ''}`} aria-busy={job.pending}>
      {intro}
      {controls}

      <div className="grid gap-y-6 py-6 rule-tb md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <section aria-labelledby="cur-regime" className="min-w-0 md:pr-8">
          <h3 id="cur-regime" className="text-xs text-ink-2">
            Regime on {longDay(a.aligned.days[a.aligned.days.length - 1])}
          </h3>
          <p className="mt-2 flex items-center gap-3">
            <span aria-hidden className="h-3 w-3 rounded-[2px]" style={{ background: color(cur.name, cur.id) }} />
            <span className="fig text-fig text-ink">{cur.name}</span>
          </p>
          <p className="mt-2 max-w-[24rem] text-xs text-ink-3">
            The model is {pct(res.current.probability, 0)} sure. Spells like this have lasted about {Math.round(cur.expectedDuration)} trading days on average.
          </p>
        </section>
        <section aria-labelledby="fc-regime" className="min-w-0 md:pl-8 md:shadow-[inset_1px_0_0_var(--rule)]">
          <h3 id="fc-regime" className="text-xs text-ink-2">
            Where the model expects to be in about a month
          </h3>
          <div className="mt-5 flex h-2 gap-0.5" aria-hidden>
            {res.regimes.map((r) => (
              <div key={r.id} className="first:rounded-l-[2px] last:rounded-r-[2px]" style={{ width: `${res.current.forecast21d[r.id] * 100}%`, background: color(r.name, r.id) }} />
            ))}
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-xs">
            {res.regimes.map((r) => (
              <li key={r.id} className="flex items-center gap-2 text-ink-2">
                <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color(r.name, r.id) }} />
                {r.name} <span className="num text-ink">{pct(res.current.forecast21d[r.id], 0)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 max-w-[40rem] text-xs text-ink-3">This rolls today's regime probabilities forward 21 trading days with the fitted transition matrix. It is a base rate, not a prediction.</p>
        </section>
      </div>

      <Card flush title={`${srcName[0].toUpperCase()}${srcName.slice(1)} coloured by detected regime`} subtitle={`Growth of ${currencySymbol()}1 on a log scale. The strip underneath shows how sure the model was on each day.`}>
        <div className="mb-2">
          <Legend items={res.regimes.map((r) => ({ color: color(r.name, r.id), label: r.name }))} />
        </div>
        <ChartFigure
          summary={
            <>
              Over this period the model labelled {res.regimes.map((r, i) => `${pct(r.share, 0)} of days ${r.name.toLowerCase()}${i < res.regimes.length - 2 ? ', ' : i === res.regimes.length - 2 ? ' and ' : ''}`).join('')}.
              The most turbulent state had {pct(res.regimes[res.regimes.length - 1].meanVol, 0)} volatility against {pct(res.regimes[0].meanVol, 0)} in the calmest.
            </>
          }
          table={{
            caption: 'Regime statistics',
            columns: ['Regime', 'Share of days', 'Average spell', `${srcName} return`, `${srcName} volatility`],
            rows: res.regimes.map((r) => [r.name, pct(r.share, 0), `${Math.round(r.expectedDuration)} days`, pct(r.meanReturn), pct(r.meanVol)]),
          }}
        >
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1">
              <ResponsiveContainer>
                <LineChart accessibilityLayer={false} data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} syncId="regimes">
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(d) => dayToISO(d).slice(0, 4)} ticks={yearTicks(a.aligned.days[0], a.aligned.days[a.aligned.days.length - 1], 6)} interval={0} axisLine={false} tickLine={false} />
                  <YAxis scale="log" domain={['auto', 'auto']} tickFormatter={(v) => `${num(v, 1)}×`} width={44} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      const p = payload?.[0]?.payload;
                      if (!active || !p) return null;
                      const r = res.regimes[p.reg];
                      return (
                        <TooltipBox
                          title={dayToISO(label as number)}
                          rows={[
                            { color: color(r.name, r.id), label: 'Regime', value: r.name },
                            { label: `Growth of ${currencySymbol()}1`, value: `${num(p.v)}×` },
                            ...res.regimes.map((x) => ({ label: `Chance of ${x.name.toLowerCase()}`, value: pct(p[`p${x.id}`], 0) })),
                          ]}
                        />
                      );
                    }}
                  />
                  {res.regimes.map((r) => (
                    <Line key={r.id} dataKey={`r${r.id}`} name={r.name} stroke={color(r.name, r.id)} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="h-16 shrink-0">
              <ResponsiveContainer>
                <AreaChart accessibilityLayer={false} data={chart} margin={{ top: 6, right: 8, left: 0, bottom: 0 }} stackOffset="expand" syncId="regimes">
                  <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} hide />
                  <YAxis tickFormatter={(v) => pct(v, 0)} width={44} ticks={[0, 1]} />
                  {res.regimes.map((r) => (
                    <Area key={r.id} dataKey={`p${r.id}`} name={r.name} stackId="1" stroke={C.surface} strokeWidth={0.5} fill={color(r.name, r.id)} fillOpacity={0.9} isAnimationActive={false} />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </ChartFigure>
      </Card>

      <div className="grid gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card title="How your portfolio did in each regime">
          <ScrollX label="Portfolio by regime">
            <table className="w-full text-xs">
              <caption className="sr-only">Return, volatility and Sharpe ratio of your portfolio within each regime</caption>
              <thead>
                <tr className="border-b border-rule text-left text-ink-3">
                  <th scope="col" className="py-2 pr-3 font-normal">
                    Regime
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-normal">
                    Share of days
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-normal">
                    Average spell
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-normal">
                    Portfolio return
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-normal">
                    Portfolio volatility
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-normal">
                    Sharpe
                  </th>
                </tr>
              </thead>
              <tbody>
                {perRegime.map((r) => (
                  <tr key={r.id} className="border-b border-rule last:border-0">
                    <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color(r.name, r.id) }} />
                        {r.name}
                      </span>
                    </th>
                    <td className="num py-2.5 pl-3 text-right">{pct(r.share, 0)}</td>
                    <td className="num py-2.5 pl-3 text-right">{Math.round(r.expectedDuration)} days</td>
                    <td className="num py-2.5 pl-3 text-right">{pct(r.portRet)}</td>
                    <td className="num py-2.5 pl-3 text-right">{pct(r.portVol)}</td>
                    <td className="num py-2.5 pl-3 text-right">{num(r.portSharpe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
          <p className="mt-4 max-w-[46rem] text-xs text-ink-3">
            Returns are yearly averages of the daily returns that fell inside each regime, so they show how the mix behaved in that kind of market rather than what a
            holder earned.
          </p>
        </Card>
        <Card title="Transition matrix" subtitle="The chance that tomorrow's regime (columns) follows today's (rows). The diagonal is the chance of staying put.">
          <ScrollX label="Transition matrix">
            <table className="w-full text-xs">
              <caption className="sr-only">Daily regime transition probabilities; rows are today, columns are tomorrow</caption>
              <thead>
                <tr>
                  <td className="py-2 pr-2 text-ink-3">Today, then tomorrow</td>
                  {res.regimes.map((r) => (
                    <th key={r.id} scope="col" className="py-2 pl-2 text-right font-normal text-ink-3">
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {res.transition.map((row, i) => (
                  <tr key={i} className="border-t border-rule">
                    <th scope="row" className="py-2.5 pr-2 text-left font-normal text-ink-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: color(res.regimes[i].name, i) }} />
                        {res.regimes[i].name}
                      </span>
                    </th>
                    {row.map((v, j) => (
                      <td key={j} className={`num py-2.5 pl-2 text-right ${i === j ? 'font-medium text-ink' : 'text-ink-3'}`}>
                        {pct(v, 1)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        </Card>
      </div>
    </div>
  );
});
