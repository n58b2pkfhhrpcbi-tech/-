import unittest
from unittest import mock

import app as crypto_app


def fake_response(status, payload):
    resp = mock.Mock()
    resp.status_code = status
    resp.json.return_value = payload
    return resp


MARKET = {
    "id": "bitcoin", "symbol": "btc", "name": "Bitcoin", "image": "x.png",
    "market_cap_rank": 1, "current_price": 9_000_000, "market_cap": 1, "total_volume": 2,
    "high_24h": 9_100_000, "low_24h": 8_900_000,
    "price_change_percentage_1h_in_currency": 0.1,
    "price_change_percentage_24h_in_currency": -1.5,
    "price_change_percentage_7d_in_currency": 3.2,
    "sparkline_in_7d": {"price": [1, 2, 3]},
}


class AppTest(unittest.TestCase):
    def setUp(self):
        crypto_app._cache.clear()
        self.client = crypto_app.app.test_client()

    @mock.patch("app.requests.get")
    def test_markets(self, get):
        get.return_value = fake_response(200, [MARKET])
        res = self.client.get("/api/markets?vs=usd&limit=5")
        self.assertEqual(res.status_code, 200)
        coin = res.get_json()[0]
        self.assertEqual(coin["symbol"], "BTC")
        self.assertEqual(coin["change_24h"], -1.5)
        self.assertEqual(coin["sparkline"], [1, 2, 3])
        params = get.call_args.kwargs["params"]
        self.assertEqual(params["vs_currency"], "usd")
        self.assertEqual(params["per_page"], 5)

    @mock.patch("app.requests.get")
    def test_invalid_currency_falls_back_to_jpy(self, get):
        get.return_value = fake_response(200, [])
        self.client.get("/api/markets?vs=xxx")
        self.assertEqual(get.call_args.kwargs["params"]["vs_currency"], "jpy")

    @mock.patch("app.requests.get")
    def test_cache(self, get):
        get.return_value = fake_response(200, [MARKET])
        self.client.get("/api/markets")
        self.client.get("/api/markets")
        self.assertEqual(get.call_count, 1)

    @mock.patch("app.requests.get")
    def test_stale_cache_on_rate_limit(self, get):
        get.return_value = fake_response(200, [MARKET])
        self.client.get("/api/markets")
        # キャッシュを期限切れにした上で 429 を返す
        for key, (_, data) in list(crypto_app._cache.items()):
            crypto_app._cache[key] = (0, data)
        get.return_value = fake_response(429, {})
        res = self.client.get("/api/markets")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json()[0]["id"], "bitcoin")

    @mock.patch("app.requests.get")
    def test_rate_limit_without_cache(self, get):
        get.return_value = fake_response(429, {})
        res = self.client.get("/api/global")
        self.assertEqual(res.status_code, 502)
        self.assertIn("レート制限", res.get_json()["error"])

    @mock.patch("app.requests.get")
    def test_chart_rejects_unknown_days(self, get):
        get.return_value = fake_response(200, {"prices": [[1, 2]], "total_volumes": []})
        res = self.client.get("/api/coin/bitcoin/chart?days=9999")
        self.assertEqual(res.get_json()["prices"], [[1, 2]])
        self.assertEqual(get.call_args.kwargs["params"]["days"], "7")

    @mock.patch("app.requests.get")
    def test_global(self, get):
        get.return_value = fake_response(200, {"data": {
            "total_market_cap": {"jpy": 100, "usd": 1},
            "total_volume": {"jpy": 10},
            "market_cap_percentage": {"btc": 55.5, "eth": 12.1},
            "market_cap_change_percentage_24h_usd": 1.2,
        }})
        g = self.client.get("/api/global").get_json()
        self.assertEqual(g["total_market_cap"], 100)
        self.assertEqual(g["btc_dominance"], 55.5)

    def test_empty_search(self):
        self.assertEqual(self.client.get("/api/search?q=").get_json(), [])


if __name__ == "__main__":
    unittest.main()
