#!/usr/bin/env python3
"""Local dev server: static files + optional CoinGecko proxy.
Key (if any) is read from environment COINGECKO_API_KEY only, never logged.
Without a key it proxies the public endpoints; the app also works fully
offline from data/snapshot.json. Usage: python3 server.py [port]"""
import http.server, os, sys, urllib.request, urllib.error, urllib.parse

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
ROOT = os.path.dirname(os.path.abspath(__file__))
ROUTES = {
    "/api/markets": lambda q: "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids="
        + urllib.parse.quote(q.get("ids", [""])[0][:4000])
        + "&price_change_percentage=24h,7d,30d&sparkline=true&per_page=250",
    "/api/categories": lambda q: "https://api.coingecko.com/api/v3/coins/categories",
    "/api/global": lambda q: "https://api.coingecko.com/api/v3/global",
    "/api/solana-pools": lambda q: "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1",
    "/api/defillama-chains": lambda q: "https://api.llama.fi/v2/chains",
    "/api/fear-greed": lambda q: "https://api.alternative.me/fng/?limit=1",
}

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path in ROUTES:
            q = urllib.parse.parse_qs(u.query)
            headers = {"Accept": "application/json", "User-Agent": "NarrativeRadar/0.1"}
            key = os.environ.get("COINGECKO_API_KEY")
            if key and u.path in ("/api/markets", "/api/categories", "/api/global"):
                headers["x-cg-demo-api-key" if os.environ.get("COINGECKO_API_PLAN") == "demo"
                        else "x-cg-pro-api-key"] = key
            try:
                req = urllib.request.Request(ROUTES[u.path](q), headers=headers)
                with urllib.request.urlopen(req, timeout=25) as r:
                    body, status = r.read(), r.status
            except urllib.error.HTTPError as e:
                body, status = e.read(), e.code
            except Exception as e:  # network failure -> honest 502, app falls back
                body, status = ('{"error":"upstream unavailable"}').encode(), 502
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()
    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

if __name__ == "__main__":
    print(f"NARRATIVE RADAR at http://127.0.0.1:{PORT}/  (key in env: {'yes' if os.environ.get('COINGECKO_API_KEY') else 'no — public endpoints / snapshot'})")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
