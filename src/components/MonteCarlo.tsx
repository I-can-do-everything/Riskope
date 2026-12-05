import { memo, useMemo } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { compactMoney, currencySymbol, money, pct } from '../lib/format';
import { useComputed } from '../lib/compute';
import { usePalette } from '../lib/palette';
import { LIMITS, SIM_COUNTS, type McSettings } from '../lib/state';
import { Card, CardSkeleton, ChartFigure, Field, FigureRow, Kpi, Legend, Notice, NumInput, Segmented, Skeleton, TooltipBox, inputCls, niceTicks, Select } from './ui';
import { ReliabilityNote } from './Reliability';
import { CALIBRATED_ADJUSTMENT } from '../core/montecarlo';
import { NOTES } from '../lib/reliability';

const yearsText = (y: number) => `${y} ${y === 1 ? 'year' : 'years'}`;

/**
 * Settings live in the app state (and the link), so they survive tab switches and reloads.
 * The amounts follow the sidebar until the user types a different one here.
 */
export const MonteCarlo = memo(function MonteCarlo({
  a,
  sidebarInitial,
  sidebarMonthly,
  settings,
  onChange,
}: {
  a: Analysis;
  sidebarInitial: number;
  sidebarMonthly: number;
  settings: McSettings;
  onChange: (s: McSettings) => void;
}) {
  const C = usePalette();
  const S = C.series[0];
  const { years, sims, inflation, goal: target, model } = settings;
  const start = settings.start ?? sidebarInitial;
  const contrib = settings.monthly ?? sidebarMonthly;
  const set = (patch: Partial<McSettings>) => onChange({ ...settings, ...patch });

  const input = useMemo(
    () => ({
      returns: a.portfolio.returns,
      years,
      sims,
      initial: start,
      monthlyContribution: contrib,
      inflation: inflation / 100,
      target,
      seed: 42,
      adjust: model === 'calibrated' ? CALIBRATED_ADJUSTMENT : undefined,
    }),
    [a, years, sims, start, contrib, inflation, target, model],
  );
  const job = useComputed('montecarlo', input, 250);
  const res = job.data;

  const data = useMemo(
    () =>
      res
        ? res.months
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
            }))
        : [],
    [res],
  );
  const shownYears = job.input?.years ?? years;
  const shownTarget = job.input?.target ?? target;
  const step = Math.ceil(shownYears / 10);
  const ticks = Array.from({ length: Math.floor(shownYears / step) + 1 }, (_, i) => i * step * 12);
  const shownMonthly = job.input?.monthlyContribution ?? contrib;
  const tableRows = useMemo(() => {
    if (!res) return [];
    const every = shownYears <= 10 ? 1 : 5;
    const out: string[][] = [];
    for (let y = every; y <= shownYears; y += every) {
      const m = y * 12;
      out.push([`Year ${y}`, money(res.percentiles.p5[m]), money(res.percentiles.p25[m]), money(res.percentiles.p50[m]), money(res.percentiles.p75[m]), money(res.percentiles.p95[m])]);
    }
    if (shownYears % every) {
      const m = shownYears * 12;
      out.push([`Year ${shownYears}`, money(res.percentiles.p5[m]), money(res.percentiles.p25[m]), money(res.percentiles.p50[m]), money(res.percentiles.p75[m]), money(res.percentiles.p95[m])]);
    }
    return out;
  }, [res, shownYears]);

  const last = res ? res.months.length - 1 : 0;
  const yTicks = useMemo(() => niceTicks(data.reduce((m, d) => Math.max(m, d.p95, d.inv), 0), 5), [data]);
  const { outer, inner, edge } = C.band;
  // Legend swatches show what the eye sees: the inner band sits on top of the outer one.
  const band90 = `color-mix(in srgb, ${S} ${Math.round(outer * 100)}%, transparent)`;
  const band50 = `color-mix(in srgb, ${S} ${Math.round((1 - (1 - outer) * (1 - inner)) * 100)}%, transparent)`;
  const bandEdge = `color-mix(in srgb, ${S} ${Math.round(edge * 100)}%, transparent)`;

  return (
    <div className="space-y-10">
      <Card
        flush
        title="Simulation inputs"
        subtitle="Each simulated future is stitched together from random blocks of your portfolio’s real daily returns, which keeps crashes, fat tails and calm spells in the mix. Results are in today’s money."
        right={
          <Segmented<McSettings['model']>
            label="Simulation model"
            value={model}
            onChange={(v) => set({ model: v })}
            options={[
              { value: 'calibrated', label: 'Calibrated', title: 'Tempers the past average return and starts from today’s volatility' },
              { value: 'history', label: 'History as is', title: 'Resamples the past daily returns unchanged' },
            ]}
          />
        }
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-6">
          <Field label="Years" help="1 to 60">
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={years} min={LIMITS.mcYears[0]} max={LIMITS.mcYears[1]} onChange={(v) => set({ years: Math.round(v) })} />}
          </Field>
          <Field
            label="Starting amount"
            help={
              settings.start == null ? (
                'Same as the sidebar'
              ) : (
                <button type="button" className="link" onClick={() => set({ start: null })}>
                  Use the sidebar’s {money(sidebarInitial)}
                </button>
              )
            }
          >
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={start} format={(v) => money(v)} min={LIMITS.mcStart[0]} max={LIMITS.mcStart[1]} step={1000} onChange={(v) => set({ start: v })} />}
          </Field>
          <Field
            label="Monthly amount"
            hint={`Added each month. Use a negative number to model withdrawals, for example -2000 to take out ${money(2000)} a month.`}
            help={
              settings.monthly == null ? (
                'Same as the sidebar'
              ) : (
                <button type="button" className="link" onClick={() => set({ monthly: null })}>
                  Use the sidebar’s {money(sidebarMonthly)}
                </button>
              )
            }
          >
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={contrib} format={(v) => money(v)} min={LIMITS.mcMonthly[0]} max={LIMITS.mcMonthly[1]} step={100} onChange={(v) => set({ monthly: v })} />}
          </Field>
          <Field label="Inflation (%)" hint="Used to express every result in today’s money." help={'\u22125 to 20'}>
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={inflation} min={LIMITS.mcInflation[0]} max={LIMITS.mcInflation[1]} step={0.25} onChange={(v) => set({ inflation: v })} />}
          </Field>
          <Field label="Goal">
            {(id) => <NumInput id={id} className={`${inputCls} num`} value={target} format={(v) => money(v)} min={LIMITS.mcGoal[0]} max={LIMITS.mcGoal[1]} step={10000} onChange={(v) => set({ goal: v })} />}
          </Field>
          <Field label="Simulations" hint="More paths give steadier percentiles but take longer. 2,000 is plenty for most questions.">
            {(id) => (
              <Select id={id} value={sims} onChange={(e) => set({ sims: +e.target.value })}>
                {SIM_COUNTS.map((s) => (
                  <option key={s} value={s}>
                    {s.toLocaleString()}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <p role="status" className="mt-4 h-5 text-xs text-ink-3">
          {job.pending ? `Running ${sims.toLocaleString()} simulations…` : res ? `${(job.input?.sims ?? sims).toLocaleString()} simulations done.` : ''}
        </p>
      </Card>

      {job.error && !job.pending && (
        <div role="alert">
          <Notice tone="error" title="The simulation could not run">
            {job.error}
          </Notice>
        </div>
      )}

      {!res && !job.error && (
        <div className="space-y-10" aria-hidden>
          <div className="grid grid-cols-2 gap-6 py-6 rule-tb xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i}>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-3 h-9 w-32" />
                <Skeleton className="mt-2 h-3 w-36" />
              </div>
            ))}
          </div>
          <CardSkeleton height="h-80" />
        </div>
      )}

      {res && (
        <div className={`space-y-10 transition-opacity duration-150 ${job.pending ? 'opacity-60' : ''}`} aria-busy={job.pending}>
          <FigureRow cols="xl:grid-cols-4">
            <Kpi
              label="Median outcome"
              value={money(res.percentiles.p50[last])}
              sub={
                shownMonthly < 0
                  ? `Half the paths end above this, after withdrawing ${money(-shownMonthly)} a month.`
                  : `Half the paths end above this. You put in ${money(res.investedNominal)} before inflation.`
              }
            />
            <Kpi label="Bad case (5th percentile)" value={money(res.percentiles.p5[last])} sub="One path in 20 ends lower than this." />
            <Kpi label={`Chance of reaching ${compactMoney(shownTarget)}`} value={pct(res.probTarget, 0)} sub="Measured in today’s money." />
            {shownMonthly < 0 ? (
              <Kpi
                label="Chance the money runs out"
                hint="The share of paths in which the withdrawals use up the whole balance before the end of the horizon. A balance never goes below zero; once empty it stays empty."
                value={pct(res.probDepleted, 0)}
                sub={
                  res.medianDepletionMonth != null
                    ? `When it does, the median path runs dry after ${yearsText(Math.round((res.medianDepletionMonth / 12) * 10) / 10)}.`
                    : `No path runs out within ${yearsText(shownYears)}.`
                }
              />
            ) : (
              <Kpi
                label="Chance of a real loss"
                hint="The share of paths that end below the total you put in, with both measured in today’s money."
                value={pct(res.probLoss, 0)}
                sub={`The median path’s worst drawdown is ${pct(res.worstDrawdownMedian, 0)}.`}
              />
            )}
          </FigureRow>

          <Card flush title="Projected value in today’s money">
            <div className="mb-2">
              <Legend
                items={[
                  { color: S, label: 'Median path' },
                  { color: band50, label: 'Middle half of paths (25th to 75th)', kind: 'box' },
                  { color: band90, label: '90% of paths (5th to 95th)', kind: 'box', edge: bandEdge },
                  // with withdrawals the running total of money put in turns negative, which is not a useful reference line
                  ...(shownMonthly >= 0 ? [{ color: C.ink2, label: `Money put in (today’s ${currencySymbol()})`, dashed: true }] : []),
                ]}
              />
            </div>
            <ChartFigure
              heightClass="h-80"
              summary={
                <>
                  After {yearsText(shownYears)} the median path reaches {money(res.percentiles.p50[last])}, and 90% of paths end between {money(res.percentiles.p5[last])} and{' '}
                  {money(res.percentiles.p95[last])}. This assumes the future draws from the same {a.portfolio.returns.length.toLocaleString()} daily returns as the
                  backtest{res.adjustment ? ', re-centred and re-scaled as described above' : ''}, which it will not exactly do.
                </>
              }
              table={{ caption: "Simulated value percentiles in today’s money", columns: ['Horizon', '5th', '25th', 'Median', '75th', '95th'], rows: tableRows }}
            >
              <ResponsiveContainer>
                <ComposedChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="m" type="number" domain={[0, 'dataMax']} tickFormatter={(m) => (m === 0 ? 'Now' : `${Math.round(m / 12)}y`)} ticks={ticks} />
                  <YAxis tickFormatter={compactMoney} width={52} domain={[0, yTicks[yTicks.length - 1]]} ticks={yTicks} interval={0} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      const p = payload?.[0]?.payload;
                      if (!active || !p) return null;
                      return (
                        <TooltipBox
                          title={`Year ${((label as number) / 12).toFixed(1)}`}
                          rows={[
                            { label: '95th percentile', value: money(p.p95) },
                            { label: '75th percentile', value: money(p.p75) },
                            { color: S, label: 'Median', value: money(p.p50) },
                            { label: '25th percentile', value: money(p.p25) },
                            { label: '5th percentile', value: money(p.p5) },
                            ...(shownMonthly >= 0 ? [{ label: `Put in (today’s ${currencySymbol()})`, value: money(p.inv) }] : []),
                          ]}
                        />
                      );
                    }}
                  />
                  <Area dataKey="band90" name="5th to 95th percentile" stroke={S} strokeOpacity={edge} strokeWidth={1} fill={S} fillOpacity={outer} isAnimationActive={false} />
                  <Area dataKey="band50" name="25th to 75th percentile" stroke="none" fill={S} fillOpacity={inner} isAnimationActive={false} />
                  <Line dataKey="p50" name="Median" stroke={S} strokeWidth={2} dot={false} isAnimationActive={false} />
                  {shownMonthly >= 0 && <Line dataKey="inv" name="Money put in" stroke={C.ink2} strokeDasharray="4 3" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
                </ComposedChart>
              </ResponsiveContainer>
            </ChartFigure>
          </Card>
        </div>
      )}
      <ReliabilityNote>
        {model === 'calibrated' ? (
          <>
            {res?.adjustment && (
              <>
                For this portfolio the simulation grows at {pct(Math.expm1(res.adjustment.drift))} a year on average before inflation, instead of the backtest’s{' '}
                {pct(Math.expm1(res.adjustment.historicalDrift))}
                {Math.abs(res.adjustment.scale - 1) >= 0.02
                  ? `, and spreads outcomes ${pct(Math.abs(res.adjustment.scale - 1), 0)} ${res.adjustment.scale > 1 ? 'wider' : 'narrower'} because today’s volatility is ${res.adjustment.scale > 1 ? 'above' : 'below'} its long-run level`
                  : ''}
                .{' '}
              </>
            )}
            {NOTES.montecarlo.calibrated}
          </>
        ) : (
          NOTES.montecarlo.history
        )}
      </ReliabilityNote>
    </div>
  );
});
