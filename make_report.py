"""reliever_inning_era_summary.csv から PDF レポートを作る。

使い方: python make_report.py [2026]
"""
import sys

import pandas as pd
from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

pdfmetrics.registerFont(TTFont("IPAG", "/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf"))
FONT = "IPAG"

INK = colors.HexColor("#1f2933")
MUTED = colors.HexColor("#616e7c")
RULE = colors.HexColor("#cbd2d9")
BAND = colors.HexColor("#f5f7fa")
ACCENT = colors.HexColor("#c2410c")  # ② の強調
BASE = colors.HexColor("#3e6fa8")
REF = colors.HexColor("#9aa5b1")

H1 = ParagraphStyle("h1", fontName=FONT, fontSize=17, leading=23, textColor=INK, spaceAfter=2)
SUB = ParagraphStyle("sub", fontName=FONT, fontSize=9, leading=13, textColor=MUTED)
H2 = ParagraphStyle("h2", fontName=FONT, fontSize=12, leading=17, textColor=INK, spaceBefore=7, spaceAfter=3)
BODY = ParagraphStyle("body", fontName=FONT, fontSize=9, leading=13.5, textColor=INK, alignment=TA_LEFT)
BULLET = ParagraphStyle("bullet", parent=BODY, leftIndent=10, bulletIndent=0)
CELL = ParagraphStyle("cell", fontName=FONT, fontSize=8.5, leading=11.5, textColor=INK)
NOTE = ParagraphStyle("note", parent=BODY, fontSize=8, leading=12, textColor=MUTED)

# CSV の区分名 → レポート上の表記
LABELS = [
    ("リリーフ全体", "参考: リリーフ全体", "ref"),
    ("①最初のイニングのみ (全リリーフ)", "① 最初のイニングのみ（全リリーフ）", "main"),
    ("①' 最初のイニングのみ (イニング頭から登板)", "　うちイニング頭から登板", "sub"),
    ("①'' 最初のイニングのみ (イニング途中から登板)", "　うちイニング途中から登板", "sub"),
    ("参考: 跨いだ投手の2イニング目 (全体)", "参考: 跨いだ投手の2イニング目（全体）", "ref"),
    ("②2死・得点圏で登板→跨いだ次のイニング", "② 2死・得点圏で登板 → 跨いだ次のイニング", "main"),
    ("②' 2死・走者ありで登板→跨いだ次のイニング", "②' 2死・走者ありで登板 → 跨いだ次のイニング", "sub"),
    ("参考: 2死・走者なしで登板→跨いだ次のイニング", "参考: 2死・走者なしで登板 → 跨いだ次のイニング", "ref"),
    ("参考: イニング頭から登板→跨いだ2イニング目", "参考: イニング頭から登板 → 跨いだ2イニング目", "ref"),
]


def bullets(items):
    return [Paragraph(t, BULLET, bulletText="•") for t in items]


def results_table(d):
    head = ["区分", "件数", "投球回", "自責点", "防御率", "RA9"]
    rows = [[Paragraph(h, CELL) for h in head]]
    style = [
        ("FONTNAME", (0, 0), (-1, -1), FONT),
        ("LINEBELOW", (0, 0), (-1, 0), 0.8, INK),
        ("LINEBELOW", (0, -1), (-1, -1), 0.8, INK),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    for i, (key, label, kind) in enumerate(LABELS, start=1):
        r = d.loc[key]
        bold = kind == "main"
        era = f"<b>{r['防御率']:.2f}</b>" if bold else f"{r['防御率']:.2f}"
        cells = [label if not bold else f"<b>{label}</b>", f"{int(r['件数']):,}", r["投球回"],
                 f"{int(r['自責点']):,}", era, f"{r['RA9']:.2f}"]
        rows.append([Paragraph(str(c), CELL) for c in cells])
        if kind == "main":
            style.append(("BACKGROUND", (0, i), (-1, i), BAND))
        if kind == "ref":
            style.append(("TEXTCOLOR", (0, i), (-1, i), MUTED))
        if i < len(LABELS):
            style.append(("LINEBELOW", (0, i), (-1, i), 0.3, RULE))
    for i, row in enumerate(rows[1:], start=1):
        for j in range(1, 6):
            row[j].style = ParagraphStyle(f"r{i}{j}", parent=CELL, alignment=2)
    t = Table(rows, colWidths=[82 * mm, 16 * mm, 20 * mm, 16 * mm, 16 * mm, 14 * mm])
    t.setStyle(TableStyle(style))
    return t


def era_chart(d, width):
    """防御率の横棒グラフ。点線はリリーフ全体の防御率。"""
    items = [
        ("① 最初のイニングのみ", "①最初のイニングのみ (全リリーフ)", BASE),
        ("跨いだ投手の2イニング目（全体）", "参考: 跨いだ投手の2イニング目 (全体)", REF),
        ("② 2死・得点圏 → 次の回", "②2死・得点圏で登板→跨いだ次のイニング", ACCENT),
        ("②' 2死・走者あり → 次の回", "②' 2死・走者ありで登板→跨いだ次のイニング", BASE),
        ("2死・走者なし → 次の回", "参考: 2死・走者なしで登板→跨いだ次のイニング", REF),
        ("イニング頭から → 2イニング目", "参考: イニング頭から登板→跨いだ2イニング目", REF),
    ]
    label_w, bar_h, gap, top, bottom = 52 * mm, 11, 6, 10, 14
    h = top + bottom + len(items) * (bar_h + gap)
    dr = Drawing(width, h)
    plot_w = width - label_w - 14 * mm
    xmax = 6.0
    x = lambda v: label_w + plot_w * v / xmax

    for v in range(0, 7):
        dr.add(Line(x(v), bottom - 4, x(v), h - top + 2, strokeColor=RULE, strokeWidth=0.3))
        dr.add(String(x(v), bottom - 13, f"{v:.1f}", fontName=FONT, fontSize=7.5, fillColor=MUTED, textAnchor="middle"))
    base = d.loc["リリーフ全体", "防御率"]
    dr.add(Line(x(base), bottom - 4, x(base), h - top + 2, strokeColor=INK, strokeWidth=0.8, strokeDashArray=[2, 2]))
    dr.add(String(x(base), h - top + 4, f"リリーフ全体 {base:.2f}", fontName=FONT, fontSize=7.5, fillColor=INK, textAnchor="middle"))
    for i, (label, key, col) in enumerate(items):
        y = h - top - (i + 1) * (bar_h + gap) + gap
        v = d.loc[key, "防御率"]
        dr.add(String(label_w - 6, y + 3.5, label, fontName=FONT, fontSize=8, fillColor=INK, textAnchor="end"))
        dr.add(Rect(x(0), y, x(v) - x(0), bar_h, fillColor=col, strokeColor=None))
        # 点線と重ならないよう値ラベルの背景を白で抜く
        dr.add(Rect(x(v) + 2, y + 1, 22, bar_h - 2, fillColor=colors.white, strokeColor=None))
        dr.add(String(x(v) + 4, y + 3, f"{v:.2f}", fontName=FONT, fontSize=8, fillColor=INK))
    return dr


def main(season):
    d = pd.read_csv("reliever_inning_era_summary.csv")
    d = d[d["年"] == season].set_index("区分")
    era = lambda k: d.loc[k, "防御率"]
    out = f"reliever_inning_era_{season}.pdf"
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm,
                            topMargin=12 * mm, bottomMargin=10 * mm,
                            title=f"リリーフのイニング別防御率 {season}", author="Claude Code")
    W = A4[0] - 32 * mm

    story = [
        Paragraph(f"リリーフ投手のイニング別防御率（{season}年 MLB）", H1),
        Paragraph(f"{season}年レギュラーシーズン全試合 ・ データ: MLB Stats API（Baseball Savant と同じ公式データ）", SUB),
        Spacer(1, 8),
        Paragraph("要点", H2),
        *bullets([
            f"リリーフの<b>登板した最初のイニングだけ</b>の防御率は <b>{era('①最初のイニングのみ (全リリーフ)'):.2f}</b>。"
            f"リリーフ全体（{era('リリーフ全体'):.2f}）より少し良い。",
            f"前任が作った<b>2死・得点圏のピンチで登板し、次の回も続投</b>した投手の次の回の防御率は "
            f"<b>{era('②2死・得点圏で登板→跨いだ次のイニング'):.2f}</b>。"
            f"跨いだ投手全体の2イニング目（{era('参考: 跨いだ投手の2イニング目 (全体)'):.2f}）より明らかに悪い。",
            f"2死・走者なしで登板して跨いだ場合は {era('参考: 2死・走者なしで登板→跨いだ次のイニング'):.2f}。"
            "ただし件数が少なく、ブレが大きい。",
        ]),
        Spacer(1, 4),
        Paragraph("防御率の比較", H2),
        era_chart(d, W),
        Paragraph("点線はリリーフ全体の防御率。オレンジは今回の主な比較対象（②）。", NOTE),
        KeepTogether([Paragraph("集計結果", H2), results_table(d),
                      Spacer(1, 3),
                      Paragraph("RA9 は自責点でない失点も含めた 9 イニングあたりの失点。", NOTE)]),
        KeepTogether([
            Paragraph("集計の定義", H2),
            *bullets([
                "<b>リリーフ</b>: 各チームでその試合の2番目以降に登板した投手。",
                "<b>① 最初のイニング</b>: 登板したイニングだけの成績。イニング途中から登板した場合は、"
                "そのイニングで取ったアウトだけが投球回になる。",
                "<b>② 跨いだ次のイニング</b>: 2アウトで登板し、次のイニングにも投げた投手の、その次のイニングの成績"
                "（そのイニングで降板した場合も含む）。",
                "<b>ピンチ</b>: 「得点圏（二塁か三塁に走者、満塁を含む）」と「走者あり」の2通りで集計。",
                "<b>自責点の帰属</b>: 引き継いだ走者がかえった分は前の投手の自責点として扱う（公式記録と同じ）。",
            ]),
        ]),
        KeepTogether([
            Paragraph("データの確認と注意点", H2),
            *bullets([
                "全投手の合計アウト数は公式記録と完全に一致。自責点の合計は 19,997 で、公式の 19,966 より 31 多い（約 0.15%）。",
                "サスペンデッドゲームの二重計上は除外済み。",
                "延長タイブレークの二塁走者も「走者あり」に数えている。そのため延長で2アウトから登板した投手は、"
                "前任がピンチを作っていなくても②に入る場合がある（件数はわずか）。",
            ]),
        ]),
    ]
    doc.build(story)
    print(out)


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 2026)
