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
