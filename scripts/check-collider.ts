// The Rapier heightfield of the park (the layout of rows, columns and scale in heightfieldOf) against height(), in Node:
// rays straight down at random points, and the time to build the collider.
//   npx --no-install tsx scripts/check-collider.ts
import RAPIER from '@dimforge/rapier3d-compat'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FINE, FINE_NX, FINE_NZ, height, heightfieldOf, readGround } from '../src/site/ground'

await RAPIER.init()
const bin = readFileSync(join(import.meta.dirname, '..', 'public', 'ground.bin'))
const g = readGround(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer)!
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
const t0 = performance.now()
const f = heightfieldOf(g.h, FINE_NX, FINE_NZ, FINE)
const t1 = performance.now()
world.createCollider(RAPIER.ColliderDesc.heightfield(f.rows, f.cols, f.heights, f.scale).setTranslation(...f.position))
const t2 = performance.now()
world.step()
console.log(`heightfield ${f.rows} x ${f.cols} cells: arrange ${(t1 - t0).toFixed(1)} ms, create ${(t2 - t1).toFixed(1)} ms`)

let seed = 11
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
const ray = (x: number, z: number) => {
  const hit = world.castRay(new RAPIER.Ray({ x, y: 50, z }, { x: 0, y: -1, z: 0 }), 100, true)
  return hit ? 50 - hit.timeOfImpact : NaN
}
let max = 0, sum = 0, miss = 0, over5 = 0, worst = ''
const N = 2000
for (let n = 0; n < N; n++) {
  const x = FINE.x0 + 1 + rnd() * (FINE.x1 - FINE.x0 - 2)
  const z = FINE.z0 + 1 + rnd() * (FINE.z1 - FINE.z0 - 2)
  const y = ray(x, z)
  if (Number.isNaN(y)) { miss++; continue }
  const e = Math.abs(y - height(x, z))
  sum += e
  if (e > 0.05) over5++
  if (e > max) { max = e; worst = `(${x.toFixed(2)}, ${z.toFixed(2)}) ray ${y.toFixed(3)} height ${height(x, z).toFixed(3)}` }
}
console.log(`${N} rays: misses ${miss}, mean |d| ${(sum / N).toFixed(4)} m, max |d| ${max.toFixed(3)} m at ${worst}, over 5 cm: ${over5}`)
// on the grid's own points the heightfield must give the baked height (this is what fixes rows/columns)
let maxNode = 0, nodeMiss = 0
for (let n = 0; n < 2000; n++) {
  const i = 1 + Math.floor(rnd() * (FINE_NX - 2)), j = 1 + Math.floor(rnd() * (FINE_NZ - 2))
  const y = ray(FINE.x0 + i * FINE.step, FINE.z0 + j * FINE.step)
  if (Number.isNaN(y)) nodeMiss++
  else maxNode = Math.max(maxNode, Math.abs(y - g.h[i + j * FINE_NX]))
}
// and inside a cell, the diagonal: the two candidate triangulations at the cell's quarter points
let dA = 0, dB = 0
for (let n = 0; n < 4000; n++) {
  const i = 1 + Math.floor(rnd() * (FINE_NX - 3)), j = 1 + Math.floor(rnd() * (FINE_NZ - 3))
  const h00 = g.h[i + j * FINE_NX], h10 = g.h[i + 1 + j * FINE_NX], h01 = g.h[i + (j + 1) * FINE_NX], h11 = g.h[i + 1 + (j + 1) * FINE_NX]
  // the point a quarter in from the (x, z) corner: diagonal (x+1,z)-(x,z+1) gives the plane of h00,h10,h01; the other diagonal gives the mean of 3/4 h00.. along h00-h11
  const y = ray(FINE.x0 + (i + 0.25) * FINE.step, FINE.z0 + (j + 0.25) * FINE.step)
  dA = Math.max(dA, Math.abs(y - (h00 + 0.25 * (h10 - h00) + 0.25 * (h01 - h00))))
  dB = Math.max(dB, Math.abs(y - (h00 + 0.25 * (h11 - h00))))
}
console.log(`on grid points: max |d| ${maxNode.toExponential(2)} (rays exactly through a vertex that miss: ${nodeMiss}); diagonal (x+1,z)-(x,z+1): max |d| ${dA.toExponential(2)}; diagonal (x,z)-(x+1,z+1): ${dB.toExponential(2)}`)
