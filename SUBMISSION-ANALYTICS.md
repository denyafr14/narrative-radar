# SUBMISSION DRAFT — Analytics, Data & Media (NOT SUBMITTED)
Status: draft prepared 2026-12-13. Nothing deployed, published, or submitted.
Deadline: 15 Dec 2026 23:59 UTC. Decisions needed from owner: deploy target,
public repo, demo video, final submit.
## Project
NARRATIVE RADAR — See the narrative before the market sees it.
## What it does
Scores 12 crypto narratives (72 verified CoinGecko assets) with explainable
momentum (nr-v1: P/V/B/O/C, missing-factor renormalization + coverage),
breadth and contributor analysis, rule-based early signals with
why-it-fired evidence, relative-strength rotation map, Solana intelligence
(taxonomy assets + GeckoTerminal trending pools), deterministic structured
brief (AI provider not configured, labelled), and Solana Devnet report
attestation (canonical JSON, SHA-256, Memo, verify-by-signature).
## CoinGecko usage
/coins/markets (24h/7d/30d), /coins/categories, /global, /search for ID
verification. Public endpoints verified live; server-side proxy keeps any
key off the client; bundled snapshot fallback with stale labelling.
Attribution in UI footer + README.
## Solana usage
Memo attestation of report hash on Devnet, user-signed only; verification
re-fetches the transaction and compares memo + recomputed hash.
## Honest limitations
O factor missing in v1 (coverage 70-80%); V is volume-intensity proxy;
history is per-browser; no AI provider; wallet-sign path untested with a
real wallet. See KNOWN_ISSUES.md.
## Checklist before submit
- [ ] Deploy static app (+ optional Worker proxy) and verify live URL
- [ ] Public GitHub repo, no secrets (scan), README + screenshots
- [ ] Demo video <=3 min (docs/demo-script.md), real data only
- [ ] Re-check official rules/deadline; submit (owner only)
