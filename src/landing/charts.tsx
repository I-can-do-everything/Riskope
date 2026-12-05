/**
 * The landing page's figures, drawn as plain SVG from figures.json (computed at build
 * time by scripts/landing/figures.ts). Colours come from CSS custom properties through
 * the .lchart classes in index.css, so one drawing serves both themes.
 */
import figures from './figures.json';
import { MINUS } from '../lib/format';

const r1 = (n: number) => Math.round(n * 10) / 10;
const iso = (d: number) => new Date(d * 86400000).toISOString().slice(0, 10);
const yearOf = (d: number) => +iso(d).slice(0, 4);
const jan1 = (y: number) => Date.UTC(y, 0, 1) / 86400000;
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthYear = (d: number) => MONTH.format(new Date(d * 86400000));
export const pctText = (v: number, dp = 0) => `${v < 0 ? MINUS : ''}${Math.abs(v * 100).toFixed(dp)}%`;

type Row = [number, number, number];
const rows = figures.sixty.hero as Row[];

interface DrawdownOpts {
  w: number;
  h: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  everyYears: number;
  /** Which troughs to label (indexes into figures.sixty.troughs). */
  label: number[];
  compact?: boolean;
}

/** Underwater chart of the 60/40 mix (s1) and SPY (s2): distance below the previous high, 0 at the top. */
export function DrawdownChart({ w, h, padL, padR, padT, padB, everyYears, label, compact }: DrawdownOpts) {
  const a = rows[0][0];
  const b = rows[rows.length - 1][0];
  const min = Math.floor(Math.min(...rows.map((r) => r[2])) / 0.2) * 0.2;
  const sx = (d: number) => padL + ((d - a) / (b - a)) * (w - padL - padR);
  const sy = (v: number) => padT + (v / min) * (h - padT - padB);
  const line = (col: 1 | 2) => rows.map((r, i) => `${i ? 'L' : 'M'}${r1(sx(r[0]))} ${r1(sy(r[col]))}`).join('');
  const grid: number[] = [];
  for (let v = 0; v >= min - 1e-9; v -= 0.2) grid.push(Math.round(v * 10) / 10);
  const years: number[] = [];
  for (let y = yearOf(a) + 1; y <= yearOf(b); y++) if ((y - (yearOf(a) + 1)) % everyYears === 0) years.push(y);
  const tr = figures.sixty.troughs;

  return (
    <svg className="lchart" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      {grid.map((v) => (
        <g key={v}>
          <line className={v === 0 ? 'base' : 'grid'} x1={padL} x2={w - padR} y1={r1(sy(v))} y2={r1(sy(v))} />
          <text className="tick" x={padL - 8} y={r1(sy(v)) + 4} textAnchor="end">
            {v === 0 ? '0%' : pctText(v)}
          </text>
        </g>
      ))}
      <path className="area-s2" d={`${line(2)}L${r1(sx(b))} ${r1(sy(0))}L${r1(sx(a))} ${r1(sy(0))}Z`} />
      <path className="line-s2" d={line(2)} />
      <path className="line-s1 thick" d={line(1)} />
      {years.map((y) => (
        <text key={y} className="tick" x={r1(sx(jan1(y)))} y={h - 8} textAnchor="middle">
          {y}
        </text>
      ))}
      {label.map((i) => {
        const t = tr[i];
        const x = r1(sx(t.day));
        const y = r1(sy(t.value));
        const cls = t.series === 'p' ? 'dot-s1' : 'dot-s2';
        const text = `${t.label}, ${monthYear(t.day)}`;
        // The portfolio's 2009 low sits right above SPY's, so its label moves clear of both lines.
        const moved = t.series === 'p' && !compact;
        const tx = moved ? r1(sx(t.day + 560)) : x + (compact ? 10 : 12);
        const ty = moved ? r1(sy(t.value - 0.07)) : y + (compact ? 2 : 0);
        return (
          <g key={i}>
            {moved && <path className="leader" d={`M${x} ${y}L${tx - 8} ${ty - 5}`} />}
            <circle className={cls} cx={x} cy={y} r={4} />
            <text className="ann" x={tx} y={ty} textAnchor="start">
              <tspan className="ann-v">{pctText(t.value, 1)}</tspan>
              <tspan className="ann-l" x={tx} dy={18}>
                {text}
              </tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export const heroSummary = () => {
  const [spy09, p09, spy20, spy22] = figures.sixty.troughs;
  return `Drawdown chart from ${monthYear(rows[0][0])} to ${monthYear(rows[rows.length - 1][0])}. The 60/40 mix fell at most ${pctText(p09.value, 1)}, in ${monthYear(p09.day)}, while SPY fell ${pctText(spy09.value, 1)} in ${monthYear(spy09.day)}, ${pctText(spy20.value, 1)} in ${monthYear(spy20.day)} and ${pctText(spy22.value, 1)} in ${monthYear(spy22.day)}.`;
};

/** Ridgelines: sixteen funds' distance below their previous high since 2007, shallowest at the top. */
export function Ridgelines({ w, rowGap, amp, padL, padR, padT }: { w: number; rowGap: number; amp: number; padL: number; padR: number; padT: number }) {
  const rs = [...figures.ridges].sort((x, y) => y.mdd - x.mdd);
  const h = Math.ceil(padT + (rs.length - 1) * rowGap + amp * 0.85 + 8);
  const paths = [];
  for (let i = rs.length - 1; i >= 0; i--) {
    const r = rs[i];
    const y0 = padT + i * rowGap;
    const n = r.v.length;
    const sx = (k: number) => padL + (k / (n - 1)) * (w - padL - padR);
    const pts = r.v.map((v, k) => `${r1(sx(k))} ${r1(y0 - v * amp)}`);
    const d = `M${pts.join('L')}`;
    const lo = r.v.reduce((b, v, k) => (v < r.v[b] ? k : b), 0);
    paths.push(
      <g key={r.s}>
        <path className="ridge-fill" d={`${d}L${r1(sx(n - 1))} ${y0}L${r1(sx(0))} ${y0}Z`} />
        <path className="ridge-line" d={d} />
        <circle className="ridge-dot" cx={r1(sx(lo))} cy={r1(y0 - r.v[lo] * amp)} r={3} />
        <text className="ridge-label" x={0} y={y0 + 4}>
          {r.s}
        </text>
        <text className="ridge-label" x={w} y={y0 + 4} textAnchor="end">
          {pctText(r.mdd)}
        </text>
      </g>,
    );
  }
  return (
    <svg className="ridges" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      {paths}
    </svg>
  );
}

/** The footer's top edge: SPY's distance below its previous high since 2007, with the page colour above it. */
export function Edge({ w, h }: { w: number; h: number }) {
  const spy = figures.ridges.find((r) => r.s === 'SPY')!;
  const v: number[] = [];
  for (let i = 0; i < spy.v.length; i += 2) v.push(Math.min(...spy.v.slice(i, i + 2)));
  const lo = Math.min(...v);
  const line = v.map((x, i) => `${r1((i / (v.length - 1)) * w)} ${r1((x / lo) * h)}`).join('L');
  return (
    <svg className="edge" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="edge-fill" d={`M0 0L${line}L${w} 0Z`} />
      <path className="edge-line" d={`M${line}`} />
    </svg>
  );
}
