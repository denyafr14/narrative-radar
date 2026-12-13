/* NARRATIVE RADAR API proxy (Cloudflare Worker, optional deployment).
   The CoinGecko key lives ONLY in the Worker secret COINGECKO_API_KEY
   (wrangler secret put COINGECKO_API_KEY). Never put a key in this file.
   Whitelisted read-only routes, edge cache, simple per-IP rate limit. */
const ROUTES = {
  '/api/markets': (u) => {
    const ids = (u.searchParams.get('ids') || '').replace(/[^a-z0-9,-]/gi, '').slice(0, 4000);
    return `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}` +
      '&price_change_percentage=24h,7d,30d&sparkline=false&per_page=250';
  },
  '/api/categories': () => 'https://api.coingecko.com/api/v3/coins/categories',
  '/api/global': () => 'https://api.coingecko.com/api/v3/global',
  '/api/solana-pools': () =>
    'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1',
};
const hits = new Map(); // per-isolate soft limit; use CF rate limiting rules in prod

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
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
    if (env.COINGECKO_API_KEY) headers['x-cg-demo-api-key'] = env.COINGECKO_API_KEY;
    const upstream = await fetch(build(url), { headers });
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
