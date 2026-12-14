# BUILD_PROGRESS
Updated: 2026-12-13
## Current phase
Local build complete + verified. Deploy/submission await user decisions.
## Completed
- [x] Repository audit (PROJECT_AUDIT.md, stack deviation recorded)
- [x] Foundation: static app, dark terminal UI, responsive
- [x] CoinGecko integration: public endpoints verified live; proxy (Worker + server.py); snapshot fallback
- [x] Taxonomy: 12 narratives, 72 assets, IDs verified live, curated-seed labelled
- [x] Narrative engine: nr-v1 scoring, renormalization, coverage, breadth
- [x] Signal engine: rule-based + lifecycle labels; rotation = relative strength
- [x] Solana: canonical report + SHA-256 + memo + Devnet verify-by-signature; wallet sign only on user click
- [x] Structured Brief: deterministic, AI-not-configured labelled
- [x] Brand assets: mark/wordmark/app-icon/favicon/mono/loader/empty/OG + guide
- [x] QA: unit tests, live-mode browser QA, desktop+mobile screenshots
- [ ] Deploy (user decision)  - [ ] Submission (user decision)
## Tests actually run
- `node --test tests/scoring.test.js` -> 9 pass, 0 fail (2026-12-13).
- Browser QA (nodriver, local server): LIVE via proxy, 12 cards, search "bonk" -> 1 card,
  brief + report generation OK, mobile 390px no horizontal overflow (390/390).
- Memo tx serialization sanity in Node: 196 bytes, header [1,0,1], memo program id 32 bytes.
## Blockers / credentials required
- Optional COINGECKO_API_KEY (server-side only) for higher rate limits.
- Deploy target + public repo + demo video + submission: user.

## Quality pass 2026-12-14 (user: improve web quality before submitting)
- [x] Mobile sticky chip nav + active-section highlight (IntersectionObserver), skip link,
      focus states, aria-live refresh status
- [x] Hero with radar sweep (prefers-reduced-motion respected), data-generated takeaway,
      ranked bars for all 12 narratives, KV data-status panel
- [x] Discovery cards: rank, band pill, P/V/B mini bars, 7d median-index sparkline
      (real CoinGecko sparkline_in_7d, median of normalized assets, display-only),
      top contributor with logo, empty state with clear button, polished compare
- [x] Detail: weighted component bars, breadth visual, KV metrics, sortable contributor
      table with logos + heat cells + CoinGecko links, localStorage history chart
- [x] Signals: severity chips, type filter with counts, evidence grid
- [x] Rotation: per-window percentile heatmap + rank + rank-change arrows + legend
- [x] Solana: pool age/FDV/GeckoTerminal links, asset logos + 30d
- [x] Brief: formatted sections + copy-to-clipboard; Reports: 3-step UI, copy hash/memo,
      verdict states
- [x] Skeletons, refresh spinner/disabled, live-failure banner with retry, OG/Twitter
      absolute meta + theme-color, footer repo link, contrast-raised muted text
- [x] Snapshot refreshed 2026-12-13T20:42Z with image + downsampled sparkline_7d (85 KB);
      GeckoTerminal snapshot fetch truncated again, prior pools retained + labelled
- Tests: `node --test tests/scoring.test.js` -> 12 pass, 0 fail (3 new: downsample,
  sparklineIndex, windowRanks).
- Browser QA (nodriver): LIVE direct, 12 cards + 12 sparklines, 25/25 coin logos loaded,
  search empty-state + clear OK, compare 2 narratives OK, signal filter OK, detail sort
  by mcap OK, brief + report (64-char hash, copy buttons) OK, rotation 36 heat cells,
  mobile 390px scrollWidth 390 (no overflow) with chip nav visible.
- NOTE: demo video recorded before this pass no longer matches the UI — re-record before submitting.

## Design pass v2 (2026-12-14, user: fonts/boxes must not look generic)
- [x] Template references studied on GitHub, licenses verified, inspiration-only
      (no copied code): docs/DESIGN_REFERENCES.md (shadcn-admin MIT, Tremor
      Apache-2.0, Tremor Blocks MIT, Gentelella MIT, apple-bento-grid MIT)
- [x] Typography: Space Grotesk display/numbers, Manrope body, JetBrains Mono
      eyebrows/labels; numbered section eyebrows 01-09; tabular numerals
- [x] Surfaces: blueprint grid + radial glows, gradient-border layered cards,
      inner highlight, deep shadow, 18px radius, hover lift/band glow
- [x] Bento overview (varied tile spans, per-tile accents), Tremor-style bar
      list for ranked narratives, strongest/weakest accent tiles
- [x] Narrative cards: SVG score-ring gauge, band accent edge, ghost rank
      watermark, gradient sparkline fill, boxed top-contributor row
- [x] Icon sidenav + active gradient pill, glass topbar, numbered mobile chips,
      signal icon chips, gradient buttons, input focus-ring glow
- Tests: `node --test tests/scoring.test.js` -> 12 pass, 0 fail.
- Browser QA (Chrome DevTools): fonts loaded (Space Grotesk + Manrope check
  true), 12 cards + 12 gauges, LIVE badge, mobile 390px scrollWidth 390.
- NOTE: demo video still records the old UI — re-record after design settles.

## Clean pass (2026-12-14, user: too much unnecessary text)
- [x] Visible words (rendered desktop, innerText): 3,057 -> 1,323 (-57%)
- [x] Hero/section subs cut; ranked/strongest/weakest name+score; data status,
      signal evidence, coverage, brief risks/limits, report how-it-works and
      methodology collapsed into <details>; cards trimmed to gauge/band/sparkline/
      P-V-B/one meta line/top contributor/coverage+missing chip
- [x] Detail/rotation/solana tables trimmed; short nav, badge, buttons, footer
- [x] Honesty labels kept visible: LIVE/snapshot+stale, coverage %, missing
      factor, deterministic-no-AI chip, not-financial-advice footer
- Tests: `node --test tests/scoring.test.js` -> 12 pass, 0 fail.
- Browser QA (nodriver): LIVE badge, 12 cards + 12 gauges, brief/report/search
  OK, mobile 390px scrollWidth 390.
- NOTE: demo video still records the old UI — re-record after design settles.

## Overhaul nr-v2 (2026-12-14, master build prompt, bounded honest version)
- [x] Phase 0 audit: docs/BASELINE_AUDIT, ARCHITECTURE_MAP, DATA_SOURCE_AUDIT,
      TECHNICAL_DEBT, IMPLEMENTATION_ROADMAP (P0 stablecoin distortion,
      non-relative P, conflated confidence, no CSP — all fixed below)
- [x] nr-v2 scoring (nr-v1 kept): P relative vs BTC, stablecoins excluded
      from P/B/V (Payments V 100->0, score 72.7->61.0 on 2026-12-13T23:58Z
      snapshot), low-liquidity excluded from breadth, Strength/Confidence/
      Coverage separate, classification Emerging..Declining, grouped signals
- [x] Providers: DeFiLlama TVL + Alternative.me Fear & Greed verified live,
      labelled Live/Partial/Snapshot-stale/Unavailable; key-required
      providers (Helius/Dune/LunarCrush/Santiment) NOT integrated, labelled
- [x] UX clean: discovery timeframe/class/mcap/breadth filters + confidence/
      rel-perf sort; detail why/counter + big 7d chart; overview emerging/
      weakening + F&G + aggregate breadth; rotation leadership note;
      Solana TVL + token/pool labels; brief/report counterevidence+v2
- [x] Worker hardened (validation, timeout, bounded retry, CORS allowlist,
      health provider status) + tests/worker.test.js; DB design + migration
      (NOT applied, no creds); snapshot workflow 6h + history.jsonl seeded
      with first real observation (no backfill); CSP + XSS pass;
      snapshot-first render
- Tests: scoring 18 + worker 5, all pass (see commit).
- Blocked: Supabase creds, Worker deploy (wrangler auth + key secret),
  social/on-chain provider keys, video re-record, final submit (owner).

## Audit improvement pass (2026-12-14, user brief 14:16 WIB)
- P0 nav: precise hash scroll (offset-aware, deep-link restore, active
  sidebar/chip/bottom-nav state, reduced-motion), detail click-through
  from Ranked/Emerging/Weakening/Discovery.
- P0 cards: deterministic 1-sentence insight per card (insightLine,
  unit-tested), footer chips, stronger hover; detail: story paragraph,
  classification reason, leading/weakening, stable share, factor
  explanations, interactive 7d chart tooltip; signals grouped cards
  with severity + helpful on-chain/social Unavailable panel.
- P1: compact hero (252px, Ranked in first viewport), What-to-watch
  strip, rank delta arrows; rotation bump chart 30d->7d->24h (relative
  strength, not capital flow); brief Watch items + Copy/Markdown/X
  templates; metric tooltips, AA contrast, mobile bottom nav + More
  sheet (<=720px). nr-v2 formula unchanged; O/social still Unavailable.
- Tests 25/25 (insight/reason/story/quick-insights added).

## Runner / degen highlight pass 2026-12-14
- [x] selectRunners() in lib/scoring.js (display-only, nr-v2 score unchanged):
      non-stable, non-low-liq, 24h volume >= $250k; tier 1 market cap < $1B,
      tier 2 below narrative median; ranked by selected timeframe change;
      fallback top performer flagged + labelled TOP, never RUNNER
- [x] Discovery card RUNNER chip (follows 24h/7d/30d selector) with cap + 24h;
      Detail Runners top-3 with cap/volume; compare + brief mention runner
- [x] Refresh keeps stale data visible under shimmer (aria-busy), badge restored on error
- [x] On-chain/social unavailable panels split with unlock context; touch targets >=44px
- Tests: 31 pass (6 new runner edge cases incl. real-snapshot all-narrative check)
