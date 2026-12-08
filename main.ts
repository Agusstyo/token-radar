// Token Radar V7 entrypoint (Node 22, standard library only, TypeScript run directly).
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
// deterministic: no clocks, no unseeded randomness, sorted output everywhere. V7 is a
// polish-only refinement of V6: the model, board data and farm plans are byte-identical;
// only the dashboard presentation and screenshots changed.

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
const topDecile = radar.validation.calibration[radar.validation.calibration.length - 1]!;
const recal = radar.validation.recal;
const topFactor = radar.recalibration.factors[radar.recalibration.factors.length - 1]!;
const recalLine = recal.shipped
  ? `decile recalibration shipped (top-decile x${topFactor.toFixed(2)}; held-out log error ${radar.validation.a.logerr.toFixed(3)} -> ${recal.a_recal.logerr.toFixed(3)}, NDCG@10 ${radar.validation.a.ndcg.toFixed(3)} -> ${recal.a_recal.ndcg.toFixed(3)})`
  : `decile recalibration tested, not shipped (held-out log error ${radar.validation.a.logerr.toFixed(3)} -> ${recal.a_recal.logerr.toFixed(3)}, NDCG@10 ${radar.validation.a.ndcg.toFixed(3)} -> ${recal.a_recal.ndcg.toFixed(3)})`;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols scanned, ${board.length} pre-token rows ranked, watchlist covered ${covered}/${snapshot.watchlist.length}; ` +
    `200 bootstrap refits, rank-range coverage ${radar.validation.coverage_pct.toFixed(1)}%, 2.5xTVL cap ${radar.cap_shipped ? 'shipped' : 'not shipped'}; ` +
    `${recalLine}; calibration top decile predicted x${topDecile.pred.toFixed(2)} vs realized x${topDecile.realized.toFixed(2)}\n`,
);
process.stdout.write(
  `token radar: rank 1 is ${rankOne.name} (${rankOne.slug}) at $${rankOne.implied_value_usd.toLocaleString('en-US')} implied; ` +
    `wrote board.json, data.js, dashboard/ (${dashFiles} files), screenshots/ (${shots} images) and dossier.json to ${out}\n`,
);
