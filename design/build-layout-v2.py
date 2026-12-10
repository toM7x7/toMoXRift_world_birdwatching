# 配置 v2 を組み立てて layout-v2.json に書き、ざっと点検する（Claude、2026-12-10）。
# 座標はメートル。x は東、z は南（北は -z）、y は高さ（低地＝0）。
# python design/build-layout-v2.py   → design/layout-v2.json と、点検の数字を標準出力へ
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))

def arc(cx, cz, r, a0, a1, n):
    """円弧の点列。角度は北（-z）から時計回り（東＝90°）。"""
    pts = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        pts.append([round(cx + r * math.sin(a), 2), round(cz - r * math.cos(a), 2)])
    return pts

def with_y(pts, y0, y1):
    """点列に、長さに比例した高さを付ける（一定の勾配）。"""
    L = [0.0]
    for a, b in zip(pts, pts[1:]):
        L.append(L[-1] + math.dist(a, b))
    return [[p[0], round(y0 + (y1 - y0) * l / L[-1], 2), p[1]] for p, l in zip(pts, L)]

LEVEL = {
    "lake_water": -0.4,   # 湖面
    "wet_water": -0.35,   # 干潟の水面（湖より 5 cm 高い＝湖へ流れ出る）
    "wet_mud": -0.3,      # 干潟の泥
    "lowland": 0.0,       # 低地（湖岸・谷の口・東の低地）
    "terrace": 3.0,       # 段丘（センター・里山・温室 A）
    "hill": 5.0,          # 南の丘（入口）
}

# ---- 地形 ----
terrain = {
    "about": "高さの関数を作るための骨組み。段丘・崖・谷・干潟のくぼみ・物見の丘・南の丘・湖の岸。各展示の台（pad）は後で平らに削る。",
    "terrace": {"y": 3.0, "note": "崖の上の線（scarp_top）より南、谷より東、東の斜面より西"},
    "scarp_top": [[-33, 8], [-20, 6], [-9, 6], [9, 6], [18, 3.5], [30, 2.5], [42.5, 3], [42.5, 30]],
    "scarp_foot": [[-35, 2], [-20, 0], [-9, 0], [9, 0], [18, -2.5], [30, -3.5], [42.5, -3], [49, 1], [49, 30]],
    "scarp_note": "崖は 1:2 の自然の斜面（低い灌木、高さ 1.2 m まで）。センターの下だけは窓の見通しのため 0.8 m 以下の草。温室 B の西側は斜面ではなく高さ 3 m の岩壁（温室の中）",
    "hill": {"from_z": 22, "to_z": 46, "y_from": 3.0, "y_to": 5.0, "beyond": "z 46 より南は +9 まで上がる森（外枠）"},
    "west_hill": {"x_le": -52, "y": 6.0, "note": "谷の西の丘。常緑樹の森（外枠）"},
    "valley": {
        "note": "湧水から北へ下る小さな谷。谷底は川の東 8 m まで、東の側面は 1:2 で段丘へ上がる",
        "stream": [[-50, 21, 3.0], [-49, 12, 2.2], [-48.5, 6, 1.4], [-47.5, 0, 0.8], [-45.5, -5, 0.15], [-44, -7, 0.0]],
        "floor_east_edge_x": -36.5,
        "spring": [-50, 21],
    },
    "wetland_hollow": {
        "floor": -0.3, "water": -0.35, "edge_slope": "1:4（低地 0 から泥 -0.3 まで 1.2 m）",
        "polygon": [[-34, -5], [-20, -2.5], [-9, -1.5], [9, -1.5], [17, -4], [19, -12], [15, -22], [2, -26], [-14, -26], [-30, -24], [-37, -16], [-37, -9]],
    },
    "channel": {
        "note": "川の続き。谷の口からカワセミの岸を通り、ハマシギの泥の州（川の運ぶ泥）を作り、干潟を蛇行して湖へ出る",
        "points": [[-44, -17], [-40, -19], [-34, -16], [-30, -13.5], [-24, -14.5], [-17, -15.5], [-10, -17], [-9, -23], [-8, -28.5], [-8, -34]],
        "width": 1.6, "depth": 0.25,
    },
    "knoll": {"at": [-17, -32], "top_r": 4.0, "top_y": 1.5, "base_r": 9.0, "note": "物見の丘。湖へ突き出した小さな高まり"},
    "shoreline": {
        "note": "湖面（-0.4）と陸の境。陸はここから湖へ 1:6 で下がる。湖の部品の水面は 120 m 四方だが、陸がかぶさって岸の形はこの線で決まる",
        "points": [[-60, -33], [-40, -34], [-26, -36], [-20, -39], [-12, -37], [-8, -35], [-4, -35.5], [8, -36], [15, -35.5], [24, -35], [30, -38.5], [38, -39], [45, -38], [48, -31], [54, -27.5], [60, -28], [63, -36], [64, -60]],
    },
}

# ---- 水の系統（上流→下流、水面の高さ） ----
water = [
    {"key": "spring", "name": "湧水", "at": [-50, 21], "surface": 2.95},
    {"key": "brook", "name": "谷の小川", "surface": "2.95 → 0.0（落差は 3 段の小さな瀬）"},
    {"key": "riverside", "name": "カワセミの岸の淵", "surface": "部品の水面に合わせる"},
    {"key": "wetland", "name": "干潟", "surface": -0.35},
    {"key": "outlet", "name": "湖への流れ口", "at": [-8, -29], "surface": -0.38},
    {"key": "lake", "name": "湖", "surface": -0.4},
    {"key": "tancho-marsh", "name": "タンチョウの湿原", "surface": -0.1, "note": "低地の雪の湿原。わき水だけ（川とはつながらない）"},
    {"key": "africa", "name": "アフリカの水辺", "surface": -0.15, "note": "堤の道で 2 つに分けた沼（西＝パピルスの沼、東＝浅い塩の湖）"},
    {"key": "penguin", "name": "岩場の入り江", "surface": "部品の水面（湖とは岩でへだてる）"},
]

# ---- 建物と工作物 ----
DOME_B = (58.0, 16.0)
ramp_b = with_y(arc(DOME_B[0], DOME_B[1], 12.0, 225, 30, 13), 3.0, 0.0)  # 南西→南→東→北東（北の扉のそばに降りる）
structures = [
    {"key": "center", "name": "ネイチャーセンター", "kind": "building", "rect": [-9, 9, 6, 16], "floor": 3.0, "height": 4.5,
     "structure": "木の軸組、切妻屋根（棟は東西）。北の壁は崖の肩に立つ",
     "doors": {"south": [0, 16], "west": [-9, 11], "east": [9, 11]},
     "window": {"wall": "north", "from": [-7, 6], "to": [7, 6], "sill": 0.8, "head": 2.6, "faces": "north"},
     "inside": ["双眼鏡と野帳の台（南の扉の脇）", "窓の望遠鏡（杭のミサゴに向けて固定、(-3,6.6)）", "窓の前の腰掛け 3 台"]},
    {"key": "hide", "name": "干潟の観察小屋", "kind": "building", "rect": [-31, -25, -6.5, -3.5], "floor": 0.0, "height": 2.6,
     "structure": "杭の上の板張り（干潟の縁、泥 -0.3 の上）、片流れの屋根",
     "doors": {"south": [-28, -3.5]},
     "window": {"wall": "north", "from": [-30.5, -6.5], "to": [-25.5, -6.5], "sill": 1.0, "head": 1.45, "faces": "north"},
     "inside": ["窓台（腕を置ける幅 0.3 m）", "長いベンチ（座ると目の高さ 1.2 m）"]},
    {"key": "reed-screen", "name": "葦の目隠し", "kind": "screen", "line": [[-36, -4.2], [-31, -3.0], [-25, -3.0]], "height": 2.0,
     "note": "観察小屋へ向かう道を鳥から隠す"},
    {"key": "boardwalk", "name": "干潟の木道", "kind": "deck", "line": [[-25, -2.2], [-17, -2.2], [-17, -26]], "deck": 0.3, "width": 1.8,
     "rail": 0.9, "note": "泥 -0.3 の上 0.6 m。川を渡るところ (-17,-15.5) は 0.6 m 高い太鼓橋（+0.6）"},
    {"key": "tower", "name": "湖の展望塔", "kind": "tower", "rect": [-20.5, -13.5, -35.5, -28.5], "base": 1.5, "deck": 5.0,
     "structure": "木の 4 本柱と、外周を 1.6 周する幅 1.5 m の斜路（1:10）。屋根なし、手すり 1.2 m",
     "deck_size": [4.0, 4.0], "note": "床 +5.0（目の高さ 6.6）。北 12 m に杭"},
    {"key": "outlet-bridge", "name": "流れ口の橋", "kind": "bridge", "line": [[-10, -29], [-6, -29]], "deck": 0.45, "width": 2.2},
    {"key": "corridor", "name": "ガラスの回廊", "kind": "corridor", "line": [[9, 11], [18, 16]], "floor": 3.0, "width": 2.5, "height": 2.8,
     "note": "屋根あり。北側がガラス（干潟の東側が見える）。温室の扉の前でガラスが曇る"},
    {"key": "domeA", "name": "アジアとパプアの温室", "kind": "dome", "circle": [30, 16, 12], "floor": 3.0, "height": 10,
     "structure": "鉄の格子にガラス。床は段丘の上", "doors": {"west": [18, 16], "east": [42, 16]}},
    {"key": "gallery", "name": "温室をつなぐ渡り", "kind": "bridge", "line": [[42, 16], [46, 16]], "deck": 3.0, "width": 2.5,
     "note": "東の斜面の上に架かる、屋根つきの短い橋"},
    {"key": "domeB", "name": "熱帯の森の温室", "kind": "dome", "circle": [DOME_B[0], DOME_B[1], 14], "floor": 0.0, "height": 12,
     "structure": "鉄の格子にガラス。西の 1/4 は段丘を削った高さ 3 m の岩壁で、上から滝が落ちる (47,22)",
     "doors": {"west_upper": [46, 16], "north": [58, 2]}},
    {"key": "canopy", "name": "樹冠の回廊", "kind": "deck", "line": [[46, 16], [48, 20], [ramp_b[0][0], ramp_b[0][2]]], "deck": 3.0,
     "width": 2.0, "rail": 1.1, "note": "床 +3.0（目 4.6）。オニオオハシの木の樹冠の高さ"},
    {"key": "spiral", "name": "温室 B の降りる斜路", "kind": "ramp", "line3d": ramp_b, "width": 2.0, "rail": 1.1,
     "note": "壁ぞいに南・東を回って半周強（半径 12、約 1:14）。降りきった所から北の扉へ 7 m"},
    {"key": "causeway", "name": "アフリカの堤の道", "kind": "path-structure", "line": [[58, 2], [58, -15]], "width": 2.2, "rail": 0.9},
    {"key": "plaza", "name": "湖畔の広場", "kind": "deck", "rect": [32, 44, -37, -28], "deck": 0.3, "rail": 1.1,
     "note": "湖へ突き出た岬の板敷き。北の縁は手すりで、その先は湖"},
    {"key": "bench-camellia", "name": "ツバキのベンチ", "kind": "bench", "at": [-26, 15.6], "faces": "north"},
    {"key": "bench-africa", "name": "ハシビロコウのベンチ", "kind": "bench", "at": [57, -6], "faces": "west"},
    {"key": "bench-plaza", "name": "広場のベンチ", "kind": "bench", "at": [38, -30], "faces": "north"},
]

# ---- 道（点ごとの高さ付き） ----
paths = [
    {"key": "arrive", "name": "森の小道", "loop": "arrive", "width": 2.5,
     "points": [[0, 5.0, 46], [-3, 4.4, 36], [3, 3.6, 26], [0, 3.0, 16]]},
    {"key": "satoyama", "name": "里山の小道", "loop": "outer", "width": 2.0,
     "points": [[-9, 3.0, 11], [-12, 3.0, 14], [-20, 3.0, 14], [-28, 3.0, 14.2], [-34, 3.0, 15], [-41, 3.0, 19], [-45, 3.0, 18]]},
    {"key": "valley", "name": "谷の小道", "loop": "outer", "width": 1.8,
     "points": with_y([[-45, 18], [-42, 13], [-36, 7], [-35, 0], [-37, -6], [-38.5, -10]], 3.0, 0.0)},
    {"key": "screen-walk", "name": "葦の陰の道", "loop": "outer", "width": 1.8,
     "points": [[-38.5, 0.0, -10], [-36.5, 0.0, -2.5], [-31, 0.0, -1.8], [-28, 0.0, -1.8], [-25, 0.0, -2.2]]},
    {"key": "boardwalk", "name": "干潟の木道", "loop": "outer", "width": 1.8,
     "points": [[-25, 0.3, -2.2], [-17, 0.3, -2.2], [-17, 0.3, -12], [-17, 0.6, -15.5], [-17, 0.3, -19], [-17, 0.3, -26]]},
    {"key": "knoll", "name": "物見の丘の道", "loop": "outer", "width": 2.0,
     "points": [[-17, 0.1, -26], [-11.5, 0.6, -28], [-11, 1.1, -33], [-14, 1.5, -36]]},
    {"key": "shore", "name": "湖畔の道", "loop": "outer", "width": 2.2,
     "points": [[-11.5, 0.6, -28], [-10, 0.45, -29], [-6, 0.45, -29], [4, 0.0, -31], [15, 0.0, -32], [28, 0.0, -32], [32, 0.3, -32]]},
    {"key": "corridor", "name": "ガラスの回廊", "loop": "inner", "width": 2.5,
     "points": [[9, 3.0, 11], [18, 3.0, 16]]},
    {"key": "domeA", "name": "温室 A の道", "loop": "inner", "width": 2.2,
     "points": [[18, 3.0, 16], [23, 3.0, 14.5], [29, 3.0, 13.5], [34, 3.0, 14.5], [42, 3.0, 16]]},
    {"key": "gallery", "name": "渡り", "loop": "inner", "width": 2.5, "points": [[42, 3.0, 16], [46, 3.0, 16]]},
    {"key": "canopy", "name": "樹冠の回廊", "loop": "inner", "width": 2.0,
     "points": [[46, 3.0, 16], [48, 3.0, 20], [ramp_b[0][0], 3.0, ramp_b[0][2]]]},
    {"key": "spiral", "name": "降りる斜路", "loop": "inner", "width": 2.0, "points": [[p[0], p[1], p[2]] for p in ramp_b]},
    {"key": "domeB-floor", "name": "温室 B の床の道", "loop": "inner", "width": 2.2,
     "points": [[ramp_b[-1][0], 0.0, ramp_b[-1][2]], [58, 0.0, 2]]},
    {"key": "africa", "name": "堤の道", "loop": "inner", "width": 2.2, "points": [[58, 0.0, 2], [58, 0.0, -15]]},
    {"key": "rocks", "name": "岩場の道", "loop": "inner", "width": 2.2,
     "points": [[58, 0.0, -15], [60, 0.0, -17.5], [49, 0.0, -17.8], [44, 0.0, -24], [44, 0.3, -30]]},
    {"key": "return", "name": "帰り道（見返りの段）", "loop": "return", "width": 2.0,
     "points": [[36, 0.3, -28], [40, 0.0, -20], [40, 0.0, -6], [26, 1.4, -2.5], [11, 3.0, 7], [9, 3.0, 11]]},
]

# ---- 鳥の展示（y は展示の入れ物の高さ＝部品の地面） ----
def wade_y(water, depth):
    return round(water - depth, 3)

exhibits = [
    # 里山（段丘 +3、道の北側に並べる＝見る向きは北、朝日を背に）
    {"key": "feeder-suzume", "at": [-13.5, 10.5], "y": 3.0, "yaw": 0, "r": 0.6, "area": "satoyama", "bird": "スズメ"},
    {"key": "perch-jobitaki", "at": [-17, 10.5], "y": 3.0, "yaw": 0, "r": 0.6, "area": "satoyama", "bird": "ジョウビタキ"},
    {"key": "camellia-enaga", "at": [-23, 10], "y": 3.0, "yaw": 0.67, "r": 0.6, "area": "satoyama", "bird": "エナガ"},
    {"key": "camellia-mejiro", "at": [-26.5, 9], "y": 3.0, "yaw": -0.39, "r": 0.6, "area": "satoyama", "bird": "メジロ"},
    {"key": "camellia-shijukara", "at": [-30, 10.5], "y": 3.0, "yaw": 0.75, "r": 0.6, "area": "satoyama", "bird": "シジュウカラ"},
    # 谷
    {"key": "ground-kiji", "at": [-43, 5.5], "y": 1.3, "yaw": 0, "r": 4.0, "area": "satoyama", "bird": "キジ",
     "pad": "休耕田の段（谷底、平ら、下手に高さ 0.4 m の石積み）"},
    {"key": "riverside", "at": [-44, -12], "y": 0.0, "yaw": 0, "r": 5.0, "box": [-3.85, 3, -5, 5], "area": "satoyama", "bird": "カワセミ",
     "pad": "谷の口の淵（部品が地面と水を持つので穴を開ける）"},
    # 干潟（水面 -0.35 でつながった 1 つの水）
    {"key": "wade-kosagi", "at": [-6, -7], "y": wade_y(-0.35, 0.10), "yaw": 0, "r": 2.67, "area": "wetland", "bird": "コサギ"},
    {"key": "pond-karugamo", "at": [5, -8], "y": -0.35, "yaw": 0, "r": 4.6, "area": "wetland", "bird": "カルガモ",
     "pad": "深み（底 -0.75）。部品の水面を干潟の水面 -0.35 にそろえる"},
    {"key": "wade-hamashigi", "at": [-28, -13], "y": -0.37, "yaw": 0, "r": 5.6, "area": "wetland", "bird": "ハマシギ",
     "pad": "川が運んだ泥の州（3 つ葉）"},
    {"key": "wade-daisagi", "at": [4, -19], "y": wade_y(-0.35, 0.15), "yaw": 0, "r": 3.1, "area": "wetland", "bird": "ダイサギ"},
    # 湖（水面 -0.4）
    {"key": "lake", "at": [0, -100], "y": -0.4, "yaw": 1.5708, "r": 75, "area": "lake", "bird": "ミサゴ・オオワシ",
     "perches": {"post": [-12, -44], "dead_tree": [15, -38]},
     "pad": "部品の砂の土手と草は消し、岸は地形で作る。氷（オオワシ）は部品が決める：z≈-46、x は 0 を中心に 12 m おき（杭と枯れ木の間、岸から 2〜4 m 沖の帯）。締めは東から広場の上を通ってこの氷へ降りる"},
    # 低地の東
    {"key": "wade-tancho", "at": [26, -16], "y": wade_y(-0.1, 0.217), "yaw": 0, "r": 5.9, "area": "winter", "bird": "タンチョウ",
     "pad": "雪の湿原。まわり 3 m は雪をかぶった低い草だけ（見通しを切らない）"},
    # 温室 A（段丘 +3）
    {"key": "feeder-buncho", "at": [21, 12], "y": 3.0, "yaw": 0, "r": 0.6, "area": "asia", "bird": "文鳥"},
    {"key": "bottlebrush-goshikiseigai", "at": [28, 19], "y": 3.0, "yaw": 2.0, "r": 6.0, "area": "asia", "bird": "ゴシキセイガイインコ"},
    {"key": "fruit-ofucho", "at": [36.5, 10.5], "y": 3.0, "yaw": -1.3, "r": 1.8, "area": "asia", "bird": "オオフウチョウ",
     "pad": "踊りの枝の後ろは濃い葉（暗い背景）"},
    # 温室 B（床 0、木は岩の塚 +1.0 の上）
    {"key": "fruit-oniohashi", "at": [53, 21], "y": 1.0, "yaw": 2.5, "r": 6.0, "area": "tropics", "bird": "オニオオハシ"},
    {"key": "fruit-rurikongo", "at": [63.5, 12], "y": 1.0, "yaw": -0.8, "r": 6.0, "area": "tropics", "bird": "ルリコンゴウインコ"},
    # アフリカ（低地、水面 -0.15）
    {"key": "wade-hashibiroko", "at": [50.5, -8], "y": wade_y(-0.15, 0.20), "yaw": 0, "r": 4.63, "area": "africa", "bird": "ハシビロコウ",
     "pad": "パピルスの沼。西と北の縁はパピルスの茂み（高さ 2.5 m、逃げ場）"},
    {"key": "wade-himeflamingo", "at": [65.5, -8], "y": wade_y(-0.15, 0.142), "yaw": 0, "r": 4.2, "area": "africa", "bird": "ヒメフラミンゴ",
     "pad": "浅い塩の湖。白い縁取りの泥。東は開けておく"},
    # 岩場
    {"key": "pool", "at": [55, -22], "y": 0.0, "yaw": 3.1416, "r": 5.3, "box": [-4.12, 5.3, -2, 2], "area": "shore", "bird": "フンボルトペンギン",
     "pad": "岩で囲った入り江。北（湖側）は高さ 1.5 m の岩"},
]

views = [
    {"key": "v-window", "at": [0, 6.8], "eye": 4.6, "dir": [0, -1], "fov": 100},
    {"key": "v-hide", "at": [-28, -5.5], "eye": 1.5, "dir": [0, -1], "fov": 80},
    {"key": "v-tower", "at": [-17, -32], "eye": 6.6, "dir": [0.25, -1], "fov": 90},
    {"key": "v-river", "at": [-38.5, -11], "eye": 1.6, "dir": [-1, 0], "fov": 70},
    {"key": "v-kiji", "at": [-35.9, 6], "eye": 3.0, "dir": [-1, 0], "fov": 80},
    {"key": "v-bench", "at": [-26, 15.6], "eye": 4.2, "dir": [0, -1], "fov": 80},
    {"key": "v-canopy", "at": [48, 20], "eye": 4.6, "dir": [0.5, 1], "fov": 90},
    {"key": "v-africa", "at": [57, -6], "eye": 1.2, "dir": [-1, 0], "fov": 90},
    {"key": "v-pool", "at": [54, -17.8], "eye": 1.6, "dir": [0, -1], "fov": 90},
    {"key": "v-landing", "at": [26, -2.5], "eye": 3.1, "dir": [0, -1], "fov": 100},
    {"key": "v-plaza", "at": [38, -36], "eye": 1.9, "dir": [0, -1], "fov": 110},
]

layout = {
    "about": "配置 v2（2026-12-10、Claude）。build-layout-v2.py が書く。高さ付き（立体）。座標はメートル、x 東・z 南（北は -z）・y 高さ（低地＝0）。設計の考え方は structure-v1.md。",
    "levels": LEVEL,
    "sun": {"azimuth_deg": 120, "elevation_deg": 13, "note": "11 月末の朝 7 時半。東南東の低い日。見る向きは北か西にそろえる（日を背に）"},
    "walk": {"max_grade_path": "1:10", "max_grade_ramp": "1:12（建物の中）", "max_step": 0.03, "rail_if_drop": 0.5, "rail_h": 1.1,
             "eye": 1.6, "player": "幅 0.8 m・高さ 1.6 m のカプセル、5 m/s（開発用の体。本番は未確認）"},
    "spawn": {"at": [0, 46], "y": 5.0, "yaw": 0},
    "terrain": terrain, "water": water, "structures": structures, "paths": paths, "exhibits": exhibits, "views": views,
}

with open(os.path.join(HERE, "layout-v2.json"), "w", encoding="utf-8") as f:
    json.dump(layout, f, ensure_ascii=False, indent=1)

# ---- ざっと点検 ----
def seg_dist(p, a, b):
    ax, az = a; bx, bz = b; px, pz = p
    dx, dz = bx - ax, bz - az
    t = max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz or 1)))
    return math.dist(p, (ax + t * dx, az + t * dz))

print("== 道の勾配（区間ごと、1:n）")
for p in paths:
    pts = p["points"]; L = 0; worst = None
    for a, b in zip(pts, pts[1:]):
        h = math.dist((a[0], a[2]), (b[0], b[2])); dy = abs(b[1] - a[1]); L += h
        if dy > 0.001:
            n = h / dy
            worst = n if worst is None else min(worst, n)
    print(f"  {p['key']:12s} 長さ {L:6.1f} m  一番急 " + ("平ら" if worst is None else f"1:{worst:.1f}"))

print("== 展示のふちから一番近い道のふちまで（m、木は樹冠 1.8、ペンギンは池の短い辺 2.0）")
for e in exhibits:
    if e["key"] == "lake":
        continue
    best = (1e9, None)
    rr = 1.8 if e["key"].startswith(("fruit-", "bottlebrush-")) else (2.0 if e["key"] == "pool" else e["r"])
    for p in paths:
        pts = [(q[0], q[2]) for q in p["points"]]
        for a, b in zip(pts, pts[1:]):
            d = seg_dist(tuple(e["at"]), a, b) - rr - p["width"] / 2
            if d < best[0]:
                best = (d, p["key"])
    print(f"  {e['bird']:12s} {best[0]:5.1f}  ({best[1]})")

print("== 展示どうしの重なり（ふちの間が 1 m 未満）")
for i, a in enumerate(exhibits):
    for b in exhibits[i + 1:]:
        if "lake" in (a["key"], b["key"]):
            continue
        g = math.dist(a["at"], b["at"]) - a["r"] - b["r"]
        if g < 1.0:
            print(f"  {a['bird']} × {b['bird']}: {g:.2f}")

print("== 温室の中で鳥の届く範囲（中心から＋半径）")
for e in exhibits:
    for s in structures:
        if s.get("kind") == "dome":
            cx, cz, R = s["circle"]
            d = math.dist(e["at"], (cx, cz))
            if d < R:
                print(f"  {e['bird']:12s} in {s['key']}: {d + e['r']:.1f} / {R}（すき間 {R - d - e['r']:.1f}）")
print("== 降りる斜路", ramp_b[0], "→", ramp_b[-1])
