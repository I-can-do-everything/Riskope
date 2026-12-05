import { memo, useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { calendarReturns, drawdowns, rollingCagr } from '../core/metrics';
import { dayToISO } from '../core/series';
import { compactMoney, downsample, money, num, pct, signedPct } from '../lib/format';
import { usePalette } from '../lib/palette';
import { Button, Card, ChartFigure, Kpi, Legend, Segmented, TooltipBox, ScrollX, edgeTick } from './ui';
import { downloadText, resultsCsv } from '../lib/export';
import { DataCoverageCard } from './DataCoverage';

const yearTick = (d: number) => dayToISO(d).slice(0, 4);
const yearEdgeTick = edgeTick(yearTick);

/** Last value of each calendar year, for the chart data tables. */
function yearEnds<T>(days: number[], pick: (i: number) => T): { year: string; v: T }[] {
  const out: { year: string; v: T }[] = [];
  for (let i = 0; i < days.length; i++) {
    const y = dayToISO(days[i]).slice(0, 4);
    if (i === days.length - 1 || dayToISO(days[i + 1]).slice(0, 4) !== y) out.push({ year: y, v: pick(i) });
  }
  return out;
}

export const Overview = memo(function Overview({ a, initial, monthly }: { a: Analysis; initial: number; monthly: number }) {
  const C = usePalette();
  const P = C.series[0];
  const B = C.series[1];
  const [log, setLog] = useState<'log' | 'linear'>('log');
  const [rollYears, setRollYears] = useState(3);
  const m = a.metrics;
  const bm = a.benchmark.metrics;
  const bs = a.benchmark.symbol;
  const days = a.aligned.days;

  const dd = useMemo(() => ({ p: drawdowns(a.portfolio.index), b: drawdowns(a.benchmark.index) }), [a]);
  const roll = useMemo(() => ({ p: rollingCagr(a.portfolio.index, days, rollYears), b: rollingCagr(a.benchmark.index, days, rollYears) }), [a, days, rollYears]);

  const growth = useMemo(
    () =>
      downsample(
        days.map((d, i) => ({
          d,
          p: a.portfolio.index[i] * initial,
          b: a.benchmark.index[i] * initial,
          pdd: dd.p[i],
          bdd: dd.b[i],
          rp: roll.p[i],
          rb: roll.b[i],
        })),
      ),
    [a, days, initial, dd, roll],
  );

  const annual = useMemo(() => {
    const p = calendarReturns(a.portfolio.index, days, 'year');
    const b = calendarReturns(a.benchmark.index, days, 'year');
    return p.map((x, i) => ({ year: x.label, p: x.ret, b: b[i]?.ret ?? 0 }));
  }, [a, days]);

  const tables = useMemo(() => {
    const ends = yearEnds(days, (i) => i);
    const ddByYear = new Map<string, [number, number]>();
    days.forEach((d, i) => {
      const y = dayToISO(d).slice(0, 4);
      const cur = ddByYear.get(y) ?? [0, 0];
      ddByYear.set(y, [Math.min(cur[0], dd.p[i]), Math.min(cur[1], dd.b[i])]);
    });
    return {
      growth: ends.map(({ year, v: i }) => [year, money(a.portfolio.index[i] * initial), money(a.benchmark.index[i] * initial)]),
      dd: [...ddByYear].map(([y, [p, b]]) => [y, pct(p), pct(b)]),
      roll: ends.filter(({ v: i }) => roll.p[i] != null).map(({ year, v: i }) => [year, pct(roll.p[i]), pct(roll.b[i])]),
    };
  }, [a, days, dd, roll, initial]);

  const rollStats = useMemo(() => {
    const v = roll.p.filter((x): x is number => x != null && Number.isFinite(x));
    if (!v.length) return null;
    const s = [...v].sort((x, y) => x - y);
    return { min: s[0], max: s[s.length - 1], med: s[Math.floor(s.length / 2)], negShare: v.filter((x) => x < 0).length / v.length };
  }, [roll]);

  const rc = a.symbols.map((s, i) => ({ s, w: a.weights[i], rc: a.riskContrib[i] }));
  const topRisk = [...rc].sort((x, y) => y.rc - x.rc)[0];
  const finalValue = a.portfolio.value[a.portfolio.value.length - 1];
  const invested = a.portfolio.invested[a.portfolio.invested.length - 1];
  const finalGrowth = a.portfolio.index[a.portfolio.index.length - 1] * initial;
  const finalBench = a.benchmark.index[a.benchmark.index.length - 1] * initial;
  const worstYear = annual.reduce((w, x) => (x.p < w.p ? x : w), annual[0]);

  const cmp = (x: number, y: number, fmt: (v: number) => string, higherIsBetter: boolean, words: [string, string]) => {
    const better = higherIsBetter ? x >= y : x <= y;
    const higher = x >= y;
    return { better, text: `${higher ? words[0] : words[1]} than ${bs} (${fmt(y)})` };
  };

  const tip = (rows: (p: any) => { color?: string; label: string; value: string }[], title: (l: any) => string = (l) => dayToISO(l as number)) =>
    ({ active, payload, label }: any) =>
      active && payload?.length ? <TooltipBox title={title(label)} rows={rows(payload[0].payload)} /> : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <Kpi label="CAGR" value={pct(m.cagr)} compare={cmp(m.cagr, bm.cagr, pct, true, ['Higher', 'Lower'])} hint="Compound annual growth rate: the steady yearly return that would turn the starting amount into the final one. Time-weighted, so monthly additions do not count as growth." />
        <Kpi label="Volatility" value={pct(m.volatility)} compare={cmp(m.volatility, bm.volatility, pct, false, ['Higher', 'Lower'])} hint="How much daily returns swing, expressed per year (annualized standard deviation)." />
        <Kpi label="Sharpe ratio" value={num(m.sharpe)} compare={cmp(m.sharpe, bm.sharpe, num, true, ['Higher', 'Lower'])} hint="Return above the risk-free rate for each unit of volatility. Higher means more return for the swings you sit through." />
        <Kpi label="Max drawdown" value={pct(m.maxDrawdown)} compare={cmp(m.maxDrawdown, bm.maxDrawdown, pct, true, ['Shallower', 'Deeper'])} hint="The largest fall from a previous high to a later low." />
        <Kpi label="Sortino ratio" value={num(m.sortino)} compare={cmp(m.sortino, bm.sortino, num, true, ['Higher', 'Lower'])} hint="Like the Sharpe ratio, but only downside swings count as risk." />
        <Kpi label="Final balance" value={money(finalValue)} sub={monthly ? `${money(invested)} put in, including monthly additions` : `From ${money(invested)} invested`} />
      </div>

      <Card
        title={`Growth of ${money(initial)}`}
        subtitle="Dividends reinvested, after the rebalancing and trading costs you set. Time-weighted, so monthly additions are left out of this line."
        right={
          <>
            <Segmented label="Vertical scale" value={log} onChange={setLog} options={[{ value: 'log', label: 'Log', title: 'Equal distances mean equal percentage changes' }, { value: 'linear', label: 'Linear' }]} />
            <Button size="sm" onClick={() => downloadText(`riskope-${a.symbols.join('-').slice(0, 60)}.csv`, resultsCsv(a, initial))} title="Download daily values, growth and drawdowns as CSV">
              <Download size={14} aria-hidden /> CSV
            </Button>
          </>
        }
      >
        <div className="mb-2">
          <Legend items={[{ color: P, label: 'Your portfolio' }, { color: B, label: bs }]} />
        </div>
        <ChartFigure
          summary={
            <>
              {money(initial)} in your portfolio grew to {money(finalGrowth)} ({pct(m.cagr)} a year), against {money(finalBench)} ({pct(bm.cagr)} a year) in {bs} over the same
              days.
            </>
          }
          table={{ caption: `Year-end value of ${money(initial)}`, columns: ['Year end', 'Your portfolio', bs], rows: tables.growth }}
        >
          <ResponsiveContainer>
            <LineChart accessibilityLayer={false} data={growth} margin={{ top: 8, right: 64, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} tick={yearEdgeTick} minTickGap={40} />
              <YAxis scale={log === 'log' ? 'log' : 'auto'} domain={['auto', 'auto']} tickFormatter={compactMoney} width={52} allowDataOverflow />
              <Tooltip
                content={tip((p) => [
                  { color: P, label: 'Your portfolio', value: money(p.p) },
                  { color: B, label: bs, value: money(p.b) },
                ])}
              />
              <Line dataKey="b" name={bs} stroke={B} strokeWidth={2} dot={false} isAnimationActive={false} label={endLabel(growth.length, bs, C.ink2, B, C.surface)} />
              <Line dataKey="p" name="Your portfolio" stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} label={endLabel(growth.length, 'Portfolio', C.ink2, P, C.surface)} />
            </LineChart>
          </ResponsiveContainer>
        </ChartFigure>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Drawdowns" subtitle="How far each line sat below its previous high on every day.">
          <div className="mb-2">
            <Legend items={[{ color: P, label: 'Your portfolio' }, { color: B, label: bs }]} />
          </div>
          <ChartFigure
            heightClass="h-56"
            summary={
              <>
                The deepest fall was {pct(m.maxDrawdown)} for your portfolio and {pct(bm.maxDrawdown)} for {bs}. The longest stretch below a previous high lasted about{' '}
                {Math.max(1, Math.round(m.maxDrawdownDays / 30))} months.
              </>
            }
            table={{ caption: 'Deepest drawdown in each calendar year', columns: ['Year', 'Your portfolio', bs], rows: tables.dd }}
          >
            <ResponsiveContainer>
              <AreaChart accessibilityLayer={false} data={growth} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} tick={yearEdgeTick} minTickGap={40} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={44} />
                <Tooltip
                  content={tip((p) => [
                    { color: P, label: 'Your portfolio', value: pct(p.pdd) },
                    { color: B, label: bs, value: pct(p.bdd) },
                  ])}
                />
                <Area dataKey="bdd" name={bs} stroke={B} fill={B} fillOpacity={0.08} strokeWidth={1.5} isAnimationActive={false} />
                <Area dataKey="pdd" name="Your portfolio" stroke={P} fill={P} fillOpacity={0.14} strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </ChartFigure>
        </Card>

        <Card
          title={`Rolling ${rollYears}-year return`}
          subtitle="The yearly return someone would have earned buying on any day and holding for the whole window."
          right={<Segmented label="Window length" value={rollYears} onChange={setRollYears} options={[1, 3, 5, 10].map((y) => ({ value: y, label: `${y}y`, title: `${y}-year windows` }))} />}
        >
          <div className="mb-2">
            <Legend items={[{ color: P, label: 'Your portfolio' }, { color: B, label: bs }]} />
          </div>
          <ChartFigure
            heightClass="h-56"
            summary={
              rollStats ? (
                <>
                  Across every {rollYears}-year window, your portfolio returned between {pct(rollStats.min)} and {pct(rollStats.max)} a year, with a median of{' '}
                  {pct(rollStats.med)}. {rollStats.negShare > 0 ? `${pct(rollStats.negShare, 0)} of windows ended with a loss.` : 'No window ended with a loss.'}
                </>
              ) : (
                <>The selected period is shorter than {rollYears} years, so there are no complete windows yet. Pick a shorter window or a wider date range.</>
              )
            }
            table={{ caption: `Rolling ${rollYears}-year annualized return at each year end`, columns: ['Year end', 'Your portfolio', bs], rows: tables.roll }}
          >
            <ResponsiveContainer>
              <LineChart accessibilityLayer={false} data={growth} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} tick={yearEdgeTick} minTickGap={40} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={44} />
                <ReferenceLine y={0} stroke={C.axis} />
                <Tooltip
                  content={tip((p) => [
                    { color: P, label: 'Your portfolio', value: pct(p.rp) },
                    { color: B, label: bs, value: pct(p.rb) },
                  ])}
                />
                <Line dataKey="rb" name={bs} stroke={B} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
                <Line dataKey="rp" name="Your portfolio" stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartFigure>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card title="Calendar-year returns" className="xl:col-span-3">
          <div className="mb-2">
            <Legend items={[{ color: P, label: 'Your portfolio', kind: 'box' }, { color: B, label: bs, kind: 'box' }]} />
          </div>
          <ChartFigure
            heightClass="h-64"
            summary={
              worstYear ? (
                <>
                  Your portfolio's best calendar year returned {signedPct(m.bestYear)} and its worst, {worstYear.year}, returned {signedPct(worstYear.p)}
                  {worstYear.b != null ? `, when ${bs} returned ${signedPct(worstYear.b)}` : ''}. Partial first and last years are included as they are.
                </>
              ) : (
                'No full calendar year in the selected range.'
              )
            }
            table={{ caption: 'Calendar-year returns', columns: ['Year', 'Your portfolio', bs], rows: annual.map((r) => [r.year, signedPct(r.p), signedPct(r.b)]) }}
          >
            <ResponsiveContainer>
              <BarChart accessibilityLayer={false} data={annual} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%">
                <CartesianGrid vertical={false} />
                <XAxis dataKey="year" interval="preserveStartEnd" minTickGap={8} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={44} />
                <ReferenceLine y={0} stroke={C.axis} />
                <Tooltip
                  cursor={{ fill: 'var(--surface-2)' }}
                  content={tip(
                    (p) => [
                      { color: P, label: 'Your portfolio', value: signedPct(p.p) },
                      { color: B, label: bs, value: signedPct(p.b) },
                    ],
                    (l) => String(l),
                  )}
                />
                <Bar dataKey="p" name="Your portfolio" fill={P} radius={[2, 2, 2, 2]} maxBarSize={14} isAnimationActive={false} />
                <Bar dataKey="b" name={bs} fill={B} radius={[2, 2, 2, 2]} maxBarSize={14} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </ChartFigure>
        </Card>

        <Card title="Risk contribution against weight" subtitle="What share of the portfolio's swings each holding causes, next to how much money it holds." className="xl:col-span-2">
          <ul className="space-y-3">
            {rc.map((r) => (
              <li key={r.s}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="num font-medium">{r.s}</span>
                  <span className="text-xs text-ink-2">
                    <span className="num">{pct(r.w, 0)}</span> of money, <span className="font-medium text-ink"><span className="num">{pct(r.rc, 0)}</span> of risk</span>
                  </span>
                </div>
                <div className="space-y-0.5" aria-hidden>
                  <div className="h-1.5 rounded-full bg-surface-2">
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(1, r.w)) * 100}%`, background: C.neutral }} />
                  </div>
                  <div className="h-1.5 rounded-full bg-surface-2">
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(1, r.rc)) * 100}%`, background: P }} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-line pt-3">
            <Legend
              items={[
                { color: C.neutral, label: 'Share of money', kind: 'box' },
                { color: P, label: 'Share of the risk', kind: 'box' },
              ]}
            />
            {topRisk && rc.length > 1 && (
              <p className="mt-2 text-sm text-ink-2">
                {topRisk.s} holds {pct(topRisk.w, 0)} of the money but causes {pct(topRisk.rc, 0)} of the portfolio's day-to-day swings (its variance).
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card
        title="Full statistics"
        subtitle={`${a.aligned.days.length.toLocaleString()} trading days, ${a.portfolio.rebalances} rebalances, ${pct(a.portfolio.turnover, 0)} of the portfolio traded per year.`}
      >
        <MetricsTable a={a} />
      </Card>

      <DataCoverageCard coverage={a.coverage} base={a.base} />
    </div>
  );
});

/** Direct label at the end of a line: a ringed end-dot in the series colour, text in an ink colour. */
function endLabel(len: number, text: string, ink: string, color: string, surface: string) {
  return (props: any) =>
    props.index === len - 1 ? (
      <g>
        <circle cx={props.x} cy={props.y} r={4} fill={color} stroke={surface} strokeWidth={2} />
        <text x={props.x + 8} y={props.y} dy={4} fill={ink} fontSize={12} fontWeight={500}>
          {text}
        </text>
      </g>
    ) : null;
}

function MetricsTable({ a }: { a: Analysis }) {
  const m = a.metrics;
  const b = a.benchmark.metrics;
  const bs = a.benchmark.symbol;
  type Row = [string, string, string, string?];
  const groups: { title: string; rows: Row[] }[] = [
    {
      title: 'Return',
      rows: [
        ['Total return', pct(m.totalReturn), pct(b.totalReturn)],
        ['CAGR', pct(m.cagr, 2), pct(b.cagr, 2)],
        ['Best year', signedPct(m.bestYear), signedPct(b.bestYear)],
        ['Worst year', signedPct(m.worstYear), signedPct(b.worstYear)],
        ['Positive months', pct(m.positiveMonths, 0), pct(b.positiveMonths, 0)],
        ['Sharpe ratio', num(m.sharpe), num(b.sharpe)],
        ['Sortino ratio', num(m.sortino), num(b.sortino)],
        ['Calmar ratio', num(m.calmar), num(b.calmar), 'CAGR divided by the max drawdown'],
      ],
    },
    {
      title: 'Risk',
      rows: [
        ['Volatility (annualized)', pct(m.volatility), pct(b.volatility)],
        ['Max drawdown', pct(m.maxDrawdown), pct(b.maxDrawdown)],
        ['Daily VaR (95%)', pct(m.var95, 2), pct(b.var95, 2), 'On 1 day in 20 the loss was at least this large'],
        ['Daily CVaR (95%)', pct(m.cvar95, 2), pct(b.cvar95, 2), 'The average loss on the worst 5% of days'],
        ['Skewness', num(m.skew), num(b.skew), 'Below zero means large losses were more common than large gains'],
        ['Excess kurtosis', num(m.kurtosis), num(b.kurtosis), 'Above zero means more extreme days than a normal distribution'],
      ],
    },
    {
      title: `Against ${bs}`,
      rows: [
        ['Beta', num(m.beta), '1.00', 'How much the portfolio moved for each 1% move in the benchmark'],
        ['Correlation', num(m.correlation), '1.00'],
        ['Alpha (annualized)', signedPct(m.alpha, 2), '—', 'Return not explained by beta to the benchmark'],
        ['Tracking error', pct(m.trackingError), '—'],
        ['Information ratio', num(m.informationRatio), '—'],
        ['Upside capture', pct(m.upCapture, 0), '100%', 'Share of the benchmark’s up months the portfolio kept'],
        ['Downside capture', pct(m.downCapture, 0), '100%', 'Share of the benchmark’s down months the portfolio took'],
      ],
    },
  ];
  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <ScrollX key={g.title} label={`${g.title} statistics`}>
          <table className="w-full min-w-[17rem] text-base">
            <caption className="pb-1 text-left text-sm font-semibold text-ink">{g.title}</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-2">
                <th scope="col" className="py-1.5 font-medium">
                  <span className="sr-only">Metric</span>
                </th>
                <th scope="col" className="whitespace-nowrap py-1.5 pl-3 text-right font-medium">
                  Portfolio
                </th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">
                  {bs}
                </th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map(([k, v1, v2, hint]) => (
                <tr key={k} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 pr-2 text-left font-normal text-ink">
                    {k}
                    {hint && <span className="block text-xs text-ink-3">{hint}</span>}
                  </th>
                  <td className="num py-2 pl-3 text-right align-top">{v1}</td>
                  <td className="num py-2 pl-3 text-right align-top text-ink-2">{v2}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      ))}
    </div>
  );
}
