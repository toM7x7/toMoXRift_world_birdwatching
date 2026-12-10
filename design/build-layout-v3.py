# 配置 v3 を組み立てて layout-v3.json に書き、点検する（Claude、2026-12-10）。
# v2 への講評（Fable）を受けた改訂。座標はメートル。x 東・z 南（北は -z）・y 高さ（低地＝0）。
# python design/build-layout-v3.py   → design/layout-v3.json と点検の数字
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))

def arc(cx, cz, r, a0, a1, n):
    """円弧の点列。角度は北（-z）から時計回り（東＝90°）。"""
    return [[round(cx + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)), 2),
             round(cz - r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), 2)] for i in range(n + 1)]

def with_y(pts, y0, y1):
    """点列に、長さに比例した高さを付ける（一定の勾配）。返り値は [x, y, z]。"""
    L = [0.0]
    for a, b in zip(pts, pts[1:]):
        L.append(L[-1] + math.dist(a, b))
    return [[p[0], round(y0 + (y1 - y0) * l / L[-1], 2), p[1]] for p, l in zip(pts, L)]

SUN = {"azimuth_deg": 125, "elevation_deg": 18}

LEVEL = {"lake_water": -0.4, "lake_bed": -1.9, "wet_water": -0.35, "wet_sheet": -0.40, "wet_bar": -0.30,
         "lowland": 0.0, "embankment": 0.6, "terrace": 3.0, "hill": 5.0}

# ---------------- 地形 ----------------
terrain = {
    "about": "高さの関数の骨組み。合成の順は compose を見る。",
    "compose": [
        "1 基本：南の丘・段丘・崖・谷（棚田の段）・西の丘・低地",
        "2 広く掘る（小さい方を取る）：干潟のくぼみ、湖底（岸線から 1:6 で -1.9 まで）、タンチョウの湿原、アフリカの沼",
        "3 盛る（大きい方を取る）：浜の土手、物見の丘（干潟のくぼみより勝つ）",
        "3b 細く掘る（小さい方を取る）：川筋（土手を流れ口で切る）",
        "4 台（上書き、まわり 1.5 m で混ぜる）：展示の台、建物の床、道の面（道は幅＋両側 0.5 m を道の高さに。切り土・盛り土が 0.5 m を超える所は石積みか手すり）",
        "5 穴：部品が自分の地面を持つ所（カワセミの淵・ペンギンの入り江）は箱＋0.3 m を抜く。湖の部品は水面・湖底・砂の土手・草を消して止まり木と氷だけ使う",
    ],
    "terrace": {"y": 3.0},
    "scarp_top": [[-33, 8], [-20, 6], [-9, 6], [9, 6], [18, 1], [30, 0], [43.5, 0.5], [43.5, 30]],
    "scarp_foot": [[-35, 2], [-20, 0], [-9, 0], [9, 0], [18, -5], [30, -6], [42.5, -5.5], [49, -1], [49, 30]],
    "scarp_note": "崖は幅 6 m・1:2。低い灌木 1.2 m まで、センターの下は草 0.8 m まで。温室 A の下で 6 m 北へ出る（温室の縁から崖の肩まで 4 m）",
    "hill": {"from_z": 22, "to_z": 46, "y_from": 3.0, "y_to": 5.0, "beyond": "z 46 より南は +9 の森（外枠）"},
    "woods": {"note": "高木（8 m）は z 27 より南の段丘と南の丘、谷の西の丘だけ。z 27 より北の段丘は 1.5 m までの茂み（鳥に日を当てるため）。温室のガラスは影を落とさない（枠だけ）"},
    "west_hill": {"x_le": -52, "y": 6.0, "note": "谷の西は高さ 3 m の苔むした岩の崖（川の西 1〜2 m から立ち上がる）"},
    "valley": {
        "note": "湧水から北へ下る谷。谷底は昔の棚田の 3 段（石積みの段差）。川は段の西の端を、段ごとに小さく落ちて下る",
        "spring": [-50, 21],
        "east_rim": [[-33, 8], [-33.5, 16], [-37, 22], [-44, 25], [-52, 24]],
        "floor_east_edge_x": -36.5,
        "terraces": [
            {"y": 2.2, "z": [10, 17], "wall_below": 1.0},
            {"y": 1.2, "z": [1.5, 9.5], "wall_below": 0.8},
            {"y": 0.4, "z": [-5, 1], "wall_below": 0.4},
        ],
        "stream": [[-50, 21, 2.95], [-49.5, 17, 2.6], [-49, 12, 2.2], [-48.8, 9.7, 1.2], [-48.5, 6, 1.2],
                   [-48, 1.2, 0.4], [-47.5, -2, 0.4], [-46, -5.2, 0.0], [-44, -7, 0.0]],
    },
    "wetland_hollow": {
        "polygon": [[-34, -5], [-20, -2.5], [-9, -1.5], [9, -1.5], [17, -4], [19, -12], [15, -22], [2, -26],
                    [-14, -26], [-30, -24], [-37, -16], [-37, -9]],
        "edge": "1:4", "water": -0.35,
        "floor": "大半は薄い水の張る面 -0.40（水深 5 cm）。州 -0.30（水面より 5 cm 上の泥）はところどころ（下の 4 つ）と、ハマシギの 3 つ葉の州（展示が持つ、頂 -0.32）",
        "bars": [{"at": [-10, -13], "r": 2.0}, {"at": [11, -15], "r": 2.5}, {"at": [-2, -12.5], "r": 1.5},
                 {"at": [9, -21], "r": 2.0}, {"note": "ハマシギの 3 つ葉の州は展示が持つ"}],
    },
    "channels": [
        {"key": "main", "note": "本流。谷の口 → カワセミの淵 → 瀬（7 m で 0 → -0.35）→ ハマシギの州の南 → 蛇行 → 流れ口 → 湖",
         "width": 1.8, "depth": 0.25,
         "points": [[-44, -17], [-40, -19], [-34, -17.5], [-27, -19.5], [-21, -17.5], [-17, -15.5], [-10, -17],
                    [-9, -23], [-8, -28.5], [-8, -37]]},
        {"key": "braid", "note": "分かれ流れ。コサギの浅瀬・カルガモの深み・ダイサギの浅瀬をつないで本流へ戻る",
         "width": 1.2, "depth": 0.15,
         "points": [[-17, -15.5], [-12, -10], [-6, -7], [5, -8], [5, -14], [4, -19], [-4, -24], [-9, -23]]},
        {"key": "tancho-brook", "note": "崖下の冷たい湧水 → タンチョウの湿原 → 土手の下の丸太の橋 → 湖",
         "width": 0.8, "depth": 0.15, "points": [[30, -6.5], [28, -10], [26, -16], [23, -24], [22, -30.5], [22, -37]]},
        {"key": "warm-brook", "note": "温室 B の滝のぬるい水 → 床の小川 → 北の扉の脇 → パピルスの沼 → 堤の下の土管 → 塩の湖 → 湖",
         "width": 1.0, "depth": 0.2,
         "points": [[51.5, 13], [55, 7], [57.5, 1], [54, -4], [51.5, -8], [59, -10], [66.5, -8], [68, -16], [67, -24], [63, -34]]},
    ],
    "embankment": {"note": "湖と干潟を分ける浜の土手。天端 +0.6・幅 3 m・両側 1:5。流れ口 x=-8 で切れて橋",
                   "crest": [[-30, -30.5], [30, -30.5]], "y": 0.6, "width": 3.0, "side": "1:5"},
    "knoll": {"at": [-20, -33], "top_r": 5.0, "top_y": 1.2,
              "note": "浜の土手の西のふくらみ。頂から 1:8 で土手の高さ +0.6 まで、南はさらに 1:5 で干潟へ。北と東は 1:2 の小さな崖で湖へ"},
    "shoreline": {
        "note": "陸と湖面 -0.4 の境。陸は 1:6 で湖底 -1.9 へ（物見の丘の北は 1:2）。湖の水は世界が描く（x -90..100、z -210..-29 の 1 枚。干潟の薄い水と重ねない）",
        "points": [[-60, -34], [-40, -35], [-30, -37], [-27, -41], [-20, -41.5], [-14, -39.5], [-9, -37], [-8, -37],
                   [-4, -37], [8, -37], [15, -36], [24, -36.5], [30, -38.5], [38, -39], [45, -38], [48, -31],
                   [54, -27.5], [60, -28], [63, -36], [64, -60]],
    },
    "tancho_marsh": {"polygon": [[15, -10], [24, -8], [33, -9], [36, -14], [35, -21], [27, -24], [18, -23], [14, -17]],
                     "water": -0.1, "note": "雪の湿原。わき水。不整形の浅い水（深さ 0.05〜0.25）"},
    "africa": {"note": "ぬるい水の沼。湯気が立ち、霜も雪もない（ボゴリア湖の温泉のフラミンゴのように）",
               "papyrus_swamp": {"polygon": [[46, -3], [56.5, -3], [56.5, -13], [46, -13.5]], "water": -0.15},
               "salt_lagoon": {"polygon": [[61.5, -3], [71.5, -3.5], [72, -13], [61.5, -13]], "water": -0.15}},
}

water = [
    {"key": "spring", "name": "谷の湧水", "at": [-50, 21], "surface": 2.95},
    {"key": "brook", "name": "谷の小川", "surface": "2.95 → 0.0（棚田の段ごとに 0.4〜1.0 m 落ちる）。valley.stream の y は水面"},
    {"key": "riverside", "name": "カワセミの淵", "surface": 0.0, "note": "部品の水面は入れ物の y（0）"},
    {"key": "riffle", "name": "淵の下の瀬", "surface": "0.0 → -0.35（7 m）"},
    {"key": "wetland", "name": "干潟", "surface": -0.35},
    {"key": "outlet", "name": "流れ口", "at": [-8, -30.5], "surface": -0.38},
    {"key": "lake", "name": "湖", "surface": -0.4, "note": "世界が描く 1 枚の水（z -29 より北）。湖の部品の水面は消す"},
    {"key": "cold-spring", "name": "崖下の冷たい湧水", "at": [30, -6.5], "surface": -0.05},
    {"key": "tancho-marsh", "name": "タンチョウの雪の湿原", "surface": -0.1},
    {"key": "warm-fall", "name": "温室 B の滝（ぬるい湧水を引いた）", "at": [49.6, 12.6], "surface": "+3 → 0"},
    {"key": "africa", "name": "アフリカのぬるい沼（パピルスの沼・塩の湖）", "surface": -0.15},
    {"key": "penguin", "name": "岩場の入り江", "surface": 0.0, "note": "部品の水面。北の岩で湖とへだてる"},
]

# ---------------- 建物と工作物 ----------------
GB = (59.0, 16.0)
ramp_b = with_y(arc(GB[0], GB[1], 13.0, 222, 30, 14), 3.0, 0.0)  # 南西 → 南 → 東 → 北東
cliff_b = arc(GB[0], GB[1], 10.0, 210, 330, 8)                       # 岩の棚の縁（西の 1/3）

structures = [
    {"key": "center", "name": "ネイチャーセンター", "kind": "building", "rect": [-9, 9, 6, 16], "floor": 3.0,
     "eaves": 4.5, "ridge": 6.5, "structure": "木の軸組、切妻（棟は東西）。北の壁は崖の肩",
     "doors": {"south": [0, 16], "west": [-9, 11], "east": [9, 11]},
     "window": {"wall": "north", "from": [-7, 6], "to": [7, 6], "sill": 0.8, "head": 2.6},
     "inside": ["双眼鏡と野帳の台（南の扉の脇）", "窓の望遠鏡（杭のミサゴへ）(-3,6.6)", "窓の前の腰掛け 3 台"]},
    {"key": "forecourt", "name": "東の前庭", "kind": "deck", "rect": [9, 13, 9, 13], "deck": 3.0,
     "note": "帰り道・回廊・東の扉が集まる"},
    {"key": "hide", "name": "干潟の観察小屋", "kind": "building", "rect": [-32, -24, -7, -3.5], "floor": 0.0, "height": 2.6,
     "structure": "杭の上の板張り、片流れ。小屋そのものが、裏の道を鳥から隠す塀になる",
     "doors": {"south": [-28, -3.5]},
     "window": {"wall": "north", "from": [-31.5, -7], "to": [-24.5, -7], "sill": 0.95, "head": 1.75, "eaves_out": 0.8},
     "inside": ["窓台（幅 0.3）", "窓の前の長いベンチ（座ると目 1.2）", "ベンチの後ろに幅 1.2 m の通り"]},
    {"key": "reed-approach", "name": "小屋へ向かう道の葦の塀", "kind": "screen", "height": 2.0,
     "lines": [[[-36.4, -7.3], [-34, -3.9], [-32.2, -3.9]], [[-23.8, -3.9], [-21.8, -3.9]]],
     "note": "道の中心から 1.3 m 以上離す。小屋の南の壁（扉）の前は開ける"},
    {"key": "reed-boardwalk", "name": "木道の西の葦の塀", "kind": "screen", "height": 2.4,
     "lines": [[[-18.4, -3.4], [-18.4, -21]]], "peepholes": [[-18.4, -6], [-18.4, -10]],
     "note": "泥から立てて高さ 2.4（頂 +2.1、木道の床から 1.8）。木道の目 +1.9 からハマシギを隠す。のぞき穴 2 つ（高さ床から 1.3〜1.6）"},
    {"key": "reed-west", "name": "干潟の西の葦の帯", "kind": "screen", "height": 2.0,
     "lines": [[[-37, -16], [-37, -9], [-35.5, -6]]], "note": "谷の道とカワセミの岸からハマシギを隠す"},
    {"key": "boardwalk", "name": "干潟の木道", "kind": "deck", "width": 1.8, "rail": 0.9,
     "line3d": [[-24, 0.0, -1.8], [-21, 0.3, -2.2], [-17, 0.3, -2.2], [-17, 0.3, -12], [-17, 0.6, -15.5],
                [-17, 0.3, -19], [-17, 0.7, -23], [-17, 0.7, -24.5]],
     "note": "入口は 3 m の斜路。川の上は太鼓橋 +0.6。北の端は物見の丘の斜面へ上がって地面と同じ高さで終わる"},
    {"key": "tower", "name": "湖の展望塔", "kind": "tower", "rect": [-24, -16, -37, -29], "base": 1.2, "deck": 3.65,
     "structure": "木の 4 本柱の芯（4.4×4.4）のまわりを 1 周する斜路（幅 1.8、24.8 m、1:10.1）。上り口は南東の角。南→西→北→東の面の順に上り、3 つ目の北の面（湖側）で湖が正面に開ける。屋根なし。手すりは高さ 1.2・透ける作り（横桟 3 本と細い柱、当たり判定あり）",
     "note": "床 +3.65（目 5.25）。杭まで約 14 m"},
    {"key": "outlet-bridge", "name": "流れ口の橋", "kind": "bridge", "line": [[-9.5, -30.5], [-6.5, -30.5]], "deck": 0.6, "width": 3.0},
    {"key": "log-bridge", "name": "丸太の橋（タンチョウの小川）", "kind": "bridge", "line": [[21, -30.5], [23, -30.5]], "deck": 0.6, "width": 3.0},
    {"key": "overlook", "name": "湖畔の張り出し", "kind": "deck", "rect": [3, 9, -34.5, -31.5], "deck": 0.6, "rail": 1.1,
     "note": "締めでオオワシが氷へ降りるのを見る場所（北北西を向く）"},
    {"key": "corridor", "name": "ガラスの回廊", "kind": "corridor", "line": [[11, 11], [18, 16]], "floor": 3.0, "width": 2.5, "height": 2.8},
    {"key": "ghA", "name": "アジアとパプアの温室", "kind": "greenhouse", "circle": [30, 16, 12], "floor": 3.0, "wall": 4.0, "top": 10.0,
     "structure": "鉄の柱と垂直のガラス壁（高さ 4）＋浅い丸屋根（中央 10）", "doors": {"west": [18, 16], "east": [42, 16]}},
    {"key": "airlock", "name": "温室どうしの前室", "kind": "corridor", "line": [[42, 16], [44, 16]], "floor": 3.0, "width": 3.0, "height": 2.8,
     "note": "ガラスの小部屋。2 つの気候の間の扉"},
    {"key": "ghB", "name": "熱帯の森の温室", "kind": "greenhouse", "circle": [GB[0], GB[1], 15], "floor": 0.0, "wall": 5.0, "top": 12.0,
     "structure": "垂直のガラス壁（高さ 5）＋浅い丸屋根（中央 12）。西の 1/3 は段丘の続きの岩の棚（+3）で、縁は高さ 3 m の岩壁",
     "cliff": cliff_b, "waterfall": [49.3, 13.4], "plunge_pool": {"at": [51.5, 13], "r": 1.8},
     "mounds": [{"at": [55, 20.5], "r": 2.0, "y": 1.0}, {"at": [64.5, 11], "r": 2.0, "y": 1.0}],
     "doors": {"west_upper": [44, 16], "north": [59, 1]}},
    {"key": "canopy", "name": "樹冠の回廊", "kind": "deck", "deck": 3.0, "width": 2.0, "rail": 1.1,
     "line": [[44, 16], [50, 17.5], [51, 21.5], [ramp_b[0][0], ramp_b[0][2]]],
     "note": "岩の棚から岩壁の外へ 1 m 張り出す。オニオオハシの樹冠を 4 m 先に見る"},
    {"key": "spiral", "name": "温室 B の降りる斜路", "kind": "ramp", "line3d": ramp_b, "width": 2.0, "rail": 1.1,
     "note": "壁から 1 m 内側、南・東を回る（半径 13、約 1:14.5）"},
    {"key": "causeway", "name": "アフリカの堤の道", "kind": "path-structure", "line": [[59, 1], [59, -15]], "width": 2.2, "rail": 0.9,
     "widen": {"z": [-9, -3], "east_by": 1.0}, "culvert": [59, -10]},
    {"key": "flamingo-bay", "name": "フラミンゴを見る張り出し", "kind": "deck", "rect": [61.5, 64.5, -17.5, -14.5], "deck": 0.0, "rail": 0.9},
    {"key": "landing", "name": "見返りの段", "kind": "deck", "rect": [24.5, 28.5, -3.8, -1.2], "deck": 1.4, "rail": 1.1,
     "note": "帰り道の途中。崖の斜面を少し切って板を張る。北にタンチョウの湿原と湖"},
    {"key": "plaza", "name": "湖畔の広場", "kind": "deck", "rect": [32, 44, -37, -28], "deck": 0.3, "rail": 1.1,
     "note": "岬の板敷き。北と西の縁は手すり。締めでオオワシが頭上 4〜5 m を通る"},
    {"key": "lake-edge", "name": "湖の縁の岩と杭の列", "kind": "barrier", "height": 1.1,
     "lines": [[[-27, -41.5], [-20, -42.5], [-14, -40.5], [-9.5, -38]], [[-6.5, -38], [8, -38], [15, -37], [24, -37.5], [30, -39.5]]],
     "note": "岸から 1 m 沖に低い岩と杭を並べ、高さ 1.1 の当たり判定。物見の丘の崖の縁にも手すり。広場と張り出しは手すり"},
    {"key": "benches", "name": "ベンチ", "kind": "bench",
     "items": [{"at": [-27, 15.8], "faces": "north", "for": "ツバキ"}, {"at": [60.6, -6], "faces": "west", "for": "ハシビロコウ"},
               {"at": [36, -33], "faces": "west-northwest", "for": "広場（締め）"}, {"at": [-28, -5.2], "faces": "north", "for": "観察小屋の中"}]},
]

# ---------------- 道（点は [x, y, z]） ----------------
valley_pts = with_y([[-41, 19], [-45.5, 16.5], [-40, 12.5], [-35.5, 9], [-35, 0], [-37.5, -6.5]], 3.0, 0.15)
paths = [
    {"key": "arrive", "name": "森の小道", "loop": "arrive", "width": 2.5,
     "points": [[0, 5.0, 46], [-3, 4.4, 36], [3, 3.6, 26], [0, 3.0, 16]]},
    {"key": "satoyama", "name": "里山の小道", "loop": "outer", "width": 2.0,
     "points": [[-9, 3.0, 11], [-12, 3.0, 14], [-20, 3.0, 14], [-28, 3.0, 14.2], [-34, 3.0, 15], [-41, 3.0, 19]]},
    {"key": "valley", "name": "谷の小道", "loop": "outer", "width": 1.8, "points": valley_pts},
    {"key": "river-spur", "name": "カワセミの岸への枝道", "loop": "outer", "width": 1.8, "spur": True,
     "points": [[-37.5, 0.15, -6.5], [-39, 0.0, -10]], "end": "3×2 m のたまり場と手すり"},
    {"key": "screen-walk", "name": "葦の陰の道", "loop": "outer", "width": 1.8,
     "points": [[-37.5, 0.15, -6.5], [-35, 0.0, -3], [-32, 0.0, -1.8], [-24, 0.0, -1.8]]},
    {"key": "boardwalk", "name": "干潟の木道", "loop": "outer", "width": 1.8,
     "points": [[-24, 0.0, -1.8], [-21, 0.3, -2.2], [-17, 0.3, -2.2], [-17, 0.3, -12], [-17, 0.6, -15.5],
                [-17, 0.3, -19], [-17, 0.7, -23], [-17, 0.7, -24.5]]},
    {"key": "knoll", "name": "物見の丘の道", "loop": "outer", "width": 2.0,
     "points": [[-17, 0.7, -24.5], [-16.9, 1.2, -29.9]]},
    {"key": "tower-ramp", "name": "展望塔の斜路（1 周）", "loop": "outer", "width": 1.8, "spur": True,
     "points": [[-16.9, 1.2, -29.9], [-23.1, 1.81, -29.9], [-23.1, 2.43, -36.1], [-16.9, 3.04, -36.1], [-16.9, 3.65, -29.9]]},
    {"key": "knoll-down", "name": "丘から土手へ", "loop": "outer", "width": 2.0,
     "points": [[-16.9, 1.2, -29.9], [-10, 0.6, -30.5]]},
    {"key": "shore", "name": "湖畔の道（浜の土手の上）", "loop": "outer", "width": 2.2,
     "points": [[-10, 0.6, -30.5], [-6, 0.6, -30.5], [6, 0.6, -30.5], [22, 0.6, -30.5], [28, 0.6, -30.5], [32, 0.3, -31.5]]},
    {"key": "corridor", "name": "ガラスの回廊", "loop": "inner", "width": 2.5,
     "points": [[9, 3.0, 11], [11, 3.0, 11], [18, 3.0, 16]]},
    {"key": "ghA", "name": "温室 A の道", "loop": "inner", "width": 2.2,
     "points": [[18, 3.0, 16], [23, 3.0, 14.5], [29, 3.0, 13.5], [34, 3.0, 14.5], [42, 3.0, 16]]},
    {"key": "airlock", "name": "前室", "loop": "inner", "width": 3.0, "points": [[42, 3.0, 16], [44, 3.0, 16]]},
    {"key": "canopy", "name": "樹冠の回廊", "loop": "inner", "width": 2.0,
     "points": [[44, 3.0, 16], [50, 3.0, 17.5], [51, 3.0, 21.5], [ramp_b[0][0], 3.0, ramp_b[0][2]]]},
    {"key": "spiral", "name": "降りる斜路", "loop": "inner", "width": 2.0, "points": ramp_b},
    {"key": "ghB-floor", "name": "温室 B の床の道", "loop": "inner", "width": 2.0,
     "points": [[ramp_b[-1][0], 0.0, ramp_b[-1][2]], [61, 0.0, 9], [58.5, 0.0, 14], [55, 0.0, 13.5], [56.5, 0.0, 6.5], [59, 0.0, 1]]},
    {"key": "africa", "name": "堤の道", "loop": "inner", "width": 2.2, "points": [[59, 0.0, 1], [59, 0.0, -15]]},
    {"key": "rocks", "name": "岩場の道", "loop": "inner", "width": 2.2,
     "points": [[59, 0.0, -15], [61, 0.0, -17.5], [49, 0.0, -17.8], [44, 0.0, -24], [44, 0.3, -30]]},
    {"key": "return", "name": "帰り道（見返りの段）", "loop": "return", "width": 2.0,
     "points": [[36, 0.3, -28.5], [40, 0.0, -20], [40, 0.0, -6], [26, 1.4, -2.5], [11, 3.0, 7], [11, 3.0, 9]]},
]

# ---------------- 鳥の展示（y＝入れ物の高さ＝部品の地面） ----------------
def wade_y(water, depth):
    return round(water - depth, 3)

exhibits = [
    {"key": "feeder-suzume", "at": [-18.5, 10.5], "y": 3.0, "yaw": 0, "r": 0.6, "area": "satoyama", "bird": "スズメ"},
    {"key": "perch-jobitaki", "at": [-22, 10.5], "y": 3.0, "yaw": 0, "r": 0.6, "area": "satoyama", "bird": "ジョウビタキ"},
    {"key": "camellia-enaga", "at": [-25.5, 9.5], "y": 3.0, "yaw": 0.67, "r": 0.6, "area": "satoyama", "bird": "エナガ"},
    {"key": "camellia-mejiro", "at": [-29, 10], "y": 3.0, "yaw": -0.39, "r": 0.6, "area": "satoyama", "bird": "メジロ"},
    {"key": "camellia-shijukara", "at": [-32, 11.5], "y": 3.0, "yaw": 0.75, "r": 0.6, "area": "satoyama", "bird": "シジュウカラ"},
    {"key": "ground-kiji", "at": [-43.5, 5.5], "y": 1.2, "yaw": 0, "r": 4.0, "area": "satoyama", "bird": "キジ",
     "pad": "棚田の中の段（+1.2）。道との間に低い藪 0.6 m"},
    {"key": "riverside", "at": [-44, -12], "y": 0.0, "yaw": 0, "r": 5.0, "box": [-3.85, 3, -5, 5], "area": "satoyama", "bird": "カワセミ",
     "pad": "谷の口の淵。箱＋0.3 m の穴"},
    {"key": "wade-kosagi", "at": [-6, -7], "y": wade_y(-0.35, 0.10), "yaw": 0, "r": 2.67, "area": "wetland", "bird": "コサギ",
     "pad": "分かれ流れの浅瀬（流れの広がり、不整形）"},
    {"key": "pond-karugamo", "at": [5, -8], "y": -0.35, "yaw": 0, "r": 4.6, "area": "wetland", "bird": "カルガモ",
     "pad": "分かれ流れの深み（底 -0.75、不整形）"},
    {"key": "wade-hamashigi", "at": [-28, -13.5], "y": -0.37, "yaw": 0, "r": 5.6, "area": "wetland", "bird": "ハマシギ",
     "pad": "本流が運んだ泥の州（3 つ葉）。y は展示の底。展示の水は y+0.02＝-0.35、州の頂は y+0.05＝-0.32"},
    {"key": "wade-daisagi", "at": [4, -19], "y": wade_y(-0.35, 0.15), "yaw": 0, "r": 3.1, "area": "wetland", "bird": "ダイサギ"},
    {"key": "lake", "at": [0, -100], "y": -0.4, "yaw": 1.5708, "r": 75, "area": "lake", "bird": "ミサゴ・オオワシ",
     "perches": {"post": [-12, -44], "dead_tree": [15, -38], "ice": [[-12, -46], [0, -46], [12, -46]]},
     "pad": "湖の部品は止まり木・氷・魚の場所だけ使う（水面・湖底・砂の土手・草は消す）"},
    {"key": "wade-tancho", "at": [26, -16], "y": wade_y(-0.1, 0.217), "yaw": 0, "r": 5.9, "area": "winter", "bird": "タンチョウ",
     "pad": "雪の湿原（不整形 約 22×16 m）。東（帰り道側）はハンノキと葦の帯、北（湖畔の道側）は葦で、4 m の切れ目 1 つ"},
    {"key": "feeder-buncho", "at": [21, 12], "y": 3.0, "yaw": 0, "r": 0.6, "area": "asia", "bird": "文鳥"},
    {"key": "bottlebrush-goshikiseigai", "at": [28, 19], "y": 3.0, "yaw": 2.0, "r": 6.0, "area": "asia", "bird": "ゴシキセイガイインコ"},
    {"key": "fruit-ofucho", "at": [36.5, 10.5], "y": 3.0, "yaw": -1.3, "r": 1.8, "area": "asia", "bird": "オオフウチョウ",
     "pad": "踊りの枝の後ろに濃い葉"},
    {"key": "fruit-oniohashi", "at": [55, 20.5], "y": 1.0, "yaw": 2.5, "r": 6.0, "area": "tropics", "bird": "オニオオハシ"},
    {"key": "fruit-rurikongo", "at": [64.5, 11], "y": 1.0, "yaw": -0.8, "r": 6.0, "area": "tropics", "bird": "ルリコンゴウインコ"},
    {"key": "wade-hashibiroko", "at": [51.5, -8], "y": wade_y(-0.15, 0.20), "yaw": 0, "r": 4.63, "area": "africa", "bird": "ハシビロコウ",
     "pad": "パピルスの沼。西と北の縁にパピルス 2.5 m"},
    {"key": "wade-himeflamingo", "at": [66.5, -8], "y": wade_y(-0.15, 0.142), "yaw": 0, "r": 4.2, "area": "africa", "bird": "ヒメフラミンゴ",
     "pad": "浅い塩の湖。白い縁の泥。東は開ける"},
    {"key": "pool", "at": [55, -22], "y": 0.0, "yaw": 3.1416, "r": 5.3, "box": [-4.12, 5.3, -2, 2], "area": "shore", "bird": "フンボルトペンギン",
     "pad": "岩の入り江。北は 1.5 m の岩。箱＋0.3 m の穴"},
]

views = [
    {"key": "v-window", "at": [0, 6.8], "eye": 4.6, "dir": [0, -1], "fov": 100},
    {"key": "v-bench", "at": [-27, 15.8], "eye": 4.2, "dir": [0, -1], "fov": 80},
    {"key": "v-kiji", "at": [-35.4, 5.5], "eye": 2.8, "dir": [-1, 0], "fov": 80},
    {"key": "v-river", "at": [-39, -10], "eye": 1.6, "dir": [-1, 0], "fov": 70},
    {"key": "v-hide", "at": [-28, -6.3], "eye": 1.55, "dir": [0, -1], "fov": 80},
    {"key": "v-tower", "at": [-20, -33], "eye": 5.25, "dir": [0.4, -1], "fov": 90},
    {"key": "v-overlook", "at": [6, -33], "eye": 2.2, "dir": [-0.42, -0.91], "fov": 90},
    {"key": "v-canopy", "at": [50, 17.5], "eye": 4.6, "dir": [0.8, 0.6], "fov": 90},
    {"key": "v-africa", "at": [60.6, -6], "eye": 1.2, "dir": [-1, 0], "fov": 90},
    {"key": "v-flamingo", "at": [63, -16], "eye": 1.6, "dir": [0.4, -0.92], "fov": 80},
    {"key": "v-pool", "at": [54, -17.8], "eye": 1.6, "dir": [0, -1], "fov": 90},
    {"key": "v-landing", "at": [26.5, -2.5], "eye": 3.0, "dir": [0, -1], "fov": 100},
    {"key": "v-plaza", "at": [36, -33], "eye": 1.9, "dir": [-0.94, -0.34], "fov": 110},
]

events = [
    {"min": 2, "name": "ハマシギの群れの旋回", "at": [-28, -13.5], "see_from": ["v-hide", "v-tower"]},
    {"min": 6, "name": "ミサゴの飛び込み", "at": [-12, -44], "see_from": ["v-tower", "v-window"]},
    {"min": 10, "name": "ペンギンの散歩（岩場 → 広場 → 岩場）", "at": [55, -22], "see_from": ["v-pool", "v-plaza"]},
    {"min": 14, "name": "タンチョウの鳴き合いと舞い", "at": [26, -16], "see_from": ["v-landing", "湖畔の道の葦の切れ目 (26,-28.5)"]},
    {"min": 18, "name": "オオワシが東から広場の頭上 4〜5 m を通り、氷へ降りる", "at": [0, -46], "see_from": ["v-plaza", "v-overlook"]},
]

layout = {
    "about": "配置 v3（2026-12-10、Claude）。build-layout-v3.py が書く。v2 への講評を反映。設計の考え方は structure-v2.md。",
    "levels": LEVEL,
    "sun": dict(SUN, note="11 月末の朝 8 時すぎ。見る向きは北か西（日を背に）。各鳥から方位 125° の線上に、距離×0.32 より高い物を置かない（鳥に日が当たる）"),
    "walk": {"max_grade_path": "1:10", "max_grade_ramp": "1:12 前後", "max_step": 0.03, "rail_if_drop": 0.5, "rail_h": 1.1,
             "eye": 1.6, "player": "幅 0.8・高さ 1.6 のカプセル、5 m/s（開発用。本番は未確認）"},
    "spawn": {"at": [0, 46], "y": 5.0, "yaw": 0},
    "terrain": terrain, "water": water, "structures": structures, "paths": paths, "exhibits": exhibits,
    "views": views, "events": events,
}
with open(os.path.join(HERE, "layout-v3.json"), "w", encoding="utf-8") as f:
    json.dump(layout, f, ensure_ascii=False, indent=1)

# ---------------- 点検 ----------------
def seg_dist(p, a, b):
    (ax, az), (bx, bz), (px, pz) = a, b, p
    dx, dz = bx - ax, bz - az
    t = max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz or 1)))
    return math.dist(p, (ax + t * dx, az + t * dz))

print("== 道の勾配")
for p in paths:
    pts = p["points"]; L = 0; worst = None
    for a, b in zip(pts, pts[1:]):
        h = math.dist((a[0], a[2]), (b[0], b[2])); dy = abs(b[1] - a[1]); L += h
        if dy > 0.001:
            worst = h / dy if worst is None else min(worst, h / dy)
    print(f"  {p['key']:12s} {L:6.1f} m  " + ("平ら" if worst is None else f"1:{worst:.1f}"))

print("== 展示のふち → 一番近い道のふち（木は樹冠 1.8、ペンギンは池の短い辺 2.0、カワセミは箱）")
for e in exhibits:
    if e["key"] == "lake":
        continue
    rr = 1.8 if e["key"].startswith(("fruit-", "bottlebrush-")) else (2.0 if e["key"] == "pool" else (3.4 if e["key"] == "riverside" else e["r"]))
    best = (1e9, None)
    for p in paths:
        pts = [(q[0], q[2]) for q in p["points"]]
        for a, b in zip(pts, pts[1:]):
            d = seg_dist(tuple(e["at"]), a, b) - rr - p["width"] / 2
            if d < best[0]:
                best = (d, p["key"])
    print(f"  {e['bird']:12s} {best[0]:5.1f}  ({best[1]})")

print("== 展示どうし（ふちの間 1 m 未満。木どうしは飛ぶ輪で）")
for i, a in enumerate(exhibits):
    for b in exhibits[i + 1:]:
        if "lake" in (a["key"], b["key"]):
            continue
        g = math.dist(a["at"], b["at"]) - a["r"] - b["r"]
        if g < 1.0:
            print(f"  {a['bird']} × {b['bird']}: {g:.2f}")

print("== 温室（垂直の壁なので、床から壁の高さまでは半径いっぱい）")
for s in structures:
    if s.get("kind") != "greenhouse":
        continue
    cx, cz, R = s["circle"]
    for e in exhibits:
        d = math.dist(e["at"], (cx, cz))
        if d < R:
            print(f"  {s['key']} {e['bird']:12s} 届く {d + e['r']:.1f} / {R}（すき間 {R - d - e['r']:.1f}）")
    for p in paths:
        for q in p["points"]:
            d = math.dist((q[0], q[2]), (cx, cz))
            if R - 0.5 < d + p["width"] / 2 <= R + 0.01 and d < R:
                print(f"  {s['key']} 道 {p['key']} の点 {q} はガラスから {R - d - p['width'] / 2:.2f} m")

print("== 鳥に日が当たるか（センターの影：軒 4.5・棟 6.5、日 125°/18°）")
el = math.radians(SUN["elevation_deg"]); az = math.radians(SUN["azimuth_deg"])
to_sun = (math.sin(az), -math.cos(az))
for e in exhibits:
    if e["area"] != "satoyama":
        continue
    x, z = e["at"]; y = e["y"] + 0.9
    hit = None
    for t in [i * 0.25 for i in range(1, 200)]:
        px, pz = x + to_sun[0] * t, z + to_sun[1] * t
        h = y + t * math.tan(el)
        if -9 <= px <= 9 and 6 <= pz <= 16 and h < 3 + 6.5:
            hit = t; break
    print(f"  {e['bird']:8s} " + ("センターの影" if hit else "日なた"))
print("== 降りる斜路", ramp_b[0], "→", ramp_b[-1])
