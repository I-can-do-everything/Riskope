import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dayToISO } from '../core/series';
import { compactMoney, money } from '../lib/format';
import { TooltipBox, edgeTick } from '../components/ui';

const yearEdgeTick = edgeTick((d) => dayToISO(d).slice(0, 4));

/** The landing preview's chart, split out so the chart library loads only when it is needed. */
export default function PreviewChart({ rows, P, B }: { rows: { d: number; p: number; b: number }[]; P: string; B: string }) {
  return (
    <ResponsiveContainer>
      <LineChart accessibilityLayer={false} data={rows} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(d) => dayToISO(d).slice(0, 4)} tick={yearEdgeTick} minTickGap={48} />
        <YAxis scale="log" domain={['auto', 'auto']} tickFormatter={compactMoney} width={48} allowDataOverflow />
        <Tooltip
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TooltipBox
                title={dayToISO(label as number)}
                rows={[
                  { color: P, label: '60/40', value: money(payload[0].payload.p) },
                  { color: B, label: 'SPY', value: money(payload[0].payload.b) },
                ]}
              />
            ) : null
          }
        />
        <Line dataKey="b" name="SPY" stroke={B} strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line dataKey="p" name="60/40" stroke={P} strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
