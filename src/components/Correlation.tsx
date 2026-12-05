import { memo, useState } from 'react';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { num, pct } from '../lib/format';
import { diverging, usePalette } from '../lib/palette';
import { Card, ScrollX } from './ui';

export const Correlation = memo(function Correlation({ a }: { a: Analysis }) {
  const C = usePalette();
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
  const effHoldings = 1 / a.weights.reduce((s, w) => s + w * w, 0);
  const effBets = 1 / a.riskContrib.reduce((s, w) => s + w * w, 0);

  let hi: [number, number, number] | null = null;
  let lo: [number, number, number] | null = null;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const v = a.corr[i][j];
      if (!hi || v > hi[2]) hi = [i, j, v];
      if (!lo || v < lo[2]) lo = [i, j, v];
    }
  const showValues = n <= 14;

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card
        title="Correlation matrix"
        subtitle="How closely each pair of holdings moved together day to day over the selected period, from −1 (opposite) to +1 (in step)."
        className="xl:col-span-2"
        right={
          <label className="inline-flex h-8 cursor-pointer items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" className="h-4 w-4" checked={clustered} onChange={(e) => setClustered(e.target.checked)} /> Group similar assets (HRP order)
          </label>
        }
      >
        <ScrollX label="Correlation matrix">
          <table className="border-separate" style={{ borderSpacing: 2 }}>
            <caption className="sr-only">Pairwise correlation of daily returns</caption>
            <thead>
              <tr>
                <td />
                {order.map((j) => (
                  <th key={j} scope="col" className={`num px-1 pb-1 text-xs font-medium ${hover?.[1] === j ? 'text-ink' : 'text-ink-2'}`}>
                    {a.symbols[j]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {order.map((i) => (
                <tr key={i}>
                  <th scope="row" className={`num pr-2 text-right text-xs font-medium ${hover?.[0] === i ? 'text-ink' : 'text-ink-2'}`}>
                    {a.symbols[i]}
                  </th>
                  {order.map((j) => {
                    const v = a.corr[i][j];
                    const c = diverging(C, v);
                    return (
                      <td
                        key={j}
                        onMouseEnter={() => setHover([i, j])}
                        onMouseLeave={() => setHover(null)}
                        title={`${a.symbols[i]} and ${a.symbols[j]}: ${num(v)}`}
                        aria-label={showValues ? undefined : `${a.symbols[i]} and ${a.symbols[j]}: ${num(v)}`}
                        className="num h-11 min-w-11 rounded-[3px] px-1 text-center text-xs hover:outline-2 hover:outline-ink"
                        style={{ background: c.fill, color: c.text }}
                      >
                        {showValues ? num(v) : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
          <span className="num">−1</span>
          <div
            aria-hidden
            className="h-2 w-40 rounded-full"
            style={{ background: `linear-gradient(90deg, ${diverging(C, -1).fill}, ${diverging(C, 0).fill}, ${diverging(C, 1).fill})` }}
          />
          <span className="num">+1</span>
          <span>Blue pairs offset each other, red pairs rise and fall together, grey pairs are unrelated.</span>
        </div>
        {hi && lo && (
          <p className="mt-3 text-sm text-ink-2">
            The most similar pair is {a.symbols[hi[0]]} and {a.symbols[hi[1]]} at {num(hi[2])}; the best diversifiers are {a.symbols[lo[0]]} and {a.symbols[lo[1]]} at{' '}
            {num(lo[2])}.
          </p>
        )}
      </Card>

      <Card title="Diversification" subtitle="How much the holdings really spread the risk, measured four ways.">
        <dl className="divide-y divide-line">
          {[
            ['Average pairwise correlation', num(avgCorr), 'Lower is better for spreading risk.'],
            ['Diversification ratio', `${num(divRatio)}×`, 'Weighted average volatility of the holdings divided by the portfolio’s volatility. Higher means mixing them cancels out more risk.'],
            ['Effective number of holdings', num(effHoldings, 1), `Your ${n} holdings spread money as evenly as this many equal positions would.`],
            ['Effective number of risk bets', num(effBets, 1), 'The same idea applied to each holding’s share of risk rather than money.'],
          ].map(([k, v, d]) => (
            <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2.5 first:pt-0 last:pb-0">
              <dt className="text-base text-ink">{k}</dt>
              <dd className="num text-base font-medium">{v}</dd>
              <dd className="col-span-2 mt-0.5 text-xs text-ink-2">{d}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card title="Per-asset statistics" subtitle="Each holding on its own over the same days." className="xl:col-span-3">
        <ScrollX label="Per-asset statistics">
          <table className="w-full text-sm">
            <caption className="sr-only">Return, volatility, Sharpe ratio and max drawdown of each asset</caption>
            <thead>
              <tr className="border-b border-line text-left text-ink-2">
                <th scope="col" className="py-1.5 font-medium">
                  Asset
                </th>
                <th scope="col" className="py-1.5 pl-2 text-right font-medium">
                  CAGR
                </th>
                <th scope="col" className="py-1.5 pl-2 text-right font-medium">
                  Volatility
                </th>
                <th scope="col" className="py-1.5 pl-2 text-right font-medium">
                  Sharpe
                </th>
                <th scope="col" className="whitespace-nowrap py-1.5 pl-2 text-right font-medium">
                  Max drawdown
                </th>
              </tr>
            </thead>
            <tbody>
              {a.assetStats.map((s) => (
                <tr key={s.symbol} className="border-b border-line last:border-0">
                  <th scope="row" className="num py-1.5 text-left font-medium">
                    {s.symbol}
                  </th>
                  <td className="num py-1.5 pl-2 text-right">{pct(s.ret)}</td>
                  <td className="num py-1.5 pl-2 text-right">{pct(s.vol)}</td>
                  <td className="num py-1.5 pl-2 text-right">{num(s.sharpe)}</td>
                  <td className="num py-1.5 pl-2 text-right">{pct(s.maxDD, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      </Card>
    </div>
  );
});
