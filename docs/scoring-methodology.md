# Scoring Methodology — nr-v2 (current) + nr-v1 (baseline)

## nr-v2
`Strength S = 0.25P + 0.25V + 0.20B + 0.20O + 0.10C`, factors 0-100.
Three separate outputs, never interchangeable:
- **Strength** = S above (band labels as v1).
- **Coverage** = % of factor weight available; missing excluded + renormalized;
  <40% -> no score. Typical 70% (P+V+B), 80% with C. O is Unavailable
  (no on-chain provider integrated), never zero.
- **Confidence** 0-100 = 50% coverage + 20% constituent count (cap 8 eligible)
  + 15% freshness (<=1h:100, <=6h:85, <=24h:65, <=72h:40, else 20)
  + 15% dispersion (clamp(100 - 4*IQR of eligible 7d changes)).
  Confidence says how much to trust S, not how strong the narrative is.

### Factors
- **P** = percentile across 12 narratives of **relative 7d performance**:
  median eligible-asset 7d change minus BTC 7d change (benchmark fetched as
  a non-member). Median + percentile = outlier-resistant; winsorize helper
  available for raw series.
- **V** = percentile of **turnover ex-stablecoin** = sum(volume)/sum(mcap)
  over eligible (non-stablecoin) assets. Still a proxy, not acceleration
  (needs rolling baseline from scheduled history).
- **B** = breadth = % of eligible, liquid assets rising 24h. Stablecoins
  excluded; low-liquidity assets (24h volume < 0.1% of market cap) flagged
  `low-liq` in Detail and excluded from the breadth denominator only.
- **O** = Unavailable. **C** = consistency over shared scheduled history
  (data/history.jsonl) when present, else browser observations; missing <2.

### Stablecoin distortion fix (real snapshot 2026-12-13T23:58Z)
Payments & Stablecoins: stablecoins were 97.5% of narrative volume.
Turnover 10.44% (incl.) -> 1.37% (ex-stable); V percentile 100 -> 0;
breadth 50% -> 100% (XRP/XLM/HBAR only); P 64 -> 91 (relative vs BTC);
score nr-v1 72.7 -> nr-v2 61.0, classification Strong, confidence 70.
Stablecoin share is still reported (Detail counterevidence, brief).

### Classification
From strength + trend (24h percentile - 30d percentile of median change):
Insufficient Data (no score/coverage<40); Emerging (45<=S<68, trend>=25,
breadth>=50); Accelerating (S>=55, trend>=15); Declining (S<40);
Weakening (trend<=-20 and S<62, or trend<=-35 and S<70);
Strong (S>=60); else Stable. Band label retained in code/report.

### Signals v2
Grouped momentum / volume / breadth / anomaly, each with assets, source,
detected_at, confidence, coverage. On-chain and social signals are
**Unavailable** (no provider/key) and labelled as such, never generated.

### Providers (v2)
CoinGecko markets/categories/global (core, BTC/ETH benchmarks);
GeckoTerminal Solana pools; DeFiLlama `api.llama.fi/v2/chains` (Solana +
all-chain TVL, free, verified live 2026-12-14); Alternative.me Fear &
Greed (free, verified live). States: Live / Partial / Snapshot-stale /
Unavailable, always labelled. See docs/DATA_SOURCE_AUDIT.md.

---
# nr-v1 (baseline, kept in code/tests)
`S = 0.25P + 0.25V + 0.20B + 0.20O + 0.10C`, each factor 0-100.
Bands: 0-19 Very Weak, 20-39 Weak, 40-59 Neutral, 60-74 Strong,
75-89 Very Strong, 90-100 Exceptional (descriptive labels, not signals).
## Factor definitions (exact, from available fields)
- **P** = percentile rank across the 12 narratives of the **median** member-asset
  7d price change (`price_change_percentage_7d_in_currency`). Median + percentile
  = outlier-resistant; a single +400% asset cannot dominate.
- **V** = percentile rank of **volume intensity** = Σ `total_volume` / Σ `market_cap`
  over unique member assets. This is a *proxy*: true volume acceleration needs a
  rolling baseline from repeated snapshots, which a single capture cannot provide.
  Known distortion: stablecoin turnover inflates Payments & Stablecoins V.
- **B** = breadth = % of member assets with valid 24h change that are rising.
- **O** = on-chain evidence. **Missing in v1**: GeckoTerminal Solana pools are
  displayed but not reliably mappable to narratives, so O is excluded, never zero.
- **C** = consistency = clamp(100 - 2*sd(scores), 0, 100) over browser-collected
  observations (localStorage). Missing until >=2 observations exist.
## Missing data
Missing factors are excluded and remaining weights renormalized.
Coverage = sum of available weights (%). Reliability: >=80 high, >=60 medium,
>=40 low, <40 score unavailable. Typical v1 coverage: 70% (P+V+B), 80% with C.
## Aggregation
Unique CoinGecko IDs per narrative (duplicates prevented); multi-membership
across narratives allowed (e.g. RENDER in AI + DePIN). Market cap/volume are
sums over unique members; performance/breadth are median/% statistics.
Confidence is editorial metadata shown in Detail; it does not weight v1 scores.
## Signals
Rule-based (broad strength, volume-led narrow, broad advance, weakening,
possible turn) with why-it-fired evidence and single-observation lifecycle
label until history exists. Rotation = relative strength, never "capital flow".

## Sparkline index (display only, added 2026-12-13 quality pass)

Each discovery/detail card shows a 7d narrative index: every tracked asset's
CoinGecko `sparkline_in_7d.price` series is resampled to 28 points, normalized
to 100 at its first point, and the per-point **median** across the narrative's
assets is drawn (median, so one outlier asset cannot dominate). The bundled
snapshot stores the downsampled 28-point series per asset (`sparkline_7d`).
The index is a visual aid only and is **not** an input to the nr-v1 score.
