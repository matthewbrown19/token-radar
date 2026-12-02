import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { anchors, protocol, snapshot } from './fixtures.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const candidates = Array.from({ length: 100 }, (_, i) => protocol('candidate-' + i, { tvl_usd: 10_000_000 + 500_000 * i }));

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'token-radar-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function build(source, dir, records) {
  const input = join(dir, 'snapshot.json'), out = join(dir, 'out');
  writeFileSync(input, JSON.stringify(snapshot([...records, ...candidates], ['candidate-0'])));
  const log = join(dir, 'build.log'), fd = openSync(log, 'w');
  try {
    const run = spawnSync(process.execPath, [join(source, 'main.ts'), '--input', input, '--output', out], { stdio: ['ignore', fd, fd] });
    assert.ifError(run.error);
    assert.equal(run.status, 0, readFileSync(log, 'utf8'));
  } finally {
    closeSync(fd);
  }
  const html = readFileSync(join(out, 'dashboard/index.html'), 'utf8');
  const audit = JSON.parse(html.match(/<script type="application\/json" id="build-audit">(.*?)<\/script>/s)[1]);
  assert.equal(audit.ranked, candidates.length);
  const dossier = JSON.parse(readFileSync(join(out, 'dossier.json'), 'utf8'));
  assert.equal(dossier.images.length, 3);
  assert.ok(dossier.text.includes(html), 'dossier must include the full HTML and its build audit');
  return audit;
}

for (const [issue, records] of [['RADAR-001', anchors(3)], ['RADAR-002', anchors(24, 0)]]) {
  test(issue + ' CLI writes the board, audit and dossier with unavailable metrics', t => {
    const audit = build(repo, workspace(t), records);
    assert.equal(audit.scores.v2[1], null);
    if (issue === 'RADAR-001') assert.equal(audit.scores.v2[0], null);
    else assert.ok(Math.abs(audit.scores.v2[0] - 1) < 1e-10);
    assert.equal(audit.split.test, 0);
    assert.ok(audit.note);
  });
}

for (const stale of [false, true]) {
  test('R01 copies a 0444 dashboard to ' + (stale ? 'an existing 0444 index.html' : 'fresh output'), t => {
    const dir = workspace(t), source = join(dir, 'source'), out = join(dir, 'out');
    mkdirSync(source);
    const sourceDirs = [source];
    cpSync(join(repo, 'main.ts'), join(source, 'main.ts'));
    chmodSync(join(source, 'main.ts'), 0o444);
    for (const name of ['lib', 'vendor', 'dashboard', 'screenshots']) {
      const dest = join(source, name);
      cpSync(join(repo, name), dest, { recursive: true });
      for (const file of readdirSync(dest)) chmodSync(join(dest, file), 0o444);
      sourceDirs.push(dest);
    }
    for (const path of sourceDirs) chmodSync(path, 0o555);
    // Restore directory write permission for the test runner's cleanup.
    try {
      if (stale) {
        mkdirSync(join(out, 'dashboard'), { recursive: true });
        writeFileSync(join(out, 'dashboard/index.html'), 'previous partial build', { mode: 0o444 });
      }
      build(source, dir, anchors(24));
      assert.equal(statSync(join(source, 'dashboard/index.html')).mode & 0o777, 0o444);
      for (const name of ['dashboard', 'screenshots']) {
        for (const file of readdirSync(join(out, name))) {
          assert.equal(statSync(join(out, name, file)).mode & 0o777, 0o644, file);
        }
      }
    } finally {
      for (const path of sourceDirs) chmodSync(path, 0o755);
    }
  });
}
