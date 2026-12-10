import { useFrame } from '@react-three/fiber'
import { CuboidCollider, HeightfieldCollider } from '@react-three/rapier'
import { useXRift } from '@xrift/world-components'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { daylight } from '../daylight'
import { COARSE, COARSE_NX, COARSE_NZ, FINE, FINE_NX, FINE_NZ, HOLE_BIT, LAYOUT, PATH_MAX, PATH_SHIFT, SURF, heightfieldOf, loadGround, type GroundGrid } from './ground'

/**
 * The ground of the park, grey-box (design/structure-v2.md §2, §8). One mesh, one draw call, nothing per frame.
 *
 *  - The heights come baked (public/ground.bin, scripts/bake-ground.ts): the fine grid, 0.5 m over the park box
 *    (x -64..80, z -52..64), and the coarse grid, 4 m out to ±220 m, where the far terrain's fields begin (Mountains.tsx).
 *  - Where a 1 m block of the fine grid is flat (its 9 points within 1 cm of the plane of its corners, one surface kind,
 *    no hole) it is drawn as 2 triangles instead of 8; the points on such a block's edges are put on the edge's line, so
 *    there is no crack against a finer neighbour. The park's border is put on the coarse grid's lines the same way, and
 *    the coarse cells share the border's vertices.
 *  - Cells wholly inside a hole (holeAt: the kingfisher's pool, the penguins' cove) are left out; those pieces bring their own ground.
 *  - Colours by surface kind (baked) and by slope: steeper than 1:1.5 is stone (the terrace walls, the cut banks, the rock cliffs).
 *  - Collider: a Rapier heightfield of the same fine heights (holes filled), and a coarse one for the surroundings whose
 *    points inside the park are sunk out of the way. Until the file is read, a small pad holds whoever spawns.
 *  - No cast shadow (a second pass over the whole ground; the sun at 18° keeps the scarp's shadow on the scarp anyway).
 */

const TOL = 0.01
/** steeper than this is stone: a little over 1:1.5, so that the 1:1.5 sides of the pads and mounds stay grass */
const STEEP = 0.75

const C = (hex: string) => new THREE.Color(hex)
const COL = {
  grassLow: C('#b7bf7a'),
  grassHigh: C('#9cbb6e'),
  forest: C('#8b9460'),
  path: C('#ead9ae'),
  mud: C('#9c8b72'),
  snow: C('#e8edf1'),
  lakeBed: C('#a59f88'),
  swampMud: C('#ad8458'),
  floorB: C('#928c64'),
  rock: C('#aaa7a1'),
  /** the far terrain's winter fields (Mountains.tsx): the coarse ground fades to it at its edge */
  field: C('#8b8f6a'),
}
const tmp = new THREE.Color()
/** the kinds' colours as numbers (linear), by SURF value; grass is the lowland's */
const PALETTE = [COL.grassLow, COL.path, COL.mud, COL.snow, COL.lakeBed, COL.swampMud, COL.floorB, COL.forest, COL.rock].flatMap((c) => [c.r, c.g, c.b])
const GRASS_UP = [COL.grassHigh.r - COL.grassLow.r, COL.grassHigh.g - COL.grassLow.g, COL.grassHigh.b - COL.grassLow.b]

function colourOf(kind: number, h: number, out: THREE.Color) {
  out.setRGB(PALETTE[kind * 3], PALETTE[kind * 3 + 1], PALETTE[kind * 3 + 2])
  // the lowland's dry grass to the terrace's greener grass, by height
  if (kind === SURF.grass) out.lerp(COL.grassHigh, THREE.MathUtils.clamp((h - 0.3) / 2.2, 0, 1))
  return out
}

export const groundStats = { vertices: 0, triangles: 0, fineTriangles: 0, coarseTriangles: 0, mergedBlocks: 0, blocks: 0, buildMs: 0 }

interface Built {
  geometry: THREE.BufferGeometry
  /** the fine heights as drawn (the border on the coarse lines) */
  h: Float32Array
}

function buildGround(g: GroundGrid): Built {
  const t0 = performance.now()
  const NX = FINE_NX
  const NZ = FINE_NZ
  const S = FINE.step
  const nf = NX * NZ
  const H = g.h.slice()
  const R = Math.round(COARSE.step / S)

  /** put the border's values on the straight lines between the coarse grid's points (every R-th fine point) */
  const snapBorder = (a: Float32Array, stride: number) => {
    const line = (n: number, at: (t: number) => number) => {
      for (let t = 0; t < n; t++) {
        const r = t % R
        if (!r) continue
        const p = at(t - r) * stride
        const q = at(t - r + R) * stride
        const k = at(t) * stride
        for (let c = 0; c < stride; c++) a[k + c] = a[p + c] + ((a[q + c] - a[p + c]) * r) / R
      }
    }
    line(NX, (t) => t)
    line(NX, (t) => t + (NZ - 1) * NX)
    line(NZ, (t) => t * NX)
    line(NZ, (t) => NX - 1 + t * NX)
  }
  snapBorder(H, 1)

  // ---- kind (with the steep faces), colour and normal of every fine point ----
  const kind = new Uint8Array(nf)
  /** kind and path share: a flat block must have one look */
  const look = new Uint8Array(nf)
  const pos = new Float32Array(nf * 3)
  const col = new Float32Array(nf * 3)
  const nrm = new Float32Array(nf * 3)
  for (let j = 0, k = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++, k++) {
      const h = H[k]
      const w = H[i > 0 ? k - 1 : k]
      const e = H[i < NX - 1 ? k + 1 : k]
      const n = H[j > 0 ? k - NX : k]
      const s = H[j < NZ - 1 ? k + NX : k]
      const steep = Math.max(Math.abs(h - w), Math.abs(e - h), Math.abs(h - n), Math.abs(s - h)) / S > STEEP
      const base = g.surf[k] & 15
      // a steep face is stone, but not under water or on the snow (the banks of the channels stay mud)
      kind[k] = steep && base !== SURF.mud && base !== SURF.lakeBed && base !== SURF.snow && base !== SURF.swampMud ? SURF.rock : base
      const gx = (e - w) / ((i > 0 ? S : 0) + (i < NX - 1 ? S : 0))
      const gz = (s - n) / ((j > 0 ? S : 0) + (j < NZ - 1 ? S : 0))
      const l = 1 / Math.sqrt(gx * gx + 1 + gz * gz)
      pos[k * 3] = FINE.x0 + i * S
      pos[k * 3 + 1] = h
      pos[k * 3 + 2] = FINE.z0 + j * S
      nrm[k * 3] = -gx * l
      nrm[k * 3 + 1] = l
      nrm[k * 3 + 2] = -gz * l
      // colour: the kind's (grass turns greener with height), with the path's share over it
      const kd = kind[k]
      const path = kd === SURF.rock ? 0 : (g.surf[k] >> PATH_SHIFT) & PATH_MAX
      look[k] = kd | (path << PATH_SHIFT)
      const up = kd === SURF.grass ? (h <= 0.3 ? 0 : h >= 2.5 ? 1 : (h - 0.3) / 2.2) : 0
      const pw = path / PATH_MAX
      for (let c = 0; c < 3; c++) {
        const v = PALETTE[kd * 3 + c] + GRASS_UP[c] * up
        col[k * 3 + c] = v + (PALETTE[SURF.path * 3 + c] - v) * pw
      }
    }
  }
  snapBorder(col, 3)
  snapBorder(nrm, 3)

  // ---- flat 1 m blocks ----
  const BX = (NX - 1) / 2
  const BZ = (NZ - 1) / 2
  const merged = new Uint8Array(BX * BZ)
  let mergedCount = 0
  for (let bj = 0; bj < BZ; bj++) {
    for (let bi = 0; bi < BX; bi++) {
      const k00 = bi * 2 + bj * 2 * NX
      const k0 = look[k00]
      let ok = true
      for (let dj = 0; dj < 3 && ok; dj++) for (let di = 0; di < 3; di++) {
        const k = k00 + di + dj * NX
        if (look[k] !== k0 || g.surf[k] & HOLE_BIT) {
          ok = false
          break
        }
      }
      if (!ok) continue
      const a = H[k00]
      const b = H[k00 + 2]
      const c = H[k00 + 2 * NX]
      const d = H[k00 + 2 + 2 * NX]
      if (
        Math.abs(H[k00 + 1] - (a + b) / 2) > TOL ||
        Math.abs(H[k00 + NX] - (a + c) / 2) > TOL ||
        Math.abs(H[k00 + 2 + NX] - (b + d) / 2) > TOL ||
        Math.abs(H[k00 + 1 + 2 * NX] - (c + d) / 2) > TOL ||
        Math.abs(H[k00 + 1 + NX] - (b + c) / 2) > TOL ||
        Math.abs(H[k00 + 1 + NX] - (a + d) / 2) > TOL
      )
        continue
      merged[bi + bj * BX] = 1
      mergedCount++
    }
  }
  // the points in the middle of a flat block's edges go onto the edge's line (height, colour, normal)
  const mid = (k: number, p: number, q: number) => {
    for (let c = 0; c < 3; c++) {
      col[k * 3 + c] = (col[p * 3 + c] + col[q * 3 + c]) / 2
      nrm[k * 3 + c] = (nrm[p * 3 + c] + nrm[q * 3 + c]) / 2
    }
    pos[k * 3 + 1] = (pos[p * 3 + 1] + pos[q * 3 + 1]) / 2
  }
  for (let bj = 0; bj < BZ; bj++) {
    for (let bi = 0; bi < BX; bi++) {
      if (!merged[bi + bj * BX]) continue
      const k00 = bi * 2 + bj * 2 * NX
      mid(k00 + 1, k00, k00 + 2)
      mid(k00 + NX, k00, k00 + 2 * NX)
      mid(k00 + 2 + NX, k00 + 2, k00 + 2 + 2 * NX)
      mid(k00 + 1 + 2 * NX, k00 + 2 * NX, k00 + 2 + 2 * NX)
    }
  }

  // ---- triangles: a cell's diagonal runs from (x+1, z) to (x, z+1), as Rapier's heightfield cuts it ----
  const index = new Uint32Array(((NX - 1) * (NZ - 1) + (COARSE_NX - 1) * (COARSE_NZ - 1)) * 6)
  let ni = 0
  const quad = (k00: number, k10: number, k01: number, k11: number) => {
    index[ni++] = k00
    index[ni++] = k01
    index[ni++] = k10
    index[ni++] = k10
    index[ni++] = k01
    index[ni++] = k11
  }
  for (let bj = 0; bj < BZ; bj++) {
    for (let bi = 0; bi < BX; bi++) {
      const k00 = bi * 2 + bj * 2 * NX
      if (merged[bi + bj * BX]) {
        quad(k00, k00 + 2, k00 + 2 * NX, k00 + 2 + 2 * NX)
        continue
      }
      for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
        const k = k00 + di + dj * NX
        if (g.surf[k] & g.surf[k + 1] & g.surf[k + NX] & g.surf[k + NX + 1] & HOLE_BIT) continue
        quad(k, k + 1, k + NX, k + NX + 1)
      }
    }
  }
  const fineTris = ni / 3

  // ---- the coarse grid around the park: its points on the park's border are the fine grid's own ----
  const CX = COARSE_NX
  const CZ = COARSE_NZ
  const CS = COARSE.step
  const ci0 = Math.round((FINE.x0 - COARSE.x0) / CS)
  const ci1 = Math.round((FINE.x1 - COARSE.x0) / CS)
  const cj0 = Math.round((FINE.z0 - COARSE.z0) / CS)
  const cj1 = Math.round((FINE.z1 - COARSE.z0) / CS)
  const cPos: number[] = []
  const cCol: number[] = []
  const cNrm: number[] = []
  const cIndex = new Int32Array(CX * CZ).fill(-1)
  const vertexOf = (i: number, j: number) => {
    const k = i + j * CX
    if (cIndex[k] >= 0) return cIndex[k]
    if (i >= ci0 && i <= ci1 && j >= cj0 && j <= cj1) return (cIndex[k] = (i - ci0) * R + (j - cj0) * R * NX)
    const x = COARSE.x0 + i * CS
    const z = COARSE.z0 + j * CS
    const h = g.coarseH[k]
    const gx = (g.coarseH[i < CX - 1 ? k + 1 : k] - g.coarseH[i > 0 ? k - 1 : k]) / ((i > 0 ? CS : 0) + (i < CX - 1 ? CS : 0))
    const gz = (g.coarseH[j < CZ - 1 ? k + CX : k] - g.coarseH[j > 0 ? k - CX : k]) / ((j > 0 ? CS : 0) + (j < CZ - 1 ? CS : 0))
    const l = 1 / Math.sqrt(gx * gx + 1 + gz * gz)
    cPos.push(x, h, z)
    cNrm.push(-gx * l, l, -gz * l)
    colourOf(Math.hypot(gx, gz) > STEEP ? SURF.rock : g.coarseSurf[k] & 15, h, tmp)
    tmp.lerp(COL.path, ((g.coarseSurf[k] >> PATH_SHIFT) & PATH_MAX) / PATH_MAX)
    // toward the edge the ground takes the colour of the far fields (not the lake's bed: the water covers it)
    if ((g.coarseSurf[k] & 15) !== SURF.lakeBed) tmp.lerp(COL.field, THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), 110, 200))
    cCol.push(tmp.r, tmp.g, tmp.b)
    return (cIndex[k] = nf + cPos.length / 3 - 1)
  }
  for (let j = 0; j < CZ - 1; j++) {
    for (let i = 0; i < CX - 1; i++) {
      if (i >= ci0 && i < ci1 && j >= cj0 && j < cj1) continue
      quad(vertexOf(i, j), vertexOf(i + 1, j), vertexOf(i, j + 1), vertexOf(i + 1, j + 1))
    }
  }

  // ---- only the points in use ----
  const total = nf + cPos.length / 3
  const remap = new Int32Array(total).fill(-1)
  let count = 0
  for (let t = 0; t < ni; t++) if (remap[index[t]] < 0) remap[index[t]] = count++
  const P = new Float32Array(count * 3)
  const N = new Float32Array(count * 3)
  const Cc = new Float32Array(count * 3)
  for (let k = 0; k < nf; k++) {
    const r = remap[k] * 3
    if (r < 0) continue
    const o = k * 3
    P[r] = pos[o]
    P[r + 1] = pos[o + 1]
    P[r + 2] = pos[o + 2]
    N[r] = nrm[o]
    N[r + 1] = nrm[o + 1]
    N[r + 2] = nrm[o + 2]
    Cc[r] = col[o]
    Cc[r + 1] = col[o + 1]
    Cc[r + 2] = col[o + 2]
  }
  for (let k = nf; k < total; k++) {
    const r = remap[k] * 3
    if (r < 0) continue
    const o = (k - nf) * 3
    for (let c = 0; c < 3; c++) {
      P[r + c] = cPos[o + c]
      N[r + c] = cNrm[o + c]
      Cc[r + c] = cCol[o + c]
    }
  }
  const I = new Uint32Array(ni)
  for (let t = 0; t < ni; t++) I[t] = remap[index[t]]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(P, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(N, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(Cc, 3))
  geometry.setIndex(new THREE.BufferAttribute(I, 1))
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  Object.assign(groundStats, {
    vertices: count,
    triangles: ni / 3,
    fineTriangles: fineTris,
    coarseTriangles: ni / 3 - fineTris,
    mergedBlocks: mergedCount,
    blocks: BX * BZ,
    buildMs: performance.now() - t0,
  })
  return { geometry, h: H }
}

/**
 * Frost (design/experience-v2.md §4): at dawn the whole ground is a little white, evenly (where the sun has been would
 * need the ground to know the shadows: too heavy). One number for every vertex, from daylight.ts.
 */
const frost = { value: 0 }
function frosted(m: THREE.MeshLambertMaterial) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.frost = frost
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float frost;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.74), frost * 0.4);',
      )
  }
  return m
}

/** the surroundings' collider: the coarse grid, its points inside the park sunk below the fine ground */
function outerHeights(g: GroundGrid) {
  const h = g.coarseH.slice()
  for (let j = 0; j < COARSE_NZ; j++) {
    for (let i = 0; i < COARSE_NX; i++) {
      const x = COARSE.x0 + i * COARSE.step
      const z = COARSE.z0 + j * COARSE.step
      if (x > FINE.x0 && x < FINE.x1 && z > FINE.z0 && z < FINE.z1) h[i + j * COARSE_NX] -= 12
    }
  }
  return h
}

const SPAWN_AT = LAYOUT as unknown as { spawn: { at: [number, number]; y: number } }

export function Terrain() {
  const { baseUrl } = useXRift()
  const [grid, setGrid] = useState<GroundGrid | null>(null)
  useEffect(() => {
    let gone = false
    loadGround(baseUrl)
      .then((g) => {
        if (!gone) setGrid(g)
      })
      .catch((e) => console.error('bird-watching: ground', e))
    return () => {
      gone = true
    }
  }, [baseUrl])
  const built = useMemo(() => (grid ? buildGround(grid) : null), [grid])
  useEffect(() => () => built?.geometry.dispose(), [built])
  const colliders = useMemo(() => {
    if (!grid || !built) return null
    return { fine: heightfieldOf(built.h, FINE_NX, FINE_NZ, FINE), outer: heightfieldOf(outerHeights(grid), COARSE_NX, COARSE_NZ, COARSE) }
  }, [grid, built])
  const material = useMemo(() => frosted(new THREE.MeshLambertMaterial({ vertexColors: true })), [])
  useEffect(() => () => material.dispose(), [material])
  useFrame(() => {
    frost.value = daylight.frost
  })

  if (!built || !colliders) {
    // the file is still on its way: hold whoever spawns at the entrance
    const s = SPAWN_AT.spawn
    return <CuboidCollider args={[1, 0.1, 1]} position={[s.at[0], s.y - 0.1, s.at[1]]} />
  }
  const { fine, outer } = colliders
  return (
    <>
      <mesh name="terrain" geometry={built.geometry} material={material} receiveShadow />
      <HeightfieldCollider args={[fine.rows, fine.cols, fine.heights as unknown as number[], fine.scale]} position={fine.position} />
      <HeightfieldCollider args={[outer.rows, outer.cols, outer.heights as unknown as number[], outer.scale]} position={outer.position} />
    </>
  )
}
