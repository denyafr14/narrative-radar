# NARRATIVE RADAR
**See the narrative before the market sees it.**

- **Live app:** https://denyafr14.github.io/narrative-radar/
- **Repo:** https://github.com/denyafr14/narrative-radar
- Deployed 2026-12-13 (GitHub Pages, main branch root).

Evidence-driven crypto narrative intelligence for the Long Tail CoinGecko
hackathon (Analytics, Data & Media track), built during the hackathon
(1-15 Dec 2026). It scores 12 curated narratives (AI & Agents, DePIN, RWA,
DeFi, Meme, Gaming, L1, L2, Infra/Oracles, Payments & Stablecoins, Privacy,
Storage; 72 assets) from real CoinGecko data with an explainable momentum
score (nr-v2: relative performance vs BTC, stablecoin-excluded volume/
breadth, Strength != Confidence != Coverage, classification labels),
breadth/contribution analysis, grouped rule-based signals, Solana DEX
evidence (GeckoTerminal) + DeFiLlama TVL + Alternative.me Fear & Greed,
a deterministic structured brief, and Solana
Devnet report attestation (canonical JSON -> SHA-256 -> Memo).

Scores, bands, classifications and signals are computed by this project
(methodology `nr-v2`; `nr-v1` kept as baseline in code/tests), not
CoinGecko fields. Descriptive analytics only, not financial
advice.

![Narrative Radar overview](docs/screenshots/desktop-overview.png)
![Narrative discovery](docs/screenshots/desktop-discovery.png)

Deterministic insight lines, story paragraphs and What-to-watch strip explain each score from evidence only (no AI). Cards highlight a mid/small-cap "runner" (non-stable, volume ≥ $250k, cap < $1B or below narrative median) instead of always the largest bluechip; display-only, not part of the score. Mobile uses a bottom nav; hash deep-links land precisely per section.

## How CoinGecko data is used
- `/coins/markets` (price, market cap, 24h volume, 24h/7d/30d change) for
  the 72 taxonomy assets: performance, volume intensity and breadth factors.
- `/coins/categories` aggregates per narrative; `/global` for market pulse.
- `/search` was used at build time to verify every asset's CoinGecko ID
  (never ticker-only). Taxonomy is a labelled curated seed.
- Live chain, best first, always labelled in the UI with the path that
  actually served data: (1) configured proxy Worker (key server-side),
  (2) browser-direct public CoinGecko API (CORS verified 2026-12-13),
  (3) bundled real snapshot (`data/snapshot.json`, capture time shown,
  stale badge). Missing factors are excluded and weights renormalized;
  coverage is displayed. Data by [CoinGecko](https://www.coingecko.com),
  attributed in the UI footer and here. Solana pool data by
  [GeckoTerminal](https://www.geckoterminal.com).

## How Solana is used
- Solana Intelligence: Solana-ecosystem narrative assets plus live
  GeckoTerminal Solana trending pools (liquidity, volume, activity).
- On-chain report attestation: a report payload is canonically serialized,
  SHA-256 hashed in the browser, and attested via a user-signed Solana
  Memo transaction (`NARRATIVE_RADAR|V1|REPORT_ID|HASH`, Devnet).
  Verification re-fetches the transaction from Devnet RPC and compares the
  memo + recomputed hash. No backend signing, ever.

## Run locally
```bash
python3 server.py 8787        # static app + /api proxy (key from env only)
# open http://127.0.0.1:8787/
node --test tests/scoring.test.js tests/worker.test.js
python3 scripts/capture-snapshot.py   # refresh bundled real-data snapshot
```
No build step, no npm installs.

## Optional: keyed proxy (best live path)
The Analyst key belongs only in a Worker secret, never in this repo or the
browser. With the secret set, the Worker calls
`pro-api.coingecko.com` with `x-cg-pro-api-key`; without it, public base.
```bash
cd backend
npx wrangler login
npx wrangler secret put COINGECKO_API_KEY   # paste key at the prompt
npx wrangler deploy                          # narrative-radar-api
curl https://narrative-radar-api.leviabdul03.workers.dev/api/health
# {"ok":true,"key":"set"}
```
Then set `NR_CONFIG.apiBase` in `index.html` to the Worker URL and push;
the badge will read "LIVE via proxy". Status at deploy time (2026-12-13):
Worker code + `backend/wrangler.toml` ready, Worker itself not yet deployed
(wrangler not authenticated on the build machine, no key file present), so
the live site currently serves browser-direct public data with snapshot
fallback, labelled as such.

## Architecture
Static vanilla JS (`index.html`, `styles.css`, `app.js`) + shared scoring
engine (`lib/scoring.js`, browser + Node) + optional Cloudflare Worker
proxy (`backend/worker.js`, whitelisted routes, cache, rate limit,
`/api/health`). Deviation from the handoff kit's Next.js/Supabase/Netlify
stack is recorded honestly in `PROJECT_AUDIT.md`.
Methodology: `docs/scoring-methodology.md`. Audit: `docs/BASELINE_AUDIT.md`,
`docs/ARCHITECTURE_MAP.md`, `docs/DATA_SOURCE_AUDIT.md`,
`docs/TECHNICAL_DEBT.md`, `docs/IMPLEMENTATION_ROADMAP.md`,
`docs/DATABASE_DESIGN.md` (+ `db/migrations/0001_init.sql`, not applied).
Scheduled history: `.github/workflows/snapshot.yml` (6h) refreshes the
snapshot and appends `data/history.jsonl` — real observations only,
labelled with their start; no backfilled history. Design references (template inspiration + licenses): `docs/DESIGN_REFERENCES.md`. Limitations: `KNOWN_ISSUES.md`.
