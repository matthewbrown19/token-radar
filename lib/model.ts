/** Pure deterministic engine. Its exact function body is shipped in data.js and rerun by the page. */
export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number | null;
  change_7d: number | null; mcap_usd: number | null; listed_at: string | null;
  gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: SnapshotProtocol[]; watchlist: string[] }

export function computeRadar(snapshot: Snapshot) {
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const researchFloor = 5e6, lowConfidenceScale = 1.5, folds = 5;
  const day = (date) => {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
    const time = Date.parse(date + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
  };
  const snapshotDay = day(snapshot.as_of), ages = new Map();
  const age = (p) => {
    const date = p.listed_at;
    if (!ages.has(date)) {
      const listed = day(date);
      ages.set(date, Number.isFinite(listed) ? Math.max(0, Math.floor((snapshotDay - listed) / 86400000)) : null);
    }
    return ages.get(date);
  };
  const hasToken = (p) => p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
  const structuralLane = (p) => {
    if (p.category === 'CEX') return 'exchange';
    if (['Bridge', 'Canonical Bridge'].includes(p.category)) return 'bridge';
    if (['Liquid Staking', 'Liquid Restaking', 'Restaked BTC'].includes(p.category)) return 'staking';
    if (/\b(wrapped|staked|staking)\b/i.test(p.name) || /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i.test(p.name)) return 'derivative';
    if (/\s(?:v\d+(?:\.\d+)?|\d+\.\d+)$/i.test(p.name)) return 'versioned';
    return null;
  };
  const hasTvl = (p) => p.tvl_usd > 0;
  const laneFor = (p) => hasToken(p) ? 'token' : structuralLane(p) ||
    (!hasTvl(p) ? 'no_tvl' : p.tvl_usd < researchFloor ? 'small' : 'ranked');
  const laneInfo = [
    ['ranked', 'Pre-token radar', 'No token recorded; independent category/name screen; TVL at least $5M.'],
    ['token', 'Token recorded', 'A market cap, CoinGecko ID or symbol is present. No new-token valuation claim.'],
    ['exchange', 'Exchanges', 'Centralized exchange balances are not independent DeFi launch candidates.'],
    ['bridge', 'Bridges', 'Bridge or Canonical Bridge category; balances can represent existing tokens.'],
    ['staking', 'Staking derivatives', 'Liquid Staking, Liquid Restaking or Restaked BTC category.'],
    ['derivative', 'Named derivatives', 'Whole-word wrapped/staked/staking, or an exchange-prefixed product.'],
    ['versioned', 'Versioned products', 'Name ends in Vn, vn or n.n: a product version, not a distinct launch.'],
    ['small', 'Below $5M floor', 'Under the fixed $5M research floor; retained in the full universe.'],
    ['no_tvl', 'TVL unavailable', 'No positive TVL; cannot establish the research floor or rank the protocol.'],
  ];
  const family = (p) => {
    const c = p.category || '';
    if (/Lending|CDP|Collateral/.test(c)) return 'Credit';
    if (/Dexs|Derivatives|Options|Prediction|OTC/.test(c)) return 'Trading';
    if (/RWA/.test(c)) return 'RWA';
    if (/Curator|Allocator|Manager/.test(c)) return 'Allocation';
    if (/Yield|Farm|Basis|CeDeFi/.test(c)) return 'Yield';
    return 'Other';
  };
  const mean = (values) => values.reduce((sum, x) => sum + x, 0) / values.length;
  const quantile = (values, q) => {
    const sorted = values.slice().sort((a, b) => a - b);
    const at = (sorted.length - 1) * q, i = Math.floor(at);
    return sorted[i] + (sorted[Math.ceil(at)] - sorted[i]) * (at - i);
  };
  const dot = (a, b) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  };
  const score = (errors) => {
    if (!errors.length) return { n: 0, median_log: null, median_factor: null, rms_log: null, p80_factor: null };
    const absolute = errors.map(Math.abs);
    const median_log = quantile(absolute, .5);
    return { n: errors.length, median_log, median_factor: Math.exp(median_log),
      rms_log: Math.sqrt(dot(errors, errors) / errors.length), p80_factor: Math.exp(quantile(absolute, .8)) };
  };
  const logTvl = (tvl) => Math.log(tvl / 1e8);
  const anchors = snapshot.protocols.filter(p => p.mcap_usd > 0 && hasTvl(p)).sort((a, b) => order(a.slug, b.slug));
  const hasFit = anchors.length >= 12;
  const dated = anchors.filter(p => age(p) !== null).sort((a, b) => day(a.listed_at) - day(b.listed_at) || order(a.slug, b.slug));
  const cut = Math.floor(dated.length * .7);
  const hasWalk = hasFit && cut >= 8 && dated.length - cut >= 3;
  const train = hasWalk ? dated.slice(0, cut) : [], test = hasWalk ? dated.slice(cut) : [];
  const note = !hasFit ? 'Fitting requires 12 anchors with positive TVL and market cap. The board uses reported TVL as an unfitted ranking reference. Valuation intervals and farm returns are unavailable.'
    : !hasWalk ? 'Walk-forward validation requires at least 8 older and 3 newer dated anchors. The board uses the fixed log-TVL baseline with leave-one-out validation.'
    : null;

  // Reorthogonalized modified Gram–Schmidt. Weighted rows implement IRLS; optional
  // diagonal penalty rows shrink category coefficients toward the overall fit.
  const leastSquares = (X, y, penalties, weights) => {
    const k = X[0].length, n = X.length;
    const R = Array.from({ length: k }, () => Array(k).fill(0)), Q = [], z = [];
    const roots = weights?.map(Math.sqrt);
    const Y = roots ? y.map((v, i) => v * roots[i]) : y;
    for (let j = 0; j < k; j++) {
      const v = X.map((x, i) => x[j] * (roots?.[i] ?? 1));
      for (const [col, penalty] of penalties) v.push(col === j ? Math.sqrt(penalty) : 0);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < j; i++) {
          const r = dot(v, Q[i]);
          R[i][j] += r;
          for (let row = 0; row < v.length; row++) v[row] -= r * Q[i][row];
        }
      }
      const norm = Math.sqrt(dot(v, v));
      R[j][j] = norm > 1e-9 ? norm : 0;
      Q[j] = v.map(a => R[j][j] ? a / norm : 0);
      z[j] = dot(Y, Q[j]);
    }
    const coefficients = Array(k).fill(0);
    for (let i = k - 1; i >= 0; i--) {
      if (R[i][i]) coefficients[i] = (z[i] - dot(R[i], coefficients)) / R[i][i];
    }
    const leverage = () => Array.from({ length: n }, (_, i) => Q.reduce((sum, q) => sum + q[i] ** 2, 0));
    return { coefficients, leverage };
  };
  const fit = (records, shape, option) => {
    const tvls = records.map(p => p.tvl_usd);
    const fallbackTvl = quantile(tvls, .5);
    const families = ['Credit', 'Trading', 'RWA', 'Allocation', 'Yield'];
    const trainingX = tvls.map(logTvl);
    const xLow = option === 'tvl_clip' ? quantile(trainingX, .05) : -Infinity;
    const xHigh = option === 'tvl_clip' ? quantile(trainingX, .95) : Infinity;
    const inputs = [], penalties = [];
    const add = (name, description, get, penalty = 0) => {
      if (penalty) penalties.push([inputs.length, penalty]);
      inputs.push({ name, description, get });
    };
    add('Intercept', 'Constant', () => 1);
    if (shape === 'linear' || shape === 'quadratic') add('Log TVL', 'x = ln(TVL / $100M)', (_, x) => x);
    if (shape === 'quadratic' || shape === 'square_only') add('Squared log TVL', 'x²', (_, x) => x ** 2);
    switch (option) {
      case 'cubic': add('Cubed log TVL', 'x³', (_, x) => x ** 3); break;
      case 'hinge': add('TVL hinge', 'max(0, x)', (_, x) => Math.max(0, x)); break;
      case 'family':
      case 'nested_ridge':
        for (const f of (option === 'family' ? families : [...families, 'Other'])) {
          add(f, 'Category family indicator', p => Number(family(p) === f), option === 'nested_ridge' ? 8 : 0);
        }
        break;
      case 'change':
        add('Clipped 7d change', 'asinh(clamp(change, −30, 30) / 15)', p => Math.asinh(clamp(p.change_7d ?? 0, -30, 30) / 15)); break;
      case 'age':
        add('Log listed age', 'ln(1 + days / 365)', p => Math.log1p((age(p) ?? 365) / 365)); break;
      case 'chains':
        add('Log chain count', 'ln(max(1, chains))', p => Math.log(Math.max(1, p.chains.length))); break;
      case 'multichain':
        add('Multichain', '1 if more than one chain, else 0', p => Number(p.chains.length > 1)); break;
    }
    if (option === 'category_ridge' || option === 'nested_ridge') {
      const categories = [...new Set(records.map(p => p.category))].sort((a, b) => order(a ?? '', b ?? ''));
      for (const category of categories) add(category ?? 'Uncategorized', 'Exact-category indicator', p => Number(p.category === category), 8);
    }
    const features = (p) => {
      const x = clamp(logTvl(hasTvl(p) ? p.tvl_usd : fallbackTvl), xLow, xHigh);
      return inputs.map(({ get }) => get(p, x));
    };
    let y = records.map(p => Math.log(p.mcap_usd));
    if (option === 'ratio_clip') {
      const ratios = y.map((target, i) => target - trainingX[i]);
      const lo = quantile(ratios, .05), hi = quantile(ratios, .95);
      y = ratios.map((ratio, i) => trainingX[i] + clamp(ratio, lo, hi));
    }
    const X = records.map(features);
    let weights;
    if (option === 'leverage') {
      const center = mean(trainingX);
      const sd = Math.sqrt(mean(trainingX.map(x => (x - center) ** 2)));
      weights = trainingX.map(x => x === center ? 1 : Math.min(1, (2 * sd / (x - center)) ** 2));
    }
    let regression = leastSquares(X, y, penalties, weights);
    if (option === 'huber') {
      for (let i = 0; i < 16; i++) {
        const previous = regression.coefficients;
        const residualWeights = X.map((row, j) => Math.min(1, 2 / Math.abs(y[j] - dot(row, previous))));
        regression = leastSquares(X, y, penalties, residualWeights);
        if (regression.coefficients.every((b, j) => Math.abs(b - previous[j]) < 1e-8)) break;
      }
    }
    return { ...regression, fallbackTvl, inputs, features, predict: p => dot(features(p), regression.coefficients) };
  };
  const errorFor = (p, fitted) => Math.log(p.mcap_usd) - fitted.predict(p);
  const looErrors = (records, shape, option) => records.map((p, i) =>
    errorFor(p, fit(records.filter((_, j) => i !== j), shape, option)));
  const evaluated = new Map();
  const evaluate = (shape, option = '') => {
    const key = shape + '/' + option;
    if (evaluated.has(key)) return evaluated.get(key);
    const residuals = hasFit ? looErrors(anchors, shape, option) : [];
    const olderFit = hasWalk ? fit(train, shape, option) : null;
    const walkResiduals = test.map(p => errorFor(p, olderFit));
    const result = { loo: score(residuals), walk: score(walkResiduals), residuals, walkResiduals };
    evaluated.set(key, result);
    return result;
  };
  const improves = (a, b) => a.loo.median_log < b.loo.median_log - 1e-10 &&
    a.walk.median_log < b.walk.median_log - 1e-10;
  const intercept = evaluate('intercept');
  const baseline = evaluate('linear');
  const quadratic = evaluate('quadratic');
  const squareOnly = evaluate('square_only');
  const shape = !hasFit ? null : !hasWalk ? 'linear' : improves(quadratic, baseline) && improves(quadratic, squareOnly) && improves(quadratic, intercept)
    ? 'quadratic' : improves(baseline, intercept) ? 'linear' : 'intercept';
  const shapeScore = evaluate(shape);
  const metrics = ({ loo, walk }) => ({ loo, walk });
  const shapeAblations = (option) => {
    if (!hasWalk || shape === 'intercept') return [];
    const withoutLinear = evaluate(shape === 'quadratic' ? 'square_only' : 'intercept', option);
    return [
      { term: 'Log TVL', ...metrics(withoutLinear) },
      ...(shape === 'quadratic' ? [{ term: 'Squared log TVL', ...metrics(evaluate('linear', option)) }] : []),
    ];
  };
  const challenges = [
    ['huber', 'Huber IRLS (δ = 2)'], ['leverage', 'TVL leverage weights'],
    ['tvl_clip', 'TVL winsorization (P05–P95)'], ['ratio_clip', 'Cap / TVL winsorization (P05–P95)'],
    ['hinge', 'TVL hinge at $100M'], ['cubic', 'Cubed log TVL'],
    ['family', 'Category family'], ['category_ridge', 'Exact-category ridge (λ = 8)'],
    ['nested_ridge', 'Family + exact-category ridge (λ = 8 each)'],
    ['change', 'Clipped 7d change'], ['age', 'Log listed age'],
    ['chains', 'Log chain count'], ['multichain', 'Multichain indicator'],
  ];
  let current = shapeScore, option = '';
  const trials = (hasWalk ? challenges : []).filter(([key]) => key !== 'cubic' || shape === 'quadratic').map(([key, term]) => {
    const proposal = evaluate(shape, key);
    if (improves(proposal, current) && shapeAblations(key).every(a => improves(proposal, a))) {
      current = proposal;
      option = key;
    }
    return { key, term, ...metrics(proposal), with_linear: key === 'cubic' ? null : metrics(evaluate('linear', key)) };
  });
  const chosenTrial = trials.find(t => t.key === option);
  const ablations = shapeAblations(option);
  if (chosenTrial) ablations.push({ term: chosenTrial.term, ...metrics(shapeScore) });
  const finalFit = hasFit ? fit(anchors, shape, option) : null;
  const coefficients = finalFit?.coefficients ?? [], inputs = finalFit?.inputs ?? [], labels = inputs.map(i => i.name);
  const interval = (errors) => ({ low: Math.min(0, quantile(errors, .1)), high: Math.max(0, quantile(errors, .9)) });
  const tvlSpan = (records) => [Math.min(...records.map(p => p.tvl_usd)), Math.max(...records.map(p => p.tvl_usd))];
  const outsideSpan = (p, span) => hasTvl(p) && (p.tvl_usd < span[0] || p.tvl_usd > span[1]);
  const usesChange = option === 'change', usesAge = option === 'age';
  const rangeScale = (p, span) => !hasTvl(p) || outsideSpan(p, span) ||
    (usesChange && p.change_7d === null) || (usesAge && age(p) === null) ? lowConfidenceScale : 1;
  const intervalPosition = (error, band, scale = 1) => error < band.low * scale ? -1 : error > band.high * scale ? 1 : 0;
  const coverage = (positions) => {
    const below = positions.filter(x => x < 0).length, above = positions.filter(x => x > 0).length;
    return { n: positions.length, inside: positions.length - below - above, below, above };
  };
  const band = hasFit ? interval(current.residuals) : { low: null, high: null };
  let walkBandPositions = [];
  if (hasWalk) {
    const olderBand = interval(looErrors(train, shape, option)), olderSpan = tvlSpan(train);
    walkBandPositions = current.walkResiduals.map((e, i) => intervalPosition(e, olderBand, rangeScale(test[i], olderSpan)));
  }
  const crossFitBandPositions = hasFit ? Array.from({ length: folds }, (_, fold) => {
    const other = anchors.filter((_, i) => i % folds !== fold), heldOut = anchors.filter((_, i) => i % folds === fold);
    const fitWithoutFold = fit(other, shape, option), span = tvlSpan(other);
    const foldBand = interval(looErrors(other, shape, option));
    return heldOut.map(p => intervalPosition(errorFor(p, fitWithoutFold), foldBand, rangeScale(p, span)));
  }).flat() : [];
  const leverage = finalFit?.leverage() ?? [];
  const influential = (hasFit ? anchors : []).map((p, i) => ({ slug: p.slug, name: p.name, tvl: p.tvl_usd, leverage: leverage[i],
    signed_log_error: current.residuals[i] })).sort((a, b) => b.leverage - a.leverage || order(a.slug, b.slug));
  const meanLeverage = hasFit ? mean(leverage) : null;
  const model = {
    version: 'SIGNAL / 02', note, method: !hasFit ? 'Unfitted TVL reference' : option === 'huber' ? 'Huber IRLS' : option === 'leverage' ? 'Weighted least squares' :
      option.endsWith('_ridge') ? 'Ridge least squares' : 'Ordinary least squares',
    anchors: anchors.length, anchor_slugs: anchors.map(p => p.slug),
    selected: ablations.map(a => a.term), coefficients, labels, tvl_shape: shape, selected_trial: option || null,
    baseline: metrics(baseline), intercept: metrics(intercept), quadratic: metrics(quadratic), square_only: metrics(squareOnly),
    loo: current.loo, walk: current.walk, trials: trials.map(t => ({ ...t, kept: t.key === option })),
    ablations, residualLow: band.low, residualHigh: band.high,
    interval_coverage: {
      folds: hasFit ? folds : 0,
      loo: coverage(current.residuals.map(e => intervalPosition(e, band))),
      cross_fit: coverage(crossFitBandPositions),
      walk: coverage(walkBandPositions),
    },
    leverage: { top: influential.slice(0, 3), mean: meanLeverage, flagged: leverage.filter(h => h > 2 * meanLeverage).length },
    walk_split: { train: train.length, test: test.length, unknown_dates: anchors.length - dated.length,
      last_train: train.at(-1)?.listed_at ?? null, first_test: test[0]?.listed_at ?? null },
    anchor_tvl: anchors.length ? tvlSpan(anchors) : null,
    fallback_tvl: finalFit?.fallbackTvl ?? null,
    low_confidence_scale: lowConfidenceScale,
  };
  const valuation = (p) => {
    const usableTvl = hasTvl(p);
    const missing = { tvl: !usableTvl, change_7d: p.change_7d === null, listed_at: age(p) === null };
    if (!finalFit) {
      return { point: usableTvl ? Math.round(clamp(p.tvl_usd, 1, 1e14)) : null, low: null, high: null, log: null,
        decomposition: [], extrapolated: false, tvl_used: usableTvl ? p.tvl_usd : null, range_scale: null,
        log_low: null, log_high: null, confidence: 'unfitted TVL reference', missing };
    }
    const x = finalFit.features(p);
    const log = dot(x, coefficients);
    const extrapolated = outsideSpan(p, model.anchor_tvl);
    const width = rangeScale(p, model.anchor_tvl);
    const usd = (v) => Math.round(Math.exp(clamp(v, 0, Math.log(1e14))));
    const boundLow = band.low * width, boundHigh = band.high * width;
    return {
      point: usd(log), low: usd(log + boundLow), high: usd(log + boundHigh), log,
      decomposition: inputs.map(({ name: term, description }, j) => ({ term, description, input: x[j], coefficient: coefficients[j],
        contribution: x[j] * coefficients[j], multiplier: Math.exp(x[j] * coefficients[j]) })),
      extrapolated, tvl_used: usableTvl ? p.tvl_usd : model.fallback_tvl, range_scale: width,
      log_low: boundLow, log_high: boundHigh, confidence: width === 1 ? 'anchor range' : 'low',
      missing,
    };
  };
  const peerUniverse = snapshot.protocols.filter(p => !structuralLane(p) && p.tvl_usd >= researchFloor)
    .sort((a, b) => order(a.slug, b.slug));
  const ageBand = (d) => d < 180 ? 0 : d < 365 ? 1 : d < 730 ? 2 : d < 1460 ? 3 : 4;
  const ageLabels = ['<180d', '180–364d', '1–2y', '2–4y', '4y+'];
  const sizeBand = (p) => !hasTvl(p) ? null : p.tvl_usd < 5e7 ? '<$50M' : p.tvl_usd < 2.5e8 ? '$50–250M' : '$250M+';
  const logit = (rate) => Math.log(rate / (1 - rate));
  const logistic = (x) => 1 / (1 + Math.exp(-x));
  const smooth = ({ k, n }, prior, weight) => (k + weight * prior) / (n + weight);
  const peerEstimator = (peers) => {
    const totals = new Map();
    const keysFor = (p) => {
      const days = age(p), band = days === null ? null : ageBand(days);
      const size = sizeBand(p), c = p.category;
      const keys = [['all']];
      if (c !== null) {
        keys.push(['category', c], ['size', c, size]);
        if (band !== null) keys.push(['age', c, null, band], ['age', c, size, band]);
      }
      return keys.map(k => JSON.stringify(k));
    };
    const peerKeys = new Map();
    for (const p of peers) {
      const keys = new Set(keysFor(p));
      peerKeys.set(p.slug, keys);
      for (const key of keys) {
        const count = totals.get(key) ?? { n: 0, k: 0 };
        count.n++;
        count.k += Number(hasToken(p));
        totals.set(key, count);
      }
    }
    return (p, days = age(p)) => {
      const ownKeys = peerKeys.get(p.slug), c = p.category, size = sizeBand(p);
      const count = (...keyParts) => {
        const key = JSON.stringify(keyParts), k = totals.get(key) ?? { n: 0, k: 0 };
        return ownKeys?.has(key) ? { n: k.n - 1, k: k.k - Number(hasToken(p)) } : k;
      };
      const g = count('all'), global = smooth(g, .5, 2);
      const cat = count('category', c), categoryRate = smooth(cat, global, 12);
      const sizePeers = count('size', c, size), prior = size === null ? categoryRate : smooth(sizePeers, categoryRate, 8);
      const band = days === null ? null : ageBand(days);
      let monotone = prior;
      const cohorts = [];
      if (band !== null && c !== null) {
        monotone = 1;
        for (let a = 0; a <= band; a++) {
          const k = count('age', c, size, a), posterior = smooth(k, prior, 8);
          monotone = Math.min(monotone, posterior);
          cohorts.push({ band: ageLabels[a], ...k, posterior });
        }
      }
      const cohort = cohorts.at(-1) ?? null;
      const ageDiscount = 1 / (1 + (days ?? 365) / 730);
      const adjusted = logit(monotone) + Math.log(ageDiscount);
      return {
        raw_probability: logistic(adjusted), age_band: band === null ? 'Unknown' : ageLabels[band],
        size_band: size, category: c, cohort, cohorts, category_peers: cat, size_peers: sizePeers,
        global_peers: g, global_rate: global, category_rate: categoryRate, prior, monotone_rate: monotone,
        age_discount: ageDiscount, sparse: cohort === null || cohort.n < 8,
      };
    };
  };
  const calibrator = (peers) => {
    const estimate = peerEstimator(peers);
    const n = peers.length, y = peers.map(p => Number(hasToken(p))), k = y.reduce((a, b) => a + b, 0);
    const prevalence = smooth({ n, k }, .5, 2);
    // Fit on leave-one-out scores of the training peers. A positive, at-most-unit
    // slope keeps the age ordering and can shrink overconfident odds toward the base rate.
    let slope = 0, offset = logit(prevalence);
    if (k > 0 && k < n) {
      const raw = peers.map(p => logit(estimate(p).raw_probability));
      const offsetFor = (scale) => {
        let lo = -32, hi = 32;
        for (let i = 0; i < 36; i++) {
          const mid = (lo + hi) / 2;
          const fittedTokens = raw.reduce((sum, x) => sum + logistic(scale * x + mid), 0);
          if (fittedTokens < k) lo = mid;
          else hi = mid;
        }
        return (lo + hi) / 2;
      };
      let lo = 0, hi = 1;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2, bias = offsetFor(mid);
        const gradient = raw.reduce((sum, x, j) => sum + x * (logistic(mid * x + bias) - y[j]), 0);
        if (gradient > 0) hi = mid;
        else lo = mid;
      }
      slope = (lo + hi) / 2;
      offset = offsetFor(slope);
    }
    return (p, days) => {
      const odds = estimate(p, days);
      return { ...odds, probability: logistic(slope * logit(odds.raw_probability) + offset),
        calibration_slope: slope, calibration_offset: offset, training_prevalence: prevalence };
    };
  };
  // Each scored peer uses an estimator and a calibration intercept trained on the other four folds.
  // Rows outside the peer universe use the full pool. Neither prediction uses a subject's token status.
  const foldIds = new Map(peerUniverse.map((p, i) => [p.slug, i % folds]));
  const foldCalibrators = Array.from({ length: folds }, (_, fold) =>
    calibrator(peerUniverse.filter(p => foldIds.get(p.slug) !== fold)));
  const fullCalibrator = calibrator(peerUniverse);
  const oddsFor = (p, days = age(p)) => (foldCalibrators[foldIds.get(p.slug)] ?? fullCalibrator)(p, days);
  const peerOdds = peerUniverse.map(p => ({ ...oddsFor(p), token: Number(hasToken(p)) }));
  const reliability = (field) => {
    const bins = Array.from({ length: 5 }, (_, i) => ({ low: i / 5, high: (i + 1) / 5, n: 0, tokens: 0, sum: 0 }));
    let squaredError = 0;
    for (const p of peerOdds) {
      const probability = p[field], bin = bins[Math.min(4, Math.floor(5 * probability))];
      bin.n++;
      bin.tokens += p.token;
      bin.sum += probability;
      squaredError += (probability - p.token) ** 2;
    }
    const n = peerOdds.length;
    return {
      n, tokens: bins.reduce((sum, b) => sum + b.tokens, 0),
      mean: n ? bins.reduce((sum, b) => sum + b.sum, 0) / n : null,
      brier: n ? squaredError / n : null,
      ece: n ? bins.reduce((sum, b) => sum + Math.abs(b.tokens - b.sum), 0) / n : null,
      bins: bins.map(({ sum, ...b }) => ({ ...b, predicted: b.n ? sum / b.n : null,
        observed: b.n ? b.tokens / b.n : null })),
    };
  };
  const calibration = { raw: reliability('raw_probability'), adjusted: reliability('probability'),
    prevalence: reliability('training_prevalence'), folds };
  const assumptions = { capital: 500, hold_days: 30, hours: 2, transactions: 8, app_fee_rate: .0025, opportunity_apr: .05, risk_reserve_rate: .01, share_low: .000002, share: .00001, share_high: .00002, minimum_hourly: 15,
    fee_tiers: { Ethereum: 3.5, Bitcoin: 2, Solana: .03, Sui: .03, Aptos: .03, Stellar: .03, Algorand: .03, Base: .15, Arbitrum: .15, Optimism: .15, Polygon: .15, Binance: .15, Avalanche: .15, 'Hyperliquid L1': .15, Monad: .15, unknown: 1 } };
  const rewardsFor = (v, odds, cost) => {
    if (!hasFit) return { expected: null, low: null, high: null, net: null, hourly: null, break_even_share: null, hurdle_share: null };
    const cap = v.point * odds, expected = cap * assumptions.share, net = expected - cost;
    return { expected, low: v.low * odds * assumptions.share_low, high: v.high * odds * assumptions.share_high,
      net, hourly: net / assumptions.hours, break_even_share: cost / cap, hurdle_share: (cost + 15 * assumptions.hours) / cap };
  };
  const planFor = (p, v, o, ranked) => {
    const chain = p.chains[0] || 'Unspecified', feeTier = Object.hasOwn(assumptions.fee_tiers, chain) ? chain : 'unknown';
    const gasEach = assumptions.fee_tiers[feeTier];
    const gas = gasEach * assumptions.transactions, fees = assumptions.capital * assumptions.app_fee_rate, opportunity = assumptions.capital * assumptions.opportunity_apr * assumptions.hold_days / 365, risk = assumptions.capital * assumptions.risk_reserve_rate;
    const total = gas + fees + opportunity + risk;
    const rewards = rewardsFor(v, o.probability, total), hourly = rewards.hourly;
    const restricted = /RWA|OTC|Insurance|Chain|Payments|Crypto Card|Staking Pool|Anchor BTC|Decentralized BTC/.test(p.category || '');
    const verdict = !ranked || restricted || hourly === null || hourly <= 0 ? 'SKIP' : hourly >= assumptions.minimum_hourly ? 'FARM' : 'THIN';
    const c = p.category || '', name = p.name;
    let action;
    if (/Curator|Allocator|Manager|Yield|Farm|Basis|CeDeFi/.test(c)) action = `Find a public ${name} vault on ${chain}; inspect its underlying strategy and withdrawal terms. If a retail deposit is supported, deposit $500 of an accepted asset; do not assume USDC is supported.`;
    else if (/Lending|Collateral/.test(c)) action = `In ${name} on ${chain}, select a liquid supported supply market, confirm its utilization and caps, and supply $500. Avoid borrowing or leverage for speculative eligibility.`;
    else if (/CDP|Stablecoin/.test(c)) action = `Inspect ${name}'s mint/redeem rules on ${chain}; test the minimum redeemable amount before allocating the $500 budget. Use only supported collateral and stay below 20% LTV if debt is required.`;
    else if (/Dexs|Liquidity/.test(c)) action = `On ${name} (${chain}), inspect a deep pool and make one small $50 swap; supply up to the $500 budget only to a pair whose price risk you accept. Budget for slippage and impermanent loss.`;
    else if (/Derivatives|Options/.test(c)) action = `Inspect ${name} on ${chain}, its margin rules and maker fees. Test a $50 collateral deposit and one minimum-size trade only if competent with the product; allocate at most $500 and avoid leverage.`;
    else if (/Restaking/.test(c)) action = `Review ${name}'s operator, slashing and withdrawal terms on ${chain}. If a supported collateral pool is open, allocate at most $500 and record the receipt token; never count underlying and receipt as two deposits.`;
    else if (/Prediction/.test(c)) action = `Check legal access to ${name} and supported ${chain} funding. Use at most $25 of the $500 budget on one position you understand; the position can lose its entire stake.`;
    else if (restricted) action = `Verify ${name}'s retail access, asset minimums and legal restrictions on ${chain}. Do not allocate the $500 scenario until a suitable public product and eligibility are independently confirmed.`;
    else action = `Inspect ${name}'s actual product on ${chain}; confirm a retail action and a reversible test transaction before committing any of the $500 budget. Snapshot metadata alone does not confirm eligibility.`;
    const steps = [
      `Verify ${name}'s official app through independently checked documentation. Check live token status, retail access, audits, accepted assets and any published rewards rules; no program is confirmed by this snapshot.`,
      action,
      `If eligible, keep the position for 30 days and review it weekly. Make only four economically useful follow-up actions; the full scenario allows 8 transactions on ${chain} at $${gasEach.toFixed(2)} each ($${gas.toFixed(2)} gas total).`,
      `Log wallet, deposits and transaction IDs. Budget $${fees.toFixed(2)} app fees, $${opportunity.toFixed(2)} capital opportunity cost and $${risk.toFixed(2)} risk reserve, plus gas: $${total.toFixed(2)} modeled cost and 2 active hours.`,
      `After 30 days, test withdrawal and revoke unused allowances. Check rewards only via verified documentation; do not pay a claim fee to an unsolicited site. Any reward is speculative, with zero airdrop as a valid outcome.`,
    ];
    return { verdict, restricted, reason: !ranked ? 'Excluded from the pre-token board.' : !hasFit ? 'Farm returns require a fitted market cap.' : restricted ? 'Retail access or product fit is unverified; research only.' : hourly <= 0 ? 'Central reward does not cover modeled costs.' : hourly < assumptions.minimum_hourly ? 'Positive central net, below the $15/hour hurdle.' : 'Central net clears $15/hour; verify live eligibility first.', chain, fee_tier: feeTier, capital: assumptions.capital, hours: assumptions.hours, gas, fees, opportunity, risk, total_cost: total, ...rewards, steps };
  };
  const risksFor = (p, v, o, f) => [
    'No token recorded is a metadata statement, not proof of no token or a promised launch. Parent relationships are absent from the sealed input; name/category screening cannot detect every subsidiary.',
    'Implied value estimates current circulating market cap conditional on a token existing, not FDV, a launch price or a liquid airdrop allocation. TVL may be recursive or double counted.',
    note ?? 'The residual range comes from held-out anchors. The same two tests select the valuation model, so reported error has selection optimism. Coverage can change outside the anchor population.',
    `Peer odds are aligned to recorded token status in the snapshot. Future launches remain unobserved. ${o.sparse ? 'Sparse or undated cohort: the estimate relies more on the broader prior.' : 'Peer counts reflect survivorship and selection.'}`,
    'Airdrop share, gas, fees, holding period and risk reserve are uniform scenarios, not observed eligibility. Rewards can be zero; capital losses can exceed the 1% modeling reserve.',
    ...(p.category === 'Risk Curators' ? ['Curator TVL is managed third-party capital, not necessarily a deposit product or token claim. Verify a public vault and who would issue a reward.'] : []),
    ...(f.restricted ? ['Product access is unverified or restricted; scenario economics do not authorize a deposit.'] : []),
    ...(v.extrapolated ? [`TVL lies outside the anchor range. The residual band is widened ${lowConfidenceScale}× in log space.`] : []),
    ...(hasFit && v.missing.tvl ? [`TVL is unavailable. The low-confidence reference uses median anchor TVL and a ${lowConfidenceScale}× wider log band.`] : []),
    ...(hasFit && v.missing.change_7d ? [usesChange ? 'Missing 7-day TVL change uses a zero input and a wider residual band.' : 'Missing 7-day TVL change leaves the fitted value and range unchanged. The selected valuation omits this field.'] : []),
    ...(v.missing.listed_at ? [`Listing date is missing. Peer odds use the broader prior and a 365-day discount reference. ${usesAge ? 'Valuation uses a 365-day reference and a wider residual band.' : 'The selected valuation omits age.'}`] : []),
  ];
  const protocols = snapshot.protocols.map(p => {
    const lane = laneFor(p), value = valuation(p), odds = oddsFor(p), farm = planFor(p, value, odds, lane === 'ranked');
    return { ...p, raw: p, lane, lane_reason: laneInfo.find(l => l[0] === lane)[2], rank: null, age_days: age(p), watchlist: snapshot.watchlist.includes(p.slug), implied_value_usd: value.point, value, odds, farm, risks: risksFor(p, value, odds, farm) };
  });
  const rows = protocols.filter(p => p.lane === 'ranked').sort((a, b) => b.implied_value_usd - a.implied_value_usd || order(a.slug, b.slug));
  rows.forEach((p, i) => { p.rank = i + 1; });
  const board = rows.map(p => ({ rank: p.rank, ...p.raw, token_status: 'pre-token', age_days: p.age_days, implied_value_usd: p.implied_value_usd, implied_low_usd: p.value.low, implied_high_usd: p.value.high, model: p.value, launch_odds: p.odds, farm: p.farm, farm_steps: p.farm.steps }));
  const lanes = laneInfo.map(([id, label, reason]) => ({ id, label, reason, count: protocols.filter(p => p.lane === id).length }));
  const probeAges = [0, 179, 180, 364, 365, 729, 730, 1459, 1460, 2920];
  const checks = { coverage: lanes.reduce((s, l) => s + l.count, 0) === snapshot.protocols.length && new Set(protocols.map(p => p.slug)).size === snapshot.protocols.length,
    watchlist: snapshot.watchlist.every(slug => rows.some(p => p.slug === slug)),
    ranks: board.every((p, i) => p.rank === i + 1 && (!i || board[i - 1].implied_value_usd >= p.implied_value_usd)),
    finite: protocols.every(p => (Number.isFinite(p.value.point) || (!hasFit && !hasTvl(p) && p.value.point === null)) &&
      (hasFit ? Number.isFinite(p.farm.hourly) : p.farm.hourly === null) && p.odds.probability > 0 && p.odds.probability < 1),
    retained_terms: ablations.every(a => improves(current, a)),
    odds_age: rows.every(p => {
      const probabilities = probeAges.map(days => oddsFor(p, days).probability);
      return probabilities.every((probability, i) => !i || probability <= probabilities[i - 1]);
    }),
    farm_math: protocols.every(p => hasFit ? Math.abs(p.farm.net - (p.farm.expected - p.farm.total_cost)) < 1e-7 :
      p.farm.expected === null && p.farm.net === null),
  };
  return { board, radar: { as_of: snapshot.as_of, source: snapshot.source, snapshot, model, calibration, assumptions, lanes, checks, protocols, board_size: board.length, early_size: rows.filter(p => !p.watchlist).length, live_size: lanes.find(l => l.id === 'token').count, watchlist_size: snapshot.watchlist.length, verdicts: ['FARM', 'THIN', 'SKIP'].map(v => ({ verdict: v, count: rows.filter(p => p.farm.verdict === v).length })) } };
}
export const buildRadar = computeRadar;

export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s.as_of) || !Number.isFinite(Date.parse(s.as_of)) || typeof s.source !== 'string' || !Number.isFinite(s.floor_usd) || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error('Invalid snapshot shape');
  const ids = new Set();
  for (const p of s.protocols) {
    if (!p || typeof p.slug !== 'string' || ids.has(p.slug) || typeof p.name !== 'string' || (p.tvl_usd !== null && !Number.isFinite(p.tvl_usd)) || !Array.isArray(p.chains) || !p.chains.every(c => typeof c === 'string')) throw new Error('Invalid or duplicate protocol');
    ids.add(p.slug);
    for (const k of ['mcap_usd', 'change_7d']) if (p[k] !== null && !Number.isFinite(p[k])) throw new Error('Invalid ' + k);
    for (const k of ['listed_at', 'symbol', 'gecko_id', 'category']) if (p[k] !== null && typeof p[k] !== 'string') throw new Error('Invalid ' + k);
  }
  if (s.watchlist.some(x => !ids.has(x)) || new Set(s.watchlist).size !== s.watchlist.length) throw new Error('Invalid watchlist');
  return s;
}
export function boardIssue(board: ReturnType<typeof computeRadar>['board'], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return 'Expected 100–4000 ranked rows';
  const ids = new Set(board.map(p => p.slug));
  if (ids.size !== board.length || snapshot.watchlist.some(x => !ids.has(x))) return 'Coverage or uniqueness failed';
  for (let i = 0; i < board.length; i++) {
    const p = board[i];
    if (p.rank !== i + 1 || !Number.isSafeInteger(p.implied_value_usd) || p.implied_value_usd < 1 || p.implied_value_usd > 1e14 || (i && p.implied_value_usd > board[i - 1].implied_value_usd)) return 'Rank/value failed';
    if (p.farm_steps.length < 3 || p.farm_steps.length > 12 || p.farm_steps.some(s => s.trim().length < 20 || s.trim().length > 600)) return 'Farm steps failed: ' + p.slug;
  }
  if (board[0].implied_value_usd === board.at(-1).implied_value_usd) return 'No valuation differentiation';
  return null;
}
export function dataScript(radar: ReturnType<typeof computeRadar>['radar']): string {
  return `window.RADAR=${JSON.stringify(radar).replace(/</g, '\\u003c')};\nwindow.rebuildRadar=${computeRadar.toString()};\n`;
}
