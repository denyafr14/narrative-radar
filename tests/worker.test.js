'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let W;
test.before(async () => { W = await import(pathToFileURL(path.join(__dirname, '..', 'backend', 'worker.js')).href); });

test('validateIds accepts slugs, dedupes, sorts', () => {
  const r = W.validateIds('solana,bitcoin,solana');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.ids, ['bitcoin', 'solana']);
});
test('validateIds rejects injection, empty, oversize', () => {
  for (const bad of ['', null, 'a b', 'a;drop', '../etc', 'UPPER', 'a,,b', '-x'])
    assert.strictEqual(W.validateIds(bad).ok, false, String(bad));
  assert.strictEqual(W.validateIds(Array(251).fill('a').join(',')).ok, false);
  assert.strictEqual(W.validateIds('x'.repeat(4001)).ok, false);
});
test('corsHeaders allowlist exact match only', () => {
  const env = 'https://denyafr14.github.io,https://example.com';
  assert.strictEqual(W.corsHeaders('https://denyafr14.github.io', env)['access-control-allow-origin'],
    'https://denyafr14.github.io');
  assert.strictEqual(W.corsHeaders('https://evil.example', env)['access-control-allow-origin'], undefined);
  assert.strictEqual(W.corsHeaders(null, env)['access-control-allow-origin'], undefined);
  assert.strictEqual(W.corsHeaders('https://x.example', '*')['access-control-allow-origin'], 'https://x.example');
  assert.strictEqual(W.corsHeaders('https://x.example', '')['access-control-allow-origin'], undefined);
});
test('routeFor whitelist + pro/demo/public bases + new providers', () => {
  assert.strictEqual(W.routeFor('/nope', '', {}), null);
  assert.strictEqual(W.routeFor('/api/health', '', {}).health, true);
  const pub = W.routeFor('/api/markets', 'ids=bitcoin', {});
  assert.ok(pub.upstream.startsWith('https://api.coingecko.com/'));
  const pro = W.routeFor('/api/markets', 'ids=bitcoin', { COINGECKO_API_KEY: 'k', COINGECKO_API_PLAN: 'pro' });
  assert.ok(pro.upstream.startsWith('https://pro-api.coingecko.com/'));
  const demo = W.routeFor('/api/markets', 'ids=bitcoin', { COINGECKO_API_KEY: 'k', COINGECKO_API_PLAN: 'demo' });
  assert.ok(demo.upstream.startsWith('https://api.coingecko.com/'));
  assert.strictEqual(W.routeFor('/api/markets', 'ids=bad id', {}).status, 400);
  assert.strictEqual(W.routeFor('/api/defillama-chains', '', {}).provider, 'defillama');
  assert.strictEqual(W.routeFor('/api/fear-greed', '', {}).provider, 'alternative-me');
});
test('retryDelay backoff, Retry-After, cap', () => {
  assert.strictEqual(W.retryDelay(0, null), 250);
  assert.strictEqual(W.retryDelay(1, null), 500);
  assert.strictEqual(W.retryDelay(0, '2'), 2000);
  assert.strictEqual(W.retryDelay(0, '9999'), 5000);
  assert.strictEqual(W.retryDelay(0, 'garbage'), 250);
});
