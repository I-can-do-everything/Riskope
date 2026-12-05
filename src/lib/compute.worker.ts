/// <reference lib="webworker" />
/**
 * Heavy computations run here so typing and dragging stay responsive:
 * the full analysis (backtests, optimizers, HRP), the HMM regime fit and the
 * Monte Carlo bootstrap each take 100 ms to 1 s on the main thread.
 */
import { analyze, toView } from './analysis';
import { detectRegimes } from '../core/regimes';
import { monteCarlo } from '../core/montecarlo';
import { parsePriceCsv } from '../core/series';
import type { ComputeRequest } from './compute';

const ctx = self as unknown as { onmessage: (e: MessageEvent<ComputeRequest>) => void; postMessage: (m: unknown) => void };

ctx.onmessage = (e) => {
  const { id, kind, payload } = e.data;
  try {
    const result = run(kind, payload);
    ctx.postMessage({ id, result });
  } catch (err) {
    ctx.postMessage({ id, error: (err as Error)?.message ?? String(err) });
  }
};

function run(kind: ComputeRequest['kind'], payload: any) {
  if (kind === 'analyze') return toView(analyze(payload.series, payload.state, payload));
  if (kind === 'regimes') return detectRegimes(payload.returns, payload.k, payload.window);
  if (kind === 'csv') return { ...parsePriceCsv(payload.text, payload.symbol), currency: payload.currency ?? 'USD' };
  return monteCarlo(payload);
}
