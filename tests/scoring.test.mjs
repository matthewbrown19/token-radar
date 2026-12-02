import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';
import { anchors, protocol, snapshot } from './fixtures.mjs';

function score(input) {
  const parsed = parseSnapshot(JSON.stringify(input));
  const result = buildRadar(parsed);
  // JSON silently converts NaN and infinities to null. Check the live result before serialization.
  const json = JSON.stringify(result, (key, value) => {
    if (typeof value === 'number') assert.ok(Number.isFinite(value), key);
    return value;
  });
  const context = { window: {} };
  vm.runInNewContext(dataScript(result.radar), context);
  const browser = context.window;
  assert.equal(JSON.stringify(browser.rebuildRadar(browser.RADAR.snapshot)), json);
  assert.equal(result.radar.lanes.reduce((sum, lane) => sum + lane.count, 0), input.protocols.length);
  return result;
}

function unavailable(metrics) {
  assert.deepEqual(metrics, { n: 0, median_log: null, median_factor: null, rms_log: null, p80_factor: null });
}

test('RADAR-001 empty snapshot returns an empty board and zero lane counts', () => {
  const { board, radar } = score(snapshot());
  assert.deepEqual(board, []);
  assert.ok(radar.lanes.every(lane => lane.count === 0));
  assert.equal(radar.model.anchors, 0);
  unavailable(radar.model.loo);
  unavailable(radar.model.walk);
  assert.equal(radar.calibration.adjusted.brier, null);
});

for (const count of [0, 1, 3, 11]) {
  test(`RADAR-001 accounts for every protocol with ${count} positive anchors`, () => {
    const input = snapshot([...anchors(count), protocol('small-cap'), protocol('larger', { tvl_usd: 25_000_000 }),
      protocol('bridge', { category: 'Bridge' }), protocol('unknown', { tvl_usd: null }),
      protocol('zero-cap', { mcap_usd: 0 })], ['small-cap']);
    const { board, radar } = score(input);
    const model = radar.model;
    assert.equal(model.anchors, count);
    assert.equal(radar.lanes.find(lane => lane.id === 'token').count, count + 1);
    assert.equal(radar.lanes.find(lane => lane.id === 'bridge').count, 1);
    assert.deepEqual(board.map(row => [row.rank, row.slug, row.implied_value_usd]),
      [[1, 'larger', 25_000_000], [2, 'small-cap', 20_000_000]]);
    assert.ok(radar.checks.watchlist && radar.checks.coverage);
    assert.match(model.note, /12.*anchor/i);
    assert.deepEqual(model.coefficients, []);
    assert.deepEqual(model.trials, []);
    unavailable(model.loo);
    unavailable(model.walk);
    assert.equal(model.residualLow, null);
    assert.equal(model.residualHigh, null);
    for (const row of board) {
      assert.equal(row.implied_low_usd, null);
      assert.equal(row.implied_high_usd, null);
      assert.equal(row.farm.expected, null);
      assert.equal(row.farm.hourly, null);
      assert.equal(row.farm.verdict, 'SKIP');
    }
    assert.equal(radar.protocols.find(p => p.slug === 'unknown').value.point, null);
  });
}

for (const dated of [0, 11]) {
  test(`RADAR-002 preserves a fit and LOO with ${dated} dated anchors out of 24`, () => {
    const { board, radar: { model } } = score(snapshot([...anchors(24, dated), protocol('candidate')], ['candidate']));
    assert.deepEqual(board.map(row => [row.slug, row.implied_value_usd]), [['candidate', 40_000_000]]);
    assert.equal(model.loo.n, 24);
    assert.ok(Math.abs(model.loo.median_factor - 1) < 1e-10);
    unavailable(model.walk);
    assert.deepEqual(model.walk_split, { train: 0, test: 0, unknown_dates: 24 - dated, last_train: null, first_test: null });
    assert.equal(model.interval_coverage.walk.n, 0);
    assert.equal(model.interval_coverage.cross_fit.n, 24);
    assert.match(model.note, /walk-forward/i);
    assert.deepEqual(model.trials, []);
    assert.deepEqual(model.ablations, []);
  });
}

test('RADAR-002 runs paired validation at the minimum eligible 8/4 split', () => {
  const { radar: { model } } = score(snapshot(anchors(12)));
  assert.equal(model.loo.n, 12);
  assert.equal(model.walk.n, 4);
  assert.equal(model.walk_split.train, 8);
  assert.equal(model.walk_split.first_test, '2026-01-09');
  assert.ok(model.trials.length > 0);
});

test('RADAR-003 rejects non-string chain elements at parse time and accepts string arrays', () => {
  const parse = chains => parseSnapshot(JSON.stringify(snapshot([protocol('candidate', { chains })])));
  for (const chains of [[123, null], ['Base', null], [{}], [[]], [false]]) {
    assert.throws(() => parse(chains), /invalid|chain/i);
  }
  for (const chains of [[], ['Base'], ['Base', 'Ethereum']]) {
    assert.deepEqual(parse(chains).protocols[0].chains, chains);
  }
});
