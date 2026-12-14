# Data Source Audit — checked 2026-12-14
States used in UI: Live / Partial / Snapshot·stale / Unavailable.
Every metric carries source + observation time in UI or data strip.

| Provider | Use | Auth | Rate limit | Licence/attribution | Status |
|---|---|---|---|---|---|
| CoinGecko `/coins/markets,categories,global` | prices, mcap, volume, 24h/7d/30d, sparkline, BTC/ETH benchmarks | none (public) / Analyst key via Worker secret (pro-api + x-cg-pro-api-key) | public: low, 429 observed risk; key: plan-based | attribution required, shown in footer/README | **Integrated, verified live** |
| GeckoTerminal trending pools | Solana pool reserve/volume/tx/age | none (public) | public limits; snapshot fetch sometimes truncated (IncompleteRead) | attribution shown | **Integrated, verified live** (browser); snapshot pools retained+labelled on failure |
| DeFiLlama `api.llama.fi/v2/chains` | Solana + all-chain TVL | none | free public API | open data, attribution in footer | **Integrated, verified live 2026-12-14** (Solana TVL $4.04B at capture) |
| Alternative.me Fear & Greed | market sentiment index | none | free public API | attribution in UI | **Integrated, verified live 2026-12-14** (7, Extreme Fear at capture) |
| GitHub API | dev activity | token optional (higher limits) | 60/h unauth, 5000/h auth (general knowledge, re-verify before use) | API terms | Not integrated — no narrative repo mapping yet |
| Helius | Solana on-chain | API key required | plan-based | commercial terms | **Not integrated** — no key; O factor Unavailable |
| Dune | on-chain SQL | API key required | plan-based | commercial terms | Not integrated — no key |
| LunarCrush | social | API key required | plan-based | commercial terms | Not integrated — social signals Unavailable |
| Santiment | social/on-chain | API key required | plan-based | commercial terms | Not integrated — no key |

Rules: never expose keys client-side; spaced requests; stop provider scope
on 429; timeout + graceful degradation to labelled snapshot; no scraping.
