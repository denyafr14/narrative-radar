# SUBMISSION PACKAGE — Analytics, Data & Media (NOT SUBMITTED)
Status: prepared 2026-12-13, finalized 2026-12-14. Live app + public repo deployed with owner go.
Nothing has been submitted to Superteam Earn. Deadline 15 Dec 2026 23:59 UTC.
X thread posted by owner 2026-12-14: https://x.com/bapaknyalord/status/2132397538020049229
Listing: https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/

## Ready-to-paste fields
**Project name:** NARRATIVE RADAR

**One-line pitch:** See the narrative before the market sees it — an
evidence-driven terminal that scores 12 crypto narratives from live
CoinGecko data and proves its reports on Solana.

**Live app:** https://denyafr14.github.io/narrative-radar/
**Public repo:** https://github.com/denyafr14/narrative-radar
**Demo video:** https://x.com/bapaknyalord/status/2132397538020049229 (2:10, 1600x900, recorded 2026-12-14 from live UI, LIVE CoinGecko badge; attached to tweet 1 of the build-in-public thread, posted 2026-12-14)

**Description:** Most dashboards rank tokens; Narrative Radar ranks
narratives. It tracks 12 curated sectors (AI & Agents, DePIN, RWA, DeFi,
Meme, Gaming, L1, L2, Infra/Oracles, Payments & Stablecoins, Privacy,
Storage — 72 assets, every CoinGecko ID verified against live responses)
and computes an explainable momentum score (nr-v2: relative performance vs BTC,
stablecoin-excluded volume intensity and breadth, on-chain evidence
unavailable-and-labelled, consistency; Strength, Confidence and Coverage
reported separately; missing factors are
excluded with weights renormalized and coverage shown, never zero-filled).
Users see strongest/weakest narratives, breadth and contributors behind
each score, rule-based early signals with why-it-fired evidence, a
relative-strength rotation map, Solana DEX pool evidence, and a
deterministic structured brief. Every metric is labelled with source,
observation time and coverage; the UI states exactly which live path
served the data (keyed proxy, browser-direct public API, or bundled
snapshot with stale badge). Scores are ours, not CoinGecko fields, and are
descriptive, not trading signals.

**How CoinGecko data is used:** Core of the product. /coins/markets
(24h/7d/30d) drives performance, volume and breadth for all 72 assets;
 /coins/categories gives sector aggregates; /global gives market pulse;
 /search verified taxonomy IDs at build time. Live chain: optional
Cloudflare Worker proxy holding the Analyst key as a server-side secret
(pro-api + x-cg-pro-api-key), then browser-direct public API, then a
labelled real snapshot fallback. CoinGecko attributed in UI + README.
No API key in repo or client.

**How Solana is used:** Solana Intelligence (ecosystem assets + live
GeckoTerminal Solana trending pools) and on-chain report attestation:
canonical report JSON -> SHA-256 -> user-signed Solana Memo transaction
on Devnet; verification re-fetches the tx and compares memo + recomputed
hash. Wallet signing is user-only; no backend keys.

**Built during the hackathon:** Entire project built 13 Dec 2026 from the
owner's handoff kit, inside the 1-15 Dec window. Separate project from the
team's Consumer-track entry (one project, one track).

**Team on X:** @bapaknyalord

**Honest limitations:** On-chain factor O unavailable (coverage 70-80%);
V is a volume-intensity proxy, not rolling acceleration; shared history
starts at first scheduled snapshot (no backfill), localStorage fallback; brief is deterministic (no AI provider,
labelled); wallet-sign path untested with a real wallet (verify path is
real); keyed Worker proxy code ready but not yet deployed, live site
currently browser-direct + snapshot fallback, labelled. See KNOWN_ISSUES.md.

## Listing requirements checklist (checked 2026-12-13, rechecked 2026-12-14 against live listing)
- [x] Live app/demo link (GitHub Pages, verified rendering)
- [x] Public GitHub repo, README with setup + .env.example (no real keys),
      "How CoinGecko data is used" + Solana sections, screenshots
- [x] CoinGecko attribution in UI and README; scores labelled as ours
- [x] Secret scan before publishing (gitleaks + manual grep)
- [x] Demo video recorded <=3 min (2:10 final cut)
- [x] Demo video public link (X, posted 2026-12-14: https://x.com/bapaknyalord/status/2132397538020049229)
- [x] Build-in-public post on X tagging @coingecko_api and @superteam (same thread)
- [ ] Optional: deploy keyed Worker proxy + set NR_CONFIG.apiBase
- [ ] Final submit on Superteam Earn (owner only, before 15 Dec 23:59 UTC)
