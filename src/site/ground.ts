/**
 * The ground of layout v3 (design/layout-v3.json, design/structure-v2.md): an exact port of scripts/terrain.py
 * (same expressions in the same order; scripts/check-ground.ts compares the two over a grid).
 * Coordinates in metres: x east, z south (north is -z), y up (lowland = 0).
 * The decisions a-o that the JSON leaves open are listed in the header of terrain.py; the letters below point there.
 * Change the two files together, then: python scripts/dump-terrain.py && npx --no-install tsx scripts/check-ground.ts
 * (and npx --no-install tsx scripts/bake-ground.ts: the world reads the baked grid, not these functions, for its mesh).
 */
import layoutJson from '../../design/layout-v3.json'

type P2 = number[]
interface Exhibit {
  key: string
  at: [number, number]
  y: number
  yaw: number
  r: number
  box?: [number, number, number, number]
}
interface Struct {
  key: string
  rect?: [number, number, number, number]
  floor?: number
  deck?: number
  circle?: [number, number, number]
  line?: P2[]
  cliff?: P2[]
  plunge_pool?: { at: [number, number]; r: number }
  mounds?: { at: [number, number]; r: number; y: number }[]
}
interface PolyWater {
  polygon: P2[]
  water: number
}
interface Layout {
  levels: Record<string, number>
  terrain: {
    terrace: { y: number }
    scarp_top: P2[]
    scarp_foot: P2[]
    hill: { from_z: number; to_z: number; y_from: number; y_to: number }
    west_hill: { x_le: number; y: number }
    valley: { east_rim: P2[]; floor_east_edge_x: number; terraces: { y: number; z: [number, number] }[]; stream: P2[] }
    wetland_hollow: { polygon: P2[]; water: number; bars: { at?: [number, number]; r?: number }[] }
    channels: { key: string; width: number; depth: number; points: P2[] }[]
    embankment: { crest: P2[]; y: number; width: number }
    knoll: { at: [number, number]; top_r: number; top_y: number }
    shoreline: { points: P2[] }
    tancho_marsh: PolyWater
    africa: { papyrus_swamp: PolyWater; salt_lagoon: PolyWater }
  }
  water: { key: string; surface?: number | string }[]
  structures: Struct[]
  paths: { key: string; width: number; points: number[][] }[]
  exhibits: Exhibit[]
}
export const LAYOUT = layoutJson as unknown as Layout

const T = LAYOUT.terrain
const LV = LAYOUT.levels
const STRUCT: Record<string, Struct> = Object.fromEntries(LAYOUT.structures.map((s) => [s.key, s]))
const EXHIBITS = LAYOUT.exhibits
const WATER = Object.fromEntries(LAYOUT.water.map((w) => [w.key, w]))

const FAR = 300.0
const HILL_OUTER_Z = 58.0
const HILL_OUTER_Y = 9.0 // b
const WALL_W = 0.5 // c
const VALLEY_SIDE = 2.0
const RIM_Z0 = 8.0 // d
const CLIFF_OFF = 1.5
const CLIFF_W = 0.5
const CLIFF_WIDEN = 1.5 // q
const EAST_RISE_Z = 33.0, EAST_RISE_SLOPE = 3.0 // r
const CLIFF_H = 3.0 // e
const WEST_FOOT_NORTH_X = -48.5 // e
const STREAM_W = 1.2
const STREAM_D = 0.2 // f
const BANK = 2.0 // g
const BAR_SKIRT = 1.0 // h
const MARSH_SLOPE = 10.0
const SWAMP_SLOPE = 4.0 // i
const LAKE_SLOPE = 6.0
const BLUFF_SLOPE = 2.0 // j
const KNOLL_SLOPE_1 = 8.0
const KNOLL_SLOPE_2 = 5.0 // k
const PAD_BLEND = 1.5
const SHOULDER = 0.5
const HOLE_MARGIN = 0.3
const PAD_Y: Record<string, number> = { 'pond-karugamo': -0.75 } // l
const HOLE_KEYS = ['riverside', 'pool']
const FLOOR_RECTS = ['center', 'forecourt', 'landing', 'plaza'] // m
/** the paths on piles and posts: they do not shape the ground (m) */
export const RAISED_PATHS = ['boardwalk', 'tower-ramp', 'canopy', 'spiral']
const BRIDGES = ['outlet-bridge', 'log-bridge'] // m
const POOL_D = 0.3
const POOL_WATER = -0.05 // n
const FOREST_FROM_Z = 27.0 // o

// ---------- geometry helpers ----------
function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v
}
const hypot = (a: number, b: number) => Math.sqrt(a * a + b * b)

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax
  const dz = bz - az
  const L2 = dx * dx + dz * dz
  const t = L2 === 0 ? 0.0 : clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0.0, 1.0)
  return hypot(px - ax - t * dx, pz - az - t * dz)
}

function polylineDist(px: number, pz: number, pts: P2[], closed = false) {
  let best = 1e9
  const n = pts.length
  const m = closed ? n : n - 1
  for (let i = 0; i < m; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const d = segDist(px, pz, a[0], a[1], b[0], b[1])
    if (d < best) best = d
  }
  return best
}

/** the nearest point of the polyline [x, z, v]: its distance, and v there (linear). Result in nearD / nearV */
let nearD = 0
let nearV = 0
function polylineNear(px: number, pz: number, pts: P2[]) {
  let bestD = 1e9
  let bestV = 0.0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const L2 = dx * dx + dz * dz
    const t = L2 === 0 ? 0.0 : clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / L2, 0.0, 1.0)
    const d = hypot(px - a[0] - t * dx, pz - a[1] - t * dz)
    if (d < bestD) {
      bestD = d
      bestV = a[2] + (b[2] - a[2]) * t
    }
  }
  nearD = bestD
  nearV = bestV
}

function inPolygon(px: number, pz: number, poly: P2[]) {
  let inside = false
  const n = poly.length
  let j = n - 1
  for (let i = 0; i < n; i++) {
    const xi = poly[i][0]
    const zi = poly[i][1]
    const xj = poly[j][0]
    const zj = poly[j][1]
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside
    j = i
  }
  return inside
}

function interp(v: number, xs: number[], ys: number[]) {
  if (v <= xs[0]) return ys[0]
  for (let i = 1; i < xs.length; i++) {
    if (v <= xs[i]) {
      const t = (v - xs[i - 1]) / (xs[i] - xs[i - 1])
      return ys[i - 1] + (ys[i] - ys[i - 1]) * t
    }
  }
  return ys[ys.length - 1]
}

/** distance to the outside of the rectangle [x0, x1, z0, z1] (0 inside) */
function rectDist(x: number, z: number, r: number[]) {
  return hypot(Math.max(r[0] - x, 0.0, x - r[1]), Math.max(r[2] - z, 0.0, z - r[3]))
}

/** the pad's value y, mixed into the ground h around it over d (m) outside the pad */
function blend(h: number, y: number, d: number, width = PAD_BLEND) {
  if (d <= 0) return y
  if (d >= width) return h
  return y + ((h - y) * d) / width
}

/** the bearing seen from the centre (clockwise from north, degrees, 0..360 like Python's %) */
function bearing(cx: number, cz: number, x: number, z: number) {
  let m = (Math.atan2(x - cx, -(z - cz)) * (180.0 / Math.PI)) % 360
  if (m !== 0 && m < 0) m += 360
  return m
}

// ---------- the frame (from the JSON) ----------
const LOWLAND = LV.lowland
const TERRACE_Y = T.terrace.y
const SCARP_TOP: P2[] = [[-FAR, T.scarp_top[0][1]], ...T.scarp_top, [T.scarp_top[T.scarp_top.length - 1][0], FAR]] // a
const SCARP_FOOT: P2[] = [[-FAR, T.scarp_foot[0][1]], ...T.scarp_foot, [T.scarp_foot[T.scarp_foot.length - 1][0], FAR]] // a
const TOP_POLY: P2[] = [...SCARP_TOP, [-FAR, FAR]]
const FOOT_POLY: P2[] = [...SCARP_FOOT, [-FAR, FAR]]
const HILL = T.hill
const WEST_X = T.west_hill.x_le
const WEST_Y = T.west_hill.y

const V = T.valley
const STREAM = V.stream // [x, z, surface], upstream (south) -> downstream (north)
const STREAM_PROFILE: P2[] = STREAM.map((p) => [p[0], p[1], p[2]])
const S_REV = [...STREAM].reverse()
const SZ = S_REV.map((p) => p[1])
const SX = S_REV.map((p) => p[0])
const SY = S_REV.map((p) => p[2])
const STREAM_Z_NORTH = SZ[0]
const STREAM_Z_SOUTH = SZ[SZ.length - 1]
const VALLEY_EDGE_X = V.floor_east_edge_x
const EAST_RIM = V.east_rim
const VALLEY_POLY: P2[] = [...EAST_RIM, [-FAR, EAST_RIM[EAST_RIM.length - 1][1]], [-FAR, RIM_Z0], [EAST_RIM[0][0], RIM_Z0]]
const TERRACES = [...V.terraces].sort((a, b) => a.z[0] - b.z[0]) // from the north (the low step)

function makeFloorTable(): [number[], number[]] {
  const zs: number[] = []
  const ys: number[] = []
  let prev = LOWLAND
  TERRACES.forEach((t, i) => {
    const [z0, z1] = t.z
    const lo = i ? TERRACES[i - 1].z[1] : z0 - WALL_W
    zs.push(lo, z0, z1)
    ys.push(prev, t.y, t.y)
    prev = t.y
  })
  const top = TERRACES[TERRACES.length - 1].z[1] + WALL_W
  if (top < STREAM_Z_SOUTH) {
    zs.push(top, STREAM_Z_SOUTH)
    ys.push(interp(top, SZ, SY), SY[SY.length - 1])
  }
  return [zs, ys]
}
const [FZ, FY] = makeFloorTable()

const HOLLOW = T.wetland_hollow.polygon
const HOLLOW_WATER = T.wetland_hollow.water
const HOLLOW_SLOPE = 4.0
const SHEET_Y = LV.wet_sheet
const BAR_Y = LV.wet_bar
const BARS = T.wetland_hollow.bars.filter((b) => b.at) as { at: [number, number]; r: number }[]
const EMB = T.embankment
const EMB_SLOPE = 5.0
const KNOLL = T.knoll
const SHORE = T.shoreline.points
// p: the lake opens like a fan from both ends of the shore line, to meet the far lake (mountainsTerrain.ts lakeMask)
const SHORE_WEST: P2[] = [[-FAR, -FAR], [-220.0, -220.0], [-130.0, -90.0], [-90.0, -40.0]]
const SHORE_EAST: P2[] = [[85.0, -80.0], [130.0, -110.0], [220.0, -220.0], [FAR, -FAR]]
const SHORE_EXT: P2[] = [...SHORE_WEST, ...SHORE, ...SHORE_EAST]
const LAKE_POLY: P2[] = [...SHORE_EXT, [-FAR, -FAR]]
const LAKE_Y = LV.lake_water
const LAKE_BED = LV.lake_bed
const MARSH = T.tancho_marsh
const SWAMPS = [T.africa.papyrus_swamp, T.africa.salt_lagoon]
const EX: Record<string, Exhibit> = Object.fromEntries(EXHIBITS.map((e) => [e.key, e]))
const MARSH_BED = EX['wade-tancho'].y
const SWAMP_BED = [EX['wade-hashibiroko'].y, EX['wade-himeflamingo'].y]

const GHA = STRUCT.ghA
const GHB = STRUCT.ghB
const GHA_C = GHA.circle!
const GHB_C = GHB.circle!
const GHB_CLIFF = GHB.cliff!
const CB = GHB_CLIFF.map((p) => bearing(GHB_C[0], GHB_C[1], p[0], p[1]))
const SHELF_B0 = Math.min(...CB)
const SHELF_B1 = Math.max(...CB) // the bearings of the rock shelf (the west third)
const SHELF_R = hypot(GHB_CLIFF[0][0] - GHB_C[0], GHB_CLIFF[0][1] - GHB_C[1])
const SHELF_Y = TERRACE_Y
const POOL = GHB.plunge_pool!

/** a water level for every point of a polyline: valuesAt is [index, value] (later entries win), linear along the length between */
function along(points: P2[], valuesAt: [number, number][]): P2[] {
  const L = [0.0]
  for (let i = 0; i + 1 < points.length; i++) L.push(L[i] + hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]))
  const map = new Map<number, number>(valuesAt)
  const ks = [...map.keys()].sort((a, b) => a - b)
  const xs = ks.map((k) => L[k])
  const ys = ks.map((k) => map.get(k)!)
  return points.map((p, i) => [p[0], p[1], interp(L[i], xs, ys)])
}

interface Channel {
  key: string
  width: number
  depth: number
  profile: P2[]
}
/** [x, z, surface] along every channel (g) */
function makeChannels(): Channel[] {
  const dist = (a: P2, b: P2) => hypot(a[0] - b[0], a[1] - b[1])
  return T.channels.map((c) => {
    let pts = c.points
    let n = pts.length - 1
    let prof: P2[]
    if (c.key === 'main') {
      // from the kingfisher's pool (0), a 7 m riffle down to the wetland's water; from the end of the meanders
      // (the third point from the end) straight down to the lake's
      const riffle = 7.0
      const first = dist(pts[0], pts[1])
      const pool = WATER.riverside.surface as number
      if (first < riffle) {
        const c2 = pts[1]
        const d2 = pts[2]
        const t = (riffle - first) / dist(c2, d2)
        pts = [...pts.slice(0, 2), [c2[0] + (d2[0] - c2[0]) * t, c2[1] + (d2[1] - c2[1]) * t], ...pts.slice(2)]
        n += 1
        prof = along(pts, [[0, pool], [2, HOLLOW_WATER], [n - 2, HOLLOW_WATER], [n, LAKE_Y]])
      } else {
        prof = along(pts, [[0, pool], [1, HOLLOW_WATER], [n - 2, HOLLOW_WATER], [n, LAKE_Y]])
      }
    } else if (c.key === 'braid') {
      prof = along(pts, [[0, HOLLOW_WATER], [n, HOLLOW_WATER]])
    } else if (c.key === 'tancho-brook') {
      // the cold spring (-0.05) -> the marsh (-0.1, points 2 to 4) -> the lake
      prof = along(pts, [[0, WATER['cold-spring'].surface as number], [1, MARSH.water], [3, MARSH.water], [n, LAKE_Y]])
    } else if (c.key === 'warm-brook') {
      // plunge pool and floor brook (0.05 under the floor, to the north door) -> swamp (-0.15, points 4 to 7) -> lake
      const sw = SWAMPS[0].water
      prof = along(pts, [[0, POOL_WATER], [2, POOL_WATER], [3, sw], [6, sw], [n, LAKE_Y]])
    } else {
      prof = along(pts, [[0, LOWLAND], [n, LOWLAND]])
    }
    return { key: c.key, width: c.width, depth: c.depth, profile: prof }
  })
}
const CHANNELS = makeChannels()
const WARM = CHANNELS.find((c) => c.key === 'warm-brook')!

const isTree = (e: Exhibit) => e.key.startsWith('fruit-') || e.key.startsWith('bottlebrush-')
/** the exhibits' level pads: [x, z, r, y] (l) */
const PADS = EXHIBITS.filter((e) => !HOLE_KEYS.includes(e.key) && e.key !== 'lake' && !isTree(e)).map(
  (e) => [e.at[0], e.at[1], e.r, e.key in PAD_Y ? PAD_Y[e.key] : e.y] as [number, number, number, number],
)
const MOUNDS = GHB.mounds!.map((m) => [m.at[0], m.at[1], m.r, m.y] as [number, number, number, number])
/** the paths that lie on the ground: points are [x, y, z] */
export const GROUND_PATHS = LAYOUT.paths.filter((p) => !RAISED_PATHS.includes(p.key))
const BRIDGE_LINES = BRIDGES.map((k) => STRUCT[k].line!)

// ---------- 1 base ----------
function hillLevel(z: number) {
  if (z <= HILL.from_z) return TERRACE_Y
  if (z <= HILL.to_z) return HILL.y_from + ((HILL.y_to - HILL.y_from) * (z - HILL.from_z)) / (HILL.to_z - HILL.from_z)
  if (z <= HILL_OUTER_Z) return HILL.y_to + ((HILL_OUTER_Y - HILL.y_to) * (z - HILL.to_z)) / (HILL_OUTER_Z - HILL.to_z)
  return HILL_OUTER_Y
}

/** terrace, hill, scarp: the scarp falls by the ratio of the distances to its top line and its foot line */
function upland(x: number, z: number) {
  const top = hillLevel(z)
  if (inPolygon(x, z, TOP_POLY)) return top
  const low = lowlandLevel(z)
  if (!inPolygon(x, z, FOOT_POLY)) return low
  const dTop = polylineDist(x, z, SCARP_TOP)
  const dFoot = polylineDist(x, z, SCARP_FOOT)
  return low + ((top - low) * dFoot) / (dFoot + dTop)
}

/** r: the lowland east of the scarp rises with the south hill south of z 33 */
function lowlandLevel(z: number) {
  return LOWLAND + Math.max(0.0, Math.min(hillLevel(z) - TERRACE_Y, (z - EAST_RISE_Z) / EAST_RISE_SLOPE))
}

/** the valley floor (the old rice terraces) */
function valleyFloor(z: number) {
  if (z > STREAM_Z_SOUTH) return Math.min(SY[SY.length - 1] + (z - STREAM_Z_SOUTH) / VALLEY_SIDE, hillLevel(z))
  return interp(z, FZ, FY)
}

/** the foot of the west rock cliff */
function cliffFootX(z: number) {
  const foot = interp(z, SZ, SX) - CLIFF_OFF
  if (z >= STREAM_Z_NORTH) return foot
  const t = clamp((STREAM_Z_NORTH - z) / 2.0, 0.0, 1.0)
  return foot + (WEST_FOOT_NORTH_X - foot) * t
}

function valley(x: number, z: number, h: number) {
  const floor = valleyFloor(z)
  const foot = cliffFootX(z)
  if (x < foot) {
    // west: the rock cliff -> the west hill
    const west = Math.max(WEST_Y, hillLevel(z))
    const cw = CLIFF_W + Math.max(0.0, z - STREAM_Z_SOUTH) * CLIFF_WIDEN // q
    if (x >= foot - cw) return Math.min(west, floor + (CLIFF_H * (foot - x)) / cw)
    const top = Math.min(west, floor + CLIFF_H)
    const t = clamp((foot - cw - x) / Math.max(0.01, foot - cw - WEST_X), 0.0, 1.0)
    return top + (west - top) * t
  }
  if (z >= RIM_Z0) {
    // east: 1:2 from the rim line
    if (!inPolygon(x, z, VALLEY_POLY)) return h
    const d = polylineDist(x, z, EAST_RIM)
    return Math.min(h, Math.max(floor, h - d / VALLEY_SIDE))
  }
  if (x <= VALLEY_EDGE_X) return floor
  const d = (x - VALLEY_EDGE_X) / VALLEY_SIDE
  return floor + clamp(h - floor, -d, d)
}

// ---------- 2 raise ----------
function embankment(x: number, z: number) {
  const [a, b] = EMB.crest
  const d = segDist(x, z, a[0], a[1], b[0], b[1])
  return EMB.y - Math.max(0.0, d - EMB.width / 2) / EMB_SLOPE
}

function knoll(x: number, z: number) {
  const d = hypot(x - KNOLL.at[0], z - KNOLL.at[1])
  if (d <= KNOLL.top_r) return KNOLL.top_y
  const k = KNOLL.top_y - (d - KNOLL.top_r) / KNOLL_SLOPE_1
  if (k >= EMB.y) return k
  const d1 = KNOLL.top_r + (KNOLL.top_y - EMB.y) * KNOLL_SLOPE_1
  return EMB.y - (d - d1) / KNOLL_SLOPE_2
}

// ---------- 3 dig ----------
export function isLake(x: number, z: number) {
  return inPolygon(x, z, LAKE_POLY)
}

/** distance to the shore line: positive on land, negative in the lake */
function shoreSigned(x: number, z: number) {
  const d = polylineDist(x, z, SHORE_EXT)
  return isLake(x, z) ? -d : d
}

function digHollow(x: number, z: number, h: number) {
  if (!inPolygon(x, z, HOLLOW)) return h
  const d = polylineDist(x, z, HOLLOW, true)
  h = Math.min(h, Math.max(SHEET_Y, LOWLAND - d / HOLLOW_SLOPE))
  for (const b of BARS) {
    const db = hypot(x - b.at[0], z - b.at[1]) - b.r
    if (db < BAR_SKIRT) {
      if (h <= BAR_Y + 1e-9) h = Math.max(h, Math.min(h + 1.0, BAR_Y - (Math.max(0.0, db) * (BAR_Y - SHEET_Y)) / BAR_SKIRT))
    }
  }
  return h
}

function digPolygon(x: number, z: number, h: number, poly: P2[], bed: number, slope: number) {
  if (!inPolygon(x, z, poly)) return h
  const d = polylineDist(x, z, poly, true)
  return Math.min(h, Math.max(bed, LOWLAND - d / slope))
}

function digLake(x: number, z: number, h: number, sd: number) {
  if (sd <= 0) return Math.min(h, Math.max(LAKE_BED, LAKE_Y + sd / LAKE_SLOPE))
  let cap = LAKE_Y + sd / LAKE_SLOPE
  const k = knoll(x, z)
  if (k > 0) cap = Math.max(cap, Math.min(k, LAKE_Y + sd / BLUFF_SLOPE))
  return Math.min(h, cap)
}

/** a ditch: bed = surface - depth, banks 2:1 */
function digDitch(x: number, z: number, h: number, profile: P2[], width: number, depth: number) {
  polylineNear(x, z, profile)
  if (nearD > width / 2 + 3.0) return h
  return Math.min(h, nearV - depth + Math.max(0.0, nearD - width / 2) * BANK)
}

function dug(x: number, z: number, h: number) {
  const sd = shoreSigned(x, z)
  h = digPolygon(x, z, h, MARSH.polygon, MARSH_BED, MARSH_SLOPE)
  for (let i = 0; i < SWAMPS.length; i++) h = digPolygon(x, z, h, SWAMPS[i].polygon, SWAMP_BED[i], SWAMP_SLOPE)
  h = digLake(x, z, h, sd)
  for (const c of CHANNELS) h = digDitch(x, z, h, c.profile, c.width, c.depth)
  if (STREAM_Z_NORTH - 2 <= z && z <= STREAM_Z_SOUTH + 2) h = digDitch(x, z, h, STREAM_PROFILE, STREAM_W, STREAM_D)
  return h
}

/** compose steps 1-3 only (base, raise, dig): the ground before paths, pads and floors are levelled */
export function heightBase(x: number, z: number): number {
  let h = valley(x, z, upland(x, z))
  h = digHollow(x, z, h)
  h = Math.max(h, embankment(x, z), knoll(x, z))
  return dug(x, z, h)
}

// ---------- 4 pads ----------
/** the ground inside greenhouse B: floor 0, the west third is the rock shelf +3, plunge pool and floor brook, tree mounds */
function ghbFloor(x: number, z: number) {
  const cx = GHB_C[0]
  const cz = GHB_C[1]
  const d = hypot(x - cx, z - cz)
  if (d > SHELF_R) {
    const b = bearing(cx, cz, x, z)
    if (SHELF_B0 <= b && b <= SHELF_B1) return SHELF_Y
  }
  let h = GHB.floor!
  for (const [mx, mz, mr, my] of MOUNDS) h = blend(h, my, hypot(x - mx, z - mz) - mr)
  const dp = hypot(x - POOL.at[0], z - POOL.at[1])
  if (dp < POOL.r) h = Math.min(h, POOL_WATER - POOL_D + Math.max(0.0, dp - (POOL.r - POOL_D / BANK)) * BANK)
  return digDitch(x, z, h, WARM.profile, WARM.width, WARM.depth)
}

function floors(x: number, z: number, h: number) {
  for (const key of FLOOR_RECTS) {
    const s = STRUCT[key]
    h = blend(h, (s.floor !== undefined ? s.floor : s.deck)!, rectDist(x, z, s.rect!))
  }
  h = blend(h, GHA.floor!, hypot(x - GHA_C[0], z - GHA_C[1]) - GHA_C[2])
  const cx = GHB_C[0]
  const cz = GHB_C[1]
  const R = GHB_C[2]
  const d = hypot(x - cx, z - cz)
  if (d <= R) return ghbFloor(x, z)
  if (d < R + PAD_BLEND) {
    // just outside the wall: mix toward the level at the wall's foot
    const k = R / d
    h = blend(h, ghbFloor(cx + (x - cx) * k * 0.999, cz + (z - cz) * k * 0.999), d - R)
  }
  return h
}

function exhibitPads(x: number, z: number, h: number) {
  for (const [px, pz, r, y] of PADS) h = blend(h, y, hypot(x - px, z - pz) - r)
  return h
}

/** the path surface: the nearest ground path's width + 0.5 m each side at its level. Not on the bridges */
function pathSurface(x: number, z: number, h: number) {
  let bestD = 1e9
  let bestY = 0.0
  let onBridge = false
  for (const p of GROUND_PATHS) {
    const half = p.width / 2 + SHOULDER
    const pts = p.points
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      const dx = b[0] - a[0]
      const dz = b[2] - a[2]
      const L2 = dx * dx + dz * dz
      const t = L2 === 0 ? 0.0 : clamp(((x - a[0]) * dx + (z - a[2]) * dz) / L2, 0.0, 1.0)
      const qx = a[0] + t * dx
      const qz = a[2] + t * dz
      const d = hypot(x - qx, z - qz) - half
      if (d < bestD && d < PAD_BLEND) {
        bestD = d
        bestY = a[1] + (b[1] - a[1]) * t
        onBridge = BRIDGE_LINES.some((bl) => segDist(qx, qz, bl[0][0], bl[0][1], bl[1][0], bl[1][1]) < 0.05)
      }
    }
  }
  if (bestD >= PAD_BLEND || onBridge) return h
  return blend(h, bestY, bestD)
}

/** the ground (compose 1-4). Inside a hole (holeAt) it still returns the frame's value */
export function height(x: number, z: number): number {
  let h = heightBase(x, z)
  h = floors(x, z, h)
  h = exhibitPads(x, z, h)
  if (hypot(x - GHB_C[0], z - GHB_C[1]) > GHB_C[2]) h = pathSurface(x, z, h)
  return h
}

// ---------- 5 holes ----------
const HOLES = EXHIBITS.filter((e) => HOLE_KEYS.includes(e.key)).map((e) => ({ e, c: Math.cos(e.yaw), s: Math.sin(e.yaw), b: e.box! }))

/** compose 5: the exhibit key where a piece brings its own ground (a box + 0.3 m), else null */
export function holeAt(x: number, z: number): string | null {
  for (const { e, c, s, b } of HOLES) {
    const dx = x - e.at[0]
    const dz = z - e.at[1]
    const lx = c * dx - s * dz
    const lz = s * dx + c * dz
    if (b[0] - HOLE_MARGIN <= lx && lx <= b[1] + HOLE_MARGIN && b[2] - HOLE_MARGIN <= lz && lz <= b[3] + HOLE_MARGIN) return e.key
  }
  return null
}

// ---------- water and woods ----------
/** the water surface there, or null outside the water system (below height() the water is hidden) */
export function waterSurface(x: number, z: number): number | null {
  if (inPolygon(x, z, MARSH.polygon)) return MARSH.water
  for (const s of SWAMPS) if (inPolygon(x, z, s.polygon)) return s.water
  if (inPolygon(x, z, HOLLOW)) return HOLLOW_WATER
  if (hypot(x - POOL.at[0], z - POOL.at[1]) <= POOL.r) return POOL_WATER
  for (const c of CHANNELS) {
    polylineNear(x, z, c.profile)
    if (nearD <= c.width / 2 + c.depth / BANK + 0.05) return nearV
  }
  if (STREAM_Z_NORTH <= z && z <= STREAM_Z_SOUTH + STREAM_W) {
    polylineNear(x, z, STREAM_PROFILE)
    if (nearD <= STREAM_W / 2 + STREAM_D / BANK + 0.05) return nearV
  }
  if (isLake(x, z)) return LAKE_Y
  return null
}

/** tall trees (8 m) stand here (o). Paths are not considered */
export function isForest(x: number, z: number): boolean {
  return x <= WEST_X || (z >= FOREST_FROM_Z && inPolygon(x, z, TOP_POLY))
}

// ---------- what the mesh and the water need to know about the surfaces (not in terrain.py) ----------
export const LEVELS = { lakeWater: LAKE_Y, lakeBed: LAKE_BED, wetWater: HOLLOW_WATER, terrace: TERRACE_Y }
/** distance outside the walking width of the nearest ground path (<= 0 on the path; bridge spans included) */
export function pathDist(x: number, z: number): number {
  let best = 1e9
  for (const p of GROUND_PATHS) {
    const pts = p.points
    for (let i = 0; i < pts.length - 1; i++) {
      const d = segDist(x, z, pts[i][0], pts[i][2], pts[i + 1][0], pts[i + 1][2]) - p.width / 2
      if (d < best) best = d
    }
  }
  return best
}
/** which named ground the point lies in, for the grey-box colours */
export function zoneAt(x: number, z: number): 'marsh' | 'swamp' | 'hollow' | 'lake' | 'ghB' | null {
  if (inPolygon(x, z, MARSH.polygon)) return 'marsh'
  for (const s of SWAMPS) if (inPolygon(x, z, s.polygon)) return 'swamp'
  if (inPolygon(x, z, HOLLOW)) return 'hollow'
  if (hypot(x - GHB_C[0], z - GHB_C[1]) <= GHB_C[2]) return 'ghB'
  if (isLake(x, z)) return 'lake'
  return null
}

// ---------- the baked grid ----------
// height() over the park's fine grid costs 120-170 ms in Node (3-5 times that on a Quest), so the world does not call
// it for its mesh: scripts/bake-ground.ts writes the grid to public/ground.bin and the world only reads it.
// After changing the layout or this file: npx --no-install tsx scripts/bake-ground.ts

/** the fine grid: the park box (every path, structure and exhibit, with a margin), metres */
export const FINE = { x0: -64, x1: 80, z0: -52, z1: 64, step: 0.5 }
/** the coarse grid around it, out to where the far terrain's fields begin (Mountains.tsx, 0.2 km) */
export const COARSE = { x0: -220, x1: 220, z0: -220, z1: 220, step: 4 }
export const FINE_NX = Math.round((FINE.x1 - FINE.x0) / FINE.step) + 1
export const FINE_NZ = Math.round((FINE.z1 - FINE.z0) / FINE.step) + 1
export const COARSE_NX = Math.round((COARSE.x1 - COARSE.x0) / COARSE.step) + 1
export const COARSE_NZ = Math.round((COARSE.z1 - COARSE.z0) / COARSE.step) + 1
/** the surface kinds of the grey box (low 4 bits of a baked byte); bits 4-6 how much path lies on it (0..PATH_MAX); HOLE_BIT marks holeAt() */
export const PATH_SHIFT = 4
export const PATH_MAX = 7
export const SURF = { grass: 0, path: 1, mud: 2, snow: 3, lakeBed: 4, swampMud: 5, floorB: 6, forest: 7, rock: 8 } as const
export const HOLE_BIT = 0x80
const MAGIC = 0x31475742 // 'BWG1'
const H_OFF = 3
const H_SCALE = 5000 // heights as uint16: 0.2 mm steps, -3 .. +10.1 m
const NO_WATER = -32768

function surfaceAt(x: number, z: number, h: number): number {
  const hole = holeAt(x, z) ? HOLE_BIT : 0
  const zone = zoneAt(x, z)
  if (zone === 'marsh') return SURF.snow | hole
  if (zone === 'swamp') return SURF.swampMud | hole
  if (zone === 'hollow') return SURF.mud | hole
  if (zone === 'lake') return SURF.lakeBed | hole
  const w = waterSurface(x, z)
  if (w !== null && h < w) return (zone === 'ghB' ? SURF.floorB : SURF.mud) | hole
  // how much of the path's surface: 1 a quarter metre inside its edge, 0 a quarter metre outside (the mesh blends between)
  const path = Math.round(clamp(0.5 - pathDist(x, z) / 0.5, 0, 1) * PATH_MAX) << PATH_SHIFT
  if (zone === 'ghB') return (h > 1.5 ? SURF.rock : SURF.floorB) | path | hole
  return (isForest(x, z) ? SURF.forest : SURF.grass) | path | hole
}

/** scripts/bake-ground.ts: the heights, water levels and surface kinds of both grids, as public/ground.bin */
export function bakeGround(): Uint8Array {
  const nf = FINE_NX * FINE_NZ
  const nc = COARSE_NX * COARSE_NZ
  const out = new ArrayBuffer(16 + nf * 4 + nc * 2 + nf + nc)
  new Uint32Array(out, 0, 4).set([MAGIC, FINE_NX, FINE_NZ, COARSE_NX])
  let o = 16
  const fh = new Uint16Array(out, o, nf)
  o += nf * 2
  const fw = new Int16Array(out, o, nf)
  o += nf * 2
  const ch = new Uint16Array(out, o, nc)
  o += nc * 2
  const fs = new Uint8Array(out, o, nf)
  o += nf
  const cs = new Uint8Array(out, o, nc)
  const q = (h: number) => Math.round((h + H_OFF) * H_SCALE)
  for (let j = 0, k = 0; j < FINE_NZ; j++) {
    for (let i = 0; i < FINE_NX; i++, k++) {
      const x = FINE.x0 + i * FINE.step
      const z = FINE.z0 + j * FINE.step
      const h = height(x, z)
      const w = waterSurface(x, z)
      fh[k] = q(h)
      fw[k] = w === null ? NO_WATER : Math.round(w * H_SCALE)
      fs[k] = surfaceAt(x, z, h)
    }
  }
  for (let j = 0, k = 0; j < COARSE_NZ; j++) {
    for (let i = 0; i < COARSE_NX; i++, k++) {
      const x = COARSE.x0 + i * COARSE.step
      const z = COARSE.z0 + j * COARSE.step
      const h = height(x, z)
      ch[k] = q(h)
      cs[k] = surfaceAt(x, z, h)
    }
  }
  return new Uint8Array(out)
}

export interface GroundGrid {
  /** fine grid, row by row from the north (index i + j * FINE_NX, x = x0 + i * step, z = z0 + j * step): ground heights */
  h: Float32Array
  /** fine grid: the water surface, NaN outside the water system */
  water: Float32Array
  /** fine grid: SURF kind | HOLE_BIT */
  surf: Uint8Array
  /** coarse grid (index i + j * COARSE_NX): ground heights and kinds */
  coarseH: Float32Array
  coarseSurf: Uint8Array
}

/** read public/ground.bin; null when it does not match the grids above (bake again) */
export function readGround(data: ArrayBuffer): GroundGrid | null {
  const nf = FINE_NX * FINE_NZ
  const nc = COARSE_NX * COARSE_NZ
  if (data.byteLength !== 16 + nf * 4 + nc * 2 + nf + nc) return null
  const head = new Uint32Array(data, 0, 4)
  if (head[0] !== MAGIC || head[1] !== FINE_NX || head[2] !== FINE_NZ || head[3] !== COARSE_NX) return null
  let o = 16
  const fh = new Uint16Array(data, o, nf)
  o += nf * 2
  const fw = new Int16Array(data, o, nf)
  o += nf * 2
  const ch = new Uint16Array(data, o, nc)
  o += nc * 2
  const h = new Float32Array(nf)
  const water = new Float32Array(nf)
  for (let k = 0; k < nf; k++) {
    h[k] = fh[k] / H_SCALE - H_OFF
    water[k] = fw[k] === NO_WATER ? NaN : fw[k] / H_SCALE
  }
  const coarseH = new Float32Array(nc)
  for (let k = 0; k < nc; k++) coarseH[k] = ch[k] / H_SCALE - H_OFF
  return { h, water, surf: new Uint8Array(data, o, nf), coarseH, coarseSurf: new Uint8Array(data, o + nf, nc) }
}

const loads = new Map<string, Promise<GroundGrid>>()
/** fetch and read the baked grid once (Terrain and Water share it). Sub-folders of public/ are 404 after a Windows upload: the file is in the root */
export function loadGround(baseUrl: string): Promise<GroundGrid> {
  let p = loads.get(baseUrl)
  if (!p) {
    p = fetch(`${baseUrl}ground.bin`)
      .then((r) => {
        if (!r.ok) throw new Error(`ground.bin: HTTP ${r.status}`)
        return r.arrayBuffer()
      })
      .then((data) => {
        const g = readGround(data)
        if (!g) throw new Error('ground.bin does not match the grid: npx --no-install tsx scripts/bake-ground.ts')
        return g
      })
    p.catch(() => loads.delete(baseUrl))
    loads.set(baseUrl, p)
  }
  return p
}

/**
 * A Rapier heightfield from a grid stored row by row from the north (index i + j * nx).
 * Rapier (0.19): nrows cells along z, ncols cells along x, (nrows+1) x (ncols+1) heights column-major (index row + col * (nrows+1)),
 * centred on the collider's position, spanning scale.x by scale.z; a cell's diagonal runs from (row+1, col) to (row, col+1).
 * Checked by scripts/check-collider.ts.
 */
export function heightfieldOf(h: ArrayLike<number>, nx: number, nz: number, box: { x0: number; x1: number; z0: number; z1: number }) {
  const heights = new Float32Array(nx * nz)
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) heights[j + i * nz] = h[i + j * nx]
  return {
    rows: nz - 1,
    cols: nx - 1,
    heights,
    scale: { x: box.x1 - box.x0, y: 1, z: box.z1 - box.z0 },
    position: [(box.x0 + box.x1) / 2, 0, (box.z0 + box.z1) / 2] as [number, number, number],
  }
}
