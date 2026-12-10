// The park's ground, water levels and surface kinds on the world's grids, baked (height() over the fine grid is too slow
// for entering the world on a Quest; the world only reads this).
// npx --no-install tsx scripts/bake-ground.ts  -> public/ground.bin   (run again after changing the layout or src/site/ground.ts)
import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { FINE, FINE_NX, FINE_NZ, COARSE_NX, COARSE_NZ, bakeGround, height, readGround } from '../src/site/ground'

const t0 = performance.now()
const data = bakeGround()
const ms = performance.now() - t0
const out = join(import.meta.dirname, '..', 'public', 'ground.bin')
writeFileSync(out, data)
const t1 = performance.now()
const g = readGround(data.buffer as ArrayBuffer)!
const readMs = performance.now() - t1
let maxErr = 0
for (let j = 0, k = 0; j < FINE_NZ; j++) for (let i = 0; i < FINE_NX; i++, k++) maxErr = Math.max(maxErr, Math.abs(g.h[k] - height(FINE.x0 + i * FINE.step, FINE.z0 + j * FINE.step)))
console.log(`${out}  ${data.byteLength} bytes (gzip ${gzipSync(data).byteLength})  bake ${ms.toFixed(0)} ms  read ${readMs.toFixed(1)} ms`)
console.log(`fine ${FINE_NX} x ${FINE_NZ}, coarse ${COARSE_NX} x ${COARSE_NZ}; max |baked - height()| ${maxErr.toExponential(2)} m`)
