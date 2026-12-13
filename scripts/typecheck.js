#!/usr/bin/env node
/**
 * Type-checks the app (jsconfig.json) against a per-file baseline of existing
 * errors. Fails only when a file has more errors than its baseline, so old
 * errors don't block work but new ones can't get in.
 *
 *   npm run typecheck              check
 *   npm run typecheck -- --update  lock in a lower count after fixing errors
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const baselineFile = path.join(root, 'scripts/typecheck-baseline.json');
const update = process.argv.includes('--update');

const tsc = spawnSync('npx', ['tsc', '-p', 'jsconfig.json', '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
if (tsc.error) throw tsc.error;

const ERROR_LINE = /^(.+?)\(\d+,\d+\): error TS\d+/;
const counts = {};
const linesByFile = {};
for (const line of tsc.stdout.split('\n')) {
  const m = line.match(ERROR_LINE);
  if (!m) continue;
  const file = path.relative(root, path.resolve(root, m[1]));
  counts[file] = (counts[file] || 0) + 1;
  (linesByFile[file] ||= []).push(line);
}
// tsc errors that aren't about a file (bad config, missing types) mean nothing was checked
if (!Object.keys(counts).length && tsc.status !== 0) {
  console.error(tsc.stdout || tsc.stderr);
  process.exit(1);
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));

if (update) {
  fs.writeFileSync(baselineFile, JSON.stringify(sorted, null, 2) + '\n');
  console.info(`Baseline updated: ${total} errors in ${Object.keys(sorted).length} files.`);
  process.exit(0);
}

const baseline = fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, 'utf8')) : {};
const worse = Object.keys(counts).filter(f => counts[f] > (baseline[f] || 0));
const better = Object.keys(baseline).filter(f => (counts[f] || 0) < baseline[f]);

if (worse.length) {
  for (const f of worse) {
    console.error(`\n${f}: ${counts[f]} errors (baseline ${baseline[f] || 0})`);
    for (const line of linesByFile[f]) console.error(`  ${line}`);
  }
  console.error(`\nType-check failed: new errors in ${worse.length} file(s). Fix them, or type them with JSDoc.`);
  process.exit(1);
}

const baselineTotal = Object.values(baseline).reduce((a, b) => a + b, 0);
console.info(`Type-check passed: ${total} known errors (baseline ${baselineTotal}).`);
if (better.length) {
  console.info(`${baselineTotal - total} fewer than the baseline. Lock it in: npm run typecheck -- --update`);
}
