import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BrainCircuit } from 'lucide-react';
import type { Analysis } from '../lib/analysis';
import { detectRegimes } from '../core/regimes';
import { dayToISO } from '../core/series';
import { mean, std } from '../core/stats';
import { downsample, num, pct } from '../lib/format';
import { Card, Legend, TooltipBox } from './ui';

export function Regimes({ a }: { a: Analysis }) {
  const [K, setK] = useState(3);
  const [source, setSource] = useState<'benchmark' | 'portfolio'>('benchmark');
  const [windowLen, setWindowLen] = useState(21);

  const srcReturns = source === 'benchmark' ? a.benchmark.returns : a.portfolio.returns;
  const srcIndex = source === 'benchmark' ? a.benchmark.index : a.portfolio.index;
  const srcName = source === 'benchmark' ? a.benchmark.symbol : 'Portfolio';

  const res = useMemo(() => {
    try {
      return detectRegimes(srcReturns, K, windowLen);
    } catch {
      return null;
    }
  }, [srcReturns, K, windowLen]);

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
      const pr = idx.map((t) => a.portfolio.returns[t]);
      const m = mean(pr) * 252;
      const v = std(pr) * Math.sqrt(252);
      return { ...r, portRet: m, portVol: v, portSharpe: v > 0 ? m / v : 0 };
    });
  }, [res, a]);

  if (!res) return <Card title="Regime detection">Not enough data to fit the model. Widen the date range.</Card>;
  const cur = res.regimes[res.current.regime];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3 text-sm">
        <BrainCircuit size={18} className="text-s1" />
        <span className="text-ink-2">Gaussian Hidden Markov Model on rolling return and volatility. Trained in your browser with Baum-Welch EM.</span>
        <div className="flex-1" />
        <label className="flex items-center gap-1.5 text-xs text-ink-2">
          Signal
          <select className="rounded-md border border-line bg-bg px-2 py-1" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
            <option value="benchmark">{a.benchmark.symbol} (market)</option>
            <option value="portfolio">Your portfolio</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-ink-2">
          Regimes
          <select className="rounded-md border border-line bg-bg px-2 py-1" value={K} onChange={(e) => setK(+e.target.value)}>
            <option value={2}>2</option>
            <option value={3}>3</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-ink-2">
          Window
          <select className="rounded-md border border-line bg-bg px-2 py-1" value={windowLen} onChange={(e) => setWindowLen(+e.target.value)}>
            <option value={10}>2 weeks</option>
            <option value={21}>1 month</option>
            <option value={63}>3 months</option>
          </select>
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-line bg-panel p-4">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-2">Current regime · {dayToISO(a.aligned.days[a.aligned.days.length - 1])}</div>
          <div className="mt-2 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full" style={{ background: cur.color }} />
            <span className="text-2xl font-semibold">{cur.name}</span>
          </div>
          <div className="mt-1 text-xs text-ink-2">
            {pct(res.current.probability, 0)} posterior probability · regimes like this last ~{Math.round(cur.expectedDuration)} trading days on average
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel p-4 md:col-span-2">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-2">Regime probabilities in ~1 month (Markov forecast)</div>
          <div className="mt-3 flex h-6 overflow-hidden rounded-md" role="img" aria-label="Forecast regime probabilities">
            {res.regimes.map((r) => (
              <div
                key={r.id}
                style={{ width: `${res.current.forecast21d[r.id] * 100}%`, background: r.color }}
                className="border-r-2 border-panel last:border-r-0"
                title={`${r.name}: ${pct(res.current.forecast21d[r.id], 0)}`}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-xs">
            {res.regimes.map((r) => (
              <span key={r.id} className="flex items-center gap-1.5 text-ink-2">
                <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                {r.name} <span className="font-mono text-ink">{pct(res.current.forecast21d[r.id], 0)}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <Card title={`${srcName} colored by detected regime`} subtitle="Log scale. Labels use the full history (smoothed), so they are descriptive, not a trading signal." right={<Legend items={res.regimes.map((r) => ({ color: r.color, label: r.name }))} />}>
        <div className="h-72">
          <ResponsiveContainer>
            <LineChart data={chart} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(d) => dayToISO(d).slice(0, 4)} minTickGap={40} />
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
                        { color: r.color, label: 'Regime', value: r.name },
                        { label: 'Growth of $1', value: `${num(p.v)}×` },
                        ...res.regimes.map((x) => ({ label: `P(${x.name})`, value: pct(p[`p${x.id}`], 0) })),
                      ]}
                    />
                  );
                }}
              />
              {res.regimes.map((r) => (
                <Line key={r.id} dataKey={`r${r.id}`} stroke={r.color} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 h-24">
          <ResponsiveContainer>
            <AreaChart data={chart} margin={{ top: 0, right: 8, left: 8, bottom: 0 }} stackOffset="expand">
              <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} hide />
              <YAxis tickFormatter={(v) => pct(v, 0)} width={44} ticks={[0, 0.5, 1]} />
              {res.regimes.map((r) => (
                <Area key={r.id} dataKey={`p${r.id}`} stackId="1" stroke="none" fill={r.color} fillOpacity={0.85} isAnimationActive={false} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
          <p className="text-center text-[11px] text-ink-3">Posterior regime probabilities over time</p>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="How your portfolio behaves in each regime" className="lg:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
                  <th className="py-2 font-medium">Regime</th>
                  <th className="py-2 text-right font-medium">Time</th>
                  <th className="py-2 text-right font-medium">Avg length</th>
                  <th className="py-2 text-right font-medium">{srcName} ret</th>
                  <th className="py-2 text-right font-medium">{srcName} vol</th>
                  <th className="py-2 text-right font-medium">Portfolio ret</th>
                  <th className="py-2 text-right font-medium">Portfolio vol</th>
                  <th className="py-2 text-right font-medium">Sharpe</th>
                </tr>
              </thead>
              <tbody>
                {perRegime.map((r) => (
                  <tr key={r.id} className="border-b border-line/50 last:border-0">
                    <td className="py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                        {r.name}
                      </span>
                    </td>
                    <td className="py-2 text-right font-mono">{pct(r.share, 0)}</td>
                    <td className="py-2 text-right font-mono">{Math.round(r.expectedDuration)}d</td>
                    <td className="py-2 text-right font-mono">{pct(r.meanReturn)}</td>
                    <td className="py-2 text-right font-mono">{pct(r.meanVol)}</td>
                    <td className="py-2 text-right font-mono">{pct(r.portRet)}</td>
                    <td className="py-2 text-right font-mono">{pct(r.portVol)}</td>
                    <td className="py-2 text-right font-mono">{num(r.portSharpe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-ink-3">
            Returns are annualized arithmetic means of daily returns inside each regime. Model log-likelihood {num(res.logLikelihood, 0)} after {res.iterations} EM iterations.
          </p>
        </Card>
        <Card title="Transition matrix" subtitle="P(next day's regime | today's regime)">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="p-1 text-left text-ink-3">from ↓ to →</th>
                {res.regimes.map((r) => (
                  <th key={r.id} className="p-1 text-right font-medium" style={{ color: r.color }}>
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {res.transition.map((row, i) => (
                <tr key={i}>
                  <td className="p-1" style={{ color: res.regimes[i].color }}>
                    {res.regimes[i].name}
                  </td>
                  {row.map((v, j) => (
                    <td key={j} className="p-1 text-right font-mono" style={{ background: `rgba(51,140,237,${v * 0.6})` }}>
                      {pct(v, 1)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
