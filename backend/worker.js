/* NARRATIVE RADAR API proxy (Cloudflare Worker, optional deployment).
   The CoinGecko key lives ONLY in the Worker secret COINGECKO_API_KEY
   (wrangler secret put COINGECKO_API_KEY). Never put a key in this file.
   Whitelisted read-only GET routes only; no arbitrary upstream proxying.
   Hardening: strict input validation, CORS allowlist (ALLOWED_ORIGIN env,
   comma-separated; origin echoed only on exact match or explicit "*"),
   per-IP soft rate limit, upstream timeout + one bounded retry, edge cache
   (stored without CORS headers so a cached body never leaks another
   origin's allow header), uniform JSON error shape. */
// CoinGecko base depends on key plan: Analyst/Pro keys use pro-api +
// x-cg-pro-api-key; demo keys use api.coingecko.com + x-cg-demo-api-key.
// Set COINGECKO_API_PLAN=pro (wrangler.toml [vars]) for an Analyst key.
const cgBase = (env) => (env.COINGECKO_API_KEY && env.COINGECKO_API_PLAN !== 'demo')
  ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const cgPlan = (env) => !env.COINGECKO_API_KEY ? 'public'
  : (env.COINGECKO_API_PLAN === 'demo' ? 'demo' : 'pro');

const MAX_IDS = 250;          // matches per_page cap on /coins/markets
const MAX_IDS_LENGTH = 4000;  // total raw `ids` query length
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/; // CoinGecko id slug shape
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_RETRY_DELAY_MS = 5000;
const RATE_LIMIT = 30;        // requests per IP per minute (per isolate)

/* Validate the `ids` query param. Returns {ok:true, ids:[deduped, sorted]}
   or {ok:false, error}. Rejects (never silently rewrites) anything that is
   not a comma list of lowercase slug ids within count/length caps. */
export function validateIds(raw) {
  if (raw == null || raw === '') return { ok: false, error: 'ids query parameter is required' };
  if (typeof raw !== 'string') return { ok: false, error: 'ids must be a comma-separated string' };
  if (raw.length > MAX_IDS_LENGTH)
    return { ok: false, error: `ids exceeds ${MAX_IDS_LENGTH} characters` };
  const parts = raw.split(',');
  if (parts.length > MAX_IDS)
    return { ok: false, error: `at most ${MAX_IDS} ids per request` };
  const seen = new Set();
  for (const part of parts) {
    if (!ID_RE.test(part)) return { ok: false, error: `invalid id: ${JSON.stringify(part.slice(0, 80))}` };
    seen.add(part);
  }
  return { ok: true, ids: [...seen].sort() };
}

/* CORS headers for a request Origin against the ALLOWED_ORIGIN env value
   (comma-separated allowlist). The origin is echoed only on an exact match
   (or an explicit "*" entry, which still echoes the concrete origin rather
   than "*"). No env / no match / no Origin => no allow-origin header.
   Vary: Origin is always set so caches key on it. */
export function corsHeaders(origin, allowedOriginEnv) {
  const headers = { vary: 'Origin' };
  if (!origin || !allowedOriginEnv) return headers;
  const allow = String(allowedOriginEnv).split(',').map((s) => s.trim()).filter(Boolean);
  if (allow.includes(origin) || allow.includes('*')) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-methods'] = 'GET, OPTIONS';
    headers['access-control-allow-headers'] = 'content-type';
    headers['access-control-max-age'] = '86400';
  }
  return headers;
}

/* Delay before the single retry. Exponential backoff from 250ms, honouring
   a Retry-After header (delta-seconds or HTTP-date) when it asks for a
   longer wait; always capped at MAX_RETRY_DELAY_MS so a hostile or broken
   upstream cannot stall the Worker. */
export function retryDelay(attempt, retryAfter, now = Date.now()) {
  let delay = 250 * 2 ** Math.max(0, attempt | 0);
  if (retryAfter != null && retryAfter !== '') {
    const secs = Number(retryAfter);
    const raMs = Number.isFinite(secs) ? secs * 1000
      : Date.parse(retryAfter) - now; // HTTP-date form; NaN if unparseable
    if (Number.isFinite(raMs)) delay = Math.max(delay, raMs);
  }
  return Math.min(Math.max(0, delay), MAX_RETRY_DELAY_MS);
}

/* Whitelist route table. routeFor(pathname, searchParams, env) returns
   {provider, upstream, cacheTtl, needsKey} for a proxied route,
   {provider:'self', health:true} for /api/health,
   {error, status:400} for a whitelisted route with invalid input,
   or null for anything not whitelisted. searchParams may be a
   URLSearchParams, a URL, a query string, or null. */
export function routeFor(pathname, searchParams, env = {}) {
  const params = searchParams instanceof URLSearchParams ? searchParams
    : searchParams instanceof URL ? searchParams.searchParams
    : new URLSearchParams(searchParams || '');
  switch (pathname) {
    case '/api/health':
      return { provider: 'self', health: true, cacheTtl: 0 };
    case '/api/markets': {
      const v = validateIds(params.get('ids'));
      if (!v.ok) return { provider: 'coingecko', error: v.error, status: 400 };
      return { provider: 'coingecko', needsKey: true, cacheTtl: 300,
        upstream: `${cgBase(env)}/coins/markets?vs_currency=usd&ids=${v.ids.join(',')}` +
          '&price_change_percentage=24h,7d,30d&sparkline=true&per_page=250' };
    }
    case '/api/categories':
      return { provider: 'coingecko', needsKey: true, cacheTtl: 900,
        upstream: `${cgBase(env)}/coins/categories` };
    case '/api/global':
      return { provider: 'coingecko', needsKey: true, cacheTtl: 300,
        upstream: `${cgBase(env)}/global` };
    case '/api/solana-pools':
      return { provider: 'geckoterminal', cacheTtl: 300,
        upstream: 'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1' };
    case '/api/defillama-chains':
      return { provider: 'defillama', cacheTtl: 900,
        upstream: 'https://api.llama.fi/v2/chains' };
    case '/api/fear-greed':
      return { provider: 'alternative-me', cacheTtl: 3600,
        upstream: 'https://api.alternative.me/fng/?limit=1' };
    default:
      return null;
  }
}
export const ROUTES = ['/api/health', '/api/markets', '/api/categories', '/api/global',
  '/api/solana-pools', '/api/defillama-chains', '/api/fear-greed'];

const hits = new Map(); // per-isolate soft limit; use CF rate limiting rules in prod
function rateLimited(ip, now) {
  if (hits.size > 5000) // bound memory: drop IPs with no recent hits
    for (const [k, v] of hits) if (!v.some((t) => now - t < 60000)) hits.delete(k);
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= RATE_LIMIT) { hits.set(ip, recent); return true; }
  recent.push(now); hits.set(ip, recent);
  return false;
}

function jsonResponse(status, obj, cors, extra = {}) {
  return new Response(JSON.stringify(obj), { status, headers: {
    'content-type': 'application/json', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', ...cors, ...extra } });
}
const errorResponse = (status, code, message, cors, extra) =>
  jsonResponse(status, { error: { code, message, status } }, cors, extra);

function health(env, cors) {
  // Provider configuration only — never secret values, lengths, or prefixes.
  return jsonResponse(200, {
    ok: true,
    routes: ROUTES,
    providers: {
      coingecko: { configured: true, key: env.COINGECKO_API_KEY ? 'set' : 'missing',
        plan: cgPlan(env), base: new URL(cgBase(env)).host },
      geckoterminal: { configured: true, key: 'not_required' },
      defillama: { configured: true, key: 'not_required' },
      'alternative-me': { configured: true, key: 'not_required' },
    },
    cors: { allowlist_configured: Boolean(env.ALLOWED_ORIGIN) },
  }, cors);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* One upstream GET with timeout; exactly one retry on 429/5xx (or a
   network/timeout failure) after retryDelay(). Returns the final Response,
   or throws the final network error. */
async function fetchUpstream(url, headers) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        const delay = retryDelay(attempt, res.headers.get('retry-after'));
        await res.text().catch(() => {}); // drain before retrying
        await sleep(delay);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt === 0) { await sleep(retryDelay(attempt, null)); continue; }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError; // unreachable, keeps control flow explicit
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const cors = corsHeaders(req.headers.get('origin'), env.ALLOWED_ORIGIN);

    if (req.method === 'OPTIONS') {
      return cors['access-control-allow-origin']
        ? new Response(null, { status: 204, headers: cors })
        : errorResponse(403, 'cors_origin_not_allowed', 'Origin is not on the allowlist', cors);
    }
    if (req.method !== 'GET')
      return errorResponse(405, 'method_not_allowed', 'Only GET is supported', cors,
        { allow: 'GET, OPTIONS' });

    const route = routeFor(url.pathname, url.searchParams, env);
    if (!route) return errorResponse(404, 'not_found', 'Unknown route', cors);
    if (route.health) return health(env, cors);
    if (route.error) return errorResponse(route.status || 400, 'invalid_input', route.error, cors);

    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (rateLimited(ip, Date.now()))
      return errorResponse(429, 'rate_limited', 'Too many requests, retry in a minute', cors,
        { 'retry-after': '60' });

    // Edge cache keyed on the canonical upstream URL (ids already deduped /
    // sorted, junk query params dropped). Cached copies carry no CORS
    // headers; the current request's CORS verdict is applied on serve.
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = new Request(route.upstream);
    if (cache) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const res = new Response(cached.body, cached);
        for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
        if (!cors['access-control-allow-origin'])
          res.headers.delete('access-control-allow-origin');
        res.headers.set('x-cache', 'hit');
        return res;
      }
    }

    const headers = { accept: 'application/json' };
    if (route.needsKey && env.COINGECKO_API_KEY)
      headers[env.COINGECKO_API_PLAN === 'demo'
        ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key'] = env.COINGECKO_API_KEY;

    let upstream;
    try {
      upstream = await fetchUpstream(route.upstream, headers);
    } catch (err) {
      const timedOut = err && err.name === 'AbortError';
      return errorResponse(timedOut ? 504 : 502,
        timedOut ? 'upstream_timeout' : 'upstream_unreachable',
        `Provider ${route.provider} ${timedOut ? 'timed out' : 'could not be reached'}`, cors);
    }

    const body = await upstream.text();
    if (!upstream.ok) {
      // Shaped error; raw upstream bodies are not forwarded (they can echo
      // request details) — status and a capped Retry-After are preserved.
      const extra = {};
      const ra = upstream.headers.get('retry-after');
      if (upstream.status === 429 && ra)
        extra['retry-after'] = String(Math.ceil(retryDelay(0, ra) / 1000));
      return errorResponse(upstream.status, 'upstream_error',
        `Provider ${route.provider} returned ${upstream.status}`, cors, extra);
    }

    const cacheControl = `public, max-age=${route.cacheTtl}, s-maxage=${route.cacheTtl}, stale-while-revalidate=60`;
    if (cache && ctx) {
      const stored = new Response(body, { status: 200, headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json',
        'cache-control': cacheControl, 'x-content-type-options': 'nosniff', vary: 'Origin' } });
      ctx.waitUntil(cache.put(cacheKey, stored));
    }
    return new Response(body, { status: 200, headers: {
      'content-type': upstream.headers.get('content-type') || 'application/json',
      'cache-control': cacheControl, 'x-content-type-options': 'nosniff',
      'x-cache': 'miss', ...cors } });
  },
};
