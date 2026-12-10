import * as THREE from 'three'

/**
 * 遠景の地形（Mountains.tsx が描く）。高さの関数と、見る人を中心にした極座標の網。
 * 高さ・梢・林・面の向きはノイズの計算が重い（Node で約 3 秒）ので、scripts/bake-mountains.ts で
 * public/far-mountains.bin に焼き込み、実行時はそれを読んで網を組むだけにする（約 10 ms）。
 * 地形の形を変えたら焼き直す：npx tsx scripts/bake-mountains.ts
 */

const DEG = Math.PI / 180
/** 頂点を置く球の半径（m）。空（150）より内側、カメラの far（300）より内側。深度は使わないので見かけには効かない */
export const RADIUS = 140
/** 目の高さ（km）。地形の 0 は園の地面 */
const EYE_KM = 0.0016
const EARTH_KM = 6371
const COL_STEP = 0.4
const NCOL = Math.round(360 / COL_STEP)
const SECTOR: [number, number] = [-122, 102]
const SECTOR_FROM_KM = 8
export const SNOW_LINE_KM = 2.0

// ---- 決まった乱数（毎回同じ山になる） ----
function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function perlin(x: number, y: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const g = (cx: number, cy: number) => {
    const a = hash2(cx, cy) * 6.2831853
    return Math.cos(a) * (x - cx) + Math.sin(a) * (y - cy)
  }
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const a = g(ix, iy)
  const b = g(ix + 1, iy)
  const c = g(ix, iy + 1)
  const d = g(ix + 1, iy + 1)
  const ab = a + (b - a) * ux
  const cd = c + (d - c) * ux
  return ab + (cd - ab) * uy
}
/** 尾根が尖り、谷が平らになるノイズ（0..1）。上の階の細かさは下の階の尾根の上にだけ出る */
function ridgedMF(x: number, y: number) {
  let sum = 0
  let norm = 0
  let f = 1
  let amp = 1
  let w = 1
  for (let i = 0; i < 6; i++) {
    let n = 1 - Math.abs(perlin(x * f + i * 17.3, y * f - i * 9.1) * 1.4)
    n = Math.max(0, n)
    n *= n
    n *= w
    w = Math.min(1, n * 1.6)
    sum += n * amp
    norm += amp
    f *= 2.07
    amp *= 0.48
  }
  return sum / norm
}
function smoothstep(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** 主稜の軸（km）と、その点の高さの目安（km） */
const AXIS: [number, number, number][] = [
  [-34, -2, 0.8],
  [-26, 9, 1.6],
  [-15, 18, 2.5],
  [-4, 23, 3.3],
  [8, 23.5, 2.5],
  [20, 19, 2.0],
  [30, 11, 1.5],
  [36, 2, 0.8],
]
const AXIS_WIDTH_KM = 6.5

/** 軸までの距離と、その場所の高さの目安 */
function axis(x: number, y: number) {
  let best = Infinity
  let amp = 0
  for (let i = 0; i < AXIS.length - 1; i++) {
    const [ax, ay, aa] = AXIS[i]
    const [bx, by, ba] = AXIS[i + 1]
    const dx = bx - ax
    const dy = by - ay
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    const px = ax + dx * t - x
    const py = ay + dy * t - y
    const dd = px * px + py * py
    if (dd < best) {
      best = dd
      amp = aa + (ba - aa) * t
    }
  }
  return { dist: Math.sqrt(best), amp }
}

/** 湖（1 が水）。園の湖（北へ 0.21 km、幅 0.19 km）の先から北へ 7.5 km、北へ広がる */
export function lakeMask(x: number, y: number) {
  const half = 0.12 + 0.45 * Math.min(7.5, Math.max(0, y))
  const inside = Math.min(half - Math.abs(x), y - 0.12, 7.5 - y)
  return smoothstep(-0.08, 0.25, inside)
}

/** 地形の高さ（km）。園の地面が 0 */
export function height(x: number, y: number) {
  const d = Math.hypot(x, y)
  const { dist, amp } = axis(x, y)
  const main = amp * Math.exp(-((dist / AXIS_WIDTH_KM) ** 2))
  // 丘は 3 km より外、約 1°。1 km ほどの起伏を重ねる
  const roll = 0.5 + 0.6 * (0.5 + perlin(x / 1.3 + 40, y / 1.3 - 20)) + 0.3 * perlin(x / 0.5 - 7, y / 0.5 + 3)
  const hills = smoothstep(2.5, 6, d) * Math.min(0.3, 0.02 + 0.012 * d) * Math.max(0.2, roll)
  // 大きい方を取る（やわらかく。両方 0 の所は 0 のまま）
  const m = Math.max(main, hills)
  const k = 0.25 * m
  const gap = Math.max(k - Math.abs(main - hills), 0)
  const env = k > 0 ? m + (gap * gap) / (4 * k) : 0
  // 形をゆがめてから尾根のノイズ
  const wx = x + 2.2 * perlin(x * 0.11 + 3.1, y * 0.11)
  const wy = y + 2.2 * perlin(x * 0.11, y * 0.11 + 7.7)
  const r = ridgedMF(wx / 6, wy / 6)
  let h = env * (0.35 + 0.85 * r)
  h *= 1 - lakeMask(x, y)
  // 南（作らない側）は 7.5 km より先を沈める：切り口が見えないように
  const az = Math.atan2(x, y) / DEG
  const inSector = smoothstep(SECTOR[0], SECTOR[0] + 18, az) * smoothstep(SECTOR[1], SECTOR[1] - 18, az)
  h *= 1 - (1 - inSector) * smoothstep(5.5, 7.5, d)
  return Math.max(0, h)
}

/** 林（0..1）。低い所は田畑と林のまだら、斜面は林、森林限界（1.3〜1.6 km）より上は無し。園から 2.5 km までは田畑だけ */
function forest(x: number, y: number, h: number, lake: number) {
  const d = Math.hypot(x, y)
  const v = 0.5 + 0.7 * perlin(x / 0.8 + 5, y / 0.8 + 9) + 0.35 * perlin(x / 0.35 - 3, y / 0.35 + 1)
  const patches = smoothstep(0.42, 0.6, v)
  const slopes = smoothstep(0.02, 0.12, h)
  return Math.min(1, patches + slopes) * (1 - smoothstep(1.3, 1.6, h)) * (1 - lake) * smoothstep(2.0, 3.5, d)
}
/** 林の梢の高さ（km）。稜線がでこぼこの木の並びになる */
const CANOPY_KM = 0.025

/** 網：距離の輪（km）と、輪ごとの方位の列（作らない列は -1）。焼くときと読むときで同じ並び */
export function mountainGrid() {
  const rings: number[] = []
  for (let d = 0.2; d <= 45; d += 0.1 + 0.02 * d) rings.push(d)
  const ids: Int32Array[] = []
  let count = 0
  for (const d of rings) {
    const row = new Int32Array(NCOL).fill(-1)
    for (let i = 0; i < NCOL; i++) {
      const az = -180 + i * COL_STEP
      if (d > SECTOR_FROM_KM && (az < SECTOR[0] || az > SECTOR[1])) continue
      row[i] = count++
    }
    ids.push(row)
  }
  return { rings, ids, count }
}

const MAGIC = 0x314e544d // 'MTN1'

/**
 * 焼く：頂点ごとに 高さ（m、Uint16）・梢（m、Uint8）・林（0..255）・面の向き x と z（Int8、y は 1 から求める）。
 * 頭に MAGIC と頂点数（Uint32 ×2）
 */
export function bakeMountains(): Uint8Array {
  const { rings, ids, count } = mountainGrid()
  const buf = new ArrayBuffer(8 + count * 6)
  const head = new Uint32Array(buf, 0, 2)
  head[0] = MAGIC
  head[1] = count
  const hM = new Uint16Array(buf, 8, count)
  const canopyM = new Uint8Array(buf, 8 + count * 2, count)
  const cov = new Uint8Array(buf, 8 + count * 3, count)
  const nx = new Int8Array(buf, 8 + count * 4, count)
  const nz = new Int8Array(buf, 8 + count * 5, count)
  const n = new THREE.Vector3()
  rings.forEach((d, j) => {
    const e = Math.max(0.04, (0.1 + 0.02 * d) * 0.5)
    const row = ids[j]
    for (let i = 0; i < NCOL; i++) {
      const k = row[i]
      if (k < 0) continue
      const az = -180 + i * COL_STEP
      const x = d * Math.sin(az * DEG)
      const y = d * Math.cos(az * DEG)
      const h = height(x, y)
      const dhx = (height(x + e, y) - height(x - e, y)) / (2 * e)
      const dhy = (height(x, y + e) - height(x, y - e)) / (2 * e)
      // ワールドの向き：x 東、y 上、z 南（北が -Z）
      n.set(-dhx, 1, dhy).normalize()
      const f = forest(x, y, h, lakeMask(x, y))
      const canopy = f * CANOPY_KM * (0.5 + 1.2 * Math.abs(perlin(x * 8, y * 8)))
      hM[k] = Math.min(65535, Math.round(h * 1000))
      canopyM[k] = Math.min(255, Math.round(canopy * 1000))
      cov[k] = Math.round(f * 255)
      nx[k] = Math.round(n.x * 127)
      nz[k] = Math.round(n.z * 127)
    }
  })
  return new Uint8Array(buf)
}

/**
 * 読む：焼いた値から網を組む。頂点数が合わなければ null（焼き直しが要る）。
 * 方位で sectors 個に分ける（頂点の配列は共有、三角形の並びだけ別）。それぞれの中は遠い輪から近い輪の順で、
 * 扇どうしは方位が重ならないので、どの順に描いてもよい。扇ごとの球（boundingSphere）は自分の頂点だけで測ってある
 * （three の computeBoundingSphere は共有の配列全部を測ってしまう）。
 */
export function mountainGeometry(data: ArrayBuffer, sectors = 1): THREE.BufferGeometry[] | null {
  const { rings, ids, count } = mountainGrid()
  const head = new Uint32Array(data, 0, 2)
  if (head[0] !== MAGIC || head[1] !== count) return null
  const hM = new Uint16Array(data, 8, count)
  const canopyM = new Uint8Array(data, 8 + count * 2, count)
  const covB = new Uint8Array(data, 8 + count * 3, count)
  const nxB = new Int8Array(data, 8 + count * 4, count)
  const nzB = new Int8Array(data, 8 + count * 5, count)
  const position = new Float32Array(count * 3)
  const nrm = new Float32Array(count * 4)
  const geo = new Float32Array(count * 4)
  const cov = new Float32Array(count)
  const p = new THREE.Vector3()
  rings.forEach((d, j) => {
    const row = ids[j]
    const drop = (d * d) / (2 * EARTH_KM)
    for (let i = 0; i < NCOL; i++) {
      const k = row[i]
      if (k < 0) continue
      const az = (-180 + i * COL_STEP) * DEG
      const x = d * Math.sin(az)
      const y = d * Math.cos(az)
      const h = hM[k] / 1000
      p.set(x, h + canopyM[k] / 1000 - EYE_KM - drop, -y).normalize().multiplyScalar(RADIUS)
      position[k * 3] = p.x
      position[k * 3 + 1] = p.y
      position[k * 3 + 2] = p.z
      const nx = nxB[k] / 127
      const nz = nzB[k] / 127
      nrm[k * 4] = nx
      nrm[k * 4 + 1] = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz))
      nrm[k * 4 + 2] = nz
      nrm[k * 4 + 3] = lakeMask(x, y)
      geo[k * 4] = x
      geo[k * 4 + 1] = y
      geo[k * 4 + 2] = h
      geo[k * 4 + 3] = d
      cov[k] = covB[k] / 255
    }
  })
  const attributes = {
    position: new THREE.BufferAttribute(position, 3),
    nrm: new THREE.BufferAttribute(nrm, 4),
    geo: new THREE.BufferAttribute(geo, 4),
    cov: new THREE.BufferAttribute(cov, 1),
  }
  const out: THREE.BufferGeometry[] = []
  for (let s = 0; s < sectors; s++) {
    const i0 = Math.round((s * NCOL) / sectors)
    const i1 = Math.round(((s + 1) * NCOL) / sectors)
    const g = sectorGeometry(rings.length, ids, i0, i1, attributes, position)
    if (g) out.push(g)
  }
  return out
}

/** 列 i0..i1-1 の扇（その右の列までの帯）を、遠い輪から近い輪へ（画家の順） */
function sectorGeometry(
  nRings: number,
  ids: Int32Array[],
  i0: number,
  i1: number,
  attributes: Record<string, THREE.BufferAttribute>,
  position: Float32Array,
): THREE.BufferGeometry | null {
  const index = new Uint32Array(nRings * (i1 - i0) * 6)
  let m = 0
  const box = new THREE.Box3()
  const p = new THREE.Vector3()
  for (let j = nRings - 1; j >= 1; j--) {
    const far = ids[j]
    const near = ids[j - 1]
    for (let i = i0; i < i1; i++) {
      const i1 = (i + 1) % NCOL
      const a = near[i]
      const b = near[i1]
      const c = far[i]
      const e = far[i1]
      if (a < 0 || b < 0 || c < 0 || e < 0) continue
      index[m++] = a
      index[m++] = c
      index[m++] = b
      index[m++] = b
      index[m++] = c
      index[m++] = e
      for (const v of [a, b, c, e]) box.expandByPoint(p.fromArray(position, v * 3))
    }
  }
  if (!m) return null
  const g = new THREE.BufferGeometry()
  for (const [name, attribute] of Object.entries(attributes)) g.setAttribute(name, attribute)
  g.setIndex(new THREE.BufferAttribute(index.slice(0, m), 1))
  g.boundingBox = box
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
  return g
}
