# 構造配置図・断面図・立体の点検（Claude、2026-12-10）。
# 配置の JSON（既定は design/layout-v3.json）と scripts/terrain.py の高さの関数から、次の 3 つを書く。
#   design/plan-vN.png        配置図（北が上、等高線 0.5 m）
#   design/section-vN.png     断面図 4 本（高さ 3 倍）
#   design/plan-vN-check.md   点検の数字（勾配・すき間・温室・見通し・日の向き・回りの長さ・食い違い・日当たり・道と地面）
# 使い方： python scripts/plan-map.py [layout.json] [plan] [section] [check]   （何も付けなければ v3 の全部）
#   N は JSON の名前（layout-vN.json）から取る。
# 要るもの：Python 3、Pillow、numpy。レイアウトは変えない（読むだけ）。
import hashlib
import math
import os
import re
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
DESIGN = os.path.join(HERE, "..", "design")
_json = [a for a in sys.argv[1:] if a.lower().endswith(".json")]
LAYOUT_PATH = os.path.abspath(_json[0]) if _json else os.path.join(DESIGN, "layout-v3.json")
os.environ["BIRD_LAYOUT"] = LAYOUT_PATH
sys.path.insert(0, HERE)
import terrain as T  # noqa: E402

L = T.LAYOUT
VER = (re.search(r"v(\d+)", os.path.basename(LAYOUT_PATH)) or [0, "x"])[1]
OUT_PLAN = os.path.join(DESIGN, f"plan-v{VER}.png")
OUT_SECTION = os.path.join(DESIGN, f"section-v{VER}.png")
OUT_CHECK = os.path.join(DESIGN, f"plan-v{VER}-check.md")
FONT_R = "C:/Windows/Fonts/BIZ-UDGothicR.ttc"
FONT_B = "C:/Windows/Fonts/BIZ-UDGothicB.ttc"
DATE = "2026-12-10"

STRUCT = T.STRUCT
PATHS = L["paths"]
PATH = {p["key"]: p for p in PATHS}
EXH = {e["key"]: e for e in L["exhibits"]}
VIEWS = {v["key"]: v for v in L["views"]}
SUN_AZ, SUN_EL = L["sun"]["azimuth_deg"], L["sun"]["elevation_deg"]
SUN_RULE = 0.32           # sun.note：距離×0.32 より高い物を置かない
EYE = L["walk"]["eye"]
POST = EXH["lake"]["perches"]["post"]
DEAD_TREE = EXH["lake"]["perches"]["dead_tree"]
ICE = EXH["lake"]["perches"]["ice"]
GHS = ("ghA", "ghB")

# ---- JSON に無いので、ここで置いた値（図と点検の前提） ----
POST_TOP = 1.9            # 杭の頂（依頼の値）
DEAD_TREE_TOP = 9.6       # 枯れ木の頂（依頼の値）
ICE_D, ICE_TOP = 3.0, -0.2   # 氷の直径（2〜4 m）と上の面（依頼の値）
TREE_H = 3.7              # 果樹・ブラシノキの高さ（依頼の値）
FOREST_H = 8.0            # 森の木の高さ（依頼の仮定）
ROOFED_H = 2.8            # 回廊・前室の高さ（JSON）
TOWER_RAIL = 1.2          # JSON の塔の説明
TOWER_CORE = 4.4          # 塔の芯（上の床）の一辺（JSON の塔の説明）
VIEW_NAME = {"v-window": "センターの窓", "v-hide": "観察小屋", "v-tower": "展望塔", "v-river": "カワセミの岸",
             "v-kiji": "キジを見る所", "v-bench": "ツバキのベンチ", "v-canopy": "樹冠の回廊", "v-overlook": "湖畔の張り出し",
             "v-africa": "ハシビロコウのベンチ", "v-flamingo": "フラミンゴの張り出し", "v-pool": "ペンギンの前",
             "v-landing": "見返りの段", "v-plaza": "広場"}
VIEW_FLOOR = {"v-window": ("center", "floor", "センターの床"), "v-hide": ("hide", "floor", "小屋の床"), "v-tower": ("tower", "deck", "塔の床"),
              "v-plaza": ("plaza", "deck", "広場の床"), "v-overlook": ("overlook", "deck", "張り出しの床"),
              "v-landing": ("landing", "deck", "見返りの段の床"), "v-flamingo": ("flamingo-bay", "deck", "張り出しの床")}
DECK_KIND = {"boardwalk": "木道（杭）", "tower-ramp": "塔の斜路（柱）", "corridor": "回廊の床", "ghA": "温室 A の床", "airlock": "前室の床",
             "canopy": "床板（岩の棚＋張り出し）", "spiral": "斜路（柱）", "ghB-floor": "温室 B の床", "africa": "堤"}
INDOOR_RAMP = ("spiral",)
DOC_GAP = {"スズメ": 1.9, "ジョウビタキ": 1.9, "エナガ": 3.0, "メジロ": 2.7, "シジュウカラ": 1.6, "キジ": 2.8, "カワセミ": 1.1,
           "コサギ": 7.4, "ダイサギ": 7.3, "タンチョウ": 6.2, "文鳥": 1.3, "ゴシキセイガイインコ": 2.4,
           "オオフウチョウ": 1.5, "オニオオハシ": 1.3, "ルリコンゴウインコ": 1.1, "ハシビロコウ": 1.8, "ヒメフラミンゴ": 2.2,
           "フンボルトペンギン": 1.2}   # structure-v2 §5「人まで」
OUTER = ["satoyama", "valley", "river-spur", "river-spur", "screen-walk", "boardwalk", "knoll", "tower-ramp", "tower-ramp", "knoll-down", "shore"]
INNER = ["corridor", "ghA", "airlock", "canopy", "spiral", "ghB-floor", "africa", "rocks"]


# ====================================================================
# 図形の小道具
# ====================================================================
def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def seg_point(p, a, b):
    return T.seg_dist(p[0], p[1], a[0], a[1], b[0], b[1])


def seg_cross(a, b, c, d):
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


def seg_seg(a, b, c, d):
    if seg_cross(a, b, c, d):
        return 0.0
    return min(seg_point(a, c, d), seg_point(b, c, d), seg_point(c, a, b), seg_point(d, a, b))


def shape(name, pts, rad=0.0, closed=False):
    """点列＋ふくらみ（半径）で形を表す。closed なら多角形。"""
    n = len(pts)
    segs = [(pts[i], pts[(i + 1) % n]) for i in range(n if closed else max(1, n - 1))] if n > 1 else [(pts[0], pts[0])]
    return {"name": name, "segs": segs, "rad": rad, "poly": pts if closed else None}


def gap(s1, s2):
    """2 つの形のふちの間（負なら重なり）。"""
    d = min(seg_seg(a, b, c, e) for a, b in s1["segs"] for c, e in s2["segs"])
    for a, b in ((s1, s2), (s2, s1)):
        if b["poly"] and T.in_polygon(a["segs"][0][0][0], a["segs"][0][0][1], b["poly"]):
            return -(d + a["rad"])
    return d - s1["rad"] - s2["rad"]


def rect_pts(r):
    return [[r[0], r[2]], [r[1], r[2]], [r[1], r[3]], [r[0], r[3]]]


def footprint(e):
    """展示の足もと（箱＝箱の縁、木＝樹冠 1.8、ほか＝半径 r）。"""
    if "box" in e:
        return shape(e["bird"], T.box_corners(e), 0.0, True)
    return shape(e["bird"], [e["at"]], T.CROWN_R if T.is_tree(e) else e["r"])


def path_shape(p):
    return shape(p["name"], [[q[0], q[2]] for q in p["points"]], p["width"] / 2)


def struct_shapes():
    """建物・工作物の形（温室は別に見る）。"""
    out = []
    for s in L["structures"]:
        if s["kind"] == "greenhouse":
            continue
        if "rect" in s:
            out.append(shape(s["name"], rect_pts(s["rect"]), 0.0, True))
        elif "lines" in s:
            for ln in s["lines"]:
                out.append(shape(s["name"], ln, 0.1))
        elif "line" in s:
            out.append(shape(s["name"], s["line"], s.get("width", 0.2) / 2))
        elif "line3d" in s:
            out.append(shape(s["name"], [[q[0], q[2]] for q in s["line3d"]], s["width"] / 2))
        elif "items" in s:
            for it in s["items"]:
                out.append(shape(f"ベンチ（{it['for']}）", [it["at"]], 0.5))
    return out


def path_xyz(p):
    return [(q[0], q[1], q[2]) for q in p["points"]]


def path_y_near(x, z):
    """いちばん近い道の点（距離、高さ、名前）。"""
    best = (1e9, None, None)
    for p in PATHS:
        pts = path_xyz(p)
        for a, b in zip(pts, pts[1:]):
            dx, dz = b[0] - a[0], b[2] - a[2]
            L2 = dx * dx + dz * dz
            t = 0 if L2 == 0 else T.clamp(((x - a[0]) * dx + (z - a[2]) * dz) / L2, 0, 1)
            d = math.hypot(x - a[0] - t * dx, z - a[2] - t * dz)
            if d < best[0]:
                best = (d, a[1] + (b[1] - a[1]) * t, p["name"])
    return best


def gh_top(s, d):
    """温室の屋根の高さ（中心からの水平距離 d）。垂直の壁（wall）の上に、中央が top の浅い丸屋根（だ円の弧と見なす）。"""
    R = s["circle"][2]
    if d >= R:
        return s["floor"] + s["wall"]
    return s["floor"] + s["wall"] + (s["top"] - s["wall"]) * math.sqrt(1 - (d / R) ** 2)


def center_roof(z):
    """センターの屋根の高さ（切妻、棟は東西）。"""
    s = STRUCT["center"]
    r = s["rect"]
    mid = (r[2] + r[3]) / 2
    return s["floor"] + s["eaves"] + (s["ridge"] - s["eaves"]) * (1 - abs(z - mid) / ((r[3] - r[2]) / 2))


def in_rect(x, z, r):
    return r[0] <= x <= r[1] and r[2] <= z <= r[3]


SCREENS = [(s, ln) for s in L["structures"] if s["kind"] == "screen" for ln in s["lines"]]
ARRIVE_XZ = [[q[0], q[2]] for q in PATH["arrive"]["points"]]


def forest_at(x, z):
    """森の木がある所（森の小道の両わき 1 m は除く）。"""
    return T.is_forest(x, z) and T.polyline_dist(x, z, ARRIVE_XZ) > PATH["arrive"]["width"] / 2 + 1.0


def solid_top(x, z, skip=()):
    """その場所にある物の頂の高さと名前（地面より上にある建物・塀）。無ければ None。"""
    out = None

    def put(y, nm):
        nonlocal out
        if out is None or y > out[0]:
            out = (y, nm)

    s = STRUCT["center"]
    if "center" not in skip and in_rect(x, z, s["rect"]):
        put(center_roof(z), s["name"])
    s = STRUCT["hide"]
    if "hide" not in skip and in_rect(x, z, s["rect"]):
        put(s["floor"] + s["height"], s["name"])
    for key in ("corridor", "airlock"):
        s = STRUCT[key]
        if seg_point((x, z), s["line"][0], s["line"][1]) <= s["width"] / 2:
            put(s["floor"] + s["height"], s["name"])
    for key in GHS:
        s = STRUCT[key]
        d = math.hypot(x - s["circle"][0], z - s["circle"][1])
        if key not in skip and d < s["circle"][2]:
            put(gh_top(s, d), s["name"] + "（曇りガラス）")
    for s, ln in SCREENS:
        if seg_point((x, z), ln[0], ln[1]) < 0.08:
            put(T.height(x, z) + s["height"], s["name"])
    return out


# ====================================================================
# 見通し（3D の線を 0.1 m ごとに調べる）
# ====================================================================
def sight(eye, target, inside=None, forest=False):
    """eye・target は (x, y, z)。戻り値は dict（ok、さえぎる物、場所、地面との一番小さいすき間）。"""
    ex, ey, ez = eye
    tx, ty, tz = target
    D = math.dist(eye, target)
    H = math.hypot(tx - ex, tz - ez)
    res = {"dist": H, "angle": math.degrees(math.atan2(ey - ty, H)), "ok": True, "by": "", "at": None,
           "clear": 1e9, "clear_at": None}
    n = max(2, int(D / 0.1))
    was_inside = inside is not None
    for i in range(1, n):
        t = i / n
        x, y, z = ex + (tx - ex) * t, ey + (ty - ey) * t, ez + (tz - ez) * t
        hit = None
        if inside and was_inside:
            s = STRUCT[inside]
            if in_rect(x, z, s["rect"]):
                continue
            was_inside = False
            w = s["window"]
            fl = s["floor"]
            if not (min(w["from"][0], w["to"][0]) <= x <= max(w["from"][0], w["to"][0])
                    and abs(z - w["from"][1]) < 0.25 and fl + w["sill"] <= y <= fl + w["head"]):
                hit = f"{s['name']}の壁（窓の外：窓は床から {w['sill']}〜{w['head']} m）"
        g = T.height(x, z)
        if t * D > 0.3 and (1 - t) * D > 0.3:
            c = y - g
            if c < res["clear"]:
                res["clear"], res["clear_at"] = c, (x, z)
            if not hit and c < -0.02:
                hit = "地面"
        if not hit:
            top = solid_top(x, z, skip=(inside,) if inside else ())
            if top and y < top[0] and y >= g - 0.05:
                hit = top[1]
            elif forest and forest_at(x, z) and y < g + FOREST_H:
                hit = f"森（高さ {FOREST_H:.0f} m と仮定）"
        if hit:
            res.update(ok=False, by=hit, at=(x, y, z))
            return res
    return res


def sun_check(e):
    """鳥の足もとから太陽の方位へ線を引き、（物の高さ − 鳥の足もと）÷距離 がいちばん大きい物を返す。"""
    sa = math.radians(SUN_AZ)
    sx, sz = math.sin(sa), -math.cos(sa)
    x0, z0 = e["at"]
    y0 = T.height(x0, z0)
    worst = (-9.0, "", 0.0, 0.0)
    t = 0.5
    while t <= 110:
        x, z = x0 + sx * t, z0 + sz * t
        g = T.height(x, z)
        cands = [(g, "地面")]
        top = solid_top(x, z, skip=tuple(GHS))      # 温室のガラスは日を通す（枠だけ）
        if top:
            cands.append(top)
        if forest_at(x, z):
            cands.append((g + FOREST_H, f"森の木（{FOREST_H:.0f} m）"))
        r = STRUCT["tower"]["rect"]
        if in_rect(x, z, r):
            cands.append((STRUCT["tower"]["deck"] + TOWER_RAIL, "展望塔（骨組み）"))
        for y, nm in cands:
            ratio = (y - y0) / t
            if ratio > worst[0]:
                worst = (ratio, nm, t, y)
        t += 0.25
    return y0, worst


# ====================================================================
# 絵の小道具
# ====================================================================
def font(size, bold=False):
    return ImageFont.truetype(FONT_B if bold else FONT_R, int(round(size)))


def dashed(d, pts, on, off, fill, width):
    """折れ線を破線で描く（px）。"""
    carry, draw_on = 0.0, True
    for a, b in zip(pts, pts[1:]):
        seg = math.dist(a, b)
        if seg == 0:
            continue
        ux, uy = (b[0] - a[0]) / seg, (b[1] - a[1]) / seg
        pos = 0.0
        while pos < seg - 1e-9:
            step = min((on if draw_on else off) - carry, seg - pos)
            if draw_on:
                d.line([(a[0] + ux * pos, a[1] + uy * pos), (a[0] + ux * (pos + step), a[1] + uy * (pos + step))],
                       fill=fill, width=width)
            pos += step
            carry += step
            if carry >= (on if draw_on else off) - 1e-6:
                carry, draw_on = 0.0, not draw_on


def circle_pts(c, r, n=96, a0=0.0, a1=360.0):
    return [(c[0] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)),
             c[1] - r * math.cos(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def offset_line(pts, d):
    """折れ線を横へ d だけずらす（角は留め継ぎ）。"""
    out = []
    n = len(pts)
    for i in range(n):
        ns = []
        for j in (i - 1, i):
            if 0 <= j < n - 1:
                dx, dy = pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]
                ln = math.hypot(dx, dy) or 1
                ns.append((-dy / ln, dx / ln))
        nx, ny = sum(v[0] for v in ns), sum(v[1] for v in ns)
        ln = math.hypot(nx, ny) or 1
        nx, ny = nx / ln, ny / ln
        k = 1.0
        if len(ns) == 2:
            k = 1 / max(0.5, nx * ns[0][0] + ny * ns[0][1])
        out.append((pts[i][0] + nx * d * k, pts[i][1] + ny * d * k))
    return out


def arrow(d, a, b, fill, width, head):
    d.line([a, b], fill=fill, width=width)
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    d.polygon([b, (b[0] - head * math.cos(ang - 0.42), b[1] - head * math.sin(ang - 0.42)),
               (b[0] - head * math.cos(ang + 0.42), b[1] - head * math.sin(ang + 0.42))], fill=fill)


class Labels:
    """重ならない場所を探して文字を置く。文字は最後にまとめて描く。"""

    def __init__(self, d, paper):
        self.d, self.paper = d, paper
        self.hard, self.soft, self.ops = [], [], []

    def block(self, box, hard=True):
        (self.hard if hard else self.soft).append(box)

    def block_pt(self, p, r, hard=True):
        self.block((p[0] - r, p[1] - r, p[0] + r, p[1] + r), hard)

    @staticmethod
    def hit(a, b, pad=0):
        return a[0] - pad < b[2] and a[2] + pad > b[0] and a[1] - pad < b[3] and a[3] + pad > b[1]

    def size(self, text, f):
        lines = text.split("\n")
        return max(self.d.textlength(t, font=f) for t in lines), (f.size * 1.18) * len(lines)

    def put(self, text, anchor, f, fill, dists=(10, 40, 80, 130, 190, 260, 340), prefer=90, fixed=False,
            leader=60, halo=5):
        """anchor は px。prefer は好みの向き（度、0＝右、90＝下）。fixed なら anchor を中心に置く。"""
        w, h = self.size(text, f)
        cands = []
        if fixed:
            cands.append((0.0, anchor[0], anchor[1]))
        else:
            for dd in dists:
                for k in range(16):
                    ang = math.radians(prefer + (k + 1) // 2 * 22.5 * (1 if k % 2 else -1))
                    ux, uy = math.cos(ang), math.sin(ang)
                    cands.append((dd + k * 3.0, anchor[0] + ux * (dd + w / 2 * abs(ux)),
                                  anchor[1] + uy * (dd + h / 2)))
        best = None
        for cost, cx, cy in cands:
            box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
            if not fixed and any(self.hit(box, b, 6) for b in self.hard):
                continue
            cost += 30 * sum(1 for b in self.soft if self.hit(box, b))
            if best is None or cost < best[0]:
                best = (cost, cx, cy, box)
        if best is None:
            print("  ! 置き場所なし:", text.replace("\n", " "))
            cost, cx, cy = cands[-1]
            best = (cost, cx, cy, (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2))
        _, cx, cy, box = best
        self.hard.append(box)
        lead = None
        inside = box[0] <= anchor[0] <= box[2] and box[1] <= anchor[1] <= box[3]
        qx, qy = T.clamp(anchor[0], box[0], box[2]), T.clamp(anchor[1], box[1], box[3])
        if leader is not None and not fixed and not inside and math.hypot(qx - anchor[0], qy - anchor[1]) > leader:
            lead = (anchor, (qx, qy))
        self.ops.append((text, cx, cy, f, fill, halo, lead))
        return box

    def flush(self):
        for text, cx, cy, f, fill, halo, lead in self.ops:
            if lead:
                self.d.line([lead[0], lead[1]], fill=self.paper, width=7)
                self.d.line([lead[0], lead[1]], fill=fill, width=2)
                self.d.ellipse([lead[0][0] - 4, lead[0][1] - 4, lead[0][0] + 4, lead[0][1] + 4], fill=fill)
        for text, cx, cy, f, fill, halo, lead in self.ops:
            self.d.multiline_text((cx, cy), text, font=f, fill=fill, anchor="mm", align="center",
                                  stroke_width=halo, stroke_fill=self.paper, spacing=f.size * 0.18)


def fmt_y(y):
    if abs(y) < 0.005:
        return "0.0"
    return f"{y:+.1f}" if abs(y * 10 - round(y * 10)) < 0.01 else f"{y:+.2f}"


# ====================================================================
# 配置図
# ====================================================================
X0, X1, Z0, Z1 = -56.0, 76.0, -48.0, 50.0
S1 = 27            # px/m（仕上がり）
SS = 2             # 2 倍で描いて縮める
S = S1 * SS
GRID = 0.25        # 高さを測る格子（m）
PAPER = (247, 243, 233)
INK = (52, 48, 44)
WATER = (172, 196, 208)
WATER_LINE = (96, 128, 146)
ROCK = (150, 132, 112)
LOOP = {"arrive": ((208, 206, 198), (112, 110, 104)), "outer": ((178, 208, 186), (38, 104, 72)),
        "inner": ((246, 208, 164), (204, 112, 30)), "return": ((218, 216, 210), (122, 120, 116))}
AREA = {"satoyama": (84, 140, 76), "wetland": (40, 124, 150), "lake": (60, 100, 160), "winter": (110, 130, 190),
        "asia": (196, 84, 120), "tropics": (150, 90, 170), "africa": (190, 140, 40), "shore": (70, 110, 130)}
SEC_COL = (158, 40, 44)
KJ = EXH["ground-kiji"]
SECTIONS = {
    "A": [(0.0, 50.0), (0.0, -48.0)],
    "B": [(-50.0, 21.0), (KJ["at"][0], KJ["at"][1]), (-44.0, -12.0)],
    "C": [(-56.0, 16.0), (76.0, 16.0)],
    "D": [(-19.0, 12.0), (-19.0, -48.0)],
}
B2 = [(-54.0, VIEWS["v-kiji"]["at"][1]), (-30.0, VIEWS["v-kiji"]["at"][1])]     # B の横の小さな横断（キジの段と道）


def P(x, z):
    return ((x - X0) * S, (z - Z0) * S)


def height_grid():
    """高さと水の深さの格子（格子の中心で測る）。一時フォルダーに覚えておく。"""
    h = hashlib.md5()
    for f in (os.path.join(HERE, "terrain.py"), LAYOUT_PATH):
        h.update(open(f, "rb").read())
    h.update(f"{X0}{X1}{Z0}{Z1}{GRID}".encode())
    cache = os.path.join(tempfile.gettempdir(), f"bird-plan-grid-{h.hexdigest()[:12]}.npz")
    if os.path.exists(cache):
        z = np.load(cache)
        return z["H"], z["D"]
    nx, nz = int((X1 - X0) / GRID), int((Z1 - Z0) / GRID)
    H = np.zeros((nz, nx), np.float32)
    D = np.full((nz, nx), -0.3, np.float32)
    for j in range(nz):
        z = Z0 + (j + 0.5) * GRID
        for i in range(nx):
            x = X0 + (i + 0.5) * GRID
            H[j, i] = T.height(x, z)
            w = T.water_surface(x, z)
            if w is not None:
                D[j, i] = w - H[j, i]
    np.savez(cache, H=H, D=D)
    return H, D


def blur(a, n=2):
    for _ in range(n):
        a = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) / 4
        a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) / 4
    return a


def plan_base():
    """紙・陰影・水・等高線（仕上がりの大きさで作る）。"""
    W, Hh = int((X1 - X0) * S1), int((Z1 - Z0) * S1)
    Hg, Dg = height_grid()
    up = lambda a: np.asarray(Image.fromarray(a, "F").resize((W, Hh), Image.BILINEAR), np.float32)
    Hm = blur(up(Hg))
    Dm = up(Dg)

    def mask(poly):
        m = Image.new("L", (W, Hh), 0)
        ImageDraw.Draw(m).polygon([((x - X0) * S1, (z - Z0) * S1) for x, z in poly], fill=255)
        return np.asarray(m, np.float32) / 255

    lake = mask(T.LAKE_POLY)
    holl = mask(T.HOLLOW)
    terr = mask(T.TOP_POLY)
    zz = (np.arange(Hh)[:, None] + 0.5) / S1 + Z0
    xx = (np.arange(W)[None, :] + 0.5) / S1 + X0
    forest = np.clip(np.maximum(terr * np.clip((zz - T.FOREST_FROM_Z) / 2, 0, 1), np.clip((T.WEST_X - xx) / 1, 0, 1)), 0, 1) * (1 - lake)

    img = np.empty((Hh, W, 3), np.float32)
    img[:] = PAPER

    def tint(m, col, k):
        for c in range(3):
            img[:, :, c] += (col[c] - img[:, :, c]) * m * k

    tint(np.clip((Hm - 0.3) / 2.7, 0, 1), (238, 231, 212), 0.75)     # 高い所をわずかに濃く
    tint(forest, (212, 224, 198), 0.85)                               # 森（高い木）
    tint(holl * (Hm < -0.05), (224, 214, 196), 0.95)                  # 干潟の泥

    gz, gx = np.gradient(Hm)
    gx *= S1
    gz *= S1
    norm = np.sqrt(gx * gx + gz * gz + 1)
    shade = (gx + gz + 1) / (math.sqrt(3) * norm)                     # 北西・高さ 45° の光
    img *= np.clip(1 + 0.42 * (shade - 1 / math.sqrt(3)), 0.84, 1.07)[:, :, None]

    wet = np.clip(Dm * 150, 0, 1) * (1 - lake)                        # 干潟・湿原・沼・川筋の水
    tint(wet, WATER, 0.95)
    tint(lake, WATER, 1.0)
    tint(np.clip((T.LAKE_Y - Hm) / 1.5, 0, 1) * lake, (146, 176, 194), 0.85)

    gp = np.sqrt(gx * gx + gz * gz) / S1                              # 1 px あたりの高さの変化
    for step, wd, k, col in ((0.5, 0.55, 0.42, (132, 112, 92)), (1.0, 0.8, 0.75, (104, 84, 66))):
        eps = 0.02
        lev = np.round((Hm - eps) / step) * step + eps
        dpx = np.abs(Hm - lev) / (gp + 1e-9)
        a = np.clip(0.5 + wd - dpx, 0, 1) * (gp > 1e-5) * (1 - lake * 0.6)
        tint(a, col, k)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def draw_plan():
    print("配置図…")
    base = plan_base()
    img = base.resize((base.width * SS, base.height * SS), Image.BICUBIC)
    d = ImageDraw.Draw(img, "RGBA")
    lab = Labels(d, PAPER)
    W, Hh = img.size
    px = lambda m: max(1, int(round(m * S)))
    f_bird, f_struct, f_path, f_h, f_terr, f_small = (font(23 * SS), font(23 * SS, True), font(19 * SS),
                                                       font(17 * SS), font(21 * SS), font(16 * SS))

    # ---- 岸の線、川筋の中心線、穴 ----
    d.line([P(*p) for p in T.SHORE], fill=WATER_LINE, width=3, joint="curve")
    d.line([P(*p) for p in T.STREAM_XZ], fill=WATER_LINE, width=2)
    for c in T.CHANNELS:
        dashed(d, [P(*p) for p in c["xz"]], 18, 10, WATER_LINE, 2)
    sp = L["terrain"]["valley"]["spring"]
    d.ellipse([P(sp[0] - 1.0, sp[1] - 1.0), P(sp[0] + 1.0, sp[1] + 1.0)], fill=WATER, outline=WATER_LINE, width=3)
    for w in L["water"]:
        if w["key"] == "cold-spring":
            a = w["at"]
            d.ellipse([P(a[0] - 0.8, a[1] - 0.8), P(a[0] + 0.8, a[1] + 0.8)], fill=WATER, outline=WATER_LINE, width=3)
    for e in T.HOLES:
        c = [P(*q) for q in T.box_corners(e, T.HOLE_MARGIN)]
        d.polygon(c, fill=(196, 212, 218, 235))
        dashed(d, c + [c[0]], 22, 12, (70, 100, 118), 4)
        c = [P(*q) for q in T.box_corners(e)]
        d.line(c + [c[0]], fill=(70, 100, 118), width=2)
    # 浜の土手の天端
    a, b = L["terrain"]["embankment"]["crest"]
    # 温室 B の岩の棚と岩壁
    gb = STRUCT["ghB"]
    cx, cz, R = gb["circle"]
    shelf = [P(*q) for q in gb["cliff"]] + [P(*q) for q in circle_pts((cx, cz), R, 40, T.SHELF_B1, T.SHELF_B0)]
    d.polygon(shelf, fill=(206, 192, 172, 200))
    d.line([P(*q) for q in gb["cliff"]], fill=(104, 84, 66), width=9, joint="curve")
    for i in range(1, len(gb["cliff"]) * 3):                    # 岩壁のけば（低い側へ）
        t = i / (len(gb["cliff"]) * 3)
        ang = math.radians(T.SHELF_B0 + (T.SHELF_B1 - T.SHELF_B0) * t)
        p0 = (cx + T.SHELF_R * math.sin(ang), cz - T.SHELF_R * math.cos(ang))
        p1 = (cx + (T.SHELF_R - 0.7) * math.sin(ang), cz - (T.SHELF_R - 0.7) * math.cos(ang))
        d.line([P(*p0), P(*p1)], fill=(104, 84, 66), width=3)
    for ang in (T.SHELF_B0, T.SHELF_B1):
        a_ = math.radians(ang)
        d.line([P(cx + T.SHELF_R * math.sin(a_), cz - T.SHELF_R * math.cos(a_)), P(cx + R * math.sin(a_), cz - R * math.cos(a_))],
               fill=(104, 84, 66), width=9)

    # ---- 展示（道の下に敷く） ----
    for e in L["exhibits"]:
        if e["key"] == "lake":
            continue
        col = AREA[e["area"]]
        c = e["at"]
        if "box" not in e:
            r = e["r"]
            d.ellipse([P(c[0] - r, c[1] - r), P(c[0] + r, c[1] + r)], fill=col + (26 if T.is_tree(e) else 48,))
            dashed(d, [P(*q) for q in circle_pts(c, r)], 14, 10, col + (200,), 3)
        if T.is_tree(e):
            r = T.CROWN_R
            d.ellipse([P(c[0] - r, c[1] - r), P(c[0] + r, c[1] + r)], fill=(96, 150, 84, 150), outline=(52, 100, 50), width=3)

    # ---- 建物・床の地（塗り） ----
    for key in ("center", "hide"):
        r = STRUCT[key]["rect"]
        d.rectangle([P(r[0], r[2]), P(r[1], r[3])], fill=(252, 250, 246, 235))
    for key in GHS:
        cx, cz, R = STRUCT[key]["circle"]
        d.ellipse([P(cx - R, cz - R), P(cx + R, cz + R)], fill=(255, 255, 255, 60))
    for s in L["structures"]:
        if s["kind"] == "deck" and "rect" in s:
            r = s["rect"]
            d.rectangle([P(r[0], r[2]), P(r[1], r[3])], fill=(236, 226, 206))
            for i in range(1, int((r[1] - r[0]) / 0.4)):
                x = r[0] + i * 0.4
                d.line([P(x, r[2]), P(x, r[3])], fill=(196, 180, 152), width=1)
            d.rectangle([P(r[0], r[2]), P(r[1], r[3])], outline=(120, 100, 70), width=3)
    r = STRUCT["tower"]["rect"]
    d.rectangle([P(r[0], r[2]), P(r[1], r[3])], fill=(240, 232, 214, 200))
    s = STRUCT["causeway"]
    wz, we = s["widen"]["z"], s["widen"]["east_by"]
    xw = s["line"][0][0] + s["width"] / 2
    d.rectangle([P(xw, wz[0]), P(xw + we, wz[1])], fill=LOOP["inner"][0], outline=LOOP["inner"][1], width=3)

    # ---- 道（本当の幅） ----
    for p in PATHS:
        fill, edge = LOOP[p["loop"]]
        pts3 = path_xyz(p)
        pts = [P(q[0], q[2]) for q in pts3]
        w = px(p["width"])
        d.line(pts, fill=fill, width=w, joint="curve")
        for q in pts[1:-1]:
            d.ellipse([q[0] - w / 2, q[1] - w / 2, q[0] + w / 2, q[1] + w / 2], fill=fill)
    for p in PATHS:
        fill, edge = LOOP[p["loop"]]
        pts3 = path_xyz(p)
        pts = [P(q[0], q[2]) for q in pts3]
        hw = p["width"] / 2 * S
        plank = p["key"] in ("boardwalk", "tower-ramp", "canopy")
        ramp_run = 99.0
        along = 3.0
        for a3, b3, a, b in zip(pts3, pts3[1:], pts, pts[1:]):
            seg = math.dist(a, b)
            hl = seg / S
            ux, uy = (b[0] - a[0]) / seg, (b[1] - a[1]) / seg
            nx, ny = -uy, ux
            dy = b3[1] - a3[1]
            is_ramp = abs(dy) / hl > 0.04
            if plank or is_ramp:                       # 板（0.4 m ごと）／斜路の斜線（0.8 m ごと）
                step = (0.4 if plank else 0.8) * S
                t = step / 2
                while t < seg:
                    c = (a[0] + ux * t, a[1] + uy * t)
                    k = 0.0 if plank else 0.45
                    d.line([(c[0] + nx * hw - ux * hw * k, c[1] + ny * hw - uy * hw * k),
                            (c[0] - nx * hw + ux * hw * k, c[1] - ny * hw + uy * hw * k)],
                           fill=(170, 150, 120) if plank else edge + (150,), width=2)
                    t += step
            if is_ramp:                                # 下りの矢印（道のわき）
                ramp_run += hl
                if ramp_run > 9.0 and hl > 2.5:
                    ramp_run = 0.0
                    side = -1 if p["key"] in ("spiral", "tower-ramp") else 1
                    m = ((a[0] + b[0]) / 2 + nx * side * (hw + 0.5 * S), (a[1] + b[1]) / 2 + ny * side * (hw + 0.5 * S))
                    sgn = -1 if dy > 0 else 1
                    ln = min(seg * 0.35, 1.5 * S)
                    arrow(d, (m[0] - ux * ln * sgn, m[1] - uy * ln * sgn), (m[0] + ux * ln * sgn, m[1] + uy * ln * sgn),
                          (40, 40, 40), 4, 0.5 * S)
                    lab.block_pt(m, ln * 0.8, True)
            while along < hl:                          # 進む向きの山形
                c = (a[0] + ux * along * S, a[1] + uy * along * S)
                k = min(hw * 0.6, 0.42 * S)
                d.line([(c[0] - ux * k + nx * k, c[1] - uy * k + ny * k), (c[0] + ux * k * 0.3, c[1] + uy * k * 0.3),
                        (c[0] - ux * k - nx * k, c[1] - uy * k - ny * k)], fill=edge, width=5, joint="curve")
                along += 6.0
            along -= hl
            for t in np.arange(0.75, hl, 1.5):
                lab.block_pt((a[0] + ux * t * S, a[1] + uy * t * S), hw, False)
        for sgn in (1, -1):
            e_pts = offset_line(pts, sgn * hw)
            if p["loop"] == "arrive":
                dashed(d, e_pts, 26, 14, edge, 4)
            else:
                d.line(e_pts, fill=edge, width=4, joint="curve")
        if STRUCT.get(p["key"], {}).get("rail") or p["key"] in ("africa", "tower-ramp"):     # 手すり
            for sgn in (1, -1):
                d.line(offset_line(pts, sgn * (hw - 0.12 * S)), fill=INK, width=2, joint="curve")

    # ---- 建物と工作物の線 ----
    s = STRUCT["center"]
    r = s["rect"]
    d.rectangle([P(r[0], r[2]), P(r[1], r[3])], outline=INK, width=6)
    d.line([P(r[0], (r[2] + r[3]) / 2), P(r[1], (r[2] + r[3]) / 2)], fill=(150, 144, 136), width=2)     # 棟
    r = STRUCT["hide"]["rect"]
    d.rectangle([P(r[0], r[2]), P(r[1], r[3])], outline=INK, width=5)
    for key in ("center", "hide"):
        s = STRUCT[key]
        w = s["window"]
        d.line([P(*w["from"]), P(*w["to"])], fill=(70, 150, 200), width=9)
        for dk, dp in s["doors"].items():
            v = (0.7, 0) if dk in ("south", "north") else (0, 0.7)
            d.line([P(dp[0] - v[0], dp[1] - v[1]), P(dp[0] + v[0], dp[1] + v[1])], fill=PAPER, width=10)
    for s, ln in SCREENS:
        d.line([P(*q) for q in ln], fill=(120, 134, 70), width=7, joint="curve")
        dashed(d, [P(*q) for q in ln], 6, 8, (70, 84, 40), 7)
        for q in s.get("peepholes", []):
            c = P(*q)
            d.ellipse([c[0] - 9, c[1] - 9, c[0] + 9, c[1] + 9], fill=PAPER, outline=(70, 84, 40), width=3)
    s = STRUCT["tower"]
    r = s["rect"]
    d.rectangle([P(r[0], r[2]), P(r[1], r[3])], outline=INK, width=4)
    tcx, tcz = (r[0] + r[1]) / 2, (r[2] + r[3]) / 2
    hc = TOWER_CORE / 2
    d.rectangle([P(tcx - hc, tcz - hc), P(tcx + hc, tcz + hc)], outline=INK, width=4, fill=(250, 246, 236))
    for key in ("corridor", "airlock"):
        s = STRUCT[key]
        a, b = P(*s["line"][0]), P(*s["line"][1])
        for sgn in (1, -1):
            d.line(offset_line([a, b], sgn * s["width"] / 2 * S), fill=INK, width=5)
    for key in GHS:
        cx, cz, R = STRUCT[key]["circle"]
        d.line([P(*q) for q in circle_pts((cx, cz), R, 180)], fill=INK, width=4)
        dashed(d, [P(*q) for q in circle_pts((cx, cz), R - 0.4, 180)], 22, 14, (70, 150, 200), 4)
        for dk, dp in STRUCT[key]["doors"].items():
            c = P(*dp)
            d.ellipse([c[0] - 12, c[1] - 12, c[0] + 12, c[1] + 12], fill=PAPER, outline=INK, width=3)
    wf = gb["waterfall"]
    c = P(*wf)
    d.polygon([(c[0], c[1] - 16), (c[0] + 14, c[1] + 12), (c[0] - 14, c[1] + 12)], fill=(70, 150, 200))
    for key in T.BRIDGES:
        s = STRUCT[key]
        a, b = P(*s["line"][0]), P(*s["line"][1])
        for sgn in (1, -1):
            d.line(offset_line([a, b], sgn * s["width"] / 2 * S), fill=INK, width=5)
    for key in ("plaza", "overlook", "landing", "flamingo-bay"):       # 手すり（湖・崖の側）
        r = STRUCT[key]["rect"]
        d.line([P(r[0], r[3]) if key in ("plaza", "overlook") else P(r[0], r[2]), P(r[0], r[2]), P(r[1], r[2]),
                P(r[1], r[2]) if key == "plaza" else P(r[1], r[3])], fill=INK, width=4)
    for it in STRUCT["benches"]["items"]:
        v = (0.9, 0.25) if it["faces"] == "north" else (0.25, 0.9)
        a = it["at"]
        d.rectangle([P(a[0] - v[0], a[1] - v[1]), P(a[0] + v[0], a[1] + v[1])], fill=(150, 110, 70), outline=INK, width=2)

    # ---- 展示の点、湖の止まり場と氷 ----
    for e in L["exhibits"]:
        if e["key"] == "lake":
            continue
        c = P(*e["at"])
        d.ellipse([c[0] - 9, c[1] - 9, c[0] + 9, c[1] + 9], fill=AREA[e["area"]], outline=PAPER, width=2)
        lab.block_pt(c, 12)
    for q in ICE:
        c = P(*q)
        rr = ICE_D / 2 * S
        d.polygon([(c[0] - rr, c[1] - rr * 0.3), (c[0] - rr * 0.3, c[1] - rr * 0.8), (c[0] + rr * 0.8, c[1] - rr * 0.6),
                   (c[0] + rr, c[1] + rr * 0.3), (c[0] + rr * 0.2, c[1] + rr * 0.8), (c[0] - rr * 0.7, c[1] + rr * 0.6)],
                  fill=(255, 255, 255), outline=(110, 140, 162), width=3)
        lab.block_pt(c, rr)
    c = P(*POST)
    d.ellipse([c[0] - 10, c[1] - 10, c[0] + 10, c[1] + 10], fill=(90, 66, 44), outline=PAPER, width=2)
    lab.block_pt(c, 14)
    c = P(*DEAD_TREE)
    for a in range(0, 360, 60):
        d.line([c, (c[0] + 40 * math.cos(math.radians(a + 15)), c[1] + 40 * math.sin(math.radians(a + 15)))], fill=(90, 66, 44), width=4)
    lab.block_pt(c, 40)

    # ---- 見る場所 ----
    for v in L["views"]:
        a = v["at"]
        ang = math.atan2(v["dir"][1], v["dir"][0])
        half = math.radians(v["fov"] / 2)
        cone = [P(*a)] + [P(a[0] + 14 * math.cos(ang - half + 2 * half * i / 24), a[1] + 14 * math.sin(ang - half + 2 * half * i / 24))
                          for i in range(25)]
        d.polygon(cone, fill=(40, 40, 60, 15))
        d.line([cone[0], cone[1]], fill=(40, 40, 60, 90), width=2)
        d.line([cone[0], cone[-1]], fill=(40, 40, 60, 90), width=2)
    for v in L["views"]:
        c = P(*v["at"])
        d.ellipse([c[0] - 15, c[1] - 15, c[0] + 15, c[1] + 15], fill=(255, 255, 255), outline=INK, width=4)
        d.ellipse([c[0] - 6, c[1] - 6, c[0] + 6, c[1] + 6], fill=INK)
        lab.block_pt(c, 17)

    # ---- 断面の線（一点鎖線） ----
    for name, line in SECTIONS.items():
        pts = [P(*q) for q in line]
        carry = 0
        for a, b in zip(pts, pts[1:]):
            ln = math.dist(a, b)
            ux, uy = (b[0] - a[0]) / ln, (b[1] - a[1]) / ln
            t = -carry
            while t < ln:
                for s0, s1 in ((t, t + 60), (t + 74, t + 82)):
                    s0, s1 = max(0, s0), min(ln, s1)
                    if s1 > s0:
                        d.line([(a[0] + ux * s0, a[1] + uy * s0), (a[0] + ux * s1, a[1] + uy * s1)], fill=SEC_COL + (140,), width=3)
                t += 96
            carry = (ln + carry) % 96
        for q, nm, other in ((pts[0], name, pts[1]), (pts[-1], name + "′", pts[-2])):
            ln = math.dist(q, other)
            inx, iny = (other[0] - q[0]) / ln, (other[1] - q[1]) / ln
            c = (T.clamp(q[0] + inx * 44, 44, W - 44), T.clamp(q[1] + iny * 44, 44, Hh - 44))
            if name == "B":
                c = (q[0] - inx * 60, q[1] - iny * 60)
            d.ellipse([c[0] - 34, c[1] - 34, c[0] + 34, c[1] + 34], fill=PAPER, outline=SEC_COL, width=4)
            d.text(c, nm, font=font(22 * SS, True), fill=SEC_COL, anchor="mm")
            lab.block_pt(c, 38)
    a, b = P(*B2[0]), P(*B2[1])
    dashed(d, [a, b], 18, 14, SEC_COL + (150,), 3)
    lab.put("B2", (b[0] + 34, b[1]), font(17 * SS, True), SEC_COL, fixed=True)

    # ---- 表題・方位・縮尺・凡例（先に場所を取る） ----
    d.text((70, 50), f"バードウォッチング 構造配置図 v{VER}", font=font(50 * SS, True), fill=INK, stroke_width=6, stroke_fill=WATER)
    d.text((74, 50 + 62 * SS), f"{DATE}　高さは m（低地＝0）・等高線 0.5 m ごと（1 m ごとに濃い線）・1 m＝{S1} px",
           font=font(20 * SS), fill=INK, stroke_width=4, stroke_fill=WATER)
    d.text((74, 50 + 92 * SS), "↑ 湖は図の上へ続く（北へ約 120 m。水面は z -210 まで）", font=font(20 * SS), fill=(50, 84, 110), stroke_width=4, stroke_fill=WATER)
    lab.block((0, 0, 1960, 50 + 122 * SS))

    cc = P(70.0, -42.0)                                  # 方位と朝日（右上）
    R = 4.2 * S
    d.ellipse([cc[0] - R, cc[1] - R, cc[0] + R, cc[1] + R], fill=PAPER + (225,), outline=INK, width=3)
    arrow(d, (cc[0], cc[1] + R * 0.75), (cc[0], cc[1] - R * 0.8), INK, 6, 44)
    d.text((cc[0], cc[1] - R - 30), "北", font=font(24 * SS, True), fill=INK, anchor="mm", stroke_width=5, stroke_fill=PAPER)
    sa = math.radians(SUN_AZ)
    sx, sy = math.sin(sa), -math.cos(sa)
    sun = (cc[0] + sx * R, cc[1] + sy * R)
    arrow(d, sun, (cc[0] - sx * R * 0.55, cc[1] - sy * R * 0.55), (214, 120, 20), 7, 44)
    d.ellipse([sun[0] - 26, sun[1] - 26, sun[0] + 26, sun[1] + 26], fill=(250, 190, 60), outline=(214, 120, 20), width=4)
    d.multiline_text((cc[0], cc[1] + R + 64), f"朝日　方位 {SUN_AZ}°・高さ {SUN_EL}°\n（矢印は光の進む向き）",
                     font=font(17 * SS), fill=INK, anchor="mm", align="center", stroke_width=5, stroke_fill=PAPER)
    lab.block((cc[0] - R - 60, cc[1] - R - 70, W, cc[1] + R + 124))

    o = P(-53.0, 47.2)                                   # 縮尺（左下）
    for i in range(3):
        d.rectangle([o[0] + i * 10 * S, o[1], o[0] + (i + 1) * 10 * S, o[1] + 22], fill=INK if i % 2 == 0 else PAPER, outline=INK, width=3)
    for i in range(4):
        d.text((o[0] + i * 10 * S, o[1] - 30), f"{i * 10}", font=font(18 * SS), fill=INK, anchor="mm", stroke_width=4, stroke_fill=PAPER)
    d.text((o[0] + 30 * S + 50, o[1] + 10), "m", font=font(18 * SS), fill=INK, anchor="mm", stroke_width=4, stroke_fill=PAPER)
    lab.block((o[0] - 40, o[1] - 70, o[0] + 30 * S + 90, o[1] + 50))

    bx = (P(44.6, 33.6)[0], P(44.6, 33.6)[1], W - 24, Hh - 24)      # 凡例（右下）
    d.rectangle(bx, fill=PAPER + (240,), outline=INK, width=3)
    lab.block(bx)
    fl = font(16 * SS)
    d.text((bx[0] + 30, bx[1] + 20), "凡例", font=font(21 * SS, True), fill=INK)
    col_w = (bx[2] - bx[0]) / 2
    row_h = 35 * SS

    def cell(i):
        return bx[0] + 30 + (i % 2) * col_w, bx[1] + 96 + (i // 2) * row_h

    def sw_path(i, loop, text, dash=False):
        x, y = cell(i)
        fill, edge = LOOP[loop]
        d.rectangle([x, y - 14, x + 110, y + 14], fill=fill)
        for yy in (y - 14, y + 14):
            (dashed(d, [(x, yy), (x + 110, yy)], 26, 14, edge, 4) if dash else d.line([(x, yy), (x + 110, yy)], fill=edge, width=4))
        d.line([(x + 44, y - 9), (x + 58, y), (x + 44, y + 9)], fill=edge, width=5)
        d.text((x + 130, y), text, font=fl, fill=INK, anchor="lm")

    sw_path(0, "arrive", "入る道（山形＝進む向き）", True)
    sw_path(1, "outer", "外回り")
    sw_path(2, "inner", "内回り")
    sw_path(3, "return", "帰り道")
    x, y = cell(4)
    d.rectangle([x, y - 14, x + 110, y + 14], fill=LOOP["outer"][0], outline=LOOP["outer"][1], width=3)
    for t in range(8, 110, 16):
        d.line([(x + t + 8, y - 14), (x + t - 8, y + 14)], fill=LOOP["outer"][1], width=2)
    arrow(d, (x + 20, y + 28), (x + 90, y + 28), (40, 40, 40), 4, 22)
    d.text((x + 130, y + 6), "坂・斜路（矢印は下り）", font=fl, fill=INK, anchor="lm")
    x, y = cell(5)
    d.rectangle([x, y - 14, x + 110, y + 14], fill=LOOP["outer"][0], outline=LOOP["outer"][1], width=3)
    for t in range(6, 110, 12):
        d.line([(x + t, y - 14), (x + t, y + 14)], fill=(170, 150, 120), width=2)
    d.line([(x, y - 9), (x + 110, y - 9)], fill=INK, width=2)
    d.line([(x, y + 9), (x + 110, y + 9)], fill=INK, width=2)
    d.text((x + 130, y), "板の床と手すり（細い黒線）", font=fl, fill=INK, anchor="lm")
    x, y = cell(6)
    d.rectangle([x, y - 16, x + 110, y + 16], fill=(252, 250, 246), outline=INK, width=5)
    d.line([(x + 20, y - 16), (x + 90, y - 16)], fill=(70, 150, 200), width=8)
    d.text((x + 130, y), "建物（青＝窓）", font=fl, fill=INK, anchor="lm")
    x, y = cell(7)
    d.arc([x, y - 20, x + 110, y + 90], 200, 340, fill=INK, width=4)
    dashed(d, [(x + 12 + i * 4.3, y + 2 - 14 * math.sin(math.pi * i / 20)) for i in range(21)], 14, 10, (70, 150, 200), 4)
    d.text((x + 130, y), "温室（破線＝ガラスの壁）", font=fl, fill=INK, anchor="lm")
    x, y = cell(8)
    d.ellipse([x + 30, y - 22, x + 80, y + 22], fill=AREA["wetland"] + (52,))
    dashed(d, circle_pts((x + 55, y), 23, 40), 10, 7, AREA["wetland"] + (200,), 3)
    d.ellipse([x + 48, y - 7, x + 62, y + 7], fill=AREA["wetland"])
    d.text((x + 130, y), "鳥の場所（円＝実寸の半径 r）", font=fl, fill=INK, anchor="lm")
    x, y = cell(9)
    d.ellipse([x + 37, y - 18, x + 73, y + 18], fill=(96, 150, 84, 150), outline=(52, 100, 50), width=3)
    d.text((x + 130, y), "樹冠 1.8 m（外の円＝飛ぶ輪）", font=fl, fill=INK, anchor="lm")
    x, y = cell(10)
    d.polygon([(x + 16, y), (x + 106, y - 22), (x + 106, y + 22)], fill=(40, 40, 60, 30))
    d.ellipse([x + 2, y - 14, x + 30, y + 14], fill=(255, 255, 255), outline=INK, width=4)
    d.ellipse([x + 10, y - 6, x + 22, y + 6], fill=INK)
    d.text((x + 130, y), "見る場所（扇＝視野、長さ 14 m）", font=fl, fill=INK, anchor="lm")
    x, y = cell(11)
    d.rectangle([x, y - 16, x + 110, y + 16], fill=(196, 212, 218))
    dashed(d, [(x, y - 16), (x + 110, y - 16), (x + 110, y + 16), (x, y + 16), (x, y - 16)], 22, 12, (70, 100, 118), 4)
    d.text((x + 130, y), "部品が地面を持つ所（穴）", font=fl, fill=INK, anchor="lm")
    x, y = cell(12)
    for s0, s1 in ((0, 60), (72, 80), (92, 110)):
        d.line([(x + s0, y), (x + s1, y)], fill=SEC_COL, width=3)
    d.text((x + 130, y), f"断面の線（section-v{VER}.png）", font=fl, fill=INK, anchor="lm")
    x, y = cell(13)
    d.line([(x, y), (x + 110, y)], fill=(120, 134, 70), width=7)
    dashed(d, [(x, y), (x + 110, y)], 6, 8, (70, 84, 40), 7)
    d.text((x + 130, y), "葦の塀（丸＝のぞき穴）", font=fl, fill=INK, anchor="lm")
    x, y = cell(14)
    d.rectangle([x, y - 14, x + 110, y + 14], fill=(206, 192, 172), outline=None)
    d.line([(x, y + 14), (x + 110, y + 14)], fill=(104, 84, 66), width=9)
    d.text((x + 130, y), "岩の棚 +3 と岩壁（温室 B）", font=fl, fill=INK, anchor="lm")
    x, y = cell(15)
    d.rectangle([x, y - 14, x + 110, y + 14], fill=(212, 224, 198))
    d.text((x + 130, y), "森（高い木。8 m と仮定）", font=fl, fill=INK, anchor="lm")
    x, y = cell(16)
    d.multiline_text((x, y - 14), "＋数字＝道の高さ（変わる点に書く）。水色＝水面より低い所。破線の青＝川筋。\n陰影は北西からの光（見やすさのため。朝日の向きは右上）。",
                     font=font(15 * SS), fill=INK, spacing=8)

    # ---- 文字：場所を決めた物から ----
    BLUE, BROWN = (44, 84, 112), (104, 78, 52)
    fixed = [("湖　水面 -0.4（湖底 -1.9）", (27.0, -44.5), BLUE, f_terr), ("干潟　水面 -0.35\n薄い水 -0.40・州 -0.30", (-7.5, -19.8), BLUE, f_small),
             ("段丘 +3.0", (-14.0, 20.0), BROWN, f_terr), ("段丘 +3.0", (13.5, 25.0), BROWN, f_terr),
             ("低地 0.0", (44.5, -9.5), BROWN, f_terr), ("低地 0.0", (70.5, -22.0), BROWN, f_terr),
             ("南の丘（森）+5 → 外枠 +9", (-27.0, 41.0), BROWN, f_terr), ("西の丘\n（森）+6", (-53.7, 33.0), BROWN, f_small),
             ("崖 1:2", (-13.5, 3.0), BROWN, f_small), ("崖 1:2", (36.0, -2.7), BROWN, f_small),
             ("浜の土手 +0.6", (14.0, -28.3), BROWN, f_small),
             ("ネイチャーセンター\n床 +3.0", (-4.2, 9.4), INK, f_struct),
             ("アジアとパプアの温室（A）\n床 +3.0", (30.0, 24.6), INK, f_struct),
             ("熱帯の森の温室（B）床 0.0", (61.5, 17.2), INK, f_struct),
             ("岩の棚\n+3.0", (46.4, 11.2), BROWN, f_small),
             ("湖畔の広場 +0.3", (38.0, -35.3), INK, f_struct)]
    for text, at, col, f in fixed:
        lab.put(text, P(*at), f, col, fixed=True)

    def auto(text, at, f, col, prefer=90, **kw):
        return lab.put(text, P(*at), f, col, prefer=prefer, **kw)

    hr = STRUCT["hide"]["rect"]
    auto("干潟の観察小屋 床 0.0", ((hr[0] + hr[1]) / 2, hr[3]), f_struct, INK, prefer=90, dists=(150, 200, 260))
    auto(f"湖の展望塔 床 +{STRUCT['tower']['deck']}\n物見の丘 +{T.KNOLL['top_y']}", (STRUCT["tower"]["rect"][0], tcz), f_struct, INK, prefer=180, dists=(20, 60, 120))
    auto("ガラスの回廊", (14.5, 13.5), f_struct, INK, prefer=270, dists=(70, 120, 180))
    auto("前室", (43, 14.5), f_struct, INK, prefer=270, dists=(50, 100, 150))
    auto("東の前庭", (13, 11), f_small, INK, prefer=0, dists=(20, 60, 100))
    auto("見返りの段 +1.4", (28.5, -2.5), f_struct, INK, prefer=0, dists=(20, 60, 110))
    auto("湖畔の張り出し +0.6", (9, -33), f_struct, INK, prefer=0, dists=(20, 60, 110))
    auto("流れ口の橋 +0.6\n水面 -0.38", (-8, -32), f_small, BLUE, prefer=90, dists=(20, 60, 110))
    auto("丸太の橋 +0.6", (22, -32), f_small, BLUE, prefer=90, dists=(20, 60, 110))
    auto("葦の塀 2.0", (-34.5, -4.6), f_small, (70, 84, 40), prefer=180, dists=(30, 70, 120))
    auto("葦の塀 1.5\n（のぞき穴 2）", (-18.2, -8), f_small, (70, 84, 40), prefer=180, dists=(20, 60, 100))
    auto("葦の帯 2.0", (-37, -13), f_small, (70, 84, 40), prefer=0, dists=(16, 50, 90))
    auto("湧水 +2.95", (-50, 21), f_small, BLUE, prefer=90, dists=(60, 100))
    auto("冷たい湧水 -0.05", (30, -6.5), f_small, BLUE, prefer=0, dists=(50, 90))
    auto("棚田 +2.2", (-43, 13.5), f_small, BROWN, prefer=90, dists=(0, 30), leader=None)
    auto("棚田 +0.4", (-42.5, -2), f_small, BROWN, prefer=90, dists=(0, 30), leader=None)
    auto("本流", (-24, -18.5), f_small, BLUE, prefer=90, dists=(20, 50), leader=None)
    auto("分かれ流れ", (0, -7.6), f_small, BLUE, prefer=270, dists=(20, 50), leader=None)
    auto("滝と滝つぼ", (51.5, 13), f_small, BLUE, prefer=270, dists=(60, 100, 150))
    auto("ぬるい小川", (67.5, -19), f_small, BLUE, prefer=0, dists=(20, 60), leader=None)
    auto(f"杭（ミサゴ）頂 +{POST_TOP}", POST, f_small, INK, prefer=180, dists=(26, 60))
    auto("枯れ木（ミサゴの食事場）", DEAD_TREE, f_small, INK, prefer=0, dists=(50, 90))
    auto("氷（オオワシ）3 枚", ICE[1], f_small, BLUE, prefer=90, dists=(46, 90, 140))
    auto("タンチョウの湿原 水面 -0.1", (25, -24.2), f_small, BLUE, prefer=90, dists=(6, 40, 80), leader=None)
    auto("パピルスの沼 -0.15", (50.5, -13.6), f_small, BLUE, prefer=90, dists=(10, 40, 80), leader=None)
    auto("塩の湖 -0.15", (67, -3.2), f_small, BLUE, prefer=270, dists=(10, 40, 80), leader=None)

    order = sorted([e for e in L["exhibits"] if e["key"] != "lake"], key=lambda e: e["r"])      # 鳥の名前
    PREF = {"feeder-suzume": 300, "perch-jobitaki": 270, "camellia-enaga": 270, "camellia-mejiro": 250, "camellia-shijukara": 230,
            "feeder-buncho": 270, "fruit-ofucho": 300, "bottlebrush-goshikiseigai": 100, "fruit-oniohashi": 90, "fruit-rurikongo": 90,
            "wade-hamashigi": 110, "pool": 90, "riverside": 90}
    for e in order:
        col = tuple(int(c * 0.62) for c in AREA[e["area"]])
        r0 = (T.CROWN_R * S + 8) if T.is_tree(e) else 16
        auto(e["bird"], e["at"], f_bird, col, prefer=PREF.get(e["key"], 90),
             dists=(r0, r0 + 30, r0 + 70, r0 + 120, r0 + 180, r0 + 250), leader=40)

    PPREF = {"arrive": 0, "satoyama": 90, "valley": 0, "river-spur": 180, "screen-walk": 270, "boardwalk": 0, "knoll": 0,
             "tower-ramp": 270, "knoll-down": 270, "shore": 270, "ghA": 270, "spiral": 90, "ghB-floor": 0, "africa": 0,
             "rocks": 90, "return": 180}
    for p in PATHS:                                       # 道の名前
        if p["key"] in ("corridor", "airlock"):
            continue
        pts3 = path_xyz(p)
        tot = sum(math.dist((a[0], a[2]), (b[0], b[2])) for a, b in zip(pts3, pts3[1:]))
        acc, mid = 0, pts3[0]
        frac = {"shore": 0.72, "return": 0.42, "boardwalk": 0.5, "spiral": 0.42, "canopy": 0.75, "tower-ramp": 0.38}.get(p["key"], 0.5)
        for a, b in zip(pts3, pts3[1:]):
            ln = math.dist((a[0], a[2]), (b[0], b[2]))
            if acc + ln >= tot * frac:
                t = (tot * frac - acc) / ln
                mid = (a[0] + (b[0] - a[0]) * t, 0, a[2] + (b[2] - a[2]) * t)
                break
            acc += ln
        hwp = p["width"] / 2 * S
        auto(p["name"], (mid[0], mid[2]), f_path, LOOP[p["loop"]][1], prefer=PPREF.get(p["key"], 90),
             dists=(hwp + 14, hwp + 50, 110, 170, 240), leader=hwp + 40)
    seen_h = []
    for p in PATHS:                                       # 道の高さ（変わる点）
        pts3 = path_xyz(p)
        last_y, last_at = None, None
        for i, q in enumerate(pts3):
            changed = last_y is None or abs(q[1] - last_y) > 0.001
            near_dup = any(math.dist((q[0], q[2]), (hx, hz)) < 0.3 and abs(hy - q[1]) < 0.001 for hx, hy, hz in seen_h)
            is_last = i == len(pts3) - 1
            too_close = last_at is not None and math.dist((q[0], q[2]), last_at) < 5.5 and not is_last
            if changed and not near_dup and not too_close:
                c = P(q[0], q[2])
                hwp = p["width"] / 2 * S
                d.ellipse([c[0] - 7, c[1] - 7, c[0] + 7, c[1] + 7], fill=PAPER, outline=LOOP[p["loop"]][1], width=3)
                auto(fmt_y(q[1]), (q[0], q[2]), f_h, INK, prefer=PPREF.get(p["key"], 90) + 180,
                     dists=(hwp + 10, hwp + 40, 100, 160, 230), leader=hwp + 30, halo=4)
                seen_h.append((q[0], q[1], q[2]))
                last_y, last_at = q[1], (q[0], q[2])
    for v in L["views"]:                                  # 見る場所の目の高さ
        auto(f"目 {fmt_y(v['eye'])}", v["at"], f_small, (70, 70, 90), prefer=math.degrees(math.atan2(-v["dir"][1], -v["dir"][0])),
             dists=(20, 50, 90, 140), leader=40, halo=4)

    lab.flush()
    d.rectangle([0, 0, W - 1, Hh - 1], outline=INK, width=6)
    out = img.resize((W // SS, Hh // SS), Image.LANCZOS)
    out.save(OUT_PLAN)
    print("  →", OUT_PLAN, out.size)


# ====================================================================
# 断面図
# ====================================================================
VE = 3.0
SX = 25 * SS            # 横 px/m
SY = SX * VE            # 縦 px/m
EARTH, EARTH_LINE = (222, 208, 186), (84, 68, 52)
RED, GREY, DBLUE = (200, 50, 40), (120, 120, 128), (44, 84, 112)


class Panel:
    def __init__(self, d, left, base, ymin, ymax, title):
        self.d, self.left, self.base, self.ymin, self.ymax = d, left, base, ymin, ymax
        if title:
            d.text((150 * SS, self.Y(ymax) - 62 * SS), title, font=font(27 * SS, True), fill=INK)

    def X(self, s):
        return self.left + s * SX

    def Y(self, y):
        return self.base - y * SY

    def pt(self, s, y):
        return (self.X(s), self.Y(y))

    def axis(self, s0, s1, levels=()):
        d = self.d
        f = font(15 * SS)
        x = self.X(s0) - 26 * SS
        d.line([(x, self.Y(self.ymin)), (x, self.Y(self.ymax))], fill=INK, width=3)
        for y in range(int(math.ceil(self.ymin)), int(self.ymax) + 1):
            d.line([(x - 10, self.Y(y)), (x, self.Y(y))], fill=INK, width=3)
            d.text((x - 18, self.Y(y)), f"{y:+d}" if y else "0", font=f, fill=INK, anchor="rm")
        for y in levels:
            dashed(d, [(self.X(s0), self.Y(y)), (self.X(s1), self.Y(y))], 6, 14, (160, 154, 146), 2)

    def ground(self, fn, s0, s1, step=0.05):
        """fn(s) -> (x, z)。地面（合成の 1〜4）・水・穴を描く。"""
        d = self.d
        ss = [s0 + i * step for i in range(int(round((s1 - s0) / step)) + 1)]
        prof = []
        for s in ss:
            x, z = fn(s)
            prof.append((s, T.height(x, z), T.water_surface(x, z), T.hole_at(x, z)))
        self.prof = prof
        run = []
        for s, h, w, hole in prof + [(None, 0, None, None)]:      # 水
            if s is not None and w is not None and w > h + 0.002:
                run.append((s, h, w))
            elif run:
                d.polygon([self.pt(a, ww) for a, _, ww in run] + [self.pt(a, hh) for a, hh, _ in reversed(run)], fill=WATER)
                d.line([self.pt(a, ww) for a, _, ww in run], fill=(60, 110, 150), width=4)
                run = []
        d.polygon([self.pt(s, h) for s, h, _, _ in prof] + [self.pt(s1, self.ymin), self.pt(s0, self.ymin)], fill=EARTH)
        d.line([self.pt(s, h) for s, h, _, _ in prof], fill=EARTH_LINE, width=5, joint="curve")
        run = []
        for s, h, w, hole in prof + [(None, 0, None, None)]:      # 穴（部品の地面）
            if s is not None and hole:
                run.append(s)
            elif run:
                a, b = run[0], run[-1]
                d.rectangle([self.pt(a, 0.3), self.pt(b, -0.9)], fill=(196, 212, 218))
                dashed(d, [self.pt(a, 0.3), self.pt(b, 0.3), self.pt(b, -0.9), self.pt(a, -0.9), self.pt(a, 0.3)], 20, 12, (70, 100, 118), 3)
                self.note("部品が地面と水を持つ（穴）", ((a + b) / 2, -0.3), (0, 0), size=14, leader=False)
                run = []

    def base_line(self, fn, s0, s1, step=0.1):
        """道・台をそろえる前の地面（合成の 1〜3）を細い点線で重ねる。"""
        pts = []
        s = s0
        while s <= s1:
            pts.append(self.pt(s, T.height_base(*fn(s))))
            s += step
        dashed(self.d, pts, 5, 7, (150, 110, 70), 2)

    def note(self, text, at, off=(0, -40), size=16, col=INK, leader=True, bold=False, anchor="mm"):
        """at は (s, y)、off は px（仕上がりの大きさで）。"""
        d = self.d
        p = self.pt(*at)
        q = (p[0] + off[0] * SS, p[1] + off[1] * SS)
        f = font(size * SS, bold)
        if leader and (off[0] or off[1]):
            d.line([p, q], fill=col, width=2)
            d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], fill=col)
            vert = abs(off[1]) >= abs(off[0])
            anchor = ("mb" if off[1] < 0 else "mt") if vert else ("lm" if off[0] > 0 else "rm")
            pad = 6
            q = (q[0] + (pad if anchor == "lm" else -pad if anchor == "rm" else 0), q[1] + (-pad if anchor == "mb" else pad if anchor == "mt" else 0))
        lines = text.split("\n")
        lh = f.size * 1.2
        y0 = q[1] - (lh * (len(lines) - 1) if anchor == "mb" else lh * (len(lines) - 1) / 2 if anchor in ("mm", "lm", "rm") else 0)
        for i, t in enumerate(lines):
            d.text((q[0], y0 + i * lh), t, font=f, fill=col, anchor=anchor, stroke_width=4, stroke_fill=PAPER)

    def note_to(self, text, at, to, **kw):
        """at の点から、to（s, y）の場所に置いた文字へ引き出す。"""
        self.note(text, at, ((to[0] - at[0]) * SX / SS, -(to[1] - at[1]) * SY / SS), **kw)

    def figure(self, s, feet, eye, pale=False):
        """人（立つと 1.6 m）。赤い点が目。"""
        d = self.d
        col = (156, 156, 166) if pale else (40, 40, 48)
        hw = 0.2 * SX
        d.line([self.pt(s, feet), self.pt(s, eye - 0.22)], fill=col, width=int(0.24 * SX))
        hy = self.Y(eye - 0.1)
        d.ellipse([self.X(s) - hw * 0.75, hy - 0.13 * SY, self.X(s) + hw * 0.75, hy + 0.13 * SY], fill=col)
        e = self.pt(s, eye)
        d.ellipse([e[0] - 5, e[1] - 5, e[0] + 5, e[1] + 5], fill=(230, 60, 40))

    def slab(self, s0, s1, y0, y1=None, th=0.12, fill=(196, 170, 130), rail=0.0, posts=None):
        d = self.d
        y1 = y0 if y1 is None else y1
        d.polygon([self.pt(s0, y0), self.pt(s1, y1), self.pt(s1, y1 - th), self.pt(s0, y0 - th)], fill=fill, outline=INK)
        if rail:
            d.line([self.pt(s0, y0 + rail), self.pt(s1, y1 + rail)], fill=INK, width=2)
            for s, y in ((s0, y0), (s1, y1)):
                d.line([self.pt(s, y), self.pt(s, y + rail)], fill=INK, width=2)
        for s, y, g in posts or []:
            d.line([self.pt(s, y - th), self.pt(s, g)], fill=(120, 100, 76), width=4)

    def sightline(self, a, b, col=RED, blocked_at=None):
        d = self.d
        pa, pb = self.pt(*a), self.pt(*(blocked_at or b))
        dashed(d, [pa, pb], 16, 10, col, 3)
        if blocked_at:
            x, y = pb
            d.line([(x - 12, y - 12), (x + 12, y + 12)], fill=col, width=5)
            d.line([(x - 12, y + 12), (x + 12, y - 12)], fill=col, width=5)

    def tree(self, s, base, h, crown_r):
        d = self.d
        d.line([self.pt(s, base), self.pt(s, base + h * 0.55)], fill=(150, 130, 104), width=5)
        d.ellipse([self.X(s - crown_r), self.Y(base + h), self.X(s + crown_r), self.Y(base + h * 0.42)],
                  fill=(150, 176, 140, 120), outline=(84, 120, 76), width=2)

    def greenhouse(self, sc, s, label):
        """垂直のガラス壁＋浅い丸屋根。"""
        d = self.d
        R = s["circle"][2]
        fl = s["floor"]
        pts = [self.pt(sc - R, fl)] + [self.pt(sc + R * (i / 60), gh_top(s, abs(R * i / 60))) for i in range(-60, 61)] + [self.pt(sc + R, fl)]
        d.polygon(pts, fill=(255, 255, 255, 56))
        dashed(d, pts, 22, 12, (70, 150, 200), 5)
        d.line(pts, fill=INK, width=2)
        self.note(label, (sc, s["floor"] + s["top"]), (0, -12), size=17, bold=True, leader=False, anchor="mb")


def poly_fn(line):
    """折れ線にそった距離 s → (x, z)。"""
    segs = [(a, b, math.dist(a, b)) for a, b in zip(line, line[1:])]

    def fn(s):
        for i, (a, b, ln) in enumerate(segs):
            if s <= ln or i == len(segs) - 1:
                t = s / ln
                return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            s -= ln
    return fn, sum(g[2] for g in segs)


def project_s(line, x, z):
    """点をいちばん近い断面の線の上の距離 s に写す。"""
    best, acc = (1e9, 0.0), 0.0
    for a, b in zip(line, line[1:]):
        ln = math.dist(a, b)
        t = T.clamp(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / ln / ln, 0, 1)
        dd = math.hypot(x - a[0] - t * (b[0] - a[0]), z - a[1] - t * (b[1] - a[1]))
        if dd < best[0]:
            best = (dd, acc + t * ln)
        acc += ln
    return best[1]


def crossings(axis, value):
    """x＝value（axis 0）または z＝value（axis 1）の線と道の交わり：[(もう一方の座標, y, 幅, 道)]"""
    out = []
    for p in PATHS:
        pts = path_xyz(p)
        for a, b in zip(pts, pts[1:]):
            va, vb = (a[0], b[0]) if axis == 0 else (a[2], b[2])
            if (va - value) * (vb - value) < 0:
                t = (value - va) / (vb - va)
                other = (a[2] + (b[2] - a[2]) * t) if axis == 0 else (a[0] + (b[0] - a[0]) * t)
                out.append((other, a[1] + (b[1] - a[1]) * t, p["width"], p))
    return out


def draw_sections():
    print("断面図…")
    Wd, Hd = 3600 * SS, 4260 * SS
    img = Image.new("RGB", (Wd, Hd), PAPER)
    d = ImageDraw.Draw(img, "RGBA")
    left = 190 * SS
    d.text((150 * SS, 44 * SS), f"バードウォッチング 断面図 v{VER}", font=font(50 * SS, True), fill=INK)
    d.text((150 * SS, 112 * SS), f"{DATE}　横 1 m＝25 px・高さは 3 倍に強調（縦 1 m＝75 px）。4 本とも横の縮尺は同じ。高さは m（低地＝0）。",
           font=font(19 * SS), fill=INK)
    d.text((150 * SS, 142 * SS), "赤い破線＝見通しの線、赤い点＝目、灰色＝断面の線から離れた物の投影、茶色の点線＝道・台をそろえる前の地面（合成の 1〜3）。",
           font=font(19 * SS), fill=INK)
    sA = lambda z: 50.0 - z
    ctr = STRUCT["center"]

    # ================= A–A′ =================
    pa = Panel(d, left, 1230 * SS, -2.2, 12.6, "A–A′　南北の断面 x＝0（左が南・入口、右が北・湖）")
    fa = lambda s: (0.0, 50.0 - s)
    pa.axis(0, 98, levels=(0, 3, 5))
    for z in range(43, 22, -3):                                   # 森（仮定）
        if min(abs(z - 46), abs(z - 31)) > 2:
            pa.tree(sA(z), T.height(0, z), FOREST_H, 1.6)
    pa.ground(fa, 0, 98)
    pa.base_line(fa, 0, 98)
    arr = path_xyz(PATH["arrive"])
    dashed(d, [pa.pt(sA(q[2]), q[1]) for q in arr], 14, 8, GREY, 4)
    pa.note("森の小道（x＝±3 を蛇行、投影）", (sA(38), 4.3), (30, 70), size=15, col=GREY)
    pa.note(f"森（高さ {FOREST_H:.0f} m と仮定、z {T.FOREST_FROM_Z:g} より南）", (sA(36), 12.1), (0, 0), size=15, col=(84, 120, 76), leader=False)
    r = ctr["rect"]
    fl, w = ctr["floor"], ctr["window"]
    zs, zn = r[3], r[2]
    roof = [pa.pt(sA(zs), fl), pa.pt(sA(zs), fl + ctr["eaves"]), pa.pt(sA((zs + zn) / 2), fl + ctr["ridge"]), pa.pt(sA(zn), fl + ctr["eaves"])]
    d.polygon(roof + [pa.pt(sA(zn), fl)], fill=(252, 250, 246, 220))
    d.line(roof, fill=INK, width=5)
    d.line([pa.pt(sA(zn), fl + ctr["eaves"]), pa.pt(sA(zn), fl + w["head"])], fill=INK, width=5)
    d.line([pa.pt(sA(zn), fl + w["sill"]), pa.pt(sA(zn), fl)], fill=INK, width=5)
    d.line([pa.pt(sA(zn), fl + w["head"]), pa.pt(sA(zn), fl + w["sill"])], fill=(70, 150, 200), width=3)
    d.line([pa.pt(sA(zs), fl), pa.pt(sA(zn), fl)], fill=INK, width=4)
    pa.note(f"ネイチャーセンター（床 +3.0、軒 +{fl + ctr['eaves']}、棟 +{fl + ctr['ridge']}）", (sA(11), fl + ctr["ridge"]), (0, -22), size=17, bold=True)
    pa.note("窓（床から 0.8〜2.6）", (sA(zn), fl + 2.3), (60, -60), size=15)
    for key, nm, dy in (("pond-karugamo", "カルガモの深み（x＝5 を投影、底 -0.75）", -80), ("wade-daisagi", "ダイサギの浅瀬（x＝4 を投影、底 -0.5）", 60)):
        e = EXH[key]
        zz = [e["at"][1] - e["r"] - 2 + i * 0.1 for i in range(int((2 * e["r"] + 4) / 0.1) + 1)]
        dashed(d, [pa.pt(sA(z), T.height(e["at"][0], z)) for z in zz], 10, 8, GREY, 3)
        pa.note(nm, (sA(e["at"][1]), T.height(*e["at"])), (dy if dy < 0 else 80, 70 if dy < 0 else 80), size=15, col=GREY)
    for other, y, wd, p in crossings(0, 0.0):
        if p["key"] == "shore":
            pa.slab(sA(other) - wd / 2, sA(other) + wd / 2, y, th=0.08, fill=LOOP["outer"][0])
            pa.note(f"浜の土手と湖畔の道 {fmt_y(y)}", (sA(other), y), (-40, -110), size=15)
    ov = STRUCT["overlook"]
    orr = ov["rect"]
    dashed(d, [pa.pt(sA(orr[3]), ov["deck"]), pa.pt(sA(orr[2]), ov["deck"])], 12, 6, GREY, 6)
    dashed(d, [pa.pt(sA(orr[2]), ov["deck"]), pa.pt(sA(orr[2]), ov["deck"] + ov["rail"])], 8, 6, GREY, 3)
    vo = VIEWS["v-overlook"]
    pa.figure(sA(vo["at"][1]), ov["deck"], vo["eye"], pale=True)
    pa.sightline((sA(vo["at"][1]), vo["eye"]), (sA(ICE[1][1]), ICE_TOP))
    pa.note(f"湖畔の張り出し +{ov['deck']}（x＝3〜9 を投影、目 {fmt_y(vo['eye'])}）", (sA(vo["at"][1]), vo["eye"]), (40, -150), size=15, col=GREY)
    bed = T.height(0, POST[1])
    d.line([pa.pt(sA(POST[1]), T.height(*POST)), pa.pt(sA(POST[1]), POST_TOP)], fill=(120, 96, 72), width=7)
    pa.note(f"杭のミサゴ 頂 +{POST_TOP}\n（x＝{POST[0]} を投影）", (sA(POST[1]), POST_TOP), (-30, -70), size=15)
    q = ICE[1]
    pa.slab(sA(q[1]) - ICE_D / 2, sA(q[1]) + ICE_D / 2, ICE_TOP, th=0.3, fill=(255, 255, 255))
    pa.note("氷（オオワシ）", (sA(q[1]), ICE_TOP), (20, 90), size=14)
    we = VIEWS["v-window"]
    eye = (sA(we["at"][1]), we["eye"])
    pa.figure(eye[0], fl, we["eye"])
    for key in ("pond-karugamo", "wade-daisagi"):
        pa.sightline(eye, (sA(EXH[key]["at"][1]), T.HOLLOW_WATER))
    pa.sightline(eye, (sA(POST[1]), POST_TOP))
    sp = L["spawn"]
    pa.figure(sA(sp["at"][1]), sp["y"], sp["y"] + EYE)
    rs = sight((sp["at"][0], sp["y"] + EYE, sp["at"][1]), (0.0, T.LAKE_Y, -42.0))
    if not rs["ok"]:
        pa.sightline((sA(sp["at"][1]), sp["y"] + EYE), None, blocked_at=(sA(rs["at"][2]), rs["at"][1]))
        pa.note(f"入口から湖は見えない\n（{rs['by'].split('（')[0]}で切れる）", (sA(rs["at"][2]), rs["at"][1]), (-150, -130), size=15, col=RED)
    pa.note("入口 +5.0（目 +6.6）", (sA(46), 6.7), (0, -40), size=16)
    pa.note("目 +4.6", eye, (-60, -70), size=15)
    pa.note("崖 1:2", (sA(3), 1.5), (50, -40), size=15)
    pa.note("干潟　水面 -0.35（薄い水 -0.40）", (sA(-13.5), -0.35), (0, 128), size=15, col=DBLUE)
    pa.note("湖　水面 -0.4", (sA(-40.5), -0.4), (0, 110), size=16, col=DBLUE)
    pa.note("段丘 +3.0", (sA(19), 3.0), (0, 60), size=15)

    # ================= B–B′ と B2 =================
    pb = Panel(d, left, 2000 * SS, -1.0, 6.6, "B–B′　谷にそった断面：湧水 → 棚田の 3 段（キジは中の段）→ カワセミの淵（左が南・上流）　／　右は B2：キジを見る所の横断（左が西）")
    fnB, lenB = poly_fn(SECTIONS["B"])
    pb.axis(0, lenB, levels=(0, 3))
    pb.ground(fnB, 0, lenB)
    pb.base_line(fnB, 0, lenB)
    vp = path_xyz(PATH["valley"])
    dashed(d, [pb.pt(project_s(SECTIONS["B"], q[0], q[2]), q[1]) for q in vp], 14, 8, LOOP["outer"][1], 5)
    pb.note("谷の小道（東の斜面、投影）", (project_s(SECTIONS["B"], vp[2][0], vp[2][2]), vp[2][1]), (60, -50), size=15, col=LOOP["outer"][1])
    sk = project_s(SECTIONS["B"], *KJ["at"])
    pb.note(f"キジの段 {fmt_y(KJ['y'])}（棚田の中の段）", (sk, KJ["y"]), (0, 70), size=15)
    for t in L["terrain"]["valley"]["terraces"]:
        if abs(t["y"] - KJ["y"]) > 0.01:
            zc = (t["z"][0] + t["z"][1]) / 2
            sx_ = project_s(SECTIONS["B"], fnB(0)[0], zc)
            pb.note(f"棚田 {fmt_y(t['y'])}", (project_s(SECTIONS["B"], -45, zc), t["y"]), (0, 60), size=15)
    pb.note("湧水 水面 +2.95", (0.3, 2.95), (60, -70), size=15, col=DBLUE)
    pb.note("石積み", (project_s(SECTIONS["B"], -44, 9.75), 1.7), (40, -40), size=14)
    vr = VIEWS["v-river"]
    svr = project_s(SECTIONS["B"], *vr["at"])
    pb.figure(svr, 0.0, vr["eye"], pale=True)
    pb.note("カワセミの岸の人（x＝-39 を投影）", (svr, vr["eye"]), (-30, -50), size=14, col=GREY)
    off2 = 46.0
    pb2 = Panel(d, left + off2 * SX, 2000 * SS, -1.0, 6.6, "")
    f2 = lambda s: (B2[0][0] + s, B2[0][1])
    len2 = B2[1][0] - B2[0][0]
    pb2.axis(0, len2, levels=(0, 3))
    pb2.ground(f2, 0, len2)
    pb2.base_line(f2, 0, len2)
    s2 = lambda x: x - B2[0][0]
    vk = VIEWS["v-kiji"]
    for other, y, wd, p in crossings(1, B2[0][1]):
        if p["key"] == "valley" and B2[0][0] < other < B2[1][0]:
            pb2.slab(s2(other) - wd / 2, s2(other) + wd / 2, y, th=0.08, fill=LOOP["outer"][0])
            pb2.figure(s2(other), y, y + EYE)
            pb2.sightline((s2(other), y + EYE), (s2(KJ["at"][0]), KJ["y"] + 0.3))
            pb2.note(f"谷の小道 {y:+.2f}\n目 {y + EYE:+.2f}（JSON の目は {vk['eye']:+.1f}）", (s2(other), y + EYE), (10, -40), size=15)
            g = T.height_base(other, B2[0][1])
            pb2.note(f"そろえる前の地面 {g:+.2f}", (s2(other), g), (110, 60), size=14, col=(150, 110, 70))
    pb2.note(f"キジの段 {fmt_y(KJ['y'])}", (s2(KJ["at"][0]), KJ["y"]), (0, 60), size=15)
    pb2.note("小川", (s2(T.interp(B2[0][1], T._SZ, T._SX)), T.valley_floor(B2[0][1])), (30, -70), size=15, col=DBLUE)
    pb2.note("岩の崖 3 m → 西の丘 +6", (s2(T.cliff_foot_x(B2[0][1]) - 0.3), T.valley_floor(B2[0][1]) + 2.0), (70, -110), size=15)
    pb2.note(f"B2　z＝{B2[0][1]:g} の横断（西 → 東）", (12, 6.35), (0, 0), size=17, bold=True, leader=False)

    # ================= C–C′ =================
    pc = Panel(d, left, 3200 * SS, -1.5, 13.4, "C–C′　東西の断面 z＝16（左が西、右が東）")
    sC = lambda x: x + 56.0
    fc = lambda s: (s - 56.0, 16.0)
    pc.axis(0, 132, levels=(0, 3))
    da, db = STRUCT["ghA"], STRUCT["ghB"]
    pc.greenhouse(sC(da["circle"][0]), da, f"温室 A（床 +3.0、壁 {da['wall']:g} m、屋根の中央 +{da['floor'] + da['top']:g}）")
    pc.greenhouse(sC(db["circle"][0]), db, f"温室 B（床 0.0、壁 {db['wall']:g} m、屋根の中央 +{db['floor'] + db['top']:g}）")
    pc.ground(fc, 0, 132)
    pc.base_line(fc, 0, 132)
    r = ctr["rect"]
    d.rectangle([pc.pt(sC(r[0]), fl + ctr["eaves"]), pc.pt(sC(r[1]), fl)], fill=(252, 250, 246, 220), outline=INK, width=5)
    d.rectangle([pc.pt(sC(r[0]) - 0.4, fl + ctr["ridge"]), pc.pt(sC(r[1]) + 0.4, fl + ctr["eaves"])], fill=(232, 224, 210), outline=INK, width=4)
    pc.note(f"ネイチャーセンター（南の壁。床 +3.0、棟 +{fl + ctr['ridge']}）", (sC(0), fl + ctr["ridge"]), (0, -16), size=17, bold=True, leader=False, anchor="mb")
    co = STRUCT["corridor"]
    dashed(d, [pc.pt(sC(co["line"][0][0]), fl), pc.pt(sC(co["line"][0][0]), fl + ROOFED_H), pc.pt(sC(co["line"][1][0]), fl + ROOFED_H),
               pc.pt(sC(co["line"][1][0]), fl)], 12, 8, GREY, 3)
    pc.note("ガラスの回廊（z＝11→16、投影）", (sC(14.5), fl + ROOFED_H), (0, -80), size=15, col=GREY)
    for key, dy in (("bottlebrush-goshikiseigai", -30), ("fruit-ofucho", -70)):
        e = EXH[key]
        pc.tree(sC(e["at"][0]), e["y"], TREE_H, T.CROWN_R)
        pc.note(f"{e['bird']}の木（z＝{e['at'][1]:g} を投影）", (sC(e["at"][0]), e["y"] + TREE_H), (0, dy), size=14, col=GREY)
    al = STRUCT["airlock"]
    d.rectangle([pc.pt(sC(al["line"][0][0]), al["floor"] + ROOFED_H), pc.pt(sC(al["line"][1][0]), al["floor"])], outline=INK, width=3)
    pc.note("前室", (sC(43), al["floor"] + ROOFED_H), (-50, -210), size=15)
    cx = db["circle"][0]
    xc = cx - T.SHELF_R
    d.line([pc.pt(sC(xc), 0), pc.pt(sC(xc), T.SHELF_Y)], fill=(104, 84, 66), width=10)
    pc.note("岩壁 3 m", (sC(xc), 1.5), (-10, 150), size=15, col=(104, 78, 52))
    pc.note("岩の棚 +3.0", (sC(46.5), 3.0), (-60, 150), size=15, col=(104, 78, 52))
    cn = [q for q in path_xyz(PATH["canopy"])]
    c0, c1 = sC(cn[0][0]), sC(cn[1][0])
    pc.slab(c0, c1, 3.0, th=0.12, rail=STRUCT["canopy"]["rail"], posts=[(c1 - 0.2, 3.0, 0.0)])
    vc = VIEWS["v-canopy"]
    pc.figure(sC(vc["at"][0]) - 0.35, 3.0, vc["eye"])
    sp3 = STRUCT["spiral"]["line3d"]
    dashed(d, [pc.pt(sC(q[0]), q[1]) for q in sp3], 10, 8, LOOP["inner"][1], 4)
    for m, key in zip(db["mounds"], ("fruit-oniohashi", "fruit-rurikongo")):
        e = EXH[key]
        xs = [e["at"][0] - 5 + i * 0.1 for i in range(101)]
        dashed(d, [pc.pt(sC(x), T.height(x, e["at"][1])) for x in xs], 10, 8, GREY, 3)
        pc.tree(sC(e["at"][0]), e["y"], TREE_H, T.CROWN_R)
        pc.note(f"{e['bird']}の木\n塚 +{e['y']:.1f}・木 {TREE_H} m\n（z＝{e['at'][1]:g} を投影）", (sC(e["at"][0]), e["y"] + TREE_H), (0, -16), size=14, col=GREY, leader=False, anchor="mb")
    e = EXH["fruit-oniohashi"]
    pc.sightline((sC(vc["at"][0]) - 0.35, vc["eye"]), (sC(e["at"][0]), e["y"] + TREE_H * 0.75))
    pc.note_to("樹冠の回廊 +3.0（目 +4.6）\n岩壁の外へ 1 m 張り出す", (c0 + 3.0, 4.7), (sC(53), 9.0), size=15)
    for other, y, wd, p in crossings(1, 16.0):
        if p["key"] == "spiral":
            pc.slab(sC(other) - wd / 2, sC(other) + wd / 2, y, th=0.15, rail=1.1, posts=[(sC(other), y, 0)])
            pc.note_to(f"降りる斜路 {y:+.2f}（ここで切る）\n壁まで {cx + db['circle'][2] - other - wd / 2:.1f} m", (sC(other), y + 1.1), (sC(66), 8.0), size=14)
        elif p["key"] == "satoyama":
            pc.slab(sC(other) - wd / 2, sC(other) + wd / 2, y, th=0.08, fill=LOOP["outer"][0])
            pc.note("里山の小道 +3.0", (sC(other), y), (30, -70), size=15)
        elif p["key"] == "valley":
            pc.slab(sC(other) - wd / 2, sC(other) + wd / 2, y, th=0.08, fill=LOOP["outer"][0])
            pc.note(f"谷の小道 {y:+.2f}", (sC(other), y), (-10, -110), size=15)
    pc.note("降りる斜路（南の壁ぞい、投影）", (sC(sp3[5][0]), sp3[5][1]), (10, 170), size=14, col=LOOP["inner"][1])
    vb = VIEWS["v-bench"]
    pc.figure(sC(vb["at"][0]), 3.0, vb["eye"])
    pc.note("ツバキのベンチ（座って目 +4.2、北＝手前を見る）", (sC(vb["at"][0]), vb["eye"]), (40, -60), size=15)
    pc.note("西の丘 +6", (sC(-54), 6.0), (40, -50), size=15)
    pc.note("岩の崖", (sC(T.cliff_foot_x(16) - 0.3), 4.0), (-30, 150), size=15)
    pc.note("谷（棚田 +2.2 と小川）", (sC(-44), 2.2), (0, 80), size=15)
    pc.note("段丘 +3.0", (sC(-18), 3.0), (0, 60), size=15)
    pc.note("温室 B の床 0.0", (sC(60), 0.0), (0, 60), size=15)

    # ================= D–D′ =================
    xd = SECTIONS["D"][0][0]
    pd = Panel(d, left, 3987 * SS, -2.8, 7.4, f"D–D′　南北の断面 x＝{xd:g}（左が南・崖、右が北・湖）　※ 横の位置は A–A′ と同じ")
    fd = lambda s: (xd, 50.0 - s)
    s0 = sA(SECTIONS["D"][0][1])
    pd.axis(s0, 98, levels=(0, 3))
    pd.ground(fd, s0, 98)
    pd.base_line(fd, s0, 98)
    bw = path_xyz(PATH["boardwalk"])
    bwx = bw[-1][0]
    bwn = [q for q in bw if abs(q[0] - bwx) < 0.01]
    dashed(d, [pd.pt(sA(q[2]), q[1]) for q in bwn], 14, 6, GREY, 6)
    dashed(d, [pd.pt(sA(q[2]), q[1] + STRUCT["boardwalk"]["rail"]) for q in bwn], 6, 6, GREY, 2)
    pd.note(f"干潟の木道 +0.3（x＝{bwx:g}、投影）", (sA(-9), 0.3), (-30, 110), size=15, col=GREY)
    pd.note("太鼓橋 +0.6", (sA(-15.5), 0.6), (20, 130), size=15, col=GREY)
    rb = STRUCT["reed-boardwalk"]
    ln = rb["lines"][0]
    scr = [pd.pt(sA(z), T.height(ln[0][0], z)) for z in np.arange(ln[0][1], ln[1][1] - 0.01, -0.25)]
    scr_top = [pd.pt(sA(z), T.height(ln[0][0], z) + rb["height"]) for z in np.arange(ln[0][1], ln[1][1] - 0.01, -0.25)]
    d.polygon(scr + scr_top[::-1], fill=(150, 164, 100, 70))
    dashed(d, scr_top, 8, 6, (70, 84, 40), 3)
    pd.note(f"葦の塀 {rb['height']} m（x＝{ln[0][0]:g}、投影）", (sA(-12.5), T.height(ln[0][0], -12.5) + rb["height"]), (120, -70), size=14, col=(70, 84, 40))
    end = bwn[-1]
    gb_ = T.height_base(end[0], end[2])
    pd.note(f"木道の北の端 {fmt_y(end[1])}（x＝{end[0]:g}）\nそろえる前の地面は {gb_:+.2f}", (sA(end[2]), end[1]), (40, 150), size=14, col=RED)
    tw = STRUCT["tower"]
    r = tw["rect"]
    tcz = (r[2] + r[3]) / 2
    hc = TOWER_CORE / 2
    for zq in (tcz + hc, tcz - hc):
        d.line([pd.pt(sA(zq), T.height(xd, zq)), pd.pt(sA(zq), tw["deck"])], fill=(120, 100, 76), width=7)
    pd.slab(sA(tcz + hc), sA(tcz - hc), tw["deck"], th=0.15, rail=TOWER_RAIL)
    for other, y, wd, p in crossings(0, xd):
        if p["key"] == "tower-ramp":
            pd.slab(sA(other) - wd / 2, sA(other) + wd / 2, y, th=0.1, fill=(214, 196, 160), rail=TOWER_RAIL)
            if other > tcz:
                pd.note(f"斜路 {y:+.2f}（南の辺）", (sA(other) - wd / 2, y), (-90, 10), size=14)
            else:
                pd.note_to(f"斜路 {y:+.2f}（北の辺）", (sA(other) + wd / 2, y), (99.5, 3.3), size=14)
        elif p["key"] in ("knoll-down", "shore"):
            pd.slab(sA(other) - wd / 2, sA(other) + wd / 2, y, th=0.08, fill=LOOP["outer"][0])
    pd.note(f"湖の展望塔　床 +{tw['deck']}（8×8 m、斜路 1 周、手すり 1.2）", (sA(tcz), tw["deck"] + TOWER_RAIL), (0, -120), size=17, bold=True)
    kn = T.KNOLL
    pd.note(f"物見の丘 頂 +{kn['top_y']}", (sA(tcz + 4.4), kn["top_y"]), (-60, 80), size=15)
    pd.note_to("1:2 の小さな崖", (sA(-39.6), 0.5), (99.5, 1.7), size=15)
    vt = VIEWS["v-tower"]
    pd.figure(sA(vt["at"][1]), tw["deck"], vt["eye"])
    d.line([pd.pt(sA(POST[1]), T.height(*POST)), pd.pt(sA(POST[1]), POST_TOP)], fill=(120, 96, 72), width=7)
    pd.sightline((sA(vt["at"][1]), vt["eye"]), (sA(POST[1]), POST_TOP))
    pd.sightline((sA(vt["at"][1]), vt["eye"]), (sA(ICE[0][1]), ICE_TOP))
    pd.note_to(f"杭のミサゴ 頂 +{POST_TOP}（x＝{POST[0]} を投影）", (sA(POST[1]), POST_TOP), (99.5, 2.5), size=15)
    pd.note(f"目 {fmt_y(vt['eye'])}", (sA(vt["at"][1]), vt["eye"]), (-50, -40), size=15)
    q = ICE[0]
    pd.slab(sA(q[1]) - ICE_D / 2, sA(q[1]) + ICE_D / 2, ICE_TOP, th=0.3, fill=(255, 255, 255))
    pd.note(f"氷（x＝{q[0]}）", (sA(q[1]), ICE_TOP), (10, 80), size=14)
    hd = STRUCT["hide"]
    hr = hd["rect"]
    hw_ = hd["window"]
    dashed(d, [pd.pt(sA(hr[3]), 0), pd.pt(sA(hr[3]), hd["height"]), pd.pt(sA(hr[2]) + hw_.get("eaves_out", 0), hd["height"] - 0.45),
               pd.pt(sA(hr[2]), hd["height"] - 0.4), pd.pt(sA(hr[2]), hw_["head"])], 12, 8, GREY, 4)
    dashed(d, [pd.pt(sA(hr[2]), hw_["sill"]), pd.pt(sA(hr[2]), 0), pd.pt(sA(hr[3]), 0)], 12, 8, GREY, 4)
    vh = VIEWS["v-hide"]
    pd.figure(sA(vh["at"][1]), 0.0, vh["eye"], pale=True)
    hm = EXH["wade-hamashigi"]
    pd.sightline((sA(vh["at"][1]), vh["eye"]), (sA(hm["at"][1]), hm["y"]))
    pd.note(f"観察小屋（x＝{hr[0]:g}〜{hr[1]:g} を投影）\n窓 {hw_['sill']}〜{hw_['head']}・目 {fmt_y(vh['eye'])}\n→ ハマシギの州の中心（x＝{hm['at'][0]:g}）",
            (sA((hr[2] + hr[3]) / 2), hd["height"]), (-80, -130), size=14, col=GREY)
    pd.note("干潟　水面 -0.35", (sA(-12), -0.35), (0, 140), size=15, col=DBLUE)
    pd.note("湖　水面 -0.4", (sA(-46.3), -0.4), (0, 130), size=16, col=DBLUE)
    pd.note("崖 1:2", (sA(3), 1.5), (-50, -50), size=15)
    pd.note("段丘 +3.0", (sA(9), 3.0), (0, -50), size=15)
    zsh = next((pr[0] for pr in pd.prof if T.is_lake(xd, 50 - pr[0])), None)
    if zsh:
        pd.note_to(f"岸の線（塔の北の面から {zsh - sA(r[2]):.1f} m）", (zsh, T.LAKE_Y), (99.5, 0.9), size=14)

    out = img.resize((Wd // SS, Hd // SS), Image.LANCZOS)
    out.save(OUT_SECTION)
    print("  →", OUT_SECTION, out.size)


# ====================================================================
# 点検（plan-vN-check.md）
# ====================================================================
def grade_txt(h, dy):
    return "平ら" if abs(dy) < 0.001 else f"1:{h / abs(dy):.1f}"


def tm(sec):
    return f"{int(sec // 60)} 分 {int(round(sec % 60)):02d} 秒"


def write_check():
    print("点検…")
    out = []
    A = out.append
    A(f"# バードウォッチング 構造配置 v{VER}　立体の点検（数字）")
    A("")
    A(f"{DATE}。`scripts/plan-map.py` が `design/{os.path.basename(LAYOUT_PATH)}` と `scripts/terrain.py`（高さの関数）から書いた。レイアウトは変えていない。")
    A(f"図は [plan-v{VER}.png](plan-v{VER}.png) と [section-v{VER}.png](section-v{VER}.png)。単位は m。x は東、z は南、y は高さ（低地＝0）。")
    A("")
    A("高さの関数は JSON の `terrain.compose` の順に重ねた。「そろえる前の地面」は 1〜3（基本・盛る・掘る）まで、「地面」は 4（台・建物の床・道の面）まで入れた値。")
    A("JSON に無くて決めた値は `terrain.py` と `plan-map.py` の頭に書いた。")
    A("")

    # ---------- a ----------
    A("## a. 道の区間ごとの長さ・勾配・下の地面")
    A("")
    A("- 地面は「そろえる前の地面」（合成の 1〜3）。区間を 0.25 m ごとに、中心と両ふち（幅の半分）で測った。穴（カワセミの淵・ペンギンの入り江）の中は除く。")
    A("- 「盛り」は道が地面より高い量、「切り」は道が地面より低い量の、いちばん大きい値。0.5 m を超える所は i にまとめた。")
    A("- 勾配の決まり：外の道 1:10 まで、建物の中の斜路 1:12 前後。")
    A("")
    A("| 道 | 区間 (x,z)→(x,z) | 作り | 長さ | 上り下り | 勾配 | 道の y | 地面（始・終） | 盛り | 切り | 印 |")
    A("|---|---|---|---|---|---|---|---|---|---|---|")
    flags = []
    path_len = {}
    steep = []
    for p in PATHS:
        pts = path_xyz(p)
        kind = DECK_KIND.get(p["key"], "地面")
        tot = 0
        for a, b in zip(pts, pts[1:]):
            h = math.dist((a[0], a[2]), (b[0], b[2]))
            tot += h
            dy = b[1] - a[1]
            ux, uz = (b[0] - a[0]) / h, (b[2] - a[2]) / h
            fill_m, cut_m, fill_at, cut_at = 0.0, 0.0, None, None
            n = max(1, int(h / 0.25))
            for i in range(n + 1):
                t = i / n
                x, z, y = a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, a[1] + dy * t
                for off in (0, p["width"] / 2, -p["width"] / 2):
                    qx, qz = x - uz * off, z + ux * off
                    if T.hole_at(qx, qz):
                        continue
                    g = T.height_base(qx, qz)
                    if p["key"] in ("canopy", "spiral", "ghB-floor", "ghA", "airlock") or (p["key"] == "corridor"):
                        g = T.height(qx, qz) if p["key"] in ("canopy", "spiral", "ghB-floor") else g   # 温室 B の中は床・岩の棚が地面
                    df = y - g
                    if df > fill_m:
                        fill_m, fill_at = df, (qx, qz)
                    if -df > cut_m:
                        cut_m, cut_at = -df, (qx, qz)
            seg_kind = kind
            mid = ((a[0] + b[0]) / 2, (a[2] + b[2]) / 2)
            for bk in T.BRIDGES:
                bl = STRUCT[bk]["line"]
                if seg_point(mid, bl[0], bl[1]) < 0.3 and h <= dist(bl[0], bl[1]) + 0.2:
                    seg_kind = "橋"
            mark = []
            lim = 12.0 if p["key"] in INDOOR_RAMP else 10.0
            if abs(dy) > 0.001 and h / abs(dy) < lim - 0.05:
                mark.append(f"**急（1:{lim:.0f} より急）**")
                steep.append((p["name"], a, b, h / abs(dy)))
            if fill_m > 0.5:
                mark.append("**盛**")
            if cut_m > 0.5:
                mark.append("**切**")
            if fill_m > 0.5 or cut_m > 0.5:
                flags.append((p, a, b, seg_kind, fill_m, fill_at, cut_m, cut_at))
            A(f"| {p['name']} | ({a[0]:g},{a[2]:g})→({b[0]:g},{b[2]:g}) | {seg_kind} | {h:.1f} | {dy:+.2f} | {grade_txt(h, dy)} | "
              f"{a[1]:.2f}→{b[1]:.2f} | {T.height_base(a[0], a[2]):.2f}・{T.height_base(b[0], b[2]):.2f} | {fill_m:.2f} | {cut_m:.2f} | {' '.join(mark)} |")
        path_len[p["key"]] = tot
    A("")
    A("温室 B の中の道（樹冠の回廊・降りる斜路・床の道）は、温室の床と岩の棚を地面として測った。")
    A("")
    A("### 道のつなぎ目の段差（決まりは 0.03 m まで）")
    A("")
    A("| 場所 (x,z) | 道 1 | y | 道 2 | y | 段差 |")
    A("|---|---|---|---|---|---|")
    steps = []
    allv = [(p["name"], q) for p in PATHS for i, q in enumerate(path_xyz(p))
            if not (p["key"] == "tower-ramp" and i == len(p["points"]) - 1)]      # 塔の上（1 周して始点の真上）は継ぎ目ではない
    for i, (n1, q1) in enumerate(allv):
        for n2, q2 in allv[i + 1:]:
            if n1 != n2 and math.dist((q1[0], q1[2]), (q2[0], q2[2])) < 0.05 and abs(q1[1] - q2[1]) > 0.03:
                steps.append((q1, n1, n2, q2))
                A(f"| ({q1[0]:g},{q1[2]:g}) | {n1} | {q1[1]:.2f} | {n2} | {q2[1]:.2f} | **{abs(q1[1] - q2[1]):.2f}** |")
    if not steps:
        A("| なし（同じ場所で高さの違う継ぎ目は無い） | | | | | |")
    A("")
    A("### 道の端が、次の道・床につながっているか")
    A("")
    A("| 道の端 (x,z)・y | いちばん近い別の道の点・床 | 水平のすき間 | 高さの差 |")
    A("|---|---|---|---|")
    for p in PATHS:
        for q in (path_xyz(p)[0], path_xyz(p)[-1]):
            best = (1e9, None, 0)
            for p2 in PATHS:
                if p2 is p:
                    continue
                pts2 = path_xyz(p2)
                for a, b in zip(pts2, pts2[1:]):
                    dx, dz = b[0] - a[0], b[2] - a[2]
                    t = T.clamp(((q[0] - a[0]) * dx + (q[2] - a[2]) * dz) / (dx * dx + dz * dz), 0, 1)
                    dd = math.hypot(q[0] - a[0] - t * dx, q[2] - a[2] - t * dz)
                    if dd < best[0]:
                        best = (dd, p2["name"], a[1] + (b[1] - a[1]) * t)
            for s in L["structures"]:
                if "rect" in s and ("deck" in s or "floor" in s):
                    dd = T.rect_dist(q[0], q[2], s["rect"])
                    if dd < best[0]:
                        best = (dd, s["name"], s.get("deck", s.get("floor")))
            if best[0] > 0.3 or abs(best[2] - q[1]) > 0.03:
                A(f"| {p['name']} ({q[0]:g},{q[2]:g})・{q[1]:.2f} | {best[1]}・{best[2]:.2f} | {best[0]:.2f} | {q[1] - best[2]:+.2f} |")
    A("")
    A("（すき間 0.3 m 以下で高さの差 0.03 m 以下の端は省いた。枝道の行き止まり・塔の上・入口は、つながらなくてよい端。）")
    A("")

    # ---------- b ----------
    A("## b. 展示のふちから、道のふち・建物までのすき間")
    A("")
    A("- 展示のふち：箱の展示は箱の縁、木は樹冠 1.8 m、ほかは半径 r。道のふち＝中心線から幅の半分。負の数は重なり。")
    A("- 温室の中の展示は、その温室のガラスを c で見る。「設計書」は structure-v2 §5 の「人まで」。")
    A("")
    A("| 鳥 | 足もと | いちばん近い道 | すき間 | 設計書 | 差 | いちばん近い建物・工作物 | すき間 |")
    A("|---|---|---|---|---|---|---|---|")
    pshapes = [path_shape(p) for p in PATHS]
    sshapes = struct_shapes()
    overlaps = []
    fps = {}
    for e in L["exhibits"]:
        if e["key"] == "lake":
            continue
        fp = footprint(e)
        fps[e["key"]] = fp
        gp_ = min(((gap(fp, s), s["name"]) for s in pshapes), key=lambda v: v[0])
        cands = [(gap(fp, s), s["name"]) for s in sshapes]
        for key in GHS:
            s = STRUCT[key]
            dd = dist(e["at"], s["circle"][:2])
            if dd > s["circle"][2]:
                rr = max(dist(c, e["at"]) for c in T.box_corners(e)) if "box" in e else fp["rad"]
                cands.append((dd - s["circle"][2] - rr, s["name"]))
        gs = min(cands, key=lambda v: v[0])
        foot = "箱 %.1f×%.1f" % (e["box"][1] - e["box"][0], e["box"][3] - e["box"][2]) if "box" in e else (
            f"樹冠 {T.CROWN_R}" if T.is_tree(e) else f"r {e['r']:g}")
        doc = DOC_GAP.get(e["bird"])
        diff = "" if doc is None else f"{gp_[0] - doc:+.1f}"
        A(f"| {e['bird']} | {foot} | {gp_[1]} | {gp_[0]:.2f} | {'' if doc is None else doc} | {diff} | {gs[1]} | {gs[0]:.2f} |")
        for g_, nm in [(gap(fp, s), s["name"]) for s in pshapes] + cands:
            if g_ < 0:
                overlaps.append((e["bird"], nm, g_))
    A("")
    A("### 重なり")
    A("")
    A("| 物 1 | 物 2 | すき間（負＝重なり） | 見方 |")
    A("|---|---|---|---|")
    keys = list(fps)
    for i, k1 in enumerate(keys):
        for k2 in keys[i + 1:]:
            g_ = gap(fps[k1], fps[k2])
            if g_ < 1.0:
                A(f"| {EXH[k1]['bird']} | {EXH[k2]['bird']} | {g_:.2f} | 展示の足もとどうし（1 m 未満） |")
    for a_, b_, g_ in overlaps:
        A(f"| {a_} | {b_} | {g_:.2f} | 展示の足もとと道・建物 |")
    scr_hits = []
    for s in L["structures"]:
        if s["kind"] != "screen":
            continue
        for ln in s["lines"]:
            sh = shape(s["name"], ln, 0.1)
            for p in PATHS:
                g_ = gap(sh, path_shape(p))
                if g_ < 0.3:
                    scr_hits.append((s["name"], ln, p["name"], g_))
                    A(f"| {s['name']} ({ln[0][0]:g},{ln[0][1]:g})→({ln[-1][0]:g},{ln[-1][1]:g}) | {p['name']} | {g_:.2f} | 塀と道のふち（0.3 m 未満） |")
    hd = STRUCT["hide"]
    for p in PATHS:
        g_ = gap(shape(hd["name"], rect_pts(hd["rect"]), 0, True), path_shape(p))
        if g_ < 0.3:
            A(f"| {hd['name']} | {p['name']} | {g_:.2f} | 建物と道のふち |")
    tw = STRUCT["tower"]
    for key in ("knoll", "knoll-down", "boardwalk"):
        g_ = gap(shape(tw["name"], rect_pts(tw["rect"]), 0, True), path_shape(PATH[key]))
        A(f"| {tw['name']}（8×8 の外形） | {PATH[key]['name']} | {g_:.2f} | 塔の外形と道のふち |")
    A("")
    A("### 木の展示の飛ぶ輪（r）と道（輪は道の上を通る）")
    A("")
    A("| 鳥 | 飛ぶ輪 r | 輪に入る道 | 輪のふちから道の中心線まで（負＝輪の中） | その区間の道の高さ | 木の頂（台＋3.7 m） |")
    A("|---|---|---|---|---|---|")
    for e in L["exhibits"]:
        if T.is_tree(e):
            for p in PATHS:
                pts = path_xyz(p)
                best = min(((seg_point(e["at"], (a[0], a[2]), (b[0], b[2])), a, b) for a, b in zip(pts, pts[1:])), key=lambda v: v[0])
                if best[0] < e["r"]:
                    ys = sorted([best[1][1], best[2][1]])
                    A(f"| {e['bird']} | {e['r']:g} | {p['name']} | {best[0] - e['r']:.2f} | {ys[0]:.2f}〜{ys[1]:.2f} | {e['y'] + TREE_H:+.1f} |")
    tr = [e for e in L["exhibits"] if T.is_tree(e)]
    A("")
    A("木の飛ぶ輪どうしのすき間：" + "、".join(f"{a['bird']}×{b['bird']} {dist(a['at'], b['at']) - a['r'] - b['r']:.2f}"
                                    for i, a in enumerate(tr) for b in tr[i + 1:] if dist(a["at"], b["at"]) < 30) + "。")
    A("")

    # ---------- c ----------
    A("## c. 温室")
    A("")
    A("- 壁は垂直（床から wall の高さまで半径いっぱい）。屋根は、壁の上から中央の top まで、だ円の弧と見なした（JSON は wall と top だけ）。")
    A("- wall と top は床からの高さと読んだ（温室 A の屋根の中央は +13、温室 B は +12）。top が低地からの高さなら、温室 A の屋根は 3 m 低くなる。")
    A("- 「屋根の高さ」は、鳥のいちばん遠い所（中心からの距離＋r）と木の真上での、床からの屋根の高さ。")
    A("")
    A("| 温室 | 鳥 | 中心から | r | いちばん遠い所 | 半径 R | 壁までのすき間 | いちばん遠い所の屋根（床から） | 木の頂（床から） | 木の真上の屋根（床から） |")
    A("|---|---|---|---|---|---|---|---|---|---|")
    for key in GHS:
        s = STRUCT[key]
        cx, cz, R = s["circle"]
        for e in L["exhibits"]:
            dd = dist(e["at"], (cx, cz))
            if dd < R and e["key"] != "lake":
                reach = dd + e["r"]
                top = (e["y"] - s["floor"]) + TREE_H if T.is_tree(e) else None
                A(f"| {s['name']} | {e['bird']} | {dd:.2f} | {e['r']:g} | {reach:.2f} | {R} | {R - reach:.2f} | {gh_top(s, min(reach, R)) - s['floor']:.2f} | "
                  f"{'' if top is None else f'{top:.1f}'} | {gh_top(s, dd) - s['floor']:.2f} |")
    A("")
    db = STRUCT["ghB"]
    cx, cz, R = db["circle"]
    A("### 温室 B：樹冠の回廊・降りる斜路・床の道と、樹冠・塚・壁")
    A("")
    A("| 物 | 相手 | すき間 |")
    A("|---|---|---|")
    for pk in ("canopy", "spiral", "ghB-floor"):
        for ek in ("fruit-oniohashi", "fruit-rurikongo"):
            A(f"| {PATH[pk]['name']}のふち | {EXH[ek]['bird']}の樹冠 1.8 | {gap(path_shape(PATH[pk]), fps[ek]):.2f} |")
    for m in db["mounds"]:
        ms = shape("塚", [m["at"]], m["r"])
        for pk in ("spiral", "ghB-floor"):
            A(f"| {PATH[pk]['name']}のふち | 岩の塚 ({m['at'][0]:g},{m['at'][1]:g}) 半径 {m['r']} | {gap(path_shape(PATH[pk]), ms):.2f} |")
    pool = db["plunge_pool"]
    A(f"| 温室 B の床の道のふち | 滝つぼ ({pool['at'][0]},{pool['at'][1]}) 半径 {pool['r']} | {gap(path_shape(PATH['ghB-floor']), shape('p', [pool['at']], pool['r'])):.2f} |")
    A(f"| 滝 ({db['waterfall'][0]},{db['waterfall'][1]}) | 岩壁の線（半径 {T.SHELF_R:g}） | {T.SHELF_R - dist(db['waterfall'], (cx, cz)):+.2f}（正＝岩壁より中心側） |")
    A(f"| 滝 | 滝つぼの中心 | {dist(db['waterfall'], pool['at']):.2f} |")
    A("")
    A("| 道の点 (x,z) | 床の y | 中心から外のふちまで | 壁（半径 15）まで | 下の地面（温室の床・岩の棚） | 床から下の地面まで | 頭の上（壁 5 m まで） |")
    A("|---|---|---|---|---|---|---|")
    for nm, pk in (("樹冠の回廊", "canopy"), ("降りる斜路", "spiral")):
        for q in path_xyz(PATH[pk]):
            ro = math.hypot(q[0] - cx, q[2] - cz) + PATH[pk]["width"] / 2
            g = T.height(q[0], q[2])
            A(f"| {nm} ({q[0]:g},{q[2]:g}) | {q[1]:.2f} | {ro:.2f} | {R - ro:.2f} | {g:.2f} | {q[1] - g:.2f} | {db['floor'] + db['wall'] - q[1]:.2f} |")
    A("")
    over = [(q, T.SHELF_R - math.hypot(q[0] - cx, q[2] - cz)) for q in path_xyz(PATH["canopy"])]
    A("樹冠の回廊の点が岩壁の線（半径 10）から中心側へ出る量：" + "、".join(f"({q[0]:g},{q[2]:g}) {v:+.2f}" for q, v in over) + "（正＝張り出し。回廊の幅の半分 1.0 を足すと床の先）。")
    A("")
    for key in GHS:
        s = STRUCT[key]
        rim = [T.height_base(s["circle"][0] + (s["circle"][2] + 0.3) * math.sin(math.radians(b)), s["circle"][1] - (s["circle"][2] + 0.3) * math.cos(math.radians(b)))
               for b in range(0, 360, 2)]
        A(f"{s['name']}の壁のすぐ外（＋0.3 m）の、そろえる前の地面：{min(rim):.2f}〜{max(rim):.2f}（床は {fmt_y(s['floor'])}）。")
    da = STRUCT["ghA"]
    ring = [(da["circle"][0] + da["circle"][2] * math.sin(math.radians(b)), da["circle"][1] - da["circle"][2] * math.cos(math.radians(b))) for b in range(0, 360, 2)]
    north = [q for q in T.SCARP_TOP if q[1] <= 8]
    east = [q for q in T.SCARP_TOP if q[0] >= 42.4]
    A(f"温室 A の壁から崖の肩（上の線）まで：北の崖へ {min(T.polyline_dist(x, z, north) for x, z in ring):.2f} m（設計書は 4 m）、"
      f"東の縁（x＝{east[0][0]:g} の線）へ {min(T.polyline_dist(x, z, east) for x, z in ring):.2f} m。")
    A("")

    # ---------- d ----------
    A("## d. 見通し（地形と建物でさえぎられるか）")
    A("")
    A("- 目から的へ線を引き、0.1 m ごとに地面（合成の 1〜4）と比べた。建物（センターの屋根・小屋・回廊・前室・温室の曇りガラス）と葦の塀もさえぎる。")
    A("- 葦の塀の頂は、その場所の地面＋塀の高さとした。建物の中の目は、窓の開き（下端〜上端、窓の幅）を通るかも見た。")
    A("- 草・灌木・葦原・人・手すりは入れていない（手すりと窓は下の表）。森（8 m）は「森なしで見えたとき」だけ足して調べた。")
    A("- 「地面とのすき間」は、線と地面がいちばん近づく所。「見下ろす角」は水平から下向きが正。")
    A("")
    A("| 目 | 的 | 水平の距離 | 見下ろす角 | 結果 | さえぎる物（場所 x,z・高さ） | 地面とのすき間（場所） | 設計の意図 |")
    A("|---|---|---|---|---|---|---|---|")
    sights = {}

    def row(eye_nm, eye, tgt_nm, tgt, inside=None, forest=False, key=None, want="見せる"):
        r = sight(eye, tgt, inside, False)
        by = r["by"]
        if r["ok"] and forest:
            r2 = sight(eye, tgt, inside, True)
            if not r2["ok"]:
                r = r2
                by = r["by"] + "。地形と建物だけでは見える"
        res = "見える" if r["ok"] else "見えない"
        bad = (want == "見せる" and not r["ok"]) or (want == "隠す" and r["ok"])
        res = f"**{res}（意図と逆）**" if bad else res
        at = "" if r["ok"] else f"（{r['at'][0]:.1f},{r['at'][2]:.1f}・y {r['at'][1]:.2f}）"
        cl = f"{r['clear']:.2f}（{r['clear_at'][0]:.1f},{r['clear_at'][1]:.1f}）" if r["clear_at"] else ""
        A(f"| {eye_nm} ({eye[0]:g},{eye[1]:g},{eye[2]:g}) | {tgt_nm} ({tgt[0]:g},{tgt[1]:g},{tgt[2]:g}) | {r['dist']:.1f} | {r['angle']:.1f}° | {res} | {by}{at} | {cl} | {want} |")
        r["bad"] = bad
        sights[key or (eye_nm, tgt_nm)] = r
        return r

    def ex_t(key, y=None):
        e = EXH[key]
        return (e["at"][0], T.HOLLOW_WATER if y is None else y, e["at"][1])

    def veye(k):
        v = VIEWS[k]
        return (v["at"][0], v["eye"], v["at"][1])

    hm = EXH["wade-hamashigi"]
    tanch = EXH["wade-tancho"]
    t_tancho = (tanch["at"][0], T.MARSH["water"], tanch["at"][1])
    post = (POST[0], POST_TOP, POST[1])
    ice_c = (ICE[1][0], ICE_TOP, ICE[1][1])
    w_eye = veye("v-window")
    for key in ("pond-karugamo", "wade-kosagi", "wade-daisagi"):
        row("センターの窓", w_eye, EXH[key]["bird"] + "（水面）", ex_t(key), inside="center")
    row("センターの窓", w_eye, "ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"]), inside="center", want="隠す", key="window-hama")
    row("センターの窓", w_eye, "杭の頂", post, inside="center", key="window-post")
    row("センターの窓", w_eye, "展望塔の床", (-20, STRUCT["tower"]["deck"], -33), inside="center")
    h_eye = veye("v-hide")
    row("観察小屋", h_eye, "ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"]), inside="hide")
    row("観察小屋", h_eye, "ハマシギの州の奥のふち", (hm["at"][0], hm["y"], hm["at"][1] - hm["r"]), inside="hide")
    row("観察小屋", h_eye, "ダイサギ（水面）", ex_t("wade-daisagi"), inside="hide", want="どちらでも")
    t_eye = veye("v-tower")
    row("展望塔", t_eye, "杭の頂", post)
    row("展望塔", t_eye, "枯れ木の頂", (DEAD_TREE[0], DEAD_TREE_TOP, DEAD_TREE[1]))
    row("展望塔", t_eye, "氷（西）", (ICE[0][0], ICE_TOP, ICE[0][1]))
    row("展望塔", t_eye, "タンチョウ（水面）", t_tancho)
    row("展望塔", t_eye, "ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"]))
    row("展望塔", t_eye, "ダイサギ（水面）", ex_t("wade-daisagi"))
    bwp = path_xyz(PATH["boardwalk"])
    for zq in (-6, -10, -13.5):
        yq = np.interp(-zq, [-q[2] for q in bwp if abs(q[0] - bwp[-1][0]) < 0.01], [q[1] for q in bwp if abs(q[0] - bwp[-1][0]) < 0.01])
        row("干潟の木道", (bwp[-1][0], round(float(yq) + EYE, 2), zq), "ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"]), want="隠す", key=f"bw{zq}")
    row("干潟の木道", (bwp[-1][0], 0.3 + EYE, -8), "コサギ（水面）", ex_t("wade-kosagi"))
    vr = veye("v-river")
    row("カワセミの岸", vr, "ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"]), want="隠す")
    vy = path_y_near(-35, 0)[1]
    row("谷の小道", (-35, round(vy + EYE, 2), 0), "ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"]), want="隠す")
    row("谷の小道", (-35, round(vy + EYE, 2), 0), "湖（z -45）", (-35, T.LAKE_Y, -45), want="どちらでも")
    s_eye = (L["spawn"]["at"][0], L["spawn"]["y"] + EYE, L["spawn"]["at"][1])
    for nm, tg in (("カルガモ（水面）", ex_t("pond-karugamo")), ("ダイサギ（水面）", ex_t("wade-daisagi")),
                   ("ハマシギの州", ex_t("wade-hamashigi", hm["y"])), ("湖（正面 z -42）", (0, T.LAKE_Y, -42)), ("湖（正面の沖 z -100）", (0, T.LAKE_Y, -100)),
                   ("杭の頂", post), ("湖（北西の沖）", (-40, T.LAKE_Y, -80)), ("湖（北東の沖）", (38, T.LAKE_Y, -80)), ("タンチョウ（水面）", t_tancho),
                   ("展望塔の床", (-20, STRUCT["tower"]["deck"], -33))):
        row("入口", s_eye, nm, tg, forest=True, want="隠す")
    l_eye = veye("v-landing")
    row("見返りの段", l_eye, "タンチョウ（水面）", t_tancho)
    row("見返りの段", l_eye, "湖（z -45）", (l_eye[0], T.LAKE_Y, -45))
    gap_eye = (26, round(T.height(26, -28.5) + EYE, 2), -28.5)
    row("湖畔の道の葦の切れ目", gap_eye, "タンチョウ（水面）", t_tancho)
    p_eye = veye("v-plaza")
    row("広場", p_eye, "氷（中央）", ice_c, key="plaza-ice")
    row("広場", p_eye, "氷（東）", (ICE[2][0], ICE_TOP, ICE[2][1]))
    row("広場", p_eye, "ペンギンの入り江（散歩の出発点）", (EXH["pool"]["at"][0], 0.3, EXH["pool"]["at"][1]))
    o_eye = veye("v-overlook")
    for i, nm in enumerate(("西", "中央", "東")):
        row("湖畔の張り出し", o_eye, f"氷（{nm}）", (ICE[i][0], ICE_TOP, ICE[i][1]))
    row("湖畔の張り出し", o_eye, "杭の頂", post)
    A("")
    A("### 手すり・窓のふちと線の高さ")
    A("")
    A("| 目 | 的 | ふちの場所 | ふちでの線の高さ | ふちの頂 | 差（正＝上を通る） |")
    A("|---|---|---|---|---|---|")

    def rail_row(nm, eye, tnm, tgt, edge_d, top, what):
        Hh = math.hypot(tgt[0] - eye[0], tgt[2] - eye[2])
        y = eye[1] + (tgt[1] - eye[1]) * edge_d / Hh
        A(f"| {nm} | {tnm} | {what} | {y:.2f} | {top:.2f} | {y - top:+.2f} |")
        return y - top

    for tnm, tg in (("杭の頂", post), ("氷（西）", (ICE[0][0], ICE_TOP, ICE[0][1])), ("タンチョウ", t_tancho), ("ハマシギの州の中心", ex_t("wade-hamashigi", hm["y"])),
                    ("ダイサギ", ex_t("wade-daisagi"))):
        dx, dz = tg[0] - t_eye[0], tg[2] - t_eye[2]
        k = (TOWER_CORE / 2) / max(abs(dx), abs(dz))
        ed = math.hypot(dx * k, dz * k)
        rail_row("展望塔（床の中心に立つ）", t_eye, tnm, tg, ed, tw["deck"] + TOWER_RAIL, f"床の縁の手すり 1.2（{ed:.1f} m 先）")
    for nm, key, eye, tg in (("広場", "plaza", p_eye, ice_c), ("湖畔の張り出し", "overlook", o_eye, ice_c), ("見返りの段", "landing", l_eye, t_tancho)):
        s = STRUCT[key]
        k = (s["rect"][2] - eye[2]) / (tg[2] - eye[2])
        kx = (s["rect"][0] - eye[0]) / (tg[0] - eye[0]) if tg[0] < eye[0] else 9
        k = min(k, kx)
        rail_row(nm, eye, "氷（中央）" if key != "landing" else "タンチョウ", tg, math.hypot((tg[0] - eye[0]) * k, (tg[2] - eye[2]) * k), s["deck"] + s["rail"],
                 f"{'北' if k < kx else '西'}の縁の手すり {s['rail']}")
    hw_ = hd["window"]
    back = abs(h_eye[2] - hd["rect"][2])
    for eh, nm in ((h_eye[1], f"目 {h_eye[1]}（JSON）"), (1.6, "立つ 1.6"), (1.2, "座る 1.2")):
        up_lim = "水平より上も見える" if eh < hw_["head"] else "窓の上端より目が高い（水平は見えない）"
        near = back * (eh - T.SHEET_Y) / (eh - hw_["sill"]) if eh > hw_["sill"] else 0
        A(f"| 観察小屋（壁から {back:.1f} m、{nm}） | 干潟 | 窓 {hw_['sill']}〜{hw_['head']} | — | — | {up_lim}。泥が見えるのは壁から {near - back:.1f} m 先から |")
    A("")
    rbs = STRUCT["reed-boardwalk"]
    A("### 木道の西の葦の塀（高さ 1.5）と、木道の上の目")
    A("")
    A("| 塀の足もと | 塀の頂 | 木道の上の目（床 +0.3＋1.6） | 差 |")
    A("|---|---|---|---|")
    gmud = T.height(rbs["lines"][0][0][0], -8)
    A(f"| 泥（{gmud:+.2f}）から立てる | {gmud + rbs['height']:+.2f} | +1.90 | 目が {1.9 - gmud - rbs['height']:.2f} m 上 |")
    A(f"| 木道の床（+0.3）から立てる | {0.3 + rbs['height']:+.2f} | +1.90 | 目が {1.9 - 0.3 - rbs['height']:.2f} m 上 |")
    A("")

    # ---------- e ----------
    A("## e. 見る向きと朝日")
    A("")
    sa = math.radians(SUN_AZ)
    sun = (math.sin(sa), -math.cos(sa))
    A(f"- 太陽の方位 {SUN_AZ}°（北から時計回り）＝ (x, z) で ({sun[0]:.2f}, {sun[1]:.2f}) の向きに太陽がある。高さ {SUN_EL}°。")
    A("- 「日を背にした向きとの角」は 0° が理想（真後ろから日が当たる）。「太陽との角」が 60° より小さい向きに印。")
    A("")
    A("| 見る場所 | 向き (x,z) | 向きの方位 | 日を背にした向きとの角 | 太陽との角 | 印 |")
    A("|---|---|---|---|---|---|")
    sun_flags = []
    for v in L["views"]:
        dx, dz = v["dir"]
        n = math.hypot(dx, dz)
        to_sun = math.degrees(math.acos(T.clamp((dx * sun[0] + dz * sun[1]) / n, -1, 1)))
        az = (math.degrees(math.atan2(dx, -dz)) + 360) % 360
        mark = ""
        if to_sun < 60:
            ind = any(dist(v["at"], STRUCT[k]["circle"][:2]) < STRUCT[k]["circle"][2] for k in GHS)
            mark = "**太陽の側を見る**" + ("（温室の中＝曇りガラスの光）" if ind else "")
            sun_flags.append((VIEW_NAME[v["key"]], to_sun, ind))
        elif to_sun < 90:
            mark = "横から日（60〜90°）"
        A(f"| {VIEW_NAME[v['key']]} | ({dx:g},{dz:g}) | {az:.0f}° | {180 - to_sun:.0f}° | {to_sun:.0f}° | {mark} |")
    A("")
    A("### 見る場所の目の高さと足もと")
    A("")
    A("| 見る場所 | (x,z) | JSON の目 | 足もと（道・床） | 目 − 足もと | 印 |")
    A("|---|---|---|---|---|---|")
    eye_flags = []
    for v in L["views"]:
        if v["key"] in VIEW_FLOOR:
            sk, fk, fnm = VIEW_FLOOR[v["key"]]
            fy = STRUCT[sk][fk]
            if "rect" in STRUCT[sk] and not in_rect(v["at"][0], v["at"][1], STRUCT[sk]["rect"]):
                fnm += f"（**床の外**：床から {T.rect_dist(v['at'][0], v['at'][1], STRUCT[sk]['rect']):.1f} m）"
        else:
            dd, fy, fnm = path_y_near(*v["at"])
            fnm += f"（中心線から {dd:.1f} m）"
        df = v["eye"] - fy
        ok = abs(df - 1.6) < 0.06 or abs(df - 1.2) < 0.06
        if not ok:
            eye_flags.append((VIEW_NAME[v["key"]], v["eye"], fy, df))
        A(f"| {VIEW_NAME[v['key']]} | ({v['at'][0]:g},{v['at'][1]:g}) | {v['eye']:.2f} | {fy:.2f} {fnm} | {df:.2f} | {'' if ok else '**1.6（立つ）でも 1.2（座る）でもない**'} |")
    A("")

    # ---------- f ----------
    A("## f. 回りの長さと歩く時間")
    A("")
    ctr = STRUCT["center"]["doors"]
    c_w = dist(ctr["south"], ctr["west"])
    c_e = dist(ctr["south"], ctr["east"])
    sh_end, rk_end, rt0 = path_xyz(PATH["shore"])[-1], path_xyz(PATH["rocks"])[-1], path_xyz(PATH["return"])[0]
    rt1, co0 = path_xyz(PATH["return"])[-1], path_xyz(PATH["corridor"])[0]
    pl_o = math.dist((sh_end[0], sh_end[2]), (rt0[0], rt0[2]))
    pl_i = math.dist((rk_end[0], rk_end[2]), (rt0[0], rt0[2]))
    fc = math.dist((rt1[0], rt1[2]), (co0[0], co0[2]))
    outer = sum(path_len[k] for k in OUTER)
    inner = sum(path_len[k] for k in INNER)
    side = 2 * path_len["river-spur"] + 2 * path_len["tower-ramp"]
    rows = [
        ("入る（森の小道：入口 → センターの南の扉）", path_len["arrive"]),
        ("外回り（センターの西の扉 → 里山 → 谷 → カワセミの枝道の往復 → 葦の陰 → 木道 → 丘 → 塔の上り下り → 土手 → 広場）", outer),
        ("　うち枝道の往復と塔の上り下り", side),
        ("　枝道と塔に寄らない外回り", outer - side),
        ("内回り（東の前庭 → 回廊 → 温室 A → 前室 → 樹冠 → 斜路 → 温室 B の床 → 堤 → 岩場 → 広場）", inner),
        ("帰る（広場 → 見返りの段 → 東の前庭）", path_len["return"]),
        ("つなぎ：センターの中（南の扉 → 西の扉、直線）", c_w),
        ("つなぎ：センターの中（南の扉 → 東の扉、直線）＋前庭", c_e + dist(ctr["east"], (co0[0], co0[2]))),
        ("つなぎ：広場の上（湖畔の道の終わり → 帰り道の始まり）", pl_o),
        ("つなぎ：広場の上（岩場の道の終わり → 帰り道の始まり）", pl_i),
        ("つなぎ：前庭（帰り道の終わり → 回廊の始まり）", fc),
        ("入る ＋ 外回り ＋ 帰る（つなぎ込み）", path_len["arrive"] + c_w + outer + pl_o + path_len["return"]),
        ("入る ＋ 内回り ＋ 帰る（つなぎ込み）", path_len["arrive"] + c_e + inner + pl_i + path_len["return"]),
        ("入る ＋ 外回り ＋ 帰る ＋ 内回り ＋ 帰る（全部）", path_len["arrive"] + c_w + outer + pl_o + path_len["return"] + fc + inner + pl_i + path_len["return"]),
    ]
    A("| 回り | 長さ | 1.3 m/s | 4 m/s |")
    A("|---|---|---|---|")
    for nm, ln in rows:
        A(f"| {nm} | {ln:.1f} | {tm(ln / 1.3)} | {tm(ln / 4)} |")
    A("")
    A("道ごとの長さ（中心線、水平）：" + "、".join(f"{p['name']} {path_len[p['key']]:.1f}" for p in PATHS) + "。")
    A("")
    A(f"structure-v2 §3 の数字：外回り 約 224 m、内回り 約 169 m、帰り道 約 58 m。計算は {outer:.1f}・{inner:.1f}・{path_len['return']:.1f}。")
    A("")

    # ---------- h（先に計算。g で使う） ----------
    H = []
    shaded = []
    for e in L["exhibits"]:
        if e["key"] == "lake":
            continue
        ins = [STRUCT[k]["name"] for k in GHS if dist(e["at"], STRUCT[k]["circle"][:2]) < STRUCT[k]["circle"][2]]
        if ins:
            H.append(f"| {e['bird']} | ({e['at'][0]:g},{e['at'][1]:g}) | — | — | — | — | — | 対象外（{ins[0]}の中。曇りガラスの光） |")
            continue
        y0, (ratio, nm, t, y) = sun_check(e)
        res = "日なた" if ratio <= SUN_RULE else "**日かげ（決まりを超える）**"
        if ratio > SUN_RULE:
            shaded.append((e, nm, t, y, y0, ratio))
        H.append(f"| {e['bird']} | ({e['at'][0]:g},{e['at'][1]:g}) | {y0:+.2f} | {nm} | {t:.1f} | {y - y0:.2f} | {ratio:.2f} | {res} |")
    for nm, at in (("杭（ミサゴ）", POST), ("氷（中央）", ICE[1]), ("枯れ木", DEAD_TREE)):
        y0, (ratio, bn, t, y) = sun_check({"at": at})
        H.append(f"| {nm} | ({at[0]:g},{at[1]:g}) | {y0:+.2f}（湖底） | {bn} | {t:.1f} | {y - y0:.2f} | {ratio:.2f} | {'日なた' if ratio <= SUN_RULE else '**日かげ**'} |")

    # ---------- g ----------
    A("## g. JSON の中の食い違い、structure-v2.md との食い違い")
    A("")
    A("| # | 何が | 数字 | どちらも正しいなら要るもの |")
    A("|---|---|---|---|")
    g = []
    trp = path_xyz(PATH["tower-ramp"])
    r = tw["rect"]

    def side_of(a, b):
        mx, mz = (a[0] + b[0]) / 2, (a[2] + b[2]) / 2
        cxm, czm = (r[0] + r[1]) / 2, (r[2] + r[3]) / 2
        return ("東" if mx > cxm else "西") if abs(mx - cxm) > abs(mz - czm) else ("南" if mz > czm else "北")

    order = "→".join(side_of(a, b) for a, b in zip(trp, trp[1:]))
    start_c = ("北" if trp[0][2] < (r[2] + r[3]) / 2 else "南") + ("東" if trp[0][0] > (r[0] + r[1]) / 2 else "西")
    faces = [side_of(a, b) for a, b in zip(trp, trp[1:])]
    start_c = ("北" if trp[0][2] < (r[2] + r[3]) / 2 else "南") + ("東" if trp[0][0] > (r[0] + r[1]) / 2 else "西")
    if start_c != "南東" or "北" not in faces or faces.index("北") != 2:
        g.append(("展望塔の斜路の回る向き", f"上り口 {start_c}、面の順 {'→'.join(faces)}", "南東の角から南→西→北→東（湖側は 3 つ目）"))
    bw_end = path_xyz(PATH["boardwalk"])[-1]
    if abs(T.height_base(bw_end[0], bw_end[2]) - bw_end[1]) > 0.05:
        g.append(("木道の北の端が地面と合わない", f"端 +{bw_end[1]}、地面 {T.height_base(bw_end[0], bw_end[2]):+.2f}", "合成の順か端の高さを直す"))
    for nm, ey, fy, df in eye_flags:
        g.append((f"view の目の高さ：{nm}", f"目 {ey:.2f}、足もと {fy:.2f}、差 {df:.2f}（立つ 1.6 なら目は {fy + 1.6:.2f}、座る 1.2 なら {fy + 1.2:.2f}）", "view の eye を直すか、姿勢を書く"))
    vp = VIEWS["v-plaza"]
    if not in_rect(vp["at"][0], vp["at"][1], STRUCT["plaza"]["rect"]):
        g.append(("広場の view が広場の外", f"({vp['at'][0]},{vp['at'][1]}) は広場の長方形の外", "場所を直す"))
    for q1, n1, n2, q2 in steps:
        g.append((f"道のつなぎ目に段差：{n1} と {n2}", f"({q1[0]:g},{q1[2]:g}) で {q1[1]:.2f} と {q2[1]:.2f}（差 {abs(q1[1] - q2[1]):.2f}）", f"すりつけの斜路（1:12 なら {abs(q1[1] - q2[1]) * 12:.1f} m）"))
    for nm, a, b, n_ in steep:
        g.append((f"勾配が決まりより急：{nm}", f"({a[0]:g},{a[2]:g})→({b[0]:g},{b[2]:g}) が 1:{n_:.1f}", "点を動かして 1:10（斜路は 1:12）より緩くする"))
    for sn, ln, pn, g_ in scr_hits:
        if g_ < 0:
            g.append((f"葦の塀が道に入る：{sn} と {pn}", f"塀の線 ({ln[0][0]:g},{ln[0][1]:g})→({ln[-1][0]:g},{ln[-1][1]:g}) が道のふちの内側へ {-g_:.2f} m", "塀の端を道のふちの外へ引く"))
    if shaded:
        g.append(("日当たりの決まり（距離×0.32）を超える鳥がいる", "、".join(f"{e['bird']}（{nm}、{t:.0f} m 先、比 {ratio:.2f}）" for e, nm, t, y, y0, ratio in shaded) + "。くわしくは h",
                  "h を見る"))
    cw = STRUCT["causeway"]
    bench = next(it for it in STRUCT["benches"]["items"] if it["for"] == "ハシビロコウ")
    if T.SWAMPS[1]['polygon'][0][0] - (cw['line'][0][0] + cw['width'] / 2 + cw['widen']['east_by']) < 0.3:
     g.append(("ハシビロコウのベンチと堤", f"ベンチ ({bench['at'][0]},{bench['at'][1]}) は堤の中心線 x＝{cw['line'][0][0]} の東 {bench['at'][0] - cw['line'][0][0]:.1f} m（広げた所 x {cw['line'][0][0] + cw['width'] / 2:.1f}〜{cw['line'][0][0] + cw['width'] / 2 + cw['widen']['east_by']:.1f} の中）。"
              f"塩の湖の多角形の西の辺は x＝{T.SWAMPS[1]['polygon'][0][0]}（広げた所の東のふちから {T.SWAMPS[1]['polygon'][0][0] - (cw['line'][0][0] + cw['width'] / 2 + cw['widen']['east_by']):+.1f} m）", "重なるなら沼の辺を東へ"))
    for i, (a_, b_, c_) in enumerate(g, 1):
        A(f"| {i} | {a_} | {b_} | {c_} |")
    if not g:
        A("| — | 食い違いなし | — | — |")
    A("")

    # ---------- h ----------
    A("## h. 鳥に日が当たるか（sun.note の決まり）")
    A("")
    A(f"- 決まり：各鳥から方位 {SUN_AZ}° の線上に、距離×{SUN_RULE} より高い物を置かない（高さ {SUN_EL}° の日。tan {SUN_EL}°＝{math.tan(math.radians(SUN_EL)):.3f}）。")
    A("- 鳥の足もと（展示の中心の地面）から方位 125° へ 110 m まで、0.25 m ごとに調べた。物の高さは足もとからの高さ。")
    A(f"- 入れた物：地面（合成の 1〜4）、センターの屋根、観察小屋、回廊、前室、温室は日を通す（ガラス）、葦の塀、展望塔（骨組み）、森の木（{FOREST_H:.0f} m。z ≥ {T.FOREST_FROM_Z:g} の段丘の側と西の丘。森の小道の両わき 1 m は除く）。")
    A("- 「比」＝高さ÷距離のいちばん大きい物。0.32 を超えると日かげ。里山の道の南の茂み（1.5 m まで）とハンノキ・パピルスは入れていない。")
    A("")
    A("| 鳥 | (x,z) | 足もと | いちばん高く見える物 | 距離 | 足もとからの高さ | 比 | 結果 |")
    A("|---|---|---|---|---|---|---|---|")
    out.extend(H)
    A("")
    if shaded:
        A("### 日かげになる鳥：どこまで下げれば（離せば）よいか")
        A("")
        A("| 鳥 | さえぎる物 | 今の距離・高さ | その距離で許される高さ | その高さのままなら要る距離 |")
        A("|---|---|---|---|---|")
        for e, nm, t, y, y0, ratio in shaded:
            A(f"| {e['bird']} | {nm} | {t:.1f} m・{y - y0:.2f} m | {t * SUN_RULE:.2f} m | {(y - y0) / SUN_RULE:.1f} m |")
        A("")
        z_need = max(e["at"][1] + (FOREST_H + T.hill_level(T.FOREST_FROM_Z) - T.height(*e["at"])) / SUN_RULE * (-math.cos(sa)) for e, nm, *_ in shaded if "森" in nm) if any("森" in s[1] for s in shaded) else None
        if z_need:
            A(f"森の木（8 m）が原因の鳥は、森の北の縁を z＝{z_need:.1f} より南へ下げれば日が当たる（今は z＝{T.FOREST_FROM_Z:g}）。または縁の木を低くする。")
            A("")

    # ---------- i ----------
    A("## i. 道の面と、そろえる前の地面（合成の 1〜3）の差が 0.5 m を超える所")
    A("")
    A("- 道の面は合成の 4 で地面を上書きする。差が 0.5 m を超える所は、石積み（擁壁）か手すりが要る。杭・柱の上の床と橋は、もともと浮いているので手すりの確認だけ。")
    A("")
    A("| 道 | 区間 | 作り | 盛り（場所） | 切り（場所） | 要るもの |")
    A("|---|---|---|---|---|---|")
    for p, a, b, kind, fm, fa, cm, ca in flags:
        fa_t = f"{fm:.2f}（{fa[0]:.1f},{fa[1]:.1f}）" if fm > 0.5 else "—"
        ca_t = f"{cm:.2f}（{ca[0]:.1f},{ca[1]:.1f}）" if cm > 0.5 else "—"
        rail = STRUCT.get(p["key"], {}).get("rail")
        if kind == "地面" or kind == "堤":
            need = ("盛り土の石積み＋手すり" if fm > 0.5 else "") + ("／" if fm > 0.5 and cm > 0.5 else "") + ("切り土の石積み" if cm > 0.5 else "")
        elif cm > 0.5:
            need = "**岩の塚の裾（すりつけ 1.5 m）が道にかかる**" if p["key"] == "ghB-floor" else "**床が地面より低い（地形か床の高さを直す）**"
        else:
            need = f"手すり（JSON に {rail} m あり）" if rail else ("手すり（橋。JSON に高さの指定なし）" if kind == "橋" else "手すり（JSON に指定なし）")
        A(f"| {p['name']} | ({a[0]:g},{a[2]:g})→({b[0]:g},{b[2]:g}) | {kind} | {fa_t} | {ca_t} | {need} |")
    A("")
    A("### 床（長方形の台）と、そろえる前の地面")
    A("")
    A("| 床 | 床の高さ | 下の地面（低い所〜高い所） | 盛り | 切り | 手すり（JSON） |")
    A("|---|---|---|---|---|---|")
    for s in L["structures"]:
        if "rect" in s and ("deck" in s or "floor" in s or "base" in s):
            rr = s["rect"]
            fy = s.get("deck", s.get("floor"))
            if s["key"] == "tower":
                fy = s["base"]
            gs_ = [T.height_base(rr[0] + (rr[1] - rr[0]) * i / 12, rr[2] + (rr[3] - rr[2]) * j / 12) for i in range(13) for j in range(13)]
            A(f"| {s['name']}{'（足もと base）' if s['key'] == 'tower' else ''} | {fy:+.2f} | {min(gs_):.2f}〜{max(gs_):.2f} | {max(0, fy - min(gs_)):.2f} | {max(0, max(gs_) - fy):.2f} | {s.get('rail', '—')} |")
    A("")
    with open(OUT_CHECK, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out) + "\n")
    print("  →", OUT_CHECK, len(out), "行")


if __name__ == "__main__":
    todo = [a for a in sys.argv[1:] if not a.lower().endswith(".json")] or ["check", "section", "plan"]
    if "check" in todo:
        write_check()
    if "section" in todo:
        draw_sections()
    if "plan" in todo:
        draw_plan()
