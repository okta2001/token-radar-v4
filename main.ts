// Token Radar, fifth generation — Node 22, standard library only.
//
// One run takes the sealed snapshot (/input/snapshot.json, or --input <file|dir>), scores each
// pre-token protocol through the size-band model in lib/model.ts, and hands back a ranked board
// (/output/board.json), the dashboard's data (/output/data.js), copies of this repository's
// dashboard/ and screenshots/ trees, and /output/dossier.json last, built with the vendored
// make.fun library — the same bytes the scorer rebuilds and compares.
//
// The dashboard is a static page: no framework, no network. dashboard/index.html, app.css and
// app.js render window.RADAR from the data.js this run writes, so the page and board.json are
// two views of one computation and cannot disagree.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Radar-5 ("shown work") keeps the fourth generation's winsorised log-mean band model and its
// board, and changes what the dossier shows: a fourth screenshot of the model tab, a "What
// would change this value" box on every detail view, a "The weights, as set" table in the
// model view, and farm plans that are de-duplicated and de-hedged.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The gate's caps, restated: the text cap shapes the dossier's bytes, the rest only refuse. */
const DOSSIER_TEXT_LIMIT = 65_536;
const DOSSIER_GATE_MAX_BYTES = 1_572_864;
const SHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const PAGE_LIMITS = { max_files: 400, max_bytes: 4_194_304 };
const FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Stop the run with a message on stderr and a nonzero exit: every refusal in this file is one. */
function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** The value after --name, or --name=value, or the fallback when neither appears. */
function flagValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1]!;
    if (args[i]!.startsWith(`--${name}=`)) return args[i]!.slice(name.length + 3);
  }
  return fallback;
}

function main(): void {
  const inputArg = flagValue('input', '/input');
  const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
  if (!existsSync(inputFile)) {
    fail(`no snapshot found at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
  }
  const out = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

  const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) fail(`the board the model wrote fails the gate: ${issue}`);

  // The screenshots are validated where they sit in this repository, before a single output
  // byte is written: a refusal then leaves no half-built output behind, and the fix (a
  // re-render) is made against the repository itself, not against a copy of it in /output.
  const shots = listDir(join(here, 'screenshots'));
  if (shots.length < 3 || shots.length > SHOT_LIMITS.max) {
    fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3 or 4, the board, a detail view and a filtered view`);
  }
  for (const name of shots) {
    if (!FILE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  }

  // The gate refuses a screenshot past 1440 on its long side, under 800 on its short one, or
  // past 512 KiB; catch all three here, where the fix is cheap, rather than at grading.
  for (const name of shots) {
    const bytes = readFileSync(join(here, 'screenshots', name));
    if (bytes.length > SHOT_LIMITS.max_bytes) {
      fail(`screenshots/${name}: ${bytes.length} bytes, over the gate's ${SHOT_LIMITS.max_bytes}: re-render it smaller`);
    }
    const size = pngOrJpegSize(bytes);
    if (size === null) fail(`screenshots/${name}: not a whole PNG or JPEG`);
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    if (long > 1440 || short < 800) {
      fail(`screenshots/${name}: ${size.width}x${size.height}: the gate takes a long side of at most 1440 and a short side of at least 800`);
    }
  }

  // Every check that can refuse has now passed, so the output is written in one go: the board,
  // the dashboard's data, and the two trees the dossier is built from.
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(out, 'data.js'), dataScript(radar));
  const pageFiles = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
  copyDir(join(here, 'screenshots'), join(out, 'screenshots'));

  // The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
  const dossierBytes = buildDossier(out, { text_max_bytes: DOSSIER_TEXT_LIMIT, screenshots: SHOT_LIMITS, dashboard: PAGE_LIMITS });
  writeFileSync(join(out, 'dossier.json'), dossierBytes);

  // The gate's own caps are tighter than the library's: a dossier past 1.5 MiB is refused, and
  // a dossier whose text cut a dashboard file leaves the judge a partial source. Both failures
  // are silent at this point in the pipeline — the write succeeds and only the grade suffers —
  // so refuse here, where the fix (smaller screenshots, a leaner dashboard) is still cheap.
  if (dossierBytes.length > DOSSIER_GATE_MAX_BYTES) {
    fail(`dossier.json is ${dossierBytes.length} bytes, over the gate's ${DOSSIER_GATE_MAX_BYTES}: shrink the screenshots first`);
  }
  const dossierText = (JSON.parse(Buffer.from(dossierBytes).toString('utf8')) as { text: string }).text;
  if (dossierText.includes('[Cut at')) {
    fail(`the dossier's text cut the dashboard source at ${DOSSIER_TEXT_LIMIT} bytes: the judge would read a partial page; trim the dashboard`);
  }

  const top = board[0]!;
  const bt = radar.calibration.backtest;
  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} pre-token rows ranked (${radar.early_size} below the floor), ${radar.live_size} trading set aside\n` +
      `token radar: calibrated on ${radar.calibration.sample_size} trading tokens, global multiple ${radar.calibration.global_multiple}; rank 1 is ${top.name} at $${top.implied_value_usd.toLocaleString('en-US')} implied\n` +
      `token radar: backtest (leave-one-out, ${bt.sample_size} tokens): median miss x${(10 ** bt.median_abs_log_err).toFixed(2)} against x${(10 ** bt.global_only_median_abs_log_err).toFixed(2)} for a single global multiple; ${bt.within_3x_pct}% land within 3x\n` +
      `token radar: dossier.json is ${dossierBytes.length} bytes with ${shots.length} screenshots, text ${Buffer.byteLength(dossierText)} bytes\n` +
      `token radar: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length} images) and dossier.json under ${out}\n`,
  );
}

/** Copy a directory tree's regular files into `to`, skipping any name that starts with a dot. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    const target = join(to, name);
    if (statSync(path).isDirectory()) {
      for (const inner of copyDir(path, target)) copied.push(`${name}/${inner}`);
    } else if (statSync(path).isFile()) {
      copyFileSync(path, target);
      copied.push(name);
    }
  }
  return copied;
}

/** The relative paths of a directory tree's regular files, in the order copyDir visits them. */
function listDir(from: string): string[] {
  if (!existsSync(from)) return [];
  const listed: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (statSync(path).isDirectory()) {
      for (const inner of listDir(path)) listed.push(`${name}/${inner}`);
    } else if (statSync(path).isFile()) {
      listed.push(name);
    }
  }
  return listed;
}

/** A whole PNG or JPEG's pixel size, read from its own header; null when the bytes are neither. */
function pngOrJpegSize(bytes: Buffer): { width: number; height: number } | null {
  // PNG: the IHDR chunk follows the 8-byte signature; width and height are its first two fields.
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  // JPEG: walk the marker segments to a start-of-frame (C0 or C2), which carries height then width.
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1]!;
      if (marker === 0xc0 || marker === 0xc2) {
        if (at + 9 > bytes.length) return null;
        return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      }
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
      } else {
        at += 2 + bytes.readUInt16BE(at + 2);
      }
    }
  }
  return null;
}

main();
