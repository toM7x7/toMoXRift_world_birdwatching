import * as THREE from 'three'
import { DAY_S } from './parkTime'

/**
 * The park's day (design/experience-v2.md §4, B): what the light, the sky, the far hills, the water and the air look
 * like at each minute of the park's hour. One shared state, worked out once a frame (World's <Daylight/>), which the
 * sky, the hills, the water, the ground, the glass and the lights copy from.
 *
 *  - Lights are never added or taken away (every material would be prepared again, and the world would stop for it):
 *    the one sun light is the moon at night, and changes only its colour, strength and direction.
 *  - The shadow light never goes below 12° (a lower sun's shadows run off for ever and the shadow map gets coarse);
 *    the sky, the hills and the colours follow the true sun. It moves every 10 s (a small step nobody sees, rather
 *    than shadow edges that crawl every frame).
 *  - At the two changes of light (the sun setting at :57, the moon going at :60) the light fades to nothing first.
 *  - Never quite dark (a dark headset makes people sick, a dark phone shows nothing): the moonlit night is blue and low
 *    but every shape reads.
 *  - Minute 10 is the design's morning (sun.ts: azimuth 125°, 18° up): the colours there are the grey box's.
 */

type Hex = string
interface Key {
  m: number
  /** top, middle, horizon, and the warm colour of the sun's side and glow */
  sky: [Hex, Hex, Hex, Hex]
  /** how strong the sun's side and glow are */
  warm: number
  /** the moon's disc and glow */
  moon: number
  /** the sun's (at night the moon's) light: colour, strength */
  light: [Hex, number]
  /** the sky light: from above, from below, strength */
  hemi: [Hex, Hex, number]
  /** the air in the park: colour, near, far (m) */
  fog: [Hex, number, number]
  /** the far hills (Mountains.tsx): sun light, its strength, sky light, haze away from and towards the sun, mist, mist amount */
  hills: [Hex, number, Hex, Hex, Hex, Hex, number]
  /** the water's film (looking down) and its sky (looking along it) */
  water: [Hex, Hex]
  /** frost on the ground, 0 … 1 */
  frost: number
  /** the lights in the buildings (glass, the clocks' faces), 0 … 1 */
  glow: number
}

// prettier-ignore
const KEYS: Key[] = [
  // dawn: the sun not yet up, the east pink, mist in the valleys, frost
  { m: 0, sky: ['#1c2c55', '#4b5c8c', '#d9a6a6', '#ff9f87'], warm: 1.2, moon: 0, light: ['#ff9a7a', 0.6], hemi: ['#7f8db8', '#3b3a44', 0.75],
    fog: ['#9a96ad', 25, 420], hills: ['#ff9f80', 0.6, '#5c6890', '#8a8fae', '#d9a2a0', '#b9b4c8', 1.6], water: ['#3c4a63', '#a98f9d'], frost: 1, glow: 0.7 },
  { m: 2.5, sky: ['#2f4f86', '#8496c2', '#f2c2bd', '#ffb39a'], warm: 1.2, moon: 0, light: ['#ffb294', 0.95], hemi: ['#b9c3df', '#5f5a55', 0.8],
    fog: ['#c9c1cf', 30, 600], hills: ['#ffc2a0', 1.0, '#828ead', '#c3c6d8', '#f0c0b4', '#e3dbe3', 1.7], water: ['#5d6f86', '#d7c2c8'], frost: 1, glow: 0.2 },
  // early morning
  { m: 5, sky: ['#4377ba', '#98b6dc', '#ead9d6', '#ffd9b8'], warm: 0.9, moon: 0, light: ['#ffe2c4', 1.5], hemi: ['#dfe6f3', '#756c55', 0.9],
    fog: ['#d6d6de', 70, 1500], hills: ['#ffe0c4', 1.2, '#a6b4cc', '#d3d8e2', '#f3dcca', '#e8e6ec', 1.3], water: ['#71899a', '#c9cfd9'], frost: 0.5, glow: 0 },
  // the design's morning (the grey box's colours)
  { m: 10, sky: ['#4f86c6', '#9ec3e6', '#e4eef5', '#fbe9cf'], warm: 1, moon: 0, light: ['#fff1de', 1.9], hemi: ['#eef4fb', '#7d7356', 0.95],
    fog: ['#d6e1ea', 150, 3000], hills: ['#fff0dc', 1.3, '#b8c9dc', '#d6e1ea', '#f2e4cf', '#e6ecf1', 1], water: ['#7d9dab', '#c9d8e4'], frost: 0, glow: 0 },
  { m: 27, sky: ['#4a82c6', '#9ac0e6', '#e2eef7', '#fdf0dc'], warm: 0.85, moon: 0, light: ['#fff6e8', 2.0], hemi: ['#f0f5fb', '#7f7658', 1.0],
    fog: ['#d8e3ec', 200, 3000], hills: ['#fff4e6', 1.35, '#b8c9dc', '#d7e2eb', '#efe5d6', '#e6ecf1', 0.6], water: ['#7d9fae', '#cad9e6'], frost: 0, glow: 0 },
  // midday: short shadows, the greenhouses at their brightest
  { m: 35, sky: ['#3c78c2', '#93bde8', '#e0edf8', '#fff8ea'], warm: 0.6, moon: 0, light: ['#fffaf2', 2.15], hemi: ['#f3f7fc', '#827a5c', 1.05],
    fog: ['#dae5ee', 250, 3500], hills: ['#fffaf0', 1.4, '#bccde0', '#d8e3ec', '#ece6da', '#e8edf2', 0.3], water: ['#7fa2b2', '#cddcea'], frost: 0, glow: 0 },
  { m: 41, sky: ['#3f7cc2', '#97bde4', '#e6ecf2', '#fdeacc'], warm: 0.8, moon: 0, light: ['#fff2df', 2.0], hemi: ['#f0f3f8', '#80775a', 1.0],
    fog: ['#dbe3ea', 220, 3200], hills: ['#fff0dc', 1.38, '#bac8da', '#d7e0e8', '#f1e3cd', '#e8eaee', 0.4], water: ['#7d9dab', '#d3dce4'], frost: 0, glow: 0 },
  // evening: the west orange, the hills' west faces red
  { m: 47, sky: ['#3f6eae', '#a4b7d4', '#f2d6b8', '#ffc488'], warm: 1.2, moon: 0, light: ['#ffd29a', 1.75], hemi: ['#e3dcd6', '#75634c', 0.9],
    fog: ['#e0d2c4', 150, 2500], hills: ['#ffc890', 1.35, '#b0b4c8', '#d2d4dc', '#f5d2b0', '#e8ddd4', 0.6], water: ['#7a8f9a', '#e4d2c0'], frost: 0, glow: 0 },
  { m: 53.5, sky: ['#2c4c86', '#8e8fb0', '#f5b98a', '#ff8c4a'], warm: 1.5, moon: 0, light: ['#ff9c5c', 1.25], hemi: ['#c9b9bd', '#5e4c42', 0.8],
    fog: ['#c9a898', 120, 2000], hills: ['#ff8a5a', 1.3, '#8c8aa8', '#a9a3b8', '#f0a878', '#cdb8b4', 0.8], water: ['#5f6c80', '#e3ad8a'], frost: 0, glow: 0.2 },
  // dusk
  { m: 56.5, sky: ['#18264f', '#45507a', '#b27b72', '#e0663c'], warm: 1.3, moon: 0.3, light: ['#ff7a4a', 0.6], hemi: ['#8590b4', '#3a3640', 0.95],
    fog: ['#5a5670', 80, 1200], hills: ['#d86a4a', 0.8, '#4c5478', '#4d5272', '#9a6a62', '#6a6a84', 0.9], water: ['#2e3850', '#8a6a6a'], frost: 0.1, glow: 0.7 },
  // the moonlit night (3 minutes): blue, low, every shape still reads; the buildings lit
  { m: 57.6, sky: ['#0b1530', '#16264a', '#2a3d63', '#8f9fc8'], warm: 0.15, moon: 1, light: ['#b8c8ee', 1.1], hemi: ['#5a73a3', '#2a3140', 0.95],
    fog: ['#1d2a44', 60, 900], hills: ['#8ea6d8', 0.55, '#2c3d63', '#22324f', '#26365a', '#34466a', 0.8], water: ['#1a2638', '#2e4166'], frost: 0.5, glow: 1 },
  { m: 59.3, sky: ['#0b1530', '#16264a', '#2a3d63', '#8f9fc8'], warm: 0.1, moon: 1, light: ['#b8c8ee', 1.1], hemi: ['#5a73a3', '#2a3140', 0.95],
    fog: ['#1d2a44', 60, 900], hills: ['#8ea6d8', 0.55, '#2c3d63', '#22324f', '#26365a', '#34466a', 1.0], water: ['#1a2638', '#2e4166'], frost: 0.8, glow: 1 },
]

/** the true sun's way through the day: minute, azimuth (from north, clockwise), height (degrees); under the horizon at night */
// prettier-ignore
const SUN: [number, number, number][] = [
  [0, 108, -1], [2.5, 113, 5], [5, 119, 11], [10, 125, 18], [28, 128, 26], [34, 172, 33], [38, 192, 33],
  [44, 230, 14], [50, 236, 8], [56.5, 241, 1], [57.5, 244, -3], [58.75, 300, -14], [60, 468, -1],
]
const MOON_AZ = 180
const MOON_EL = 40
/** the moon's minutes: from the sun setting to the hour */
const MOON_FROM = 57
const SHADOW_MIN_EL = 12
const LIGHT_STEP_S = 10

const C = (h: Hex) => new THREE.Color(h)
interface Parsed {
  m: number
  sky: THREE.Color[]
  warm: number
  moon: number
  light: THREE.Color
  lightI: number
  hemi: THREE.Color[]
  hemiI: number
  fog: THREE.Color
  fogNear: number
  fogFar: number
  hills: THREE.Color[]
  hillsSun: number
  mist: number
  water: THREE.Color[]
  frost: number
  glow: number
}
const PARSED: Parsed[] = KEYS.map((k) => ({
  m: k.m,
  sky: k.sky.map(C),
  warm: k.warm,
  moon: k.moon,
  light: C(k.light[0]),
  lightI: k.light[1],
  hemi: [C(k.hemi[0]), C(k.hemi[1])],
  hemiI: k.hemi[2],
  fog: C(k.fog[0]),
  fogNear: k.fog[1],
  fogFar: k.fog[2],
  hills: [C(k.hills[0]), C(k.hills[2]), C(k.hills[3]), C(k.hills[4]), C(k.hills[5])],
  hillsSun: k.hills[1],
  mist: k.hills[6],
  water: k.water.map(C),
  frost: k.frost,
  glow: k.glow,
}))
// the hour wraps: after the last key comes the first, at minute 60
PARSED.push({ ...PARSED[0], m: 60 })

const color = () => new THREE.Color()
/** what the park looks like now (updateDaylight writes it) */
export const daylight = {
  /** minutes into the park's hour */
  minute: -1,
  /** towards the true sun (under the horizon at night) */
  sunDir: new THREE.Vector3(),
  /** towards the moon */
  moonDir: new THREE.Vector3(),
  /** towards what lights the far hills: the true sun by day, the moon at night */
  litDir: new THREE.Vector3(),
  /** the sun light's direction (the moon's at night): never below 12°, moved every 10 s */
  lightDir: new THREE.Vector3(),
  /** the light's step (changes when lightDir moves) */
  lightStep: -1,
  sky: { top: color(), mid: color(), horizon: color(), warm: color(), warmAmount: 1, moon: 0 },
  light: { color: color(), intensity: 1 },
  hemi: { sky: color(), ground: color(), intensity: 1 },
  fog: { color: color(), near: 150, far: 3000 },
  hills: { sun: color(), sky: color(), hazeCool: color(), hazeWarm: color(), mist: color(), mistAmount: 1 },
  water: { near: color(), far: color() },
  frost: 0,
  glow: 0,
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const toDir = (out: THREE.Vector3, azDeg: number, elDeg: number) => {
  const az = (azDeg * Math.PI) / 180
  const el = (elDeg * Math.PI) / 180
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
}
function sunAt(m: number): [number, number] {
  let i = 0
  while (i < SUN.length - 2 && SUN[i + 1][0] <= m) i++
  const [m0, a0, e0] = SUN[i]
  const [m1, a1, e1] = SUN[i + 1]
  const u = Math.min(1, Math.max(0, (m - m0) / (m1 - m0)))
  return [a0 + (a1 - a0) * u, e0 + (e1 - e0) * u]
}
toDir(daylight.moonDir, MOON_AZ, MOON_EL)

/** work out the park at `seconds` into its day (0 … 3600) */
export function updateDaylight(seconds: number) {
  const s = ((seconds % DAY_S) + DAY_S) % DAY_S
  const m = s / 60
  const d = daylight
  d.minute = m
  let i = 0
  while (i < PARSED.length - 2 && PARSED[i + 1].m <= m) i++
  const a = PARSED[i]
  const b = PARSED[i + 1]
  const u = Math.min(1, Math.max(0, (m - a.m) / (b.m - a.m)))
  const mix = (x: number, y: number) => x + (y - x) * u
  d.sky.top.lerpColors(a.sky[0], b.sky[0], u)
  d.sky.mid.lerpColors(a.sky[1], b.sky[1], u)
  d.sky.horizon.lerpColors(a.sky[2], b.sky[2], u)
  d.sky.warm.lerpColors(a.sky[3], b.sky[3], u)
  d.sky.warmAmount = mix(a.warm, b.warm)
  d.sky.moon = mix(a.moon, b.moon)
  // the light fades to nothing where it changes from the sun to the moon (:57) and back (:60)
  const fade = Math.min(ss(0, 0.45, Math.abs(m - MOON_FROM)), ss(0, 0.6, Math.min(m, 60 - m)))
  d.light.color.lerpColors(a.light, b.light, u)
  d.light.intensity = mix(a.lightI, b.lightI) * fade
  d.hemi.sky.lerpColors(a.hemi[0], b.hemi[0], u)
  d.hemi.ground.lerpColors(a.hemi[1], b.hemi[1], u)
  d.hemi.intensity = mix(a.hemiI, b.hemiI)
  d.fog.color.lerpColors(a.fog, b.fog, u)
  d.fog.near = mix(a.fogNear, b.fogNear)
  d.fog.far = mix(a.fogFar, b.fogFar)
  d.hills.sun.lerpColors(a.hills[0], b.hills[0], u).multiplyScalar(mix(a.hillsSun, b.hillsSun))
  d.hills.sky.lerpColors(a.hills[1], b.hills[1], u).multiplyScalar(0.42)
  d.hills.hazeCool.lerpColors(a.hills[2], b.hills[2], u)
  d.hills.hazeWarm.lerpColors(a.hills[3], b.hills[3], u)
  d.hills.mist.lerpColors(a.hills[4], b.hills[4], u)
  d.hills.mistAmount = mix(a.mist, b.mist)
  d.water.near.lerpColors(a.water[0], b.water[0], u)
  d.water.far.lerpColors(a.water[1], b.water[1], u)
  d.frost = mix(a.frost, b.frost)
  d.glow = mix(a.glow, b.glow)

  const [az, el] = sunAt(m)
  toDir(d.sunDir, az, el)
  const night = m >= MOON_FROM
  d.litDir.copy(night ? d.moonDir : d.sunDir)
  // the shadow light: on a 10 s step, never below 12°
  const step = Math.floor(s / LIGHT_STEP_S)
  if (step !== d.lightStep) {
    d.lightStep = step
    const ms = (step * LIGHT_STEP_S) / 60
    if (ms >= MOON_FROM) toDir(d.lightDir, MOON_AZ, MOON_EL)
    else {
      const [la, le] = sunAt(ms)
      toDir(d.lightDir, la, Math.max(SHADOW_MIN_EL, le))
    }
  }
}
