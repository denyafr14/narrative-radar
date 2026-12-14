#!/usr/bin/env python3
"""Capture a real CoinGecko snapshot + verify taxonomy seed IDs against live responses.
No API key is used or read. Public endpoints only, spaced requests, stops on 429.
Writes data/taxonomy.json (only IDs verified in the live markets response) and
data/snapshot.json (normalized values exactly as returned)."""
import json, time, urllib.request, urllib.error, datetime, os, sys

BASE = "https://api.coingecko.com/api/v3"
ROOT = os.path.join(os.path.dirname(__file__), "..")
UA = {"User-Agent": "NarrativeRadar/0.1 (hackathon analytics; public API)"}

# Curated seed candidates: (coingecko_id_candidate, expected_symbol, confidence, rationale)
# An ID is kept ONLY if the live /coins/markets response returns it with matching symbol.
NARRATIVES = [
 ("ai-agents","AI & AI Agents","artificial-intelligence","Compute, models and autonomous agents on-chain.",[
   ("bittensor","tao",0.95,"Decentralized ML network; flagship AI narrative asset."),
   ("fetch-ai","fet",0.9,"Artificial Superintelligence Alliance token (FET)."),
   ("render-token","render",0.85,"GPU rendering network, also DePIN."),
   ("near","near",0.6,"L1 positioning around AI / user-owned AI."),
   ("ocean-protocol","ocean",0.8,"Data marketplace for AI."),
   ("singularitynet","agix",0.8,"Decentralized AI services marketplace."),
   ("virtual-protocol","virtual",0.85,"AI agent launchpad/economy.")]),
 ("depin","DePIN","depin","Decentralized physical infrastructure networks.",[
   ("helium","hnt",0.95,"Wireless DePIN network."),
   ("render-token","render",0.9,"Distributed GPU compute."),
   ("iota","iota",0.55,"IoT-oriented ledger (seed candidate from kit)."),
   ("hivemapper","honey",0.9,"Decentralized mapping network."),
   ("filecoin","fil",0.8,"Decentralized storage network, also Storage."),
   ("arweave","ar",0.8,"Permanent storage network, also Storage."),
   ("grass","grass",0.85,"Bandwidth-sharing DePIN.")]),
 ("rwa","RWA","real-world-assets-rwa","Tokenized real-world assets and credit.",[
   ("ondo-finance","ondo",0.95,"Tokenized treasuries / RWA issuer."),
   ("centrifuge","cfg",0.9,"Real-world credit tokenization."),
   ("polymesh","polyx",0.85,"Regulated securities chain."),
   ("syrup","syrup",0.85,"On-chain private credit."),
   ("goldfinch","gfi",0.8,"Decentralized credit protocol."),
   ("reserve-rights-token","rsr",0.6,"Asset-backed stablecoin governance.")]),
 ("defi","DeFi","decentralized-finance-defi","Decentralized exchanges, lending and yield.",[
   ("uniswap","uni",0.95,"Largest DEX governance token."),
   ("aave","aave",0.95,"Lending protocol."),
   ("jupiter-exchange-solana","jup",0.95,"Solana DEX aggregator."),
   ("lido-dao","ldo",0.9,"Liquid staking."),
   ("curve-dao-token","crv",0.9,"Stablecoin AMM."),
   ("raydium","ray",0.9,"Solana AMM/DEX.")]),
 ("meme","Meme Economy","meme-token","Attention-driven meme assets.",[
   ("dogecoin","doge",0.95,"Original meme asset."),
   ("bonk","bonk",0.95,"Solana meme asset."),
   ("dogwifcoin","wif",0.95,"Solana meme asset."),
   ("pepe","pepe",0.95,"Ethereum meme asset."),
   ("shiba-inu","shib",0.9,"Meme ecosystem token."),
   ("popcat","popcat",0.9,"Solana meme asset.")]),
 ("gaming","Gaming & Metaverse","gaming","On-chain games and virtual worlds.",[
   ("immutable-x","imx",0.95,"Gaming L2 / NFT infrastructure."),
   ("gala","gala",0.9,"Gaming ecosystem."),
   ("beam-2","beam",0.85,"Gaming network (Beam)."),
   ("ronin","ron",0.9,"Gaming sidechain (Axie)."),
   ("the-sandbox","sand",0.9,"Metaverse platform."),
   ("decentraland","mana",0.9,"Virtual world."),
   ("axie-infinity","axs",0.9,"Play-to-earn game.")]),
 ("layer1","Layer 1 Ecosystems","layer-1","Base-layer smart-contract platforms.",[
   ("solana","sol",0.95,"Solana L1."),
   ("avalanche-2","avax",0.95,"Avalanche L1."),
   ("sui","sui",0.95,"Sui L1."),
   ("near","near",0.9,"NEAR L1, also AI."),
   ("cardano","ada",0.9,"Cardano L1."),
   ("polkadot","dot",0.85,"Polkadot relay chain."),
   ("aptos","apt",0.9,"Aptos L1.")]),
 ("layer2","Layer 2 & Scaling","layer-2","Rollups and scaling layers.",[
   ("arbitrum","arb",0.95,"Ethereum L2 rollup."),
   ("optimism","op",0.95,"Ethereum L2 rollup."),
   ("polygon-ecosystem-token","pol",0.9,"Polygon ecosystem token."),
   ("starknet","strk",0.9,"ZK rollup."),
   ("zksync","zk",0.9,"ZK rollup."),
   ("immutable-x","imx",0.7,"Gaming-focused L2, also Gaming."),
   ("mantle","mnt",0.85,"Modular L2.")]),
 ("infra-oracles","Infrastructure & Oracles","oracle","Oracles, indexing and cross-chain infra.",[
   ("chainlink","link",0.95,"Oracle network."),
   ("pyth-network","pyth",0.95,"Solana-native oracle network."),
   ("api3","api3",0.9,"First-party oracle network."),
   ("the-graph","grt",0.85,"Indexing protocol."),
   ("band-protocol","band",0.9,"Oracle network."),
   ("wormhole","w",0.8,"Cross-chain messaging.")]),
 ("payments","Payments & Stablecoins","stablecoins","Payment rails and stable value.",[
   ("ripple","xrp",0.85,"Cross-border payments asset."),
   ("stellar","xlm",0.85,"Payments network."),
   ("tether","usdt",0.95,"Largest USD stablecoin."),
   ("usd-coin","usdc",0.95,"USD stablecoin."),
   ("dai","dai",0.9,"Decentralized stablecoin."),
   ("hedera-hashgraph","hbar",0.6,"Enterprise DLT / payments.")]),
 ("privacy","Privacy","privacy-coins","Privacy-preserving assets and protocols.",[
   ("monero","xmr",0.95,"Privacy coin."),
   ("zcash","zec",0.95,"Shielded transactions."),
   ("oasis-network","rose",0.75,"Confidential compute L1."),
   ("secret","scrt",0.85,"Confidential smart contracts."),
   ("railgun","rail",0.85,"On-chain privacy system."),
   ("tornado-cash","torn",0.8,"Privacy mixer governance.")]),
 ("storage","Decentralized Storage","storage","Decentralized file storage networks.",[
   ("filecoin","fil",0.95,"Storage network."),
   ("arweave","ar",0.95,"Permanent storage."),
   ("storj","storj",0.9,"Decentralized cloud storage."),
   ("siacoin","sc",0.9,"Storage marketplace."),
   ("bittorrent","btt",0.6,"P2P file-sharing token."),
   ("swarm-bzz","bzz",0.8,"Ethereum Swarm storage.")]),
]

def get(path):
    req = urllib.request.Request(BASE + path, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        if e.code == 429:
            print("429 rate limited on", path, "- stopping provider scope"); sys.exit(2)
        return e.code, None

def main():
    ids = sorted({c[0] for _,_,_,_,cs in NARRATIVES for c in cs} | {"bitcoin","ethereum"})  # benchmarks, not members
    print("candidate ids:", len(ids))
    captured = datetime.datetime.now(datetime.timezone.utc).isoformat()
    url_markets = ("/coins/markets?vs_currency=usd&ids=" + ",".join(ids) +
                   "&price_change_percentage=24h,7d,30d&sparkline=true&per_page=250")
    status, markets = get(url_markets)
    print("markets", status, len(markets) if markets else 0)
    if status != 200 or not markets: sys.exit("markets failed")
    time.sleep(7)
    status, cats = get("/coins/categories")
    print("categories", status, len(cats) if cats else 0)
    time.sleep(7)
    status, glob = get("/global")
    print("global", status)
    time.sleep(7)
    pools = None
    try:
        req = urllib.request.Request(
            "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1", headers=UA)
        with urllib.request.urlopen(req, timeout=30) as r:
            gt = json.loads(r.read().decode())
        pools = {"source": "GeckoTerminal public API",
                 "captured_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                 "pools": [{"name": p["attributes"].get("name"), "address": p["attributes"].get("address"),
                            "reserve_in_usd": p["attributes"].get("reserve_in_usd"),
                            "fdv_usd": p["attributes"].get("fdv_usd"),
                            "pool_created_at": p["attributes"].get("pool_created_at"),
                            "volume_usd_h24": (p["attributes"].get("volume_usd") or {}).get("h24"),
                            "price_change_h24": (p["attributes"].get("price_change_percentage") or {}).get("h24"),
                            "transactions_h24": (p["attributes"].get("transactions") or {}).get("h24")}
                           for p in gt.get("data", [])[:10]]}
        print("geckoterminal pools", len(pools["pools"]))
    except Exception as e:
        print("geckoterminal failed (snapshot pools omitted):", e)

    # Free providers (verified live 2026-12-14, no key): DeFiLlama chains TVL
    # + Alternative.me Fear & Greed. Failure keeps prior snapshot values.
    old = {}
    try:
        with open(os.path.join(ROOT,"data","snapshot.json")) as f: old = json.load(f)
    except Exception: pass
    if not pools: pools = old.get("solana_trending_pools")
    defillama = old.get("defillama"); fear_greed = old.get("fear_greed")
    for name, url in (("defillama","https://api.llama.fi/v2/chains"),
                      ("fear_greed","https://api.alternative.me/fng/?limit=1")):
        time.sleep(3)
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.loads(r.read().decode())
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            if name == "defillama":
                sol = next((c for c in d if c.get("name") == "Solana"), None)
                defillama = {"source":"DeFiLlama api.llama.fi/v2/chains","captured_at":now,
                    "solana_tvl_usd": sol.get("tvl") if sol else None,
                    "total_chain_tvl_usd": sum(c.get("tvl") or 0 for c in d),
                    "chains": len(d)}
                print("defillama solana tvl", defillama["solana_tvl_usd"])
            else:
                row = (d.get("data") or [{}])[0]
                fear_greed = {"source":"Alternative.me Fear & Greed Index","captured_at":now,
                    "value": int(row["value"]), "classification": row.get("value_classification"),
                    "timestamp": int(row["timestamp"])}
                print("fear_greed", fear_greed["value"], fear_greed["classification"])
        except Exception as e:
            print(name, "failed (prior snapshot values retained):", e)

    by_id = {m["id"]: m for m in markets}
    reviewed = captured[:10]
    taxonomy, excluded = [], []
    for slug, name, cat, desc, cands in NARRATIVES:
        members, seen = [], set()
        for cid, sym, conf, why in cands:
            m = by_id.get(cid)
            if not m or (m.get("symbol") or "").lower() != sym:
                excluded.append({"narrative": slug, "candidate_id": cid, "expected_symbol": sym,
                                 "reason": "not returned by live /coins/markets with matching symbol"})
                continue
            if cid in seen: continue
            seen.add(cid)
            members.append({"coingecko_id": cid, "symbol": m["symbol"], "name": m["name"],
                **({"stablecoin": True} if cid in ("tether","usd-coin","dai") else {}),
                "membership_type": "core" if conf >= 0.85 else "adjacent",
                "classification_source": "curated seed (kit prompts/02 + editor extension), ID verified against live CoinGecko /coins/markets",
                "confidence": conf, "rationale": why, "active": True, "reviewed_at": reviewed})
        taxonomy.append({"slug": slug, "name": name, "description": desc,
                         "coingecko_category_id": cat, "assets": members})
        print(slug, len(members), "/", len(cands))
    print("excluded:", json.dumps(excluded))

    cat_ids = {n["coingecko_category_id"] for n in taxonomy} | {"solana-ecosystem"}
    cat_out = {}
    for c in (cats or []):
        if c["id"] in cat_ids:
            cat_out[c["id"]] = {k: c.get(k) for k in
                ("id","name","market_cap","market_cap_change_24h","volume_24h","updated_at","top_3_coins_id")}
    def downsample(xs, n=28):
        xs = [x for x in (xs or []) if isinstance(x, (int, float))]
        if len(xs) <= n: return xs
        return [xs[round(i * (len(xs) - 1) / (n - 1))] for i in range(n)]
    assets = {}
    for cid, m in by_id.items():
        assets[cid] = {k: m.get(k) for k in
            ("id","symbol","name","image","current_price","market_cap","market_cap_rank","total_volume",
             "price_change_percentage_24h_in_currency","price_change_percentage_7d_in_currency",
             "price_change_percentage_30d_in_currency","ath_change_percentage","last_updated")}
        # 7d sparkline downsampled to 28 points: narrative index is computed
        # client-side as median of per-asset normalized series (see lib/scoring.js)
        assets[cid]["sparkline_7d"] = [round(x, 10) for x in
            downsample((m.get("sparkline_in_7d") or {}).get("price"))]
    g = (glob or {}).get("data", {})
    snapshot = {
      "captured_at": captured, "source": "CoinGecko public API (no key)",
      "source_urls": [BASE+url_markets, BASE+"/coins/categories", BASE+"/global"],
      "methodology_version": "nr-v2",
      "benchmarks": ["bitcoin","ethereum"],
      "defillama": defillama, "fear_greed": fear_greed,
      "global": {k: g.get(k) for k in ("active_cryptocurrencies","markets","total_market_cap",
                 "total_volume","market_cap_percentage","market_cap_change_percentage_24h_usd","updated_at")},
      "categories": cat_out, "assets": assets, "solana_trending_pools": pools}
    tax_doc = {"version": "taxonomy-v1", "label": "Curated seed taxonomy — editorial classification, not objective fact",
               "reviewed_at": reviewed, "narratives": taxonomy, "excluded_candidates": excluded}
    with open(os.path.join(ROOT,"data","taxonomy.json"),"w") as f: json.dump(tax_doc,f,indent=1)
    with open(os.path.join(ROOT,"data","snapshot.json"),"w") as f: json.dump(snapshot,f,indent=1)
    print("assets in snapshot:", len(assets), "categories:", len(cat_out), "captured_at:", captured)

if __name__ == "__main__":
    main()
