# NARRATIVE RADAR
**See the narrative before the market sees it.**
Evidence-driven crypto narrative intelligence for the Long Tail CoinGecko
hackathon (Analytics, Data & Media track). It scores 12 curated narratives
(AI & Agents, DePIN, RWA, DeFi, Meme, Gaming, L1, L2, Infra/Oracles,
Payments & Stablecoins, Privacy, Storage) from real CoinGecko data with an
explainable momentum score, breadth/contribution analysis, rule-based early
signals, Solana DEX evidence (GeckoTerminal), a deterministic structured
brief, and Solana Devnet report attestation (canonical JSON -> SHA-256 -> Memo).
## Run locally
```bash
python3 server.py 8787        # static app + /api proxy (key from env only)
# open http://127.0.0.1:8787/
node --test tests/scoring.test.js
python3 scripts/capture-snapshot.py   # refresh bundled real-data snapshot
```
No build step, no npm installs. Without the proxy the app falls back to the
bundled snapshot, labelled with capture time + stale badge.
## Architecture
Static vanilla JS (`index.html`, `styles.css`, `app.js`) + shared scoring
engine (`lib/scoring.js`, browser + Node) + optional Cloudflare Worker proxy
(`backend/worker.js`, key in Worker secret, whitelisted routes, cache,
rate limit). Deviation from the kit's Next.js/Supabase/Netlify stack is
recorded honestly in `PROJECT_AUDIT.md`.
## Data & attribution
Market data by [CoinGecko](https://www.coingecko.com) (public API verified
live 2026-12-13; optional server-side key for higher limits). Solana pool
data by [GeckoTerminal](https://www.geckoterminal.com). Taxonomy is a
curated seed; every CoinGecko ID was verified against live responses.
Methodology: `docs/scoring-methodology.md`. Limitations: `KNOWN_ISSUES.md`.
Descriptive analytics only — not financial advice.
