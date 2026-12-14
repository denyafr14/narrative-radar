# Baseline Audit — 2026-12-14 (pre-overhaul state, commit 7f76d46)

## Actual stack (inspected, not assumed)
Vanilla JS static app (`index.html`, `styles.css`, `app.js` ~700 lines),
shared scoring engine `lib/scoring.js` (browser + Node), optional Cloudflare
Worker proxy `backend/worker.js` (not deployed), local `server.py` proxy,
GitHub Pages hosting (main/root), no build step, no npm dependencies,
no database. Taxonomy: 12 narratives, 72 verified CoinGecko assets.
Tests: `node --test tests/scoring.test.js` (12 tests at baseline).

Deviation from handoff kit (Next.js/Supabase/Netlify) stands: no Supabase/
Netlify credentials, deadline 15 Dec 2026 23:59 UTC, static+Worker pattern
already proven live. Framework migration would add risk, zero user value
before deadline. Revisit post-hackathon (see IMPLEMENTATION_ROADMAP).

## Prioritized issues found
### P0 — correctness / data integrity
1. Stablecoin distortion: Payments V percentile 100 from stablecoin turnover
   (97.5% of narrative volume); breadth diluted by ~0% stable moves. FIXED nr-v2.
2. Performance not relative: P ranked raw median 7d in a falling/rising
   market. FIXED nr-v2 (vs BTC benchmark).
3. Strength/conflated reliability: coverage doubled as confidence. FIXED nr-v2.
4. No CSP; inline script + inline `onerror` handler. FIXED (CSP meta,
   config.js, delegated img-error handler).
### P1 — major product/architecture
5. No shared history (per-browser localStorage only) -> scheduled snapshot
   workflow + `data/history.jsonl` (starts at first capture, no backfill).
6. Single provider family (CoinGecko/GeckoTerminal) -> DeFiLlama TVL +
   Alternative.me Fear & Greed added (free, verified live 2026-12-14).
7. Worker proxy: silent id rewriting, no timeout/retry, CORS `*` default.
   Hardened (validation, timeout, bounded retry, allowlist CORS, health).
8. No DB schema/migrations -> design + SQL added, NOT applied (no creds).
9. Signals ungrouped, no source/reliability fields -> signalsV2 grouped.
### P2 — usability/performance
10. Discovery: no timeframe/class/mcap/breadth filters -> added.
11. Detail: no why/counterevidence, small sparkline only -> added + big chart.
12. Load blocked on live fetch chain -> snapshot-first render, live upgrade.
13. Word count 1,306 visible words must stay near that (clean UI rule).
### P3 — enhancements
14. Social/on-chain providers (keys required) — labelled Unavailable.
15. AI brief provider — deterministic brief, labelled, by design.
16. Wallet-sign path untested with real wallet (verify path is real).

## Security baseline
No secrets in repo (gitleaks clean, re-run each pass). API key only ever in
Worker secret / server env. innerHTML interpolations escape API strings via
`esc()`; numeric fields formatted. External links `rel="noopener"`.
No dependencies to audit. Wallet signing user-only, Devnet, on click.
