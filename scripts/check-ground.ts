// The port src/site/ground.ts against scripts/terrain.py, point by point, and its speed.
//   python scripts/dump-terrain.py && npx --no-install tsx scripts/check-ground.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { height, heightBase, holeAt, isForest, waterSurface } from '../src/site/ground'

const d = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'output', 'terrain-dump.json'), 'utf8')) as {
  x: number[]; z: number[]; base: number[]; h: number[]; hole: (string | null)[]; water: (number | null)[]; forest: boolean[]
}
const n = d.x.length
let maxBase = 0, maxH = 0, maxWater = 0, badHole = 0, badWaterNull = 0, badForest = 0
let worst = ''
for (let i = 0; i < n; i++) {
  const x = d.x[i], z = d.z[i]
  const eb = Math.abs(heightBase(x, z) - d.base[i])
  const eh = Math.abs(height(x, z) - d.h[i])
  if (eh > maxH) { maxH = eh; worst = `height at (${x}, ${z}): ts ${height(x, z)} py ${d.h[i]}` }
  if (eb > maxBase) maxBase = eb
  if (holeAt(x, z) !== d.hole[i]) badHole++
  const w = waterSurface(x, z)
  if ((w === null) !== (d.water[i] === null)) badWaterNull++
  else if (w !== null) maxWater = Math.max(maxWater, Math.abs(w - (d.water[i] as number)))
  if (isForest(x, z) !== d.forest[i]) badForest++
}
console.log(`${n} points`)
console.log(`max |d heightBase| ${maxBase.toExponential(2)}   max |d height| ${maxH.toExponential(2)}   max |d water| ${maxWater.toExponential(2)}`)
console.log(`mismatches: hole ${badHole}  water null ${badWaterNull}  forest ${badForest}`)
if (maxH > 0) console.log('worst: ' + worst)

// speed: the fine grid of the world's mesh (0.5 m)
const X0 = -64, X1 = 80, Z0 = -52, Z1 = 64, S = 0.5
for (let round = 0; round < 3; round++) {
  const t0 = performance.now()
  let c = 0, sum = 0
  for (let z = Z0; z <= Z1; z += S) for (let x = X0; x <= X1; x += S) { sum += height(x, z); c++ }
  const t1 = performance.now()
  for (let z = Z0; z <= Z1; z += S) for (let x = X0; x <= X1; x += S) waterSurface(x, z)
  const t2 = performance.now()
  console.log(`height() over ${c} points: ${(t1 - t0).toFixed(0)} ms   waterSurface(): ${(t2 - t1).toFixed(0)} ms`)
}
const ok = maxBase < 1e-6 && maxH < 1e-6 && maxWater < 1e-6 && !badHole && !badWaterNull && !badForest
console.log(ok ? 'OK' : 'MISMATCH')
process.exit(ok ? 0 : 1)
