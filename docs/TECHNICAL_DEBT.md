# Technical Debt
| ID | Sev | Item | Plan |
|---|---|---|---|
| TD-1 | P1 | app.js single file ~850 lines, render functions coupled to DOM ids | Split modules post-hackathon; keep vanilla |
| TD-2 | P1 | History starts at first scheduled capture; C factor weak until then | 6h workflow accumulates; never backfill |
| TD-3 | P1 | V is turnover proxy, not acceleration | Rolling baseline once >=2 weeks history |
| TD-4 | P1 | O factor Unavailable (no on-chain provider/key) | Helius key or GeckoTerminal pool->narrative mapping with review |
| TD-5 | P2 | Taxonomy curated seed, manual review only | Candidate discovery + human review queue (DB design has fields) |
| TD-6 | P2 | Worker not deployed (wrangler unauthenticated on build VM) | Owner: wrangler login + secret put + deploy, set apiBase |
| TD-7 | P2 | DB designed not applied (no Supabase creds) | Apply migration when project exists; RLS policies in SQL |
| TD-8 | P2 | Coin logos hotlinked from CoinGecko CDN | onerror removal; self-host if licence allows |
| TD-9 | P3 | Wallet raw-tx signing may be rejected by some wallets | Memo copy fallback exists; test with real wallet (owner) |
| TD-10 | P3 | No E2E suite; nodriver QA scripts ad hoc in /tmp | Playwright post-hackathon |
