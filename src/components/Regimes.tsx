import { memo, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { dayToISO } from '../core/series';
import { mean, std } from '../core/stats';
import { downsample, num, pct, currencySymbol } from '../lib/format';
import { useComputed } from '../lib/compute';
import { usePalette } from '../lib/palette';
import type { RegimeSettings } from '../lib/state';
import { ReliabilityNote } from './Reliability';
import { NOTES } from '../lib/reliability';
import { Card, CardSkeleton, ChartFigure, Field, Legend, Notice, Skeleton, TooltipBox, inputCls, ScrollX, edgeTick } from './ui';

const yearEdgeTick = edgeTick((d) => dayToISO(d).slice(0, 4));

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
    <div className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-3">
      <Field label="Signal" hint="The return series the model learns from. The market benchmark gives a market-wide view; your portfolio shows its own calm and stressed spells.">
        {(id) => (
          <select id={id} className={inputCls} value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
            <option value="benchmark">{a.benchmark.symbol} (the market)</option>
            <option value="portfolio">Your portfolio</option>
          </select>
        )}
      </Field>
      <Field label="Number of regimes">
        {(id) => (
          <select id={id} className={inputCls} value={K} onChange={(e) => setK(+e.target.value as RegimeSettings['k'])}>
            <option value={2}>2: calm and turbulent</option>
            <option value={3}>3: calm, choppy and turbulent</option>
          </select>
        )}
      </Field>
      <Field label="Feature window" hint="The model looks at return and volatility measured over this rolling window. Shorter windows react faster but switch more often.">
        {(id) => (
          <select id={id} className={inputCls} value={windowLen} onChange={(e) => setWindowLen(+e.target.value as RegimeSettings['window'])}>
            <option value={10}>2 weeks</option>
            <option value={21}>1 month</option>
            <option value={63}>3 months</option>
          </select>
        )}
      </Field>
    </div>
  );

  const intro = (
    <div className="max-w-3xl space-y-2">
      <p className="text-base text-ink-2">
        Riskope sorts past market days into {K === 3 ? 'calm, choppy and turbulent' : 'calm and turbulent'} spells and shows how your mix did in each, so you can see whether it holds up when markets get
        rough. The labels are drawn with the whole history in view, so they describe what happened rather than signal trades.
      </p>
      <details className="group text-sm text-ink-2">
        <summary className="inline-flex h-7 cursor-pointer list-none items-center gap-1 rounded-md font-medium hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight size={15} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          How it works
        </summary>
        <p className="mt-1">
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
      <div className="space-y-4">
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
      <div className="space-y-4" aria-busy>
        {intro}
        {controls}
        <div className="grid gap-4 md:grid-cols-3" aria-hidden>
          <div className="rounded-lg border border-line bg-surface p-4">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-3 h-7 w-28" />
            <Skeleton className="mt-2 h-4 w-full" />
          </div>
          <div className="rounded-lg border border-line bg-surface p-4 md:col-span-2">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="mt-4 h-2 w-full" />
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
  const lastDay = dayToISO(a.aligned.days[a.aligned.days.length - 1]);

  return (
    <div className={`space-y-4 transition-opacity duration-150 ${job.pending ? 'opacity-60' : ''}`} aria-busy={job.pending}>
      {intro}
      {controls}

      <div className="grid gap-4 md:grid-cols-3">
        <section aria-labelledby="cur-regime" className="rounded-lg border border-line bg-surface p-4">
          <h3 id="cur-regime" className="text-sm text-ink-2">
            Regime on <span className="num">{lastDay}</span>
          </h3>
          <p className="mt-2 flex items-center gap-2">
            <span aria-hidden className="h-3 w-3 rounded-[3px]" style={{ background: color(cur.name, cur.id) }} />
            <span className="text-xl font-semibold">{cur.name}</span>
          </p>
          <p className="mt-1 text-sm text-ink-2">
            The model is {pct(res.current.probability, 0)} sure. Spells like this have lasted about {Math.round(cur.expectedDuration)} trading days on average.
          </p>
        </section>
        <section aria-labelledby="fc-regime" className="rounded-lg border border-line bg-surface p-4 md:col-span-2">
          <h3 id="fc-regime" className="text-sm text-ink-2">
            Where the model expects to be in about a month
          </h3>
          <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {res.regimes.map((r) => (
              <div key={r.id} style={{ width: `${res.current.forecast21d[r.id] * 100}%`, background: color(r.name, r.id) }} />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {res.regimes.map((r) => (
              <li key={r.id} className="flex items-center gap-1.5 text-ink-2">
                <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color(r.name, r.id) }} />
                {r.name} <span className="num font-medium text-ink">{pct(res.current.forecast21d[r.id], 0)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-3">This rolls today's regime probabilities forward 21 trading days with the fitted transition matrix. It is a base rate, not a prediction.</p>
        </section>
      </div>

      <Card title={`${srcName[0].toUpperCase()}${srcName.slice(1)} coloured by detected regime`} subtitle={`Growth of ${currencySymbol()}1 on a log scale. The strip underneath shows how sure the model was on each day.`}>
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
                  <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(d) => dayToISO(d).slice(0, 4)} tick={yearEdgeTick} minTickGap={40} />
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

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="How your portfolio did in each regime" className="xl:col-span-2">
          <ScrollX label="Portfolio by regime">
            <table className="w-full text-base">
              <caption className="sr-only">Return, volatility and Sharpe ratio of your portfolio within each regime</caption>
              <thead>
                <tr className="border-b border-line text-left text-sm text-ink-2">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Regime
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    Share of days
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    Average spell
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    Portfolio return
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    Portfolio volatility
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    Sharpe
                  </th>
                </tr>
              </thead>
              <tbody>
                {perRegime.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color(r.name, r.id) }} />
                        {r.name}
                      </span>
                    </th>
                    <td className="num py-2 pl-3 text-right">{pct(r.share, 0)}</td>
                    <td className="num py-2 pl-3 text-right">{Math.round(r.expectedDuration)} days</td>
                    <td className="num py-2 pl-3 text-right">{pct(r.portRet)}</td>
                    <td className="num py-2 pl-3 text-right">{pct(r.portVol)}</td>
                    <td className="num py-2 pl-3 text-right">{num(r.portSharpe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
          <p className="mt-3 text-sm text-ink-2">
            Returns are yearly averages of the daily returns that fell inside each regime, so they show how the mix behaved in that kind of market rather than what a
            holder earned.
          </p>
        </Card>
        <Card title="Transition matrix" subtitle="The chance that tomorrow's regime (columns) follows today's (rows).">
          <ScrollX label="Transition matrix">
            <table className="w-full text-sm">
              <caption className="sr-only">Daily regime transition probabilities; rows are today, columns are tomorrow</caption>
              <thead>
                <tr>
                  <td className="p-1.5 text-xs text-ink-3">Today, then tomorrow</td>
                  {res.regimes.map((r) => (
                    <th key={r.id} scope="col" className="p-1.5 text-right font-medium text-ink-2">
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {res.transition.map((row, i) => (
                  <tr key={i}>
                    <th scope="row" className="p-1.5 text-left font-medium text-ink-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: color(res.regimes[i].name, i) }} />
                        {res.regimes[i].name}
                      </span>
                    </th>
                    {row.map((v, j) => (
                      <td key={j} className="num rounded-[3px] p-1.5 text-right text-ink" style={{ background: `color-mix(in srgb, ${C.series[0]} ${Math.round(v * 40)}%, transparent)` }}>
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
