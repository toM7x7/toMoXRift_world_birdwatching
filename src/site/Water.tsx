import { useFrame } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { daylight } from '../daylight'
import { COARSE, FINE, FINE_NX, FINE_NZ, HOLE_BIT, LEVELS, isLake, loadGround, type GroundGrid } from './ground'

/**
 * All the water of the park, grey-box (design/structure-v2.md §1, §2): one mesh, one draw call, nothing per frame.
 *
 *  - On the ground's fine grid (public/ground.bin, baked waterSurface()): the wetland's sheet, the channels with their
 *    sloping surfaces, the valley brook, the snow marsh, the warm swamps, greenhouse B's pool and brook, the lake's near part.
 *    A cell is drawn when one of its corners is under water. Its dry corners take the water's level too, but never
 *    above 5 cm under the ground there: the sheet runs into the bank, and the ground hides the rest (same triangles
 *    as the ground, so the shoreline is where the two planes meet).
 *  - Flat 1 m blocks are 2 triangles instead of 8, as in Terrain.tsx.
 *  - The lake beyond the grid: one level sheet at -0.4 out to the coarse ground's edge (the design's sheet is
 *    x -90..100, z -210..-29; terrain.py digs the lake's bed further west, so the sheet goes as far as the ground does;
 *    where the ground is land it lies under it). Along the grid's north edge it is cut into the grid's own steps.
 *  - No holes' water (the kingfisher's pool and the penguins' cove bring their own).
 *  - Material: no light, no waves; its two colours follow the park's time (daylight.ts: the film darkens at night, the
 *    sky it shows is the dawn's pink, the evening's orange, the night's blue). Looking down, a thin blue-grey film (the beds show through);
 *    toward grazing angles it turns into the far terrain's lake colour (Mountains.tsx '#c9d8e4') and opaque,
 *    so the lake meets the far lake at the horizon.
 */

const DRY_UNDER = 0.05

export const waterStats = { vertices: 0, triangles: 0, buildMs: 0 }

function buildWater(g: GroundGrid): THREE.BufferGeometry {
  const t0 = performance.now()
  const NX = FINE_NX
  const NZ = FINE_NZ
  const S = FINE.step
  const nf = NX * NZ
  const H = g.h
  const W = g.water
  const wet = (k: number) => W[k] > H[k] // false for NaN

  // ---- which cells ----
  const cell = new Uint8Array(nf) // by the cell's (x, z) corner
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const k = i + j * NX
      if (g.surf[k] & g.surf[k + 1] & g.surf[k + NX] & g.surf[k + NX + 1] & HOLE_BIT) continue
      if (wet(k) || wet(k + 1) || wet(k + NX) || wet(k + NX + 1)) cell[k] = 1
    }
  }
  // ---- the level at a point: the water's own; for a point outside the water system the lowest within 2 steps.
  // Dry points go under the ground (the sheet runs into the bank and the ground hides it) ----
  const Y = new Float32Array(nf).fill(NaN)
  const level = (k: number) => {
    if (!Number.isNaN(Y[k])) return
    let y = W[k]
    if (Number.isNaN(y)) {
      const i = k % NX
      const j = (k - i) / NX
      y = Infinity
      for (let jj = Math.max(0, j - 2); jj <= Math.min(NZ - 1, j + 2); jj++)
        for (let ii = Math.max(0, i - 2); ii <= Math.min(NX - 1, i + 2); ii++) {
          const v = W[ii + jj * NX]
          if (v < y) y = v
        }
      y = Math.min(y, H[k] - DRY_UNDER)
    } else if (!wet(k)) y = Math.min(y, H[k] - 0.01)
    Y[k] = y
  }
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const k = i + j * NX
      if (!cell[k]) continue
      level(k)
      level(k + 1)
      level(k + NX)
      level(k + NX + 1)
    }
  }

  // ---- triangles (the ground's diagonal) ----
  const index: number[] = []
  const quad = (k00: number, k10: number, k01: number, k11: number) => index.push(k00, k01, k10, k10, k01, k11)
  const BX = (NX - 1) / 2
  const BZ = (NZ - 1) / 2
  for (let bj = 0; bj < BZ; bj++) {
    for (let bi = 0; bi < BX; bi++) {
      const k00 = bi * 2 + bj * 2 * NX
      if (cell[k00] && cell[k00 + 1] && cell[k00 + NX] && cell[k00 + NX + 1]) {
        const y = Y[k00]
        let flat = true
        for (let dj = 0; dj < 3 && flat; dj++) for (let di = 0; di < 3; di++) if (!(Math.abs(Y[k00 + di + dj * NX] - y) <= 1e-4)) flat = false
        if (flat) {
          quad(k00, k00 + 2, k00 + 2 * NX, k00 + 2 + 2 * NX)
          continue
        }
      }
      for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
        const k = k00 + di + dj * NX
        if (cell[k]) quad(k, k + 1, k + NX, k + NX + 1)
      }
    }
  }
  const remap = new Int32Array(nf).fill(-1)
  const P: number[] = []
  const I: number[] = []
  for (const k of index) {
    if (remap[k] < 0) {
      remap[k] = P.length / 3
      P.push(FINE.x0 + (k % NX) * S, Y[k], FINE.z0 + Math.floor(k / NX) * S)
    }
    I.push(remap[k])
  }

  // ---- the lake beyond the grid ----
  const y = LEVELS.lakeWater
  const sheet = (x0: number, x1: number, z0: number, z1: number) => {
    const o = P.length / 3
    P.push(x0, y, z0, x1, y, z0, x0, y, z1, x1, y, z1)
    I.push(o, o + 2, o + 1, o + 1, o + 2, o + 3)
  }
  // Only where the lake is (terrain.py p: it opens like a fan, with land on both sides): the coarse ground's 4 m
  // cells outside the grid that touch the lake, each row's run as one strip. A sheet under the land would flicker
  // against it from afar (the depth buffer cannot part 0.4 m at 200 m). Both meshes lie in the plane y = -0.4 where
  // they meet, so their edges need not share points.
  const C = COARSE.step
  const ncx = Math.round((COARSE.x1 - COARSE.x0) / C)
  const ncz = Math.round((COARSE.z1 - COARSE.z0) / C)
  const lake = isLake
  for (let j = 0; j < ncz; j++) {
    const z0 = COARSE.z0 + j * C, z1 = z0 + C
    let run = -1
    for (let i = 0; i <= ncx; i++) {
      const x0 = COARSE.x0 + i * C, x1 = x0 + C
      const inGrid = x0 >= FINE.x0 && x1 <= FINE.x1 && z0 >= FINE.z0 && z1 <= FINE.z1
      const wet = i < ncx && !inGrid &&
        (lake(x0, z0) || lake(x1, z0) || lake(x0, z1) || lake(x1, z1) || lake(x0 + C / 2, z0 + C / 2))
      if (wet && run < 0) run = i
      if (!wet && run >= 0) {
        sheet(COARSE.x0 + run * C, x0, z0, z1)
        run = -1
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3))
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1))
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  Object.assign(waterStats, { vertices: P.length / 3, triangles: I.length / 3, buildMs: performance.now() - t0 })
  return geometry
}

const vertexShader = /* glsl */ `
  #include <fog_pars_vertex>
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`

const fragmentShader = /* glsl */ `
  precision highp float;
  #include <fog_pars_fragment>
  uniform vec3 near;
  uniform vec3 far;
  varying vec3 vWorld;
  void main() {
    // the surface is level: how steeply the eye looks down on it
    float down = abs(normalize(cameraPosition - vWorld).y);
    float graze = pow(1.0 - down, 3.0);
    gl_FragColor = vec4(mix(near, far, graze), mix(0.42, 1.0, smoothstep(0.0, 0.85, graze)));
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`

export function Water() {
  const { baseUrl } = useXRift()
  const [grid, setGrid] = useState<GroundGrid | null>(null)
  useEffect(() => {
    let gone = false
    loadGround(baseUrl)
      .then((g) => {
        if (!gone) setGrid(g)
      })
      .catch(() => {}) // Terrain reports it
    return () => {
      gone = true
    }
  }, [baseUrl])
  const geometry = useMemo(() => (grid ? buildWater(grid) : null), [grid])
  useEffect(() => () => geometry?.dispose(), [geometry])
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        // far away the depth buffer cannot tell the 5 cm of the wetland's sheet from its bed: the water wins
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -3,
        // the scene's air too (the dawn's mist lies on the water as on the ground)
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          { near: { value: new THREE.Color('#7d9dab') }, far: { value: new THREE.Color('#c9d8e4') } },
        ]),
        vertexShader,
        fragmentShader,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  useFrame(() => {
    material.uniforms.near.value.copy(daylight.water.near)
    material.uniforms.far.value.copy(daylight.water.far)
  })
  if (!geometry) return null
  return <mesh name="water" geometry={geometry} material={material} renderOrder={1} />
}
