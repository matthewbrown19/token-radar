import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildRadar, boardIssue, computeRadar, dataScript } from './model.ts';
import type { Snapshot } from './model.ts';

/** Refit, compare an independent OLS calculation and test the actual browser serialization. */
export function selftest(snapshot: Snapshot, first: ReturnType<typeof buildRadar>): void {
  assert.deepEqual(first, buildRadar(snapshot), 'deterministic rebuild');
  const {board, radar:r} = first;
  assert.equal(boardIssue(board, snapshot), null);
  assert.ok(board.length >= 198, 'v2 board coverage');
  assert.ok(Object.values(r.checks).every(Boolean), 'all engine checks');
  assert.equal(r.lanes.reduce((n, l) => n+l.count, 0), snapshot.protocols.length);
  assert.equal(new Set(r.protocols.map(p=>p.slug)).size, snapshot.protocols.length);
  assert.ok(snapshot.watchlist.every(s=>board.some(p=>p.slug===s)));
  for(const p of r.protocols) {
    assert.deepEqual(p.raw, snapshot.protocols.find(q=>q.slug===p.slug));
    assert.ok(p.value.low <= p.value.point && p.value.point <= p.value.high, 'range brackets fit');
    assert.ok(p.odds.probability>0 && p.odds.probability<1);
    assert.ok(p.odds.calibration_slope >= 0 && p.odds.calibration_slope <= 1, 'monotone calibration');
    const rawLogit = Math.log(p.odds.raw_probability / (1 - p.odds.raw_probability));
    const calibrated = 1 / (1 + Math.exp(-(p.odds.calibration_slope * rawLogit + p.odds.calibration_offset)));
    assert.equal(p.odds.probability, calibrated);
    const f=p.farm;
    assert.ok(Math.abs(f.gas+f.fees+f.opportunity+f.risk-f.total_cost)<1e-9);
    assert.ok(Math.abs((f.expected-f.total_cost)/f.hours-f.hourly)<1e-9);
    assert.ok(Math.abs(f.break_even_share*p.value.point*p.odds.probability-f.total_cost)<1e-9);
    if(f.verdict==='FARM') assert.ok(f.hourly>=15 && !f.restricted && p.lane==='ranked');
  }
  verifyMissingInputs(snapshot, r);
  verifyOls(snapshot, r.model);
  for (const { n, inside, below, above } of [r.model.interval_coverage.loo, r.model.interval_coverage.cross_fit, r.model.interval_coverage.walk]) {
    assert.equal(inside + below + above, n, 'interval coverage reconciles');
  }
  for (const report of [r.calibration.raw, r.calibration.adjusted, r.calibration.prevalence]) {
    assert.equal(report.bins.reduce((n, b) => n + b.n, 0), report.n, 'prediction bins cover all held-out peers');
    assert.equal(report.bins.reduce((n, b) => n + b.tokens, 0), report.tokens, 'token counts reconcile across bins');
  }
  const context={window:{}};
  vm.runInNewContext(dataScript(r),context,{timeout:10000});
  const browser=context.window as {RADAR:typeof r;rebuildRadar:typeof computeRadar};
  const rebuilt=browser.rebuildRadar(browser.RADAR.snapshot);
  assert.equal(JSON.stringify(rebuilt.board),JSON.stringify(board),'serialized browser engine matches Node board');
  assert.equal(JSON.stringify(rebuilt.radar.model),JSON.stringify(r.model),'serialized engine reruns held-out tests');
  assert.equal(JSON.stringify(rebuilt.radar.calibration), JSON.stringify(r.calibration), 'serialized engine reruns peer calibration');
  console.log(`SELFTEST PASS: ${board.length} ranked; ${snapshot.watchlist.length}/${snapshot.watchlist.length} watchlist; ${snapshot.protocols.length} accounted for.`);
  console.log(`LOO median error ×${r.model.loo.median_factor.toFixed(6)} (${r.model.loo.n} held-out fits), RMS log ${r.model.loo.rms_log.toFixed(6)}.`);
  console.log(`Walk-forward median error ×${r.model.walk.median_factor.toFixed(6)} (${r.model.walk_split.train} train / ${r.model.walk_split.test} test), RMS log ${r.model.walk.rms_log.toFixed(6)}.`);
  console.log('Terms kept:',r.model.selected.join(', '));
  for (const a of r.model.ablations) console.log(`WITHOUT ${a.term}: LOO ×${a.loo.median_factor.toFixed(6)}, walk ×${a.walk.median_factor.toFixed(6)}`);
  for (const t of r.model.trials) console.log(`${t.kept ? 'KEEP' : 'DROP'} ${t.term}: LOO ×${t.loo.median_factor.toFixed(6)}, walk ×${t.walk.median_factor.toFixed(6)}`);
  const cv = r.model.interval_coverage;
  console.log(`P10–P90 range coverage: ${cv.loo.inside}/${cv.loo.n} derivation, ${cv.cross_fit.inside}/${cv.cross_fit.n} cross-fit, ${cv.walk.inside}/${cv.walk.n} walk-forward.`);
  const c = r.calibration;
  console.log(`Peer calibration (${c.adjusted.n} held out): Brier ${c.raw.brier.toFixed(6)} raw → ${c.adjusted.brier.toFixed(6)} calibrated; ${c.prevalence.brier.toFixed(6)} prevalence baseline.`);
  console.log('Lanes:',r.lanes.map(l=>`${l.id}=${l.count}`).join(', '));
  console.log('Verdicts:', r.verdicts.map(v => `${v.verdict}=${v.count}`).join(', '));
}

function verifyMissingInputs(snapshot: Snapshot, original: ReturnType<typeof buildRadar>['radar']): void {
  const missingTvl = original.protocols.find(p => p.rank !== null && !p.watchlist)!;
  const missingMetadata = original.protocols.find(p => p.rank !== null && p.slug !== missingTvl.slug)!;
  const sample = structuredClone(snapshot);
  sample.protocols.find(p => p.slug === missingTvl.slug)!.tvl_usd = null;
  const raw = sample.protocols.find(p => p.slug === missingMetadata.slug)!;
  raw.change_7d = null;
  raw.listed_at = null;
  const { radar } = buildRadar(sample);
  const low = radar.protocols.find(p => p.slug === missingTvl.slug)!;
  assert.equal(low.lane, 'no_tvl');
  assert.equal(low.rank, null);
  assert.equal(low.value.confidence, 'low');
  assert.equal(low.value.tvl_used, radar.model.fallback_tvl);
  assert.equal(low.value.range_scale, radar.model.low_confidence_scale);
  assert.equal(low.farm.verdict, 'SKIP');
  const undated = radar.protocols.find(p => p.slug === missingMetadata.slug)!;
  assert.ok(undated.value.missing.change_7d && undated.value.missing.listed_at);
  assert.equal(undated.odds.cohort, null);
  assert.equal(undated.odds.monotone_rate, undated.odds.prior);
  assert.equal(undated.odds.age_discount, 1 / (1 + 365 / 730));
  if (!['age', 'change'].includes(radar.model.selected_trial ?? '')) {
    assert.deepEqual([undated.value.point, undated.value.low, undated.value.high],
      [missingMetadata.value.point, missingMetadata.value.low, missingMetadata.value.high], 'unused fields leave the valuation unchanged');
  }
}

function verifyOls(snapshot: Snapshot, model: ReturnType<typeof buildRadar>['radar']['model']): void {
  const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  const anchors = snapshot.protocols
    .filter(p => (p.mcap_usd ?? 0) > 0 && (p.tvl_usd ?? 0) > 0)
    .sort((a, b) => order(a.slug, b.slug));
  const dated = anchors.filter(p => p.listed_at && /^\d{4}-\d{2}-\d{2}$/.test(p.listed_at) &&
    Number.isFinite(Date.parse(p.listed_at)) && new Date(p.listed_at).toISOString().slice(0, 10) === p.listed_at)
    .sort((a, b) => order(a.listed_at!, b.listed_at!) || order(a.slug, b.slug));
  const cut = Math.floor(dated.length * .7);
  const mean = (values: number[]) => values.reduce((sum, x) => sum + x, 0) / values.length;
  const slope = (x: number[], y: number[]) => {
    const mx = mean(x), my = mean(y);
    const variance = x.reduce((sum, v) => sum + (v - mx) ** 2, 0);
    return variance < 1e-16 ? 0 : x.reduce((sum, v, i) => sum + (v - mx) * (y[i] - my), 0) / variance;
  };
  const xOf = (p: typeof anchors[number]) => Math.log(p.tvl_usd! / 1e8);
  const fit = (ps: typeof anchors, degree: number) => {
    const x = ps.map(xOf), y = ps.map(p => Math.log(p.mcap_usd!));
    if (degree === 0) return [mean(y)];
    const linear = slope(x, y), mx = mean(x), my = mean(y);
    if (degree === 1) return [my - linear * mx, linear];
    // Partial out the intercept and linear TVL from x² before estimating its coefficient.
    const squared = x.map(v => v ** 2), mz = mean(squared), projection = slope(x, squared);
    const curve = slope(squared.map((v, i) => v - mz - projection * (x[i] - mx)), y);
    const adjustedLinear = linear - curve * projection;
    return [my - adjustedLinear * mx - curve * mz, adjustedLinear, curve];
  };
  const error = (p: typeof anchors[number], b: number[]) => {
    const x = xOf(p);
    const estimate = b.reduce((sum, coefficient, power) => sum + coefficient * x ** power, 0);
    return Math.abs(Math.log(p.mcap_usd!) - estimate);
  };
  const median = (values: number[]) => {
    const sorted = values.toSorted((a, b) => a - b), middle = (sorted.length - 1) / 2;
    return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
  };
  const verifyScores = (degree: number, scores: typeof model.baseline, label: string) => {
    const loo = anchors.map((p, i) => error(p, fit(anchors.filter((_, j) => i !== j), degree)));
    const olderFit = fit(dated.slice(0, cut), degree);
    const walk = dated.slice(cut).map(p => error(p, olderFit));
    assert.ok(Math.abs(median(loo) - scores.loo.median_log) < 1e-9, `${label} independent LOO`);
    assert.ok(Math.abs(median(walk) - scores.walk.median_log) < 1e-9, `${label} independent walk-forward`);
  };
  verifyScores(1, model.baseline, 'linear baseline');
  verifyScores(2, model.quadratic, 'quadratic trial');
  if (!model.trials.some(t => t.kept)) {
    const degree = model.tvl_shape === 'quadratic' ? 2 : model.tvl_shape === 'linear' ? 1 : 0;
    fit(anchors, degree).forEach((b, i) =>
      assert.ok(Math.abs(b - model.coefficients[i]) < 1e-9, 'analytic OLS matches final QR fit'));
    verifyScores(degree, model, 'selected fit');
  }
}
