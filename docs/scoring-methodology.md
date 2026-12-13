# Scoring Methodology — nr-v1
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
