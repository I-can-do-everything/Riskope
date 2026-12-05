/**
 * Renders the evaluation JSON as Markdown tables and puts them between the
 * <!-- eval:NAME --> and <!-- /eval:NAME --> markers in EVALUATION.md, so the
 * document always shows the numbers of the last run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const pct = (x: number | null | undefined, d = 1) => (x == null ? 'n/a' : `${(x * 100).toFixed(d)}%`);
const num = (x: number | null | undefined, d = 3) => (x == null ? 'n/a' : x.toFixed(d));
const signed = (x: number | null | undefined, d = 3) => (x == null ? 'n/a' : `${x > 0 ? '+' : ''}${x.toFixed(d)}`);

function table(head: string[], rows: (string | number)[][]): string {
  const align = head.map((_, i) => (i ? '---:' : ':---'));
  return [`| ${head.join(' | ')} |`, `| ${align.join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

const read = (dir: string, name: string) => {
  const p = join(dir, `${name}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
};

export function montecarloTables(mc: any): string {
  const rows = (split: any) =>
    mc.methods.map((m: any) => {
      const s = split[m.key];
      return [m.name, s.n, num(s.crps, 4), num(s.pinball, 4), pct(s.cover50), pct(s.cover90), s.below.map((b: number) => pct(b, 0)).join(' / ')];
    });
  const head = ['Method', 'Forecasts', 'CRPS', 'Pinball', '50% band covered', '90% band covered', 'Below 5/25/50/75/95th'];
  const diff = mc.methods
    .filter((m: any) => m.key !== 'app')
    .map((m: any) => {
      const d = mc.testDiffVsApp[m.key];
      return [m.name, signed(d.mean, 4), `${signed(d.lo90, 4)} to ${signed(d.hi90, 4)}`, d.quarters != null ? `${d.quartersBetter} of ${d.quarters}` : 'n/a'];
    });
  const cls = Object.entries(mc.testByClass).map(([k, v]: [string, any]) => [
    k,
    v.app.n,
    num(v.app.crps, 4),
    num(v.calibrated.crps, 4),
    pct(v.app.cover90),
    pct(v.calibrated.cover90),
    pct(v.app.cover50),
    pct(v.calibrated.cover50),
  ]);
  return [
    `**Test (origins from 2014 on).** Lower CRPS and pinball loss are better; a calibrated method covers 50% and 90% and has 5/25/50/75/95% of outcomes below its percentiles.`,
    '',
    table(head, rows(mc.test)),
    '',
    `**Validation (outcomes ended before 2014, used to choose the settings).**`,
    '',
    table(head, rows(mc.validation)),
    '',
    `**Paired CRPS difference against the current method on test**, averaged per calendar quarter of the origin, with a 90% moving-block bootstrap interval over quarters in blocks of five, longer than the one-year overlap between forecasts (negative is better).`,
    '',
    table(['Method', 'Mean difference per quarter', '90% interval', 'Quarters better'], diff),
    '',
    `**Test by asset class**, current method against the calibrated bootstrap.`,
    '',
    table(['Class', 'Forecasts', 'CRPS now', 'CRPS calibrated', '90% band now', '90% band calibrated', '50% band now', '50% band calibrated'], cls),
    '',
    `**Test by group**, the calibrated bootstrap against the current method, with the same quarterly interval.`,
    '',
    table(
      ['Group', 'Forecasts', 'CRPS now', 'CRPS calibrated', 'Difference per quarter (90% interval)', '90% band now', '90% band calibrated', '50% band now', '50% band calibrated'],
      (mc.testByGroup ?? []).map((g: any) => [
        g.name,
        g.app.n,
        num(g.app.crps, 4),
        num(g.calibrated.crps, 4),
        `${signed(g.diff.mean, 4)} (${signed(g.diff.lo90, 4)} to ${signed(g.diff.hi90, 4)})`,
        pct(g.app.cover90),
        pct(g.calibrated.cover90),
        pct(g.app.cover50),
        pct(g.calibrated.cover50),
      ]),
    ),
    '',
    `Chosen setting: ${JSON.stringify(mc.chosen)}. ${mc.setup.configsWithHonestBands} of ${mc.setup.gridSize} settings kept honest bands on validation.`,
  ].join('\n');
}

export function covarianceTables(cv: any): string {
  const rows = (split: any) =>
    cv.estimators.map((e: any) => {
      const s = split[e.key];
      const d = s.minVarVolDiffVsApp;
      return [
        e.name,
        num(s.assetQlike),
        num(s.assetLogError),
        num(s.ewQlike),
        num(s.mixQlike),
        signed(s.ewBias),
        pct(s.minVarVol, 2),
        d ? `${signed(d.mean * 100, 2)} pp (${signed(d.lo90 * 100, 2)} to ${signed(d.hi90 * 100, 2)})` : 'reference',
      ];
    });
  const head = ['Estimator', 'Asset QLIKE', 'Asset vol log error', 'Equal-weight QLIKE', 'Random-mix QLIKE', 'Equal-weight bias (log)', 'Min-variance realized vol', 'vs app default, 90% interval'];
  return [
    `**Test (origins from 2014 on, ${cv.setup.cases.test} basket-months).** Lower is better in every column except the bias, which should be near zero.`,
    '',
    table(head, rows(cv.test)),
    '',
    `**Validation (before 2014, ${cv.setup.cases.validation} basket-months, used to tune the EWMA decay and shrinkage).**`,
    '',
    table(head, rows(cv.validation)),
  ].join('\n');
}

export function allocationTables(al: any): string {
  const out: string[] = [];
  const methods = Object.keys(al.methods);
  for (const [key, res] of Object.entries(al.results) as [string, any][]) {
    for (const [split, label] of [
      ['all', 'whole walk-forward period'],
      ['test', '2014 on'],
    ] as const) {
      const r = res[split];
      out.push(`**${res.name}, ${label}** (${r.equal.universes} universes, averages across universes).`, '');
      out.push(
        table(
          ['Method', 'Sharpe', 'Sharpe after 10 bp costs', 'Volatility', 'CAGR', 'Max drawdown', 'Turnover per year', 'Beats equal weight', ...(split === 'all' ? ['In-sample Sharpe (what a backtest shows)'] : [])],
          methods.map((m) => [
            al.methods[m],
            num(r[m].sharpe, 2),
            num(r[m].sharpeNet, 2),
            pct(r[m].vol),
            pct(r[m].cagr),
            pct(r[m].maxDD),
            pct(r[m].turnover, 0),
            pct(r[m].beatsEqualSharpe, 0),
            ...(split === 'all' ? [num(r[m].inSampleSharpe, 2)] : []),
          ]),
        ),
        '',
      );
    }
    if (key === 'lw') {
      out.push(`**App presets, whole walk-forward period, Sharpe ratio by method (${res.name}).**`, '');
      out.push(table(['Preset', 'From', ...methods.map((m) => al.methods[m])], res.presets.map((p: any) => [p.name, p.start, ...methods.map((m) => num(p.sharpe[m], 2))])), '');
    }
  }
  for (const [key, p] of Object.entries(al.pairedVsDefault ?? {}) as [string, any][]) {
    const name = al.results[key]?.name ?? key;
    const short = key === 'sample' ? 'Sample' : key === 'ewma' ? 'EWMA' : name;
    for (const [split, label] of [
      ['all', 'whole walk-forward period'],
      ['test', '2014 on'],
    ] as const) {
      out.push(
        `**${name} against Ledoit-Wolf, ${label}, paired by universe.** Difference in Sharpe ratio and volatility (${short} minus Ledoit-Wolf), averaged across universes, with a 90% interval from a block bootstrap over trading days.`,
        '',
      );
      out.push(
        table(
          ['Method', 'Sharpe difference', '90% interval', 'Volatility difference', '90% interval'],
          methods
            .filter((m) => m !== 'equal')
            .map((m) => {
              const d = p[split][m];
              return [al.methods[m], signed(d.sharpe.mean, 3), `${signed(d.sharpe.lo90, 3)} to ${signed(d.sharpe.hi90, 3)}`, `${signed(d.vol.mean * 100, 2)} pp`, `${signed(d.vol.lo90 * 100, 2)} to ${signed(d.vol.hi90 * 100, 2)} pp`];
            }),
        ),
        '',
      );
    }
  }
  return out.join('\n').trim();
}

export function regimeTables(rg: any): string {
  const cfgs = Object.values(rg.configs) as any[];
  const rows = (split: 'validation' | 'test') =>
    cfgs.map((c) => {
      const s = c[split];
      return [
        `${c.k} regimes, ${c.window}-day window`,
        num(s.llPerObs.hmm, 2),
        num(s.llPerObs.gaussian, 2),
        num(s.llPerObs.var1, 2),
        pct(s.hmmBeatsGaussianShare, 0),
        num(s.meanRunDays, 0),
        num(s.switchesPerYear, 1),
        num(s.impliedDurationDays, 0),
        pct(s.hindsightDisagreement, 1),
      ];
    });
  const vrows = (split: 'validation' | 'test') =>
    cfgs.map((c) => {
      const s = c[split];
      return [
        `${c.k} regimes, ${c.window}-day window`,
        num(s.spearman.hmm, 2),
        num(s.spearman.regimeLabel, 2),
        num(s.spearman.trailing21d, 2),
        num(s.spearman.ewma, 2),
        pct(s.hitRate.hmm, 0),
        pct(s.hitRate.trailing21d, 0),
        pct(s.hitRate.ewma, 0),
        pct(s.topRegimeHighVolShare, 0),
      ];
    });
  const h1 = ['Model', 'Log-lik per obs, HMM', 'Single Gaussian', 'AR(1) Gaussian', 'Years HMM beats Gaussian', 'Real-time regime run (days)', 'Switches per year', 'Implied duration (days, median)', 'Days relabelled with hindsight'];
  const h2 = ['Model', 'Rank corr, HMM vol forecast', 'Rank corr, regime label', 'Rank corr, trailing 21-day vol', 'Rank corr, EWMA vol', 'Hit rate, HMM', 'Hit rate, trailing vol', 'Hit rate, EWMA', 'Top regime followed by high vol'];
  return [
    `**Fit on unseen years, test (2014 on).** Log-likelihoods are only comparable within a row: the 21-day and 63-day features are different data.`,
    '',
    table(h1, rows('test')),
    '',
    `**Next-month volatility, test (2014 on).** Rank correlations are averaged across assets; the hit rate is the share of months where forecast and outcome fall on the same side of the training median.`,
    '',
    table(h2, vrows('test')),
    '',
    `**Validation (before 2014, used to choose the default number of regimes and window).**`,
    '',
    table(h1, rows('validation')),
    '',
    table(h2, vrows('validation')),
  ].join('\n');
}

export function renderTables(md: string, dir: string): string {
  const sections: [string, (x: any) => string][] = [
    ['montecarlo', montecarloTables],
    ['covariance', covarianceTables],
    ['allocation', allocationTables],
    ['regimes', regimeTables],
  ];
  let out = md;
  for (const [name, f] of sections) {
    const data = read(dir, name);
    if (!data) continue;
    const re = new RegExp(`(<!-- eval:${name} -->)[\\s\\S]*?(<!-- /eval:${name} -->)`);
    out = out.replace(re, (_m, a, b) => `${a}\n\n${f(data)}\n\n${b}`);
  }
  return out;
}
