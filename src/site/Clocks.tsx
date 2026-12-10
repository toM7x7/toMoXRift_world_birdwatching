import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import layoutJson from '../../design/layout-v3.json'
import { daylight } from '../daylight'
import { japanTime, wallSeconds } from '../parkTime'
import { KIND_COLOR, TIMETABLE } from '../timetable'

/**
 * The park's clocks (design/experience-v2.md §1: 「センターの時計と、園のあちこちの時計を見てね」). Real clocks, not
 * floating numbers: a cream face, a dark green rim, hour, minute and second hands, on Japan's time (parkTime.ts: its
 * minute is the timetable's minute).
 *
 *  - The timetable is on the face: a coloured dot at each event's minute (timetable.ts KIND_COLOR: the crane's red at
 *    :14 :34 :54 …). When the minute hand reaches a dot, that bird's turn has come.
 *  - The day dial under the centre: a little disc that turns once an hour, coloured by the park's time of day (dawn
 *    pink, morning blue, midday yellow, evening orange, night navy), under a fixed pointer: "it is evening now".
 *  - At night the faces are lit from within (daylight.glow), like a park's clock.
 *
 * Where: on the nature centre's front over the door (seen from the entrance), inside it over the long window, in the
 * hide over its window, hanging in the glass room between the greenhouses (two faces), and on a post at the plaza (two
 * faces). Every clock is in one mesh and every hand in one more: 2 draw calls for all of them; the hands are moved
 * once a second (a few hundred vertices).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const S: Record<string, any> = Object.fromEntries((layoutJson as any).structures.map((s: any) => [s.key, s]))

interface Face {
  c: THREE.Vector3
  /** out of the face, towards whoever reads it */
  n: THREE.Vector3
  r: number
}
interface ClockDef {
  key: string
  /** the middle of the clock: on the wall for a wall clock, the middle of the drum for a two-faced one */
  at: [number, number, number]
  /** the way the (first) face looks, as a turn about +Y: 0 = south (+z), PI/2 = east (+x) */
  yaw: number
  r: number
  twoFaced: boolean
  /** a post from the ground (its foot's height) or a rod to a ceiling (its top's height) */
  post?: number
  rod?: number
}

const WALL_T = 0.2 // structures/build.ts: the centre's walls, centred on the rect's edge + WALL_T/2
function defs(): ClockDef[] {
  const c = S.center
  const [cx0, cx1, cz0, cz1] = c.rect as number[]
  const cf = c.floor as number
  const h = S.hide
  const [, , hz0] = h.rect as number[]
  const hw = h.window
  const a = S.airlock
  const [[ax0, az], [ax1]] = a.line as [number, number][]
  const p = S.plaza
  const [, px1, , pz1] = p.rect as number[]
  return [
    // the centre's front, over the south door: the first thing seen from the entrance
    { key: 'centre-front', at: [(cx0 + cx1) / 2, cf + 3.3, cz1], yaw: 0, r: 0.36, twoFaced: false },
    // inside the centre, over the long window
    { key: 'centre-window', at: [(cx0 + cx1) / 2, cf + 3.25, cz0 + WALL_T], yaw: 0, r: 0.3, twoFaced: false },
    // the hide: over its window, in the strip of wall under the roof (the hide's north wall: 0.16 thick, 0.08 in)
    { key: 'hide', at: [(hw.from[0] + hw.to[0]) / 2, 0.02 + 1.99, hz0 + 0.16], yaw: 0, r: 0.14, twoFaced: false },
    // the glass room between the greenhouses: hanging from the roof, a face each way
    {
      key: 'airlock',
      at: [(ax0 + ax1) / 2, a.floor + 2.2, az],
      yaw: Math.PI / 2,
      r: 0.26,
      twoFaced: true,
      rod: a.floor + a.height,
    },
    // the plaza: on a post by its south-east corner, one face to the plaza and one to whoever comes
    { key: 'plaza', at: [px1 - 0.8, p.deck + 2.75, pz1 - 0.9], yaw: -Math.PI / 2, r: 0.3, twoFaced: true, post: p.deck },
  ]
}

const RIM = new THREE.Color('#2f4b3f')
const FACE = new THREE.Color('#f3eee0')
const INK = new THREE.Color('#2b2b2b')
const RED = new THREE.Color('#c8302c')
const LAMP = new THREE.Color('#fff0d2')
/** the day dial: the colour of each minute of the park's hour */
function dayColor(m: number) {
  if (m < 4) return '#f2a7a0'
  if (m < 30) return '#8fc3ec'
  if (m < 42) return '#ffe08a'
  if (m < 57) return '#f59a4e'
  return '#1f2d5c'
}
const DEPTH = { tick: 0.003, dial: 0.004, pointer: 0.006, hour: 0.008, minute: 0.011, second: 0.014, cap: 0.017 }
const DAY_AT = -0.42 // the day dial's centre, below the middle (× r)
const DAY_R = 0.21

class Builder {
  pos: number[] = []
  nrm: number[] = []
  col: number[] = []
  glow: number[] = []
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3, color: THREE.Color, glow = 0) {
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z)
      this.nrm.push(n.x, n.y, n.z)
      this.col.push(color.r, color.g, color.b)
      this.glow.push(glow)
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1))
    return g
  }
}

/** a point on a face: x right, y up (× nothing: metres), z out */
function framer(f: Face) {
  const up = new THREE.Vector3(0, 1, 0)
  const right = f.n.clone().negate().cross(up).normalize()
  return (x: number, y: number, z: number, out = new THREE.Vector3()) =>
    out.copy(f.c).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(f.n, z)
}

function disc(b: Builder, f: Face, cx: number, cy: number, r0: number, r1: number, z: number, color: THREE.Color, seg: number, glow = 0) {
  const at = framer(f)
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2
    const a1 = ((i + 1) / seg) * Math.PI * 2
    const o0 = at(cx + Math.sin(a0) * r1, cy + Math.cos(a0) * r1, z)
    const o1 = at(cx + Math.sin(a1) * r1, cy + Math.cos(a1) * r1, z)
    if (r0 <= 0) b.tri(at(cx, cy, z), o1, o0, f.n, color, glow)
    else {
      const i0 = at(cx + Math.sin(a0) * r0, cy + Math.cos(a0) * r0, z)
      const i1 = at(cx + Math.sin(a1) * r0, cy + Math.cos(a1) * r0, z)
      b.tri(i0, o1, o0, f.n, color, glow)
      b.tri(i0, i1, o1, f.n, color, glow)
    }
  }
}

function box(b: Builder, lo: THREE.Vector3, hi: THREE.Vector3, color: THREE.Color) {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x ? hi.x : lo.x, y ? hi.y : lo.y, z ? hi.z : lo.z)
  const quads: [THREE.Vector3, number[][]][] = [
    [new THREE.Vector3(1, 0, 0), [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
    [new THREE.Vector3(-1, 0, 0), [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [new THREE.Vector3(0, 0, 1), [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]],
    [new THREE.Vector3(0, 0, -1), [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
    [new THREE.Vector3(0, 1, 0), [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]],
  ]
  for (const [n, q] of quads) {
    const [a, bb, c, d] = q.map(([x, y, z]) => v(x, y, z))
    b.tri(a, bb, c, n, color)
    b.tri(a, c, d, n, color)
  }
}

/** the parts of a clock that never move */
function staticClock(b: Builder, def: ClockDef) {
  const n = new THREE.Vector3(Math.sin(def.yaw), 0, Math.cos(def.yaw))
  const r = def.r
  const depth = def.twoFaced ? 0.14 * Math.max(1, r / 0.3) : 0.07
  const centre = new THREE.Vector3(...def.at)
  // the faces: a wall clock's sits `depth` out from the wall, a two-faced one's either side of the middle
  const faces: Face[] = def.twoFaced
    ? [
        { c: centre.clone().addScaledVector(n, depth / 2), n, r },
        { c: centre.clone().addScaledVector(n, -depth / 2), n: n.clone().negate(), r },
      ]
    : [{ c: centre.clone().addScaledVector(n, depth), n, r }]
  // the drum: the rim's side, from the back (the wall, or the other face) to the face
  const back = def.twoFaced ? centre.clone().addScaledVector(n, -depth / 2) : centre
  const front = faces[0].c
  const right = n.clone().negate().cross(new THREE.Vector3(0, 1, 0)).normalize()
  const up = new THREE.Vector3(0, 1, 0)
  const R = r * 1.12
  const seg = 32
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2
    const a1 = ((i + 1) / seg) * Math.PI * 2
    const d0 = right.clone().multiplyScalar(Math.sin(a0)).addScaledVector(up, Math.cos(a0))
    const d1 = right.clone().multiplyScalar(Math.sin(a1)).addScaledVector(up, Math.cos(a1))
    const f0 = front.clone().addScaledVector(d0, R)
    const f1 = front.clone().addScaledVector(d1, R)
    const b0 = back.clone().addScaledVector(d0, R)
    const b1 = back.clone().addScaledVector(d1, R)
    const nm = d0.clone().add(d1).normalize()
    b.tri(f0, b1, b0, nm, RIM)
    b.tri(f0, f1, b1, nm, RIM)
  }
  for (const f of faces) {
    disc(b, f, 0, 0, r, R, 0.001, RIM, seg) // the rim's front
    disc(b, f, 0, 0, 0, r, 0, FACE, seg, 1) // the face
    // minute ticks; every fifth longer and wider
    const at = framer(f)
    for (let i = 0; i < 60; i++) {
      const big = i % 5 === 0
      const a = (i / 60) * Math.PI * 2
      const w = (big ? 0.028 : 0.011) * r
      const r0 = (big ? 0.8 : 0.88) * r
      const r1 = 0.95 * r
      const s = Math.sin(a)
      const c = Math.cos(a)
      const p0 = at(s * r0 - c * w, c * r0 + s * w, DEPTH.tick)
      const p1 = at(s * r0 + c * w, c * r0 - s * w, DEPTH.tick)
      const p2 = at(s * r1 + c * w, c * r1 - s * w, DEPTH.tick)
      const p3 = at(s * r1 - c * w, c * r1 + s * w, DEPTH.tick)
      b.tri(p0, p1, p2, f.n, INK, 0.3)
      b.tri(p0, p2, p3, f.n, INK, 0.3)
    }
    // the timetable's dots
    for (const e of TIMETABLE) {
      const a = (e.minute / 60) * Math.PI * 2
      disc(b, f, Math.sin(a) * 0.68 * r, Math.cos(a) * 0.68 * r, 0, 0.065 * r, DEPTH.tick, new THREE.Color(KIND_COLOR[e.kind]), 12, 0.6)
    }
    // the day dial's ring and its fixed pointer (a small triangle over the disc's top)
    disc(b, f, 0, DAY_AT * r, DAY_R * r, (DAY_R + 0.035) * r, DEPTH.tick, INK, 24, 0.3)
    const top = (DAY_AT + DAY_R) * r
    b.tri(at(-0.07 * r, top + 0.05 * r, DEPTH.pointer), at(0, top - 0.08 * r, DEPTH.pointer), at(0.07 * r, top + 0.05 * r, DEPTH.pointer), f.n, RED)
  }
  // the mount
  const t = 0.045 * Math.max(1, r / 0.3)
  if (def.post !== undefined) {
    box(b, new THREE.Vector3(centre.x - t, def.post, centre.z - t), new THREE.Vector3(centre.x + t, centre.y - R, centre.z + t), RIM)
  }
  if (def.rod !== undefined) {
    const s = 0.012
    box(b, new THREE.Vector3(centre.x - s, centre.y + R, centre.z - s), new THREE.Vector3(centre.x + s, def.rod, centre.z + s), RIM)
  }
  return faces
}

/** the moving parts: each vertex's part, its point before turning (x, y about its pivot), and the pivot */
interface Hands {
  geometry: THREE.BufferGeometry
  faces: Face[]
  /** per vertex: part (0 hour, 1 minute, 2 second, 3 the day dial), face, x, y, z, pivot y */
  parts: Float32Array
}
const PART = { hour: 0, minute: 1, second: 2, day: 3, still: 4 }
function handsOf(faces: Face[]): Hands {
  const b = new Builder()
  const parts: number[] = []
  const add = (part: number, fi: number, pts: [number, number][], z: number, pivotY: number, color: THREE.Color, glow = 0) => {
    // a convex fan in the face's plane (its points clockwise as the reader sees them), made upright and turned later
    const f = faces[fi]
    const at = framer(f)
    for (let i = 1; i + 1 < pts.length; i++) {
      const tri = [pts[0], pts[i + 1], pts[i]]
      b.tri(at(tri[0][0], tri[0][1], z), at(tri[1][0], tri[1][1], z), at(tri[2][0], tri[2][1], z), f.n, color, glow)
      for (const [x, y] of tri) parts.push(part, fi, x, y, z, pivotY)
    }
  }
  faces.forEach((f, fi) => {
    const r = f.r
    // the day dial: 60 slices, one a minute, about its own centre
    for (let i = 0; i < 60; i++) {
      const a0 = (i / 60) * Math.PI * 2
      const a1 = ((i + 1) / 60) * Math.PI * 2
      const R = DAY_R * r
      add(PART.day, fi, [[0, 0], [Math.sin(a0) * R, Math.cos(a0) * R], [Math.sin(a1) * R, Math.cos(a1) * R]].map(([x, y]) => [x, y] as [number, number]), DEPTH.dial, DAY_AT * r, new THREE.Color(dayColor(i + 0.5)), 0.6)
    }
    const hand = (part: number, from: number, to: number, w0: number, w1: number, z: number, color: THREE.Color) =>
      add(part, fi, [[-w0 * r, from * r], [-w1 * r, to * r], [w1 * r, to * r], [w0 * r, from * r]], z, 0, color)
    hand(PART.hour, -0.12, 0.5, 0.045, 0.022, DEPTH.hour, INK)
    hand(PART.minute, -0.15, 0.82, 0.032, 0.014, DEPTH.minute, INK)
    hand(PART.second, -0.22, 0.88, 0.009, 0.006, DEPTH.second, RED)
    const cap: [number, number][] = []
    for (let i = 0; i < 10; i++) cap.push([Math.sin((i / 10) * Math.PI * 2) * 0.05 * r, Math.cos((i / 10) * Math.PI * 2) * 0.05 * r])
    add(PART.still, fi, cap, DEPTH.cap, 0, INK)
  })
  const geometry = b.geometry()
  ;(geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage)
  return { geometry, faces, parts: new Float32Array(parts) }
}

/** turn the hands to Japan's time and the day dial to the park's minute */
function setHands(h: Hands, hours: number, minutes: number, seconds: number, parkMinute: number) {
  const pos = h.geometry.getAttribute('position') as THREE.BufferAttribute
  const angles = [
    ((hours % 12) / 12) * Math.PI * 2,
    (minutes / 60) * Math.PI * 2,
    (Math.floor(seconds) / 60) * Math.PI * 2,
    // the dial turns back, so that the slice of this minute is under the fixed pointer at its top
    -(parkMinute / 60) * Math.PI * 2,
    0,
  ]
  const frames = h.faces.map(framer)
  const out = new THREE.Vector3()
  const P = h.parts
  for (let i = 0; i < pos.count; i++) {
    const k = i * 6
    const part = P[k]
    const a = angles[part]
    const c = Math.cos(a)
    const s = Math.sin(a)
    const x = P[k + 2]
    const y = P[k + 3]
    // clockwise by a, as the reader sees it, about (0, pivot y)
    frames[P[k + 1]](x * c + y * s, -x * s + y * c + P[k + 5], P[k + 4], out)
    pos.setXYZ(i, out.x, out.y, out.z)
  }
  pos.needsUpdate = true
}

const lamp = { value: new THREE.Color() }
function clockMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.lamp = lamp
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = glow;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 lamp;\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += lamp * vGlow * vColor.rgb;')
  }
  return m
}

export function Clocks() {
  const built = useMemo(() => {
    const b = new Builder()
    const faces = defs().flatMap((d) => staticClock(b, d))
    return { body: b.geometry(), hands: handsOf(faces), material: clockMaterial(), shown: -1 }
  }, [])
  useEffect(
    () => () => {
      built.body.dispose()
      built.hands.geometry.dispose()
      built.material.dispose()
    },
    [built],
  )
  useFrame(() => {
    lamp.value.copy(LAMP).multiplyScalar(daylight.glow * 0.9)
    const w = wallSeconds()
    const second = Math.floor(w)
    if (second === built.shown) return
    built.shown = second
    const j = japanTime(w)
    setHands(built.hands, j.hours, j.minutes, j.seconds, Math.max(0, daylight.minute))
  })
  return (
    <group name="clocks">
      <mesh name="clocks-body" geometry={built.body} material={built.material} receiveShadow />
      <mesh name="clocks-hands" geometry={built.hands.geometry} material={built.material} receiveShadow frustumCulled={false} />
    </group>
  )
}
