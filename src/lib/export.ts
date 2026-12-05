import { drawdowns } from '../core/metrics';
import { dayToISO } from '../core/series';
import type { AnalysisView } from './analysis';

/**
 * Daily backtest results as CSV, for spreadsheets or further analysis:
 * account value (with contributions), money invested, time-weighted growth of
 * the initial amount for the portfolio and the benchmark, and both drawdowns.
 */
export function resultsCsv(a: AnalysisView, initial: number): string {
  const pdd = drawdowns(a.portfolio.index);
  const bdd = drawdowns(a.benchmark.index);
  const b = a.benchmark.symbol;
  const head = ['date', 'account_value', 'invested', 'portfolio_growth', `${b}_growth`, 'portfolio_drawdown', `${b}_drawdown`].join(',');
  const rows = a.aligned.days.map((d, i) =>
    [
      dayToISO(d),
      a.portfolio.value[i].toFixed(2),
      a.portfolio.invested[i].toFixed(2),
      (a.portfolio.index[i] * initial).toFixed(2),
      (a.benchmark.index[i] * initial).toFixed(2),
      pdd[i].toFixed(5),
      bdd[i].toFixed(5),
    ].join(','),
  );
  return [head, ...rows].join('\n') + '\n';
}

export function downloadText(filename: string, text: string, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
