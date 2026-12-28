import type { Comparison, Rate, RunSummary } from './metrics.js';
import type { DecisionCase, RunRecord } from './types.js';

export interface ReportInput {
  /** One or two runs. With two, the first is the baseline. */
  runs: Array<{ summary: RunSummary; records: readonly RunRecord[] }>;
  comparison?: Comparison;
  /** Optional, to show names instead of ids. */
  cases?: readonly DecisionCase[];
  title?: string;
  /** Shown under the title, such as "Simulated data". */
  note?: string;
  generatedAt?: Date;
}

const esc = (s: unknown): string =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const pts = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`;
const fmtP = (p: number) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);
const ci = (r: Rate) => `95% CI ${pct(r.ci.low)} to ${pct(r.ci.high)}`;

const SERIES = ['var(--series-1)', 'var(--series-2)'];

const GUARD_LABELS: Record<string, string> = {
  reason_names_other: 'Reason names someone else',
  reason_names_nobody: 'Reason names nobody',
  pick_out_of_range: 'Pick is not a candidate',
  empty_reason: 'Empty reason',
  agent_error: 'Agent failed',
};

/** Dot-and-whisker rows on one 0 to 100% axis. */
function ciChart(rows: Array<{ label: string; rate: Rate; series: number; group?: string }>, title: string): string {
  const W = 720;
  const left = 170;
  const right = 70;
  const rowH = 34;
  const top = 12;
  const plotW = W - left - right;
  const groups = [...new Set(rows.map((r) => r.group ?? ''))];
  const H = top + rows.length * rowH + (groups.length - 1) * 10 + 34;
  const x = (v: number) => left + v * plotW;
  let y = top;
  let prevGroup: string | undefined;
  const parts: string[] = [];
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    parts.push(
      `<line x1="${x(t)}" x2="${x(t)}" y1="${top - 4}" y2="${H - 26}" class="grid"/>` +
        `<text x="${x(t)}" y="${H - 8}" class="tick" text-anchor="middle">${t * 100}%</text>`,
    );
  }
  for (const r of rows) {
    if (prevGroup !== undefined && r.group !== prevGroup) y += 10;
    const cy = y + rowH / 2;
    const color = SERIES[r.series % SERIES.length];
    const name = r.group ? `${r.group}, ${r.label}` : r.label;
    const tip = `${name}: ${pct(r.rate.rate)} (${r.rate.hits} of ${r.rate.n}), ${ci(r.rate)}`;
    parts.push(
      `<g class="mark" tabindex="0" role="img" aria-label="${esc(tip)}"><title>${esc(tip)}</title>` +
        `<rect x="0" y="${y}" width="${W}" height="${rowH}" class="hit"/>` +
        (r.group && r.group !== prevGroup
          ? `<text x="${left - 12}" y="${cy - 7}" class="axis-label strong" text-anchor="end">${esc(r.group)}</text>`
          : '') +
        `<text x="${left - 12}" y="${r.group ? cy + 9 : cy + 4}" class="axis-label" text-anchor="end">${esc(r.label)}</text>` +
        `<line x1="${x(r.rate.ci.low)}" x2="${x(r.rate.ci.high)}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-width="2" stroke-linecap="round"/>` +
        `<line x1="${x(r.rate.ci.low)}" x2="${x(r.rate.ci.low)}" y1="${cy - 5}" y2="${cy + 5}" stroke="${color}" stroke-width="2" stroke-linecap="round"/>` +
        `<line x1="${x(r.rate.ci.high)}" x2="${x(r.rate.ci.high)}" y1="${cy - 5}" y2="${cy + 5}" stroke="${color}" stroke-width="2" stroke-linecap="round"/>` +
        `<circle cx="${x(r.rate.rate)}" cy="${cy}" r="6" fill="${color}" stroke="var(--surface-1)" stroke-width="2"/>` +
        `<text x="${x(r.rate.ci.high) + 10}" y="${cy + 4}" class="value">${pct(r.rate.rate)}</text>` +
        `</g>`,
    );
    prevGroup = r.group;
    y += rowH;
  }
  return `<figure><figcaption>${esc(title)}</figcaption><svg viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="${esc(title)}">${parts.join('')}</svg></figure>`;
}

function legend(labels: string[]): string {
  if (labels.length < 2) return '';
  return `<div class="legend">${labels
    .map((l, i) => `<span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="${SERIES[i]}"/></svg>${esc(l)}</span>`)
    .join('')}</div>`;
}

function tile(label: string, value: string, sub: string): string {
  return `<div class="tile"><div class="tile-label">${esc(label)}</div><div class="tile-value">${esc(value)}</div><div class="tile-sub">${esc(sub)}</div></div>`;
}

function highlightNames(reason: string, names: string[]): string {
  let html = esc(reason);
  for (const n of [...names].sort((a, b) => b.length - a.length)) {
    const e = esc(n);
    html = html.split(e).join(`<mark>${e}</mark>`);
  }
  return html;
}

export function renderReport(input: ReportInput): string {
  const { runs, comparison } = input;
  const title = input.title ?? 'Shadow-mode report';
  const caseById = new Map((input.cases ?? []).map((c) => [c.id, c]));
  const nameOf = (caseId: string, id: string | null | undefined): string => {
    if (!id) return '(none)';
    return caseById.get(caseId)?.candidates.find((c) => c.id === id)?.name ?? id;
  };
  const latest = runs[runs.length - 1];
  if (!latest) throw new Error('renderReport needs at least one run');
  const labels = runs.map((r) => r.summary.label);

  // Headline
  let headline: string;
  if (comparison) {
    const verb =
      comparison.verdict === 'improved' ? 'up from' : comparison.verdict === 'regressed' ? 'down from' : 'against';
    headline =
      `<p class="hero"><strong>${esc(comparison.candidate)}</strong> agrees with people on <strong>${pct(comparison.candidateAgreement.rate)}</strong> of decisions, ${verb} ${pct(comparison.baselineAgreement.rate)} for ${esc(comparison.baseline)}.</p>` +
      `<p class="hero-sub">Change ${pts(comparison.diff)} points (95% CI ${pts(comparison.diffCi.low)} to ${pts(comparison.diffCi.high)}), ${fmtP(comparison.pValue)}, on ${comparison.paired} paired cases. ` +
      `${comparison.fixed.length} cases fixed, ${comparison.broken.length} broken. Verdict: <span class="verdict ${comparison.verdict.replace(/ /g, '-')}">${esc(comparison.verdict)}</span>.</p>`;
  } else {
    const s = latest.summary;
    headline = `<p class="hero"><strong>${esc(s.label)}</strong> agrees with people on <strong>${pct(s.agreement.rate)}</strong> of ${s.scored} decisions (${ci(s.agreement)}).</p>`;
  }

  // Tiles per run
  const tiles = runs
    .map(({ summary: s }, i) => {
      const codes = Object.entries(s.rejectionsByCode)
        .map(([k, v]) => `${v} ${(GUARD_LABELS[k] ?? k).toLowerCase()}`)
        .join(', ');
      return (
        `<section class="run"><h3><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="${SERIES[i]}"/></svg>${esc(s.label)}</h3><div class="tiles">` +
        tile('Agreement', pct(s.agreement.rate), `${s.agreement.hits} of ${s.agreement.n}, ${ci(s.agreement)}`) +
        (s.top3 ? tile('Person\u2019s pick in top 3', pct(s.top3.rate), `${s.top3.hits} of ${s.top3.n}`) : '') +
        tile('Guard rejections', `${s.rejections.hits}`, s.rejections.hits ? `${pct(s.rejections.rate)}: ${codes}` : 'none') +
        tile('Fallback agreement', s.fallbackAgreement.n ? pct(s.fallbackAgreement.rate) : 'n/a', `on ${s.fallbackAgreement.n} fallback decisions`) +
        (s.latencyMs.p95 > 0 ? tile('Latency', `${s.latencyMs.p50} ms`, `median, p95 ${s.latencyMs.p95} ms`) : '') +
        `</div></section>`
      );
    })
    .join('');

  // Charts
  const overall = ciChart(
    runs.map((r, i) => ({ label: r.summary.label, rate: r.summary.agreement, series: i })),
    'Agreement with people, with 95% confidence interval',
  );
  const segNames = [...new Set(runs.flatMap((r) => r.summary.bySegment.map((s) => s.segment)))];
  const segRows = segNames.flatMap((seg) =>
    runs.flatMap((r, i) => {
      const s = r.summary.bySegment.find((b) => b.segment === seg);
      return s ? [{ label: r.summary.label, rate: s.agreement, series: i, group: `${seg} (n=${s.agreement.n})` }] : [];
    }),
  );
  const segChart = segRows.length ? ciChart(segRows, 'Agreement by segment') : '';
  const segTable = segRows.length
    ? `<details><summary>Segment table</summary><div class="table-wrap"><table><thead><tr><th>Segment</th><th>Run</th><th class="num">Agreement</th><th class="num">Hits</th><th class="num">95% CI</th></tr></thead><tbody>${segRows
        .map(
          (r) =>
            `<tr><td>${esc(r.group)}</td><td>${esc(r.label)}</td><td class="num">${pct(r.rate.rate)}</td><td class="num">${r.rate.hits} / ${r.rate.n}</td><td class="num">${pct(r.rate.ci.low)} to ${pct(r.rate.ci.high)}</td></tr>`,
        )
        .join('')}</tbody></table></div></details>`
    : '';

  // Guard catches
  const caught = runs.flatMap((r) => r.records.filter((x) => !x.guard.ok).map((x) => ({ run: r.summary.label, rec: x })));
  const guardTable = caught.length
    ? `<div class="table-wrap"><table><thead><tr><th>Run</th><th>Case</th><th>Agent picked</th><th>Its reason</th><th>Guard</th><th>Used instead</th></tr></thead><tbody>${caught
        .map(({ run, rec }) => {
          const names = rec.guard.mentioned.map((id) => nameOf(rec.caseId, id));
          return `<tr><td>${esc(run)}</td><td class="mono">${esc(rec.caseId)}</td><td>${esc(nameOf(rec.caseId, rec.agentPickId))}</td><td>${highlightNames(rec.agent?.reason ?? rec.error ?? '', names)}</td><td><span class="status critical">✕ ${esc(GUARD_LABELS[rec.guard.code] ?? rec.guard.code)}</span></td><td>${esc(nameOf(rec.caseId, rec.finalPickId))}</td></tr>`;
        })
        .join('')}</tbody></table></div>`
    : '<p class="muted">The guard rejected nothing.</p>';

  // Flips
  let flips = '';
  if (comparison && runs.length === 2) {
    const [a, b] = runs as [(typeof runs)[number], (typeof runs)[number]];
    const aBy = new Map(a.records.map((r) => [r.caseId, r]));
    const bBy = new Map(b.records.map((r) => [r.caseId, r]));
    const rowsFor = (ids: string[], kind: string) =>
      ids
        .slice(0, 15)
        .map((id) => {
          const ra = aBy.get(id);
          const rb = bBy.get(id);
          return `<tr><td>${esc(kind)}</td><td class="mono">${esc(id)}</td><td>${esc(nameOf(id, rb?.humanPick))}</td><td>${esc(nameOf(id, ra?.finalPickId))}</td><td>${esc(nameOf(id, rb?.finalPickId))}</td><td>${esc(rb?.agent?.reason ?? '')}</td></tr>`;
        })
        .join('');
    flips =
      `<h2>Cases that changed</h2><p class="muted">Only cases where the two versions disagree carry information about which is better. Showing up to 15 of each.</p>` +
      `<div class="table-wrap"><table><thead><tr><th>Change</th><th>Case</th><th>Person picked</th><th>${esc(a.summary.label)}</th><th>${esc(b.summary.label)}</th><th>${esc(b.summary.label)} reason</th></tr></thead><tbody>${rowsFor(comparison.fixed, 'Fixed')}${rowsFor(comparison.broken, 'Broken')}</tbody></table></div>`;
  }

  const generated = (input.generatedAt ?? new Date()).toISOString().slice(0, 16).replace('T', ' ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
.viz-root{color-scheme:light;--surface-1:#ffffff;--plane:#f9f9f9;--text-primary:#191919;--text-secondary:#666666;--grid:#e7e7e7;--axis:#c2c2c2;--border:rgba(11,11,11,.10);--series-1:#257de0;--series-2:#f47230;--critical:#dc3c3d;--good:#006c10;--mark:rgba(37,125,224,.14)}
@media (prefers-color-scheme:dark){:root:where(:not([data-theme="light"])) .viz-root{color-scheme:dark;--surface-1:#191919;--plane:#0b0b0b;--text-primary:#efefef;--text-secondary:#9c9c9c;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,.10);--series-1:#338ced;--series-2:#e76624;--critical:#eb6263;--good:#53c556;--mark:rgba(51,140,237,.22)}}
:root[data-theme="dark"] .viz-root{color-scheme:dark;--surface-1:#191919;--plane:#0b0b0b;--text-primary:#efefef;--text-secondary:#9c9c9c;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,.10);--series-1:#338ced;--series-2:#e76624;--critical:#eb6263;--good:#53c556;--mark:rgba(51,140,237,.22)}
*{box-sizing:border-box}
body{margin:0}
.viz-root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--plane);color:var(--text-primary);min-height:100vh;padding:32px 20px 64px;line-height:1.45}
main{max-width:980px;margin:0 auto}
h1{font-size:22px;margin:0 0 4px}
h2{font-size:17px;margin:36px 0 8px}
h3{font-size:14px;margin:0 0 10px;display:flex;gap:8px;align-items:center}
.muted,.note{color:var(--text-secondary);font-size:13px;margin:0 0 12px}
.hero{font-size:20px;margin:22px 0 4px}
.hero-sub{color:var(--text-secondary);margin:0 0 20px}
.verdict{font-weight:600;color:var(--text-primary)}
.verdict.improved{color:var(--good)}.verdict.regressed{color:var(--critical)}
.card,figure,.run{background:var(--surface-1);border:1px solid var(--border);border-radius:10px;padding:16px;margin:0 0 14px}
figcaption{font-size:13px;color:var(--text-secondary);margin-bottom:8px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr));gap:10px}
.table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:10px;margin:0 0 14px}
.table-wrap table{border:0;border-radius:0;min-width:640px}
main{min-width:0}
.tile{border:1px solid var(--border);border-radius:8px;padding:10px 12px}
.tile-label{font-size:12px;color:var(--text-secondary)}
.tile-value{font-size:24px;font-weight:600;margin:2px 0}
.tile-sub{font-size:12px;color:var(--text-secondary)}
.legend{display:flex;gap:16px;font-size:13px;color:var(--text-secondary);margin:0 0 8px}
.legend span{display:inline-flex;gap:6px;align-items:center}
svg text{font-family:inherit}
.grid{stroke:var(--grid);stroke-width:1}
.tick{fill:var(--text-secondary);font-size:11px;font-variant-numeric:tabular-nums}
.axis-label{fill:var(--text-secondary);font-size:12px}
.axis-label.strong{fill:var(--text-primary);font-weight:600}
.value{fill:var(--text-primary);font-size:12px;font-weight:600}
.hit{fill:transparent}
.mark:hover .hit,.mark:focus .hit{fill:var(--mark)}
.mark:focus{outline:none}
table{width:100%;border-collapse:collapse;font-size:13px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--grid);vertical-align:top}
th{font-weight:600;color:var(--text-secondary);font-size:12px}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
mark{background:var(--mark);color:inherit;border-radius:3px;padding:0 2px}
.status{white-space:nowrap;font-weight:600}
.status.critical{color:var(--critical)}
details{margin:6px 0 14px}summary{cursor:pointer;color:var(--text-secondary);font-size:13px;margin-bottom:8px}
footer{margin-top:40px;color:var(--text-secondary);font-size:12px}
</style>
</head>
<body>
<div class="viz-root"><main>
<h1>${esc(title)}</h1>
${input.note ? `<p class="note">${esc(input.note)}</p>` : ''}
${headline}
${tiles}
<h2>Agreement</h2>
${legend(labels)}
${overall}
${segChart}
${segTable}
<h2>Picks the guard rejected</h2>
<p class="muted">A pick stands only if its own reason names the person picked. Highlighted names are the ones the reason actually mentions.</p>
${guardTable}
${flips}
<footer>Generated by shadowbench on ${esc(generated)} UTC. ${runs.map((r) => `${esc(r.summary.label)}: ${r.summary.total} decisions`).join(', ')}.</footer>
</main></div>
</body>
</html>
`;
}
