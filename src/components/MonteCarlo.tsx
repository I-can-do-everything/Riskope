import { useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Analysis } from '../lib/analysis';
import { monteCarlo } from '../core/montecarlo';
import { compactMoney, money, pct } from '../lib/format';
import { Card, Field, Kpi, Legend, SERIES, TooltipBox, inputCls } from './ui';

export function MonteCarlo({ a, initial, monthly }: { a: Analysis; initial: number; monthly: number }) {
  const [years, setYears] = useState(20);
  const [sims, setSims] = useState(2000);
  const [start, setStart] = useState(initial);
  const [contrib, setContrib] = useState(monthly || 500);
  const [inflation, setInflation] = useState(2.5);
  const [target, setTarget] = useState(250_000);

  const res = useMemo(
    () =>
      monteCarlo({
        returns: a.portfolio.returns,
        years,
        sims,
        initial: start,
        monthlyContribution: contrib,
        inflation: inflation / 100,
        target,
        seed: 42,
      }),
    [a, years, sims, start, contrib, inflation, target],
  );

  const data = res.months
    .filter((m) => m % 3 === 0 || m === res.months.length - 1)
    .map((m) => ({
      m,
      band90: [res.percentiles.p5[m], res.percentiles.p95[m]],
      band50: [res.percentiles.p25[m], res.percentiles.p75[m]],
      p5: res.percentiles.p5[m],
      p25: res.percentiles.p25[m],
      p50: res.percentiles.p50[m],
      p75: res.percentiles.p75[m],
      p95: res.percentiles.p95[m],
      inv: res.invested[m],
    }));
  const last = res.months.length - 1;

  return (
    <div className="space-y-4">
      <Card title="Simulation inputs" subtitle="Stationary block bootstrap of your portfolio's real daily returns. Keeps crashes, fat tails and volatility clustering.">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Field label="Years">
            <input type="number" className={inputCls} value={years} min={1} max={60} onChange={(e) => setYears(Math.min(60, Math.max(1, +e.target.value)))} />
          </Field>
          <Field label="Start $">
            <input type="number" className={inputCls} value={start} min={0} onChange={(e) => setStart(Math.max(0, +e.target.value))} />
          </Field>
          <Field label="Monthly $">
            <input type="number" className={inputCls} value={contrib} onChange={(e) => setContrib(+e.target.value)} />
          </Field>
          <Field label="Inflation %" hint="Results are shown in today's dollars.">
            <input type="number" step={0.25} className={inputCls} value={inflation} onChange={(e) => setInflation(+e.target.value)} />
          </Field>
          <Field label="Goal $">
            <input type="number" className={inputCls} value={target} min={0} onChange={(e) => setTarget(Math.max(0, +e.target.value))} />
          </Field>
          <Field label="Simulations">
            <select className={inputCls} value={sims} onChange={(e) => setSims(+e.target.value)}>
              {[500, 1000, 2000, 5000].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Median outcome" value={money(res.percentiles.p50[last])} sub={`${money(res.investedNominal)} contributed (nominal)`} />
        <Kpi label="Bad case (5th pct)" value={money(res.percentiles.p5[last])} sub="1 in 20 paths end lower" />
        <Kpi label={`Chance of reaching ${compactMoney(target)}`} value={pct(res.probTarget, 0)} tone={(res.probTarget ?? 0) >= 0.5 ? 'good' : 'bad'} sub="in today's dollars" />
        <Kpi label="Chance of a real loss" hint="Ending value, in today's dollars, below what you contributed in today's dollars." value={pct(res.probLoss, 0)} sub={`Median worst drawdown ${pct(res.worstDrawdownMedian, 0)}`} tone={res.probLoss < 0.1 ? 'good' : 'bad'} />
      </div>

      <Card
        title="Projected portfolio value (inflation-adjusted)"
        right={<Legend items={[{ color: SERIES[0], label: 'Median' }, { color: '#338ced66', label: '25–75th pct' }, { color: '#338ced26', label: '5–95th pct' }, { color: '#9c9c9c', label: "Contributed (today's $)", dashed: true }]} />}
      >
        <div className="h-80">
          <ResponsiveContainer>
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="m" type="number" domain={[0, 'dataMax']} tickFormatter={(m) => `Y${Math.round(m / 12)}`} ticks={Array.from({ length: Math.floor(years / Math.ceil(years / 10)) + 1 }, (_, i) => i * Math.ceil(years / 10) * 12)} />
              <YAxis tickFormatter={compactMoney} width={56} />
              <Tooltip
                content={({ active, payload, label }) => {
                  const p = payload?.[0]?.payload;
                  if (!active || !p) return null;
                  return (
                    <TooltipBox
                      title={`Year ${((label as number) / 12).toFixed(1)}`}
                      rows={[
                        { label: '95th pct', value: money(p.p95) },
                        { label: '75th pct', value: money(p.p75) },
                        { color: SERIES[0], label: 'Median', value: money(p.p50) },
                        { label: '25th pct', value: money(p.p25) },
                        { label: '5th pct', value: money(p.p5) },
                        { label: 'Contributed (today\'s $)', value: money(p.inv) },
                      ]}
                    />
                  );
                }}
              />
              <Area dataKey="band90" stroke="none" fill={SERIES[0]} fillOpacity={0.15} isAnimationActive={false} />
              <Area dataKey="band50" stroke="none" fill={SERIES[0]} fillOpacity={0.35} isAnimationActive={false} />
              <Line dataKey="p50" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="inv" stroke="#9c9c9c" strokeDasharray="4 3" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-[11px] text-ink-3">
          Based on {a.portfolio.returns.length.toLocaleString()} historical daily returns. The future may differ from the past. Not investment advice.
        </p>
      </Card>
    </div>
  );
}
