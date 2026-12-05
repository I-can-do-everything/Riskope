/**
 * Sanity checks for the bundled price snapshot. The weekly refresh job only writes
 * files when every series passes, so a rate-limited or broken run can never commit
 * an empty or truncated dataset.
 */

export interface SnapshotSeries {
  symbol: string;
  d: number[];
  c: number[];
}

export interface PreviousEntry {
  from: number;
  to: number;
  /** Number of bars in the previous file, when known. */
  bars?: number;
}

/** How stale the last bar may be. Covers long weekends and market holidays. */
export const MAX_AGE_DAYS = 7;
/** A refreshed series may not be meaningfully shorter than the one it replaces. */
export const MIN_LENGTH_RATIO = 0.98;

/** Returns a list of problems; an empty list means the series is fit to ship. */
export function validateSeries(s: SnapshotSeries, today: number, prev?: PreviousEntry): string[] {
  const problems: string[] = [];
  if (s.d.length !== s.c.length) problems.push('dates and closes differ in length');
  if (s.d.length < 250) problems.push(`only ${s.d.length} bars`);
  for (let i = 0; i < s.c.length; i++) {
    if (!Number.isFinite(s.c[i]) || s.c[i] <= 0) {
      problems.push(`bad close ${s.c[i]} at bar ${i}`);
      break;
    }
  }
  for (let i = 1; i < s.d.length; i++) {
    if (!(s.d[i] > s.d[i - 1])) {
      problems.push(`dates not increasing at bar ${i}`);
      break;
    }
  }
  const last = s.d[s.d.length - 1];
  if (last == null || today - last > MAX_AGE_DAYS) problems.push(`last bar is ${last == null ? 'missing' : `${today - last} days old`}`);
  if (prev?.bars && s.d.length < prev.bars * MIN_LENGTH_RATIO) problems.push(`shrank from ${prev.bars} to ${s.d.length} bars`);
  if (prev && s.d[0] > prev.from + 7) problems.push('history now starts later than before');
  return problems;
}

/** All-or-nothing: the snapshot is accepted only if every symbol refreshed and passed. */
export function checkSnapshot(universe: string[], results: Map<string, string[] | Error>): string[] {
  const failures: string[] = [];
  for (const s of universe) {
    const r = results.get(s);
    if (r === undefined) failures.push(`${s}: not fetched`);
    else if (r instanceof Error) failures.push(`${s}: ${r.message}`);
    else if (r.length) failures.push(`${s}: ${r.join('; ')}`);
  }
  return failures;
}
