/* NARRATIVE RADAR API proxy (Cloudflare Worker, optional deployment).
   The CoinGecko key lives ONLY in the Worker secret COINGECKO_API_KEY
   (wrangler secret put COINGECKO_API_KEY). Never put a key in this file.
   Whitelisted read-only routes, edge cache, simple per-IP rate limit. */
// CoinGecko base depends on key plan: Analyst/Pro keys use pro-api +
// x-cg-pro-api-key; demo keys use api.coingecko.com + x-cg-demo-api-key.
// Set COINGECKO_API_PLAN=pro (wrangler.toml [vars]) for an Analyst key.
const cgBase = (env) => (env.COINGECKO_API_KEY && env.COINGECKO_API_PLAN !== 'demo')
  ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const ROUTES = {
  '/api/markets': (u, env) => {
    const ids = (u.searchParams.get('ids') || '').replace(/[^a-z0-9,-]/gi, '').slice(0, 4000);
    return `${cgBase(env)}/coins/markets?vs_currency=usd&ids=${ids}` +
      '&price_change_percentage=24h,7d,30d&sparkline=false&per_page=250';
  },
  '/api/categories': (u, env) => `${cgBase(env)}/coins/categories`,
  '/api/global': (u, env) => `${cgBase(env)}/global`,
  '/api/solana-pools': () =>
    'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1',
};
const hits = new Map(); // per-isolate soft limit; use CF rate limiting rules in prod

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') return new Response(
      JSON.stringify({ ok: true, key: env.COINGECKO_API_KEY ? 'set' : 'missing' }),
      { headers: { 'content-type': 'application/json',
                   'access-control-allow-origin': env.ALLOWED_ORIGIN || '*' } });
    const build = ROUTES[url.pathname];
    if (!build || req.method !== 'GET') return new Response('not found', { status: 404 });
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
    if (recent.length >= 30) return new Response('rate limited', { status: 429 });
    recent.push(now); hits.set(ip, recent);

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), req);
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    const headers = { accept: 'application/json' };
    if (env.COINGECKO_API_KEY) headers[env.COINGECKO_API_PLAN === 'demo'
      ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key'] = env.COINGECKO_API_KEY;
    const upstream = await fetch(build(url, env), { headers });
    const body = await upstream.text();
    const res = new Response(body, {
      status: upstream.status,
      headers: { 'content-type': 'application/json',
        'cache-control': upstream.ok ? 'public, max-age=300' : 'no-store',
        'access-control-allow-origin': env.ALLOWED_ORIGIN || '*' },
    });
    if (upstream.ok) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  },
};
