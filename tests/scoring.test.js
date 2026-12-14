'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../lib/scoring.js');

test('percentile ranks with ties and outlier', () => {
  assert.deepStrictEqual(S.percentileRanks([0, 50, 100]), [0, 50, 100]);
  assert.deepStrictEqual(S.percentileRanks([10, 10, 20]), [25, 25, 100]);
  const r = S.percentileRanks([-5, 0, 1, 2, 10000]); // outlier cannot exceed 100
  assert.strictEqual(r[4], 100); assert.strictEqual(r[0], 0);
  assert.deepStrictEqual(S.percentileRanks([null, 5]), [null, 50]);
});
test('renormalization: missing factors excluded, not zero', () => {
  const r = S.combine({ P: 80, V: 80, B: 80, O: null, C: null });
  assert.strictEqual(r.score, 80); assert.strictEqual(r.coverage, 70);
  assert.deepStrictEqual(r.missing, ['O', 'C']);
  const low = S.combine({ P: 90, V: null, B: null, O: null, C: null });
  assert.strictEqual(low.score, null); assert.strictEqual(low.band, 'Unavailable');
});
test('bands', () => {
  assert.strictEqual(S.band(10), 'Very Weak'); assert.strictEqual(S.band(39.9), 'Weak');
  assert.strictEqual(S.band(59), 'Neutral'); assert.strictEqual(S.band(74), 'Strong');
  assert.strictEqual(S.band(89), 'Very Strong'); assert.strictEqual(S.band(95), 'Exceptional');
});
const asset = (c24, c7, mc, vol) => ({ price_change_percentage_24h_in_currency: c24,
  price_change_percentage_7d_in_currency: c7, price_change_percentage_30d_in_currency: c7,
  market_cap: mc, total_volume: vol });
test('breadth + duplicate membership prevented in aggregate', () => {
  const assets = { a: asset(1, 2, 100, 10), b: asset(-1, -2, 100, 10), c: asset(3, 4, 100, 10) };
  const agg = S.aggregate([{ coingecko_id: 'a' }, { coingecko_id: 'a' },
    { coingecko_id: 'b' }, { coingecko_id: 'c' }], assets);
  assert.strictEqual(agg.tracked, 3);
  assert.ok(Math.abs(agg.breadth24h - 200 / 3) < 1e-9);
  assert.strictEqual(agg.marketCap, 300); assert.strictEqual(agg.median7d, 2);
});
test('multi-membership: same asset counts in two narratives', () => {
  const tax = { narratives: [
    { slug: 'x', name: 'X', assets: [{ coingecko_id: 'a' }, { coingecko_id: 'b' }] },
    { slug: 'y', name: 'Y', assets: [{ coingecko_id: 'a' }, { coingecko_id: 'c' }] }] };
  const assets = { a: asset(1, 5, 100, 20), b: asset(1, 1, 100, 5), c: asset(-1, -3, 100, 1) };
  const scored = S.scoreAll(tax.narratives, assets, {});
  assert.strictEqual(scored.length, 2);
  assert.ok(scored.every(s => s.aggregate.tracked === 2));
  assert.strictEqual(scored[0].slug, 'x');
  assert.strictEqual(scored[0].coverage, 70); // O and C missing
  assert.strictEqual(scored[0].methodology_version, 'nr-v1');
});
test('consistency needs >=2 observations', () => {
  assert.strictEqual(S.consistency([], 50), null);
  assert.strictEqual(S.consistency(null, 50), null);
  assert.strictEqual(S.consistency([50], 50), 100);
  assert.ok(S.consistency([0], 100) < 10);
});
test('canonical serialization is key-order independent', () => {
  assert.strictEqual(S.canonicalize({ b: 1, a: { d: [1, 2], c: 'x' } }),
                     S.canonicalize({ a: { c: 'x', d: [1, 2] }, b: 1 }));
  assert.strictEqual(S.canonicalize({ a: 1 }), '{"a":1}');
});
test('SHA-256 known vector + memo format', () => {
  const h = crypto.createHash('sha256').update('abc').digest('hex');
  assert.strictEqual(h, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.strictEqual(S.memoString('r1', h), 'NARRATIVE_RADAR|V1|r1|' + h);
});
test('real taxonomy + snapshot validate and score', () => {
  const tax = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'taxonomy.json'), 'utf8'));
  const snap = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'snapshot.json'), 'utf8'));
  assert.deepStrictEqual(S.validateTaxonomy(tax), []);
  assert.strictEqual(tax.narratives.length, 12);
  const ids = new Set(tax.narratives.flatMap(n => n.assets.map(a => a.coingecko_id)));
  for (const id of ids) assert.ok(snap.assets[id], 'snapshot missing ' + id);
  const scored = S.scoreAll(tax.narratives, snap.assets, {});
  assert.ok(scored.every(s => s.score !== null && s.coverage === 70));
  console.log('TOP:', scored.slice(0, 5).map(s => s.name + '=' + s.score.toFixed(1)).join(' | '));
});

test('downsample keeps endpoints and caps length', () => {
  assert.deepStrictEqual(S.downsample([1, 2, 3], 28), [1, 2, 3]);
  const d = S.downsample(Array.from({ length: 168 }, (_, i) => i), 28);
  assert.strictEqual(d.length, 28); assert.strictEqual(d[0], 0); assert.strictEqual(d[27], 167);
  assert.deepStrictEqual(S.downsample([1, null, 'x', 4], 28), [1, 4]);
});
test('sparklineIndex: median of normalized asset sparklines', () => {
  const rows = [
    { asset: { sparkline_in_7d: { price: [100, 110, 120] } } },   // +20%
    { asset: { sparkline_7d: [50, 50, 50] } },                     // flat
    { asset: { sparkline_in_7d: { price: [10, 5, 1] } } },        // -90% outlier
    { asset: {} },                                                 // no sparkline
  ];
  const idx = S.sparklineIndex(rows, 3);
  assert.strictEqual(idx.assets, 3);
  assert.strictEqual(idx.points[0], 100);
  assert.strictEqual(idx.points[2], 100); // median of 120/100/10
  assert.strictEqual(idx.changePct, 0);
  assert.strictEqual(S.sparklineIndex([{ asset: {} }]), null);
  assert.strictEqual(S.sparklineIndex([]), null);
});
test('windowRanks: percentile + ordinal rank per window, nulls stay null', () => {
  const mk = (slug, a, b, c) => ({ slug, aggregate: { median24h: a, median7d: b, median30d: c } });
  const r = S.windowRanks([mk('x', 5, -1, 10), mk('y', 1, 3, null), mk('z', -2, 0, -5)]);
  assert.strictEqual(r.x.h24.rank, 1); assert.strictEqual(r.x.h24.pct, 100);
  assert.strictEqual(r.z.h24.rank, 3); assert.strictEqual(r.z.h24.pct, 0);
  assert.strictEqual(r.y.d7.rank, 1);
  assert.strictEqual(r.y.d30.rank, null); assert.strictEqual(r.y.d30.pct, null);
});

/* ---- nr-v2 ---- */
test('v2 stablecoins excluded from medians/breadth/turnover', () => {
  const assets = { tether: asset(0, 0, 100000, 50000), xrp: asset(2, 4, 1000, 10),
    xlm: asset(-1, 6, 1000, 10), bitcoin: asset(1, 1, 1000000, 10000) };
  const members = [{ coingecko_id: 'tether', stablecoin: true },
    { coingecko_id: 'xrp' }, { coingecko_id: 'xlm' }];
  const agg = S.aggregateV2(members, assets, S.benchmarkFromAssets(assets));
  assert.strictEqual(agg.eligible, 2); assert.strictEqual(agg.stablecoins, 1);
  assert.strictEqual(agg.median7d, 5);            // stable 0% excluded
  assert.strictEqual(agg.breadth24h, 50);
  assert.ok(Math.abs(agg.turnoverExStable - 0.01) < 1e-9);
  assert.ok(agg.turnover > 0.4);                   // v1-style incl. stable
  assert.strictEqual(agg.rel7d, 4);                // 5 - BTC 1
  assert.ok(agg.stableVolumeShare > 99);
});
test('v2 low-liquidity flagged and excluded from breadth denominator', () => {
  const assets = { a: asset(1, 1, 100000, 10),      // turnover 0.01% -> low-liq
    b: asset(1, 1, 1000, 100), c: asset(-1, 1, 1000, 100) };
  const agg = S.aggregateV2([{coingecko_id:'a'},{coingecko_id:'b'},{coingecko_id:'c'}], assets, null);
  assert.strictEqual(agg.lowLiquidity, 1);
  assert.strictEqual(agg.valid24h, 2); assert.strictEqual(agg.breadth24h, 50);
});
test('v2 confidence separate from strength/coverage', () => {
  const fresh = S.confidenceScore(70, 6, 0.5, 5);
  const stale = S.confidenceScore(70, 6, 100, 5);
  const few = S.confidenceScore(70, 2, 0.5, 5);
  assert.ok(fresh > stale && fresh > few);
  assert.ok(fresh <= 100 && stale >= 0);
});
test('v2 classification thresholds', () => {
  assert.strictEqual(S.classify(null, 70, 0, 50), 'Insufficient Data');
  assert.strictEqual(S.classify(55, 70, 30, 60), 'Emerging');
  assert.strictEqual(S.classify(70, 70, 20, 60), 'Accelerating');
  assert.strictEqual(S.classify(70, 70, 0, 60), 'Strong');
  assert.strictEqual(S.classify(50, 70, 0, 50), 'Stable');
  assert.strictEqual(S.classify(55, 70, -25, 40), 'Weakening');
  assert.strictEqual(S.classify(64, 70, -40, 90), 'Weakening');
  assert.strictEqual(S.classify(30, 70, 0, 20), 'Declining');
});
test('v2 scoreAll: relative P, classification, confidence, signals grouped', () => {
  const tax = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'taxonomy.json'), 'utf8'));
  const snap = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'snapshot.json'), 'utf8'));
  const assets = { ...snap.assets, bitcoin: asset(0.5, -2, 1e12, 3e10) };
  assets.bitcoin.id = 'bitcoin'; assets.bitcoin.name = 'Bitcoin'; assets.bitcoin.symbol = 'btc';
  const v2 = S.scoreAllV2(tax.narratives, assets, { freshnessHours: 1 });
  assert.ok(v2.every(s => s.methodology_version === 'nr-v2' && s.classification && s.confidence != null));
  const pay = v2.find(s => s.slug === 'payments');
  assert.ok(pay.aggregate.turnoverExStable < pay.aggregate.turnover / 3,
    'stablecoin turnover distortion removed');
  assert.ok(pay.aggregate.rel7d != null);
  const sigs = S.signalsV2(v2, { detectedAt: '2026-12-14T00:00:00Z' });
  assert.ok(sigs.every(s => ['momentum','volume','breadth','anomaly'].includes(s.category)));
  assert.ok(sigs.every(s => s.source && s.confidence != null && s.assets.length));
  console.log('V2 TOP:', v2.slice(0,3).map(s=>s.name+'='+s.score.toFixed(1)+' '+s.classification).join(' | '),
    '| Payments V', pay.factors.V.toFixed(0), 'conf', pay.confidence);
});
test('winsorize + quantile', () => {
  assert.deepStrictEqual(S.winsorize([-100, 0, 100], -10, 10), [-10, 0, 10]);
  assert.strictEqual(S.quantile([1,2,3,4], 0.5), 2.5);
});
test('insightLine: one deterministic sentence from evidence', () => {
  const mk = (f, cls, extra={}) => ({ score: 65, factors: f, classification: cls,
    trend: extra.trend ?? 0, missing: ['O'],
    aggregate: { rel7d: extra.rel7d ?? 1.2, median7d: 2, rising24h: 4, valid24h: 6,
      top1VolumeShare: extra.top1 ?? 30 } });
  assert.match(S.insightLine(mk({P:50,V:20,B:80}, 'Strong')), /Breadth strong, volume quiet/);
  assert.match(S.insightLine(mk({P:50,V:90,B:30}, 'Stable')), /Volume loud, breadth narrow/);
  assert.match(S.insightLine(mk({P:80,V:50,B:80}, 'Strong')), /Beating BTC, broadly/);
  assert.match(S.insightLine(mk({P:20,V:50,B:80}, 'Stable')), /Lagging BTC/);
  assert.match(S.insightLine(mk({P:50,V:50,B:60}, 'Emerging', {trend: 30})), /Rising fast/);
  assert.strictEqual(S.insightLine({ score: null, factors: {}, aggregate: {} }),
    'Insufficient evidence — score withheld, not estimated.');
  const tax = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'taxonomy.json'), 'utf8'));
  const snap = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'snapshot.json'), 'utf8'));
  const v2 = S.scoreAllV2(tax.narratives, snap.assets, { freshnessHours: 1 });
  v2.forEach(s => { const line = S.insightLine(s);
    assert.ok(line.endsWith('.') && line.split(' ').length <= 13, s.slug + ': ' + line); });
});
test('classificationReason + storyParagraph + quickInsights', () => {
  const s = { score: 55, classification: 'Emerging', trend: 30, confidence: 70,
    factors: { P: 60, V: 40, B: 67 }, missing: ['O'],
    aggregate: { rel7d: 1.5, median7d: 3.2, rising24h: 4, valid24h: 6, top1VolumeShare: 80 } };
  assert.match(S.classificationReason(s), /^Emerging: score 55\.0 · trend \+30/);
  assert.match(S.storyParagraph(s), /top-1 = 80% of volume/);
  const scored = [ { name:'A', slug:'a', score:70, classification:'Strong', confidence:80, factors:{B:80} },
    { name:'B', slug:'b', score:30, classification:'Declining', confidence:60, factors:{B:20} } ];
  const ranks = { a:{d30:{rank:5},h24:{rank:1}}, b:{d30:{rank:1},h24:{rank:6}} };
  const qi = S.quickInsights(scored, ranks);
  assert.strictEqual(qi.length, 3);
  assert.match(qi[0], /Leader A/); assert.match(qi[1], /Watch A ▲4/);
  assert.match(qi[2], /Weakest B .* breadth 50%/);
});

/* ---- degen / runner selection ---- */
const row = (id, c24, c7, mc, vol, extra={}) => ({ stablecoin: !!extra.stable,
  lowLiquidity: !!extra.lowLiq,
  asset: { id, name: id, symbol: id, price_change_percentage_24h_in_currency: c24,
    price_change_percentage_7d_in_currency: c7,
    price_change_percentage_30d_in_currency: c7, market_cap: mc, total_volume: vol } });
test('runner: degen mid/small-cap beats bluechip performer', () => {
  const rows = [ row('doge', 9, 9, 30e9, 900e6),          // bluechip, best change
    row('wif', 5, 2, 113e6, 40e6), row('popcat', 7, 1, 24e6, 8e6),
    row('bonk', -1, 3, 165e6, 20e6) ];
  const r = S.selectRunners(rows, '24h', 3);
  assert.strictEqual(r.runners[0].asset.id, 'popcat');   // not doge
  assert.strictEqual(r.runners[0].tier, 'degen');
  assert.strictEqual(r.runners[0].fallback, false);
  assert.ok(r.runners.every(x => x.asset.id !== 'doge'));
});
test('runner: stablecoin, low-liq and sub-$250k volume excluded', () => {
  const rows = [ row('tether', 50, 50, 100e9, 50e9, { stable: true }),
    row('thin', 40, 40, 10e6, 100e3),                    // below volume floor
    row('illiquid', 30, 30, 10e6, 5e6, { lowLiq: true }),
    row('real', 4, 4, 50e6, 2e6) ];
  const r = S.selectRunners(rows, '24h', 3);
  assert.deepStrictEqual(r.runners.map(x => x.asset.id), ['real']);
});
test('runner: timeframe switches ranking field', () => {
  const rows = [ row('a', 10, -5, 50e6, 2e6), row('b', 1, 20, 60e6, 2e6) ];
  assert.strictEqual(S.selectRunners(rows, '24h').runners[0].asset.id, 'a');
  assert.strictEqual(S.selectRunners(rows, '7d').runners[0].asset.id, 'b');
  assert.strictEqual(S.selectRunners(rows, 'bogus').timeframe, '24h');
});
test('runner: below-median mid tier when no sub-$1B coin (Payments-like)', () => {
  const rows = [ row('xrp', 8, 8, 140e9, 5e9), row('xlm', 6, 6, 12e9, 300e6),
    row('hbar', 3, 3, 2.1e9, 60e6) ];
  const r = S.selectRunners(rows, '24h', 3);
  assert.strictEqual(r.runners[0].asset.id, 'hbar');     // smallest, below median
  assert.strictEqual(r.runners[0].tier, 'mid');
  assert.strictEqual(r.runners[0].fallback, false);
});
test('runner: fallback flagged when no degen/mid qualifies', () => {
  const rows = [ row('big1', 5, 5, 50e9, 2e9), row('big2', 9, 9, 50e9, 2e9) ]; // none < median
  const r = S.selectRunners(rows, '24h', 1);
  assert.strictEqual(r.runners[0].asset.id, 'big2');
  assert.strictEqual(r.runners[0].fallback, true);
  assert.strictEqual(r.runners[0].tier, 'top');
  assert.deepStrictEqual(S.selectRunners([], '24h').runners, []);
});
test('runner: real snapshot — every narrative gets a non-fallback runner', () => {
  const tax = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'taxonomy.json'), 'utf8'));
  const snap = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'snapshot.json'), 'utf8'));
  const v2 = S.scoreAllV2(tax.narratives, snap.assets, { freshnessHours: 1 });
  v2.forEach(s => {
    const r = S.selectRunners(s.aggregate.rows, '24h', 3);
    assert.ok(r.runners.length >= 1, s.slug + ' has runner');
    assert.strictEqual(r.runners[0].fallback, false, s.slug + ' runner not fallback');
    assert.ok(!r.runners[0].row.stablecoin && !r.runners[0].row.lowLiquidity);
    assert.ok(r.runners[0].asset.total_volume >= S.RUNNER_VOLUME_FLOOR);
  });
  const meme = v2.find(s => s.slug === 'meme');
  assert.ok(S.selectRunners(meme.aggregate.rows, '24h').runners[0].asset.market_cap < 1e9,
    'meme runner is sub-$1B, not DOGE/SHIB/PEPE bluechip');
});
