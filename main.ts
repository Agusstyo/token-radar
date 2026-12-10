// Token Radar V9 entrypoint (Node 22, standard library only, TypeScript run directly).
//
// Reads the frozen snapshot (--input <file|dir>, default /input), builds the radar with
// lib/model.ts, self-checks the board against the gate's rules, and writes to the output
// directory (--output, else MAKEFUN_OUTPUT_DIR, else /output):
//   board.json    the ranked rows
//   data.js       the same radar as a script assigning window.RADAR for the dashboard
//   dashboard/    this repository's static page (index.html, app.css, app.js)
//   screenshots/  this repository's three screenshots
//   dossier.json  written last with the vendored buildDossier, byte for byte as scored
//
// Repository-relative paths resolve from import.meta.url, never the working directory,
// so the grader's foreign-cwd runs write the same bytes as local runs. The program is
// deterministic: no clocks, no unseeded randomness, sorted output everywhere. V9 ranks
// by fitted launch value x fitted launch odds v2^gamma, with the odds terms, blend
// weight, gamma and every model term chosen by held-out gates computed in lib/model.ts.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** Read --name <value> or --name=<value> from the arguments, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: self-check failed: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory tree of regular files, skipping dot-names, in sorted order. */
function copyTree(from: string, to: string): number {
  if (!existsSync(from)) return 0;
  mkdirSync(to, { recursive: true });
  let copied = 0;
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (statSync(path).isDirectory()) {
      copied += copyTree(path, join(to, name));
    } else if (statSync(path).isFile()) {
      copyFileSync(path, join(to, name));
      copied++;
    }
  }
  return copied;
}

const dashFiles = copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
if (dashFiles < 3 || shots < 3) {
  process.stderr.write(`token radar: dashboard/ holds ${dashFiles} files and screenshots/ holds ${shots}: hand in 3 dashboard files and 3 screenshots\n`);
  process.exit(1);
}

// The dossier is written last: the scorer rebuilds it from this output and compares bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  }),
);

const covered = board.filter((r) => r.watchlist).length;
const rankOne = board[0]!;
const v = radar.validation;
const topDecile = v.calibration[v.calibration.length - 1]!;
const blendLine =
  v.blend.shipped_w === null
    ? `blend gate failed, pure A ships (log error ${v.a.logerr.toFixed(3)}, NDCG@10 ${v.a.ndcg.toFixed(3)})`
    : `blend wA=${v.blend.shipped_w} shipped (log error ${v.a.logerr.toFixed(3)} -> ${v.value.logerr.toFixed(3)}, NDCG@10 ${v.a.ndcg.toFixed(3)} -> ${v.value.ndcg.toFixed(3)}; time NDCG@10 ${v.time.value.ndcg.toFixed(3)})`;
const gammaRow = v.gamma.rows.find((r) => r.gamma === v.gamma.shipped)!;
const gammaBase = v.gamma.rows[0]!;
const termLine = v.terms.map((t) => `${t.term.split(' (')[0]}: ${t.verdict}`).join('; ');
const oddsLine = v.odds.ledger
  .map((r) => `${r.term.split(' (')[0]} ${r.verdict} (dAUC ${r.d_auc >= 0 ? '+' : ''}${r.d_auc.toFixed(3)}, placebo ${r.placebo_d_auc >= 0 ? '+' : ''}${r.placebo_d_auc.toFixed(3)})`)
  .join('; ');
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols scanned, ${board.length} pre-token rows ranked by implied expected value, watchlist covered ${covered}/${snapshot.watchlist.length}; ` +
    `${blendLine}; gamma=${v.gamma.shipped} shipped${v.gamma.gate_passed ? '' : ' (V8 gamma stands: time guard failed)'} (random NDCG@10 ${gammaBase.random.ndcg.toFixed(3)} -> ${gammaRow.random.ndcg.toFixed(3)}, time ${gammaBase.time.ndcg.toFixed(3)} -> ${gammaRow.time.ndcg.toFixed(3)}, Spearman ${gammaBase.random.spearman.toFixed(3)} -> ${gammaRow.random.spearman.toFixed(3)}); ` +
    `odds v2 AUC ${v.odds.auc.toFixed(3)} (V8 ${v.odds.baseline.auc.toFixed(3)}), Brier ${v.odds.brier.toFixed(3)}, time AUC ${v.odds.time_auc.toFixed(3)}; age coef ${v.odds.coef.age.toFixed(2)}, age2 ${v.odds.coef.age2.toFixed(2)}, momentum ${v.odds.coef.mom.toFixed(2)}${v.odds.ushape ? `, U-shaped trough ${v.odds.turning_years!.toFixed(2)}y` : ''}; odds terms [${oddsLine}]; terms [${termLine}]; ` +
    `200 bootstrap refits, rank-range coverage ${v.coverage_pct.toFixed(1)}%, 2.5xTVL cap ${radar.cap_shipped ? 'shipped' : 'not shipped'}; ` +
    `decile recalibration tested, not shipped (A log error ${v.a.logerr.toFixed(3)} -> ${v.recal.a_recal.logerr.toFixed(3)}); calibration top decile predicted x${topDecile.pred.toFixed(2)} vs realized x${topDecile.realized.toFixed(2)}\n`,
);
process.stdout.write(
  `token radar: rank 1 is ${rankOne.name} (${rankOne.slug}) at $${rankOne.implied_value_usd.toLocaleString('en-US')} implied (value if launches $${rankOne.value_usd.toLocaleString('en-US')}, odds ${(rankOne.odds * 100).toFixed(1)}%); ` +
    `wrote board.json, data.js, dashboard/ (${dashFiles} files), screenshots/ (${shots} images) and dossier.json to ${out}\n`,
);
