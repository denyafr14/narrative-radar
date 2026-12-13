# KNOWN_ISSUES
| ID | Severity | Description | Workaround | Status |
|---|---|---|---|---|
| KI-1 | Medium | O factor missing (pools not narrative-mapped); coverage caps at 70-80% | Shown as missing, renormalized | Open, by design v1 |
| KI-2 | Medium | V is volume-intensity proxy, not acceleration; stablecoin turnover inflates Payments | Documented in methodology + UI | Open |
| KI-3 | Low | History is per-browser localStorage, not shared/persisted server-side | Labelled browser-collected | Open |
| KI-4 | Low | CoinGecko solana-ecosystem category returned null aggregates | Shown unavailable, not estimated | Open (upstream) |
| KI-5 | Medium | Wallet signAndSendTransaction with raw serialized tx may be rejected by some wallets | Honest error + memo shown for manual attestation; verify path independent | Open, untested with real wallet |
| KI-6 | Low | Public API rate limits may force snapshot mode | Stale badge + capture time shown | Mitigated |
| KI-7 | Info | No AI provider configured | Deterministic brief, clearly labelled | By design |
| KI-8 | Info | Demo video predates 2026-12-14 quality pass; UI changed materially | Re-record video from live site before submitting | Open |
| KI-9 | Low | Coin logos hotlink CoinGecko image CDN (small variant); slow/blocked CDN leaves a gap | onerror removes the img; name/symbol always shown | Mitigated |
