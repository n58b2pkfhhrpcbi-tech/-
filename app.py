"""仮想通貨ダッシュボード (Flask)

CoinGecko の公開 API からデータを取得し、市場概況・銘柄一覧・チャートを表示する。
"""
import os
import threading
import time

import requests
from flask import Flask, jsonify, render_template, request

COINGECKO_BASE = "https://api.coingecko.com/api/v3"
CACHE_TTL = int(os.environ.get("CACHE_TTL", "60"))
SUPPORTED_CURRENCIES = {"jpy", "usd"}
SUPPORTED_DAYS = {"1", "7", "30", "90", "365"}

app = Flask(__name__)

_cache = {}
_cache_lock = threading.Lock()


class UpstreamError(Exception):
    pass


def fetch(path, params=None, ttl=CACHE_TTL):
    """CoinGecko API を呼び出す。無料枠のレート制限対策として結果をキャッシュする。"""
    key = (path, tuple(sorted((params or {}).items())))
    now = time.time()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]

    headers = {"accept": "application/json"}
    api_key = os.environ.get("COINGECKO_API_KEY")
    if api_key:
        headers["x-cg-demo-api-key"] = api_key

    try:
        resp = requests.get(COINGECKO_BASE + path, params=params, headers=headers, timeout=10)
    except requests.RequestException as e:
        if hit:
            return hit[1]
        raise UpstreamError(f"CoinGecko に接続できません: {e}") from e

    if resp.status_code != 200:
        # レート制限などで失敗した場合は古いキャッシュがあればそれを返す
        if hit:
            return hit[1]
        if resp.status_code == 429:
            raise UpstreamError("API のレート制限に達しました。少し待ってから再読み込みしてください。")
        raise UpstreamError(f"CoinGecko がエラーを返しました (HTTP {resp.status_code})")

    data = resp.json()
    with _cache_lock:
        _cache[key] = (now, data)
    return data


def get_currency():
    vs = request.args.get("vs", "jpy").lower()
    return vs if vs in SUPPORTED_CURRENCIES else "jpy"


@app.errorhandler(UpstreamError)
def handle_upstream_error(e):
    return jsonify({"error": str(e)}), 502


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/global")
def api_global():
    vs = get_currency()
    data = fetch("/global").get("data", {})
    return jsonify({
        "total_market_cap": data.get("total_market_cap", {}).get(vs),
        "total_volume": data.get("total_volume", {}).get(vs),
        "market_cap_change_24h": data.get("market_cap_change_percentage_24h_usd"),
        "btc_dominance": data.get("market_cap_percentage", {}).get("btc"),
        "eth_dominance": data.get("market_cap_percentage", {}).get("eth"),
        "active_cryptocurrencies": data.get("active_cryptocurrencies"),
    })


@app.route("/api/markets")
def api_markets():
    vs = get_currency()
    params = {
        "vs_currency": vs,
        "order": "market_cap_desc",
        "per_page": min(max(request.args.get("limit", 50, type=int), 1), 250),
        "page": 1,
        "sparkline": "true",
        "price_change_percentage": "1h,24h,7d",
    }
    ids = request.args.get("ids")
    if ids:
        params["ids"] = ids
    coins = fetch("/coins/markets", params)
    return jsonify([
        {
            "id": c["id"],
            "symbol": c["symbol"].upper(),
            "name": c["name"],
            "image": c.get("image"),
            "rank": c.get("market_cap_rank"),
            "price": c.get("current_price"),
            "market_cap": c.get("market_cap"),
            "volume": c.get("total_volume"),
            "high_24h": c.get("high_24h"),
            "low_24h": c.get("low_24h"),
            "change_1h": c.get("price_change_percentage_1h_in_currency"),
            "change_24h": c.get("price_change_percentage_24h_in_currency"),
            "change_7d": c.get("price_change_percentage_7d_in_currency"),
            "sparkline": (c.get("sparkline_in_7d") or {}).get("price", []),
        }
        for c in coins
    ])


@app.route("/api/coin/<coin_id>/chart")
def api_chart(coin_id):
    vs = get_currency()
    days = request.args.get("days", "7")
    if days not in SUPPORTED_DAYS:
        days = "7"
    data = fetch(f"/coins/{coin_id}/market_chart", {"vs_currency": vs, "days": days})
    return jsonify({
        "prices": data.get("prices", []),
        "volumes": data.get("total_volumes", []),
    })


@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify([])
    data = fetch("/search", {"query": q}, ttl=600)
    return jsonify([
        {"id": c["id"], "name": c["name"], "symbol": c["symbol"].upper(),
         "thumb": c.get("thumb"), "rank": c.get("market_cap_rank")}
        for c in data.get("coins", [])[:10]
    ])


def lan_address():
    """同じネットワーク内の端末 (iPhone 等) からアクセスするための IP アドレスを推定する。"""
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    # デバッグモードはネットワーク越しに任意コードを実行できてしまうため、明示したときだけ有効にする
    debug = os.environ.get("FLASK_DEBUG") == "1"
    if host == "0.0.0.0":
        ip = lan_address()
        if ip:
            print(f"\n  iPhone / iPad からは http://{ip}:{port} を開いてください (同じ Wi-Fi に接続)\n")
    app.run(host=host, port=port, debug=debug)
