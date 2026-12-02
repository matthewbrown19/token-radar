// A working token-radar-01 entry (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// pre-token protocol with the model in lib/model.ts, writes the ranked board to /output/board.json, and
// copies this repository's dashboard/ and screenshots/ to /output. Last, it writes /output/dossier.json,
// the summary the judge reads, with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html, dashboard/app.css
// and dashboard/app.js read /output/data.js, which this program writes from the same board. A starting
// point, not a winner: it covers the watchlist, states the model and gives every protocol a farm plan.
// Change the model, the page or the plan; keep the gate's shape.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { selftest } from './lib/verify.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const result = buildRadar(snapshot);
const { board, radar } = result;
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

if (process.argv.includes('--selftest')) selftest(snapshot, result);

mkdirSync(out, { recursive: true, mode: 0o755 });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true, mode: 0o755 });
  chmodSync(to, 0o755); // mkdir's mode is masked by the umask; the grader wants 0755 exactly
  const copied: string[] = [];
  // The dossier scans dashboard/ and screenshots/. Keep unfinished copies outside both.
  const staging = mkdtempSync(join(out, '.copy-'));
  try {
    for (const name of readdirSync(from)) {
      if (name.startsWith('.')) continue;
      const path = join(from, name);
      if (!statSync(path).isFile()) continue;
      // Publish a writable copy even if a previous build left the destination at 0444.
      const staged = join(staging, name);
      copyFileSync(path, staged);
      chmodSync(staged, 0o644);
      renameSync(staged, join(to, name));
      copied.push(name);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
// Include a compact build audit in the dossier's HTML source; the interactive page uses data.js.
const model = radar.model;
const calibration = radar.calibration;
const round = (n: number | null) => n === null ? null : Number(n.toFixed(6));
const medians = (s: typeof model.baseline) => [round(s.loo.median_factor), round(s.walk.median_factor)];
const audit = { snapshot: snapshot.as_of, scanned: snapshot.protocols.length, ranked: board.length,
  watchlist: `${snapshot.watchlist.length}/${snapshot.watchlist.length}`, lanes: Object.fromEntries(radar.lanes.map(l => [l.id, l.count])),
  fit: model.method, ...(model.note && { note: model.note }), anchors: model.anchors, kept: model.selected, coefficients: model.coefficients.map(round),
  scores: { columns: ['LOO median factor', 'walk median factor'], v1: medians(model.baseline), v2: medians(model),
    rms_log: [round(model.loo.rms_log), round(model.walk.rms_log)], p80_factor: [round(model.loo.p80_factor), round(model.walk.p80_factor)] },
  split: model.walk_split,
  without_term: Object.fromEntries(model.ablations.map(a => [a.term, medians(a)])),
  trials: model.trials.map(t => [t.term, t.kept ? 'KEEP' : 'DROP', ...medians(t)]),
  interval: { log_low: round(model.residualLow), log_high: round(model.residualHigh), coverage: model.interval_coverage },
  calibration: { folds: calibration.folds, peers: calibration.adjusted.n, token_recorded: calibration.adjusted.tokens,
    summary_columns: ['Brier', 'ECE'],
    raw: [round(calibration.raw.brier), round(calibration.raw.ece)],
    adjusted: [round(calibration.adjusted.brier), round(calibration.adjusted.ece)],
    prevalence: [round(calibration.prevalence.brier), round(calibration.prevalence.ece)],
    bins_columns: ['lower', 'upper', 'n', 'predicted', 'observed'],
    bins: calibration.adjusted.bins.map(b => [b.low, b.high, b.n, b.predicted === null ? null : round(b.predicted), b.observed === null ? null : round(b.observed)]) },
  verdicts: radar.verdicts, checks: radar.checks };
const page = join(out, 'dashboard', 'index.html');
writeFileSync(page, readFileSync(page, 'utf8').replace('<!-- BUILD_AUDIT -->',
  '<script type="application/json" id="build-audit">' + JSON.stringify(audit).replace(/</g, '\\u003c') + '</script>'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));
// The grader reads /output as another user: pin every fresh write to world-readable.
chmodSync(join(out, 'board.json'), 0o644);
chmodSync(join(out, 'data.js'), 0o644);
chmodSync(join(out, 'dossier.json'), 0o644);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} beyond watchlist, ${radar.live_size} token-recorded set aside)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
