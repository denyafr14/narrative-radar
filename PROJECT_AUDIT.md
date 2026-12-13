# PROJECT_AUDIT — NARRATIVE RADAR (2026-12-13)
## Repository
- Greenfield: handoff kit only (prompts/docs/templates), no existing app/code.
- Separate from Still Alive? (Consumer entry) — that project untouched.
- Deadline: Long Tail Analytics, Data & Media track, 15 Dec 2026 23:59 UTC (~2.5 days).
## Environment
- No Supabase, Netlify, CoinGecko-key, or AI credentials available to this build.
  (Presence checked by task brief; no secret values read or printed.)
- CoinGecko free Analyst claim deadline was 12 Dec 2026 — access NOT assumed.
- Verified live 2026-12-13: public api.coingecko.com /ping, /coins/categories,
  /coins/markets, /global, /search all HTTP 200 without a key;
  api.geckoterminal.com Solana trending_pools HTTP 200.
## Deviation from kit stack (honest record)
Kit asks Next.js + TypeScript + Supabase + Netlify + Tailwind/shadcn.
**Not used.** Reason: no credentials for Supabase/Netlify, ~2.5-day deadline,
and a proven static pattern from the sibling project. Delivered instead:
static vanilla-JS app (no build step) + optional Cloudflare Worker proxy
(backend/worker.js, key from Worker secret) + local stdlib server.py proxy
(key from environment only) + bundled real-data snapshot fallback +
localStorage observation history instead of Postgres snapshots.
Consequences: no multi-user persistence, no RLS (no DB), history is
per-browser, deploy target is any static host + optional Worker.
## Risks / blockers
- Public CoinGecko rate limits: spaced requests, snapshot fallback, 429 = stop.
- Deploy, repo publication, video, submission = user decisions (not done here).
