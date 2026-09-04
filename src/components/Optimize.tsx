import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { Analysis } from '../lib/analysis';
import type { DendroNode } from '../core/hrp';
import { dayToISO } from '../core/series';
import { downsample, num, pct } from '../lib/format';
import { Button, Card, Legend, SERIES, TooltipBox } from './ui';

export function Optimize({ a, onApply }: { a: Analysis; onApply: (weights: number[]) => void }) {
  const [selected, setSelected] = useState('hrp');
  const sel = a.strategies.find((s) => s.key === selected) ?? a.strategies[0];
  const cur = a.strategies[0];

  const frontier = a.frontier.map((p) => ({ x: p.vol, y: p.ret, sharpe: p.sharpe }));
  const assets = a.assetStats.map((s, i) => ({ x: Math.sqrt(a.cov[i][i]), y: a.mu[i], label: s.symbol }));
  const strategies = a.strategies.map((s) => ({ x: s.exAnte.vol, y: s.exAnte.ret, label: s.name, key: s.key }));

  const compare = useMemo(
    () =>
      downsample(
        a.aligned.days.map((d, i) => ({ d, cur: cur.index[i], sel: sel.index[i] })),
        700,
      ),
    [a, cur, sel],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl border border-s4/40 bg-s4/5 p-3 text-xs text-ink-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-s4" />
        <p>
          Optimizers are fit on the <b className="text-ink">entire</b> selected period, so their backtests are in-sample and flattering. Methods that don't use return
          estimates (minimum variance, risk parity, HRP) tend to hold up best out-of-sample. Max Sharpe is the most fragile. Not investment advice.
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card title="Efficient frontier" subtitle={`Long-only${a.shrinkage != null ? ` · Ledoit-Wolf shrinkage ${pct(a.shrinkage, 0)}` : ''}`} className="xl:col-span-3">
          <div className="h-80">
            <ResponsiveContainer>
              <ScatterChart margin={{ top: 10, right: 24, left: 8, bottom: 8 }}>
                <CartesianGrid />
                <XAxis type="number" dataKey="x" name="Volatility" tickFormatter={(v) => pct(v, 0)} domain={[0, 'auto']} label={{ value: 'Volatility (annualized)', position: 'insideBottom', offset: -4, fill: '#9c9c9c', fontSize: 11 }} />
                <YAxis type="number" dataKey="y" name="Return" tickFormatter={(v) => pct(v, 0)} width={48} />
                <ZAxis range={[60, 60]} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload;
                    if (!active || !p) return null;
                    return (
                      <TooltipBox
                        title={p.label ?? 'Frontier portfolio'}
                        rows={[
                          { label: 'Expected return', value: pct(p.y) },
                          { label: 'Volatility', value: pct(p.x) },
                          ...(p.sharpe != null ? [{ label: 'Sharpe', value: num(p.sharpe) }] : []),
                        ]}
                      />
                    );
                  }}
                />
                <Scatter data={frontier} line={{ stroke: SERIES[0], strokeWidth: 2 }} fill={SERIES[0]} shape={() => <g />} isAnimationActive={false} />
                <Scatter data={assets} fill="#6b6b6b" isAnimationActive={false} label={{ dataKey: 'label', position: 'right', fill: '#9c9c9c', fontSize: 10 }} />
                <Scatter
                  data={strategies}
                  isAnimationActive={false}
                  shape={(props: any) => {
                    const isCur = props.payload.key === 'current';
                    const isSel = props.payload.key === selected;
                    return (
                      <g style={{ cursor: 'pointer' }} onClick={() => setSelected(props.payload.key)}>
                        <circle cx={props.cx} cy={props.cy} r={isSel || isCur ? 7 : 5} fill={isCur ? SERIES[1] : SERIES[2]} stroke="#191919" strokeWidth={2} />
                        {(isSel || isCur) && (
                          <text x={props.cx + 10} y={props.cy - 8} fill="#efefef" fontSize={11} fontWeight={600}>
                            {props.payload.label}
                          </text>
                        )}
                      </g>
                    );
                  }}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[{ color: SERIES[0], label: 'Efficient frontier' }, { color: '#6b6b6b', label: 'Single assets' }, { color: SERIES[2], label: 'Strategies (click)' }, { color: SERIES[1], label: 'Your portfolio' }]} />
        </Card>

        <Card title="HRP cluster tree" subtitle="ML: hierarchical clustering on correlation distance. Assets that move together sit together." className="xl:col-span-2">
          <Dendrogram tree={a.hrpTree} symbols={a.symbols} weights={a.strategies.find((s) => s.key === 'hrp')!.weights} />
        </Card>
      </div>

      <Card title="Allocation strategies" subtitle="Click a row to compare it below. Apply copies the weights into your portfolio.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
                <th className="py-2 pr-3 font-medium">Strategy</th>
                {a.symbols.map((s) => (
                  <th key={s} className="px-1.5 py-2 text-right font-mono font-medium">
                    {s}
                  </th>
                ))}
                <th className="py-2 pl-3 text-right font-medium">CAGR</th>
                <th className="py-2 pl-3 text-right font-medium">Vol</th>
                <th className="py-2 pl-3 text-right font-medium">Sharpe</th>
                <th className="py-2 pl-3 text-right font-medium">Max DD</th>
                <th className="py-2 pl-3" />
              </tr>
            </thead>
            <tbody>
              {a.strategies.map((s) => {
                const best = Math.max(...a.strategies.map((x) => x.metrics.sharpe));
                return (
                  <tr
                    key={s.key}
                    onClick={() => setSelected(s.key)}
                    className={`cursor-pointer border-b border-line/50 last:border-0 ${selected === s.key ? 'bg-panel-2' : 'hover:bg-panel-2/50'}`}
                  >
                    <td className="py-2 pr-3">
                      <div className="font-medium">{s.name}</div>
                      <div className="text-[11px] text-ink-3">{s.description}</div>
                    </td>
                    {s.weights.map((w, i) => (
                      <td key={i} className="px-1.5 py-2 text-right font-mono text-xs">
                        <div className={w < 0.005 ? 'text-ink-3' : ''}>{pct(w, 0)}</div>
                        <div className="ml-auto mt-0.5 h-1 w-10 rounded bg-bg">
                          <div className="h-1 rounded bg-s1" style={{ width: `${w * 100}%` }} />
                        </div>
                      </td>
                    ))}
                    <td className="py-2 pl-3 text-right font-mono">{pct(s.metrics.cagr)}</td>
                    <td className="py-2 pl-3 text-right font-mono">{pct(s.metrics.volatility)}</td>
                    <td className="py-2 pl-3 text-right font-mono">
                      <span className="inline-flex items-center gap-1">
                        {s.metrics.sharpe === best && <CheckCircle2 size={12} className="text-good" aria-label="Best Sharpe" />}
                        {num(s.metrics.sharpe)}
                      </span>
                    </td>
                    <td className="py-2 pl-3 text-right font-mono">{pct(s.metrics.maxDrawdown)}</td>
                    <td className="py-2 pl-3 text-right">
                      {s.key !== 'current' && (
                        <Button
                          onClick={() => {
                            onApply(s.weights);
                          }}
                        >
                          Apply
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`Your portfolio vs. ${sel.name}`} subtitle="Growth of $1, same rebalancing and costs" right={<Legend items={[{ color: SERIES[0], label: 'Your portfolio' }, { color: SERIES[2], label: sel.name }]} />}>
        <div className="h-64">
          <ResponsiveContainer>
            <LineChart data={compare} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(d) => dayToISO(d).slice(0, 4)} minTickGap={40} />
              <YAxis scale="log" domain={['auto', 'auto']} tickFormatter={(v) => `${num(v, 1)}×`} width={44} />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox
                      title={dayToISO(label as number)}
                      rows={[
                        { color: SERIES[0], label: 'Your portfolio', value: `${num(payload[0]?.payload.cur)}×` },
                        { color: SERIES[2], label: sel.name, value: `${num(payload[0]?.payload.sel)}×` },
                      ]}
                    />
                  ) : null
                }
              />
              <Line dataKey="cur" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="sel" stroke={SERIES[2]} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}

function Dendrogram({ tree, symbols, weights }: { tree: DendroNode; symbols: string[]; weights: number[] }) {
  const n = symbols.length;
  const W = 420;
  const H = 260;
  const padB = 46;
  const padT = 10;
  const maxH = tree.height || 1;
  const order: number[] = [];
  const walk = (nd: DendroNode): void => {
    if (nd.left && nd.right) {
      walk(nd.left);
      walk(nd.right);
    } else order.push(nd.members[0]);
  };
  walk(tree);
  const xOf = new Map<number, number>();
  order.forEach((leaf, i) => xOf.set(leaf, ((i + 0.5) / n) * W));
  const y = (h: number) => padT + (1 - h / maxH) * (H - padB - padT);
  const lines: { d: string }[] = [];
  const pos = (nd: DendroNode): number => {
    if (!nd.left || !nd.right) return xOf.get(nd.members[0])!;
    const xl = pos(nd.left);
    const xr = pos(nd.right);
    lines.push({ d: `M${xl},${y(nd.left.height)} V${y(nd.height)} H${xr} V${y(nd.right.height)}` });
    return (xl + xr) / 2;
  };
  pos(tree);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-72 w-full" role="img" aria-label="Dendrogram of asset clusters">
      {lines.map((l, i) => (
        <path key={i} d={l.d} fill="none" stroke="#338ced" strokeWidth={2} strokeLinejoin="round" />
      ))}
      {order.map((leaf) => (
        <g key={leaf}>
          <text x={xOf.get(leaf)} y={H - padB + 16} textAnchor="middle" fill="#efefef" fontSize={11} className="font-mono" fontWeight={600}>
            {symbols[leaf]}
          </text>
          <text x={xOf.get(leaf)} y={H - padB + 32} textAnchor="middle" fill="#9c9c9c" fontSize={10} className="font-mono">
            {pct(weights[leaf], 0)}
          </text>
        </g>
      ))}
    </svg>
  );
}
