import { useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Analysis } from '../lib/analysis';
import { calendarReturns, drawdowns, rollingCagr } from '../core/metrics';
import { dayToISO } from '../core/series';
import { compactMoney, downsample, money, num, pct, signedPct } from '../lib/format';
import { Card, Kpi, Legend, SERIES, TooltipBox } from './ui';
import { Download } from 'lucide-react';
import { downloadText, resultsCsv } from '../lib/export';

const P = SERIES[0];
const B = SERIES[1];

const yearTick = (d: number) => dayToISO(d).slice(0, 4);

export function Overview({ a, initial, monthly }: { a: Analysis; initial: number; monthly: number }) {
  const [log, setLog] = useState(true);
  const [rollYears, setRollYears] = useState(3);
  const m = a.metrics;
  const bm = a.benchmark.metrics;
  const days = a.aligned.days;

  const growth = useMemo(() => {
    const pdd = drawdowns(a.portfolio.index);
    const bdd = drawdowns(a.benchmark.index);
    const rp = rollingCagr(a.portfolio.index, days, rollYears);
    const rb = rollingCagr(a.benchmark.index, days, rollYears);
    return downsample(
      days.map((d, i) => ({
        d,
        p: a.portfolio.index[i] * initial,
        b: a.benchmark.index[i] * initial,
        pdd: pdd[i],
        bdd: bdd[i],
        rp: rp[i],
        rb: rb[i],
      })),
    );
  }, [a, days, initial, rollYears]);

  const annual = useMemo(() => {
    const p = calendarReturns(a.portfolio.index, days, 'year');
    const b = calendarReturns(a.benchmark.index, days, 'year');
    return p.map((x, i) => ({ year: x.label, p: x.ret, b: b[i]?.ret ?? 0 }));
  }, [a, days]);

  const rc = a.symbols.map((s, i) => ({ s, w: a.weights[i], rc: a.riskContrib[i] }));
  const finalValue = a.portfolio.value[a.portfolio.value.length - 1];
  const invested = a.portfolio.invested[a.portfolio.invested.length - 1];
  const better = (x: number, y: number, higherIsBetter = true) => (higherIsBetter ? x >= y : x <= y);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="CAGR" value={pct(m.cagr)} sub={`${a.benchmark.symbol} ${pct(bm.cagr)}`} tone={better(m.cagr, bm.cagr) ? 'good' : 'bad'} hint="Compound annual growth rate (time-weighted)." />
        <Kpi label="Volatility" value={pct(m.volatility)} sub={`${a.benchmark.symbol} ${pct(bm.volatility)}`} tone={better(m.volatility, bm.volatility, false) ? 'good' : 'bad'} hint="Annualized standard deviation of daily returns." />
        <Kpi label="Sharpe" value={num(m.sharpe)} sub={`${a.benchmark.symbol} ${num(bm.sharpe)}`} tone={better(m.sharpe, bm.sharpe) ? 'good' : 'bad'} hint="Excess return per unit of volatility." />
        <Kpi label="Max drawdown" value={pct(m.maxDrawdown)} sub={`${a.benchmark.symbol} ${pct(bm.maxDrawdown)}`} tone={better(m.maxDrawdown, bm.maxDrawdown) ? 'good' : 'bad'} hint="Worst peak-to-trough loss." />
        <Kpi label="Sortino" value={num(m.sortino)} sub={`${a.benchmark.symbol} ${num(bm.sortino)}`} tone={better(m.sortino, bm.sortino) ? 'good' : 'bad'} hint="Like Sharpe but penalizes only downside volatility." />
        <Kpi label="Final balance" value={money(finalValue)} sub={`${money(invested)} invested`} hint={monthly ? 'Includes monthly contributions.' : 'Growth of the initial investment.'} />
      </div>

      <Card
        title={`Growth of ${money(initial)}`}
        subtitle="Time-weighted, dividends reinvested"
        right={
          <div className="flex items-center gap-3">
            <Legend items={[{ color: P, label: 'Portfolio' }, { color: B, label: a.benchmark.symbol }]} />
            <label className="flex items-center gap-1 text-xs text-ink-2">
              <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> Log
            </label>
            <button
              onClick={() => downloadText(`riskope-${a.symbols.join('-').slice(0, 60)}.csv`, resultsCsv(a, initial))}
              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-xs text-ink-2 hover:text-ink"
              title="Download daily values, growth and drawdowns as CSV"
            >
              <Download size={12} /> CSV
            </button>
          </div>
        }
      >
        <div className="h-72">
          <ResponsiveContainer>
            <LineChart data={growth} margin={{ top: 8, right: 56, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} minTickGap={40} />
              <YAxis scale={log ? 'log' : 'auto'} domain={['auto', 'auto']} tickFormatter={compactMoney} width={56} allowDataOverflow />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox
                      title={dayToISO(label as number)}
                      rows={[
                        { color: P, label: 'Portfolio', value: money(payload[0]?.payload.p) },
                        { color: B, label: a.benchmark.symbol, value: money(payload[0]?.payload.b) },
                      ]}
                    />
                  ) : null
                }
              />
              <Line dataKey="b" stroke={B} strokeWidth={2} dot={false} isAnimationActive={false} label={endLabel(growth.length, a.benchmark.symbol, B)} />
              <Line dataKey="p" stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} label={endLabel(growth.length, 'Portfolio', P)} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Drawdowns" subtitle={`Longest time underwater: ${Math.round(m.maxDrawdownDays / 30)} months`} right={<Legend items={[{ color: P, label: 'Portfolio' }, { color: B, label: a.benchmark.symbol }]} />}>
          <div className="h-56">
            <ResponsiveContainer>
              <AreaChart data={growth} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} minTickGap={40} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={44} />
                <Tooltip
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <TooltipBox
                        title={dayToISO(label as number)}
                        rows={[
                          { color: P, label: 'Portfolio', value: pct(payload[0]?.payload.pdd) },
                          { color: B, label: a.benchmark.symbol, value: pct(payload[0]?.payload.bdd) },
                        ]}
                      />
                    ) : null
                  }
                />
                <Area dataKey="bdd" stroke={B} fill={B} fillOpacity={0.08} strokeWidth={1.5} isAnimationActive={false} />
                <Area dataKey="pdd" stroke={P} fill={P} fillOpacity={0.25} strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title={`Rolling ${rollYears}-year annualized return`}
          subtitle="What an investor entering on any day earned"
          right={
            <select className="rounded-md border border-line bg-bg px-2 py-0.5 text-xs" value={rollYears} onChange={(e) => setRollYears(+e.target.value)}>
              {[1, 3, 5, 10].map((y) => (
                <option key={y} value={y}>
                  {y}y
                </option>
              ))}
            </select>
          }
        >
          <div className="h-56">
            <ResponsiveContainer>
              <LineChart data={growth} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} minTickGap={40} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={44} />
                <ReferenceLine y={0} stroke="#555" />
                <Tooltip
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <TooltipBox
                        title={dayToISO(label as number)}
                        rows={[
                          { color: P, label: 'Portfolio', value: pct(payload[0]?.payload.rp) },
                          { color: B, label: a.benchmark.symbol, value: pct(payload[0]?.payload.rb) },
                        ]}
                      />
                    ) : null
                  }
                />
                <Line dataKey="rb" stroke={B} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
                <Line dataKey="rp" stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Calendar-year returns" className="lg:col-span-3" right={<Legend items={[{ color: P, label: 'Portfolio' }, { color: B, label: a.benchmark.symbol }]} />}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={annual} margin={{ top: 4, right: 8, left: 8, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="year" interval="preserveStartEnd" minTickGap={8} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={44} />
                <ReferenceLine y={0} stroke="#555" />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <TooltipBox
                        title={label}
                        rows={[
                          { color: P, label: 'Portfolio', value: signedPct(payload[0]?.payload.p) },
                          { color: B, label: a.benchmark.symbol, value: signedPct(payload[0]?.payload.b) },
                        ]}
                      />
                    ) : null
                  }
                />
                <Bar dataKey="p" fill={P} radius={[3, 3, 3, 3]} isAnimationActive={false} />
                <Bar dataKey="b" fill={B} radius={[3, 3, 3, 3]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Risk contribution vs. weight" subtitle="Who actually drives your portfolio's volatility" className="lg:col-span-2">
          <div className="space-y-2.5">
            {rc.map((r) => (
              <div key={r.s}>
                <div className="mb-0.5 flex justify-between text-xs">
                  <span className="font-mono font-semibold">{r.s}</span>
                  <span className="font-mono text-ink-2">
                    {pct(r.w, 0)} weight → <span className="text-ink">{pct(r.rc, 0)} risk</span>
                  </span>
                </div>
                <div className="relative h-4 rounded bg-bg">
                  <div className="absolute inset-y-0 left-0 rounded bg-[#444]" style={{ width: `${Math.max(0, r.w) * 100}%` }} title={`Weight ${pct(r.w)}`} />
                  <div className="absolute inset-y-1 left-0 rounded bg-s1" style={{ width: `${Math.max(0, Math.min(1, r.rc)) * 100}%` }} title={`Risk ${pct(r.rc)}`} />
                </div>
              </div>
            ))}
            <Legend items={[{ color: '#444', label: 'Capital weight' }, { color: P, label: 'Share of portfolio variance' }]} />
          </div>
        </Card>
      </div>

      <Card title="Full statistics" subtitle={`${a.aligned.days.length.toLocaleString()} trading days · ${a.portfolio.rebalances} rebalances · ${pct(a.portfolio.turnover, 0)} annual turnover`}>
        <MetricsTable a={a} />
      </Card>
    </div>
  );
}

function endLabel(len: number, text: string, color: string) {
  return (props: any) =>
    props.index === len - 1 ? (
      <text x={props.x + 6} y={props.y} dy={4} fill={color} fontSize={11} fontWeight={600}>
        {text}
      </text>
    ) : null;
}

function MetricsTable({ a }: { a: Analysis }) {
  const m = a.metrics;
  const b = a.benchmark.metrics;
  const rows: [string, string, string, string?][] = [
    ['Total return', pct(m.totalReturn), pct(b.totalReturn)],
    ['CAGR', pct(m.cagr, 2), pct(b.cagr, 2)],
    ['Volatility (ann.)', pct(m.volatility), pct(b.volatility)],
    ['Sharpe ratio', num(m.sharpe), num(b.sharpe)],
    ['Sortino ratio', num(m.sortino), num(b.sortino)],
    ['Calmar ratio', num(m.calmar), num(b.calmar)],
    ['Max drawdown', pct(m.maxDrawdown), pct(b.maxDrawdown)],
    ['Daily VaR (95%)', pct(m.var95, 2), pct(b.var95, 2), 'Historical: 1-in-20 days lose at least this much'],
    ['Daily CVaR (95%)', pct(m.cvar95, 2), pct(b.cvar95, 2), 'Average loss on the worst 5% of days'],
    ['Best year', signedPct(m.bestYear), signedPct(b.bestYear)],
    ['Worst year', signedPct(m.worstYear), signedPct(b.worstYear)],
    ['Positive months', pct(m.positiveMonths, 0), pct(b.positiveMonths, 0)],
    ['Skewness', num(m.skew), num(b.skew)],
    ['Excess kurtosis', num(m.kurtosis), num(b.kurtosis)],
    ['Beta', num(m.beta), '1.00'],
    ['Correlation', num(m.correlation), '1.00'],
    ['Alpha (ann.)', signedPct(m.alpha, 2), '—'],
    ['Tracking error', pct(m.trackingError), '—'],
    ['Information ratio', num(m.informationRatio), '—'],
    ['Upside capture', pct(m.upCapture, 0), '100%'],
    ['Downside capture', pct(m.downCapture, 0), '100%'],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
            <th className="py-2 font-medium">Metric</th>
            <th className="py-2 text-right font-medium">Portfolio</th>
            <th className="py-2 text-right font-medium">{a.benchmark.symbol}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, v1, v2, hint]) => (
            <tr key={k} className="border-b border-line/50 last:border-0" title={hint}>
              <td className="py-1.5 text-ink-2">{k}</td>
              <td className="py-1.5 text-right font-mono">{v1}</td>
              <td className="py-1.5 text-right font-mono text-ink-2">{v2}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
