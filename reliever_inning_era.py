"""リリーフ投手のイニング別防御率を集計する。

データ: MLB Stats API の playByPlay (Baseball Savant と同じバックエンド)。
自責点は各走者の earned フラグと responsiblePitcher で判定するので、
引き継いだ走者の失点は前任投手に正しく付く。

集計1: リリーフの「登板した最初のイニング」だけの防御率
       (イニング途中から入った場合はそのイニングで取ったアウトのみ)
集計2: 前任がピンチ(得点圏 / 走者あり)を作り、2アウトで登板した投手が
       イニングを跨いだときの「跨いだ次のイニング」の防御率

使い方: python reliever_inning_era.py 2026 [2025 ...]
"""
import gzip
import json
import os
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

API = "https://statsapi.mlb.com/api/v1"
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")


def get_json(url, cache_name=None):
    path = os.path.join(CACHE, cache_name) if cache_name else None
    if path and os.path.exists(path):
        with gzip.open(path, "rt") as f:
            return json.load(f)
    r = requests.get(url, timeout=60)
    r.raise_for_status()
    data = r.json()
    if path:
        os.makedirs(CACHE, exist_ok=True)
        with gzip.open(path, "wt") as f:
            json.dump(data, f)
    return data


def regular_season_games(season):
    data = get_json(f"{API}/schedule?sportId=1&season={season}&gameType=R")
    # サスペンデッドゲームは日付ごとに重複して載るので gamePk で重複を除く
    return sorted({
        g["gamePk"]
        for d in data["dates"]
        for g in d["games"]
        if g["status"]["abstractGameState"] == "Final"
    })


def base_state(bases):
    if len(bases) == 3:
        return "Loaded"
    if bases & {"2B", "3B"}:
        return "RISP"
    return "Men_On" if bases else "Empty"


def appearances(pk):
    """1試合を (投手, イニング) 単位の成績行に分解する。"""
    pbp = get_json(f"{API}/game/{pk}/playByPlay", f"pbp_{pk}.json.gz")
    plays = [p for p in pbp.get("allPlays", []) if p.get("about", {}).get("isComplete", True)]

    rows = {}  # (team_side, pitcher, inning) -> row
    order = {"home": [], "away": []}  # 登板順
    prev_half, outs_before, bases, half_start = None, 0, set(), True

    for p in plays:
        inning, half = p["about"]["inning"], p["about"]["halfInning"]
        side = "home" if half == "top" else "away"  # 守備側
        if (inning, half) != prev_half:
            prev_half, outs_before = (inning, half), 0
            # 延長(10回以降)はタイブレークで二塁走者から始まる
            bases = {"2B"} if inning >= 10 else set()
            half_start = True
        pitcher = p["matchup"]["pitcher"]["id"]
        outs_after = p["count"]["outs"]

        if pitcher not in order[side]:
            order[side].append(pitcher)
        key = (side, pitcher, inning)
        if key not in rows:
            rows[key] = {
                "game_pk": pk,
                "side": side,
                "pitcher": pitcher,
                "pitcher_name": p["matchup"]["pitcher"].get("fullName"),
                "inning": inning,
                "app_no": order[side].index(pitcher) + 1,
                "entry_outs": outs_before,
                "inning_start": half_start,
                "entry_bases": base_state(bases),
                "outs": 0,
                "er": 0,
                "r": 0,
            }
        rows[key]["outs"] += max(outs_after - outs_before, 0)

        for rn in p.get("runners", []):
            d = rn.get("details", {})
            if rn.get("movement", {}).get("end") != "score":
                continue
            resp = (d.get("responsiblePitcher") or {}).get("id", pitcher)
            rkey = (side, resp, inning)
            if rkey not in rows:  # 責任投手がこのイニングに投げていない場合(稀)
                continue
            rows[rkey]["r"] += 1
            if d.get("earned"):
                rows[rkey]["er"] += 1
        outs_before = outs_after
        # matchup.splits.menOnBase は打席後の状態なので使わず、打席後の走者から次打席前の状態を作る
        m = p["matchup"]
        bases = {b for b, k in (("1B", "postOnFirst"), ("2B", "postOnSecond"), ("3B", "postOnThird")) if k in m}
        half_start = False

    df = pd.DataFrame(rows.values())
    if df.empty:
        return df
    df = df.sort_values(["side", "pitcher", "inning"])
    g = df.groupby(["side", "pitcher"])
    df["first_inning"] = g["inning"].transform("min")
    df["inning_idx"] = df["inning"] - df["first_inning"] + 1  # 1 = 登板イニング
    df["innings_pitched_in"] = g["inning"].transform("count")
    return df


def era_row(label, df):
    outs, er, r = df["outs"].sum(), df["er"].sum(), df["r"].sum()
    ip = outs / 3
    return {
        "区分": label,
        "件数": len(df),
        "投球回": f"{outs // 3}.{outs % 3}",
        "自責点": int(er),
        "失点": int(r),
        "防御率": round(9 * er / ip, 2) if ip else None,
        "RA9": round(9 * r / ip, 2) if ip else None,
    }


def main(seasons):
    out = []
    for season in seasons:
        pks = regular_season_games(season)
        print(f"{season}: {len(pks)} games", file=sys.stderr)
        with ThreadPoolExecutor(16) as ex:
            df = pd.concat([d for d in ex.map(appearances, pks) if not d.empty])
        rp = df[df["app_no"] > 1]  # 先発以外
        cross = rp[rp["innings_pitched_in"] >= 2]

        first = rp[rp["inning_idx"] == 1]
        nxt = rp[rp["inning_idx"] == 2]
        # 2アウト・走者ありで登板 → 次のイニングも投げた投手
        entry = first.set_index(["game_pk", "side", "pitcher"])
        two_out = entry[(entry["entry_outs"] == 2) & (entry["inning_idx"] == 1)]
        risp = two_out[two_out["entry_bases"].isin(["RISP", "Loaded"])]
        on = two_out[two_out["entry_bases"] != "Empty"]
        nxt_i = nxt.set_index(["game_pk", "side", "pitcher"])
        clean_start = first[first["inning_start"]].set_index(["game_pk", "side", "pitcher"])

        out += [
            {"年": season, **era_row("リリーフ全体", rp)},
            {"年": season, **era_row("①最初のイニングのみ (全リリーフ)", first)},
            {"年": season, **era_row("①' 最初のイニングのみ (イニング頭から登板)", clean_start.reset_index())},
            {"年": season, **era_row("①'' 最初のイニングのみ (イニング途中から登板)",
                                     first[~first["inning_start"]])},
            {"年": season, **era_row("参考: 跨いだ投手の2イニング目 (全体)", nxt)},
            {"年": season, **era_row("②2死・得点圏で登板→跨いだ次のイニング",
                                     nxt_i[nxt_i.index.isin(risp.index)])},
            {"年": season, **era_row("②' 2死・走者ありで登板→跨いだ次のイニング",
                                     nxt_i[nxt_i.index.isin(on.index)])},
            {"年": season, **era_row("参考: 2死・走者なしで登板→跨いだ次のイニング",
                                     nxt_i[nxt_i.index.isin(two_out[two_out["entry_bases"] == "Empty"].index)])},
            {"年": season, **era_row("参考: イニング頭から登板→跨いだ2イニング目",
                                     nxt_i[nxt_i.index.isin(clean_start.index)])},
        ]
        df.to_csv(f"reliever_innings_{season}.csv", index=False)

    res = pd.DataFrame(out)
    print(res.to_string(index=False))
    res.to_csv("reliever_inning_era_summary.csv", index=False)


if __name__ == "__main__":
    main([int(s) for s in sys.argv[1:]] or [2026])
