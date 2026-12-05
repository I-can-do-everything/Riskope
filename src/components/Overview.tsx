import { memo, useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, Download } from 'lucide-react';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { calendarReturns, drawdowns, rollingCagr } from '../core/metrics';
import { dayToISO } from '../core/series';
import { compactMoney, downsample, money, num, pct, signedPct } from '../lib/format';
import { usePalette } from '../lib/palette';
import { Card, ChartFigure, DataTable, FigureRow, Hint, Kpi, Legend, Segmented, TooltipBox, ScrollX, yearTicks } from './ui';
import { downloadText, resultsCsv } from '../lib/export';
import { DataCoverageCard } from './DataCoverage';

const yearTick = (d: number) => dayToISO(d).slice(0, 4);

/** Last value of each calendar year, for the chart data tables. */
function yearEnds<T>(days: number[], pick: (i: number) => T): { year: string; v: T }[] {
  const out: { year: string; v: T }[] = [];
  for (let i = 0; i < days.length; i++) {
    const y = dayToISO(days[i]).slice(0, 4);
    if (i === days.length - 1 || dayToISO(days[i + 1]).slice(0, 4) !== y) out.push({ year: y, v: pick(i) });
  }
  return out;
}

export const Overview = memo(function Overview({ a, initial, monthly, name = 'Your portfolio' }: { a: Analysis; initial: number; monthly: number; name?: string }) {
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

  const tip = (rows: (p: any) => { color?: string; label: string; value: string }[], title: (l: any) => string = (l) => dayToISO(l as number), note?: string) =>
    ({ active, payload, label }: any) =>
      active && payload?.length ? <TooltipBox title={title(label)} rows={rows(payload[0].payload)} note={note} /> : null;

  const ddMin = Math.min(m.maxDrawdown, bm.maxDrawdown);
  const ddStep = ddMin < -0.45 ? 0.3 : ddMin < -0.2 ? 0.1 : 0.05;
  const ddFloor = -Math.ceil(-ddMin / ddStep - 1e-9) * ddStep;
  const ddTicks = Array.from({ length: Math.round(-ddFloor / ddStep) + 1 }, (_, i) => -i * ddStep);
  const months = Math.max(1, Math.round(m.maxDrawdownDays / 30.44));
  const sorted = [...rc].sort((x, y) => y.rc - x.rc);
  const maxShare = Math.max(...rc.map((r) => Math.max(r.w, r.rc)), 0.01);
  const xTicks = yearTicks(days[0], days[days.length - 1], 6);
  const short = name.length > 14 ? 'Portfolio' : name;

  return (
    <div className="space-y-10">
      <FigureRow cols="xl:grid-cols-[1.25fr_repeat(4,minmax(0,1fr))]">
        <Kpi
          label="Final balance"
          value={money(finalValue)}
          compare={monthly ? undefined : `${bs} ${money(finalBench)}`}
          sub={monthly ? `${money(invested)} put in` : undefined}
          hint={`What ${money(initial)} became, after the rebalancing and costs you set${monthly ? ', with the monthly additions' : ''}.`}
        />
        <Kpi label="Annual return" value={pct(m.cagr)} compare={`${bs} ${pct(bm.cagr)}`} hint="Compound annual growth rate, time-weighted, so monthly additions do not count as growth." />
        <Kpi label="Volatility" value={pct(m.volatility)} compare={`${bs} ${pct(bm.volatility)}`} hint="How much daily returns swing, expressed per year." />
        <Kpi label="Deepest fall" value={pct(m.maxDrawdown)} compare={`${bs} ${pct(bm.maxDrawdown)}`} hint="The largest fall from a previous high to a later low." />
        <Kpi label="Sharpe ratio" value={num(m.sharpe)} compare={`${bs} ${num(bm.sharpe)}`} hint="Return above the risk-free rate for each unit of volatility." />
      </FigureRow>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_296px]">
        <section aria-labelledby="growth-h" className="min-w-0">
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 id="growth-h" className="text-base font-semibold">
              Growth of {money(initial)}
            </h2>
            <div className="flex items-center gap-4">
              <Segmented label="Vertical scale" value={log} onChange={setLog} options={[{ value: 'log', label: 'Log', title: 'Equal distances mean equal percentage changes' }, { value: 'linear', label: 'Linear' }]} />
              <button
                type="button"
                onClick={() => downloadText(`riskope-${a.symbols.join('-').slice(0, 60)}.csv`, resultsCsv(a, initial))}
                title="Download daily values, growth and drawdowns as CSV"
                className="inline-flex h-8 items-center gap-1 rounded-md px-1 text-xs text-ink-2 transition-colors hover:text-ink"
              >
                <Download size={16} strokeWidth={1.5} aria-hidden /> CSV
              </button>
            </div>
          </div>
          <div className="mb-2 mt-2">
            <Legend items={[{ color: P, label: name }, { color: B, label: bs }]} />
          </div>
          <figure className="min-w-0">
            <div className="h-64 min-w-0" aria-hidden>
              <ResponsiveContainer>
                <LineChart accessibilityLayer={false} data={growth} margin={{ top: 8, right: 96, left: 0, bottom: 0 }} syncId="overview">
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} hide />
                  <YAxis scale={log === 'log' ? 'log' : 'auto'} domain={['auto', 'auto']} tickFormatter={compactMoney} width={56} allowDataOverflow axisLine={false} tickLine={false} />
                  {/* One tooltip for both stacked charts, held at the top of the plot so it never covers a fall. */}
                  <Tooltip
                    cursor={{ stroke: 'var(--rule-2)' }}
                    isAnimationActive={false}
                    position={{ y: 0 }}
                    content={tip((p) => [
                      { color: P, label: name, value: `${money(p.p)}  ${pct(p.pdd)}` },
                      { color: B, label: bs, value: `${money(p.b)}  ${pct(p.bdd)}` },
                    ], undefined, 'value, below high')}
                  />
                  <Line dataKey="b" name={bs} stroke={B} strokeWidth={1.5} dot={false} isAnimationActive={false} label={endLabel(growth.length, bs, C.ink, B, C.surface)} />
                  <Line dataKey="p" name={name} stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} label={endLabel(growth.length, short, C.ink, P, C.surface)} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mb-2 mt-4 flex flex-wrap items-baseline justify-between gap-x-4">
              <h3 className="text-xs font-medium text-ink-2">Below the previous high</h3>
              <p className="text-xs text-ink-3">
                Longest stretch under water, about {months} {months === 1 ? 'month' : 'months'}
              </p>
            </div>
            <div className="h-40 min-w-0" aria-hidden>
              <ResponsiveContainer>
                <AreaChart accessibilityLayer={false} data={growth} margin={{ top: 8, right: 96, left: 0, bottom: 0 }} syncId="overview">
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} ticks={xTicks} interval={0} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={(v) => (v === 0 ? '0%' : pct(v, 0))} width={56} domain={[ddFloor, 0]} ticks={ddTicks} interval={0} axisLine={false} tickLine={false} />
                  <ReferenceLine y={0} stroke={C.axis} />
                  <Tooltip cursor={{ stroke: 'var(--rule-2)' }} isAnimationActive={false} content={() => null} />
                  <Area dataKey="bdd" name={bs} stroke={B} fill={B} fillOpacity={0.12} strokeWidth={1.5} isAnimationActive={false} />
                  <Area dataKey="pdd" name={name} stroke={P} fill="none" strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <figcaption className="mt-4 max-w-[46rem] text-xs text-ink-2">
              {money(initial)} grew to {money(finalGrowth)} in your portfolio, {pct(m.cagr)} a year, against {money(finalBench)} in {bs}. Its deepest fall was {pct(m.maxDrawdown)}{' '}
              against {pct(bm.maxDrawdown)} for {bs}. Dividends are reinvested and the line is time-weighted, so monthly additions are left out of it.
            </figcaption>
            <div className="flex flex-wrap gap-x-6">
              <DataTable caption={`Year-end value of ${money(initial)}`} columns={['Year end', name, bs]} rows={tables.growth} />
            </div>
          </figure>
        </section>

        <aside aria-label="Risk details" className="min-w-0 space-y-8">
          <section aria-labelledby="risk-h">
            <h2 id="risk-h" className="flex min-h-8 items-center text-base font-semibold">
              Where the risk comes from
            </h2>
            <div className="mt-2 grid grid-cols-[3rem_minmax(0,1fr)_2.5rem] gap-x-3 pb-2 text-xs text-ink-3 shadow-[inset_0_-1px_0_var(--rule-2)]">
              <span />
              <Legend
                items={[
                  { color: C.neutral, label: 'Money' },
                  { color: P, label: 'Risk, in %' },
                ]}
              />
            </div>
            <ul>
              {sorted.map((r) => (
                <li key={r.s} className="grid h-9 grid-cols-[3rem_minmax(0,1fr)_2.5rem] items-center gap-x-3 [&+&]:shadow-[inset_0_1px_0_var(--rule)]">
                  <span className="num truncate text-xs font-medium">{r.s}</span>
                  <span className="flex flex-col gap-1" aria-hidden>
                    <i className="block h-1 rounded-r-sm" style={{ width: `${(Math.max(0, r.w) / maxShare) * 100}%`, background: C.neutral }} />
                    <i className="block h-1 rounded-r-sm" style={{ width: `${(Math.max(0, r.rc) / maxShare) * 100}%`, background: P }} />
                  </span>
                  <span className="num text-right text-xs">
                    {pct(r.rc, 0)}
                    <span className="sr-only">
                      {' '}
                      of the risk, {pct(r.w, 0)} of the money
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {topRisk && rc.length > 1 && (
              <p className="mt-4 text-xs text-ink-2">
                {topRisk.s} holds {pct(topRisk.w, 0)} of the money and causes {pct(topRisk.rc, 0)} of the day-to-day swings.
              </p>
            )}
          </section>

          <section aria-labelledby="short-stats-h">
            <h2 id="short-stats-h" className="sr-only">
              Key statistics
            </h2>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-ink-3 shadow-[inset_0_-1px_0_var(--rule-2)]">
                  <th scope="col" className="h-8 text-left font-normal">
                    Statistic
                  </th>
                  <th scope="col" className="h-8 text-right font-normal">
                    Portfolio
                  </th>
                  <th scope="col" className="h-8 w-16 text-right font-normal">
                    {bs}
                  </th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Worst year', signedPct(m.worstYear), signedPct(bm.worstYear)],
                  ['Daily VaR, 95%', pct(m.var95, 2), pct(bm.var95, 2)],
                  [`Beta to ${bs}`, num(m.beta), '1.00'],
                  ['Downside capture', pct(m.downCapture, 0), '100%'],
                ].map(([k, v1, v2]) => (
                  <tr key={k} className="[&+&]:shadow-[inset_0_1px_0_var(--rule)]">
                    <th scope="row" className="h-9 text-left font-normal text-ink-2">
                      {k}
                    </th>
                    <td className="num h-9 text-right">{v1}</td>
                    <td className="num h-9 text-right text-ink-3">{v2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <a href="#all-stats" className="mt-2 inline-flex h-8 items-center gap-2 text-xs text-ink-2 transition-colors hover:text-ink">
              All {STAT_COUNT} statistics <ArrowRight size={14} aria-hidden />
            </a>
          </section>
        </aside>
      </div>

      <div className="grid gap-x-12 gap-y-12 xl:grid-cols-2">
        <Card
          title={`Rolling ${rollYears}-year return`}
          subtitle="The yearly return from buying on any day and holding for the whole window."
          right={<Segmented label="Window length" value={rollYears} onChange={setRollYears} options={[1, 3, 5, 10].map((y) => ({ value: y, label: `${y}y`, title: `${y}-year windows` }))} />}
        >
          <div className="mb-2">
            <Legend items={[{ color: P, label: name }, { color: B, label: bs }]} />
          </div>
          <ChartFigure
            heightClass="h-56"
            summary={
              rollStats ? (
                <>
                  Across every {rollYears}-year window, your portfolio returned between {pct(rollStats.min)} and {pct(rollStats.max)} a year, with a median of {pct(rollStats.med)}.{' '}
                  {rollStats.negShare > 0 ? `${pct(rollStats.negShare, 0)} of windows ended with a loss.` : 'No window ended with a loss.'}
                </>
              ) : (
                <>The selected period is shorter than {rollYears} years, so there are no complete windows yet. Pick a shorter window or a wider date range.</>
              )
            }
            table={{ caption: `Rolling ${rollYears}-year annualized return at each year end`, columns: ['Year end', name, bs], rows: tables.roll }}
          >
            <ResponsiveContainer>
              <LineChart accessibilityLayer={false} data={growth} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} ticks={xTicks} interval={0} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={48} axisLine={false} tickLine={false} />
                <ReferenceLine y={0} stroke={C.axis} />
                <Tooltip
                  cursor={{ stroke: 'var(--rule-2)' }}
                  isAnimationActive={false}
                  content={tip((p) => [
                    { color: P, label: name, value: pct(p.rp) },
                    { color: B, label: bs, value: pct(p.rb) },
                  ])}
                />
                <Line dataKey="rb" name={bs} stroke={B} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
                <Line dataKey="rp" name={name} stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartFigure>
        </Card>

        <Card title="Calendar-year returns" subtitle="Partial first and last years are shown as they are.">
          <div className="mb-2">
            <Legend items={[{ color: P, label: name, kind: 'box' }, { color: B, label: bs, kind: 'box' }]} />
          </div>
          <ChartFigure
            heightClass="h-56"
            summary={
              worstYear ? (
                <>
                  The best calendar year returned {signedPct(m.bestYear)} and the worst, {worstYear.year}, returned {signedPct(worstYear.p)}
                  {worstYear.b != null ? `, when ${bs} returned ${signedPct(worstYear.b)}` : ''}.
                </>
              ) : (
                'No full calendar year in the selected range.'
              )
            }
            table={{ caption: 'Calendar-year returns', columns: ['Year', name, bs], rows: annual.map((r) => [r.year, signedPct(r.p), signedPct(r.b)]) }}
          >
            <ResponsiveContainer>
              <BarChart accessibilityLayer={false} data={annual} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
                <CartesianGrid vertical={false} />
                <XAxis dataKey="year" interval="preserveStartEnd" minTickGap={16} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => pct(v, 0)} width={48} axisLine={false} tickLine={false} />
                <ReferenceLine y={0} stroke={C.axis} />
                <Tooltip
                  cursor={{ fill: 'var(--paper-2)' }}
                  isAnimationActive={false}
                  content={tip(
                    (p) => [
                      { color: P, label: name, value: signedPct(p.p) },
                      { color: B, label: bs, value: signedPct(p.b) },
                    ],
                    (l) => String(l),
                  )}
                />
                <Bar dataKey="p" name={name} fill={P} radius={[2, 2, 2, 2]} maxBarSize={12} isAnimationActive={false} />
                <Bar dataKey="b" name={bs} fill={B} radius={[2, 2, 2, 2]} maxBarSize={12} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </ChartFigure>
        </Card>
      </div>

      <Card
        id="all-stats"
        title="All statistics"
        subtitle={`${a.aligned.days.length.toLocaleString('en-US')} trading days, ${a.portfolio.rebalances} rebalances, ${pct(a.portfolio.turnover, 0)} of the portfolio traded per year.`}
        className="scroll-mt-32"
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
        <text x={props.x + 10} y={props.y} dy={4} fill={ink} fontSize={13} fontWeight={500} fontFamily="IBM Plex Sans, sans-serif">
          {text}
        </text>
      </g>
    ) : null;
}

/** How many rows the full statistics table has, for the link that points to it. */
const STAT_COUNT = 21;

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
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <ScrollX key={g.title} label={`${g.title} statistics`}>
          <table className="w-full min-w-[17rem] text-xs">
            <caption className="pb-2 text-left text-xs font-medium text-ink-2">{g.title}</caption>
            <thead>
              <tr className="text-left text-ink-3 shadow-[inset_0_-1px_0_var(--rule-2)]">
                <th scope="col" className="py-2 font-normal">
                  <span className="sr-only">Metric</span>
                </th>
                <th scope="col" className="whitespace-nowrap py-2 pl-3 text-right font-normal">
                  Portfolio
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-normal">
                  {bs}
                </th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map(([k, v1, v2, hint]) => (
                <tr key={k} className="[&+&]:shadow-[inset_0_1px_0_var(--rule)]">
                  <th scope="row" className="py-2 pr-2 text-left font-normal text-ink-2">
                    <span className="inline-flex items-center gap-1">
                      {k}
                      {hint && <Hint text={hint} label={k} />}
                    </span>
                  </th>
                  <td className="num py-2 pl-3 text-right align-top text-ink">{v1}</td>
                  <td className="num py-2 pl-3 text-right align-top text-ink-3">{v2}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      ))}
    </div>
  );
}
