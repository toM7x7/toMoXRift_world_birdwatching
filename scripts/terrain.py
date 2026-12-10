# 地形の高さの関数（Claude、2026-12-10）。配置 v3（design/layout-v3.json）の骨組みだけから作る。
# 座標はメートル。x は東、z は南（北は -z）、y は高さ（低地＝0）。
# あとで TypeScript に移すので、スカラーの式だけで書く（numpy は使わない）。
#
#   python scripts/terrain.py [layout.json]        … いくつかの点の高さを出す
#   import terrain（別の JSON を使うときは、import の前に環境変数 BIRD_LAYOUT に道筋を入れる）
#     height_base(x, z)   合成の 1〜3（基本・盛る・掘る）だけの地面
#     height(x, z)        4（台・建物の床・道の面）まで入れた地面
#     hole_at(x, z)       5（穴）。部品が自分の地面を持つ所なら展示の key
#     water_surface(x, z) その場所の水面（無ければ None）
#
# ---- 合成の順（JSON の terrain.compose のとおり） ----
#   1 基本：南の丘・段丘・崖・谷（棚田の段）・西の丘・低地
#   2 広く掘る（小さい方）：干潟のくぼみ（＋州）
#   3 盛る（大きい方）：浜の土手、物見の丘（干潟のくぼみより勝つ）
#   3b 掘る（小さい方）：タンチョウの湿原、アフリカの沼、湖底（物見の丘の北は 1:2 の崖）、川筋と谷の小川（土手を流れ口で切る）
#   4 台（上書き、まわり 1.5 m で混ぜる）：建物の床 → 展示の台 → 道の面（幅＋両側 0.5 m）
#   5 穴：箱＋0.3 m
#
# ---- JSON と structure-v2.md に書かれていないので、ここで決めたこと ----
#   a. 崖の線の端：西の端はそのまま真西へ、南東の端はそのまま真南へのばす。崖は 2 本の線の間を直線で結ぶ。
#   b. 南の丘：z 46 より南は z 58 で +9（1:3）、その先は +9。丘は段丘の側だけに乗る。
#   c. 谷底：棚田の段は z の範囲で平ら。段の間のすき間（0.5 m）が石積み。いちばん下の段の石積みも幅 0.5 m。
#      いちばん上の段より南は小川の高さにそい、湧水より南は 1:2 で上がる。
#   d. 谷の東：z ≥ 8 は東の縁（east_rim）から 1:2 で谷底まで下げる。
#      z < 8（縁の線が無い所）は floor_east_edge_x から東へ 1:2 で、東の地面（崖でも低地でも）へつなぐ。
#   e. 谷の西の岩の崖：小川の中心から 1.5 m 西で立ち上がり、幅 0.5 m で 3 m 上がる。その上は x＝-52 の +6 まで直線。
#      谷の口より北（z < -7）は、崖の足を x＝-48.5（カワセミの箱の西）に置く（z -7→-9 で移る）。
#   f. 谷の小川：stream の y は水面と読む（最初の点が湧水の水面 2.95 なので）。幅 1.2・深さ 0.2（structure-v1 の値）。
#   g. 川筋・小川の岸は 2:1（深さ 2 に対して幅 1）。底＝水面−深さ。水面は下の CHANNEL_SURFACE の決め方。
#   h. 干潟：くぼみの中は薄い水の面 -0.40。州は書かれた円だけ -0.30 にし、まわり 1 m で -0.40 へ下げる。
#   i. タンチョウの湿原：縁から 1:10 で深くなり、底は展示の y（水深 0.217）。アフリカの沼：縁から 1:4、底は中の展示の y。
#   j. 湖：岸の線から沖へ 1:6 で -1.9 まで。陸の側も岸の線で -0.4 になるよう 1:6 で頭を押さえる。
#      物見の丘だけは 1:2 の小さな崖で岸の線へ落ちる（JSON）。
#   k. 物見の丘：頂（半径 5、+1.2）から 1:8 で +0.6、その先は 1:5 で 0 まで。全周同じ形（北と東は j の崖が切る）。
#   l. 展示の台：半径 r が平ら。木の展示は温室の床・岩の塚（ghB.mounds）が台。カルガモは pad の説明の底 -0.75。
#   m. 建物の床として地面をそろえる物：センター・東の前庭・見返りの段・広場・温室 A・温室 B（岩の棚 +3 を含む）。
#      杭の上の物（観察小屋・木道・塔の斜路・樹冠の回廊・降りる斜路・橋・張り出し）は地面を変えない。
#   n. 温室 B の滝つぼは深さ 0.3、水面は床の 0.05 下。床の小川も同じ水面。
#   o. 森（高さ 8 m と仮定する所）：z ≥ 22 の段丘の側と、西の丘（x ≤ -52）。
#   p. 湖の両端（12-10 夜）：岸の線の両端から、湖は扇のように開く。西は (-90,-40) → (-130,-90) → (-220,-220)、
#      東は (85,-80) → (130,-110) → (220,-220)。岸で x -90..100、北へ行くほど広がって、遠景の湖
#      （mountainsTerrain.ts の lakeMask：半幅 120 m＋北へ 0.45 倍）につながる。その外は陸（遠景の畑へ続く）。
#   q. 西の岩の崖は湧水より南では崖でなく坂にする：崖の幅を、湧水から南へ 1 m ごとに 1.5 m 広げる。
#   r. 崖（scarp）の東の低地も、z 33 より南は南の丘に合わせて上がる（1:3 で上がり始め、段丘との差 3 m を保つ）。
#      温室 B の南に 9 m の壁ができないように。
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_LAYOUT = os.path.join(HERE, "..", "design", "layout-v3.json")
LAYOUT_PATH = os.environ.get("BIRD_LAYOUT") or (sys.argv[1] if __name__ == "__main__" and len(sys.argv) > 1 else DEFAULT_LAYOUT)
with open(LAYOUT_PATH, encoding="utf-8") as _f:
    LAYOUT = json.load(_f)

_T = LAYOUT["terrain"]
_LV = LAYOUT["levels"]
STRUCT = {s["key"]: s for s in LAYOUT["structures"]}
EXHIBITS = LAYOUT["exhibits"]
_WATER = {w["key"]: w for w in LAYOUT["water"]}

FAR = 300.0
HILL_OUTER_Z, HILL_OUTER_Y = 58.0, 9.0      # b
WALL_W = 0.5                                # c
VALLEY_SIDE = 2.0                           # 1:2（JSON）
RIM_Z0 = 8.0                                # d（east_rim の北の端）
CLIFF_OFF, CLIFF_W, CLIFF_H = 1.5, 0.5, 3.0  # e（高さ 3 m は JSON）
CLIFF_WIDEN = 1.5                           # q
EAST_RISE_Z, EAST_RISE_SLOPE = 33.0, 3.0    # r
WEST_FOOT_NORTH_X = -48.5                   # e
STREAM_W, STREAM_D = 1.2, 0.2               # f
BANK = 2.0                                  # g
BAR_SKIRT = 1.0                             # h
MARSH_SLOPE, SWAMP_SLOPE = 10.0, 4.0        # i
LAKE_SLOPE, BLUFF_SLOPE = 6.0, 2.0          # j（どちらも JSON）
KNOLL_SLOPE_1, KNOLL_SLOPE_2 = 8.0, 5.0     # k（JSON）
PAD_BLEND = 1.5                             # JSON の compose
SHOULDER = 0.5                              # JSON の compose
HOLE_MARGIN = 0.3                           # JSON の compose
CROWN_R = 1.8                               # 樹冠の半径
PAD_Y = {"pond-karugamo": -0.75}            # l
HOLE_KEYS = ("riverside", "pool")
FLOOR_RECTS = ("center", "forecourt", "landing", "plaza")              # m
RAISED_PATHS = ("boardwalk", "tower-ramp", "canopy", "spiral")         # m（杭・柱の上の道）
BRIDGES = ("outlet-bridge", "log-bridge")                              # m
POOL_D, POOL_WATER = 0.3, -0.05             # n
FOREST_FROM_Z = 27.0                        # o（12-10：鳥に日を当てるため 22→27）


# ---------- 図形の小道具 ----------
def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def seg_dist(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    L2 = dx * dx + dz * dz
    t = 0.0 if L2 == 0 else clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0.0, 1.0)
    return math.hypot(px - ax - t * dx, pz - az - t * dz)


def polyline_dist(px, pz, pts, closed=False):
    best = 1e9
    n = len(pts)
    for i in range(n if closed else n - 1):
        a, b = pts[i], pts[(i + 1) % n]
        d = seg_dist(px, pz, a[0], a[1], b[0], b[1])
        if d < best:
            best = d
    return best


def polyline_near(px, pz, pts):
    """折れ線 [x, z, v] のいちばん近い点までの距離と、そこでの v（直線補間）。"""
    best_d, best_v = 1e9, 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        dx, dz = b[0] - a[0], b[1] - a[1]
        L2 = dx * dx + dz * dz
        t = 0.0 if L2 == 0 else clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / L2, 0.0, 1.0)
        d = math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz)
        if d < best_d:
            best_d, best_v = d, a[2] + (b[2] - a[2]) * t
    return best_d, best_v


def in_polygon(px, pz, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i][0], poly[i][1]
        xj, zj = poly[j][0], poly[j][1]
        if (zi > pz) != (zj > pz) and px < (xj - xi) * (pz - zi) / (zj - zi) + xi:
            inside = not inside
        j = i
    return inside


def interp(v, xs, ys):
    if v <= xs[0]:
        return ys[0]
    for i in range(1, len(xs)):
        if v <= xs[i]:
            t = (v - xs[i - 1]) / (xs[i] - xs[i - 1])
            return ys[i - 1] + (ys[i] - ys[i - 1]) * t
    return ys[-1]


def rect_dist(x, z, r):
    """長方形 [x0, x1, z0, z1] の外までの距離（中は 0）。"""
    return math.hypot(max(r[0] - x, 0.0, x - r[1]), max(r[2] - z, 0.0, z - r[3]))


def blend(h, y, d, width=PAD_BLEND):
    """台の値 y を、台の外 d（m）の所でまわりの地面 h に混ぜる。"""
    if d <= 0:
        return y
    if d >= width:
        return h
    return y + (h - y) * d / width


def bearing(cx, cz, x, z):
    """中心から見た方位（北から時計回り、度）。"""
    return math.degrees(math.atan2(x - cx, -(z - cz))) % 360


# ---------- 骨組み（JSON から） ----------
LOWLAND = _LV["lowland"]
TERRACE_Y = _T["terrace"]["y"]
SCARP_TOP = [[-FAR, _T["scarp_top"][0][1]]] + _T["scarp_top"] + [[_T["scarp_top"][-1][0], FAR]]      # a
SCARP_FOOT = [[-FAR, _T["scarp_foot"][0][1]]] + _T["scarp_foot"] + [[_T["scarp_foot"][-1][0], FAR]]  # a
TOP_POLY = SCARP_TOP + [[-FAR, FAR]]
FOOT_POLY = SCARP_FOOT + [[-FAR, FAR]]
HILL = _T["hill"]
WEST_X, WEST_Y = _T["west_hill"]["x_le"], _T["west_hill"]["y"]

_V = _T["valley"]
STREAM = _V["stream"]                                  # [x, z, 水面]、上流（南）→下流（北）
STREAM_XZ = [[p[0], p[1]] for p in STREAM]
STREAM_PROFILE = [[p[0], p[1], p[2]] for p in STREAM]
_SZ = [p[1] for p in reversed(STREAM)]
_SX = [p[0] for p in reversed(STREAM)]
_SY = [p[2] for p in reversed(STREAM)]
STREAM_Z_NORTH, STREAM_Z_SOUTH = _SZ[0], _SZ[-1]
VALLEY_EDGE_X = _V["floor_east_edge_x"]
EAST_RIM = _V["east_rim"]
VALLEY_POLY = EAST_RIM + [[-FAR, EAST_RIM[-1][1]], [-FAR, RIM_Z0], [EAST_RIM[0][0], RIM_Z0]]
TERRACES = sorted(_V["terraces"], key=lambda t: t["z"][0])        # 北（低い段）から


def _make_floor_table():
    zs, ys = [], []
    prev = LOWLAND
    for i, t in enumerate(TERRACES):
        z0, z1 = t["z"]
        lo = (TERRACES[i - 1]["z"][1] if i else z0 - WALL_W)
        zs += [lo, z0, z1]
        ys += [prev, t["y"], t["y"]]
        prev = t["y"]
    top = TERRACES[-1]["z"][1] + WALL_W
    if top < STREAM_Z_SOUTH:
        zs += [top, STREAM_Z_SOUTH]
        ys += [interp(top, _SZ, _SY), _SY[-1]]
    return zs, ys


_FZ, _FY = _make_floor_table()

HOLLOW = _T["wetland_hollow"]["polygon"]
HOLLOW_WATER = _T["wetland_hollow"]["water"]
HOLLOW_SLOPE = 4.0                                     # 1:4（JSON）
SHEET_Y, BAR_Y = _LV["wet_sheet"], _LV["wet_bar"]
BARS = [b for b in _T["wetland_hollow"]["bars"] if "at" in b]
EMB = _T["embankment"]
EMB_SLOPE = 5.0                                        # 1:5（JSON）
KNOLL = _T["knoll"]
SHORE = _T["shoreline"]["points"]
SHORE_WEST = [[-FAR, -FAR], [-220.0, -220.0], [-130.0, -90.0], [-90.0, -40.0]]                    # p
SHORE_EAST = [[85.0, -80.0], [130.0, -110.0], [220.0, -220.0], [FAR, -FAR]]                         # p
SHORE_EXT = SHORE_WEST + SHORE + SHORE_EAST
LAKE_POLY = SHORE_EXT + [[-FAR, -FAR]]
LAKE_Y, LAKE_BED = _LV["lake_water"], _LV["lake_bed"]
MARSH = _T["tancho_marsh"]
SWAMPS = [_T["africa"]["papyrus_swamp"], _T["africa"]["salt_lagoon"]]
EX = {e["key"]: e for e in EXHIBITS}
MARSH_BED = EX["wade-tancho"]["y"]
SWAMP_BED = [EX["wade-hashibiroko"]["y"], EX["wade-himeflamingo"]["y"]]

GHA, GHB = STRUCT["ghA"], STRUCT["ghB"]
_cb = [bearing(GHB["circle"][0], GHB["circle"][1], p[0], p[1]) for p in GHB["cliff"]]
SHELF_B0, SHELF_B1 = min(_cb), max(_cb)                # 岩の棚の方位の範囲（西の 1/3）
SHELF_R = math.hypot(GHB["cliff"][0][0] - GHB["circle"][0], GHB["cliff"][0][1] - GHB["circle"][1])
SHELF_Y = TERRACE_Y
POOL = GHB["plunge_pool"]


def _along(points, values_at):
    """折れ線の各点に水面の高さを付ける。values_at は {点の番号: 値}。間は道のりで直線補間。"""
    L = [0.0]
    for a, b in zip(points, points[1:]):
        L.append(L[-1] + math.dist(a, b))
    ks = sorted(values_at)
    out = []
    for i, p in enumerate(points):
        v = interp(L[i], [L[k] for k in ks], [values_at[k] for k in ks])
        out.append([p[0], p[1], v])
    return out


def _make_channels():
    """川筋ごとに [x, z, 水面] の列を作る（g）。"""
    out = []
    for c in _T["channels"]:
        pts = c["points"]
        n = len(pts) - 1
        if c["key"] == "main":
            # カワセミの淵（0）から 7 m の瀬で干潟の水面へ。蛇行の終わり（終わりから 3 つ目の点）から湖面へ直線で下げる。
            riffle = 7.0
            a, b = pts[0], pts[1]
            first = math.dist(a, b)
            if first < riffle:
                c2, d2 = pts[1], pts[2]
                t = (riffle - first) / math.dist(c2, d2)
                pts = pts[:2] + [[c2[0] + (d2[0] - c2[0]) * t, c2[1] + (d2[1] - c2[1]) * t]] + pts[2:]
                n += 1
                prof = _along(pts, {0: _WATER["riverside"]["surface"], 2: HOLLOW_WATER, n - 2: HOLLOW_WATER, n: LAKE_Y})
            else:
                prof = _along(pts, {0: _WATER["riverside"]["surface"], 1: HOLLOW_WATER, n - 2: HOLLOW_WATER, n: LAKE_Y})
        elif c["key"] == "braid":
            prof = _along(pts, {0: HOLLOW_WATER, n: HOLLOW_WATER})
        elif c["key"] == "tancho-brook":
            # 冷たい湧水（-0.05）→ 湿原（-0.1、2〜4 つ目の点）→ 湖面
            prof = _along(pts, {0: _WATER["cold-spring"]["surface"], 1: MARSH["water"], 3: MARSH["water"], n: LAKE_Y})
        elif c["key"] == "warm-brook":
            # 滝つぼ・床の小川（床の 0.05 下、北の扉まで）→ 沼（-0.15、4〜7 つ目の点）→ 湖面
            sw = SWAMPS[0]["water"]
            prof = _along(pts, {0: POOL_WATER, 2: POOL_WATER, 3: sw, 6: sw, n: LAKE_Y})
        else:
            prof = _along(pts, {0: LOWLAND, n: LOWLAND})
        out.append({"key": c["key"], "width": c["width"], "depth": c["depth"], "profile": prof,
                    "xz": [[p[0], p[1]] for p in prof]})
    return out


CHANNELS = _make_channels()
WARM = next(c for c in CHANNELS if c["key"] == "warm-brook")


def is_tree(e):
    return e["key"].startswith(("fruit-", "bottlebrush-"))


PADS = [(e["at"][0], e["at"][1], e["r"], PAD_Y.get(e["key"], e["y"]), e["key"])
        for e in EXHIBITS if e["key"] not in HOLE_KEYS and e["key"] != "lake" and not is_tree(e)]   # l
MOUNDS = [(m["at"][0], m["at"][1], m["r"], m["y"]) for m in GHB["mounds"]]
GROUND_PATHS = [p for p in LAYOUT["paths"] if p["key"] not in RAISED_PATHS]
BRIDGE_LINES = [STRUCT[k]["line"] for k in BRIDGES]


# ---------- 1 基本 ----------
def hill_level(z):
    if z <= HILL["from_z"]:
        return TERRACE_Y
    if z <= HILL["to_z"]:
        return HILL["y_from"] + (HILL["y_to"] - HILL["y_from"]) * (z - HILL["from_z"]) / (HILL["to_z"] - HILL["from_z"])
    if z <= HILL_OUTER_Z:
        return HILL["y_to"] + (HILL_OUTER_Y - HILL["y_to"]) * (z - HILL["to_z"]) / (HILL_OUTER_Z - HILL["to_z"])
    return HILL_OUTER_Y


def upland(x, z):
    """段丘・丘・崖。崖は上の線までの距離と下の線までの距離の比で下げる。"""
    top = hill_level(z)
    if in_polygon(x, z, TOP_POLY):
        return top
    low = lowland_level(z)
    if not in_polygon(x, z, FOOT_POLY):
        return low
    d_top = polyline_dist(x, z, SCARP_TOP)
    d_foot = polyline_dist(x, z, SCARP_FOOT)
    return low + (top - low) * d_foot / (d_foot + d_top)


def lowland_level(z):
    """r：崖の東の低地。z 33 より南は丘に合わせて上がる。"""
    return LOWLAND + max(0.0, min(hill_level(z) - TERRACE_Y, (z - EAST_RISE_Z) / EAST_RISE_SLOPE))


def valley_floor(z):
    """谷底（棚田の段）の高さ。"""
    if z > STREAM_Z_SOUTH:
        return min(_SY[-1] + (z - STREAM_Z_SOUTH) / VALLEY_SIDE, hill_level(z))
    return interp(z, _FZ, _FY)


def cliff_foot_x(z):
    """西の岩の崖の足。"""
    foot = interp(z, _SZ, _SX) - CLIFF_OFF
    if z >= STREAM_Z_NORTH:
        return foot
    t = clamp((STREAM_Z_NORTH - z) / 2.0, 0.0, 1.0)
    return foot + (WEST_FOOT_NORTH_X - foot) * t


def valley(x, z, h):
    floor = valley_floor(z)
    foot = cliff_foot_x(z)
    if x < foot:                                        # 西：岩の崖 → 西の丘
        west = max(WEST_Y, hill_level(z))
        cw = CLIFF_W + max(0.0, z - STREAM_Z_SOUTH) * CLIFF_WIDEN       # q
        if x >= foot - cw:
            return min(west, floor + CLIFF_H * (foot - x) / cw)
        top = min(west, floor + CLIFF_H)
        t = clamp((foot - cw - x) / max(0.01, foot - cw - WEST_X), 0.0, 1.0)
        return top + (west - top) * t
    if z >= RIM_Z0:                                     # 東：縁の線から 1:2
        if not in_polygon(x, z, VALLEY_POLY):
            return h
        d = polyline_dist(x, z, EAST_RIM)
        return min(h, max(floor, h - d / VALLEY_SIDE))
    if x <= VALLEY_EDGE_X:
        return floor
    d = (x - VALLEY_EDGE_X) / VALLEY_SIDE
    return floor + clamp(h - floor, -d, d)


def base(x, z):
    return valley(x, z, upland(x, z))


# ---------- 2 盛る ----------
def embankment(x, z):
    a, b = EMB["crest"]
    d = seg_dist(x, z, a[0], a[1], b[0], b[1])
    return EMB["y"] - max(0.0, d - EMB["width"] / 2) / EMB_SLOPE


def knoll(x, z):
    d = math.hypot(x - KNOLL["at"][0], z - KNOLL["at"][1])
    if d <= KNOLL["top_r"]:
        return KNOLL["top_y"]
    k = KNOLL["top_y"] - (d - KNOLL["top_r"]) / KNOLL_SLOPE_1
    if k >= EMB["y"]:
        return k
    d1 = KNOLL["top_r"] + (KNOLL["top_y"] - EMB["y"]) * KNOLL_SLOPE_1
    return EMB["y"] - (d - d1) / KNOLL_SLOPE_2


def raised(x, z, h):
    return max(h, embankment(x, z), knoll(x, z))


# ---------- 3 掘る ----------
def shore_signed(x, z):
    """岸の線までの距離。陸の側が正、湖の側が負。"""
    d = polyline_dist(x, z, SHORE_EXT)
    return -d if in_polygon(x, z, LAKE_POLY) else d


def is_lake(x, z):
    return in_polygon(x, z, LAKE_POLY)


def dig_hollow(x, z, h):
    if not in_polygon(x, z, HOLLOW):
        return h
    d = polyline_dist(x, z, HOLLOW, closed=True)
    h = min(h, max(SHEET_Y, LOWLAND - d / HOLLOW_SLOPE))
    for b in BARS:                                      # 州
        db = math.hypot(x - b["at"][0], z - b["at"][1]) - b["r"]
        if db < BAR_SKIRT:
            h = max(h, min(h + 1.0, BAR_Y - max(0.0, db) * (BAR_Y - SHEET_Y) / BAR_SKIRT)) if h <= BAR_Y + 1e-9 else h
    return h


def dig_polygon(x, z, h, poly, bed, slope):
    if not in_polygon(x, z, poly):
        return h
    d = polyline_dist(x, z, poly, closed=True)
    return min(h, max(bed, LOWLAND - d / slope))


def dig_lake(x, z, h, sd):
    if sd <= 0:
        return min(h, max(LAKE_BED, LAKE_Y + sd / LAKE_SLOPE))
    cap = LAKE_Y + sd / LAKE_SLOPE
    k = knoll(x, z)
    if k > 0:
        cap = max(cap, min(k, LAKE_Y + sd / BLUFF_SLOPE))
    return min(h, cap)


def dig_ditch(x, z, h, profile, width, depth):
    """溝。底＝水面−深さ、岸は 2:1。"""
    d, surf = polyline_near(x, z, profile)
    if d > width / 2 + 3.0:
        return h
    return min(h, surf - depth + max(0.0, d - width / 2) * BANK)


def dug(x, z, h):
    sd = shore_signed(x, z)
    h = dig_polygon(x, z, h, MARSH["polygon"], MARSH_BED, MARSH_SLOPE)
    for s, bed in zip(SWAMPS, SWAMP_BED):
        h = dig_polygon(x, z, h, s["polygon"], bed, SWAMP_SLOPE)
    h = dig_lake(x, z, h, sd)
    for c in CHANNELS:
        h = dig_ditch(x, z, h, c["profile"], c["width"], c["depth"])
    if STREAM_Z_NORTH - 2 <= z <= STREAM_Z_SOUTH + 2:
        h = dig_ditch(x, z, h, STREAM_PROFILE, STREAM_W, STREAM_D)
    return h


def height_base(x, z):
    """合成の 1〜3 だけの地面（道・台・床をそろえる前）。"""
    return dug(x, z, raised(x, z, dig_hollow(x, z, base(x, z))))


# ---------- 4 台 ----------
def ghb_floor(x, z):
    """温室 B の中の地面：床 0、西の 1/3 は岩の棚 +3、滝つぼと床の小川、木の塚。"""
    cx, cz, R = GHB["circle"]
    d = math.hypot(x - cx, z - cz)
    if d > SHELF_R and SHELF_B0 <= bearing(cx, cz, x, z) <= SHELF_B1:
        return SHELF_Y
    h = GHB["floor"]
    for mx, mz, mr, my in MOUNDS:
        h = blend(h, my, math.hypot(x - mx, z - mz) - mr)
    dp = math.hypot(x - POOL["at"][0], z - POOL["at"][1])
    if dp < POOL["r"]:
        h = min(h, POOL_WATER - POOL_D + max(0.0, dp - (POOL["r"] - POOL_D / BANK)) * BANK)
    return dig_ditch(x, z, h, WARM["profile"], WARM["width"], WARM["depth"])


def floors(x, z, h):
    for key in FLOOR_RECTS:
        s = STRUCT[key]
        h = blend(h, s.get("floor", s.get("deck")), rect_dist(x, z, s["rect"]))
    cx, cz, R = GHA["circle"]
    h = blend(h, GHA["floor"], math.hypot(x - cx, z - cz) - R)
    cx, cz, R = GHB["circle"]
    d = math.hypot(x - cx, z - cz)
    if d <= R:
        return ghb_floor(x, z)
    if d < R + PAD_BLEND:                               # 壁のすぐ外は、壁の足もとの高さへ混ぜる
        k = R / d
        h = blend(h, ghb_floor(cx + (x - cx) * k * 0.999, cz + (z - cz) * k * 0.999), d - R)
    return h


def exhibit_pads(x, z, h):
    for px, pz, r, y, _key in PADS:
        h = blend(h, y, math.hypot(x - px, z - pz) - r)
    return h


def path_surface(x, z, h):
    """道の面：いちばん近い地面の道の、幅＋両側 0.5 m をその高さに。橋の区間は除く。"""
    best_d, best_y, on_bridge = 1e9, 0.0, False
    for p in GROUND_PATHS:
        half = p["width"] / 2 + SHOULDER
        pts = p["points"]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            dx, dz = b[0] - a[0], b[2] - a[2]
            L2 = dx * dx + dz * dz
            t = 0.0 if L2 == 0 else clamp(((x - a[0]) * dx + (z - a[2]) * dz) / L2, 0.0, 1.0)
            qx, qz = a[0] + t * dx, a[2] + t * dz
            d = math.hypot(x - qx, z - qz) - half
            if d < best_d and d < PAD_BLEND:
                best_d, best_y = d, a[1] + (b[1] - a[1]) * t
                on_bridge = any(seg_dist(qx, qz, bl[0][0], bl[0][1], bl[1][0], bl[1][1]) < 0.05 for bl in BRIDGE_LINES)
    if best_d >= PAD_BLEND or on_bridge:
        return h
    return blend(h, best_y, best_d)


def height(x, z):
    """地面の高さ（合成の 1〜4）。穴（hole_at）の中でも骨組みの値を返す。"""
    h = height_base(x, z)
    h = floors(x, z, h)
    h = exhibit_pads(x, z, h)
    if math.hypot(x - GHB["circle"][0], z - GHB["circle"][1]) > GHB["circle"][2]:
        h = path_surface(x, z, h)
    return h


# ---------- 5 穴 ----------
def box_local(e, x, z):
    """展示の箱の中の座標（world = at + rotY(yaw)·local の逆）。"""
    dx, dz = x - e["at"][0], z - e["at"][1]
    c, s = math.cos(e["yaw"]), math.sin(e["yaw"])
    return c * dx - s * dz, s * dx + c * dz


def box_corners(e, margin=0.0):
    x0, x1, z0, z1 = e["box"]
    c, s = math.cos(e["yaw"]), math.sin(e["yaw"])
    out = []
    for lx, lz in ((x0 - margin, z0 - margin), (x1 + margin, z0 - margin), (x1 + margin, z1 + margin), (x0 - margin, z1 + margin)):
        out.append([e["at"][0] + c * lx + s * lz, e["at"][1] - s * lx + c * lz])
    return out


HOLES = [e for e in EXHIBITS if e["key"] in HOLE_KEYS]


def hole_at(x, z):
    for e in HOLES:
        lx, lz = box_local(e, x, z)
        b = e["box"]
        if b[0] - HOLE_MARGIN <= lx <= b[1] + HOLE_MARGIN and b[2] - HOLE_MARGIN <= lz <= b[3] + HOLE_MARGIN:
            return e["key"]
    return None


# ---------- 水面と森 ----------
def water_surface(x, z):
    """その場所の水面の高さ。水の系統の外なら None。height より低ければ水は見えない。"""
    if in_polygon(x, z, MARSH["polygon"]):
        return MARSH["water"]
    for s in SWAMPS:
        if in_polygon(x, z, s["polygon"]):
            return s["water"]
    if in_polygon(x, z, HOLLOW):
        return HOLLOW_WATER
    cx, cz, R = GHB["circle"]
    if math.hypot(x - POOL["at"][0], z - POOL["at"][1]) <= POOL["r"]:
        return POOL_WATER
    for c in CHANNELS:
        d, surf = polyline_near(x, z, c["profile"])
        if d <= c["width"] / 2 + c["depth"] / BANK + 0.05:
            return surf
    if STREAM_Z_NORTH <= z <= STREAM_Z_SOUTH + STREAM_W:
        d, surf = polyline_near(x, z, STREAM_PROFILE)
        if d <= STREAM_W / 2 + STREAM_D / BANK + 0.05:
            return surf
    if is_lake(x, z):
        return LAKE_Y
    return None


def is_forest(x, z):
    """森（高い木）のある所（o）。道の上かどうかは見ない。"""
    return x <= WEST_X or (z >= FOREST_FROM_Z and in_polygon(x, z, TOP_POLY))


if __name__ == "__main__":
    print("layout:", os.path.normpath(LAYOUT_PATH))
    for name, x, z in [("入口", 0, 46), ("センター", 0, 11), ("崖の中ほど", 0, 3), ("干潟の薄い水", 0, -5), ("州", -10, -13),
                       ("カルガモの深み", 5, -8), ("浜の土手", 0, -30.5), ("湖", 0, -44), ("棚田の上の段", -43, 13),
                       ("キジの段", -43.5, 5.5), ("棚田の下の段", -43, -2), ("岩の崖の上", -51.5, 5), ("物見の丘", -20, -33),
                       ("温室 B の床", 60, 16), ("岩の棚", 46, 16), ("オニオオハシの塚", 55, 20.5), ("タンチョウ", 26, -16),
                       ("パピルスの沼", 51.5, -8), ("本流（干潟）", -27, -19.5), ("流れ口", -8, -30.5)]:
        print(f"{name:10s} ({x:6.1f},{z:6.1f})  1〜3 {height_base(x, z):6.2f}  1〜4 {height(x, z):6.2f}  水面 {water_surface(x, z)}  穴 {hole_at(x, z)}")
