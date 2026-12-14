# Architecture Map
```
Browser (GitHub Pages, static)
  index.html + config.js + styles.css + app.js + lib/scoring.js
  data/taxonomy.json (curated seed, stablecoin flags)
  data/snapshot.json (real capture, labelled stale when served)
  data/history.jsonl (scheduled observations, append-only)
        |  live chain, labelled by path that served data
        +--> (1) Worker proxy backend/worker.js [optional, key in secret]
        +--> (2) browser-direct public APIs (CoinGecko, GeckoTerminal,
        |        DeFiLlama, Alternative.me)
        +--> (3) bundled snapshot (Snapshot · stale badge)
Local: server.py (static + /api proxy, key from env only)
Capture: scripts/capture-snapshot.py -> snapshot+taxonomy
         scripts/append-history.mjs -> history.jsonl (nr-v2 scores)
CI: .github/workflows/snapshot.yml (6h cron + dispatch, commit if changed)
DB (designed, not applied): docs/DATABASE_DESIGN.md, db/migrations/0001_init.sql
Reports: canonical JSON -> SHA-256 (browser) -> Solana Devnet Memo (user-signed)
         -> verify by re-fetching tx (api.devnet.solana.com)
```
Scoring: `lib/scoring.js` nr-v1 baseline + nr-v2 default, shared browser/Node,
unit-tested. State: in-memory META/SCORED + localStorage history fallback.
No routing (single page, anchor sections, IntersectionObserver nav).
