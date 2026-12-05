import { memo, useState } from 'react';
import type { AnalysisView as Analysis } from '../lib/analysis';
import { num, pct } from '../lib/format';
import { DIV_STEPS, diverging, usePalette } from '../lib/palette';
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

  const edges = [-1, ...[...DIV_STEPS].reverse().map((x) => -x), ...DIV_STEPS, 1];
  const swatches = [...[...C.div.neg].reverse(), C.div.mid, ...C.div.pos];
  const sign = (v: number) => (Math.abs(v) === 1 ? (v > 0 ? '+1' : '−1') : `${v > 0 ? '+' : '−'}${num(Math.abs(v), 1).slice(1)}`);

  return (
    <div className="space-y-10">
      <div className="grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card
          flush
          title="Correlation matrix"
          subtitle="How closely each pair of holdings moved together day to day over the selected period, from −1 (always opposite) to +1 (always in step)."
          right={
            <label className="inline-flex h-8 cursor-pointer items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" className="h-4 w-4 accent-[var(--ink)]" checked={clustered} onChange={(e) => setClustered(e.target.checked)} /> Group similar holdings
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
                    <th key={j} scope="col" className={`num px-1 pb-1 text-xs font-normal transition-colors ${hover?.[1] === j ? 'text-ink' : 'text-ink-3'}`}>
                      {a.symbols[j]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {order.map((i) => (
                  <tr key={i}>
                    <th scope="row" className={`num pr-2 text-right text-xs font-normal transition-colors ${hover?.[0] === i ? 'text-ink' : 'text-ink-3'}`}>
                      {a.symbols[i]}
                    </th>
                    {order.map((j) => {
                      const v = a.corr[i][j];
                      const label = `${a.symbols[i]} and ${a.symbols[j]}: ${num(v)}`;
                      if (i === j)
                        return (
                          <td key={j} title={`${a.symbols[i]} with itself`} aria-label={showValues ? undefined : `${a.symbols[i]} with itself: 1`} className="num h-11 min-w-12 rounded-[2px] text-center text-xs text-ink-3 shadow-[inset_0_0_0_1px_var(--rule)]">
                            {showValues ? '1' : ''}
                          </td>
                        );
                      const c = diverging(C, v);
                      return (
                        <td
                          key={j}
                          onMouseEnter={() => setHover([i, j])}
                          onMouseLeave={() => setHover(null)}
                          title={label}
                          aria-label={showValues ? undefined : label}
                          className="num h-11 min-w-12 rounded-[2px] px-1 text-center text-xs hover:outline-2 hover:outline-offset-0 hover:outline-ink"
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

          <figure className="mt-6">
            <div aria-hidden className="relative w-max pb-5">
              <div className="flex gap-0.5">
                {swatches.map((c) => (
                  <span key={c} className="h-3 w-9 rounded-[2px]" style={{ background: c }} />
                ))}
              </div>
              {edges.map((e, i) => (
                <span
                  key={i}
                  className={`num absolute top-4 text-xs text-ink-3 ${i === 0 ? 'left-0' : i === edges.length - 1 ? 'right-0' : '-translate-x-1/2'}`}
                  style={i === 0 || i === edges.length - 1 ? undefined : { left: i * 38 - 1 }}
                >
                  {sign(e)}
                </span>
              ))}
            </div>
            <figcaption className="mt-2 max-w-[40rem] text-xs text-ink-2">
              Blue pairs offset each other and ochre pairs rise and fall together, more strongly the further the colour is from grey. Grey pairs, between −0.1 and +0.1, are close to unrelated.
            </figcaption>
          </figure>
          {hi && lo && (
            <p className="mt-4 max-w-[40rem] text-xs text-ink-2">
              The most similar pair is {a.symbols[hi[0]]} and {a.symbols[hi[1]]} at {num(hi[2])}, and the best diversifiers are {a.symbols[lo[0]]} and {a.symbols[lo[1]]} at {num(lo[2])}.
            </p>
          )}
        </Card>

        <Card flush title="Diversification" subtitle="How much the holdings really spread the risk, measured four ways.">
          <dl>
            {[
              ['Average pairwise correlation', num(avgCorr), 'Lower is better for spreading risk.'],
              ['Diversification ratio', `${num(divRatio)}×`, 'The holdings’ weighted average volatility divided by the portfolio’s. Higher means mixing them cancels out more risk.'],
              ['Effective number of holdings', num(effHoldings, 1), `Your ${n} holdings spread money as evenly as this many equal positions would.`],
              ['Effective number of risk bets', num(effBets, 1), 'The same idea applied to each holding’s share of risk rather than money.'],
            ].map(([k, v, d]) => (
              <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-4 rule-t">
                <dt className="text-base text-ink">{k}</dt>
                <dd className="fig text-fig text-ink">{v}</dd>
                <dd className="col-span-2 mt-1 text-xs text-ink-3">{d}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card title="Each holding on its own" subtitle="Over the same days as the matrix.">
        <ScrollX label="Each holding on its own">
          <table className="w-full text-xs">
            <caption className="sr-only">Annual return, volatility, Sharpe ratio and deepest fall of each holding</caption>
            <thead>
              <tr className="border-b border-rule text-left text-ink-3">
                <th scope="col" className="py-2 font-normal">
                  Holding
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-normal">
                  Annual return
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-normal">
                  Volatility
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-normal">
                  Sharpe
                </th>
                <th scope="col" className="whitespace-nowrap py-2 pl-3 text-right font-normal">
                  Deepest fall
                </th>
              </tr>
            </thead>
            <tbody>
              {a.assetStats.map((s) => (
                <tr key={s.symbol} className="border-b border-rule last:border-0">
                  <th scope="row" className="num py-2.5 text-left font-medium">
                    {s.symbol}
                  </th>
                  <td className="num py-2.5 pl-3 text-right">{pct(s.ret)}</td>
                  <td className="num py-2.5 pl-3 text-right">{pct(s.vol)}</td>
                  <td className="num py-2.5 pl-3 text-right">{num(s.sharpe)}</td>
                  <td className="num py-2.5 pl-3 text-right">{pct(s.maxDD, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      </Card>
    </div>
  );
});
