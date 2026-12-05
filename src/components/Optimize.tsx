import { memo, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import type { AnalysisView as Analysis } from '../lib/analysis';
import type { DendroNode } from '../core/hrp';
import { dayToISO } from '../core/series';
import { downsample, num, pct, currencySymbol } from '../lib/format';
import { usePalette, type ChartPalette } from '../lib/palette';
import { Button, Card, ChartFigure, Legend, Notice, TooltipBox, ScrollX, edgeTick } from './ui';
import { ReliabilityNote } from './Reliability';
import { NOTES } from '../lib/reliability';

const yearEdgeTick = edgeTick((d) => dayToISO(d).slice(0, 4));
/** Above this many holdings, asset labels on the frontier are limited to the largest ones. */
const LABEL_LIMIT = 10;
/** Above this many holdings, the strategy table shows metrics and Apply before the per-asset weights. */
const WIDE_TABLE = 8;

export const Optimize = memo(function Optimize({ a, onApply }: { a: Analysis; onApply: (weights: number[], name: string) => void }) {
  const C = usePalette();
  const [selected, setSelected] = useState('hrp');
  const sel = a.strategies.find((s) => s.key === selected) ?? a.strategies[0];
  const cur = a.strategies[0];
  // "Your portfolio" keeps slot 1 (blue) everywhere in the app; the frontier is a
  // reference curve, so it is drawn in a neutral ink rather than a series colour.
  const FRONT = C.ink2;
  const YOURS = C.series[0];
  const STRAT = C.series[2];

  const frontier = a.frontier.map((p) => ({ x: p.vol, y: p.ret, sharpe: p.sharpe }));
  // Label assets on the chart only where the text has room: largest holdings first, and a
  // label is skipped when it would land on one already placed. The rest are in the tooltip and table.
  const labelled = useMemo(() => {
    const pts = a.symbols.map((s, i) => ({ s, w: a.weights[i], x: Math.sqrt(a.cov[i][i]), y: a.mu[i] }));
    const xr = Math.max(...pts.map((p) => p.x), 1e-9);
    const ys = pts.map((p) => p.y);
    const yr = Math.max(Math.max(...ys) - Math.min(...ys, 0), 1e-9);
    const placed: { x: number; y: number }[] = [];
    const out = new Set<string>();
    for (const p of [...pts].sort((u, v) => v.w - u.w)) {
      if (out.size >= LABEL_LIMIT) break;
      const nx = p.x / xr;
      const ny = p.y / yr;
      if (placed.some((q) => Math.abs(q.x - nx) < 0.14 && Math.abs(q.y - ny) < 0.07)) continue;
      placed.push({ x: nx, y: ny });
      out.add(p.s);
    }
    return out;
  }, [a]);
  const assets = a.assetStats.map((s, i) => ({ x: Math.sqrt(a.cov[i][i]), y: a.mu[i], label: s.symbol, tag: labelled.has(s.symbol) ? s.symbol : '' }));
  const wide = a.symbols.length > WIDE_TABLE;
  const strategies = a.strategies.map((s) => ({ x: s.exAnte.vol, y: s.exAnte.ret, label: s.name, key: s.key }));
  const bestSharpe = Math.max(...a.strategies.map((x) => x.metrics.sharpe));
  const minVar = a.strategies.find((s) => s.key === 'minvar');

  const compare = useMemo(
    () =>
      downsample(
        a.aligned.days.map((d, i) => ({ d, cur: cur.index[i], sel: sel.index[i] })),
        700,
      ),
    [a, cur, sel],
  );
  const curEnd = cur.index[cur.index.length - 1];
  const selEnd = sel.index[sel.index.length - 1];

  const weightHeads = a.symbols.map((s) => (
    <th key={s} scope="col" className="num px-2 py-2 text-right font-medium">
      {s}
    </th>
  ));
  const metricHeads = (
    <>
      <th scope="col" className="py-2 pl-3 text-right font-medium">
        CAGR
      </th>
      <th scope="col" className="py-2 pl-3 text-right font-medium">
        Volatility
      </th>
      <th scope="col" className="py-2 pl-3 text-right font-medium">
        Sharpe
      </th>
      <th scope="col" className="whitespace-nowrap py-2 pl-3 text-right font-medium">
        Max drawdown
      </th>
      <th scope="col" className="py-2 pl-3">
        <span className="sr-only">Action</span>
      </th>
    </>
  );

  if (a.symbols.length < 2) {
    return (
      <Notice tone="info" title="Optimizers need at least two holdings">
        Add another ticker to your portfolio to compare allocation methods. With a single asset there is nothing to allocate between.
      </Notice>
    );
  }

  return (
    <div className="space-y-4">
      {a.maxWeightRaised && (
        <Notice tone="warn" title="The max weight was too low for this many holdings">
          With {a.symbols.length} holdings, no asset may hold less than {pct(1 / a.symbols.length, 1)} if the weights are to add up to 100%, so the optimizers used a cap
          of {pct(a.maxWeightUsed, 1)} instead of the one in the settings. That makes minimum variance and max Sharpe the same as equal weight here.
        </Notice>
      )}
      <Notice tone="warn" title="These backtests are in-sample">
        Each optimizer is fitted on the same period it is then tested on, so its past results look better than you should expect going forward. The note under each
        strategy below says how it did when the same method was rebalanced on past data only.
      </Notice>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card
          title="Efficient frontier"
          subtitle={`The best expected return for each level of volatility without short selling${a.maxWeightUsed < 1 ? `, with no asset above ${pct(a.maxWeightUsed, 0)}` : ''}. Click a strategy dot to compare it below.`}
          className="xl:col-span-3"
        >
          <div className="mb-2">
            <Legend
              items={[
                { color: FRONT, label: 'Efficient frontier' },
                { color: C.neutral, label: 'Single assets', kind: 'box' },
                { color: STRAT, label: 'Strategies', kind: 'box' },
                { color: YOURS, label: 'Your portfolio', kind: 'box' },
              ]}
            />
          </div>
          <ChartFigure
            heightClass="h-80"
            summary={
              <>
                Your portfolio is expected to return {pct(cur.exAnte.ret)} a year with {pct(cur.exAnte.vol)} volatility, based on the historical averages of this period.
                {minVar && <> The lowest-risk long-only mix gets volatility down to {pct(minVar.exAnte.vol)}.</>}
              </>
            }
            table={{
              caption: 'Expected return and volatility of each strategy and asset',
              columns: ['Point', 'Expected return', 'Volatility'],
              rows: [...strategies.map((s) => [s.label, pct(s.y), pct(s.x)]), ...assets.map((s) => [s.label, pct(s.y), pct(s.x)])],
            }}
          >
            <ResponsiveContainer>
              <ScatterChart accessibilityLayer={false} margin={{ top: 10, right: 24, left: 0, bottom: 16 }}>
                <CartesianGrid />
                <XAxis
                  type="number"
                  dataKey="x"
                  name="Volatility"
                  tickFormatter={(v) => pct(v, 0)}
                  domain={[0, 'auto']}
                  label={{ value: 'Volatility per year', position: 'insideBottom', offset: -12, fill: C.ink2, fontSize: 12, className: 'axis-title' }}
                />
                <YAxis type="number" dataKey="y" name="Return" tickFormatter={(v) => pct(v, 0)} width={48} />
                <ZAxis range={[64, 64]} />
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
                <Scatter data={frontier} line={{ stroke: FRONT, strokeWidth: 1.5 }} fill={FRONT} shape={() => <g />} isAnimationActive={false} />
                <Scatter data={assets} fill={C.neutral} isAnimationActive={false} label={{ dataKey: 'tag', position: 'right', fill: C.ink2, fontSize: 11, stroke: C.surface, strokeWidth: 3, paintOrder: 'stroke' }} />
                <Scatter
                  // drawn last = on top: the selected strategy, then your portfolio above everything
                  data={[...strategies].sort((p, q) => (p.key === 'current' ? 2 : p.key === selected ? 1 : 0) - (q.key === 'current' ? 2 : q.key === selected ? 1 : 0))}
                  isAnimationActive={false}
                  shape={(props: any) => {
                    const isCur = props.payload.key === 'current';
                    const isSel = props.payload.key === selected;
                    return (
                      <g className="cursor-pointer" onClick={() => setSelected(props.payload.key)}>
                        <circle cx={props.cx} cy={props.cy} r={12} fill="transparent" />
                        <circle cx={props.cx} cy={props.cy} r={isSel || isCur ? 6 : 4.5} fill={isCur ? YOURS : STRAT} stroke={C.surface} strokeWidth={2} />
                        {(isSel || isCur) && (
                          <text x={props.cx + 10} y={props.cy - 9} fill={C.ink} fontSize={12} fontWeight={500} stroke={C.surface} strokeWidth={3} paintOrder="stroke">
                            {props.payload.label}
                          </text>
                        )}
                      </g>
                    );
                  }}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </ChartFigure>
        </Card>

        <Card title="HRP cluster tree" subtitle="Assets that move together are joined low in the tree. HRP splits money between clusters first, then within them." className="xl:col-span-2">
          <Dendrogram tree={a.hrpTree} symbols={a.symbols} weights={a.strategies.find((s) => s.key === 'hrp')!.weights} C={C} />
        </Card>
      </div>

      <Card
        title="Allocation strategies"
        subtitle={`Pick a strategy to compare it with your portfolio below. Apply copies its weights into your portfolio and returns you to the overview.${wide ? ' With this many holdings the weights come after the results; scroll the table sideways to see them.' : ''}`}
      >
        <ScrollX label="Allocation strategies">
          <table className="w-full text-base">
            <caption className="sr-only">Weights and backtest results of each allocation strategy</caption>
            <thead>
              <tr className="border-b border-line text-left text-sm text-ink-2">
                <th scope="col" className={`py-2 pl-2 pr-3 font-medium ${wide ? 'sticky left-0 z-10 bg-surface' : ''}`}>
                  Strategy
                </th>
                {!wide && weightHeads}
                {metricHeads}
                {wide && weightHeads}
              </tr>
            </thead>
            <tbody>
              {a.strategies.map((s) => {
                const isSel = selected === s.key;
                const rowBg = isSel ? 'bg-accent-soft' : 'bg-surface';
                const weights = s.weights.map((w, i) => (
                  <td key={a.symbols[i]} className="num px-2 py-2 text-right align-top text-sm">
                    <div className={w < 0.005 ? 'text-ink-3' : ''}>{pct(w, 0)}</div>
                    <div className="ml-auto mt-1 h-1 w-10 rounded-full bg-surface-2" aria-hidden>
                      <div className="h-1 rounded-full" style={{ width: `${w * 100}%`, background: C.series[0] }} />
                    </div>
                  </td>
                ));
                const metrics = (
                  <>
                    <td className="num py-2 pl-3 text-right align-top">{pct(s.metrics.cagr)}</td>
                    <td className="num py-2 pl-3 text-right align-top">{pct(s.metrics.volatility)}</td>
                    <td className="num py-2 pl-3 text-right align-top">
                      {num(s.metrics.sharpe)}
                      {s.metrics.sharpe === bestSharpe && <span className="block font-sans text-xs text-good">highest</span>}
                    </td>
                    <td className="num py-2 pl-3 text-right align-top">{pct(s.metrics.maxDrawdown)}</td>
                    <td className={`py-2 pl-3 text-right align-top ${wide ? 'pr-3' : 'pr-2'}`}>
                      {s.key === 'current' ? (
                        <span className="text-xs text-ink-3">Current</span>
                      ) : (
                        <Button size="sm" onClick={() => onApply(s.weights, s.name)} aria-label={`Apply ${s.name} weights to your portfolio`}>
                          Apply
                        </Button>
                      )}
                    </td>
                  </>
                );
                return (
                  <tr key={s.key} className={`border-b border-line last:border-0 ${isSel ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}>
                    <th scope="row" className={`py-2 pl-2 pr-3 text-left font-normal ${wide ? `sticky left-0 z-10 ${rowBg}` : ''}`}>
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input type="radio" name="compare-strategy" className="mt-1 h-4 w-4 shrink-0" checked={isSel} onChange={() => setSelected(s.key)} />
                        <span className={wide ? 'w-[11rem]' : 'min-w-[12rem]'}>
                          <span className="block font-medium text-ink">{s.name}</span>
                          <span className="block text-xs text-ink-2">{s.description}</span>
                          {NOTES.strategy(s.key) && <span className="mt-0.5 block text-xs text-ink-3">{NOTES.strategy(s.key)}</span>}
                        </span>
                      </label>
                    </th>
                    {!wide && weights}
                    {metrics}
                    {wide && weights}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollX>
      </Card>

      <ReliabilityNote>{NOTES.optimizeBanner}</ReliabilityNote>

      <Card title={`Your portfolio against ${sel.name}`} subtitle={`Growth of ${currencySymbol()}1 with the same rebalancing and costs. The vertical scale is logarithmic.`}>
        <div className="mb-2">
          <Legend
            items={[
              { color: YOURS, label: 'Your portfolio' },
              { color: STRAT, label: sel.name },
            ]}
          />
        </div>
        <ChartFigure
          heightClass="h-64"
          summary={
            sel.key === 'current' ? (
              <>Pick another strategy in the table to compare it with your portfolio.</>
            ) : (
              <>
                {currencySymbol()}1 grew to {num(curEnd)} in your portfolio and to {num(selEnd)} with {sel.name}. Its max drawdown was {pct(sel.metrics.maxDrawdown)} against your{' '}
                {pct(cur.metrics.maxDrawdown)}.
              </>
            )
          }
        >
          <ResponsiveContainer>
            <LineChart accessibilityLayer={false} data={compare} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(d) => dayToISO(d).slice(0, 4)} tick={yearEdgeTick} minTickGap={40} />
              <YAxis scale="log" domain={['auto', 'auto']} tickFormatter={(v) => `${num(v, 1)}×`} width={44} />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox
                      title={dayToISO(label as number)}
                      rows={[
                        { color: YOURS, label: 'Your portfolio', value: `${num(payload[0]?.payload.cur)}×` },
                        { color: STRAT, label: sel.name, value: `${num(payload[0]?.payload.sel)}×` },
                      ]}
                    />
                  ) : null
                }
              />
              <Line dataKey="sel" name={sel.name} stroke={STRAT} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="cur" name="Your portfolio" stroke={YOURS} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </ChartFigure>
      </Card>
    </div>
  );
});

function Dendrogram({ tree, symbols, weights, C }: { tree: DendroNode; symbols: string[]; weights: number[]; C: ChartPalette }) {
  const n = symbols.length;
  // Narrow enough that labels stay at full size on a phone; wider when there are many leaves,
  // in which case the tree scrolls sideways instead of shrinking the text.
  const longest = Math.max(...symbols.map((s) => s.length), 4);
  // monospace at 12px is about 7.3px a character, plus a gap so neighbouring labels never touch
  const W = Math.max(340, n * Math.max(44, Math.ceil(longest * 7.3) + 10));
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
  const top = order.reduce((b, i) => (weights[i] > weights[b] ? i : b), order[0]);
  const fs = 12;
  return (
    <figure>
      <ScrollX label="HRP cluster tree">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-64 w-full sm:h-72" style={{ minWidth: Math.round(W * 0.9) }} role="img" aria-label={`Cluster tree. Leaf order: ${order.map((i) => `${symbols[i]} ${pct(weights[i], 0)}`).join(', ')}.`}>
          {lines.map((l, i) => (
            <path key={i} d={l.d} fill="none" stroke={C.series[0]} strokeWidth={2} strokeLinejoin="round" />
          ))}
          {order.map((leaf) => (
            <g key={leaf}>
              <text x={xOf.get(leaf)} y={H - padB + 16} textAnchor="middle" fill={C.ink} fontSize={fs} fontFamily="IBM Plex Mono, monospace" fontWeight={500}>
                {symbols[leaf]}
              </text>
              <text x={xOf.get(leaf)} y={H - padB + 32} textAnchor="middle" fill={C.ink2} fontSize={fs - 1} fontFamily="IBM Plex Mono, monospace">
                {pct(weights[leaf], 0)}
              </text>
            </g>
          ))}
        </svg>
      </ScrollX>
      <figcaption className="mt-2 text-sm text-ink-2">
        Read the tree from the bottom: the lower two assets join, the more alike they have moved. The figure under each ticker is its HRP weight; {symbols[top]} gets the
        most at {pct(weights[top], 0)}.
      </figcaption>
    </figure>
  );
}
