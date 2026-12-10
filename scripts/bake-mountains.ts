// The far terrain's heights, tree tops, woods and slopes, baked (the noise takes seconds; the world only reads them).
// npx tsx scripts/bake-mountains.ts  -> public/far-mountains.bin   (run again after changing src/mountainsTerrain.ts)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bakeMountains } from '../src/mountainsTerrain'

const t0 = performance.now()
const data = bakeMountains()
const out = join(import.meta.dirname, '..', 'public', 'far-mountains.bin')
writeFileSync(out, data)
console.log(`${out}  ${data.byteLength} bytes  ${(performance.now() - t0).toFixed(0)} ms`)
