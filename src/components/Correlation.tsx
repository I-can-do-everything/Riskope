import { useState } from 'react';
import type { Analysis } from '../lib/analysis';
import { num, pct } from '../lib/format';
import { Card } from './ui';

/** Diverging blue (−1) ↔ gray (0) ↔ red (+1). */
function divergingColor(v: number): string {
  const neutral = [56, 56, 56];
  const neg = [27, 100, 190]; // blue
  const pos = [220, 60, 61]; // red
  const t = Math.min(1, Math.abs(v));
  const target = v < 0 ? neg : pos;
  const c = neutral.map((n, i) => Math.round(n + (target[i] - n) * t));
  return `rgb(${c.join(',')})`;
}

export function Correlation({ a }: { a: Analysis }) {
  const [clustered, setClustered] = useState(true);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const order = clustered ? a.hrpOrder : a.symbols.map((_, i) => i);
  const n = a.symbols.length;
  const avgCorr = n > 1 ? (a.corr.flat().reduce((s, v) => s + v, 0) - n) / (n * n - n) : 1;
  const divRatio = (() => {
    const w = a.weights;
    const vols = a.cov.map((r, i) => Math.sqrt(r[i]));
    const wavg = w.reduce((s, wi, i) => s + wi * vols[i], 0);
    let pv = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) pv += w[i] * w[j] * a.cov[i][j];
    return wavg / Math.sqrt(pv);
  })();

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card
        title="Correlation matrix"
        subtitle="Daily returns over the selected period"
        className="xl:col-span-2"
        right={
          <label className="flex items-center gap-1 text-xs text-ink-2">
            <input type="checkbox" checked={clustered} onChange={(e) => setClustered(e.target.checked)} /> Cluster order (HRP)
          </label>
        }
      >
        <div className="overflow-x-auto">
          <table className="border-separate" style={{ borderSpacing: 2 }}>
            <thead>
              <tr>
                <th />
                {order.map((j) => (
                  <th key={j} className={`px-1 pb-1 font-mono text-[11px] font-semibold ${hover?.[1] === j ? 'text-ink' : 'text-ink-2'}`}>
                    {a.symbols[j]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {order.map((i) => (
                <tr key={i}>
                  <th className={`pr-2 text-right font-mono text-[11px] font-semibold ${hover?.[0] === i ? 'text-ink' : 'text-ink-2'}`}>{a.symbols[i]}</th>
                  {order.map((j) => {
                    const v = a.corr[i][j];
                    return (
                      <td
                        key={j}
                        onMouseEnter={() => setHover([i, j])}
                        onMouseLeave={() => setHover(null)}
                        title={`${a.symbols[i]} × ${a.symbols[j]}: ${num(v)}`}
                        className="h-11 min-w-11 rounded text-center font-mono text-[11px] text-white transition-[outline] hover:outline-2 hover:outline-ink"
                        style={{ background: divergingColor(v) }}
                      >
                        {n <= 14 ? num(v) : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-ink-2">
          <span>−1</span>
          <div className="h-2 w-48 rounded" style={{ background: `linear-gradient(90deg, ${divergingColor(-1)}, ${divergingColor(0)}, ${divergingColor(1)})` }} />
          <span>+1</span>
          <span className="ml-3">Blue diversifies, red moves together</span>
        </div>
      </Card>

      <div className="space-y-4">
        <Card title="Diversification">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-ink-2">Average pairwise correlation</dt>
              <dd className="font-mono">{num(avgCorr)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-2" title="Weighted average volatility ÷ portfolio volatility. Higher = more diversification benefit.">
                Diversification ratio
              </dt>
              <dd className="font-mono">{num(divRatio)}×</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-2" title="Inverse Herfindahl index of capital weights.">
                Effective # of holdings
              </dt>
              <dd className="font-mono">{num(1 / a.weights.reduce((s, w) => s + w * w, 0), 1)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-2" title="Inverse Herfindahl index of risk contributions.">
                Effective # of risk bets
              </dt>
              <dd className="font-mono">{num(1 / a.riskContrib.reduce((s, w) => s + w * w, 0), 1)}</dd>
            </div>
          </dl>
        </Card>
        <Card title="Per-asset statistics">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-line text-left uppercase tracking-wide text-ink-2">
                <th className="py-1.5 font-medium">Asset</th>
                <th className="py-1.5 text-right font-medium">CAGR</th>
                <th className="py-1.5 text-right font-medium">Vol</th>
                <th className="py-1.5 text-right font-medium">Sharpe</th>
                <th className="py-1.5 text-right font-medium">Max DD</th>
              </tr>
            </thead>
            <tbody>
              {a.assetStats.map((s) => (
                <tr key={s.symbol} className="border-b border-line/50 last:border-0">
                  <td className="py-1.5 font-mono font-semibold">{s.symbol}</td>
                  <td className="py-1.5 text-right font-mono">{pct(s.ret)}</td>
                  <td className="py-1.5 text-right font-mono">{pct(s.vol)}</td>
                  <td className="py-1.5 text-right font-mono">{num(s.sharpe)}</td>
                  <td className="py-1.5 text-right font-mono">{pct(s.maxDD, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
