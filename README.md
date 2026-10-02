# Crypto Dashboard

仮想通貨の市場概況・銘柄ごとの価格・チャートを確認できる Flask 製の Web アプリです。
データは [CoinGecko](https://www.coingecko.com/) の公開 API から取得しています。

## 機能

- **市場概況**: 総時価総額 (24h 変化率)、24h 出来高、BTC / ETH ドミナンス
- **銘柄詳細**: 現在価格、24h 変化率、24h 高値・安値、時価総額、出来高
- **価格チャート**: 24時間 / 7日 / 30日 / 90日 / 1年 の切り替え
- **ランキング**: 時価総額上位 100 銘柄 (1h / 24h / 7d 変化率と 7 日間のミニチャート付き)
- **ウォッチリスト**: ☆ で銘柄を登録 (ブラウザに保存)
- **銘柄検索**: ランキング外の銘柄も検索して表示可能
- **JPY / USD 切り替え**、60 秒ごとの自動更新、ダークモード対応

## 起動方法

```bash
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

ブラウザで http://localhost:5000 を開いてください。

## 設定 (任意)

| 環境変数 | 説明 | 既定値 |
| --- | --- | --- |
| `COINGECKO_API_KEY` | CoinGecko の Demo API キー。レート制限が緩和されます | なし |
| `CACHE_TTL` | API レスポンスのキャッシュ秒数 | `60` |
| `PORT` | 待ち受けポート | `5000` |

無料 API にはレート制限があるため、サーバー側でレスポンスをキャッシュしています。
制限に達した場合は直前のキャッシュを返します。

## テスト

```bash
python -m unittest discover tests
```
